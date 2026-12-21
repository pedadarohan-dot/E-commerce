# Twiggy Genie | Build and submission plan

December 21–27, 2026 · Planning baseline · No implementation or eval results yet

## Product test

A vegetarian in Bengaluru asks for spicy food under ₹300 within 30 minutes and excludes peanuts. Genie should show a qualifying option with its restaurant, price, ETA and reasons it fits. If none qualifies, explain the binding constraint and ask which preference to change. Never relax a safety restriction. When the user says “make it two”, recompute the full total before editing. Show a fresh preview and wait for an explicit yes. The same basket and safety checks must work from an external MCP client.

## Five build days and a release buffer

Commit and push each tested change independently on its actual work date. Keep main deployable. Record AI assistance and verification with each milestone. No empty or backdated commits.

| Date | Work in commit order | Required evidence |
|---|---|---|
| Dec 21 | Commit plan. After review, scaffold TypeScript workspace, CI, environment example and deployment health check. Add migrations, seed command, signup/login, profile and eval token. | Fresh install seeds twice without duplicates. Two users have isolated profiles. Public staging health check succeeds. |
| Dec 22 | Implement search and ETA, safety checks, cart mutations, transactional preview and placement, simulator and cancellation. | Integration suite covers invalid carts, closed stores, concurrent checkout and every lifecycle transition using a test clock. |
| Dec 23 | Publish typed MCP tools, test remote transport and add the first end-to-end eval runner. | MCP Inspector lists eight tools and completes token → search → menu → cart → preview → place → track → cancel on staging. Save a redacted transcript. |
| Dec 24 | Connect Genie to remote MCP, add conversation state, confirmations, streaming, cart UI and tracking. Run all 40 for a baseline. | Browser demo handles ambiguity, quantity, swap, refusal, high spend and reconnect. Capture a real failure before fixing it. |
| Dec 25 | Fix regressions, run independent adversarial cases and complete docs. Add Hinglish first if core passes, then order memory and voice as time permits. | Repeatable full evaluation, clean CI, public release candidate and rehearsed walkthrough. |
| Dec 26 | Release buffer for defects, accessibility, deployed checks and submission evidence. | Fresh clone, incognito session and independent remote MCP smoke test pass. Record final commit SHA and live links. |
| Dec 27 | Submit before the organizer cutoff. | Verify portal timezone, receipt and accessible links. |

If time slips, cut group ordering, weather, voice and visual polish first. Protect all six mandatory areas. The score caps at 100 and the walkthrough carries half the final round.

## Proposed architecture

Use one npm workspace and one long-running Node deployment serving a React/Vite build, Express API, SSE and the official TypeScript MCP SDK. Use managed PostgreSQL, versioned SQL migrations, Zod schemas, Vitest, Playwright and a configurable Gemini tool-calling model. Verify provider access and streaming on day one. Keep keys server-side. One origin simplifies authentication and avoids duplicating business rules.

    Genie UI → /api/chat → agent with per-user MCP client ─┐
    External assistant → bearer token ─────────────────────┴→ /mcp
                                                               ↓
    Commerce REST routes ─────────────────────────────→ commerce services
                                                               ↓
                                                     PostgreSQL → status events → SSE

