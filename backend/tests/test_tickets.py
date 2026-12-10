from tests.conftest import make_user, new_ticket


def test_ticket_ids_and_tenant_isolation(world):
    a_user, b_user = world["A"]["user"], world["B"]["user"]
    t1 = new_ticket(a_user, world)
    t2 = new_ticket(a_user, world)
    tb = new_ticket(b_user, world)
    assert (t1["code"], t2["code"], tb["code"]) == ("ACME-000001", "ACME-000002", "GLBX-000001")
    assert t1["status"] == "new" and t1["priority"] == "medium"

    # Other company can never read / act on the ticket
    for api in (world["B"]["admin"], world["B"]["agent"], b_user):
        assert api.get(f"/api/tickets/{t1['id']}").status_code == 404
        assert api.post(f"/api/tickets/{t1['id']}/messages", data={"body": "hi"}).status_code == 404
    assert world["B"]["admin"].post(f"/api/tickets/{t1['id']}/assign",
                                    json={"assignee_id": world["B"]["agent"].user["id"]}).status_code == 404
    assert [t["code"] for t in world["B"]["admin"].get("/api/tickets").json()["items"]] == ["GLBX-000001"]
    # Super admin has no ticket access
    assert world["sa"].get("/api/tickets").status_code == 403
    # Customer users only see their own tickets
    assert world["A"]["user2"].get(f"/api/tickets/{t1['id']}").status_code == 404
    assert world["A"]["user2"].get("/api/tickets").json()["total"] == 0
    # Agents cannot raise tickets
    r = world["A"]["agent"].post("/api/tickets", data={"subject": "abc", "description": "d",
                                                        "module_id": world["module"]["id"],
                                                        "category_id": world["category"]["id"]})
    assert r.status_code == 403


def test_full_ticket_lifecycle(world):
    user, agent, admin = world["A"]["user"], world["A"]["agent"], world["A"]["admin"]
    t = new_ticket(user, world, priority="high")
    tid = t["id"]
    assert t["actions"]["status_transitions"] == []  # customer can't move a new ticket

    # Invalid manual transitions
    assert agent.post(f"/api/tickets/{tid}/status", json={"status": "closed"}).status_code == 400
    assert agent.post(f"/api/tickets/{tid}/status", json={"status": "escalated"}).status_code == 400

    # Assign -> Assigned
    d = admin.post(f"/api/tickets/{tid}/assign", json={"assignee_id": agent.user["id"]}).json()
    assert d["status"] == "assigned" and d["assigned_to"]["id"] == agent.user["id"]
    # Customer user can't be an assignee
    assert admin.post(f"/api/tickets/{tid}/assign", json={"assignee_id": user.user["id"]}).status_code == 400

    # Support reply records first response
    d = agent.post(f"/api/tickets/{tid}/messages", data={"body": "Can you share a screenshot?"}).json()
    assert d["first_response_at"] is not None
    # Internal note hidden from customer
    agent.post(f"/api/tickets/{tid}/messages", data={"body": "Probably the PDF service", "kind": "internal_note"})
    assert user.post(f"/api/tickets/{tid}/messages", data={"body": "x", "kind": "internal_note"}).status_code == 403
    cust_view = user.get(f"/api/tickets/{tid}").json()
    assert [m["kind"] for m in cust_view["messages"]] == ["reply"]
    assert all(not a["is_internal"] for a in cust_view["activities"])
    assert len(agent.get(f"/api/tickets/{tid}").json()["messages"]) == 2

    # In progress -> pending customer -> customer reply returns to in progress
    agent.post(f"/api/tickets/{tid}/status", json={"status": "in_progress"})
    agent.post(f"/api/tickets/{tid}/status", json={"status": "pending_customer"})
    d = user.post(f"/api/tickets/{tid}/messages", data={"body": "Screenshot attached"}).json()
    assert d["status"] == "in_progress"

    # Resolve; customer cannot reply while resolved, but can close or reopen
    d = agent.post(f"/api/tickets/{tid}/status", json={"status": "resolved", "comment": "Fixed in 2.3"}).json()
    assert d["status"] == "resolved" and d["resolved_at"]
    assert user.post(f"/api/tickets/{tid}/messages", data={"body": "thanks"}).status_code == 400
    cust = user.get(f"/api/tickets/{tid}").json()
    assert cust["actions"]["status_transitions"] == ["closed", "reopened"]
    assert world["A"]["user2"].post(f"/api/tickets/{tid}/status", json={"status": "reopened"}).status_code == 404

    d = user.post(f"/api/tickets/{tid}/status", json={"status": "reopened", "comment": "Still broken"}).json()
    assert d["status"] == "reopened" and d["resolved_at"] is None
    agent.post(f"/api/tickets/{tid}/status", json={"status": "resolved"})
    d = user.post(f"/api/tickets/{tid}/status", json={"status": "closed"}).json()
    assert d["status"] == "closed" and d["closed_at"]
    # Closed: no replies, no edits
    assert agent.post(f"/api/tickets/{tid}/messages", data={"body": "x"}).status_code == 400
    assert agent.patch(f"/api/tickets/{tid}", json={"priority": "low"}).status_code == 400

    actions = [a["action"] for a in admin.get(f"/api/tickets/{tid}").json()["activities"]]
    for expected in ("created", "assigned", "status_changed", "reply_added", "note_added"):
        assert expected in actions


