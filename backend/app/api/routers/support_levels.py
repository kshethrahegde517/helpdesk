from fastapi import APIRouter, status
from sqlalchemy import func, select

from app.core.deps import DB, CustomerAdmin, SupportStaff, conflict, not_found
from app.models import Role, SupportLevel, User
from app.schemas.user import SupportLevelIn, SupportLevelOut
from app.services.audit import record_audit

router = APIRouter(prefix="/support-levels", tags=["support levels"])


def _out(db: DB, levels: list[SupportLevel]) -> list[SupportLevelOut]:
    counts = dict(
        db.execute(
            select(User.support_level_id, func.count())
            .where(User.support_level_id.in_([lv.id for lv in levels]), User.is_active.is_(True),
                   User.role == Role.SUPPORT_AGENT)
            .group_by(User.support_level_id)
        ).all()
    ) if levels else {}
    result = []
    for lv in levels:
        o = SupportLevelOut.model_validate(lv)
        o.agent_count = counts.get(lv.id, 0)
        result.append(o)
    return result


def _check_unique(db: DB, tenant_id: int, data: SupportLevelIn, exclude_id: int | None = None) -> None:
    base = select(SupportLevel).where(SupportLevel.tenant_id == tenant_id)
    if exclude_id:
        base = base.where(SupportLevel.id != exclude_id)
    if db.scalar(base.where(func.lower(SupportLevel.name) == data.name.lower())):
        raise conflict("A support level with this name already exists")
    if db.scalar(base.where(SupportLevel.rank == data.rank)):
        raise conflict("Another support level already uses this rank")


@router.get("", response_model=list[SupportLevelOut])
def list_levels(actor: SupportStaff, db: DB) -> list[SupportLevelOut]:
    rows = db.scalars(select(SupportLevel).where(SupportLevel.tenant_id == actor.tenant_id).order_by(SupportLevel.rank)).all()
    return _out(db, list(rows))


@router.post("", response_model=SupportLevelOut, status_code=status.HTTP_201_CREATED)
def create_level(data: SupportLevelIn, actor: CustomerAdmin, db: DB) -> SupportLevelOut:
    _check_unique(db, actor.tenant_id, data)
    level = SupportLevel(tenant_id=actor.tenant_id, **data.model_dump())
    db.add(level)
    db.flush()
    record_audit(db, actor, "created", "support_level", level.id, actor.tenant_id, data.model_dump())
    db.commit()
    return _out(db, [level])[0]


@router.put("/{level_id}", response_model=SupportLevelOut)
def update_level(level_id: int, data: SupportLevelIn, actor: CustomerAdmin, db: DB) -> SupportLevelOut:
    level = db.get(SupportLevel, level_id)
    if not level or level.tenant_id != actor.tenant_id:
        raise not_found("Support level")
    _check_unique(db, actor.tenant_id, data, exclude_id=level.id)
    before = {"name": level.name, "rank": level.rank, "description": level.description, "is_active": level.is_active}
    for k, v in data.model_dump().items():
        setattr(level, k, v)
    record_audit(db, actor, "updated", "support_level", level.id, actor.tenant_id, {"before": before, "after": data.model_dump()})
    db.commit()
    return _out(db, [level])[0]
