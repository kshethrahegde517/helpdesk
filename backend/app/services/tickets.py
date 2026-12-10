"""Ticket workflow: visibility, numbering, status rules, assignment, escalation, conversation."""

from datetime import datetime

from fastapi import UploadFile
from sqlalchemy import Select, and_, or_, select
from sqlalchemy.orm import Session

from app.core.database import utcnow
from app.core.deps import bad_request, forbidden, not_found
from app.models import (
    Attachment, Category, Escalation, MessageKind, Module, Role, SupportLevel, Tenant, Ticket,
    TicketActivity, TicketMessage, TicketStatus, User,
)
from app.models.enums import SUPPORT_ROLES
from app.services import sla
from app.services.catalog_rules import visible_catalog
from app.services.files import save_upload, validate_uploads

S = TicketStatus

# Manual status changes available to support staff (agents / customer admins).
# ASSIGNED and ESCALATED are reached only through the assign / escalate actions.
SUPPORT_TRANSITIONS: dict[TicketStatus, set[TicketStatus]] = {
    S.NEW: {S.OPEN, S.IN_PROGRESS, S.PENDING_CUSTOMER, S.RESOLVED},
    S.OPEN: {S.IN_PROGRESS, S.PENDING_CUSTOMER, S.RESOLVED},
    S.ASSIGNED: {S.IN_PROGRESS, S.PENDING_CUSTOMER, S.RESOLVED},
    S.IN_PROGRESS: {S.PENDING_CUSTOMER, S.RESOLVED},
    S.PENDING_CUSTOMER: {S.IN_PROGRESS, S.RESOLVED},
    S.ESCALATED: {S.IN_PROGRESS, S.PENDING_CUSTOMER, S.RESOLVED},
    S.REOPENED: {S.IN_PROGRESS, S.PENDING_CUSTOMER, S.RESOLVED},
    S.RESOLVED: {S.CLOSED, S.REOPENED},
    S.CLOSED: {S.REOPENED},
}
# Requesters may confirm a resolution (close) or reopen.
CUSTOMER_TRANSITIONS: dict[TicketStatus, set[TicketStatus]] = {
    S.RESOLVED: {S.CLOSED, S.REOPENED},
    S.CLOSED: {S.REOPENED},
}
STATUS_ORDER = list(TicketStatus)
INACTIVE_STATES = (S.RESOLVED, S.CLOSED)


def is_support(user: User) -> bool:
    return user.role in SUPPORT_ROLES


# --- visibility ---------------------------------------------------------------------------

def scope_tickets(stmt: Select, user: User) -> Select:
    """Restrict a ticket query to what the user may see. Tenant isolation is always applied."""
    if user.tenant_id is None:
        raise forbidden("Platform administrators do not access company tickets")
    stmt = stmt.where(Ticket.tenant_id == user.tenant_id)
    if user.role == Role.CUSTOMER_USER:
        stmt = stmt.where(Ticket.created_by_id == user.id)
    elif user.role == Role.SUPPORT_AGENT:
        queue = and_(
            Ticket.assigned_to_id.is_(None),
            or_(Ticket.support_level_id.is_(None), Ticket.support_level_id == user.support_level_id),
        )
        stmt = stmt.where(or_(Ticket.assigned_to_id == user.id, queue))
    return stmt


def get_ticket(db: Session, user: User, ticket_id: int, lock: bool = False) -> Ticket:
    stmt = scope_tickets(select(Ticket).where(Ticket.id == ticket_id), user)
    if lock:
        stmt = stmt.with_for_update(of=Ticket)
    ticket = db.scalars(stmt).unique().first()
    if not ticket:
        raise not_found("Ticket")
    return ticket


# --- helpers ------------------------------------------------------------------------------

def log_activity(db: Session, t: Ticket, actor: User | None, action: str, details: dict | None = None,
                 internal: bool = False) -> None:
    db.add(TicketActivity(tenant_id=t.tenant_id, ticket_id=t.id, actor_id=actor.id if actor else None,
                          action=action, details=details or {}, is_internal=internal))


def _ref(obj, attr: str = "full_name") -> dict | None:
    return {"id": obj.id, "name": getattr(obj, attr)} if obj else None


