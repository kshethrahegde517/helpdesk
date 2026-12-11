# Deployment Guide

This guide is for whoever hosts the Helpdesk application. It covers what the server needs, what access you need from the project owner, and how to deploy, secure and back up the app.

Source code: https://github.com/kshethrahegde517/helpdesk

---

## 1. What the application consists of

| Component | Technology | Listens on | Reachable from the internet? |
|---|---|---|---|
| Frontend | Next.js 16 (Node.js) | `127.0.0.1:3000` | Yes, through the reverse proxy |
| Backend API | Python FastAPI, served by uvicorn | `127.0.0.1:8000` | **No**: the frontend proxies `/api/*` to it |
| Database | PostgreSQL 15+ (18 tested) | `5432` | **No** |
| Attachment storage | Folder on local disk | n/a | No: served only through the API |

Request flow: browser → HTTPS (443) → reverse proxy → Next.js (3000) → `/api/*` → FastAPI (8000) → PostgreSQL.
The session is an httpOnly cookie on the same origin, so CORS does not need configuring.

---

## 2. Hosting requirements

### 2.1 Server

| | Minimum (trial / a few companies) | Recommended (production) |
|---|---|---|
| CPU | 1 vCPU | 2–4 vCPU |
| RAM | 2 GB | 4–8 GB |
| Disk | 20 GB SSD | 50 GB+ SSD (attachments: up to 10 MB per file, 5 files per message) |
| OS | Ubuntu 22.04 / 24.04 LTS (recommended) | same |

All components can share one VM. For production, a **managed PostgreSQL** service with automatic backups is preferred.

### 2.2 Software

| Software | Version |
|---|---|
| Python | 3.12 or newer |
| Node.js | 20 or newer (LTS) |
| PostgreSQL | 15 or newer (server, or client tools `pg_dump`/`pg_restore` if the database is managed) |
| Reverse proxy | Caddy (simplest, automatic HTTPS) or Nginx with Let's Encrypt |
| Process manager | systemd (Linux) |
| git | any recent version |

### 2.3 Network and domain
- A domain or subdomain, e.g. `helpdesk.example.com`, with a DNS **A record** pointing to the server.
- A TLS certificate. **HTTPS is mandatory**, because the session cookie is marked Secure in production.
- Firewall: open **80 and 443** only. Allow **22 (SSH)** from admin IP addresses only. Keep **3000, 8000 and 5432 closed** to the outside.
- The reverse proxy must accept request bodies of **at least 60 MB** (5 attachments × 10 MB plus overhead).

### 2.4 Storage that must persist
These folders must survive restarts and redeploys, and must be writable by the app's user:
- `backend/storage/attachments/`: uploaded files (path configurable through `UPLOAD_DIR`)
- `backend/logs/`: `app.log` and `error.log` (rotating)

### 2.5 Hosting platforms that are not suitable
- **Vercel, Netlify or other serverless hosts**: the request size limit (~4.5 MB) breaks attachment uploads, and there is no persistent disk.
- **Any host without a persistent disk or volume**: attachments would be lost on restart.
- **Multiple backend instances** behind a load balancer, unless attachments and logs are on shared storage. Run **one** backend instance.

---

## 3. Access and information needed

### 3.1 From the project owner to the host
| Item | Purpose |
|---|---|
| Access to the GitHub repository (or a source zip) | To download the code |
| The domain name to use | Proxy and certificate configuration |
| Access to the domain's DNS settings, or someone who can add an A record | To point the domain at the server |
| Email and full name for the first **Super Admin** account | Created once on the server (section 5.5) |
| Who pays for and owns the server and database accounts | Billing and ownership |

### 3.2 Created by the host (never stored in Git or sent in plain email)
| Item | Notes |
|---|---|
| Server login (SSH key) | For administrators only |
| PostgreSQL database `helpdesk`, plus a dedicated user and a strong password | Avoid using the `postgres` superuser for the app |
| `SECRET_KEY` | A new random string of 32+ characters, e.g. `python3 -c "import secrets; print(secrets.token_urlsafe(48))"`. **Never reuse the development key.** |
| Super Admin password | Set during creation. Share it with the owner over a secure channel (password manager), or let the owner type it themselves. |

### 3.3 From the host back to the owner after deployment
- The live URL, e.g. `https://helpdesk.example.com`
- Super Admin login details (sent securely)
- Where backups are stored, and how to request a restore
- Server, database and DNS provider account details, if the owner should hold them

### 3.4 Application roles (inside the website)
No one signs up publicly. Accounts are created top-down:
1. **Super Admin**: created on the server with the CLI (section 5.5). Creates companies and their first Customer Admin.
2. **Customer Admin**: one per company. Creates that company's Support Agents and Customer Users.
3. **Support Agent** and **Customer User**: created by their Customer Admin and given a temporary password. They must change it at first login.

---

## 4. Configuration

### 4.1 `backend/.env` (copy from `backend/.env.example`)
```ini
HOST=127.0.0.1
PORT=8000
DB_HOST=<db-host>
DB_PORT=5432
DB_NAME=helpdesk
DB_USER=helpdesk
DB_PASSWORD=<db-password>
SECRET_KEY=<random string, 32+ characters>
COOKIE_SECURE=true
CORS_ORIGINS=["https://helpdesk.example.com"]
# LIBPQ_DIR is only needed on Windows machines with Application Control; leave it empty on Linux.
LIBPQ_DIR=
# Optional overrides:
# UPLOAD_DIR=/var/lib/helpdesk/attachments
# LOG_DIR=/var/log/helpdesk
# ACCESS_TOKEN_MINUTES=480
```

