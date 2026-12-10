from datetime import date, datetime, timedelta

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, select

from app.api.routers.tickets import _day_start
from app.core.deps import DB, Admin
from app.models import AuditLog, Role
from app.schemas.common import Page

router = APIRouter(prefix="/audit-logs", tags=["audit"])


class AuditOut(BaseModel):
    id: int
    tenant_id: int | None
    actor_name: str | None
    entity_type: str
    entity_id: int | None
    action: str
    details: dict
    created_at: datetime


@router.get("", response_model=Page[AuditOut])
def list_audit(
    actor: Admin,
    db: DB,
    entity_type: str | None = None,
    tenant_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
) -> Page[AuditOut]:
    stmt = select(AuditLog)
    if actor.role == Role.CUSTOMER_ADMIN:
        stmt = stmt.where(AuditLog.tenant_id == actor.tenant_id)
    elif tenant_id is not None:
        stmt = stmt.where(AuditLog.tenant_id == tenant_id)
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    if date_from:
        stmt = stmt.where(AuditLog.created_at >= _day_start(date_from))
    if date_to:
        stmt = stmt.where(AuditLog.created_at < _day_start(date_to) + timedelta(days=1))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
                      .offset((page - 1) * page_size).limit(page_size)).unique().all()
    items = [
        AuditOut(id=r.id, tenant_id=r.tenant_id, actor_name=r.actor.full_name if r.actor else None,
                 entity_type=r.entity_type, entity_id=r.entity_id, action=r.action, details=r.details,
                 created_at=r.created_at)
        for r in rows
    ]
    return Page(items=items, total=total, page=page, page_size=page_size)
