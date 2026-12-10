from datetime import date, timedelta

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select

from app.api.routers.tickets import _day_start, escalation_out
from app.core.deps import DB, CustomerAdmin
from app.models import Escalation, Ticket
from app.schemas.common import Page
from app.schemas.ticket import EscalationOut

router = APIRouter(prefix="/escalations", tags=["escalations"])


@router.get("", response_model=Page[EscalationOut])
def list_escalations(
    actor: CustomerAdmin,
    db: DB,
    q: str | None = None,
    to_level_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> Page[EscalationOut]:
    """Company-wide escalation history for Customer Admins to monitor."""
    stmt = select(Escalation).join(Ticket, Ticket.id == Escalation.ticket_id).where(Escalation.tenant_id == actor.tenant_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Ticket.code.ilike(like), Ticket.subject.ilike(like), Escalation.reason.ilike(like)))
    if to_level_id:
        stmt = stmt.where(Escalation.to_level_id == to_level_id)
    if date_from:
        stmt = stmt.where(Escalation.created_at >= _day_start(date_from))
    if date_to:
        stmt = stmt.where(Escalation.created_at < _day_start(date_to) + timedelta(days=1))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(
        stmt.order_by(Escalation.created_at.desc(), Escalation.id.desc()).offset((page - 1) * page_size).limit(page_size)
    ).unique().all()
    return Page(items=[escalation_out(e) for e in rows], total=total, page=page, page_size=page_size)
