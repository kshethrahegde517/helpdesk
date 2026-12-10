from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, model_validator

from app.models import MessageKind, Priority, Role, SlaState, TicketStatus
from app.schemas.common import ORMModel


class NamedRef(BaseModel):
    id: int
    name: str


class SlaOut(BaseModel):
    state: SlaState
    response_state: SlaState
    resolution_state: SlaState
    response_due_at: datetime
    resolution_due_at: datetime
    response_completed: bool
    resolution_completed: bool
    paused: bool
    response_minutes: int
    resolution_minutes: int


class TicketListItem(BaseModel):
    id: int
    code: str
    subject: str
    status: TicketStatus
    priority: Priority
    module: NamedRef
    category: NamedRef
    created_by: NamedRef
    assigned_to: NamedRef | None
    support_level: NamedRef | None
    escalation_count: int
    created_at: datetime
    updated_at: datetime
    sla: SlaOut


class AttachmentOut(ORMModel):
    id: int
    message_id: int | None
    original_filename: str
    content_type: str
    size_bytes: int
    is_internal: bool
    created_at: datetime
    uploaded_by_name: str = ""


class MessageOut(BaseModel):
    id: int
    kind: MessageKind
    body: str
    author: NamedRef
    author_role: Role
    is_support: bool
    created_at: datetime
    attachments: list[AttachmentOut] = []


class ActivityOut(BaseModel):
    id: int
    action: str
    actor: NamedRef | None
    details: dict
    is_internal: bool
    created_at: datetime


class EscalationOut(BaseModel):
    id: int
    ticket_id: int
    ticket_code: str
    ticket_subject: str
    ticket_status: TicketStatus
    reason: str
    escalated_by: NamedRef
    from_assignee: NamedRef | None
    to_assignee: NamedRef | None
    from_level: NamedRef | None
    to_level: NamedRef | None
    created_at: datetime


class AllowedActions(BaseModel):
    status_transitions: list[TicketStatus]
    can_reply: bool
    can_add_note: bool
    can_edit: bool
    can_assign: bool
    can_unassign: bool
    can_escalate: bool


class TicketDetail(TicketListItem):
    description: str
    submodule: NamedRef | None
    subcategory: NamedRef | None
    first_response_at: datetime | None
    resolved_at: datetime | None
    closed_at: datetime | None
    messages: list[MessageOut]
    attachments: list[AttachmentOut]  # attachments added at ticket creation
    activities: list[ActivityOut]
    escalations: list[EscalationOut]
    actions: AllowedActions
    server_time: datetime


class TicketUpdate(BaseModel):
    subject: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=255)] | None = None
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20000)] | None = None
    module_id: int | None = None
    submodule_id: int | None = None
    category_id: int | None = None
    subcategory_id: int | None = None
    priority: Priority | None = None
    clear_submodule: bool = False
    clear_subcategory: bool = False


class StatusChange(BaseModel):
    status: TicketStatus
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None


class AssignIn(BaseModel):
    assignee_id: int | None = None


class EscalateIn(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=2000)]
    to_level_id: int | None = None
    to_assignee_id: int | None = None

    @model_validator(mode="after")
    def _target(self) -> "EscalateIn":
        if self.to_level_id is None and self.to_assignee_id is None:
            raise ValueError("Choose a support level or an agent to escalate to")
        return self


class TicketCreateFields(BaseModel):
    subject: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=255)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20000)]
    module_id: int
    submodule_id: int | None = None
    category_id: int
    subcategory_id: int | None = None
    priority: Priority = Field(default=Priority.MEDIUM)
