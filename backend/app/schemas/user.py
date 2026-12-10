from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, EmailStr, Field, StringConstraints

from app.models import Role, User
from app.schemas.common import Name, ORMModel, Password


class UserOut(ORMModel):
    id: int
    email: str
    full_name: str
    role: Role
    tenant_id: int | None
    tenant_name: str | None = None
    support_level_id: int | None
    support_level_name: str | None = None
    is_active: bool
    must_change_password: bool
    last_login_at: datetime | None
    created_at: datetime

    @classmethod
    def from_user(cls, u: User) -> "UserOut":
        out = cls.model_validate(u)
        out.tenant_name = u.tenant.name if u.tenant else None
        out.support_level_name = u.support_level.name if u.support_level else None
        return out


class UserRef(ORMModel):
    id: int
    full_name: str
    email: str


class UserCreate(BaseModel):
    email: EmailStr
    full_name: Name
    role: Role
    password: Password
    support_level_id: int | None = None
    # Super Admin only: target company (omit to create a platform Super Admin).
    tenant_id: int | None = None


class UserUpdate(BaseModel):
    full_name: Name | None = None
    role: Role | None = None
    support_level_id: int | None = None
    is_active: bool | None = None
    # Explicitly clear support level (since None means "not provided").
    clear_support_level: bool = False


class PasswordReset(BaseModel):
    new_password: Password


class LoginIn(BaseModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=3, max_length=255)]
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: Password


class SupportLevelIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    rank: int = Field(ge=1, le=100)
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    is_active: bool = True


class SupportLevelOut(ORMModel):
    id: int
    name: str
    rank: int
    description: str | None
    is_active: bool
    agent_count: int = 0
