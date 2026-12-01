# Routiq — simple trip itineraries

A small, private web app for planning trips the way you'd lay them out in a Google Doc:
a **two-column table**, one row per day.

| Left column | Right column |
|---|---|
| **Day 1** · Sun, 20 Dec 2026<br>**Tokyo**<br>🏨 Hotel Gracery Shinjuku | 09:00–11:00 Senso-ji<br>*11:00 🚆 Train · Asakusa → Ueno · 20 min*<br>11:20 Ueno Park |

## What it does
- Trips list → create a trip with a name, first day and number of days.
- Each day: **date** (worked out from the first day), **city**, **hotel for the night**, day notes.
- Hour-by-hour plan: **activities** (start–end time, place, notes) and **travel rows** (mode, from → to, minutes; arrival time is calculated).
  - Times can be typed loosely: `930`, `9:30`, `2pm`, `1430`.
  - New rows start where the previous one ended; a travel row starts from where you just were.
  - Press **Enter** in an activity to add the next one. Move rows up/down, "Sort by time", move/duplicate/insert/delete days.
- Saves automatically.
- **Copy for Google Docs** — copies a real 2-column table; paste it into a Doc. **Print / PDF** gives a clean table.

Everything else that used to be in Routiq (places database, maps, AI assistant, journal, expenses…) was removed
to keep this simple. It's preserved in git history on the `claude/routiq-platform-architecture-p86qnc` branch.
Old database tables from that version are left untouched (no data is deleted).

## Stack
Next.js 16 (App Router) · React 19 · Tailwind v4 · Prisma 6 + PostgreSQL · email/password login (bcrypt, signed HttpOnly cookie).
An itinerary is one `TripPlan` row; its days are stored as JSON and validated with Zod (`src/lib/itinerary.ts`).

## Run locally
```bash
cp .env.example .env.local   # set DATABASE_URL, AUTH_SECRET, COOKIE_SECURE=false
npm install
npx prisma migrate deploy    # note: migration 0001 needs the PostGIS extension available
npm run dev                  # http://localhost:3000
npm test                     # unit tests
npm run typecheck
```

## Deploy
- **Render (current):** Docker web service using `./Dockerfile`; env vars `DATABASE_URL`, `AUTH_SECRET`
  (and `REGISTRATION_DISABLED=true` once your account exists). Migrations run on start-up (`deploy/entrypoint.sh`).
  Health check path: `/api/health`.
- **Self-hosted:** `cp .env.example .env`, fill it in, `docker compose up -d --build` (Postgres + app + Caddy HTTPS + daily backups).
