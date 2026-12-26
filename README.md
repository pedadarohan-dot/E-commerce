# Twiggy Genie · Conversational food ordering

[Architecture](ARCHITECTURE.md) · [MCP setup](docs/MCP.md) · [Evaluation evidence](evals/results.json) · [Approved plan](PLAN.md) · [Organizer checklist](docs/ACCEPTANCE.md) · [Walkthrough preparation](docs/JUDGE_GUIDE.md)

Twiggy opens a dedicated restaurant storefront with search, filters, dishes and a manual basket. The separate Genie view streams an ordering conversation alongside the same editable basket, actual tool calls and live order updates. All orders are simulated. Use synthetic data only. The browser agent and external clients use the same authenticated Streamable HTTP tools.

**Try the [live demo](https://twiggy-genie-production-2fdcad04.up.railway.app/)** or open [Genie locally](http://127.0.0.1:3100/). Open **Preferences**. Choose Bengaluru, vegetarian, peanut exclusion and ₹500. Select **Start demo** for a fresh 24-hour user. For a persistent test login enter a synthetic address, a unique email at example.test and a disposable password of 12–128 characters. Create an account and use **Sign in** with those details after logout. No shared credentials are published.

The hosted MCP endpoint is `https://twiggy-genie-production-2fdcad04.up.railway.app/mcp`. Request a fresh token with `POST /api/eval/token` on the same origin. Railway Free services may sleep between requests.

Try “something spicy under ₹300 in 30 minutes, no peanuts, I am vegetarian”. Review the price and ETA, select **Keep editing**, then try “make it two”. The spending ceiling still applies. For a quantity and swap demo use a fresh ₹1,000 Bengaluru table, “add D0001”, “make it two” and “swap it for something less spicy”. Only an explicit yes to the current preview can place it. A new approval is required above ₹2,000.

## Day 4 results · December 24, 2026

The local run used the deterministic English parser, real authenticated MCP requests and PostgreSQL. It did not call Gemini. In a second terminal with the app running, use `npm run eval` for all 40 organizer rows and `npm run test:browser` for fresh desktop and mobile Chrome contexts. Chrome must be installed. The runner uses the organizer ZIP from TWIGGY_ZIP or the pinned download. It replaces evals/results.json and creates synthetic accounts and orders. Use only a disposable test environment.

| Measure | Observed |
| --- | --- |
| Task success | 34/40 (85%) |
| Mean success across 13 distinct prompt groups | 77.69% |
| Measured constraint violations | 0 |
| Mean MCP calls including confirmation turns | 3.975 |
| Mean / p95 end-to-end local latency | 173.5 / 278 ms |
| Model API cost | $0 total, $0 per case in local mode |

Each case starts with a fresh profile and a ₹500 default if omitted. The evaluator examines the returned basket against the independent seed, applicable price, diet, allergy, availability, spice, timing and dish checks, watches for premature placement, and checks the stored receipt after a valid preview and synthetic yes. Latency includes user creation and verification. This is finite test coverage, not a guarantee about unseen requests.

**Six failures remain in the denominator. [Independent read-only catalogue feasibility audit](evals/feasibility.json) verifies zero candidate matches even before additional eligibility filters; reproduce it using `node evals/feasibility.mjs` against the original checksum-pinned archive.** Case 5 cannot exercise high-spend checkout with the requested listing in Pune. Case 6 names a missing restaurant. Cases 15 and 29 lack open chicken biryani listings in Delhi and Pune. Cases 20 and 34 lack qualifying vegetarian, tree-nut-free Desserts listings in Mumbai and Hyderabad. Separate MCP tests exercise a real high-value basket and a synthetic injected description.

**Failure and fix.** An initial run scored 18/40 and missed the spice floor in the first request. A plain “spicy” now requests level 4 or higher. The parser also handles “for two”, cuisine names and dietary phrasing. A separate swap regression treated “it” as a dish name. The agent now resolves a single cart line and tests that the replacement is strictly milder with the same quantity.

**Hosted checks, December 24.** On commit 6ad90b3, HTTPS health returned 200 and authenticated Inspector listed all eight tools. The remote SDK run verified isolation, unchanged carts after refusals, stale preview rejection, a second approval for ₹3,430, safe replay and cancellation. A fresh 390 × 844 Chrome session with reduced motion declined a preview, requested another, confirmed a simulated order and saw it accepted. A reduced viewport simulated keyboard space. Local Chrome checks cover nine layouts. On commit e9de4a5, a second Railway deployment seeded the same 120 restaurants and 3,000 dishes; the original authenticated session retained its ₹343 cart across redeployment. Both the application and PostgreSQL were observed sleeping before an authenticated MCP Inspector tools/list request woke them and listed all eight tools in 6,859 ms. A subsequent Inspector view_cart returned an empty cart for a fresh user (exit 0). All 31 CI tests passed. Recorded Railway metered usage at this check was $0.0005, not a guarantee of continued free availability. See the [deployment checklist](ARCHITECTURE.md#railway-free-deployment).

Local mode needs no provider. Gemini ranking requires an approved free-only key, verified available model and explicit environment flags from .env.example. The flag attests to external verification and does not itself check billing. The hosted demo now uses Gemini 3.5 Flash-Lite for constrained selection among already-filtered dishes; dialogue and tool execution stay in code. Ranking receives the parsed preference and public shortlist, not credentials, raw chat, addresses or approval handles. The optional semantic recovery described below sends only a short, screened food-preference fragment when deterministic matching cannot interpret clearly relevant wording. Use synthetic data only. A provider error stops selection without switching providers.

**Live Gemini evaluation**, December 24: [full per-case JSON](evals/results.gemini.json), generated against the public Railway service. This is a separate run from the deterministic baseline above.

| Measure | Observed |
| --- | --- |
| Task success | 32/40 (80%) |
| Mean success across 13 prompt groups | 68.46% |
| Measured constraint violations | 0 |
| Mean MCP calls | 3.725 |
| Mean / p95 end-to-end latency | 1,950 / 4,615 ms |
| Model cost | Not metered by the runner (null); model text pricing is free on the verified unbilled project |

Eight failures remain: the six catalogue-related cases described above, plus response errors for cases 2 and 30. Separate targeted follow-up probes initially encountered HTTP 500 during demo-token creation; later both cases successfully produced Gemini previews (₹409 Rava Upma and ₹272 Idli Sambar respectively), with no placement before consent. The follow-ups were preview-only, not a replacement full evaluation, so the original 32/40 stands. Railway also had one pre-deploy database connection timeout; waking the database and retrying restored service. These intermittent issues are known limitations, not evidence of universal reliability. A follow-up robustness fix retries transient database connection acquisition at most twice before migration, seeding or account creation, never replaying transactions. The two new focused tests and full local regression passed (33/33); lint, typecheck and production build also passed.

To reproduce on an authorized unbilled provider deployment, set `TWIGGY_ORIGIN` to its HTTPS origin and `TWIGGY_EVAL_MODE=gemini`, then run `npm run eval`. The runner waits 6.5 seconds between cases, verifies the actual agent mode and writes `evals/results.gemini.json`, preserving the local baseline. The shared free quota must be checked before running. Do not run multiple evaluations concurrently. The provider model is [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite).

AI usage log, Dec 24. Codex integrated the MCP client, consent controls, streaming agent, evaluation checks and browser tests. Three gpt-6-luna workers contributed frontend, parser and runner drafts. The lead tested and revised all three. Bonus work and submission remain separate.

## Day 5 bonuses - December 25, 2026

The same eight MCP tools and core checkout contract are unchanged. These are optional extensions of the existing web experience.

| Bonus | How to try |
| --- | --- |
| Hinglish | Mujhe spicy dosa chahiye 300 rupaye se kam, 30 min mein, moongfali nahi, veg hoon; "do kar do" changes quantity; an exact "haan" is valid only for the current preview. |
| Voice (in and out) | Tap Speak; review the editable transcript and press Ask. Read reply plays the latest message on demand. |
| Group ordering | Sign in or start a demo, open the Basket tab, then Order together, select an open restaurant and a shared budget, and copy the expiring invite. Open it in another browser to add items with dietary exclusions. Refresh/import on the host, then explicitly review and confirm. |
| Time/weather suggestions | Try Suggest something for now or Suggest something for the current weather, optionally with a budget. The agent ranks only eligible catalogue dishes. |

The bounded Hinglish mapping handles the demonstrated Romanized phrases and a limited Devanagari vocabulary. It is not unrestricted language translation. Unresolved exclusions ask for clarification. Browser speech is optional and may use your browser's recognition service; no audio is stored by Twiggy Genie and no paid speech API is used. Recognition depends on browser, network, locale and microphone permission; typing always works. Speech events are tested with a simulated recognizer, not a claim of accuracy on every microphone. The user must deliberately submit the transcript; voice does not automatically send or confirm anything.

Group links expire in 12 hours, are stored as digests, and are scoped to the shared basket. Guests cannot place orders or inspect the host's private profile, cart, or order history. Different contributors may specify their own rules, but we intentionally apply the strictest diet and union of exclusions to every line: this is more conservative than separate dietary meals, and it may refuse otherwise safe mixed orders. Group import is atomic into an empty personal cart, closes the invitation, and leaves the standard preview/confirmation and high-value challenge unchanged. The host and guest use the same eligible catalogue. No payment or delivery is real.

Time suggestions use time of day in IST. Explicit requests such as “Suggest something for weather”, “Recommend a meal based on the weather”, or “What should I eat in this weather?” opt in; weather requests use only the selected profile city’s public city-centre coordinate and current model data from [Open-Meteo](https://open-meteo.com/), free non-commercial API, cached for 15 minutes. A 2.5-second timeout or unavailable forecast falls back transparently to the meal period. The service never sends the address, exact location, profile or credentials to the weather provider. A recommendation never bypasses diet, allergens, budget, availability or explicit checkout. A standalone cuisine reply immediately after a contextual recommendation retains that context and returns eligible choices without changing the basket. The exact spoken phrasing “Mujhe Garma Garam dosa chahie vah bhi 300 ke andar” retains the strict spending limit; serving temperature cannot be guaranteed by the menu.

**Day 5 verification.** The original 40 organizer intents were rerun against the local deterministic agent: [34/40, zero measured violations, 3.975 mean tool calls, 298 ms mean / 530 ms p95](evals/results.day5.local.json). The same six catalogue limitations remain; the original 32/40 Gemini run above is not overwritten. The separate bonus tests cover Hinglish, unknown exclusions, exact fresh consent, time/weather caching and fallback, group isolation, dietary rules, budget, idempotent additions, invite closure and import without ordering. Use `npm test` and `npm run test:bonus-browser` for the checks; the latter uses independent host/guest browser sessions and simulated speech events. The browser suite also exercises nine device layouts. A manually initiated synthetic weather request obtained a city-centre forecast and a valid preview without placement. These are finite tests, not a universal safety claim.

**Day 5 live Gemini rerun:** [34/40 (85%), zero measured constraint violations](evals/results.day5.gemini.json), against the deployed Day 5 bonus commit `978730f`. Generated 2026-12-24 20:05:02 UTC. Across the same 13 distinct request groups, mean success was 77.69%; mean tool calls 3.975; mean latency 2,877.5 ms; p95 6,978 ms. Every case recorded Gemini mode, and both previously errored cases passed. Six catalogue-related failures remain (5, 6, 15, 20, 29, 34); the evaluation inputs and catalogue were not changed. Cost is unreported in the JSON; the provider was configured on the free tier. The earlier 32/40 run is retained as historical evidence, not replaced.

**Database wake resilience:** A subsequent hosted user test returned HTTP 500 on chat and the basket read while Railway PostgreSQL was restarting. The database reported ready seconds later, and the next request succeeded. Bounded retries now cover transient connection acquisition before transactions and standalone authentication/profile reads, with backoff of 0.5, 1.5 and 3 seconds. No order, cart mutation, or transaction is automatically replayed. If a wake longer than that retry window still fails, the API reports temporary unavailability instead of encouraging a blind duplicate order. Regression tests inject the restart error into authentication and verify a single cart addition and valid preview. The Day 5 evaluation above predates this resilience change and is preserved.

**Storefront regression, Dec 25:** The complete original 40-case deterministic suite was rerun after introducing the separate shopping views and explicit delivered-history suggestion. [34/40 passed, zero measured violations, 3.975 mean MCP calls, 319.1 ms mean, 659 ms p95, local model cost $0](evals/results.storefront.local.json). The same six supplied-catalogue limitations remain. The previous live Gemini report is retained separately rather than claiming a new hosted evaluation.

**Final competitive resilience audit:** Expanded natural quantity and negated-spice handling; unsupported or multi-item ingredient exclusions clarify rather than silently dropping later restrictions. Ranking falls back transparently to the deterministic qualified shortlist if Gemini is unavailable (reported separately as `local-fallback`, not a successful Gemini rank). Existing cart rules are applied when choosing subsequent recommendations. After lost stream completion, the client clears consent and reconciles the basket and private orders without retrying a mutation. Chat can reconnect to the authenticated owner's active/recent order while refusing to guess between multiple active orders. A new real HTTP/MCP CI test reruns all 40 unchanged organizer intents and enforces the historical 34/40 minimum, zero measured violations and zero model cost in local mode. See [walkthrough preparation](docs/JUDGE_GUIDE.md). The previous hosted model report remains historical; the fallback and outage tests use simulated failure, not extra paid model calls.

**Bounded spoken-language recovery:** Hinglish requests such as “Mujhe teekha khana chahiye wo bhi 300 ke andar” now use ordinary deterministic filters, including spoken teen sau and tees-minute limits; ambiguous “tika” asks whether the user means spicy food or tikka. The recognizer exposes Voice: English and Voice: Hindi (en-IN / hi-IN) and still produces an editable transcript without automatically sending it. In optional free Gemini mode, unresolved food-preference wording can make one bounded five-second structured-interpretation request containing only a screened residual fragment (no account data, full conversation, addresses, credentials, IDs or approvals). The model cannot provide actions or change the basket. Residual script/uncertain language requires the user to restate restrictions; low-risk positive proposals can show actual independently filtered menu options for explicit selection. Deterministically parsed rules and model-proposed tighter rules carry into the next edit; unknown exclusions clarify. No paid provider, new MCP tool, altered catalogue or claim of arbitrary-language accuracy is introduced. The original eval reports are unchanged.

**Final interface refinement:** [Design notes and references](docs/UI_DESIGN.md). The interface separates Browse, Genie, Basket and Orders. Browse provides restaurant-specific menus, search, filters, sorting and manual Add without a model call. The same authenticated versioned cart is shared across pages, and checkout still requires the existing preview and explicit consent. Orders includes live status, owner-only history and early cancellation. The Parcha-inspired WebGL refractive navigation and moving lens, glass composer and primary actions work across the four views, with an accessible reduced-motion/no-WebGL fallback. Genie uses a multiline bottom composer, conversation bubbles and collapsed expandable real tool activity. Preference memory is an explicit opt-in query using delivered order history, revalidated against the current catalogue. No past item is automatically added.

To write a separate local report while preserving earlier scores, set `TWIGGY_EVAL_OUT=evals/results.day5.local.json` when running the evaluator in local mode against a healthy disposable instance. For Day 5, Rohan directed the Dot assistant to implement the bonuses without another Codex run; the Dot wrote and reviewed the code, ran the regression and browser checks, and documented the limitations. Rohan chooses the project direction and is responsible for explaining the AI-assisted implementation and personally submitting it.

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
- The public demo uses a deterministic parser and Gemini ranking; the local baseline remains reproducible without provider access. Do not reuse local test credentials publicly.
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

The Day 3 suite passed 24 tests across five files. The smoke runner tests protocol behavior only. Dec 25 is reserved for conditional bonuses, regression and handoff to Rohan.

AI usage log, Dec 23. Codex integrated and verified the MCP server. Three gpt-6-luna workers contributed tool definitions and output schemas, integration tests and operator guidance. No public deployment was performed.

## React interface

React 19 and Tailwind CSS 4 build into `dist/web` with Vite. Run `npm run build:web` after editing the UI, then refresh the server URL. Only the compiled site is served. Native selects retain system pickers. The basket jumps into view from the header on narrow screens. Use **Keep editing** or Escape to decline the current preview. Every further change needs a fresh approval.

The UI uses [Bilal Abdullah Gürşen’s Liquid Glass UI](https://github.com/bilalgursen/liquid-glass/tree/38ed8b9b2792e80cc6878230f395318a9c1d4d61/src/components/liquid-glass) under its [MIT license](apps/web/components/liquid-glass/LICENSE). Components and engine are copied verbatim from this revision. The liquid surface and the dialog’s unframed optics avoid an expensive second shader on Intel Windows graphics. The kit handles missing WebGL2. To run the full Chrome suite on its fallback in PowerShell, set `$env:NO_WEBGL='1'` before `npm run test:browser`. Remove it with `Remove-Item Env:NO_WEBGL` to test the GPU path. The suite creates disposable test accounts and simulated orders.

AI usage, December 24. Codex integrated and reviewed the React migration. Two GPT-6 Luna Low workers drafted the state hook and responsive tests. The original local dish illustrations are illustrative. Prices, availability and delivery estimates come from the authenticated service.
