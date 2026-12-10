from sqlalchemy import Boolean, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin


class _CatalogMixin(TimestampMixin):
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Module(Base, _CatalogMixin):
    """Product module (parent_id NULL) or submodule. tenant_id NULL = shared by all companies."""

    __tablename__ = "modules"
    __table_args__ = (
        Index("uq_module_scope_name", "tenant_id", "parent_id", "name", unique=True,
              postgresql_nulls_not_distinct=True),
    )

    tenant_id: Mapped[int | None] = mapped_column(ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("modules.id", ondelete="CASCADE"), index=True)


class Category(Base, _CatalogMixin):
    """Ticket category (parent_id NULL) or subcategory. tenant_id NULL = shared by all companies."""

    __tablename__ = "categories"
    __table_args__ = (
        Index("uq_category_scope_name", "tenant_id", "parent_id", "name", unique=True,
              postgresql_nulls_not_distinct=True),
    )

    tenant_id: Mapped[int | None] = mapped_column(ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id", ondelete="CASCADE"), index=True)
