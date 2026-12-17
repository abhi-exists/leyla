# Leyla — Mental Wellness Companion for India

Leyla is a production-ready mental wellness web application tailored for India. It combines a warm public awareness & verified Indian government helpline portal with a full authenticated wellness dashboard: daily mood tracking, ruled private journaling, supportive companion chat with deterministic crisis escalation, guided breathing sessions, and a personal safety plan.

## Production Stack (Vercel + Supabase)

- **Hosting**: **Vercel** — static assets (`public/`) served on Vercel’s global CDN edge, API endpoints (`/api/*`) served via Node.js 22+ serverless function ([api/index.js](api/index.js)).
- **Authentication**: **Supabase Auth** (Email/Password, **Continue with Google** OAuth, and Forgot/Reset Password) with DPDP consent tracking and automatic fallback to built-in `scrypt` auth for offline local tests.
- **Database**: **Supabase Postgres** (`ap-south-1` Mumbai recommended for Indian data residency & low latency) via `DATABASE_URL`, with `node:sqlite` fallback when `DATABASE_URL` is unset locally.
- **AI Companion (Optional)**: Deterministic crisis detection (`14416` / `112`) always runs locally first; non-crisis chat optionally uses **Gemini API** (`GEMINI_API_KEY`) or any **OpenAI-compatible API** (`OPENAI_API_KEY`), or the built-in context-aware wellness engine.

## Key Features

- **Public Support & Awareness Portal (`/`)**: Verified Indian government helplines (**Tele-MANAS 14416 / 1-800-891-4416**, **Emergency 112**, **NIMHANS 080-4611 0007**, **Manodarpan**, **Women Helpline 181**, **Child Helpline 1098**, **Elderline 14567**, **Nasha Mukt 14446**), interactive situation finder, printable help card, Mental Healthcare Act 2017 rights, guided breathing lamp, and `/privacy` + `/terms` pages.
- **Post-Login Wellness Dashboard (`/dashboard`)**:
  - **Overview**: Real check-in streak, 7-day average mood, journal count, breathing minutes, daily mood check-in with tags & notes, 7-day mood curve, and quick reflection.
  - **Talk to Leyla**: Persistent supportive chat with crisis safety card escalation.
  - **Journal**: Ruled-notebook editor with titles, mood tags, prompts, search, edit, and delete.
  - **Mood & Insights**: 7-day and 30-day SVG trend curves, mood distribution breakdown, and check-in history.
  - **Breathe & Ground**: `4-4-6`, `4-4-4-4 Box`, and `4-7-8 Sleep` guided breathing with transition chimes + `5-4-3-2-1` grounding checklist.
  - **Safety & Helplines**: Persisted personal 4-step safety plan alongside verified helplines.
  - **Account & Privacy**: Profile & theme settings, password update, JSON export (`/api/export`), and permanent account deletion (deletes Postgres rows + Supabase Auth user).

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

## Launching on Vercel + Supabase (Step-by-Step)

1. **Create a Supabase Project** (choose **Mumbai `ap-south-1`** region):
   - Copy **Project URL** (`SUPABASE_URL`) and **anon public key** (`SUPABASE_ANON_KEY`) from *Project Settings → API*.
   - Copy **service_role key** (`SUPABASE_SERVICE_ROLE_KEY`) for full user deletion on `DELETE /api/me`.
   - Copy the **Postgres Connection String** (`DATABASE_URL`, Session/Transaction Pooler) from *Project Settings → Database*.
   - In *Authentication → URL Configuration*, add your Vercel domain (`https://your-app.vercel.app/dashboard` and `https://your-app.vercel.app/dashboard#settings`) to **Redirect URLs**.
   - *(Optional)* Enable **Google** under *Authentication → Providers*.
2. **Deploy to Vercel**:
   - Import the GitHub repository in [Vercel](https://vercel.com/new).
   - Add Environment Variables: `NODE_ENV=production`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (and optional `GEMINI_API_KEY`, `APP_URL`, `CONTACT_EMAIL`).
   - Click **Deploy**. Verify `/api/health` returns `{"ok":true,"db":"postgres","auth":"supabase",...}`.

## Important Safety & Compliance Note
Leyla is a **wellness companion, not medical, psychiatric, or emergency care**. Always configure `CONTACT_EMAIL` and review your Privacy Policy / Terms for your deployment jurisdiction before public launch.
