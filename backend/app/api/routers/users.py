from fastapi import APIRouter, Query, status
from sqlalchemy import func, or_, select

from app.core.deps import DB, Admin, SupportStaff, bad_request, conflict, forbidden, not_found
from app.core.security import hash_password
from app.models import Role, SupportLevel, Tenant, User
from app.models.enums import TENANT_ROLES
from app.schemas.common import Page
from app.schemas.user import PasswordReset, UserCreate, UserOut, UserUpdate
from app.services.audit import record_audit

router = APIRouter(prefix="/users", tags=["users"])


def _scope_tenant_id(actor: User, requested: int | None) -> int | None:
    """Customer Admins are pinned to their own company; Super Admins choose (None = platform admins)."""
    return actor.tenant_id if actor.role == Role.CUSTOMER_ADMIN else requested


def _load_target(db: DB, actor: User, user_id: int) -> User:
    user = db.get(User, user_id)
    if not user:
        raise not_found("User")
    if actor.role == Role.CUSTOMER_ADMIN:
        if user.tenant_id != actor.tenant_id:
            raise not_found("User")
    elif user.role not in (Role.SUPER_ADMIN, Role.CUSTOMER_ADMIN):
        # Super Admins manage platform admins and each company's Customer Admins.
        raise forbidden("Super Admins can only manage platform admins and company administrators")
    return user


def _validate_level(db: DB, tenant_id: int | None, level_id: int | None, role: Role) -> None:
    if level_id is None:
        return
    if role != Role.SUPPORT_AGENT:
        raise bad_request("Support levels can only be assigned to support agents")
    level = db.get(SupportLevel, level_id)
    if not level or level.tenant_id != tenant_id or not level.is_active:
        raise bad_request("Invalid support level")


def _active_admin_count(db: DB, role: Role, tenant_id: int | None) -> int:
    stmt = select(func.count()).select_from(User).where(User.role == role, User.is_active.is_(True))
    stmt = stmt.where(User.tenant_id.is_(None) if tenant_id is None else User.tenant_id == tenant_id)
    return db.scalar(stmt) or 0


