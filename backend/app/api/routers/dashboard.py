from datetime import timedelta

from fastapi import APIRouter
from sqlalchemy import desc, func, select

from app.api.routers.tickets import to_list_item
from app.core.database import utcnow
from app.core.deps import DB, CurrentUser
from app.models import Role, SlaState, Tenant, Ticket, TicketStatus, User
from app.services import reports as rpt
from app.services import tickets as svc
from app.services.sla import RANK, sla_rank_sql

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

INACTIVE = rpt.INACTIVE


def _platform(db: DB) -> dict:
    now = utcnow()
    tenants = db.scalars(select(Tenant).order_by(Tenant.name)).all()
    active_conds = [Ticket.status.not_in(INACTIVE)]
    rank = sla_rank_sql(now)
    per_tenant_rows = db.execute(
        select(
            Ticket.tenant_id,
            func.count(),
            func.count().filter(Ticket.status.not_in(INACTIVE)),
            func.count().filter(Ticket.status.not_in(INACTIVE), rank == RANK[SlaState.BREACHED]),
        ).group_by(Ticket.tenant_id)
    ).all()
    per_tenant = {r[0]: r[1:] for r in per_tenant_rows}
    users_per_tenant = dict(
        db.execute(select(User.tenant_id, func.count()).where(User.tenant_id.is_not(None)).group_by(User.tenant_id)).all()
    )
    users_by_role = dict(
        db.execute(select(User.role, func.count()).where(User.tenant_id.is_not(None)).group_by(User.role)).all()
    )
    return {
        "role": Role.SUPER_ADMIN.value,
        "companies": {
            "total": len(tenants),
            "active": sum(1 for t in tenants if t.is_active),
            "inactive": sum(1 for t in tenants if not t.is_active),
        },
        "users": {
            "total": sum(users_by_role.values()),
            "by_role": {r.value: users_by_role.get(r, 0) for r in (Role.CUSTOMER_ADMIN, Role.SUPPORT_AGENT, Role.CUSTOMER_USER)},
        },
        "tickets": {
            "total": rpt.count(db, []),
            "active": rpt.count(db, active_conds),
            "created_last_30_days": rpt.count(db, [Ticket.created_at >= now - timedelta(days=30)]),
            "by_status": rpt.by_status(db, []),
            "by_priority": rpt.by_priority(db, []),
            "sla_active": rpt.sla_breakdown(db, active_conds, now),
        },
        "volume_30_days": rpt.daily_volume(db, [], 30, now),
        "company_stats": [
            {
                "id": t.id, "name": t.name, "code": t.code, "is_active": t.is_active,
                "users": users_per_tenant.get(t.id, 0),
                "tickets": per_tenant.get(t.id, (0, 0, 0))[0],
                "active_tickets": per_tenant.get(t.id, (0, 0, 0))[1],
                "breached_active": per_tenant.get(t.id, (0, 0, 0))[2],
            }
            for t in tenants
        ],
    }


def _company(db: DB, user: User) -> dict:
    now = utcnow()
    base = [Ticket.tenant_id == user.tenant_id]
    active = [*base, Ticket.status.not_in(INACTIVE)]
    users = db.execute(
        select(User.role, User.is_active, func.count()).where(User.tenant_id == user.tenant_id).group_by(User.role, User.is_active)
    ).all()
    by_role = {r.value: 0 for r in (Role.CUSTOMER_ADMIN, Role.SUPPORT_AGENT, Role.CUSTOMER_USER)}
    active_users = inactive_users = 0
    for role, is_active, n in users:
        if is_active:
            by_role[role.value] += n
            active_users += n
        else:
            inactive_users += n
    return {
        "role": Role.CUSTOMER_ADMIN.value,
        "users": {"active": active_users, "inactive": inactive_users, "by_role": by_role},
        "tickets": {
            "total": rpt.count(db, base),
            "active": rpt.count(db, active),
            "unassigned": rpt.count(db, [*active, Ticket.assigned_to_id.is_(None)]),
            "escalated": rpt.count(db, [*base, Ticket.status == TicketStatus.ESCALATED]),
            "created_last_7_days": rpt.count(db, [*base, Ticket.created_at >= now - timedelta(days=7)]),
            "created_last_30_days": rpt.count(db, [*base, Ticket.created_at >= now - timedelta(days=30)]),
            "by_status": rpt.by_status(db, base),
            "by_priority": rpt.by_priority(db, active),
            "sla_active": rpt.sla_breakdown(db, active, now),
        },
        "volume_30_days": rpt.daily_volume(db, base, 30, now),
    }


def _agent(db: DB, user: User) -> dict:
    now = utcnow()
    mine = [Ticket.tenant_id == user.tenant_id, Ticket.assigned_to_id == user.id]
    mine_active = [*mine, Ticket.status.not_in(INACTIVE)]
    queue_stmt = svc.scope_tickets(select(func.count()).select_from(Ticket), user).where(
        Ticket.assigned_to_id.is_(None), Ticket.status.not_in(INACTIVE)
    )
    urgent = db.scalars(
        select(Ticket).where(*mine_active).order_by(desc(sla_rank_sql(now)), Ticket.created_at).limit(10)
    ).unique().all()
    status_counts = rpt.by_status(db, mine)
    return {
        "role": Role.SUPPORT_AGENT.value,
        "assigned_active": rpt.count(db, mine_active),
        "pending_customer": status_counts[TicketStatus.PENDING_CUSTOMER.value],
        "queue_unassigned": db.scalar(queue_stmt) or 0,
        "resolved_last_30_days": rpt.count(db, [*mine, Ticket.resolved_at >= now - timedelta(days=30)]),
        "by_status": status_counts,
        "sla_active": rpt.sla_breakdown(db, mine_active, now),
        "urgent": [to_list_item(t, now).model_dump(mode="json") for t in urgent],
    }


def _customer(db: DB, user: User) -> dict:
    now = utcnow()
    mine = [Ticket.tenant_id == user.tenant_id, Ticket.created_by_id == user.id]
    recent = db.scalars(select(Ticket).where(*mine).order_by(Ticket.updated_at.desc()).limit(10)).unique().all()
    status_counts = rpt.by_status(db, mine)
    return {
        "role": Role.CUSTOMER_USER.value,
        "total": rpt.count(db, mine),
        "active": rpt.count(db, [*mine, Ticket.status.not_in(INACTIVE)]),
        "awaiting_my_reply": status_counts[TicketStatus.PENDING_CUSTOMER.value],
        "by_status": status_counts,
        "recent": [to_list_item(t, now).model_dump(mode="json") for t in recent],
    }


@router.get("")
def dashboard(user: CurrentUser, db: DB) -> dict:
    """Role-specific dashboard payload."""
    if user.role == Role.SUPER_ADMIN:
        return _platform(db)
    if user.role == Role.CUSTOMER_ADMIN:
        return _company(db, user)
    if user.role == Role.SUPPORT_AGENT:
        return _agent(db, user)
    return _customer(db, user)
