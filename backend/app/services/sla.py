"""SLA policy resolution and SLA state computation.

Rules (24/7 calendar time):
* First-response clock: ticket creation -> first public support reply (or resolution).
* Resolution clock: ticket creation -> resolved, excluding time spent in Pending Customer
  and time between Resolved and a later Reopen.
* State per clock: running clocks are Within SLA (< at-risk ratio), At Risk (>= ratio) or
  Breached (>= 100%); completed clocks are Within SLA or Breached.
* A ticket's overall state is the worse of its two clocks.

`sla_rank_sql` mirrors `compute_sla` so list filters and reports agree with the UI.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import DateTime, Float, case, cast, func, literal, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import utcnow
from app.models import Priority, SlaPolicy, SlaState, Ticket

# Initial platform defaults (minutes): seeded by the first migration, editable by Super Admin.
DEFAULT_POLICIES: dict[Priority, tuple[int, int]] = {
    Priority.CRITICAL: (60, 240),
    Priority.HIGH: (240, 1440),
    Priority.MEDIUM: (480, 4320),
    Priority.LOW: (1440, 7200),
}

RANK = {SlaState.WITHIN: 0, SlaState.AT_RISK: 1, SlaState.BREACHED: 2}
STATE_BY_RANK = {v: k for k, v in RANK.items()}


def effective_policy(db: Session, tenant_id: int, priority: Priority) -> tuple[int, int]:
    rows = db.scalars(
        select(SlaPolicy).where(
            SlaPolicy.priority == priority,
            or_(SlaPolicy.tenant_id.is_(None), SlaPolicy.tenant_id == tenant_id),
        )
    ).all()
    override = next((r for r in rows if r.tenant_id == tenant_id), None)
    chosen = override or next((r for r in rows if r.tenant_id is None), None)
    if chosen:
        return chosen.first_response_minutes, chosen.resolution_minutes
    return DEFAULT_POLICIES[priority]


def apply_policy(db: Session, ticket: Ticket) -> None:
    ticket.response_minutes, ticket.resolution_minutes = effective_policy(db, ticket.tenant_id, ticket.priority)


@dataclass
class SlaInfo:
    state: SlaState
    response_state: SlaState
    resolution_state: SlaState
    response_due_at: datetime
    resolution_due_at: datetime
    response_completed: bool
    resolution_completed: bool
    paused: bool
    response_minutes: int
    resolution_minutes: int


def _running_state(ratio: float) -> SlaState:
    if ratio >= 1:
        return SlaState.BREACHED
    if ratio >= settings.sla_at_risk_ratio:
        return SlaState.AT_RISK
    return SlaState.WITHIN


def compute_sla(t: Ticket, now: datetime | None = None) -> SlaInfo:
    now = now or utcnow()
    resp_limit = t.response_minutes * 60
    res_limit = t.resolution_minutes * 60

    response_due = t.created_at + timedelta(seconds=resp_limit)
    if t.first_response_at:
        resp_state = SlaState.BREACHED if t.first_response_at > response_due else SlaState.WITHIN
    else:
        resp_state = _running_state((now - t.created_at).total_seconds() / resp_limit)

    paused = t.sla_paused_at is not None and t.resolved_at is None
    paused_total = t.sla_paused_seconds + ((now - t.sla_paused_at).total_seconds() if paused else 0)
    resolution_due = t.created_at + timedelta(seconds=res_limit + paused_total)
    if t.resolved_at:
        elapsed = (t.resolved_at - t.created_at).total_seconds() - t.sla_paused_seconds
        res_state = SlaState.BREACHED if elapsed > res_limit else SlaState.WITHIN
    else:
        elapsed = (now - t.created_at).total_seconds() - paused_total
        res_state = _running_state(elapsed / res_limit)

    overall = STATE_BY_RANK[max(RANK[resp_state], RANK[res_state])]
    return SlaInfo(
        state=overall,
        response_state=resp_state,
        resolution_state=res_state,
        response_due_at=response_due,
        resolution_due_at=resolution_due,
        response_completed=t.first_response_at is not None,
        resolution_completed=t.resolved_at is not None,
        paused=paused,
        response_minutes=t.response_minutes,
        resolution_minutes=t.resolution_minutes,
    )


def _epoch(expr):
    return cast(func.extract("epoch", expr), Float)


def response_rank_sql(now: datetime):
    now_l = literal(now, DateTime(timezone=True))
    ratio = _epoch(func.coalesce(Ticket.first_response_at, now_l) - Ticket.created_at) / (Ticket.response_minutes * 60.0)
    return case(
        (Ticket.first_response_at.is_not(None), case((ratio > 1, 2), else_=0)),
        (ratio >= 1, 2),
        (ratio >= settings.sla_at_risk_ratio, 1),
        else_=0,
    )


def resolution_rank_sql(now: datetime):
    now_l = literal(now, DateTime(timezone=True))
    end = func.coalesce(Ticket.resolved_at, Ticket.sla_paused_at, now_l)
    ratio = (_epoch(end - Ticket.created_at) - Ticket.sla_paused_seconds) / (Ticket.resolution_minutes * 60.0)
    return case(
        (Ticket.resolved_at.is_not(None), case((ratio > 1, 2), else_=0)),
        (ratio >= 1, 2),
        (ratio >= settings.sla_at_risk_ratio, 1),
        else_=0,
    )


def sla_rank_sql(now: datetime):
    """0 = Within SLA, 1 = At Risk, 2 = Breached (worse of the two clocks)."""
    return func.greatest(response_rank_sql(now), resolution_rank_sql(now))


# --- clock bookkeeping used by ticket workflow -------------------------------------------

def pause(t: Ticket, now: datetime) -> None:
    if t.sla_paused_at is None:
        t.sla_paused_at = now


def resume(t: Ticket, now: datetime) -> None:
    if t.sla_paused_at is not None:
        t.sla_paused_seconds += int((now - t.sla_paused_at).total_seconds())
        t.sla_paused_at = None


def mark_resolved(t: Ticket, now: datetime) -> None:
    resume(t, now)
    t.resolved_at = now
    if t.first_response_at is None:
        t.first_response_at = now


def mark_reopened(t: Ticket, now: datetime) -> None:
    # Time between resolution and reopening does not count against the resolution SLA.
    if t.resolved_at is not None:
        t.sla_paused_seconds += int((now - t.resolved_at).total_seconds())
    t.resolved_at = None
    t.closed_at = None
