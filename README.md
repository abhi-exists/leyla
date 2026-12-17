<div align="center">

# 🌿 Leyla — Mental Wellness Companion for India

**A warm, privacy-first mental wellness platform combining verified Indian support resources with an AI-assisted personal wellness companion.**

[![Live Demo](https://img.shields.io/badge/Live_App-leylaai.vercel.app-10b981?style=for-the-badge&logo=vercel&logoColor=white)](https://leylaai.vercel.app/)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Database](https://img.shields.io/badge/Supabase-Postgres_%7C_SQLite-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![AI Engine](https://img.shields.io/badge/AI-Gemini_%7C_OpenAI_Compatible-4285F4?style=for-the-badge&logo=google&logoColor=white)](#architecture--tech-stack)
[![Compliance](https://img.shields.io/badge/DPDP_Ready-Data_Export_%26_Delete-6366f1?style=for-the-badge)](#privacy-safety--compliance)

[Explore Live App](https://leylaai.vercel.app/) · [Features](#-key-features) · [Architecture](#-architecture--tech-stack) · [Local Setup](#-local-development) · [Deployment](#-deploying-to-vercel--supabase)

</div>

---

## 📖 Overview

**Leyla** is a production-ready mental wellness web application built specifically for India. It bridges the gap between immediate, stigma-free crisis support and everyday emotional self-care.

Whether a visitor needs instant access to verified Indian government helplines without signing up, or wants an authenticated, private space to journal, track moods, practice guided breathing, and chat with a supportive companion, Leyla provides a calm, accessible experience backed by strict safety guardrails and DPDP-aligned data controls.

---

## ✨ Key Features

### 🌍 Public Support & Awareness Portal (`/`)
* **Verified Indian Helpline Directory:** One-tap access to **Tele-MANAS** (`14416` / `1-800-891-4416`), **National Emergency** (`112`), **NIMHANS** (`080-4611 0007`), **Manodarpan**, **Women Helpline** (`181`), **Child Helpline** (`1098`), **Elderline** (`14567`), and **Nasha Mukt** (`14446`).
* **Interactive Situation Finder:** Helps visitors quickly match what they are experiencing with the most relevant helpline or grounding exercise.
* **Printable Help Card:** Clean, offline-ready crisis card formatted for printing or saving locally.
* **Know Your Rights:** Accessible summary of patient rights under India's **Mental Healthcare Act, 2017**.
* **Instant Grounding & Policies:** Interactive guided breathing lamp on the landing page, plus dedicated `/privacy` and `/terms` documentation.

### 🏡 Authenticated Wellness Dashboard (`/dashboard`)
* **Daily Overview:** Tracks check-in streaks, 7-day average mood, journal entry counts, total breathing minutes, quick reflections, and a visual 7-day mood curve.
* **Talk to Leyla (AI Companion):** Persistent, empathetic conversational support powered by Gemini or OpenAI-compatible models—**protected by a deterministic local crisis-detection layer** that immediately surfaces `14416` / `112` emergency cards before any AI call is made.
* **Ruled Private Journal:** Distraction-free ruled-notebook editor featuring writing prompts, mood tags, full-text search, editing, and deletion.
* **Mood & Insights:** 7-day and 30-day SVG trend curves, mood tag distribution breakdowns, and filterable check-in history.
* **Breathe & Ground:** Guided visual & audio-chime breathing timers (**4-4-6 Calming**, **4-4-4-4 Box**, and **4-7-8 Sleep**) paired with an interactive **5-4-3-2-1 sensory grounding** checklist.
* **Personal Safety Plan:** A persisted 4-step personal crisis safety plan stored alongside verified emergency contacts.
* **Account & DPDP Data Controls:** Theme and profile customization, password updates, full one-click JSON data export (`GET /api/export`), and permanent account erasure (`DELETE /api/me` wiping both database records and Supabase Auth identity).

---

## 🛠 Architecture & Tech Stack

| Layer | Technology | Details |
| :--- | :--- | :--- |
| **Hosting & Edge** | **Vercel** | Static assets (`public/`) served via global CDN; API routes (`/api/*`) handled by Node.js 22+ serverless functions (`api/index.js`). |
| **Authentication** | **Supabase Auth** | Email/Password, Google OAuth, and Password Reset with DPDP consent tracking. Includes automatic `node:crypto` (`scrypt`) fallback for offline/local testing. |
| **Database** | **Supabase Postgres** | Hosted in Mumbai (`ap-south-1`) for low latency and Indian data residency via `DATABASE_URL`, with automatic `node:sqlite` fallback when running locally without Postgres. |
| **AI & Safety** | **Gemini / OpenAI** | Deterministic local crisis classifier runs first. Non-crisis turns use Gemini (with minimal thinking latency & serverless timeout caps), any OpenAI-compatible endpoint, or a built-in fallback wellness engine. |
| **Containers & CI** | **Docker & Node Test Runner** | Includes `Dockerfile` for portable self-hosting and native integration tests under `tests/`. |

---

## 📂 Repository Structure

```text
leyla/
├── api/                 # Vercel serverless entrypoints (/api/*)
├── src/                 # Core backend logic, auth adapters, DB layer & AI safety engine
├── public/              # Static frontend assets, styles, and client scripts
├── tests/               # Automated integration and API test suite
├── data/                # Local SQLite storage directory (gitignored in production)
├── server.mjs           # Local HTTP server & standalone Node entrypoint
├── vercel.json          # Vercel routing and serverless function configuration
├── Dockerfile           # Production container build configuration
└── .env.example         # Environment variable template
```

---

## 💻 Local Development

### Prerequisites
* **Node.js 22+** (required for built-in `node:sqlite` fallback and native test runner)

### 1. Clone & Install
```bash
git clone https://github.com/abhi-exists/leyla.git
cd leyla
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
```
> **Note:** Leyla works out of the box locally even without external credentials—it automatically falls back to local SQLite (`data/`), built-in `scrypt` authentication, and the built-in wellness response engine when `DATABASE_URL`, `SUPABASE_URL`, or `GEMINI_API_KEY` are omitted.

### 3. Run the Development Server
```bash
npm run dev
```
Visit **`http://localhost:3000`** in your browser.

### 4. Verify & Run Tests
```bash
npm run check   # Syntax and static checks
npm test        # Run automated integration test suite
```

### 🐳 Optional: Run with Docker
```bash
docker build -t leyla .
docker run -p 3000:3000 --env-file .env leyla
```

---

## 🚀 Deploying to Vercel + Supabase

### Step 1: Configure Supabase (`ap-south-1` Mumbai Recommended)
1. Create a new project in [Supabase](https://supabase.com/) selecting the **Mumbai (`ap-south-1`)** region for Indian data residency.
2. Navigate to **Project Settings → API** and copy:
   * `SUPABASE_URL` (Project URL)
   * `SUPABASE_ANON_KEY` (`anon` public key)
   * `SUPABASE_SERVICE_ROLE_KEY` (`service_role` key — required for complete user deletion on `DELETE /api/me`)
3. Navigate to **Project Settings → Database** and copy the Postgres Connection String (`DATABASE_URL`, Transaction or Session Pooler).
4. Navigate to **Authentication → URL Configuration** and add your deployment URLs to **Redirect URLs**:
   * `https://leylaai.vercel.app/dashboard`
   * `https://leylaai.vercel.app/dashboard#settings`
5. *(Optional)* Enable **Google OAuth** under **Authentication → Providers**.

### Step 2: Deploy on Vercel
1. Import the GitHub repository into [Vercel](https://vercel.com/).
2. Configure the following **Environment Variables**:

| Variable | Required | Description |
| :--- | :---: | :--- |
| `NODE_ENV` | Yes | Set to `production` |
| `DATABASE_URL` | Yes | Supabase Postgres connection string |
| `SUPABASE_URL` | Yes | Your Supabase project URL |
| `SUPABASE_ANON_KEY` | Yes | Supabase public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key (for account erasure) |
| `APP_URL` | Recommended | Live public URL (e.g., `https://leylaai.vercel.app`) |
| `CONTACT_EMAIL` | Recommended | Support/grievance officer email shown in Privacy & Terms |
| `GEMINI_API_KEY` | Optional | Google Gemini API key for AI companion responses |
| `OPENAI_API_KEY` | Optional | Alternative OpenAI-compatible API key |

3. Click **Deploy**.
4. Verify your deployment health endpoint at `https://leylaai.vercel.app/api/health`:
   ```json
   {
     "ok": true,
     "db": "postgres",
     "auth": "supabase"
   }
   ```

---

## 🛡 Privacy, Safety & Compliance

* **Not a Medical Service:** Leyla is a self-care and emotional wellness companion. It does not provide medical advice, clinical diagnosis, psychiatric treatment, or emergency intervention.
* **Deterministic Crisis First:** User messages are screened locally against crisis patterns before reaching any LLM. If distress or self-harm risk is detected, Leyla immediately displays verified Indian crisis helplines (`14416` / `112`).
* **DPDP Act Alignment:** Built with explicit consent capture at registration, data minimization, JSON portability (`/api/export`), and full right-to-erasure (`/api/me`). Before operating publicly, ensure `CONTACT_EMAIL` is configured and review `/privacy` and `/terms` for your jurisdiction.