def allowed_transitions(t: Ticket, user: User) -> list[TicketStatus]:
    if is_support(user):
        allowed = SUPPORT_TRANSITIONS.get(t.status, set())
    elif user.id == t.created_by_id:
        allowed = CUSTOMER_TRANSITIONS.get(t.status, set())
    else:
        allowed = set()
    return [s for s in STATUS_ORDER if s in allowed]


def validate_classification(db: Session, tenant_id: int, module_id: int, submodule_id: int | None,
                            category_id: int, subcategory_id: int | None) -> None:
    def check(model, item_id, parent_id, label):
        item = db.get(model, item_id)
        if not item or not item.is_active or not visible_catalog(item, tenant_id):
            raise bad_request(f"Invalid {label}")
        if parent_id is None and item.parent_id is not None:
            raise bad_request(f"Invalid {label}")
        if parent_id is not None and item.parent_id != parent_id:
            raise bad_request(f"The selected {label} does not belong to the chosen parent")

    check(Module, module_id, None, "module")
    if submodule_id is not None:
        check(Module, submodule_id, module_id, "submodule")
    check(Category, category_id, None, "category")
    if subcategory_id is not None:
        check(Category, subcategory_id, category_id, "subcategory")


async def _store_attachments(db: Session, t: Ticket, actor: User, files: list[UploadFile],
                             message: TicketMessage | None, internal: bool) -> list[Attachment]:
    saved: list[Attachment] = []
    stored_paths = []
    try:
        for f in files:
            sf = await save_upload(t.tenant_id, f)
            stored_paths.append(sf.path)
            att = Attachment(
                tenant_id=t.tenant_id, ticket_id=t.id, message_id=message.id if message else None,
                uploaded_by_id=actor.id, is_internal=internal, original_filename=sf.original_filename,
                stored_filename=sf.stored_filename, content_type=sf.content_type, size_bytes=sf.size_bytes,
            )
            db.add(att)
            saved.append(att)
    except Exception:
        for p in stored_paths:
            p.unlink(missing_ok=True)
        raise
    if saved:
        log_activity(db, t, actor, "attachment_added",
                     {"files": [a.original_filename for a in saved]}, internal=internal)
    return saved


# --- actions ------------------------------------------------------------------------------

async def create_ticket(db: Session, actor: User, data, files: list[UploadFile]) -> Ticket:
    if actor.role not in (Role.CUSTOMER_USER, Role.CUSTOMER_ADMIN):
        raise forbidden("Only customer users and customer admins can raise tickets")
    files = validate_uploads(files)
    validate_classification(db, actor.tenant_id, data.module_id, data.submodule_id,
                            data.category_id, data.subcategory_id)

    tenant = db.scalar(select(Tenant).where(Tenant.id == actor.tenant_id).with_for_update())
    tenant.ticket_seq += 1
    number = tenant.ticket_seq
    now = utcnow()
    ticket = Ticket(
        tenant_id=tenant.id, number=number, code=f"{tenant.code}-{number:06d}",
        subject=data.subject, description=data.description,
        module_id=data.module_id, submodule_id=data.submodule_id,
        category_id=data.category_id, subcategory_id=data.subcategory_id,
        priority=data.priority, status=S.NEW, created_by_id=actor.id,
        created_at=now, updated_at=now,
    )
    sla.apply_policy(db, ticket)
    db.add(ticket)
    db.flush()
    log_activity(db, ticket, actor, "created", {"priority": ticket.priority.value, "status": S.NEW.value})
    try:
        await _store_attachments(db, ticket, actor, files, None, internal=False)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return ticket


def change_status(db: Session, t: Ticket, actor: User, new: TicketStatus, comment: str | None = None,
                  now: datetime | None = None) -> None:
    if new not in allowed_transitions(t, actor):
        raise bad_request(f"Cannot change status from '{t.status.value}' to '{new.value}'")
    _apply_status(db, t, actor, new, comment, now or utcnow())


