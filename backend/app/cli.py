"""Administrative commands.

    python -m app.cli create-superadmin --email admin@example.com --name "Platform Admin"

The password is read interactively (or from HELPDESK_ADMIN_PASSWORD for automation).
"""

import argparse
import getpass
import os
import sys

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import select

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import Role, User
from app.schemas.common import Password
from app.services.audit import record_audit


def create_superadmin(email: str, name: str) -> int:
    password = os.environ.get("HELPDESK_ADMIN_PASSWORD") or getpass.getpass("Password: ")
    if "HELPDESK_ADMIN_PASSWORD" not in os.environ and getpass.getpass("Confirm password: ") != password:
        print("Passwords do not match", file=sys.stderr)
        return 1
    try:
        TypeAdapter(Password).validate_python(password)
    except ValidationError as e:
        print(e.errors()[0]["msg"].removeprefix("Value error, "), file=sys.stderr)
        return 1
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == email.lower())):
            print("A user with this email already exists", file=sys.stderr)
            return 1
        user = User(email=email.lower(), full_name=name, role=Role.SUPER_ADMIN, password_hash=hash_password(password))
        db.add(user)
        db.flush()
        record_audit(db, None, "created", "user", user.id, None, {"email": user.email, "role": "super_admin", "via": "cli"})
        db.commit()
        print(f"Super Admin created: {user.email}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("create-superadmin", help="Create a platform Super Admin account")
    p.add_argument("--email", required=True)
    p.add_argument("--name", required=True)
    args = parser.parse_args()
    if args.cmd == "create-superadmin":
        return create_superadmin(args.email, args.name)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
