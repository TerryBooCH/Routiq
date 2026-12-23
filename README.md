# Routiq — simple trip itineraries

A small, private web app for planning trips the way you'd lay them out in a Google Doc:
a **two-column table**, one row per day.

| Left column | Right column |
|---|---|
| **Day 1** · Sun, 20 Dec 2026<br>**Tokyo**<br>🏨 Hotel Gracery Shinjuku | 09:00–11:00 Senso-ji<br>*11:00 🚆 Train · Asakusa → Ueno · 20 min*<br>11:20 Ueno Park |

## What it does
- **Home** – greeting, the next trip with a countdown (or "today" when you're travelling), and a *Before you go*
  list of overdue/upcoming to-dos, legs still to book and timing clashes.
- **Trips** – all trips with search and filters; create, duplicate, delete; **Import from Google Docs**.
- **Trip** (tabs):
  - **Itinerary** – the 2-column table. Left: date (from the first day), city (`Osaka → Shiga`, `Nagoya ⇄ Inuyama`), hotel, notes.
    Right: *time blocks* (time, place, bullet spots with prices / "maybe" / sub-notes) and *travel legs*
    (mode, from → to, duration like `1.5h`/`1h30`, arrival time, booked, service, cost, booking link, book-by date).
    Arrival = departure + duration; clashes ("starts 15 min before the train arrives"), tight changes and free time are
    shown between rows with a one-click fix. "Check route" opens Google Maps directions; "Map this day" opens the day's route.
  - **Transport** – every leg in one table: booked progress, total time travelling, total cost, book-by dates, links,
    and city changes that have no travel leg yet.
  - **To-do** – bookings and tasks with due dates, costs and links.
  - **Food & lists** – a list per city (food to try, shopping…), with tick boxes.
- **Copy for Google Docs** pastes back as the same 2-column table; **Print / PDF** gives a clean table.
- **Discover** – what everyone goes to in a city, ranked, with the proof beside each place. Sights, Food and Shops.
  - **Famous** = how many travel guides name it + how often its Wikipedia article is read. **Buzz** = how many YouTube videos
    from the past 12 months name it + video links you pasted. The app counts these itself; the AI only reads names out of the
    guides and videos. A place no source names, or that isn't on the map, isn't shown.
  - **Order by** slider: your own mix of Famous and Buzz, remembered for every city.
  - Keep or skip; kept places go onto a trip's days (near ones together) or into a `.kml` file for Google My Maps.
  - **Paste a video link**: places named in a TikTok, YouTube or Instagram video (Instagram: caption or screenshot).
  - **Compare countries**: each one's top 10 and the cities to see them from.
- **Settings** – name, 12h/24h time, theme, default currency and travel mode, timing hints, password, export (JSON), delete account.

The Google Docs importer (`src/lib/import.ts`) understands dates like `24 Dec Thu` (year from the weekday),
times like `2:15am:` / `Maybe 6:30pm - 7.15pm`, `A to B (1.5hrs)` travel lines, `Flight from X 6h 20m` + `Arrive at Y`,
bullets with `(¥1,000)` prices, sub-bullets, links, a "Todo" list and per-city lists after the table.

Earlier Routiq features (places database, maps, AI assistant, journal, expenses…) are preserved in git history on the
`claude/routiq-platform-architecture-p86qnc` branch. Old database tables from that version are left untouched.

## Stack
Next.js 16 (App Router) · React 19 · Tailwind v4 · Prisma 6 + PostgreSQL · email/password login (bcrypt, signed HttpOnly cookie).
A trip is one `TripPlan` row; its days and extras (to-dos, lists, currency) are JSON validated with Zod (`src/lib/itinerary.ts`). User preferences live in `User.prefs`.

## Discover's sources (all free, no card)
| Source | Needs | Gives | Free limit |
|---|---|---|---|
| Wikivoyage, Wikipedia, Wikimedia Commons, OpenStreetMap | nothing | listings, article reads, photos, positions | fair use |
| Tavily (web search) | key in Settings > Discover or `TAVILY_API_KEY` | travel guides | 1,000 searches a month |
| YouTube Data API v3 | key in Settings > Discover or `YOUTUBE_API_KEY` | videos from the past year | 100 searches a day |
| Your AI (Gemini / Claude) | key in Settings > AI | names and short descriptions; reading pasted videos | your plan |

One tab of one city = one search of each. Answers are kept for 14 days (1 hour if a source didn't answer) in `PriceCache`;
what you keep and skip is in `DiscoverPick`. Code: `src/server/discover/`, scoring in `src/lib/discover.ts`,
tests in `tests/discover*.test.ts` (run against a pretend internet, `tests/fixtures/discover-world.ts`).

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
