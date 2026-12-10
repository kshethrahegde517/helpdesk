from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditLog, User


def record_audit(
    db: Session,
    actor: User | None,
    action: str,
    entity_type: str,
    entity_id: int | None = None,
    tenant_id: int | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    """Append an administrative audit entry. Caller commits."""
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_id=actor.id if actor else None,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            details=details or {},
        )
    )
