"""Product modules/submodules and ticket categories/subcategories.

Items with tenant_id NULL are shared (managed by Super Admin, visible to every company);
items with a tenant_id are company-specific (managed by that company's Customer Admin).
"""

from fastapi import APIRouter, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.deps import DB, Admin, CurrentUser, bad_request, conflict, forbidden, not_found
from app.models import Category, Module, Role, User
from app.schemas.catalog import CatalogCreate, CatalogNode, CatalogUpdate
from app.services.audit import record_audit

router = APIRouter(prefix="/catalog", tags=["catalog"])

KINDS: dict[str, tuple[type[Module] | type[Category], str]] = {
    "modules": (Module, "module"),
    "categories": (Category, "category"),
}


def visible_scope(model, user: User):
    """Rows the user may see: shared rows plus the user's own company rows."""
    if user.tenant_id is None:
        return model.tenant_id.is_(None)
    return or_(model.tenant_id.is_(None), model.tenant_id == user.tenant_id)


def _build_tree(rows) -> list[CatalogNode]:
    nodes = {r.id: CatalogNode.model_validate(r) for r in rows}
    roots: list[CatalogNode] = []
    for r in rows:
        node = nodes[r.id]
        node.is_shared = r.tenant_id is None
        if r.parent_id and r.parent_id in nodes:
            nodes[r.parent_id].children.append(node)
        elif not r.parent_id:
            roots.append(node)
    return roots


def _list(db: Session, model, user: User, include_inactive: bool) -> list[CatalogNode]:
    stmt = select(model).where(visible_scope(model, user))
    if not (include_inactive and user.role in (Role.SUPER_ADMIN, Role.CUSTOMER_ADMIN)):
        stmt = stmt.where(model.is_active.is_(True))
    rows = db.scalars(stmt.order_by(model.tenant_id.is_not(None), func.lower(model.name))).all()
    return _build_tree(list(rows))


def _assert_unique(db: Session, model, tenant_id, parent_id, name: str, exclude_id: int | None = None) -> None:
    stmt = select(model).where(
        model.tenant_id.is_(None) if tenant_id is None else model.tenant_id == tenant_id,
        model.parent_id.is_(None) if parent_id is None else model.parent_id == parent_id,
        func.lower(model.name) == name.lower(),
    )
    if exclude_id:
        stmt = stmt.where(model.id != exclude_id)
    if db.scalar(stmt):
        raise conflict("An item with this name already exists at this level")


def _create(db: Session, kind: str, data: CatalogCreate, actor: User):
    model, label = KINDS[kind]
    tenant_id = actor.tenant_id  # None for Super Admin -> shared item
    if data.parent_id is not None:
        parent = db.get(model, data.parent_id)
        if not parent or parent.tenant_id != tenant_id:
            raise bad_request(f"Parent {label} not found in your scope")
        if parent.parent_id is not None:
            raise bad_request("Only two levels are supported")
    _assert_unique(db, model, tenant_id, data.parent_id, data.name)
    item = model(tenant_id=tenant_id, parent_id=data.parent_id, name=data.name, description=data.description)
    db.add(item)
    db.flush()
    record_audit(db, actor, "created", label, item.id, tenant_id, data.model_dump())
    db.commit()
    db.refresh(item)
    node = CatalogNode.model_validate(item)
    node.is_shared = item.tenant_id is None
    return node


def _update(db: Session, kind: str, item_id: int, data: CatalogUpdate, actor: User):
    model, label = KINDS[kind]
    item = db.get(model, item_id)
    if not item:
        raise not_found(label.capitalize())
    if item.tenant_id != actor.tenant_id:
        if item.tenant_id is None:
            raise forbidden(f"Shared {label} items can only be changed by a Super Admin")
        raise not_found(label.capitalize())
    changes = {}
    if data.name is not None and data.name != item.name:
        _assert_unique(db, model, item.tenant_id, item.parent_id, data.name, exclude_id=item.id)
        changes["name"] = [item.name, data.name]
        item.name = data.name
    if data.description is not None and data.description != (item.description or ""):
        changes["description"] = [item.description, data.description]
        item.description = data.description or None
    if data.is_active is not None and data.is_active != item.is_active:
        changes["is_active"] = [item.is_active, data.is_active]
        item.is_active = data.is_active
    if changes:
        record_audit(db, actor, "updated", label, item.id, item.tenant_id, changes)
        db.commit()
        db.refresh(item)
    node = CatalogNode.model_validate(item)
    node.is_shared = item.tenant_id is None
    return node


def _register(kind: str) -> None:
    label = KINDS[kind][1]

    @router.get(f"/{kind}", response_model=list[CatalogNode], name=f"list_{kind}")
    def list_items(user: CurrentUser, db: DB, include_inactive: bool = False) -> list[CatalogNode]:
        return _list(db, KINDS[kind][0], user, include_inactive)

    @router.post(f"/{kind}", response_model=CatalogNode, status_code=status.HTTP_201_CREATED, name=f"create_{label}")
    def create_item(data: CatalogCreate, actor: Admin, db: DB) -> CatalogNode:
        return _create(db, kind, data, actor)

    @router.patch(f"/{kind}/{{item_id}}", response_model=CatalogNode, name=f"update_{label}")
    def update_item(item_id: int, data: CatalogUpdate, actor: Admin, db: DB) -> CatalogNode:
        return _update(db, kind, item_id, data, actor)


for _kind in KINDS:
    _register(_kind)