@router.get("", response_model=Page[UserOut])
def list_users(
    actor: Admin,
    db: DB,
    tenant_id: int | None = None,
    role: Role | None = None,
    is_active: bool | None = None,
    q: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> Page[UserOut]:
    scope = _scope_tenant_id(actor, tenant_id)
    stmt = select(User).where(User.tenant_id.is_(None) if scope is None else User.tenant_id == scope)
    if role:
        stmt = stmt.where(User.role == role)
    if is_active is not None:
        stmt = stmt.where(User.is_active == is_active)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(User.full_name.ilike(like), User.email.ilike(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(User.full_name).offset((page - 1) * page_size).limit(page_size)).unique().all()
    return Page(items=[UserOut.from_user(u) for u in rows], total=total, page=page, page_size=page_size)


@router.get("/agents", response_model=list[UserOut])
def list_agents(actor: SupportStaff, db: DB) -> list[UserOut]:
    """Active support agents of the caller's company (for assignment / escalation pickers)."""
    rows = db.scalars(
        select(User)
        .where(User.tenant_id == actor.tenant_id, User.role == Role.SUPPORT_AGENT, User.is_active.is_(True))
        .order_by(User.full_name)
    ).unique().all()
    return [UserOut.from_user(u) for u in rows]


@router.get("/{user_id}", response_model=UserOut)
def get_user(user_id: int, actor: Admin, db: DB) -> UserOut:
    user = db.get(User, user_id)
    if not user or (actor.role == Role.CUSTOMER_ADMIN and user.tenant_id != actor.tenant_id):
        raise not_found("User")
    return UserOut.from_user(user)


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(data: UserCreate, actor: Admin, db: DB) -> UserOut:
    tenant_id = _scope_tenant_id(actor, data.tenant_id)
    if actor.role == Role.CUSTOMER_ADMIN:
        if data.role not in TENANT_ROLES:
            raise forbidden("You cannot create users with this role")
    else:
        if tenant_id is None and data.role != Role.SUPER_ADMIN:
            raise bad_request("Platform users must have the Super Admin role")
        if tenant_id is not None:
            if data.role != Role.CUSTOMER_ADMIN:
                raise bad_request("Super Admins can only create Customer Admins for a company")
            tenant = db.get(Tenant, tenant_id)
            if not tenant:
                raise bad_request("Company not found")

    email = data.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise conflict("A user with this email already exists")
    _validate_level(db, tenant_id, data.support_level_id, data.role)

    user = User(
        tenant_id=tenant_id,
        email=email,
        full_name=data.full_name,
        role=data.role,
        password_hash=hash_password(data.password),
        support_level_id=data.support_level_id,
        must_change_password=True,
    )
    db.add(user)
    db.flush()
    record_audit(db, actor, "created", "user", user.id, tenant_id, {"email": email, "role": data.role.value})
    db.commit()
    db.refresh(user)
    return UserOut.from_user(user)


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, data: UserUpdate, actor: Admin, db: DB) -> UserOut:
    user = _load_target(db, actor, user_id)
    changes: dict = {}

    new_role = data.role or user.role
    if data.role is not None and data.role != user.role:
        if user.id == actor.id:
            raise bad_request("You cannot change your own role")
        if actor.role == Role.SUPER_ADMIN or data.role not in TENANT_ROLES:
            raise forbidden("This role change is not allowed")
    if data.is_active is False and user.id == actor.id:
        raise bad_request("You cannot deactivate your own account")

    # Keep at least one active administrator in each scope.
    losing_admin = user.is_active and user.role in (Role.CUSTOMER_ADMIN, Role.SUPER_ADMIN) and (
        data.is_active is False or new_role != user.role
    )
    if losing_admin and _active_admin_count(db, user.role, user.tenant_id) <= 1:
        raise bad_request("At least one active administrator must remain")

    if data.full_name is not None and data.full_name != user.full_name:
        changes["full_name"] = [user.full_name, data.full_name]
        user.full_name = data.full_name
    if new_role != user.role:
        changes["role"] = [user.role.value, new_role.value]
        user.role = new_role
        if new_role != Role.SUPPORT_AGENT and user.support_level_id is not None:
            changes["support_level_id"] = [user.support_level_id, None]
            user.support_level_id = None
    if data.clear_support_level and user.support_level_id is not None:
        changes["support_level_id"] = [user.support_level_id, None]
        user.support_level_id = None
    elif data.support_level_id is not None and data.support_level_id != user.support_level_id:
        _validate_level(db, user.tenant_id, data.support_level_id, user.role)
        changes["support_level_id"] = [user.support_level_id, data.support_level_id]
        user.support_level_id = data.support_level_id
    if data.is_active is not None and data.is_active != user.is_active:
        changes["is_active"] = [user.is_active, data.is_active]
        user.is_active = data.is_active
        if not data.is_active:
            user.token_version += 1  # terminate active sessions

    if changes:
        record_audit(db, actor, "updated", "user", user.id, user.tenant_id, changes)
        db.commit()
        db.refresh(user)
    return UserOut.from_user(user)


@router.post("/{user_id}/reset-password", response_model=UserOut)
def reset_password(user_id: int, data: PasswordReset, actor: Admin, db: DB) -> UserOut:
    """Admin sets a temporary password; the user must change it at next login."""
    user = _load_target(db, actor, user_id)
    if user.id == actor.id:
        raise bad_request("Use 'Change password' to change your own password")
    user.password_hash = hash_password(data.new_password)
    user.must_change_password = True
    user.token_version += 1
    user.failed_login_count = 0
    user.locked_until = None
    record_audit(db, actor, "password_reset", "user", user.id, user.tenant_id)
    db.commit()
    db.refresh(user)
    return UserOut.from_user(user)
