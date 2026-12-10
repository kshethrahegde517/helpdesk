from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin
from app.models.enums import Priority, enum_type


class SlaPolicy(Base, TimestampMixin):
    """SLA limits per priority. tenant_id NULL = platform default; otherwise a company override."""

    __tablename__ = "sla_policies"
    __table_args__ = (
        Index("uq_sla_scope_priority", "tenant_id", "priority", unique=True, postgresql_nulls_not_distinct=True),
        CheckConstraint("first_response_minutes > 0", name="ck_sla_frt_positive"),
        CheckConstraint("resolution_minutes >= first_response_minutes", name="ck_sla_res_ge_frt"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    tenant_id: Mapped[int | None] = mapped_column(ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    priority: Mapped[Priority] = mapped_column(enum_type(Priority), nullable=False)
    first_response_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    resolution_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
