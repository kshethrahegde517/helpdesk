from tests.conftest import new_ticket


def test_role_dashboards(world):
    user, agent, admin, sa = world["A"]["user"], world["A"]["agent"], world["A"]["admin"], world["sa"]
    t1 = new_ticket(user, world, priority="critical")
    new_ticket(user, world)
    new_ticket(world["B"]["user"], world)
    admin.post(f"/api/tickets/{t1['id']}/assign", json={"assignee_id": agent.user["id"]})

    p = sa.get("/api/dashboard").json()
    assert p["role"] == "super_admin" and p["companies"]["total"] == 2 and p["tickets"]["total"] == 3
    assert {c["code"]: c["tickets"] for c in p["company_stats"]} == {"ACME": 2, "GLBX": 1}
    assert len(p["volume_30_days"]) == 30 and p["volume_30_days"][-1]["count"] == 3

    c = admin.get("/api/dashboard").json()
    assert c["role"] == "customer_admin" and c["tickets"]["total"] == 2 and c["tickets"]["unassigned"] == 1
    assert c["users"]["by_role"]["customer_user"] == 2 and c["tickets"]["by_status"]["assigned"] == 1

    a = agent.get("/api/dashboard").json()
    assert a["assigned_active"] == 1 and a["queue_unassigned"] == 1 and a["urgent"][0]["id"] == t1["id"]

    u = user.get("/api/dashboard").json()
    assert u["total"] == 2 and len(u["recent"]) == 2
    assert world["A"]["user2"].get("/api/dashboard").json()["total"] == 0


def test_reports_and_csv(world):
    user, agent, admin, sa = world["A"]["user"], world["A"]["agent"], world["A"]["admin"], world["sa"]
    t = new_ticket(user, world, priority="high")
    new_ticket(user, world, priority="low")
    new_ticket(world["B"]["user"], world)
    admin.post(f"/api/tickets/{t['id']}/assign", json={"assignee_id": agent.user["id"]})
    agent.post(f"/api/tickets/{t['id']}/messages", data={"body": "On it"})
    agent.post(f"/api/tickets/{t['id']}/status", json={"status": "resolved"})

    r = admin.get("/api/reports").json()
    assert r["total"] == 2 and r["by_status"]["resolved"] == 1 and r["by_priority"]["low"] == 1
    assert r["by_module"][0]["name"] == "Billing" and r["by_module"][0]["count"] == 2
    agent_row = next(a for a in r["by_agent"] if a["id"] == agent.user["id"])
    assert agent_row["resolved"] == 1
    assert r["sla"]["response_met"] == 1 and r["sla"]["resolution_met"] == 1
    assert r["sla"]["response_compliance_pct"] == 100.0

    # Customer admin cannot widen scope via tenant_id; super admin sees platform-wide
    tb = world["B"]["tenant"]["id"]
    assert admin.get(f"/api/reports?tenant_id={tb}").json()["total"] == 2
    assert sa.get("/api/reports").json()["total"] == 3
    assert sa.get(f"/api/reports?tenant_id={tb}").json()["total"] == 1
    assert agent.get("/api/reports").status_code == 403
    assert admin.get("/api/reports?date_from=2030-01-02&date_to=2030-01-01").status_code == 400
    assert admin.get("/api/reports?date_from=2030-01-01").json()["total"] == 0

    for kind in ("status", "priority", "module", "agent", "sla"):
        resp = admin.get(f"/api/reports/export/{kind}")
        assert resp.status_code == 200 and resp.headers["content-type"].startswith("text/csv")
        assert len(resp.text.strip().splitlines()) >= 2

    audit = admin.get("/api/audit-logs").json()
    assert audit["total"] > 0 and all(a["tenant_id"] == world["A"]["tenant"]["id"] for a in audit["items"])
