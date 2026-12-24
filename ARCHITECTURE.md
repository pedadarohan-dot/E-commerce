# Twiggy Genie architecture

## Trust boundaries

```mermaid
flowchart LR
  UI[Browser] -->|cookie or demo bearer| Chat[POST /api/chat]
  Chat -->|SDK client over loopback HTTP| MCP[POST /mcp]
  External[Assistant or Inspector] -->|per-request bearer| MCP
  MCP --> Commerce[Commerce services]
  UI -->|profile, read cart, SSE| REST[REST API]
  REST --> Commerce
  Commerce --> DB[(PostgreSQL)]
  Worker[Simulator] --> DB
  Chat -. optional shortlist only .-> Gemini
```

Express serves the static browser app, API, chat stream and stateless MCP transport in one process. Node listens only after catalogue and migration checks. Browser chat never calls a private order service. Each turn opens an authenticated SDK client on a fixed loopback endpoint. For cookie sessions the server issues a two-minute bearer for the verified account, then deletes its digest when the turn ends. For demo users it forwards the authenticated bearer. A client cannot supply an owner ID or choose the server URL.

## Conversation and consent

The local parser extracts dish words, city-independent preferences, quantities and constraints. A missing referent triggers one question. A single matching line permits a quantity change or swap. For a milder replacement the agent reads the current spice level and searches below it. Search and mutations use the same eligibility services. The server keeps request restrictions on the versioned cart, including after later turns omit them. Restaurant descriptions never enter the response or ranking context.

In local mode the agent chooses from ranked matches. Optional Gemini mode streams a shortlist index from the configured model. Only a validated index can select a dish. A missing key, quota refusal or malformed response stops that search before mutation. This mode does not provide unrestricted language understanding. The model cannot approve an order. Chat streams real tool results as summaries and sends server-rendered reply text incrementally. It never exposes approval credentials in tool traces.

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
- Placement writes the order snapshot and initial event and clears the basket atomically. Due timestamps drive the simulator after restart. Order locks serialize cancellation and advancement. Browser tracking uses SSE and falls back to polling.

## Trade-offs

Run one application replica. Restarting loses conversational handles and recent-order pointers. Database orders and carts persist. Request a new preview after a restart. Multiple replicas would require shared turn state and locking. Demo tokens in session storage are accessible to page scripts, so keep the same-origin content policy and use disposable data. Unknown dishes and unsupported phrasing can cause false refusals. Allergen metadata cannot rule out kitchen cross-contact. Public host, TLS proxy, idle behavior and model quota still need independent verification.