def _apply_status(db: Session, t: Ticket, actor: User | None, new: TicketStatus, comment: str | None,
                  now: datetime, auto: bool = False) -> None:
    old = t.status
    if old == S.PENDING_CUSTOMER:
        sla.resume(t, now)
    if new == S.PENDING_CUSTOMER:
        sla.pause(t, now)
    elif new == S.RESOLVED:
        sla.mark_resolved(t, now)
    elif new == S.CLOSED:
        t.closed_at = now
    elif new == S.REOPENED:
        sla.mark_reopened(t, now)
    t.status = new
    t.updated_at = now
    details = {"from": old.value, "to": new.value}
    if comment:
        details["comment"] = comment
    if auto:
        details["automatic"] = True
    log_activity(db, t, actor, "status_changed", details)


def assign(db: Session, t: Ticket, actor: User, assignee_id: int | None) -> None:
    if t.status in INACTIVE_STATES:
        raise bad_request("Reopen the ticket before changing its assignment")
    if assignee_id is None:
        if actor.role != Role.CUSTOMER_ADMIN:
            raise forbidden("Only a customer admin can unassign tickets")
        if t.assigned_to_id is None:
            raise bad_request("Ticket is not assigned")
        previous = t.assigned_to
        t.assigned_to_id = None
        t.assigned_to = None
        log_activity(db, t, actor, "unassigned", {"from": _ref(previous)})
        if t.status == S.ASSIGNED:
            _apply_status(db, t, actor, S.OPEN, None, utcnow(), auto=True)
        t.updated_at = utcnow()
        return

    assignee = db.get(User, assignee_id)
    if (not assignee or assignee.tenant_id != t.tenant_id or assignee.role != Role.SUPPORT_AGENT
            or not assignee.is_active):
        raise bad_request("Assignee must be an active support agent of this company")
    if assignee.id == t.assigned_to_id:
        raise bad_request("Ticket is already assigned to this agent")
    previous = t.assigned_to
    t.assigned_to_id = assignee.id
    t.assigned_to = assignee
    if assignee.support_level_id:
        t.support_level_id = assignee.support_level_id
    log_activity(db, t, actor, "reassigned" if previous else "assigned",
                 {"from": _ref(previous), "to": _ref(assignee)})
    if t.status in (S.NEW, S.OPEN, S.REOPENED):
        _apply_status(db, t, actor, S.ASSIGNED, None, utcnow(), auto=True)
    t.updated_at = utcnow()


def escalate(db: Session, t: Ticket, actor: User, reason: str, to_level_id: int | None,
             to_assignee_id: int | None) -> Escalation:
    if t.status in INACTIVE_STATES:
        raise bad_request("Resolved or closed tickets cannot be escalated")

    to_level = None
    if to_level_id is not None:
        to_level = db.get(SupportLevel, to_level_id)
        if not to_level or to_level.tenant_id != t.tenant_id or not to_level.is_active:
            raise bad_request("Invalid support level")
    to_assignee = None
    if to_assignee_id is not None:
        to_assignee = db.get(User, to_assignee_id)
        if (not to_assignee or to_assignee.tenant_id != t.tenant_id or to_assignee.role != Role.SUPPORT_AGENT
                or not to_assignee.is_active):
            raise bad_request("Escalation target must be an active support agent of this company")
        if to_assignee.id == t.assigned_to_id:
            raise bad_request("Ticket is already assigned to this agent")
        if to_level and to_assignee.support_level_id != to_level.id:
            raise bad_request("The selected agent does not belong to the selected support level")
        to_level = to_level or to_assignee.support_level

    from_level = t.support_level or (t.assigned_to.support_level if t.assigned_to else None)
    if from_level and to_level and to_level.rank <= from_level.rank:
        raise bad_request("Escalation must go to a higher support level than the current one")
    if from_level and to_level is None:
        raise bad_request("The selected agent has no support level; escalate to a higher level instead")

    previous = t.assigned_to
    esc = Escalation(
        tenant_id=t.tenant_id, ticket_id=t.id, escalated_by_id=actor.id, reason=reason,
        from_assignee_id=previous.id if previous else None, to_assignee_id=to_assignee.id if to_assignee else None,
        from_level_id=from_level.id if from_level else None, to_level_id=to_level.id if to_level else None,
    )
    db.add(esc)
    t.assigned_to_id = to_assignee.id if to_assignee else None
    t.assigned_to = to_assignee
    t.support_level_id = to_level.id if to_level else None
    t.support_level = to_level
    t.escalation_count += 1
    log_activity(db, t, actor, "escalated", {
        "reason": reason,
        "from_assignee": _ref(previous), "to_assignee": _ref(to_assignee),
        "from_level": _ref(from_level, "name"), "to_level": _ref(to_level, "name"),
    }, internal=True)
    if t.status != S.ESCALATED:
        _apply_status(db, t, actor, S.ESCALATED, None, utcnow(), auto=True)
    return esc


