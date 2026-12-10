import os
import shutil
import tempfile
from pathlib import Path

import pytest
from dotenv import dotenv_values

# Point the app at the test database and a temp upload folder before it is imported.
_env = dotenv_values(Path(__file__).resolve().parents[1] / ".env")
_test_url = os.environ.get("TEST_DATABASE_URL") or _env.get("TEST_DATABASE_URL")
if not _test_url:
    raise RuntimeError("TEST_DATABASE_URL must be set to run tests")
os.environ["DATABASE_URL"] = _test_url
_UPLOADS = tempfile.mkdtemp(prefix="helpdesk-test-uploads-")
os.environ["UPLOAD_DIR"] = _UPLOADS

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.database import SessionLocal, engine  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Role, User  # noqa: E402

PASSWORD = "Passw0rd!"
TABLES = ["attachments", "ticket_activities", "ticket_messages", "escalations", "tickets", "audit_logs",
          "users", "support_levels", "modules", "categories", "sla_policies", "tenants"]


@pytest.fixture(scope="session", autouse=True)
def _schema():
    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "alembic"))
    command.upgrade(cfg, "head")
    with engine.connect() as conn:
        defaults = conn.execute(text("SELECT priority, first_response_minutes, resolution_minutes FROM sla_policies")).all()
    yield defaults
    shutil.rmtree(_UPLOADS, ignore_errors=True)


@pytest.fixture(autouse=True)
def _clean(_schema):
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {', '.join(TABLES)} RESTART IDENTITY CASCADE"))
        for p, f, r in _schema:
            conn.execute(text("INSERT INTO sla_policies (tenant_id, priority, first_response_minutes, resolution_minutes,"
                              " created_at, updated_at) VALUES (NULL, :p, :f, :r, now(), now())"),
                         {"p": p, "f": f, "r": r})
    yield


class Api:
    """A logged-in HTTP client."""

    def __init__(self, email: str, password: str = PASSWORD, change_to: str | None = None):
        self.client = TestClient(app)
        r = self.client.post("/api/auth/login", json={"email": email, "password": password})
        assert r.status_code == 200, r.text
        self.user = r.json()
        if self.user["must_change_password"]:
            new = change_to or PASSWORD + "x1"
            r = self.client.post("/api/auth/change-password", json={"current_password": password, "new_password": new})
            assert r.status_code == 200, r.text
            self.user = r.json()

    def __getattr__(self, name):
        return getattr(self.client, name)


@pytest.fixture
def superadmin() -> Api:
    with SessionLocal() as db:
        db.add(User(email="root@platform.com", full_name="Root Admin", role=Role.SUPER_ADMIN,
                    password_hash=hash_password(PASSWORD)))
        db.commit()
    return Api("root@platform.com")


def make_tenant(sa: Api, name: str, code: str) -> tuple[dict, Api]:
    email = f"admin@{code.lower()}.com"
    r = sa.post("/api/tenants", json={"name": name, "code": code,
                                      "admin": {"full_name": f"{name} Admin", "email": email, "password": PASSWORD}})
    assert r.status_code == 201, r.text
    return r.json(), Api(email)


def make_user(admin: Api, email: str, role: str, **extra) -> Api:
    r = admin.post("/api/users", json={"email": email, "full_name": email.split("@")[0].title(), "role": role,
                                       "password": PASSWORD, **extra})
    assert r.status_code == 201, r.text
    return Api(email)


@pytest.fixture
def world(superadmin):
    """Two companies, each with admin, agent and customer user, plus a shared module/category."""
    m = superadmin.post("/api/catalog/modules", json={"name": "Billing"}).json()
    c = superadmin.post("/api/catalog/categories", json={"name": "Bug"}).json()
    ta, a_admin = make_tenant(superadmin, "Acme Corp", "ACME")
    tb, b_admin = make_tenant(superadmin, "Globex", "GLBX")
    return {
        "sa": superadmin, "module": m, "category": c,
        "A": {"tenant": ta, "admin": a_admin, "agent": make_user(a_admin, "agent@acme.com", "support_agent"),
              "user": make_user(a_admin, "user@acme.com", "customer_user"),
              "user2": make_user(a_admin, "user2@acme.com", "customer_user")},
        "B": {"tenant": tb, "admin": b_admin, "agent": make_user(b_admin, "agent@glbx.com", "support_agent"),
              "user": make_user(b_admin, "user@glbx.com", "customer_user")},
    }


def new_ticket(api: Api, world: dict, priority: str = "medium", files=None, **extra) -> dict:
    data = {"subject": "Cannot print invoice", "description": "Printing fails with error 500",
            "module_id": str(world["module"]["id"]), "category_id": str(world["category"]["id"]),
            "priority": priority, **extra}
    r = api.post("/api/tickets", data=data, files=files or [])
    assert r.status_code == 201, r.text
    return r.json()