def test_agent_visibility_edit_and_search(world):
    user, agent, admin = world["A"]["user"], world["A"]["agent"], world["A"]["admin"]
    agent2 = make_user(admin, "agent2@acme.com", "support_agent")
    t1 = new_ticket(user, world, subject="Invoice totals wrong")
    t2 = new_ticket(user, world, subject="Login loop", priority="critical")
    admin.post(f"/api/tickets/{t2['id']}/assign", json={"assignee_id": agent2.user["id"]})
    # agent sees the unassigned queue ticket but not a colleague's ticket
    ids = {t["id"] for t in agent.get("/api/tickets").json()["items"]}
    assert ids == {t1["id"]}
    assert agent.get(f"/api/tickets/{t2['id']}").status_code == 404
    # agent picks up a ticket, then hands it over: returns null as it left their view
    agent.post(f"/api/tickets/{t1['id']}/assign", json={"assignee_id": agent.user["id"]})
    r = agent.post(f"/api/tickets/{t1['id']}/assign", json={"assignee_id": agent2.user["id"]})
    assert r.status_code == 200 and r.json() is None
    # only admins unassign
    assert agent2.post(f"/api/tickets/{t1['id']}/assign", json={"assignee_id": None}).status_code == 403
    d = admin.post(f"/api/tickets/{t1['id']}/assign", json={"assignee_id": None}).json()
    assert d["status"] == "open" and d["assigned_to"] is None

    # Edit + priority change recalculates SLA targets
    d = admin.patch(f"/api/tickets/{t1['id']}", json={"priority": "critical", "subject": "Invoice totals are wrong"}).json()
    assert d["priority"] == "critical" and d["sla"]["response_minutes"] == 60
    assert user.patch(f"/api/tickets/{t1['id']}", json={"priority": "low"}).status_code == 403

    # Search & filters
    assert [t["id"] for t in admin.get("/api/tickets?q=login").json()["items"]] == [t2["id"]]
    assert admin.get("/api/tickets?q=ACME-000001").json()["total"] == 1
    assert admin.get("/api/tickets?status=assigned").json()["total"] == 1
    assert admin.get("/api/tickets?priority=critical&priority=high").json()["total"] == 2
    assert admin.get(f"/api/tickets?assigned_to_id={agent2.user['id']}").json()["total"] == 1
    assert admin.get("/api/tickets?unassigned=true").json()["total"] == 1
    assert admin.get("/api/tickets?sort=priority&order=desc").json()["total"] == 2


