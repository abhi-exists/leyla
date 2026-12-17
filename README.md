# Leyla — Mental Wellness Companion for India

Leyla is a production-ready mental wellness web application tailored for India. It combines a warm public awareness & verified Indian government helpline portal with a full authenticated wellness dashboard: daily mood tracking, ruled private journaling, supportive companion chat with deterministic crisis escalation, guided breathing sessions, and a personal safety plan.

## Key Features

- **Public Support & Awareness Portal (`/`)**:
  - Verified Indian government helplines directory (**Tele-MANAS 14416 / 1-800-891-4416**, **Emergency 112**, **NIMHANS 080-4611 0007**, **Manodarpan**, **Women Helpline 181**, **Child Helpline 1098**, **Elderline 14567**, **Nasha Mukt 14446**) with interactive situation finder and printable help card.
  - Mental Healthcare Act, 2017 rights summary and stigma-breaking myth cards.
  - Guided 4-4-6 breathing lamp preview.
  - Dedicated `/privacy` and `/terms` pages aligned with India’s DPDP Act, 2023.
- **Post-Login Wellness Dashboard (`/dashboard`)**:
  - **Overview**: Real check-in streak, 7-day average mood, journal count, mindful breathing minutes, daily mood check-in with factor tags & notes, 7-day mood curve, and quick reflection.
  - **Talk to Leyla**: Persistent supportive chat with optional **Gemini API** or **OpenAI-compatible API** backing, plus an always-first deterministic crisis guardrail escalating immediately to Tele-MANAS (`14416`) and Emergency (`112`).
  - **Journal**: Ruled-notebook editor with titles, mood tags, writing prompts, live word count, search, inline edit, and delete.
  - **Mood & Insights**: 7-day and 30-day SVG trend curves, mood distribution bars, and check-in history.
  - **Breathe & Ground**: Selectable breathing patterns (`4-4-6`, `4-4-4-4 Box`, `4-7-8 Sleep`) with gentle transition chimes and automatic session logging, plus `5-4-3-2-1` grounding checklist.
  - **Safety & Helplines**: Persisted personal 4-step safety plan alongside verified helplines.
  - **Account & Privacy**: Profile & theme settings (`auto` / `light` / `dark`), password change, full JSON data export (`/api/export`), sign out all devices, and permanent account deletion.

## Architecture & Stack

- **Backend**: Node.js 22+ (`server.mjs`, `src/db.mjs`, `src/companion.mjs`) with strict static isolation (`public/` only), `scrypt` salted password hashing, `HttpOnly` `SameSite=Lax` sessions, CSRF origin validation, rate limiting, CSP/HSTS security headers, and graceful `SIGTERM` shutdown.
- **Database**:
  - **PostgreSQL** (`pg`) automatically enabled when `DATABASE_URL` is configured (recommended for cloud production on Neon, Supabase, Render Postgres, or Railway).
  - **SQLite** (`node:sqlite` built-in) when `DATABASE_URL` is unset (zero-config local development or single-VM persistent disk).
- **Frontend**: Lightweight, cached HTML/CSS/ESM JavaScript under `public/` with extracted WebP illustrations (`public/assets/leyla-*.webp`).

## Local Development

Requirements: **Node.js 22+**

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

Verify syntax and run the automated integration test suite:

```bash
npm run check
npm test
```

## Production Deployment

### Option 1: Render (One-Click Blueprint via `render.yaml`)
1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint** and select the repo.
3. `render.yaml` provisions the Node web service (`leyla`) and managed PostgreSQL database (`leyla-db`) wired via `DATABASE_URL`.
4. Optionally add `GEMINI_API_KEY` or `OPENAI_API_KEY`, `APP_URL`, and `CONTACT_EMAIL` in Render Environment settings.

### Option 2: Railway / Fly.io (with `Dockerfile` + Managed Postgres)
1. Provision a PostgreSQL instance (Railway Postgres, Neon, or Supabase) and set `DATABASE_URL`.
2. Deploy using the included `Dockerfile`, setting `NODE_ENV=production`, `TRUST_PROXY=true`, and your custom domain in `APP_URL`.
3. Health check endpoint: `GET /api/health`.

### Option 3: VPS (Ubuntu + Docker + Caddy HTTPS)
Run the container with `DATABASE_URL` (or mounted `/app/data` volume for SQLite) behind Caddy/Nginx for automatic TLS certificates.

## Important Safety & Compliance Note
Leyla is a **wellness companion, not medical, psychiatric, or emergency care**. Always configure `CONTACT_EMAIL` and review your Privacy Policy / Terms for your deployment jurisdiction before public launch.