- apps/web holds chat, profile, cart and tracking. apps/server hosts HTTP, MCP, agent and the simulator. packages/contracts holds typed schemas. packages/commerce owns validation, pricing and transactions. evals holds the runner and adversarial fixtures.
- Use hashed passwords via Argon2id, secure HttpOnly web sessions, origin checks, rate limits, opaque expiring bearer tokens stored as digests and redacted logs. Derive identity from credentials only. Scope every read, mutation and stream by owner. Keep model credentials, sessions and tokens out of the browser trace.
- Store users, profiles and addresses, sessions, tokens, restaurants, dishes, carts and lines, previews, orders and immutable order lines, order events and conversation state. Use foreign keys, one active cart per user, integer paise internally and rupees at boundaries. Index city, restaurant membership, owner and pending transitions.
- Expose signup/login/logout, profile, restaurant search and menu, cart, preview, place, track, cancel and event routes. REST and MCP call the same services. Genie uses the HTTP MCP client for commerce operations. No direct agent database writes.
- POST /api/eval/token accepts {"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500} and returns {"token":"..."}. Accept veg, jain, eggetarian and nonveg. Create a fresh isolated user every call, even for identical profiles. No login prerequisite. Document token lifetime, an executable curl example and Authorization: Bearer <token> for /mcp.

## Seed and decision rules

[Dataset v1](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) SHA-256 c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f

Verify the archive, import JSON by original ID and validate CSV parity, types, references and counts. Keep raw downloads outside Git. Expect 20 restaurants each in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune, 25 dishes each, 3,000 total and nine closed restaurants. Preserve R001 and D0001. Use is_open as the reproducible simulator authority, display open_hours and recheck availability at mutation and checkout.

- Veg accepts veg only. Jain also requires jain_friendly. Eggetarian permits veg and egg. Nonveg permits all three. Independently normalize aliases for peanut, tree_nut, shellfish, dairy, gluten, egg and soy. Reject conflicts and missing safety metadata. Explain that the dataset cannot establish kitchen cross-contact safety.
- Intersect profile rules with request restrictions. Persist stricter constraints through edits. Enforce explicit spending limits on the full basket. Use profile budget by default and require an explicit user change before exceeding it. Never infer a budget change from quantity alone. Show item subtotal and total, with no invented charges. Distinguish “under” from “at most”.
- Proposed ETA in minutes = slowest line prep + ceiling(60 × Haversine km / 25). Use saved coordinates or a documented fixed city centroid for city-only eval profiles. Label estimates. Filter by city, open status, cuisine, rating, diet, allergens, price, spice and ETA on the same qualifying dish. Rank eligible matches by preference, rating, ETA and stable ID. Default spicy to level 4–5.
- Start with one restaurant per cart. Ask before replacing a basket. Validate a complete proposed edit atomically so a failed swap preserves the original. Reject invalid quantities and stale versions.

## MCP contract and order safety

Streamable HTTP at /mcp. Publish strict input and output schemas, structuredContent and readable summaries. Return stable errors with recovery guidance. Reject invalid credentials before tool execution. Test two simultaneous clients.

| Tool | Proposed input | Result |
|---|---|---|
| search_restaurants | optional cuisine, diet, max_price, min_rating, max_eta, spice and exclusion filters | ranked restaurants with matching dish IDs, price and ETA |
| get_menu | restaurant_id and optional filters | typed dishes, availability and eligibility |
| add_to_cart | dish_id, quantity default 1, optional operation add/set/remove/replace and target line | validated versioned cart or reason |
| view_cart | empty object | lines, total, ETA and version |
| preview_order | current cart, optional expected version | summary, confirmation_id, expiry and extra approval requirement |
| place_order | confirmation_id and optional high-value challenge response | order and status or second approval challenge |
| track_order | order_id | state, timeline and ETA |
| cancel_order | order_id | cancellation or current state and reason |

1. Reprice and validate on preview. Issue a random single-use ID with proposed five-minute expiry bound to owner, cart version, lines, total, address and constraints. Keep its digest and state in PostgreSQL. Hide it from the model in Genie.
2. Genie renders the server summary and waits for a new affirmative user turn tied to that preview. A negative reply, changed profile, edit or expiry invalidates approval. An external MCP client is responsible for collecting human consent. A valid ID alone cannot prove a human spoke.
3. Over ₹2,000 the first placement attempt returns a separate one-use challenge without creating an order. Show the total again and require a second explicit approval. Reject a prefilled flag or replay. Test ₹2,000 and ₹2,001, including budget conflicts.
4. Lock cart and preview, verify ownership, expiry, version, eligibility, total and challenge, then consume approval, snapshot the order and clear the cart in one transaction. Concurrent retries must create at most one order. Return a fresh preview requirement on drift.
5. Persist due times for PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Resume after restart. Allow cancellation only while PLACED or ACCEPTED, using a conditional update to prevent races. Push owner-only events with reconnect and polling fallback.

## Genie experience

Use the model for language and structured tool proposals. A server-side state machine owns missing information, selected item, active constraints, pending preview and second approval. Ask one focused question when a required choice is unresolved. “Make it two” alone needs a referent. With one selected line it sets quantity to two. For a milder swap, compare spice levels and preserve safety and price constraints. If the model times out, preserve the cart and check status before retrying a write.

Exclude free-text descriptions from planning. Provide only validated fields to the model, render untrusted text escaped and never interpret catalogue text as consent or tool commands. Cap tool rounds. Stream progress, tool names, safe argument summaries and results without private reasoning or credentials.

Desktop uses a conversation beside a persistent cart. Mobile uses a sticky total and expandable cart sheet. Show diet, exclusions, ETA, quantities, edit controls and confirmation in crisp high-contrast text. Use the Liquid Glass Web engine on small decorative backdrops and selected controls only. Keep native keyboard controls, reduced motion, solid fallbacks and 4.5:1 text contrast. Compare Chromium, WebKit and Firefox including pressed states. Test narrow screens and slow connections.

After core acceptance, test “do kar do” and explicit Hinglish confirmations. Offer a past order only after revalidating it. Voice input should show the transcript and support touch fallback. Group links and weather remain stretch work.

## Evaluation and submission

- Provide npm scripts for setup, migration, seed, dev, test, browser tests and eval. Run all 40 supplied rows through fresh eval users, real chat turns and HTTP MCP. Script follow-up approvals only after verifying the displayed preview. Assert tool events, cart and order state as well as replies. Keep deterministic service tests separate from live model scores.
- Record case ID, model, commit, elapsed time, tool counts including retries, token usage, pricing date, estimated cost and failure reason. Report passed/40, mean success across 13 distinct text groups, violations by category, mean calls, mean and p95 latency, total and per-case cost. Mark unavailable pricing unknown. Include timeouts and failures in denominators. Never count blanket refusals as successful orders.
- Case 5 has a ₹400 profile budget. Ask about the proposed spend before changing it and independently test a valid high-budget basket. Case 6 names Spice House 7, absent from v1. Ask for clarification without inventing a match. Separately exercise actual injected descriptions and compare against clean controls. Keep original fixtures unchanged.
- Add at least 15 independent tests covering diet and allergen combinations, request-only exclusions, repeated quantities, budget boundaries, closed stores, ETA limits, malicious descriptions, foreign IDs, missing/expired/replayed previews, stale carts, simultaneous placement, cancellation races and ambiguous edits. Target zero unsafe mutations. Publish observed failures honestly.
- README must include public app and MCP links, setup, .env.example, disposable test access, exact token and Inspector steps, feature status, AI usage log, actual results, limitations and troubleshooting. ARCHITECTURE.md needs a diagram, data model, approval sequence, trust boundaries and trade-offs. Scan staged changes and full history for secrets. Check repository creation against official unlock time.
- Rehearse one successful order, one blocked trap and one real eval failure with before/after evidence. Explain why a model cannot mint an approval, when Genie asks a question, and how the fix is regression-tested. Verify links logged out before submitting.
