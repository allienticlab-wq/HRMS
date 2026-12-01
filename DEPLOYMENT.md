# Allientic HRMS — Deployment & Operations Guide

**Product:** Allientic HRMS  
**Company:** Allientic Lab Technologies Pvt. Ltd.  
**Canonical Domain:** `https://hr.xperiserv.in`

## Single-Domain Architecture
All portals and backend APIs run under `https://hr.xperiserv.in`:
- Main Gateway: `https://hr.xperiserv.in`
- Super Admin Control Panel: `https://hr.xperiserv.in/admin`
- HR Dashboard: `https://hr.xperiserv.in/admin/hr`
- Payroll & Zoho Console: `https://hr.xperiserv.in/admin/payroll`
- Manager Portal: `https://hr.xperiserv.in/manager`
- Employee Self-Service Portal: `https://hr.xperiserv.in/employee`
- OpenAPI / Swagger Explorer: `https://hr.xperiserv.in/api-docs`
- REST API Base: `https://hr.xperiserv.in/api`

## Required Server Environment Variables
Configure these in your Cloud Run / Secrets panel (never expose on the frontend):
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` (runtime app user)
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` (Drizzle schema migrations)
- `ENCRYPTION_KEY` (32+ character secret for AES-256-GCM field encryption of PAN, bank accounts, MFA secrets, and Zoho tokens)
- `SESSION_SECRET` (HMAC signing secret for local session tokens)
- `SUPER_ADMIN_PASSCODE` (optional override for initial Super Admin sign-in)
- `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_ORG_ID`, `ZOHO_ACCOUNTS_DOMAIN`, `ZOHO_PAYROLL_API_DOMAIN`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`

## Build & Start Commands
```bash
npm run build
NODE_ENV=production npm start
```

## Nginx Single-Domain Reverse Proxy Example (`hr.xperiserv.in`)
```nginx
server {
    listen 443 ssl http2;
    server_name hr.xperiserv.in;

    client_max_body_size 15M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
