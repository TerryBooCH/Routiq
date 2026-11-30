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
* External place data (OpenStreetMap) is kept separate from personal data (`g*` columns on `Place` are the optional external snapshot, `origin` flag). Photos and reviews are never stored (OpenStreetMap has none).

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

Everything is configured through `.env` (see `.env.example`). Nothing here needs a paid key. Optional pieces:

| Without… | You still have | You lose |
|---|---|---|
| Online lookups (`GEO_DISABLED=true`) | Saved places, trips, itineraries (labelled travel estimates), journal, expenses, stats, import/export | Search, nearby discovery, details, real routes, map tiles |
| `AI_PROVIDER` + key | Everything except the assistant, AI trip generation and AI destination brief | Those three features |

### Places, maps & routing — free, no keys
Routiq uses **OpenStreetMap** services, so there are no Google keys, no billing and nothing that can charge you:

| Need | Service | Notes |
|---|---|---|
| Place search, city/address lookup, place details | Nominatim | `nominatim.openstreetmap.org`, ≤ 1 request/second |
| "Nearby" by category | Overpass API | one request per search covers all selected categories |
| Walking / cycling / driving routes and the optimiser's matrix | OSRM at `routing.openstreetmap.de` | public transport is **not** available → labelled estimate |
| Interactive map | Leaflet + OSM tiles | attribution shown on the map |

**What you give up vs Google:** OpenStreetMap has **no ratings, review counts, prices or photos**. Routiq shows none of them (never invents them). Ranking uses distance, whether a place is "well known" (has a Wikipedia/Wikidata entry), opening hours (parsed from OSM's `opening_hours`; unknown when absent or too complex), and your own history. Cuisine and website appear when mapped.

**Fair use.** These are shared public servers run by volunteers with no SLA. Routiq throttles to ~1 request/second per service, caches results for 30 minutes, identifies itself with a User-Agent (set `NOMINATIM_EMAIL` to add a contact address — recommended), and only searches when you press Enter / click a button, never while typing. Don't use it for bulk scraping. For heavy or commercial use, self-host Nominatim/Overpass/OSRM and set `NOMINATIM_URL`, `OVERPASS_URL`, `ROUTER_URL`. Set `GEO_DISABLED=true` to switch all online lookups off (saved data keeps working).

Pasting a Google Maps link still works (the link itself carries the name and coordinates; no Google API is called), and Google Takeout exports can be imported.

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
* **AI itinerary generation**: LLM extracts constraints → real candidates (saved places + OpenStreetMap) → LLM picks from candidate keys only (unknown keys dropped) → deterministic planner/validator fixes order & times → you review and accept.

## Security & privacy

Passwords are hashed with **bcrypt (cost 12)**; sessions are signed JWTs in `HttpOnly`, `SameSite=Lax`, `Secure` cookies; mutating API calls reject cross-origin `Origin` headers (CSRF); all inputs validated with Zod; Prisma parameterises SQL (raw queries use tagged templates); React escapes output; uploads are magic-byte checked, decoded and **re-encoded** (EXIF/GPS stripped) and are served only to their owner (no public URLs); login/registration/API rate limiting persisted in Postgres; security headers via Next and Caddy; Google keys split browser/server; secrets only via environment; `.env` is git-ignored. Account export and permanent deletion are in Settings.

Not implemented: field-level encryption at rest for booking references/documents (they rely on database/disk access control — use full-disk encryption on the host), 2FA, email-based password reset.
