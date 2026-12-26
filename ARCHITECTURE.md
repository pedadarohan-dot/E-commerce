# Twiggy Genie architecture

## Trust boundaries

```mermaid
flowchart LR
  UI[Browser] -->|cookie or demo bearer| Chat[POST /api/chat]
  Chat -->|SDK client over loopback HTTP| MCP[POST /mcp]
  External[Assistant or Inspector] -->|per-request bearer| MCP
  MCP --> Commerce[Commerce services]
  UI -->|profile, manual browse/cart, history, SSE| REST[REST API]
  REST --> Commerce
  Commerce --> DB[(PostgreSQL)]
  Worker[Simulator] --> DB
  Chat -. optional shortlist or screened food fragment .-> Gemini
```

Express serves the static browser app, API, chat stream and stateless MCP transport in one process. Node listens only after catalogue and migration checks. Browser chat never calls a private order service. Each turn opens an authenticated SDK client on a fixed loopback endpoint. For cookie sessions the server issues a two-minute bearer for the verified account, then deletes its digest when the turn ends. For demo users it forwards the authenticated bearer. A client cannot supply an owner ID or choose the server URL.

## Conversation and consent

The local parser extracts dish words, city-independent preferences, quantities and constraints. A missing referent triggers one question. A single matching line permits a quantity change or swap. For a milder replacement the agent reads the current spice level and searches below it. Search and mutations use the same eligibility services. The server keeps request restrictions on the versioned cart, including after later turns omit them. Restaurant descriptions never enter the response or ranking context.

In local mode the agent chooses from ranked matches. Optional Gemini mode streams a shortlist index from the configured model. Only a validated index can select a dish. A missing key, quota refusal or malformed response stops that search before mutation. This mode does not provide unrestricted language understanding. The model cannot approve an order. A bounded, optional semantic recovery request may send only a screened residual food-preference fragment when a positive search phrase is unclear. It rejects control/private/safety-bearing wording, validates a strict proposal schema, preserves deterministic constraints, and never writes a cart or issues approval from model output. Residual script requires restatement; clear positive proposals can offer independently filtered choices for explicit selection, with tighter constraints enforced by the existing cart mutation. The local deterministic path does not call the provider. Chat streams real tool results as summaries and sends server-rendered reply text incrementally. It never exposes approval credentials in tool traces.

```mermaid
sequenceDiagram
  Browser->>Genie: Request or edit
  Genie->>MCP: view_cart, search or menu, add_to_cart
  Genie->>MCP: preview_order(expected_version)
  MCP-->>Genie: Summary and short-lived confirmation ID
  Genie-->>Browser: Summary and one-time turn handle
  Browser->>Genie: yes and matching turn handle
  Genie->>MCP: place_order(confirmation_id)
  opt Total exceeds ₹2,000
    MCP-->>Genie: Challenge, no order
    Genie-->>Browser: Ask again with a fresh turn handle
    Browser->>Genie: yes and new handle
    Genie->>MCP: place_order with challenge response
  end
  MCP-->>Genie: Receipt
  Browser->>REST: Owner-scoped status event stream
```

Each credential has separate in-memory consent state. Only an isolated yes or the corresponding button can advance it. Each turn consumes the previous handle. Concurrent turns for the same owner are rejected. Profile and basket versions, expiry, price, restaurant status and eligibility are checked again under database locks. An external MCP client must gather user consent itself. The server cannot prove a person clicked in an external client.

## Data model and failure handling

- Users own one profile and expiring credentials. Passwords use Argon2id. Demo accounts expire after 24 hours. PostgreSQL stores credential digests.
- Restaurant and dish IDs remain organizer IDs. Prices use integer paise. Delivery estimates use coordinates or city centers. The seed checks ZIP integrity and JSON/CSV parity.
- Each owner has one versioned cart with JSON lines, limits and a possible approved budget. Request keys deduplicate exact retries. Preview records bind snapshots to cart and profile revisions. A unique preview reference prevents duplicate orders.
- Placement writes the order snapshot and initial event and clears the basket atomically. Due timestamps drive the simulator after restart. Order locks serialize cancellation and advancement. Browser tracking uses SSE, with an owner-scoped status read as a fallback. Order history restores the latest order after a reload.

## Trade-offs

Run one application replica. Restarting loses conversational handles and recent-order pointers. Database orders and carts persist. Request a new preview after a restart. Multiple replicas would require shared turn state and locking. Demo tokens in session storage are accessible to page scripts, so keep the same-origin content policy and use disposable data. Unknown dishes and unsupported phrasing can cause false refusals. Allergen metadata cannot rule out kitchen cross-contact. Public HTTPS, remote MCP and free-provider quota were independently verified on December 24 (see hosted deployment and eval evidence below). Host sleeping and quotas remain operational limitations.

## Railway Free deployment

The root Dockerfile builds the React site and Node API in one image. Only compiled output, production dependencies, migration SQL and package metadata enter the runtime stage. The container runs as the unprivileged node user. Use one app service, one private PostgreSQL service with a persistent 0.5 GB volume and no public database endpoint.

