# Routiq — personal travel intelligence platform

Self-hosted web app that unifies **discovery, a personal places database, trips & itineraries, a travel map, journal, expenses, trip preparation and an AI research assistant** in one place.

> **Honest status:** see [`CHECKLIST.md`](./CHECKLIST.md) for exactly what is verified, what needs your credentials, and known limitations. Short version: everything runs and is tested against a real PostgreSQL/PostGIS database, but **Google Maps Platform and AI-provider integrations are implemented and unit-tested against stubbed HTTP only** — they have not been exercised with live keys, and the Docker stack could not be run in the authoring sandbox.

## Contents
1. [Architecture](#architecture)
2. [Quick start (Docker)](#quick-start-docker)
3. [Configuration & API keys](#configuration--api-keys)
4. [Domain / HTTPS / remote access](#domain--https--remote-access)
5. [Local development](#local-development)
6. [Testing](#testing)
7. [Backup & restore](#backup--restore)
8. [Updating](#updating)
9. [Data model](#data-model)
10. [How ranking, scheduling and AI work](#how-ranking-scheduling-and-ai-work)
11. [Security & privacy](#security--privacy)

## Architecture

Modular monolith plus one small Python service:

| Piece | Tech | Role |
|---|---|---|
| `app` | Next.js 16 (App Router), React 19, TypeScript strict, Tailwind v4 | UI **and** all application APIs (`src/app/api`), auth, Prisma, AI agent/tool loop, ranking, scheduler |
| `ai` | FastAPI + Pydantic + OR-Tools (`services/ai`) | Itinerary sequencing with time windows & priorities. Its answer is only a *candidate*: it is used only if it beats the built-in optimiser under the same deterministic cost function. |
| `db` | PostgreSQL 16 + PostGIS 3.4 | All data. `Place.geog` is a PostGIS `geography(Point,4326)` generated column with a GiST index |
| `caddy` | Caddy 2 | Reverse proxy, automatic HTTPS |
| `backup` | postgres image + cron-style loop | Daily verified `pg_dump` + uploads tarball, retention pruning |

Design notes
* The LLM layer (`src/lib/ai/provider.ts`) is provider-independent: OpenAI, Anthropic, Gemini and Ollama adapters behind one `LlmProvider` interface. The agent loop, tool schemas and confirmation flow are provider-agnostic.
* Deviation from the original brief: AI orchestration lives in the Next.js process (it needs direct DB access for personal-context tools); the Python service handles optimisation only. Keeping one process avoids duplicating auth and data access.
* Google-sourced data is kept separate from personal data (`g*` columns on `Place`, `origin` flag). Only cacheable fields are stored (rating, review count, price level, types, opening hours, Place ID). **Reviews and photos are never stored**; Google photos are proxied on demand through `/api/google/photo`.

## Quick start (Docker)

Requirements: Docker + Docker Compose v2, ports 80/443 free.

```bash
git clone <this repo> routiq && cd routiq
cp .env.example .env
```

Edit `.env` — at minimum set:

```bash
POSTGRES_PASSWORD=$(openssl rand -hex 24)
AUTH_SECRET=$(openssl rand -base64 48)
AI_SERVICE_TOKEN=$(openssl rand -hex 24)
```

Then:

```bash
docker compose up -d --build
docker compose ps          # wait until app/db/ai show "healthy"
```

Open **https://localhost** (Caddy's local CA — accept the certificate warning, or `docker compose exec caddy caddy trust`). Create your account on the login screen — the first account is yours. Set `REGISTRATION_DISABLED=true` afterwards if the instance is reachable from the internet.

Migrations run automatically when the `app` container starts. Data lives in named volumes (`routiq_pgdata`, `routiq_uploads`) and survives `docker compose restart`, `down` and rebuilds. **Never run `docker compose down -v`** unless you want to erase everything. Verify persistence with `./scripts/check-persistence.sh`.

PostgreSQL has no published port; it is only reachable on the internal compose network.

## Configuration & API keys

Everything is configured through `.env` (see `.env.example`). The app works without any external key — you just get fewer features:

| Without… | You still have | You lose |
|---|---|---|
| `GOOGLE_MAPS_SERVER_KEY` | Saved places, trips, itineraries (with labelled straight-line travel estimates), journal, expenses, stats, import/export | Google Places search/nearby discovery/details, real route times, geocoding |
| `GOOGLE_MAPS_BROWSER_KEY` | Everything above; maps become a schematic marker view | Interactive Google map, clustering, road polylines |
| `AI_PROVIDER` + key | Everything except the assistant, AI trip generation and AI destination brief | Those three features |

### Google Maps Platform
1. In Google Cloud Console create a project and **enable billing**.
2. Enable APIs: *Maps JavaScript API*, *Places API (New)*, *Routes API*, *Geocoding API*.
3. Create **two keys** (Routiq never sends the server key to the browser):
   * **Browser key** → `GOOGLE_MAPS_BROWSER_KEY`. Application restriction: HTTP referrers (`https://your-domain/*`). API restriction: Maps JavaScript API only.
   * **Server key** → `GOOGLE_MAPS_SERVER_KEY`. Application restriction: the server's IP. API restriction: Places API (New), Routes API, Geocoding API.
4. Optional: `GOOGLE_MAPS_MAP_ID` for a cloud-styled map (disables Routiq's built-in dark map style).
5. `docker compose up -d` to apply. **Settings → Integrations** shows what is detected and call/error/quota counters.

Compliance: Routiq requests only needed field masks, caches responses in memory for 5 minutes, stores only terms-permitted fields, shows Google data labelled as Google-sourced, and handles quota (429) and denial errors with clear messages. Retries use exponential back-off. **You are responsible for reviewing the current Google Maps Platform Terms for your use** (attribution, caching limits, billing).

Google Maps *Saved Places* cannot be synchronised through any public API. Export them from [Google Takeout](https://takeout.google.com) and use **My Places → Import** (supports the Takeout GeoJSON/CSV, JSON arrays and simple CSV).

### Spending guard (read this if you don't want to be charged)
Routiq counts every billable Google call in Postgres **before** making it and refuses once a limit is reached. Defaults sit at roughly 60% of Google's free monthly allowance and **cannot be raised above 90%** of it (Essentials 10,000, Pro 5,000, Enterprise 1,000 free calls per SKU per month at the time of writing — Google can change this). See **Settings → Google usage & spending guard** for live counters, per-API limits and a "Pause all Google calls" switch; a usage chip in the top bar shows the highest percentage used.

How cost is kept down: nothing calls Google just by opening a page (suggestions, road lines and travel-time refinement are on request); Google search and city lookup run on Enter, not while typing; results are cached in memory for 15 minutes; photos are **off** (`GOOGLE_PHOTOS=true` turns them on); field masks exclude photos, editorial summaries and websites; routing is not traffic-aware; sample data and AI-accepted trips use free estimates.

**The ledger only sees traffic through Routiq.** For a hard stop on Google's side, also set a per-day request quota for each enabled API (Cloud Console → APIs & Services → the API → *Quotas & System Limits*) and restrict your keys. Budget alerts only email you; quotas actually refuse requests. Use two keys: the browser key is public by design, so restrict it to your site's address and to Maps JavaScript API only.

### AI provider
Set one provider:

```bash
AI_PROVIDER=anthropic        # openai | anthropic | gemini | ollama
AI_MODEL=                    # optional override; sensible defaults per provider
ANTHROPIC_API_KEY=...        # or OPENAI_API_KEY / GEMINI_API_KEY
OLLAMA_BASE_URL=http://host.docker.internal:11434   # for ollama
```

Use a model that supports tool/function calling. For Ollama, pull such a model (e.g. `llama3.1`).

## Domain / HTTPS / remote access

* **Local only:** `SITE_ADDRESS=localhost` (default) → https://localhost with a local CA.
* **Public domain:** point a DNS A/AAAA record at the host, open ports 80+443, set `SITE_ADDRESS=routiq.example.com` and restart. Caddy obtains and renews Let's Encrypt certificates automatically.
* **Behind another proxy / VPN / Tailscale:** `SITE_ADDRESS=:80` and `COOKIE_SECURE=false` (only on a trusted network), or terminate TLS upstream and forward to `caddy:80`.
* **Phone install (PWA):** open the HTTPS URL in Chrome/Safari → *Add to Home Screen*. Previously viewed places, trips and itineraries remain readable offline (see limitations in CHECKLIST).

## Local development

Requires Node 22, PostgreSQL 16 with PostGIS, Python 3.12+ (optional for the AI service).

```bash
cp .env.example .env.local        # set DATABASE_URL=postgresql://user:pass@localhost:5432/routiq, AUTH_SECRET, COOKIE_SECURE=false
createdb routiq && psql routiq -c 'CREATE EXTENSION postgis'
npm install
npx prisma migrate deploy         # applies prisma/migrations (includes PostGIS SQL)
npm run dev                       # http://localhost:3000
# optional optimiser service
cd services/ai && pip install -r requirements.txt && AI_SERVICE_TOKEN=dev uvicorn app:app --port 8000
```

Set `AI_SERVICE_URL=http://localhost:8000` and `AI_SERVICE_TOKEN=dev` to use it.

## Testing

```bash
npm run build && npm start &          # API + e2e tests run against a running server on :3000 (TEST_BASE_URL to change)
npx vitest run                        # unit (ranking, hours, scheduling, optimiser, URL parsing…) + AI + API/integration/DB tests
npm run test:e2e                      # Playwright: desktop flows + mobile viewport
cd services/ai && pytest              # optimiser service
npm run lint                          # tsc --noEmit
```

* `tests/unit.test.ts` – pure logic. `tests/api.test.ts` – HTTP + real PostgreSQL/PostGIS. `tests/ai.test.ts` – tool loop, confirmation flow, itinerary generation with a **scripted stand-in LLM** (verifies Routiq's wiring and validation, not any model's quality) and provider request/response shapes with stubbed `fetch`.
* e2e uses a production build (the Next dev overlay intercepts clicks). The Playwright config reuses `/opt/pw-browsers/chromium` if present.
* Persistence across container restarts: `./scripts/check-persistence.sh` (needs Docker).

## Backup & restore

The `backup` service writes to `./backups/` at start-up and daily (~03:15 UTC): `routiq-<ts>.dump` (custom-format pg_dump, verified with `pg_restore --list`) and `routiq-uploads-<ts>.tar.gz`. Retention: `BACKUP_KEEP_DAYS` (default 14). Run one manually:

```bash
docker compose exec backup /scripts/backup.sh
```

Restore (replaces current data, asks for confirmation):

```bash
./scripts/restore.sh backups/routiq-20260101T031500Z.dump backups/routiq-uploads-20260101T031500Z.tar.gz
```

Copy `./backups` off the machine regularly — a backup on the same disk is not a disaster-recovery plan. Backups contain your personal data; protect them accordingly.

## Updating

```bash
git pull
docker compose up -d --build      # rebuilds images; pending migrations are applied on app start
docker compose logs -f app
```

Take a backup first (`docker compose exec backup /scripts/backup.sh`). Rolling back code after a destructive migration requires restoring a backup.

## Data model

Prisma schema: `prisma/schema.prisma`; migrations: `prisma/migrations` (the initial migration also creates the PostGIS extension, the generated `geog` column and spatial/name indexes). Entities: `User, Country, City, Place, PlaceCategory, Tag, PlaceTag, Collection, CollectionPlace, Visit, VisitPhoto, Trip, TripDay, ItineraryStop, ItinerarySegment, TravelExpense, TravelPreference, PlaceNote, JournalEntry, JournalPhoto, Accommodation, Flight, TransportBooking, Reservation, PackingItem, AiConversation, AiMessage` plus `ExchangeRate`, `PlacePhoto`, `RateLimit`.

Principles: a *place*, a *visit* and an *itinerary stop* are separate; places belong to many collections/trips; statuses are a non-exclusive set; Google Place IDs are indexed and unique per user; timestamps are UTC with the destination IANA timezone on the trip/place; foreign keys cascade for owned data and `SET NULL` where history should survive (e.g. deleting a trip keeps its logged expenses).

> `ItinerarySegment` exists in the schema for future per-leg route caching; current legs are stored on the destination `ItineraryStop` (`travelMinFromPrev`, `travelSource`, …).

## How ranking, scheduling and AI work

* **Routiq score** (`src/lib/ranking.ts`): weighted mean of normalised factors — rating quality (Bayesian-shrunk, prior mean 4.2, weight 50 virtual reviews), review volume (log-scaled), personal relevance (your ratings/favourites/history only), proximity, value for money, seasonal relevance (type/tag heuristic, hemisphere-aware) and opening-hour compatibility. Default weights 25/20/15/15/10/10/5, adjustable in Settings. **Unavailable metrics are omitted and the other weights renormalised — never replaced with invented numbers.** Every card can show its breakdown.
* **Scheduling** (`src/lib/schedule.ts`): deterministic timeline from stored travel legs; pinned (confirmed) stops never move. Validation emits *critical* (overlap, insufficient transfer, closed all day, past midnight), *warning* (outside opening hours, excessive travel, missing booking, overlong day…) and *suggestion* issues; warnings/suggestions can be acknowledged.
* **Optimisation** (`src/lib/optimise.ts`): exhaustive for ≤ 8 free stops, nearest-neighbour + 2-opt beyond, optionally competing with the OR-Tools plan. Result is a **proposal** with before/after metrics and a change list; nothing is applied until you click *Apply*. Maximum Coverage is the default; Balanced adds buffers and fewer stops.
* **AI assistant**: tool-calling agent with 15 validated tools (see `src/server/ai/tools.ts`). Creating trips, adding stops and optimising are *proposed* and only executed when you press Confirm. Tool output and journal text are treated as data, never instructions. The system prompt forbids inventing ratings, hours or travel times and requires labelling estimates.
* **AI itinerary generation**: LLM extracts constraints → real candidates (saved places + Google) → LLM picks from candidate keys only (unknown keys dropped) → deterministic planner/validator fixes order & times → you review and accept.

## Security & privacy

Passwords are hashed with **bcrypt (cost 12)**; sessions are signed JWTs in `HttpOnly`, `SameSite=Lax`, `Secure` cookies; mutating API calls reject cross-origin `Origin` headers (CSRF); all inputs validated with Zod; Prisma parameterises SQL (raw queries use tagged templates); React escapes output; uploads are magic-byte checked, decoded and **re-encoded** (EXIF/GPS stripped) and are served only to their owner (no public URLs); login/registration/API rate limiting persisted in Postgres; security headers via Next and Caddy; Google keys split browser/server; secrets only via environment; `.env` is git-ignored. Account export and permanent deletion are in Settings.

Not implemented: field-level encryption at rest for booking references/documents (they rely on database/disk access control — use full-disk encryption on the host), 2FA, email-based password reset.
