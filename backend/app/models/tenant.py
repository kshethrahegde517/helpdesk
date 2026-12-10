from sqlalchemy import Boolean, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin


class Tenant(Base, TimestampMixin):
    """A customer company: the unit of data isolation."""

    __tablename__ = "tenants"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    # Short immutable code, used as the ticket ID prefix (e.g. ACME-000123).
    code: Mapped[str] = mapped_column(String(10), unique=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Last issued ticket number; incremented under a row lock.
    ticket_seq: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
