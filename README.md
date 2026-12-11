# Helpdesk: Multi-Tenant SaaS Ticketing

This is a role-based support ticketing platform. Each customer company gets its own isolated workspace: its own users, tickets, catalog and SLA settings.

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router, TypeScript, Tailwind CSS 4) in `frontend/` |
| Backend | Python FastAPI with SQLAlchemy 2, Alembic and Pydantic 2 in `backend/` |
| Database | PostgreSQL 18 |
| API | REST under `/api`; interactive docs at `http://localhost:<backend PORT>/api/docs` |

## Features (mapped to the requirements document)

| Requirement | Where it's implemented |
|---|---|
| A. Login and access control | Session in an httpOnly JWT cookie. Logout revokes the token on the server. Role-based guards run on every endpoint. An account locks after 5 failed attempts. Passwords are reset by an admin, and the user must change the temporary password at next login. |
| B. Tenant management | Super Admin: Companies page (create a company with its first Customer Admin, rename, activate or deactivate). Deactivating a company signs out all of its users. |
| C. User and module management | Customer Admin: Users page (create, edit, change role, deactivate, reset password). Support levels page. Modules & categories page (shared items plus company-specific items, two levels deep). |
| D. Ticket management | Ticket IDs are generated per company (e.g. `ACME-000001`). Tickets support attachments, search and filters, assign and reassign, replies, internal notes and a full activity history. |
| E. Ticket statuses | All 9 statuses. The server enforces which status changes are allowed (see below). |
| F. SLA (no notifications) | First-response and resolution limits per priority: platform defaults plus company overrides. A live timer shows each ticket as Within SLA, At Risk (75% of the limit used) or Breached. SLA reports. |
| G. Escalation (no notifications) | Manual escalation to a higher support level and/or a senior agent. Each escalation records the reason, date, previous and new assignee, and levels. The Escalations page lets admins monitor them. |
| 4. Dashboards and reports | One dashboard per role. Reports by status, priority, module, agent and SLA performance, with a date-range filter and CSV export. |
| 5. Non-functional requirements | Tenant isolation is enforced on the server. Attachments are restricted by type and size, stored outside the web root and checked on download. The app keeps an audit log and an error log. Backup and restore scripts are included. |

Out of scope for this version, as the requirements document states: notifications of any kind, billing and payments.

### Design decisions confirmed during planning
- **Support agents belong to one company.** The Customer Admin creates them, and they only ever see that company's tickets.
- **Modules and categories are either shared or company-specific.** The Super Admin manages shared items (visible to every company). Each Customer Admin can add items only their company sees.
- **Password reset is done by an admin.** The admin sets a temporary password and the user must change it at next login. There is no email flow, because email is out of scope.
- **SLA runs 24/7 on calendar time.** The Super Admin sets platform defaults and each Customer Admin may override them. Time spent in *Pending Customer* (and between *Resolved* and *Reopened*) does not count toward resolution.

### Who sees which tickets
- **Customer User:** only tickets they raised. Internal notes and escalation details are never sent to them.
- **Support Agent:** tickets assigned to them, plus the unassigned queue for their support level.
- **Customer Admin:** all of their company's tickets.
- **Super Admin:** platform-wide statistics only, never ticket contents.

### Status workflow (enforced by the server)
- *Assigned* is set by the assign action, and *Escalated* by the escalate action.
- Support staff can move a ticket between Open, In Progress, Pending Customer and Resolved. Resolved can then go to Closed or Reopened.
- The requester can close or reopen a Resolved ticket, or reopen a Closed one.
- Some changes happen automatically:
  - The first support reply on a *New* ticket moves it to *Open*.
  - A requester reply on a *Pending Customer* ticket moves it back to *In Progress*.
- A ticket must be Resolved before it can be Closed. Closed tickets accept no replies or edits until they are reopened.

## Setup (Windows, as used in development)

Prerequisites: Python 3.12+ (3.14 tested), Node.js 20+ (26 tested), PostgreSQL 15+ (18 tested).

### 1. Database
```powershell
psql -U postgres -c "CREATE DATABASE helpdesk;"
psql -U postgres -c "CREATE DATABASE helpdesk_test;"   # only needed to run the tests
```

