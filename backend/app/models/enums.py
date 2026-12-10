from enum import StrEnum

from sqlalchemy import Enum as SAEnum


class Role(StrEnum):
    SUPER_ADMIN = "super_admin"
    CUSTOMER_ADMIN = "customer_admin"
    SUPPORT_AGENT = "support_agent"
    CUSTOMER_USER = "customer_user"


TENANT_ROLES = (Role.CUSTOMER_ADMIN, Role.SUPPORT_AGENT, Role.CUSTOMER_USER)
SUPPORT_ROLES = (Role.CUSTOMER_ADMIN, Role.SUPPORT_AGENT)


class Priority(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class TicketStatus(StrEnum):
    NEW = "new"
    OPEN = "open"
    ASSIGNED = "assigned"
    IN_PROGRESS = "in_progress"
    PENDING_CUSTOMER = "pending_customer"
    ESCALATED = "escalated"
    RESOLVED = "resolved"
    CLOSED = "closed"
    REOPENED = "reopened"


class MessageKind(StrEnum):
    REPLY = "reply"
    INTERNAL_NOTE = "internal_note"


class SlaState(StrEnum):
    WITHIN = "within_sla"
    AT_RISK = "at_risk"
    BREACHED = "breached"


def enum_type(enum_cls: type[StrEnum]) -> SAEnum:
    """Store enums as validated VARCHAR (simpler migrations than native PG enums)."""
    return SAEnum(
        enum_cls,
        native_enum=False,
        create_constraint=True,
        length=32,
        values_callable=lambda e: [m.value for m in e],
        name=f"{enum_cls.__name__.lower()}_enum",
    )
