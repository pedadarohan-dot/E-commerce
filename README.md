# Twiggy Genie · Commerce API

[Approved plan](PLAN.md) · [First passing Linux CI run](https://github.com/pedadarohan-dot/Twiggy-genie/actions/runs/50793352742) · December 21, 2026

Day 3 exposes simulated ordering and tracking via REST and eight [Streamable HTTP MCP tools](docs/MCP.md). Use synthetic data only. No payment or fulfillment occurs. The browser agent and public hosting remain pending.

## Local setup

Use Node 24.22.1 for the pinned Inspector, npm and Docker. From the repository root in PowerShell, create the disposable local database once. If already created, use `docker start twiggy-day1-db` instead.

```powershell
docker run -d --name twiggy-day1-db -p 127.0.0.1:55439:5432 -e POSTGRES_DB=twiggy_test -e POSTGRES_PASSWORD=local_test_only postgres:16-alpine
docker exec twiggy-day1-db pg_isready -U postgres -d twiggy_test
```

Wait for “accepting connections”. Use the test-only connection below in each new shell. The scripts read environment variables directly. See [.env.example](.env.example) for host, port and optional local ZIP overrides.

```powershell
$env:DATABASE_URL='postgresql://postgres:local_test_only@127.0.0.1:55439/twiggy_test'
npm ci
npm run migrate
npm run seed
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

Open [local health](http://127.0.0.1:3100/health). Stop with Ctrl+C, then `docker stop twiggy-day1-db`. For development use `npm run dev`. Seed downloads the pinned organizer archive unless TWIGGY_ZIP points to a local copy. The importer verifies its SHA-256, JSON/CSV parity, original IDs and restaurant references before two transactional upserts.

## Try the API

Run in a second terminal. Keep tokens private.

```bash
curl -sS http://127.0.0.1:3100/api/eval/token -H 'Content-Type: application/json' -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

POST /api/eval/token returns only `{"token":"..."}` for a fresh demo account. Use `Authorization: Bearer <token>` on GET or PATCH /api/profile. Accepts veg, jain, eggetarian and nonveg. Budget is in rupees. Demo accounts and tokens expire after 24 hours with cleanup at startup and hourly. The eval endpoint allows 180 requests per minute per IP.

POST /api/auth/signup accepts email, password (12–128 characters) and a nested profile containing the same four fields plus a nonempty address string. POST /api/auth/login accepts email and password. Both set a seven-day HttpOnly session cookie. POST /api/auth/logout revokes the active credential. Profiles use the verified identity, reject extra write fields and increment revision on edits. Passwords use Argon2id. Only credential digests are persisted. Configure NODE_ENV=production, HTTPS and APP_ORIGIN for staging. Review trusted proxy configuration before enabling public traffic.

## Evidence and handoff

- Local Windows Node 24.15.0 and PostgreSQL 16 passed clean install, lint, typecheck, build and five Vitest integration tests. npm 12 blocked optional installation scripts for argon2 and esbuild. The actual hashing, TS execution and tests passed without changing approvals.
- Applied both migrations, reran them, then seeded twice. SQL returned 120 unique restaurants in six cities, nine closed, 3,000 unique dishes and minimum spice 0. Preserve level zero despite the organizer field summary.
- Compiled service returned HTTP 200 on GET /health and 401 on unauthenticated profile access. Two identical eval requests produced different owners. Changing A’s budget to ₹300 left B at ₹500. Tests cover all four diets, invalid login, logout, spoofed IDs, expiry and cleanup. No tokens or personal data recorded.
- Staging and Gemini streaming remain unverified. No project-linked authorized free hosting target, deployed database or Gemini credentials were found. Do not reuse local test credentials publicly.
- AI usage log, Dec 21. Codex integrated identity, contracts, migrations and verification. Three gpt-6-luna workers assisted with CI, catalogue import and integration tests. The lead reviewed the changes and ran the gates.

## Day 2 commerce checkpoint · December 22, 2026

Run the setup above again to apply migrations 003–005. Use the same session cookie or eval bearer on all routes below. Money is in rupees at the HTTP boundary and integer paise internally. The server derives the owner from the credential. No payment or fulfillment occurs.

| Request | Behavior |
| --- | --- |
| GET /api/restaurants | Filter by city, cuisine, min_rating (restaurant), diet, comma-separated allergens, max_price, max_eta, min_spice and max_spice. Each match satisfies all terms. |
| GET /api/restaurants/R001/menu | Unfiltered menus label unavailable dishes with eligibility and reason. Search excludes them. Descriptions stay out of responses. |
| GET /api/cart | Read version, rules, lines, estimated minutes and total. |
| POST /api/cart | Send {"dish_id":"D0001"} to add one. Supports quantity, operation, expected_version, request_id and constraints. |
| POST /api/orders/preview | Send {} or expected_version. Show the returned summary before asking for confirmation. |
| POST /api/orders | After consent send {"confirmation_id":"…"} within five minutes. For SECOND_APPROVAL_REQUIRED ask again for the displayed total, then send the same ID with challenge_response set to the challenge. |
| GET /api/orders/{id} | Owner-only snapshot and ordered event history. |
| POST /api/orders/{id}/cancel | Send {} while PLACED or ACCEPTED. Later attempts return TOO_LATE. |
| GET /api/orders/{id}/events | SSE status events. Reconnect with Last-Event-ID or ?after=sequence. Terminal states close the stream. |

For the first example use a Bengaluru veg profile, peanut exclusion and ₹500 budget. PATCH /api/profile with {"coordinates":{"latitude":13.04221,"longitude":77.61355}} to supply a location. Changing city or address clears old coordinates unless replaced. Without coordinates ETA uses a fixed city center. ETA equals slowest prep plus rounded-up Haversine travel minutes at 25 km/h. This is a simulation. Catalogue allergen tags cannot establish kitchen cross-contact safety.

### Mutation and consent rules

- Use add, set or remove with dish_id. For replace, target is the old dish ID and dish_id the new one. Confirm switching restaurants before switch with expected_version. Failed changes roll back. Use a unique request_id per edit and reuse only for exact retries. A replay returns the original response. Refresh the cart before further edits.
- Supply request-only restrictions at the first mutation, for example {"dish_id":"D0001","constraints":{"diet":"veg","allergens":["peanut"],"under":400,"max_eta":60}}. Search is read-only. The server cannot infer a restriction the client withheld. max_total is inclusive and under is exclusive. Rules persist and can tighten. Profile diet and allergies still apply.
- For a user-approved budget or ETA change send expected_version and approved_revision with max_total or max_eta on the edit. This leaves the profile unchanged. Clients must collect consent themselves. An override never replaces either checkout approval. Only a successful checkout resets basket rules.
- Placement locks the owner, cart and approval, checks current eligibility, prices, version, profile revision and expiry, then writes an immutable line snapshot, event and receipt and clears the cart atomically. One order per preview. Same-owner retries within expiry return the existing receipt. Never log approval tokens. Treat all returned strings as untrusted display data.
- The accelerated simulator advances after 15, 30, 60 and 90 seconds per stage. Database deadlines survive restarts. Reads and cancellation catch up overdue states. Events are committed with transitions.

### Verification and handoff

All 17 tests passed locally against PostgreSQL 16. The compiled service returned five restaurants for the Bengaluru vegetarian request with peanut exclusion, max_price=300, max_eta=30 and min_spice=4. Live SSE delivered PLACED and ACCEPTED. Temporary tables isolated simulated price, availability and allergy changes from the seed. Integration tests cover the Day 1 suite, dish-level filters, ETA, cart rollback, retry deduplication, checkout races, approval expiry, ₹2,000 and ₹2,000.01, cross-user denial, lifecycle recovery and SSE replay. Run npm test against twiggy_test only. Tests run serially with a 20-second per-test timeout after the original concurrent signup test exceeded five seconds locally.

AI usage log, Dec 22. Codex implemented and tested the commerce milestones and documented the integration boundary.

## Day 3 MCP checkpoint · December 23, 2026

With the server running, open another terminal in this checkout and run `npm run smoke:mcp`. This creates two fresh synthetic users and two simulated orders. It checks isolation and cancels the second order. The default target is `http://127.0.0.1:3100`. See the [operator guide and redacted evidence](docs/MCP.md) for Inspector setup, client responsibilities and deployment prerequisites.

The local suite passed 24 tests across five files. The smoke runner tests protocol behavior only. Genie, actual model evaluation, incognito verification and public HTTPS Inspector after idle remain Dec 24 gates. Dec 25 is reserved for conditional bonuses, regression and handoff to Rohan.

AI usage log, Dec 23. Codex integrated and verified the MCP server. Three gpt-6-luna workers contributed tool definitions and output schemas, integration tests and operator guidance. No public deployment was performed.