1. Connect only the project repository on main. Set DATABASE_URL by referencing the private PostgreSQL connection variable in Railway. Never put the resolved value in Git. Assign a public HTTPS domain to the app only.
2. Railway supplies PORT and RAILWAY_PUBLIC_DOMAIN. The listener derives an HTTPS origin only for a generated subdomain of up.railway.app. For a custom domain supply APP_ORIGIN explicitly, with no trailing slash. Origin validation and secure cookies remain enabled.
3. In the web service's Deploy settings, set **Pre-deploy command** to `npm run prepare:db` and **Healthcheck Path** to `/health`. Railway ignored the legacy railway.toml on this new service. The first boot failed because the migrations table was missing. With the explicit settings, five checksummed migrations ran and the seed upserted 120 restaurants and 3,000 dishes. The runtime checks the schema and catalogue before listening on 0.0.0.0.
4. The image sets TWIGGY_ON_DEMAND=1. On startup overdue orders advance from stored timestamps. Tracking, cancellation and live SSE reads also advance them under the order lock. Between requests the hosted simulator avoids the two-second database poll. Idle pool connections expire after ten seconds. The local default keeps the periodic simulator.
5. Keep GENIE_MODE=local until the no-billing provider project and its model quota are verified. Confirm cold HTTPS MCP access after both services idle, restart persistence, incognito signup and order consent before publishing a live URL. Verify usage periodically. Free compute stops if the monthly allowance runs out.
Local release rehearsal, December 24. Two 512 MiB containers on a private Docker network ran the pre-deploy command twice. PostgreSQL retained five migrations, 120 restaurants and 3,000 dishes. The compiled UI, token issuance and a chat preview worked. After restarting both services the same test token retrieved the cart. Fourteen seconds later PostgreSQL had no other active or idle connections. This does not establish hosted latency, billing or availability.


Hosted release evidence, December 24: both Railway services were observed sleeping before authenticated MCP Inspector discovered all eight tools in 6,859 ms. A fresh-user view_cart succeeded and returned zero, and the same earlier session retained its ₹343 cart through the second deployment. Repeat seed and 31 CI tests passed. Metered usage was $0.0005 at the check; free-tier longevity remains conditional. The hosted agent initially used local mode. The subsequent Gemini configuration uses a verified unbilled free-tier project and Gemini 3.5 Flash-Lite, with an initial pre-deploy timeout recovered by waking PostgreSQL and retrying. See the README and separate hosted evaluation evidence for measured results and remaining reliability limitations.

Database resilience: before any SQL statements, migration, seed and account creation retry only transient connection-acquisition failures, at most twice with short backoff. Each migration attempt creates a fresh client; failed credentials and transaction failures are not retried. Runtime pool connection timeout is five seconds. Local 33-test regression passed; hosted availability remains dependent on Railway Free resource capacity.

## Day 5 extension boundaries

Hinglish uses explicit bounded phrase substitutions and a separate exact-affirmative check on the unmodified request. An unknown exclusion or residual Hindi negation fails closed before writes. Voice uses browser speech recognition and synthesis on demand; results only fill the editable composer. The core chat / MCP authentication, write contract and preview tokens are unchanged.

Time-of-day and weather rank the already-filtered shortlist, never generate new SKUs. Weather uses a fixed city coordinate, a bounded cache with a short timeout, no address or user identifier, and a transparent time-of-day fallback.

Migration 006 adds group_orders and group_lines. Invite secrets are random 256-bit strings with only their SHA-256 digests persisted. The link fragment does not travel in HTTP URLs; the guest sends it in a request body, scoped to guest menu and contribution only. The server locks the group row and host profile for additions/import, validates host preferences and all declared group restrictions, revalidates catalogue and shared cap, bounds contribution count, and supports safe duplicate request IDs. A host-authenticated transaction imports into an empty cart, carries the strictest diet and union of allergens into existing cart constraints, increments cart version and closes the group. There is no group placement endpoint. The ordinary preview and fresh explicit confirmation remain mandatory. Expired groups are cleaned up; guest mode exposes no addresses, credentials or order histories. Group diet is intentionally group-wide, not independently assigned orders, and an invite holder could fill the shared budget, so share only with trusted people.


## Storefront and preference memory

The React shell uses four fragment-addressable views: Browse (default), Genie, Basket and Orders. Their state is shared by one authenticated client hook. Navigation is history-aware; the private group-invite fragment remains separate. Browse offers actual eligible restaurants/dishes, search, price/diet/cuisine/rating/ETA filters and direct basket edits using the existing REST cart endpoint, version and request ID. It never calls the model or automatically creates a preview. In Basket, Review order invokes the same MCP-backed chat checkout; explicit fresh confirmation and the high-value challenge are unchanged. Manual cart edits invalidate the client approval handle and change the server cart version; old preview tokens cannot place a changed basket.

GET /api/orders returns at most 20 orders for the authenticated owner, excluding address and coordinates, and advances overdue simulator states. Orders restores the most recent order and follows its owner-only SSE stream; older order summaries appear separately. Cancellation uses the existing early cancellation API after an explicit button confirmation. The explicit "my usual" Genie request reads the owner's recent delivered history, counts previously ordered dish IDs, checks the current city's menu and active cart restrictions via the MCP tools, and returns a selectable suggestion only. It does not call Gemini, add to the cart, or order. Subsequent Add and checkout use the unchanged checked MCP flow. No new MCP tools, schema migrations, API keys or provider services are required for this extension.
