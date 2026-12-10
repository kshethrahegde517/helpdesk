from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Query, UploadFile, status
from pydantic import ValidationError
from sqlalchemy import asc, case, desc, func, or_, select

from app.core.database import utcnow
from app.core.deps import DB, SupportStaff, TenantMember, bad_request
from app.models import (
    Attachment, Escalation, MessageKind, Priority, Role, SlaState, Ticket, TicketActivity, TicketMessage,
    TicketStatus, User,
)
from app.schemas.common import Page
from app.schemas.ticket import (
    ActivityOut, AllowedActions, AssignIn, AttachmentOut, EscalateIn, EscalationOut, MessageOut, NamedRef,
    SlaOut, StatusChange, TicketCreateFields, TicketDetail, TicketListItem, TicketUpdate,
)
from app.services import tickets as svc
from app.services.sla import RANK, compute_sla, sla_rank_sql

router = APIRouter(prefix="/tickets", tags=["tickets"])

PRIORITY_RANK = case(
    (Ticket.priority == Priority.CRITICAL, 4), (Ticket.priority == Priority.HIGH, 3),
    (Ticket.priority == Priority.MEDIUM, 2), else_=1,
)


def _named(obj, attr: str = "name") -> NamedRef | None:
    return NamedRef(id=obj.id, name=getattr(obj, attr)) if obj else None


def to_list_item(t: Ticket, now: datetime) -> TicketListItem:
    return TicketListItem(
        id=t.id, code=t.code, subject=t.subject, status=t.status, priority=t.priority,
        module=_named(t.module), category=_named(t.category),
        created_by=_named(t.created_by, "full_name"), assigned_to=_named(t.assigned_to, "full_name"),
        support_level=_named(t.support_level), escalation_count=t.escalation_count,
        created_at=t.created_at, updated_at=t.updated_at, sla=SlaOut(**compute_sla(t, now).__dict__),
    )


def escalation_out(e: Escalation) -> EscalationOut:
    return EscalationOut(
        id=e.id, ticket_id=e.ticket_id, ticket_code=e.ticket.code, ticket_subject=e.ticket.subject,
        ticket_status=e.ticket.status, reason=e.reason, escalated_by=_named(e.escalated_by, "full_name"),
        from_assignee=_named(e.from_assignee, "full_name"), to_assignee=_named(e.to_assignee, "full_name"),
        from_level=_named(e.from_level), to_level=_named(e.to_level), created_at=e.created_at,
    )


def _day_start(d: date) -> datetime:
    return datetime.combine(d, time.min, tzinfo=timezone.utc)


@router.get("", response_model=Page[TicketListItem])
def list_tickets(
    user: TenantMember,
    db: DB,
    q: str | None = None,
    status_: Annotated[list[TicketStatus] | None, Query(alias="status")] = None,
    priority: Annotated[list[Priority] | None, Query()] = None,
    module_id: int | None = None,
    category_id: int | None = None,
    assigned_to_id: int | None = None,
    unassigned: bool = False,
    created_by_me: bool = False,
    escalated: bool | None = None,
    sla_state: SlaState | None = None,
    active_only: bool = False,
    created_from: date | None = None,
    created_to: date | None = None,
    sort: Literal["created_at", "updated_at", "priority", "status", "code", "sla"] = "created_at",
    order: Literal["asc", "desc"] = "desc",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> Page[TicketListItem]:
    now = utcnow()
    stmt = svc.scope_tickets(select(Ticket), user)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Ticket.code.ilike(like), Ticket.subject.ilike(like), Ticket.description.ilike(like)))
    if status_:
        stmt = stmt.where(Ticket.status.in_(status_))
    if active_only:
        stmt = stmt.where(Ticket.status.not_in(svc.INACTIVE_STATES))
    if priority:
        stmt = stmt.where(Ticket.priority.in_(priority))
    if module_id:
        stmt = stmt.where(or_(Ticket.module_id == module_id, Ticket.submodule_id == module_id))
    if category_id:
        stmt = stmt.where(or_(Ticket.category_id == category_id, Ticket.subcategory_id == category_id))
    if assigned_to_id:
        stmt = stmt.where(Ticket.assigned_to_id == assigned_to_id)
    if unassigned:
        stmt = stmt.where(Ticket.assigned_to_id.is_(None))
    if created_by_me:
        stmt = stmt.where(Ticket.created_by_id == user.id)
    if escalated is not None:
        stmt = stmt.where(Ticket.escalation_count > 0 if escalated else Ticket.escalation_count == 0)
    if sla_state:
        stmt = stmt.where(sla_rank_sql(now) == RANK[sla_state])
    if created_from:
        stmt = stmt.where(Ticket.created_at >= _day_start(created_from))
    if created_to:
        stmt = stmt.where(Ticket.created_at < _day_start(created_to) + timedelta(days=1))

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    sort_col = {
        "created_at": Ticket.created_at, "updated_at": Ticket.updated_at, "priority": PRIORITY_RANK,
        "status": Ticket.status, "code": Ticket.number, "sla": sla_rank_sql(now),
    }[sort]
    direction = desc if order == "desc" else asc
    rows = db.scalars(
        stmt.order_by(direction(sort_col), desc(Ticket.id)).offset((page - 1) * page_size).limit(page_size)
    ).unique().all()
    return Page(items=[to_list_item(t, now) for t in rows], total=total, page=page, page_size=page_size)


