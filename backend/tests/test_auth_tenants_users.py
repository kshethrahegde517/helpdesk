from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import PASSWORD, Api, make_tenant, make_user


def test_login_logout_and_session_invalidation(superadmin):
    assert superadmin.get("/api/auth/me").json()["role"] == "super_admin"
    token_cookie = superadmin.client.cookies.get("hd_session")
    assert superadmin.post("/api/auth/logout").status_code == 204
    # Re-using the old token after logout must fail (token version bumped).
    c = TestClient(app)
    c.cookies.set("hd_session", token_cookie)
    assert c.get("/api/auth/me").status_code == 401


def test_wrong_password_and_lockout(superadmin):
    c = TestClient(app)
    for _ in range(5):
        assert c.post("/api/auth/login", json={"email": "root@platform.com", "password": "nope"}).status_code == 401
    r = c.post("/api/auth/login", json={"email": "root@platform.com", "password": PASSWORD})
    assert r.status_code == 429


def test_must_change_password_gate(superadmin):
    superadmin.post("/api/tenants", json={"name": "Acme Corp", "code": "ACME", "admin": {
        "full_name": "Acme Admin", "email": "admin@acme.com", "password": PASSWORD}})
    c = TestClient(app)
    r = c.post("/api/auth/login", json={"email": "admin@acme.com", "password": PASSWORD})
    assert r.json()["must_change_password"] is True
    assert c.get("/api/users").status_code == 403
    assert c.get("/api/auth/me").status_code == 200
    bad = c.post("/api/auth/change-password", json={"current_password": PASSWORD, "new_password": "short"})
    assert bad.status_code == 422
    ok = c.post("/api/auth/change-password", json={"current_password": PASSWORD, "new_password": "NewPassw0rd"})
    assert ok.status_code == 200 and ok.json()["must_change_password"] is False
    assert c.get("/api/users").status_code == 200


def test_tenant_management_and_deactivation(superadmin):
    tenant, admin = make_tenant(superadmin, "Acme Corp", "ACME")
    assert tenant["code"] == "ACME" and tenant["user_count"] == 1
    # Duplicate code / name rejected
    r = superadmin.post("/api/tenants", json={"name": "Other", "code": "acme",
                                              "admin": {"full_name": "X", "email": "x@x.com", "password": PASSWORD}})
    assert r.status_code == 409
    # Non super admin cannot manage tenants
    assert admin.get("/api/tenants").status_code == 403
    # Deactivation blocks existing sessions and new logins
    r = superadmin.patch(f"/api/tenants/{tenant['id']}", json={"is_active": False})
    assert r.status_code == 200 and r.json()["is_active"] is False
    assert admin.get("/api/auth/me").status_code == 401
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"email": "admin@acme.com", "password": PASSWORD + "x1"}).status_code == 403
    superadmin.patch(f"/api/tenants/{tenant['id']}", json={"is_active": True})
    assert Api("admin@acme.com", PASSWORD + "x1").user["tenant_name"] == "Acme Corp"


def test_user_management_rules(world):
    a_admin, b_admin, sa = world["A"]["admin"], world["B"]["admin"], world["sa"]
    # Customer admin cannot create super admins
    r = a_admin.post("/api/users", json={"email": "evil@acme.com", "full_name": "Evil", "role": "super_admin",
                                         "password": PASSWORD})
    assert r.status_code == 403
    # Users list is tenant-scoped
    emails = {u["email"] for u in a_admin.get("/api/users").json()["items"]}
    assert "agent@acme.com" in emails and "agent@glbx.com" not in emails
    b_agent_id = world["B"]["agent"].user["id"]
    assert a_admin.get(f"/api/users/{b_agent_id}").status_code == 404
    assert a_admin.patch(f"/api/users/{b_agent_id}", json={"is_active": False}).status_code == 404
    # Last admin guard / self-protection
    me = a_admin.user["id"]
    assert a_admin.patch(f"/api/users/{me}", json={"is_active": False}).status_code == 400
    # Deactivate user -> session ends
    user = world["A"]["user"]
    assert a_admin.patch(f"/api/users/{user.user['id']}", json={"is_active": False}).status_code == 200
    assert user.get("/api/auth/me").status_code == 401
    # Admin password reset forces change at next login
    agent_id = world["A"]["agent"].user["id"]
    r = a_admin.post(f"/api/users/{agent_id}/reset-password", json={"new_password": "Temp1234x"})
    assert r.status_code == 200 and r.json()["must_change_password"] is True
    assert world["A"]["agent"].get("/api/auth/me").status_code == 401
    # Super admin may create customer admins only, and may not manage agents
    tid = world["A"]["tenant"]["id"]
    r = sa.post("/api/users", json={"email": "a2@acme.com", "full_name": "A2", "role": "support_agent",
                                    "password": PASSWORD, "tenant_id": tid})
    assert r.status_code == 400
    r = sa.post("/api/users", json={"email": "a2@acme.com", "full_name": "A2", "role": "customer_admin",
                                    "password": PASSWORD, "tenant_id": tid})
    assert r.status_code == 201
    assert sa.patch(f"/api/users/{agent_id}", json={"is_active": False}).status_code == 403
    # Customer user cannot access user management
    assert world["A"]["user2"].get("/api/users").status_code == 403
    _ = b_admin


def test_support_levels(world):
    admin = world["A"]["admin"]
    l1 = admin.post("/api/support-levels", json={"name": "L1", "rank": 1}).json()
    assert admin.post("/api/support-levels", json={"name": "l1", "rank": 2}).status_code == 409
    assert admin.post("/api/support-levels", json={"name": "L2", "rank": 1}).status_code == 409
    agent_id = world["A"]["agent"].user["id"]
    r = admin.patch(f"/api/users/{agent_id}", json={"support_level_id": l1["id"]})
    assert r.status_code == 200 and r.json()["support_level_name"] == "L1"
    # Level from another tenant is rejected
    lb = world["B"]["admin"].post("/api/support-levels", json={"name": "L1", "rank": 1}).json()
    assert admin.patch(f"/api/users/{agent_id}", json={"support_level_id": lb["id"]}).status_code == 400
    # Customer users cannot hold a level
    uid = world["A"]["user"].user["id"]
    assert admin.patch(f"/api/users/{uid}", json={"support_level_id": l1["id"]}).status_code == 400
    assert world["A"]["agent"].post("/api/support-levels", json={"name": "L9", "rank": 9}).status_code == 403
    _ = make_user
