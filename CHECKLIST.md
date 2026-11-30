# Routiq — development checklist & honest status

Legend: ✅ implemented **and verified by an automated test or by running it** · 🟡 implemented, verified only partially (see note) · 🔑 implemented, **needs your credentials** to use and could not be exercised live · ⛔ not implemented

Last verified run (local, production build, real PostgreSQL 16 + PostGIS 3.4):

| Suite | Result |
|---|---|
| Vitest: unit + AI + API/DB integration (`npx vitest run`) | **78 / 78 pass** |
| Playwright e2e (desktop flows, offline cache, Pixel 7 mobile viewport) | **11 / 11 pass** |
| pytest (FastAPI / OR-Tools optimiser) | **4 / 4 pass** |
| `tsc --noEmit` (strict) and `next build` | clean |
| Backup → restore into a scratch DB (row counts + PostGIS geography compared) | verified manually |
| Postgres restart while the app is running (app reconnects, data intact) | verified manually |

## Definition of done (spec §22)

| # | Item | Status | Notes |
|---|---|---|---|
| 1 | Application launches | ✅ | `next build && next start` and the standalone output used by the Dockerfile both serve `/api/health` |
| 2 | Authentication | ✅ | register/login/logout, bcrypt, signed HttpOnly cookie, rate limits, CSRF origin check, isolation between users (API tests) |
| 3 | Database migrations | ✅ | `prisma migrate deploy` from empty DB incl. PostGIS SQL |
| 4 | Place management | ✅ | manual, Google search, URL paste, coordinates, import, edit, delete, notes, photos, tags, categories, collections, statuses, duplicate detect + merge |
| 5 | Google Maps integration implemented | 🔑 | Places (New) text/nearby/details/autocomplete/photo, Routes + Route Matrix, Geocoding, Maps JS with clustering — code complete, error/quota/retry handling present. **Never run against live Google APIs.** Maps JS loader and request shapes follow Google's docs; field masks/response mapping are untested against real responses. |
| 6 | Nearby discovery with credentials | 🔑 | Ranking, filters, caching, list/map sync tested with the pieces that don't need Google (ranking unit tests, graceful degradation test, UI e2e of the error state). Live results unverified. |
| 7 | Collections and tagging | ✅ | |
| 8 | Personal map | 🟡 | Filters, selection panel, country profile drawer and trip routes work with the schematic fallback map (e2e + screenshots). The Google-rendered map itself (markers, clustering, polylines) is unverified. |
| 9 | Trip management | ✅ | create/edit/archive/delete, status auto-derivation, day resizing, cover image, bookings |
| 10 | Itinerary building | ✅ | timeline, keyboard + pointer drag-and-drop reorder, add/remove, durations, pinned arrival times, meal/free blocks, modes, notes, booking info, priority, move between days (API only) |
| 11 | Routing with credentials | 🔑 | Without a key legs are **labelled "estimate"** (haversine × detour factor ÷ mode speed). Google route/matrix code untested live. Transit/cycling depend on Google coverage; failure falls back to a labelled estimate. |
| 12 | Schedule validation | ✅ | overlap, insufficient transfer, closed/outside hours (timezone-aware), excessive travel, missing booking, long day, past midnight, gaps, unknown hours; severities; acknowledge/override |
| 13 | AI integration with a configured provider | 🔑 | OpenAI/Anthropic/Gemini/Ollama adapters tested for request/response shape with stubbed `fetch` only. **No live model call has been made.** Agent behaviour with real models (tool-use quality, JSON compliance) is unverified. |
| 14 | AI accesses personal data securely | ✅ | tools are scoped by session user id (tested), arguments schema-validated, writes require explicit user confirmation, confirmations can't be replayed or cross users |
| 15 | Expense tracking | ✅ | multi-currency, historical rate preserved, stop/trip links, daily + category summaries, budget utilisation, CSV, optional live ECB rate lookup (network call untested) |
| 16 | Travel journal | ✅ | entries + visits timeline, by trip/country/gallery, search, edit, markdown/JSON export, photos |
| 17 | Responsive layouts | ✅ | Pixel 7 e2e (bottom nav, no horizontal overflow on all primary screens, trip builder usable); desktop sidebar collapsible |
| 18 | Docker deployment | 🟡 | `docker-compose.yml`, Dockerfiles, Caddyfile, healthchecks, entrypoint written. **The sandbox had no Docker daemon, so `docker compose up` was never run.** Verified instead: the Next standalone output layout (incl. Prisma engine) boots and serves, and compose-file syntax was written carefully but not parsed by Docker. Expect to fix small issues on first run. |
| 19 | Database persistence | 🟡 | Named volumes configured; `scripts/check-persistence.sh` written but not run (needs Docker). Postgres process restart persistence verified locally. |
| 20 | Automated tests pass | ✅ | see table above |

## Scenario coverage (spec §20)