### 2. Backend
```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
copy .env.example .env      # then edit: PORT, DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD, SECRET_KEY (any 32+ char random string), LIBPQ_DIR
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.cli create-superadmin --email you@yourcompany.com --name "Your Name"
.\.venv\Scripts\python.exe -m app             # serves on HOST:PORT from .env; add --reload while developing
```

> **Windows Application Control note.** On this machine, Windows blocks some compiled Python extensions, specifically SQLAlchemy's optional C speedups and the psycopg binary driver. The setup works around both:
> - SQLAlchemy is installed as pure Python: `set DISABLE_SQLALCHEMY_CEXT=1` then `pip install --force-reinstall --no-binary sqlalchemy sqlalchemy==2.1.10`.
> - psycopg uses PostgreSQL's own signed `libpq.dll`, found through `LIBPQ_DIR=C:\Program Files\PostgreSQL\18\bin` in `.env`.
> - Run tools with `python -m alembic` and `python -m app` rather than the `.exe` launchers.
>
> None of this is needed on Linux or macOS.

### 3. Frontend
```powershell
cd frontend
npm install
copy .env.example .env.local   # PORT (this app) and BACKEND_URL (http://localhost:<backend PORT>)
npm run build
npm start                      # or `npm run dev` while developing; both use PORT from .env.local
```
Open http://localhost:<frontend PORT> (3000 in the example file) and sign in as the Super Admin. Typical first steps:
1. Create shared modules and categories.
2. Create a company. You'll set its Customer Admin's temporary password.

The Customer Admin then signs in and:
1. Sets up support levels.
2. Adds agents and customer users.
3. Optionally adds company-specific modules and SLA overrides.

The browser only ever talks to the frontend's port. Next.js proxies `/api/*` to FastAPI, which keeps the session cookie first-party and avoids CORS.

## Tests
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest
```
The 16 integration tests run against the `TEST_DB_NAME` database, on the server set by `DB_HOST` and `DB_PORT`. The schema is built with the real Alembic migration. They cover:
- authentication, lockout and the forced password change
- tenant isolation
- role permissions
- the full ticket lifecycle
- SLA states, filters and overrides
- escalation rules
- attachment security
- dashboards, reports, CSV export and the audit log

Frontend: `npm run lint` and `npx tsc --noEmit`.

## Backup and recovery
```powershell
$env:PGPASSWORD = "..."   # or use pgpass.conf
.\backend\scripts\backup.ps1 -BackupDir D:\helpdesk-backups -Keep 14
.\backend\scripts\restore.ps1 -BackupPath D:\helpdesk-backups\helpdesk_<timestamp>
```
Each backup holds a `pg_dump` archive of the database and a copy of the attachment folder. To run backups regularly, schedule `backup.ps1` with Windows Task Scheduler.

## Operations
- **Logs:** `backend/logs/app.log` and `backend/logs/error.log` (rotating). Unhandled errors return a reference ID that matches the log entry.
- **Attachments:** stored in `backend/storage/attachments/<company id>/` under random names. Allowed types are images, PDF, Office files, text, CSV and ZIP, up to 10 MB each and 5 per message. Downloads are always served as attachments.
- **Production:**
  - Set `COOKIE_SECURE=true` and serve over HTTPS.
  - Use a strong `SECRET_KEY`.
  - Run uvicorn behind a process manager.
  - Change `upload_dir` if storage should live elsewhere.

## Project layout
```
backend/
  app/core/        config, database, security, auth dependencies, logging
  app/models/      SQLAlchemy models (tenants, users, support levels, catalog, SLA, tickets, audit)
  app/schemas/     Pydantic request/response models
  app/services/    business logic: ticket workflow, SLA engine, reports, file storage, audit
  app/api/routers/ REST endpoints
  alembic/         migrations (initial migration seeds the platform SLA defaults)
  tests/           pytest integration tests
  scripts/         backup / restore
frontend/src/
  app/             pages (login, dashboard, tickets, companies, users, catalog, SLA, escalations, reports, audit, account)
  components/      app shell, UI kit, badges, charts, ticket modals, user management
  lib/             API client, auth context, types, formatting
```
