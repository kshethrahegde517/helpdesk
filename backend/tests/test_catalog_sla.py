from datetime import timedelta

from sqlalchemy import update

from app.core.database import SessionLocal, utcnow
from app.models import Ticket
from tests.conftest import new_ticket


def test_shared_and_company_catalog(world):
    sa, a_admin, b_admin = world["sa"], world["A"]["admin"], world["B"]["admin"]
    own = a_admin.post("/api/catalog/modules", json={"name": "Acme Payroll"}).json()
    sub = a_admin.post("/api/catalog/modules", json={"name": "Payslips", "parent_id": own["id"]}).json()
    assert own["is_shared"] is False and sub["parent_id"] == own["id"]

    a_names = {m["name"] for m in a_admin.get("/api/catalog/modules").json()}
    b_names = {m["name"] for m in b_admin.get("/api/catalog/modules").json()}
    assert a_names == {"Billing", "Acme Payroll"} and b_names == {"Billing"}

    # Customer admin can't change shared items or another company's items
    assert a_admin.patch(f"/api/catalog/modules/{world['module']['id']}", json={"name": "X"}).status_code == 403
    assert b_admin.patch(f"/api/catalog/modules/{own['id']}", json={"name": "X"}).status_code == 404
    # Can't nest under another tenant's item or create a third level
    assert b_admin.post("/api/catalog/modules", json={"name": "S", "parent_id": own["id"]}).status_code == 400
    assert a_admin.post("/api/catalog/modules", json={"name": "S", "parent_id": sub["id"]}).status_code == 400
    # Duplicate at same level
    assert a_admin.post("/api/catalog/modules", json={"name": "acme payroll"}).status_code == 409
    # Agents/users cannot manage catalog
    assert world["A"]["agent"].post("/api/catalog/modules", json={"name": "Z"}).status_code == 403

    # Ticket with another company's module is rejected; with own module + submodule accepted
    user_b = world["B"]["user"]
    r = user_b.post("/api/tickets", data={"subject": "Hello there", "description": "d", "module_id": own["id"],
                                          "category_id": world["category"]["id"], "priority": "low"})
    assert r.status_code == 400
    t = new_ticket(world["A"]["user"], world, module_id=str(own["id"]), submodule_id=str(sub["id"]))
    assert t["module"]["name"] == "Acme Payroll" and t["submodule"]["name"] == "Payslips"

    # Deactivated items disappear for users and cannot be used
    sa.patch(f"/api/catalog/categories/{world['category']['id']}", json={"is_active": False})
    assert world["A"]["user"].get("/api/catalog/categories").json() == []
    assert len(sa.get("/api/catalog/categories?include_inactive=true").json()) == 1


def test_sla_policies_override_and_reset(world):
    a_admin, sa = world["A"]["admin"], world["sa"]
    pol = {p["priority"]: p for p in a_admin.get("/api/sla/policies").json()}
    assert pol["critical"]["first_response_minutes"] == 60 and pol["critical"]["source"] == "default"
    r = a_admin.put("/api/sla/policies/critical", json={"first_response_minutes": 30, "resolution_minutes": 120})
    assert {p["priority"]: p for p in r.json()}["critical"]["source"] == "company"
    assert a_admin.put("/api/sla/policies/high", json={"first_response_minutes": 100, "resolution_minutes": 50}).status_code == 422
    # Override applies to new tickets of this company only
    t = new_ticket(world["A"]["user"], world, priority="critical")
    assert t["sla"]["response_minutes"] == 30 and t["sla"]["resolution_minutes"] == 120
    tb = new_ticket(world["B"]["user"], world, priority="critical")
    assert tb["sla"]["response_minutes"] == 60
    # Super admin changes the platform default
    sa.put("/api/sla/policies/critical", json={"first_response_minutes": 45, "resolution_minutes": 200})
    assert new_ticket(world["B"]["user"], world, priority="critical")["sla"]["response_minutes"] == 45
    # Reset override
    r = a_admin.delete("/api/sla/policies/critical")
    assert {p["priority"]: p for p in r.json()}["critical"]["first_response_minutes"] == 45
    assert world["A"]["user"].get("/api/sla/policies").status_code == 403


def _age(ticket_id: int, minutes: int):
    with SessionLocal() as db:
        db.execute(update(Ticket).where(Ticket.id == ticket_id).values(created_at=utcnow() - timedelta(minutes=minutes)))
        db.commit()


def test_sla_states_and_filters(world):
    user, admin = world["A"]["user"], world["A"]["admin"]
    fresh = new_ticket(user, world, priority="critical")            # 60 / 240
    risky = new_ticket(user, world, priority="critical")
    late = new_ticket(user, world, priority="critical")
    _age(risky["id"], 50)   # 83% of first-response target
    _age(late["id"], 61)    # first response breached
    states = {t["id"]: t["sla"]["state"] for t in admin.get("/api/tickets").json()["items"]}
    assert states == {fresh["id"]: "within_sla", risky["id"]: "at_risk", late["id"]: "breached"}
    for state, tid in (("breached", late["id"]), ("at_risk", risky["id"]), ("within_sla", fresh["id"])):
        ids = [t["id"] for t in admin.get(f"/api/tickets?sla_state={state}").json()["items"]]
        assert ids == [tid]

    # A response stops the first-response clock; resolution clock is what remains.
    admin.post(f"/api/tickets/{risky['id']}/messages", data={"body": "Looking into it"})
    d = admin.get(f"/api/tickets/{risky['id']}").json()
    assert d["sla"]["response_state"] == "within_sla" and d["sla"]["response_completed"] is True
    assert d["sla"]["state"] == "within_sla"

    # Pending Customer pauses the resolution clock
    admin.post(f"/api/tickets/{fresh['id']}/status", json={"status": "pending_customer"})
    d = admin.get(f"/api/tickets/{fresh['id']}").json()
    assert d["sla"]["paused"] is True
    user.post(f"/api/tickets/{fresh['id']}/messages", data={"body": "Here are the details"})
    d = admin.get(f"/api/tickets/{fresh['id']}").json()
    assert d["status"] == "in_progress" and d["sla"]["paused"] is False
