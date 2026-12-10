from datetime import timedelta

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import select

from app.core.config import settings
from app.core.database import utcnow
from app.core.deps import DB, SessionUser, bad_request
from app.core.security import create_access_token, hash_password, verify_password
from app.models import User
from app.schemas.user import ChangePasswordIn, LoginIn, UserOut
from app.services.audit import record_audit

router = APIRouter(prefix="/auth", tags=["auth"])

_INVALID = HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
# Used to keep timing similar when the email does not exist.
_DUMMY_HASH = hash_password("dummy-password-1")


def _set_session_cookie(response: Response, user: User) -> None:
    response.set_cookie(
        key=settings.cookie_name,
        value=create_access_token(user.id, user.token_version),
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=settings.access_token_minutes * 60,
        path="/",
    )


@router.post("/login", response_model=UserOut)
def login(data: LoginIn, response: Response, db: DB) -> UserOut:
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if not user:
        verify_password(data.password, _DUMMY_HASH)
        raise _INVALID

    now = utcnow()
    if user.locked_until and user.locked_until > now:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed attempts. Try again later.",
        )

    if not verify_password(data.password, user.password_hash):
        user.failed_login_count += 1
        if user.failed_login_count >= settings.max_failed_logins:
            user.locked_until = now + timedelta(minutes=settings.lockout_minutes)
            user.failed_login_count = 0
            record_audit(db, user, "account_locked", "user", user.id, user.tenant_id)
        db.commit()
        raise _INVALID

    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account is deactivated")
    if user.tenant_id is not None and not user.tenant.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your company account is deactivated")

    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    record_audit(db, user, "login", "user", user.id, user.tenant_id)
    db.commit()
    _set_session_cookie(response, user)
    return UserOut.from_user(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(user: SessionUser, response: Response, db: DB) -> None:
    user.token_version += 1  # invalidate the current token server-side
    record_audit(db, user, "logout", "user", user.id, user.tenant_id)
    db.commit()
    response.delete_cookie(settings.cookie_name, path="/")


@router.get("/me", response_model=UserOut)
def me(user: SessionUser) -> UserOut:
    return UserOut.from_user(user)


@router.post("/change-password", response_model=UserOut)
def change_password(data: ChangePasswordIn, user: SessionUser, response: Response, db: DB) -> UserOut:
    if not verify_password(data.current_password, user.password_hash):
        raise bad_request("Current password is incorrect")
    if data.current_password == data.new_password:
        raise bad_request("New password must be different from the current password")
    user.password_hash = hash_password(data.new_password)
    user.must_change_password = False
    user.token_version += 1
    record_audit(db, user, "password_changed", "user", user.id, user.tenant_id)
    db.commit()
    _set_session_cookie(response, user)  # re-issue for the new token version
    return UserOut.from_user(user)
