"""Aggregations for dashboards and reports. Every query is explicitly tenant-filtered
(or platform-wide for Super Admin)."""

from datetime import date, datetime, timedelta

from sqlalchemy import Float, and_, cast, func, select
from sqlalchemy.orm import Session

from app.core.database import utcnow
from app.models import Module, Priority, Ticket, TicketStatus, User
from app.services.sla import RANK, response_rank_sql, resolution_rank_sql, sla_rank_sql
from app.models.enums import SlaState

INACTIVE = (TicketStatus.RESOLVED, TicketStatus.CLOSED)
PRIORITY_ORDER = [Priority.CRITICAL, Priority.HIGH, Priority.MEDIUM, Priority.LOW]


def ticket_filters(tenant_id: int | None, date_from: datetime | None = None, date_to: datetime | None = None) -> list:
    conds = []
    if tenant_id is not None:
        conds.append(Ticket.tenant_id == tenant_id)
    if date_from is not None:
        conds.append(Ticket.created_at >= date_from)
    if date_to is not None:
        conds.append(Ticket.created_at < date_to)
    return conds


def count(db: Session, conds: list) -> int:
    return db.scalar(select(func.count()).select_from(Ticket).where(*conds)) or 0


def by_status(db: Session, conds: list) -> dict[str, int]:
    rows = dict(db.execute(select(Ticket.status, func.count()).where(*conds).group_by(Ticket.status)).all())
    return {s.value: rows.get(s, 0) for s in TicketStatus}


def by_priority(db: Session, conds: list) -> dict[str, int]:
    rows = dict(db.execute(select(Ticket.priority, func.count()).where(*conds).group_by(Ticket.priority)).all())
    return {p.value: rows.get(p, 0) for p in PRIORITY_ORDER}


def sla_breakdown(db: Session, conds: list, now: datetime) -> dict[str, int]:
    rank = sla_rank_sql(now)
    rows = dict(db.execute(select(rank, func.count()).where(*conds).group_by(rank)).all())
    return {s.value: rows.get(RANK[s], 0) for s in SlaState}


def by_module(db: Session, conds: list) -> list[dict]:
    rows = db.execute(
        select(Module.id, Module.name, func.count(Ticket.id))
        .join(Ticket, Ticket.module_id == Module.id)
        .where(*conds)
        .group_by(Module.id, Module.name)
        .order_by(func.count(Ticket.id).desc(), Module.name)
    ).all()
    return [{"id": r[0], "name": r[1], "count": r[2]} for r in rows]


def _resolution_seconds():
    return cast(func.extract("epoch", Ticket.resolved_at - Ticket.created_at), Float) - Ticket.sla_paused_seconds


def by_agent(db: Session, conds: list, now: datetime) -> list[dict]:
    rank = sla_rank_sql(now)
    rows = db.execute(
        select(
            User.id, User.full_name,
            func.count(Ticket.id),
            func.count(Ticket.id).filter(Ticket.status.not_in(INACTIVE)),
            func.count(Ticket.id).filter(Ticket.resolved_at.is_not(None)),
            func.avg(_resolution_seconds()).filter(Ticket.resolved_at.is_not(None)),
            func.count(Ticket.id).filter(rank == RANK[SlaState.BREACHED]),
        )
        .join(Ticket, Ticket.assigned_to_id == User.id)
        .where(*conds)
        .group_by(User.id, User.full_name)
        .order_by(User.full_name)
    ).all()
    unassigned = count(db, [*conds, Ticket.assigned_to_id.is_(None)])
    result = [
        {"id": r[0], "name": r[1], "assigned": r[2], "active": r[3], "resolved": r[4],
         "avg_resolution_minutes": round(r[5] / 60, 1) if r[5] is not None else None, "sla_breached": r[6]}
        for r in rows
    ]
    if unassigned:
        result.append({"id": None, "name": "Unassigned", "assigned": unassigned,
                       "active": count(db, [*conds, Ticket.assigned_to_id.is_(None), Ticket.status.not_in(INACTIVE)]),
                       "resolved": None, "avg_resolution_minutes": None, "sla_breached": None})
    return result


def sla_performance(db: Session, conds: list, now: datetime) -> dict:
    resp = response_rank_sql(now)
    res = resolution_rank_sql(now)
    responded = Ticket.first_response_at.is_not(None)
    resolved = Ticket.resolved_at.is_not(None)
    breached = RANK[SlaState.BREACHED]

    def stats(extra: list) -> dict:
        r = db.execute(
            select(
                func.count(Ticket.id),
                func.count(Ticket.id).filter(and_(responded, resp == 0)),
                func.count(Ticket.id).filter(resp == breached),
                func.count(Ticket.id).filter(and_(resolved, res == 0)),
                func.count(Ticket.id).filter(res == breached),
                func.avg(cast(func.extract("epoch", Ticket.first_response_at - Ticket.created_at), Float)).filter(responded),
                func.avg(_resolution_seconds()).filter(resolved),
            ).where(*conds, *extra)
        ).one()
        total, r_met, r_br, s_met, s_br, avg_frt, avg_res = r

        def pct(met, br):
            return round(100 * met / (met + br), 1) if (met + br) else None

        return {
            "total": total,
            "response_met": r_met, "response_breached": r_br, "response_pending": total - r_met - r_br,
            "resolution_met": s_met, "resolution_breached": s_br, "resolution_pending": total - s_met - s_br,
            "response_compliance_pct": pct(r_met, r_br), "resolution_compliance_pct": pct(s_met, s_br),
            "avg_first_response_minutes": round(avg_frt / 60, 1) if avg_frt is not None else None,
            "avg_resolution_minutes": round(avg_res / 60, 1) if avg_res is not None else None,
        }

    overall = stats([])
    overall["by_priority"] = [{"priority": p.value, **stats([Ticket.priority == p])} for p in PRIORITY_ORDER]
    return overall


def daily_volume(db: Session, conds: list, days: int, now: datetime) -> list[dict]:
    start = (now - timedelta(days=days - 1)).date()
    day = func.date_trunc("day", Ticket.created_at)
    rows = dict(
        (r[0].date(), r[1])
        for r in db.execute(
            select(day, func.count()).where(*conds, Ticket.created_at >= datetime.combine(start, datetime.min.time(), now.tzinfo))
            .group_by(day)
        ).all()
    )
    return [{"date": (start + timedelta(days=i)).isoformat(), "count": rows.get(start + timedelta(days=i), 0)}
            for i in range(days)]


def full_report(db: Session, tenant_id: int | None, date_from: date | None, date_to: date | None) -> dict:
    now = utcnow()
    tz = now.tzinfo
    df = datetime.combine(date_from, datetime.min.time(), tz) if date_from else None
    dt = datetime.combine(date_to, datetime.min.time(), tz) + timedelta(days=1) if date_to else None
    conds = ticket_filters(tenant_id, df, dt)
    return {
        "generated_at": now.isoformat(),
        "total": count(db, conds),
        "by_status": by_status(db, conds),
        "by_priority": by_priority(db, conds),
        "by_module": by_module(db, conds),
        "by_agent": by_agent(db, conds, now),
        "sla": sla_performance(db, conds, now),
        "sla_current": sla_breakdown(db, [*conds, Ticket.status.not_in(INACTIVE)], now),
    }
