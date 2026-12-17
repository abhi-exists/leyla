# Leyla (India mental wellness companion)

Production-ready static frontend + small Node.js backend for Leyla.

## What it includes
- Static frontend (`index.html`) with working interactive features:
  - Mood check-in (local + server save when signed in/guest session)
  - Guided breathing timer
  - Journaling (local + server save/history)
  - Supportive chat demo (server-backed with local fallback) and crisis escalation to Indian government helplines
  - Verified India support contacts: Tele-MANAS 14416 / 1-800-891-4416 (24/7, free), Emergency 112, KIRAN 1800-599-0019
- Backend API (`server.mjs`, Node built-ins only, no npm dependencies):
  - Guest session (consent required)
  - Email/password signup + login + logout (scrypt password hashing)
  - Session cookie (HttpOnly)
  - Journal/mood/chat storage (SQLite)
  - Data export (`/api/export`) and delete (`DELETE /api/me`)
  - Basic security headers and rate limiting
  - Static file serving

## Data/privacy handling (important)
- Leyla is a **wellness companion, not medical care**.
- The app asks for consent before creating a server-side session for storing personal wellness data.
- Stored data (when user consents): journal entries, mood check-ins, chat messages, account/session records.
- Users can **export** and **delete** their data from the UI.
- Passwords are hashed with `scrypt` (not stored in plain text).
- Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
- Data is stored locally in SQLite (`data/leyla.db`) on the server you deploy.
- Basic retention cleanup runs automatically (default 90 days for content; configurable).

### Deployment/legal note
You are responsible for deploying in compliance with applicable laws (e.g., India DPDP Act/rules as applicable, IT rules, and any health-data obligations). Before public launch:
- Add your organization name/contact and grievance/privacy contact details.
- Publish a full Privacy Policy / Terms appropriate to your deployment.
- Host in an environment that meets your data residency/security requirements.
- Use HTTPS in production.
- Review retention, access controls, logging, and breach processes.

## Run locally
Requirements: Node.js 22+ (tested with Node 22+ / 24+).

```bash
node server.mjs
```

Then open: http://localhost:3000

## Environment variables
See `.env.example`.

- `PORT` (default 3000)
- `HOST` (default 0.0.0.0)
- `NODE_ENV=production` (enables Secure cookies)
- `DB_PATH` (default `./data/leyla.db`)
- `RETENTION_DAYS` (default 90)
- `SESSION_DAYS` (default 30)

## Deploy
This is a single Node process serving frontend + API.

### Any VM/container
```bash
NODE_ENV=production PORT=3000 node server.mjs
```
Put behind HTTPS (Nginx/Caddy/Cloudflare/etc).

### Render
This repo includes `render.yaml` for a simple Node web service deploy (no Docker).
- Build command: `echo no-build`
- Start command: `node server.mjs`

## API (summary)
- `POST /api/session/guest` `{consent:true}`
- `POST /api/auth/signup` `{email,password,consent:true}`
- `POST /api/auth/login` `{email,password}`
- `POST /api/auth/logout`
- `GET /api/me`
- `GET /api/export`
- `DELETE /api/me`
- `GET/POST/DELETE /api/journal`
- `GET/POST /api/mood`
- `GET/POST/DELETE /api/chat`

## Safety
- Crisis messages return India government emergency/support contacts (Tele-MANAS 14416 / 1-800-891-4416, 112).
- No diagnosis or medical claims.