def build_detail(db: DB, t: Ticket, user: User) -> TicketDetail:
    now = utcnow()
    support = svc.is_support(user)

    msg_stmt = select(TicketMessage).where(TicketMessage.ticket_id == t.id)
    att_stmt = select(Attachment).where(Attachment.ticket_id == t.id)
    act_stmt = select(TicketActivity).where(TicketActivity.ticket_id == t.id)
    if not support:
        msg_stmt = msg_stmt.where(TicketMessage.kind == MessageKind.REPLY)
        att_stmt = att_stmt.where(Attachment.is_internal.is_(False))
        act_stmt = act_stmt.where(TicketActivity.is_internal.is_(False))
    messages = db.scalars(msg_stmt.order_by(TicketMessage.created_at, TicketMessage.id)).unique().all()
    attachments = db.scalars(att_stmt.order_by(Attachment.id)).unique().all()
    activities = db.scalars(act_stmt.order_by(TicketActivity.created_at, TicketActivity.id)).unique().all()
    escalations = db.scalars(
        select(Escalation).where(Escalation.ticket_id == t.id).order_by(Escalation.created_at)
    ).unique().all() if support else []

    def att_out(a: Attachment) -> AttachmentOut:
        o = AttachmentOut.model_validate(a)
        o.uploaded_by_name = a.uploaded_by.full_name
        return o

    by_message: dict[int, list[AttachmentOut]] = {}
    ticket_level: list[AttachmentOut] = []
    for a in attachments:
        (by_message.setdefault(a.message_id, []) if a.message_id else ticket_level).append(att_out(a))

    msgs = [
        MessageOut(
            id=m.id, kind=m.kind, body=m.body, author=_named(m.author, "full_name"), author_role=m.author_role,
            is_support=m.author_role in (Role.CUSTOMER_ADMIN, Role.SUPPORT_AGENT) and m.author_id != t.created_by_id,
            created_at=m.created_at, attachments=by_message.get(m.id, []),
        )
        for m in messages
    ]
    acts = [
        ActivityOut(id=a.id, action=a.action, actor=_named(a.actor, "full_name"), details=a.details,
                    is_internal=a.is_internal, created_at=a.created_at)
        for a in activities
    ]
    active = t.status not in svc.INACTIVE_STATES
    actions = AllowedActions(
        status_transitions=svc.allowed_transitions(t, user),
        can_reply=t.status != TicketStatus.CLOSED and (support or t.status != TicketStatus.RESOLVED),
        can_add_note=support and t.status != TicketStatus.CLOSED,
        can_edit=support and t.status != TicketStatus.CLOSED,
        can_assign=support and active,
        can_unassign=user.role == Role.CUSTOMER_ADMIN and active and t.assigned_to_id is not None,
        can_escalate=support and active,
    )
    base = to_list_item(t, now)
    return TicketDetail(
        **base.model_dump(),
        description=t.description, submodule=_named(t.submodule), subcategory=_named(t.subcategory),
        first_response_at=t.first_response_at, resolved_at=t.resolved_at, closed_at=t.closed_at,
        messages=msgs, attachments=ticket_level, activities=acts,
        escalations=[escalation_out(e) for e in escalations], actions=actions, server_time=now,
    )


