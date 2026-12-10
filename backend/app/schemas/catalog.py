from typing import Annotated

from pydantic import BaseModel, StringConstraints

from app.schemas.common import ORMModel

CatalogName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


class CatalogCreate(BaseModel):
    name: CatalogName
    description: Description | None = None
    parent_id: int | None = None


class CatalogUpdate(BaseModel):
    name: CatalogName | None = None
    description: Description | None = None
    is_active: bool | None = None


class CatalogNode(ORMModel):
    id: int
    name: str
    description: str | None
    is_active: bool
    parent_id: int | None
    tenant_id: int | None
    is_shared: bool = False
    children: list["CatalogNode"] = []