### 4.2 `frontend/.env.local` (copy from `frontend/.env.example`)
```ini
PORT=3000
BACKEND_URL=http://127.0.0.1:8000
```
`BACKEND_URL` must use the backend's `PORT` from `backend/.env`. Set it **before** `npm run build`. Next.js reads the proxy target at build time.

---

## 5. Deployment steps (Ubuntu)

### 5.1 Install packages
```bash
sudo apt update
sudo apt install -y git python3 python3-venv python3-pip postgresql postgresql-contrib
# Node.js 20+ (NodeSource or nvm), then:
node -v   # must be >= 20
```

### 5.2 Database
```bash
sudo -u postgres psql -c "CREATE USER helpdesk WITH PASSWORD '<db-password>';"
sudo -u postgres psql -c "CREATE DATABASE helpdesk OWNER helpdesk;"
```

### 5.3 Get the code
```bash
sudo useradd -r -m -d /opt/helpdesk helpdesk
sudo -u helpdesk git clone https://github.com/kshethrahegde517/helpdesk.git /opt/helpdesk/app
```

### 5.4 Backend
```bash
cd /opt/helpdesk/app/backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env && nano .env          # fill in as in section 4.1
.venv/bin/python -m alembic upgrade head   # creates tables and seeds the default SLA values
```

### 5.5 Create the Super Admin (once)
```bash
.venv/bin/python -m app.cli create-superadmin --email <owner-email> --name "<Owner Name>"
# Prompts for the password twice. It must be 8+ characters and contain a letter and a digit.
```

### 5.6 Frontend
```bash
cd /opt/helpdesk/app/frontend
cp .env.example .env.local                 # PORT, and BACKEND_URL=http://127.0.0.1:<backend PORT>
npm ci
npm run build
```

### 5.7 systemd services
`/etc/systemd/system/helpdesk-api.service`
```ini
[Unit]
Description=Helpdesk API
After=network.target postgresql.service

[Service]
User=helpdesk
WorkingDirectory=/opt/helpdesk/app/backend
ExecStart=/opt/helpdesk/app/backend/.venv/bin/python -m app
Restart=always

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/helpdesk-web.service`
```ini
[Unit]
Description=Helpdesk Web
After=network.target helpdesk-api.service

[Service]
User=helpdesk
WorkingDirectory=/opt/helpdesk/app/frontend
Environment=NODE_ENV=production HOSTNAME=127.0.0.1
ExecStart=/usr/bin/npm start
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now helpdesk-api helpdesk-web
```

### 5.8 Reverse proxy with HTTPS (Caddy)
`/etc/caddy/Caddyfile`
```
helpdesk.example.com {
    request_body {
        max_size 60MB
    }
    reverse_proxy 127.0.0.1:3000
}
```
`sudo systemctl reload caddy`. Caddy obtains and renews the certificate automatically.

*(If you use Nginx instead, set `client_max_body_size 60m;` and `proxy_pass http://127.0.0.1:3000;`, and add a Let's Encrypt certificate with certbot.)*

### 5.9 Verify
- `curl http://127.0.0.1:8000/api/health` returns an OK response.
- `https://helpdesk.example.com` shows the login page, and the Super Admin can sign in.
- Upload a test attachment on a ticket, then check it appears under `backend/storage/attachments/`.

---

## 6. Updating to a new version
```bash
cd /opt/helpdesk/app
sudo -u helpdesk git pull
cd backend && sudo -u helpdesk .venv/bin/pip install -r requirements.txt && sudo -u helpdesk .venv/bin/python -m alembic upgrade head
cd ../frontend && sudo -u helpdesk npm ci && sudo -u helpdesk npm run build
sudo systemctl restart helpdesk-api helpdesk-web
```
Take a backup before every update.

---

## 7. Backups
Back up **both** the database and the attachments folder. The included `backend/scripts/backup.ps1` and `restore.ps1` are for Windows hosts. On Linux, a daily cron job does the same:

```bash
#!/bin/bash
# /opt/helpdesk/backup.sh, run daily from cron: 0 2 * * * /opt/helpdesk/backup.sh
set -e
TS=$(date +%Y%m%d_%H%M%S)
DEST=/var/backups/helpdesk/$TS
mkdir -p "$DEST"
pg_dump -h localhost -U helpdesk -F c -f "$DEST/database.dump" helpdesk     # use ~/.pgpass for the password
tar -czf "$DEST/attachments.tar.gz" -C /opt/helpdesk/app/backend/storage attachments
find /var/backups/helpdesk -mindepth 1 -maxdepth 1 -mtime +14 -exec rm -rf {} +   # keep 14 days
```
Copy backups off the server as well (e.g. S3 or Azure Blob), and test a restore at least once:
`pg_restore --clean -d helpdesk database.dump`, then extract `attachments.tar.gz` back into `backend/storage/`.

---

## 8. Security checklist
- [ ] HTTPS enabled, and `COOKIE_SECURE=true`
- [ ] New random `SECRET_KEY`, never committed to Git
- [ ] `.env` readable only by the app user (`chmod 600 backend/.env`)
- [ ] Ports 3000, 8000 and 5432 not reachable from the internet
- [ ] Database user is not a superuser, and has a strong password
- [ ] Daily backups, with an off-server copy and one restore tested
- [ ] OS security updates enabled (`unattended-upgrades`)
- [ ] Super Admin password sent only through a secure channel

## 9. Operations
- **Logs:** `backend/logs/app.log`, `backend/logs/error.log`, `journalctl -u helpdesk-api` and `journalctl -u helpdesk-web`. Unhandled errors show the user a reference ID that matches an entry in `error.log`.
- **API documentation:** `/api/docs` (Swagger UI).
- **Out of scope in this version:** email and notifications, billing. No SMTP server is required.