def test_escalation(world):
    user, agent, admin = world["A"]["user"], world["A"]["agent"], world["A"]["admin"]
    l1 = admin.post("/api/support-levels", json={"name": "L1", "rank": 1}).json()
    l2 = admin.post("/api/support-levels", json={"name": "L2", "rank": 2}).json()
    admin.patch(f"/api/users/{agent.user['id']}", json={"support_level_id": l1["id"]})
    senior = make_user(admin, "senior@acme.com", "support_agent", support_level_id=l2["id"])
    t = new_ticket(user, world)
    admin.post(f"/api/tickets/{t['id']}/assign", json={"assignee_id": agent.user["id"]})

    assert agent.post(f"/api/tickets/{t['id']}/escalate", json={"reason": "x"}).status_code == 422
    assert agent.post(f"/api/tickets/{t['id']}/escalate",
                      json={"reason": "Needs DB access", "to_level_id": l1["id"]}).status_code == 400
    r = agent.post(f"/api/tickets/{t['id']}/escalate",
                   json={"reason": "Needs DB access", "to_assignee_id": senior.user["id"]})
    assert r.status_code == 200 and r.json() is None  # left the L1 agent's view

    d = senior.get(f"/api/tickets/{t['id']}").json()
    assert d["status"] == "escalated" and d["support_level"]["name"] == "L2" and d["escalation_count"] == 1
    esc = d["escalations"][0]
    assert esc["reason"] == "Needs DB access"
    assert esc["from_assignee"]["id"] == agent.user["id"] and esc["to_assignee"]["id"] == senior.user["id"]
    assert esc["from_level"]["name"] == "L1" and esc["to_level"]["name"] == "L2"
    # customer sees the status but not the internal escalation details
    cv = user.get(f"/api/tickets/{t['id']}").json()
    assert cv["status"] == "escalated" and cv["escalations"] == []
    # cannot escalate to same/lower level
    assert senior.post(f"/api/tickets/{t['id']}/escalate",
                       json={"reason": "Back to L1", "to_level_id": l1["id"]}).status_code == 400
    # Admin monitoring
    lst = admin.get("/api/escalations").json()
    assert lst["total"] == 1 and lst["items"][0]["ticket_code"] == t["code"]
    assert agent.get("/api/escalations").status_code == 403
    assert world["B"]["admin"].get("/api/escalations").json()["total"] == 0
    assert admin.get("/api/tickets?status=escalated").json()["total"] == 1
    assert senior.post(f"/api/tickets/{t['id']}/status", json={"status": "in_progress"}).json()["status"] == "in_progress"


def test_attachments(world):
    user, agent, admin = world["A"]["user"], world["A"]["agent"], world["A"]["admin"]
    t = new_ticket(user, world, files=[("files", ("error.txt", b"stack trace here", "text/plain"))])
    assert len(t["attachments"]) == 1
    att_id = t["attachments"][0]["id"]
    r = user.get(f"/api/attachments/{att_id}")
    assert r.status_code == 200 and r.content == b"stack trace here"
    assert "attachment" in r.headers["content-disposition"]
    assert world["B"]["admin"].get(f"/api/attachments/{att_id}").status_code == 404
    assert world["A"]["user2"].get(f"/api/attachments/{att_id}").status_code == 404

    bad = user.post(f"/api/tickets/{t['id']}/messages", data={"body": "x"},
                    files=[("files", ("evil.exe", b"MZ", "application/octet-stream"))])
    assert bad.status_code == 400
    d = agent.post(f"/api/tickets/{t['id']}/messages", data={"body": "", "kind": "internal_note"},
                   files=[("files", ("notes.csv", b"a,b", "text/csv"))])
    assert d.status_code == 201
    internal_id = d.json()["messages"][-1]["attachments"][0]["id"]
    assert user.get(f"/api/attachments/{internal_id}").status_code == 404
    assert admin.get(f"/api/attachments/{internal_id}").status_code == 200
    assert user.post(f"/api/tickets/{t['id']}/messages", data={"body": "  "}).status_code == 400