@router.post("", response_model=TicketDetail, status_code=status.HTTP_201_CREATED)
async def create_ticket(
    user: TenantMember,
    db: DB,
    subject: Annotated[str, Form()],
    description: Annotated[str, Form()],
    module_id: Annotated[int, Form()],
    category_id: Annotated[int, Form()],
    priority: Annotated[Priority, Form()] = Priority.MEDIUM,
    submodule_id: Annotated[int | None, Form()] = None,
    subcategory_id: Annotated[int | None, Form()] = None,
    files: Annotated[list[UploadFile], File()] = [],  # noqa: B006
) -> TicketDetail:
    try:
        data = TicketCreateFields(subject=subject, description=description, module_id=module_id,
                                  submodule_id=submodule_id, category_id=category_id,
                                  subcategory_id=subcategory_id, priority=priority)
    except ValidationError as e:
        raise bad_request("; ".join(f"{'.'.join(map(str, err['loc']))}: {err['msg']}" for err in e.errors())) from None
    ticket = await svc.create_ticket(db, user, data, files)
    return build_detail(db, svc.get_ticket(db, user, ticket.id), user)


@router.get("/{ticket_id}", response_model=TicketDetail)
def get_ticket(ticket_id: int, user: TenantMember, db: DB) -> TicketDetail:
    return build_detail(db, svc.get_ticket(db, user, ticket_id), user)


@router.patch("/{ticket_id}", response_model=TicketDetail)
def update_ticket(ticket_id: int, data: TicketUpdate, user: SupportStaff, db: DB) -> TicketDetail:
    t = svc.get_ticket(db, user, ticket_id, lock=True)
    svc.update_fields(db, t, user, data)
    db.commit()
    db.refresh(t)
    return build_detail(db, t, user)


@router.post("/{ticket_id}/status", response_model=TicketDetail | None)
def change_status(ticket_id: int, data: StatusChange, user: TenantMember, db: DB):
    t = svc.get_ticket(db, user, ticket_id, lock=True)
    svc.change_status(db, t, user, data.status, data.comment)
    db.commit()
    return _after_change(db, t, user)


def _after_change(db: DB, t: Ticket, user: User) -> TicketDetail | None:
    """Fresh detail view, or None when the action moved the ticket out of the user's view
    (e.g. an agent reassigned or escalated it to someone else)."""
    db.expire_all()
    fresh = db.scalars(svc.scope_tickets(select(Ticket).where(Ticket.id == t.id), user)).unique().first()
    return build_detail(db, fresh, user) if fresh else None


@router.post("/{ticket_id}/assign", response_model=TicketDetail | None)
def assign_ticket(ticket_id: int, data: AssignIn, user: SupportStaff, db: DB):
    t = svc.get_ticket(db, user, ticket_id, lock=True)
    svc.assign(db, t, user, data.assignee_id)
    db.commit()
    return _after_change(db, t, user)


@router.post("/{ticket_id}/escalate", response_model=TicketDetail | None)
def escalate_ticket(ticket_id: int, data: EscalateIn, user: SupportStaff, db: DB):
    t = svc.get_ticket(db, user, ticket_id, lock=True)
    svc.escalate(db, t, user, data.reason, data.to_level_id, data.to_assignee_id)
    db.commit()
    return _after_change(db, t, user)


@router.post("/{ticket_id}/messages", response_model=TicketDetail | None, status_code=status.HTTP_201_CREATED)
async def add_message(
    ticket_id: int,
    user: TenantMember,
    db: DB,
    body: Annotated[str, Form()] = "",
    kind: Annotated[MessageKind, Form()] = MessageKind.REPLY,
    files: Annotated[list[UploadFile], File()] = [],  # noqa: B006
):
    t = svc.get_ticket(db, user, ticket_id, lock=True)
    await svc.add_message(db, t, user, body, kind, files)
    return _after_change(db, t, user)


@router.get("/{ticket_id}/escalations", response_model=list[EscalationOut])
def ticket_escalations(ticket_id: int, user: SupportStaff, db: DB) -> list[EscalationOut]:
    t = svc.get_ticket(db, user, ticket_id)
    rows = db.scalars(select(Escalation).where(Escalation.ticket_id == t.id).order_by(Escalation.created_at)).unique().all()
    return [escalation_out(e) for e in rows]

