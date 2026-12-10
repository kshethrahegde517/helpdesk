from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, EmailStr, StringConstraints

from app.schemas.common import Name, ORMModel, Password

TenantCode = Annotated[
    str, StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^[A-Za-z][A-Za-z0-9]{1,9}$")
]


class InitialAdmin(BaseModel):
    full_name: Name
    email: EmailStr
    password: Password


class TenantCreate(BaseModel):
    name: Name
    code: TenantCode
    admin: InitialAdmin


class TenantUpdate(BaseModel):
    name: Name | None = None
    is_active: bool | None = None


class TenantOut(ORMModel):
    id: int
    name: str
    code: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
    user_count: int = 0
    ticket_count: int = 0
    open_ticket_count: int = 0
