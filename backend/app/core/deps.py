from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import decode_access_token
from app.models import Role, User
from app.models.enums import SUPPORT_ROLES

DB = Annotated[Session, Depends(get_db)]

_UNAUTH = HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")


def _token_from_request(request: Request) -> str | None:
    token = request.cookies.get(settings.cookie_name)
    if token:
        return token
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return None


def get_session_user(request: Request, db: DB) -> User:
    """Authenticated user, even if a password change is still pending."""
    token = _token_from_request(request)
    payload = decode_access_token(token) if token else None
    if not payload:
        raise _UNAUTH
    try:
        user = db.get(User, int(payload["sub"]))
    except (KeyError, ValueError):
        raise _UNAUTH from None
    if not user or not user.is_active or user.token_version != payload.get("tv"):
        raise _UNAUTH
    if user.tenant_id is not None and not user.tenant.is_active:
        raise _UNAUTH
    request.state.user_id = user.id
    return user


SessionUser = Annotated[User, Depends(get_session_user)]


def get_current_user(user: SessionUser) -> User:
    """Authenticated user who has completed any mandatory password change."""
    if user.must_change_password:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Password change required")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_roles(*roles: Role) -> Callable[[User], User]:
    def checker(user: CurrentUser) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not have permission for this action")
        return user

    return checker


SuperAdmin = Annotated[User, Depends(require_roles(Role.SUPER_ADMIN))]
CustomerAdmin = Annotated[User, Depends(require_roles(Role.CUSTOMER_ADMIN))]
Admin = Annotated[User, Depends(require_roles(Role.SUPER_ADMIN, Role.CUSTOMER_ADMIN))]
SupportStaff = Annotated[User, Depends(require_roles(*SUPPORT_ROLES))]
AnyStaff = Annotated[
    User, Depends(require_roles(Role.SUPER_ADMIN, Role.CUSTOMER_ADMIN, Role.SUPPORT_AGENT))
]
TenantMember = Annotated[
    User, Depends(require_roles(Role.CUSTOMER_ADMIN, Role.SUPPORT_AGENT, Role.CUSTOMER_USER))
]


def not_found(what: str = "Resource") -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{what} not found")


def bad_request(msg: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)


def forbidden(msg: str = "You do not have permission for this action") -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=msg)


def conflict(msg: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=msg)