async def add_message(db: Session, t: Ticket, actor: User, body: str, kind: MessageKind,
                      files: list[UploadFile]) -> TicketMessage:
    files = validate_uploads(files)
    body = (body or "").strip()
    if not body and not files:
        raise bad_request("Message cannot be empty")
    if len(body) > 20000:
        raise bad_request("Message is too long")
    if t.status == S.CLOSED:
        raise bad_request("This ticket is closed. Reopen it to continue the conversation.")
    support = is_support(actor)
    if kind == MessageKind.INTERNAL_NOTE and not support:
        raise forbidden("Only support staff can add internal notes")
    if not support and t.status == S.RESOLVED:
        raise bad_request("This ticket is resolved. Reopen it if the issue persists.")

    now = utcnow()
    msg = TicketMessage(tenant_id=t.tenant_id, ticket_id=t.id, author_id=actor.id, author_role=actor.role,
                        kind=kind, body=body, created_at=now)
    db.add(msg)
    db.flush()
    internal = kind == MessageKind.INTERNAL_NOTE
    log_activity(db, t, actor, "note_added" if internal else "reply_added", {"message_id": msg.id}, internal=internal)

    requester_reply = not internal and (actor.id == t.created_by_id or actor.role == Role.CUSTOMER_USER)
    support_reply = not internal and support and not requester_reply
    if support_reply:
        if t.first_response_at is None:
            t.first_response_at = now
        if t.status == S.NEW:
            _apply_status(db, t, actor, S.OPEN, None, now, auto=True)
    elif requester_reply and t.status == S.PENDING_CUSTOMER:
        _apply_status(db, t, actor, S.IN_PROGRESS, None, now, auto=True)
    t.updated_at = now

    try:
        await _store_attachments(db, t, actor, files, msg, internal=internal)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return msg


def update_fields(db: Session, t: Ticket, actor: User, data) -> None:
    if not is_support(actor):
        raise forbidden("Only support staff can edit ticket details")
    if t.status == S.CLOSED:
        raise bad_request("Closed tickets cannot be edited")
    module_id = data.module_id or t.module_id
    category_id = data.category_id or t.category_id
    submodule_id = None if data.clear_submodule else (
        data.submodule_id if data.submodule_id is not None else (t.submodule_id if module_id == t.module_id else None))
    subcategory_id = None if data.clear_subcategory else (
        data.subcategory_id if data.subcategory_id is not None else (
            t.subcategory_id if category_id == t.category_id else None))
    validate_classification(db, t.tenant_id, module_id, submodule_id, category_id, subcategory_id)

    changes: dict = {}
    for field, value in (("subject", data.subject), ("description", data.description)):
        if value is not None and value != getattr(t, field):
            changes[field] = {"from": getattr(t, field) if field == "subject" else None,
                              "to": value if field == "subject" else None}
            setattr(t, field, value)
    for field, value in (("module_id", module_id), ("submodule_id", submodule_id),
                         ("category_id", category_id), ("subcategory_id", subcategory_id)):
        if value != getattr(t, field):
            changes[field] = {"from": getattr(t, field), "to": value}
            setattr(t, field, value)
    if data.priority is not None and data.priority != t.priority:
        changes["priority"] = {"from": t.priority.value, "to": data.priority.value}
        t.priority = data.priority
        sla.apply_policy(db, t)  # new targets for the new priority; clocks keep running
    if changes:
        t.updated_at = utcnow()
        # Catalog relationships must be reloaded after id changes.
        for rel in ("module", "submodule", "category", "subcategory"):
            db.expire(t, [rel])
        log_activity(db, t, actor, "updated", changes)
