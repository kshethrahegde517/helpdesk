from fastapi import APIRouter, Query, status
from sqlalchemy import func, or_, select

from app.core.deps import DB, SuperAdmin, conflict, not_found
from app.core.security import hash_password
from app.models import Role, Tenant, Ticket, TicketStatus, User
from app.schemas.common import Page
from app.schemas.tenant import TenantCreate, TenantOut, TenantUpdate
from app.services.audit import record_audit

router = APIRouter(prefix="/tenants", tags=["tenants"])

CLOSED_STATES = (TicketStatus.RESOLVED, TicketStatus.CLOSED)


def _with_counts(db: DB, tenants: list[Tenant]) -> list[TenantOut]:
    if not tenants:
        return []
    ids = [t.id for t in tenants]
    users = dict(db.execute(select(User.tenant_id, func.count()).where(User.tenant_id.in_(ids)).group_by(User.tenant_id)).all())
    tickets = dict(db.execute(select(Ticket.tenant_id, func.count()).where(Ticket.tenant_id.in_(ids)).group_by(Ticket.tenant_id)).all())
    open_ = dict(
        db.execute(
            select(Ticket.tenant_id, func.count())
            .where(Ticket.tenant_id.in_(ids), Ticket.status.not_in(CLOSED_STATES))
            .group_by(Ticket.tenant_id)
        ).all()
    )
    out = []
    for t in tenants:
        o = TenantOut.model_validate(t)
        o.user_count, o.ticket_count, o.open_ticket_count = users.get(t.id, 0), tickets.get(t.id, 0), open_.get(t.id, 0)
        out.append(o)
    return out


@router.get("", response_model=Page[TenantOut])
def list_tenants(
    _: SuperAdmin,
    db: DB,
    q: str | None = None,
    is_active: bool | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> Page[TenantOut]:
    stmt = select(Tenant)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Tenant.name.ilike(like), Tenant.code.ilike(like)))
    if is_active is not None:
        stmt = stmt.where(Tenant.is_active == is_active)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(Tenant.name).offset((page - 1) * page_size).limit(page_size)).all()
    return Page(items=_with_counts(db, list(rows)), total=total, page=page, page_size=page_size)


@router.post("", response_model=TenantOut, status_code=status.HTTP_201_CREATED)
def create_tenant(data: TenantCreate, actor: SuperAdmin, db: DB) -> TenantOut:
    if db.scalar(select(Tenant).where(func.lower(Tenant.name) == data.name.lower())):
        raise conflict("A company with this name already exists")
    if db.scalar(select(Tenant).where(Tenant.code == data.code)):
        raise conflict("A company with this code already exists")
    email = data.admin.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise conflict("A user with the admin email already exists")

    tenant = Tenant(name=data.name, code=data.code)
    db.add(tenant)
    db.flush()
    admin = User(
        tenant_id=tenant.id,
        email=email,
        full_name=data.admin.full_name,
        password_hash=hash_password(data.admin.password),
        role=Role.CUSTOMER_ADMIN,
        must_change_password=True,
    )
    db.add(admin)
    db.flush()
    record_audit(db, actor, "created", "tenant", tenant.id, tenant.id, {"name": tenant.name, "code": tenant.code})
    record_audit(db, actor, "created", "user", admin.id, tenant.id, {"email": admin.email, "role": admin.role.value})
    db.commit()
    db.refresh(tenant)
    return _with_counts(db, [tenant])[0]


@router.get("/{tenant_id}", response_model=TenantOut)
def get_tenant(tenant_id: int, _: SuperAdmin, db: DB) -> TenantOut:
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise not_found("Company")
    return _with_counts(db, [tenant])[0]


@router.patch("/{tenant_id}", response_model=TenantOut)
def update_tenant(tenant_id: int, data: TenantUpdate, actor: SuperAdmin, db: DB) -> TenantOut:
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise not_found("Company")
    changes: dict = {}
    if data.name is not None and data.name != tenant.name:
        clash = db.scalar(select(Tenant).where(func.lower(Tenant.name) == data.name.lower(), Tenant.id != tenant.id))
        if clash:
            raise conflict("A company with this name already exists")
        changes["name"] = [tenant.name, data.name]
        tenant.name = data.name
    if data.is_active is not None and data.is_active != tenant.is_active:
        changes["is_active"] = [tenant.is_active, data.is_active]
        tenant.is_active = data.is_active
    if changes:
        action = "updated"
        if "is_active" in changes and len(changes) == 1:
            action = "activated" if tenant.is_active else "deactivated"
        record_audit(db, actor, action, "tenant", tenant.id, tenant.id, changes)
        db.commit()
        db.refresh(tenant)
    return _with_counts(db, [tenant])[0]
