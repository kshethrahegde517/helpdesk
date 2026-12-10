import csv
import io
from datetime import date
from typing import Literal

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.core.deps import DB, Admin, bad_request
from app.models import Role, User
from app.services.reports import full_report

router = APIRouter(prefix="/reports", tags=["reports"])

STATUS_LABELS = {
    "new": "New", "open": "Open", "assigned": "Assigned", "in_progress": "In Progress",
    "pending_customer": "Pending Customer", "escalated": "Escalated", "resolved": "Resolved",
    "closed": "Closed", "reopened": "Reopened",
}


def _scope(actor: User, tenant_id: int | None) -> int | None:
    return actor.tenant_id if actor.role == Role.CUSTOMER_ADMIN else tenant_id


def _validate_range(date_from: date | None, date_to: date | None) -> None:
    if date_from and date_to and date_from > date_to:
        raise bad_request("'From' date must be on or before 'To' date")


@router.get("")
def get_report(actor: Admin, db: DB, date_from: date | None = None, date_to: date | None = None,
               tenant_id: int | None = None) -> dict:
    _validate_range(date_from, date_to)
    return full_report(db, _scope(actor, tenant_id), date_from, date_to)


@router.get("/export/{report}")
def export_report(
    report: Literal["status", "priority", "module", "agent", "sla"],
    actor: Admin,
    db: DB,
    date_from: date | None = None,
    date_to: date | None = None,
    tenant_id: int | None = None,
) -> StreamingResponse:
    _validate_range(date_from, date_to)
    data = full_report(db, _scope(actor, tenant_id), date_from, date_to)
    buf = io.StringIO()
    w = csv.writer(buf)
    if report == "status":
        w.writerow(["Status", "Tickets"])
        w.writerows((STATUS_LABELS[k], v) for k, v in data["by_status"].items())
    elif report == "priority":
        w.writerow(["Priority", "Tickets"])
        w.writerows((k.capitalize(), v) for k, v in data["by_priority"].items())
    elif report == "module":
        w.writerow(["Module", "Tickets"])
        w.writerows((m["name"], m["count"]) for m in data["by_module"])
    elif report == "agent":
        w.writerow(["Agent", "Assigned", "Active", "Resolved", "Avg resolution (min)", "SLA breached"])
        w.writerows(
            (a["name"], a["assigned"], a["active"], a["resolved"] if a["resolved"] is not None else "",
             a["avg_resolution_minutes"] if a["avg_resolution_minutes"] is not None else "",
             a["sla_breached"] if a["sla_breached"] is not None else "")
            for a in data["by_agent"]
        )
    else:
        cols = ["total", "response_met", "response_breached", "response_pending", "response_compliance_pct",
                "resolution_met", "resolution_breached", "resolution_pending", "resolution_compliance_pct",
                "avg_first_response_minutes", "avg_resolution_minutes"]
        w.writerow(["Priority", *[c.replace("_", " ").capitalize() for c in cols]])
        for row in [*data["sla"]["by_priority"], {"priority": "all", **data["sla"]}]:
            w.writerow([row["priority"].capitalize(), *["" if row[c] is None else row[c] for c in cols]])
    suffix = f"_{date_from or 'start'}_{date_to or 'today'}"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="tickets_by_{report}{suffix}.csv"'},
    )
