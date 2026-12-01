# Allientic HRMS — Easy Deployment Guide (Easypanel & Docker)

**Product:** Allientic HRMS  
**Company:** Allientic Lab Technologies Pvt. Ltd.  
**Canonical Domain:** `https://hr.xperiserv.in`

---

## Option A: One-Step Easypanel Deployment (Recommended)

1. Push this repository to GitHub.
2. In **Easypanel**, create a new project (e.g. `allientic-hrms`).
3. Click **+ Service → Postgres** (e.g. `postgres`) and copy its internal connection string (`postgres://...`).
4. Click **+ Service → App**, connect your GitHub repository, and set **Build** to **Dockerfile** (uses the included `/Dockerfile` automatically).
5. Add these **Environment Variables**:
   - `DATABASE_URL` = your Easypanel Postgres connection string
   - `ENCRYPTION_KEY` = random 32+ character secret
   - `SESSION_SECRET` = random 32+ character secret
   - `APP_URL` = `https://hr.xperiserv.in`
   - `PRIMARY_DOMAIN` = `https://hr.xperiserv.in`
   - *(Optional)* `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` for Email OTP
6. Under **Mounts**, add a volume at `/app/storage` so uploaded KYC/onboarding documents persist across redeploys.
7. Under **Domains**, add `hr.xperiserv.in` on **HTTPS → Port 3000**, and click **Deploy**.

On startup, `docker-entrypoint.sh` automatically pushes the PostgreSQL schema and starts Allientic HRMS on port `3000`. Visit `https://hr.xperiserv.in/admin` to claim your Super Admin account.

---

## Option B: Docker Compose (Any VPS / Easypanel Compose)

```bash
docker compose up -d --build
```

Starts PostgreSQL 16 + Allientic HRMS on port `3000` with persistent volumes (`pg_data` and `hrms_storage`).

---

## Single-Domain Routes
- Main Gateway & Employee Portal: `https://hr.xperiserv.in/employee`
- Super Admin Control Panel: `https://hr.xperiserv.in/admin`
- REST API Base: `https://hr.xperiserv.in/api`
- Healthcheck: `https://hr.xperiserv.in/api/health`