| # | Scenario | Where tested |
|---|---|---|
| 1 | Register & log in | API + e2e |
| 2 | Add location manually | API + e2e |
| 3 | Save a Google Places result | 🟡 API test posts a Google-shaped payload to the same endpoint the UI uses; the live Google search UI path is not e2e-tested |
| 4 | Duplicates detected | API (Google ID, proximity, name, address, merge) + e2e (merge flow) |
| 5 | Multiple tags | API + e2e |
| 6 | Collections | API + e2e |
| 7 | Mark visited | API + e2e |
| 8 | Multiple visits | API + e2e |
| 9 | Create trip | API + e2e |
| 10 | Itinerary days | API + e2e (one per date, resize) |
| 11 | Add stops | API + e2e |
| 12 | Rearrange stops | API + e2e (keyboard drag) |
| 13 | Routes calculated | 🟡 API + e2e verify legs with source labelled; real Google Routes untested |
| 14 | Conflicts detected | unit + API + e2e |
| 15 | AI retrieves saved locations | AI tests (scripted provider) |
| 16 | AI generates an itinerary | AI tests (scripted provider; deterministic planner/validator real) |
| 17 | Record expenses | API + e2e |
| 18 | Statistics update | API + e2e |
| 19 | Data persists after Docker restart | 🟡 script provided, not run (no Docker) |
| 20 | Works on mobile | e2e on Pixel 7 emulation (not on a physical device) |

## Features by module

* **Explore** ✅ greeting, global search, location selector (GPS / city / coordinates / home), radius chips + custom, 31 categories in 4 groups, filters (distance, rating, reviews, price, open now, tag, favourites, visited), sort, list/map/split with synchronised selection, expandable cards with score breakdown, configurable dashboard sections, destination guide with data-derived scorecard. 🔑 data comes from Google. **Trending destinations: intentionally not provided** (no reliable permitted data source); the UI says so rather than inventing numbers.
* **Ranking** ✅ Bayesian-adjusted rating, log volume, personal relevance, proximity, value, seasonal (heuristic, labelled), opening; weights adjustable; missing metrics omitted & renormalised.
* **Travel intelligence** 🟡 scorecard uses only measurable dimensions; subjective dimensions (scenery, culture, photography, accessibility) exist only in the optional AI brief and are labelled *unverified AI estimates*. No social scraping; manual social references only.
* **Preparation** ✅ flights, stays, transport, reservations, packing/to-do/documents/emergency checklists, templates.
* **Sample data** ✅ SG/JP/AU/IN places, collections, 3 trips, itinerary, visits, expenses, journal; flagged `DEMO`, excluded from stats/map by default, one-click removal (tested). Sample places deliberately carry **no ratings/review counts** and illustrative opening hours (noted in each place).

## Google spending guard (added later)

| Item | Status |
|---|---|
| Ledger with daily + monthly limits per API, atomic under concurrency, blocked-call counter | ✅ unit + API tested (stubbed fetch, no real Google calls) |
| Limits clamped server-side to 90% of Google's published free tier; master "pause" switch | ✅ |
| Blocked calls never reach `fetch` (verified by test) | ✅ |
| Page loads never call Google; suggestions/road lines/refine are on request; search on Enter; photos off; minimal field masks | ✅ |
| Google's free-tier numbers and field-mask→SKU mapping | 🟡 taken from Google's pricing/SKU pages at the time of writing; Google may change them, and basic-vs-traffic/transit Routes tiers were not stated, so Routes limits assume the worst case |
| Hard stop inside Google | ⛔ not something Routiq can do — you must set quotas in Cloud Console (README) |

## Known limitations / gaps (please read)

1. **Credentials never exercised:** Google Maps Platform and every LLM provider (see above).
2. **Docker stack not run** in the authoring environment.
3. **Python service scope:** only itinerary sequencing. AI orchestration is in the Next.js process (deliberate deviation, documented in README).
4. **Offline:** read-only. A service worker caches previously fetched pages/GET data (e2e-tested in Chromium). There is no offline write queue; edits made offline fail with an error. Caches are cleared on logout.
5. **Seasonal relevance** is a coarse heuristic (place types + your season tags), labelled as such.
6. **Distance statistic** counts only Google-routed legs of completed trips and is `—` otherwise; flight distances are not computed.
7. **Cross-day drag-and-drop** is not in the UI (API supports `moveToDayId`); reordering within a day is drag-and-drop/keyboard.
8. `ItinerarySegment` table is created but unused (legs are stored on stops).
9. **Security:** no 2FA or email password reset; booking references/documents are not encrypted at the application level; rate limits are per-user/IP in Postgres; the first-run registration is open unless `REGISTRATION_DISABLED=true`.
10. **Accessibility:** semantic roles, labels, focus rings and keyboard drag-and-drop exist; no formal audit (axe/screen-reader) was done.
11. **Import:** Google Takeout entries without coordinates need a Google key to be resolved by name; otherwise they are reported as unresolved.
12. **Marker clustering** activates above 25 markers on the Google map only.
13. No physical-device or Safari/Firefox testing; e2e ran on Chromium only.
14. Currency conversion uses the user-entered/stored rate or the free Frankfurter (ECB) API when reachable; weekends/holidays and rate freshness follow that API.

## Missing credentials / to-do for you

- [ ] `GOOGLE_MAPS_BROWSER_KEY`, `GOOGLE_MAPS_SERVER_KEY` (+ enable the four APIs)
- [ ] `AI_PROVIDER` and the matching key (or a local Ollama with a tool-capable model)
- [ ] Strong `POSTGRES_PASSWORD`, `AUTH_SECRET`, `AI_SERVICE_TOKEN`
- [ ] A domain for `SITE_ADDRESS` if exposing remotely
- [ ] First `docker compose up -d --build`, then `./scripts/check-persistence.sh`
- [ ] Off-site copy of `./backups`

## Outstanding bugs

None known at the time of writing. Issues found and fixed during QA: icon-only "Add place" button had no accessible name on mobile; hydration mismatch from a time-based greeting; duplicate-address detection was wrongly bounded by coordinates; per-route rate limits shared one counter with the global limit.
