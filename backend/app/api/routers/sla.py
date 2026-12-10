from fastapi import APIRouter, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select

from app.core.deps import DB, Admin, AnyStaff, CustomerAdmin, not_found
from app.models import Priority, Role, SlaPolicy, User
from app.services.audit import record_audit
from app.services.sla import DEFAULT_POLICIES

router = APIRouter(prefix="/sla", tags=["sla"])

MAX_MINUTES = 60 * 24 * 365


class SlaPolicyIn(BaseModel):
    first_response_minutes: int = Field(ge=1, le=MAX_MINUTES)
    resolution_minutes: int = Field(ge=1, le=MAX_MINUTES)

    @model_validator(mode="after")
    def _check(self) -> "SlaPolicyIn":
        if self.resolution_minutes < self.first_response_minutes:
            raise ValueError("Resolution time must be greater than or equal to first-response time")
        return self


class SlaPolicyOut(BaseModel):
    priority: Priority
    first_response_minutes: int
    resolution_minutes: int
    source: str  # "default" | "company"
    default_first_response_minutes: int
    default_resolution_minutes: int


PRIORITY_ORDER = [Priority.CRITICAL, Priority.HIGH, Priority.MEDIUM, Priority.LOW]


def _policies(db: DB, user: User) -> list[SlaPolicyOut]:
    defaults = {p.priority: p for p in db.scalars(select(SlaPolicy).where(SlaPolicy.tenant_id.is_(None))).all()}
    overrides = {}
    if user.tenant_id is not None:
        overrides = {p.priority: p for p in db.scalars(select(SlaPolicy).where(SlaPolicy.tenant_id == user.tenant_id)).all()}
    out = []
    for pr in PRIORITY_ORDER:
        d = defaults.get(pr)
        d_frt, d_res = (d.first_response_minutes, d.resolution_minutes) if d else DEFAULT_POLICIES[pr]
        o = overrides.get(pr)
        out.append(
            SlaPolicyOut(
                priority=pr,
                first_response_minutes=o.first_response_minutes if o else d_frt,
                resolution_minutes=o.resolution_minutes if o else d_res,
                source="company" if o else "default",
                default_first_response_minutes=d_frt,
                default_resolution_minutes=d_res,
            )
        )
    return out


@router.get("/policies", response_model=list[SlaPolicyOut])
def list_policies(user: AnyStaff, db: DB) -> list[SlaPolicyOut]:
    return _policies(db, user)


@router.put("/policies/{priority}", response_model=list[SlaPolicyOut])
def set_policy(priority: Priority, data: SlaPolicyIn, actor: Admin, db: DB) -> list[SlaPolicyOut]:
    """Super Admin edits the platform default; Customer Admin sets a company override."""
    tenant_id = actor.tenant_id if actor.role == Role.CUSTOMER_ADMIN else None
    stmt = select(SlaPolicy).where(SlaPolicy.priority == priority)
    stmt = stmt.where(SlaPolicy.tenant_id.is_(None) if tenant_id is None else SlaPolicy.tenant_id == tenant_id)
    policy = db.scalar(stmt)
    before = (policy.first_response_minutes, policy.resolution_minutes) if policy else None
    if not policy:
        policy = SlaPolicy(tenant_id=tenant_id, priority=priority, **data.model_dump())
        db.add(policy)
    else:
        policy.first_response_minutes = data.first_response_minutes
        policy.resolution_minutes = data.resolution_minutes
    db.flush()
    record_audit(db, actor, "updated", "sla_policy", policy.id, tenant_id,
                 {"priority": priority.value, "before": before, "after": list(data.model_dump().values())})
    db.commit()
    return _policies(db, actor)


@router.delete("/policies/{priority}", response_model=list[SlaPolicyOut], status_code=status.HTTP_200_OK)
def reset_policy(priority: Priority, actor: CustomerAdmin, db: DB) -> list[SlaPolicyOut]:
    """Remove the company override so the platform default applies again."""
    policy = db.scalar(select(SlaPolicy).where(SlaPolicy.priority == priority, SlaPolicy.tenant_id == actor.tenant_id))
    if not policy:
        raise not_found("Company SLA override")
    db.delete(policy)
    record_audit(db, actor, "reset_to_default", "sla_policy", policy.id, actor.tenant_id, {"priority": priority.value})
    db.commit()
    return _policies(db, actor)
