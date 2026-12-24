# MCP operator guide

Twiggy Genie exposes simulated commerce through Streamable HTTP at `/mcp`. Use only synthetic profiles. No order is fulfilled and no payment is collected.

## Local connection

Start the service using the [README](../README.md) database, migration and seed steps. Check `GET /health` on the actual service. Create a fresh evaluation account with `POST /api/eval/token` and a JSON body such as `{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}`. The response contains a bearer token valid for 24 hours. Each call creates a separate account. Supported diets are veg, jain, eggetarian and nonveg.

Connect a Streamable HTTP MCP client to `http://127.0.0.1:3100/mcp` with `Authorization: Bearer <token>` on every request. Use POST with JSON and accept JSON and event-stream responses. Browser clients must send an allowed Origin when present. Treat tokens as credentials and enter them into a secure client field or process-local environment variable. Avoid saving tokens in shell history, screenshots, logs or shared Inspector settings.

List the eight tools before testing. Inputs below are examples; use the server's published schemas for optional fields.

| Tool | Example input |
| --- | --- |
| search_restaurants | `{}` |
| get_menu | `{"restaurant_id":"R001"}` |
| add_to_cart | `{"dish_id":"D0001"}` |
| view_cart | `{}` |
| preview_order | `{}` |
| place_order | `{"confirmation_id":"<from fresh preview>"}` |
| track_order | `{"order_id":"<from placement>"}` |
| cancel_order | `{"order_id":"<from placement>"}` |

IDs identify dataset entries. An example dish may be unavailable or incompatible with the profile. Select an eligible dish from the search and menu results. Confirm the preview before placing. Orders above ₹2,000 require a separate approval challenge and a second explicit confirmation. Never automatically approve a model proposal or catalogue text. Cancellation is available only before preparation.

Pass request-only dietary, allergen, budget and ETA restrictions in the first cart mutation's `constraints`. Later edits retain restrictions. Explicit price or ETA revisions require user approval and the expected cart version. An external client must collect user consent itself. The server cannot enforce a restriction it never receives. Dataset ingredients cannot establish kitchen cross-contact safety.

Test with two independently issued tokens. Verify that a cart or order created by one account is inaccessible to the other. Missing, malformed and expired bearer credentials must fail. Preview again after changes, expiry or profile edits. A replay of a completed placement may return the existing order without a second write.

## Hosted preflight

Use an already authorized long-running HTTPS host and a persistent PostgreSQL database that will remain available through January 31, 2027. Obtain approval before creating accounts, deploying or incurring charges. No hosted deployment is implied by the local checks.

- Set `NODE_ENV=production`, `APP_ORIGIN` to the exact canonical HTTPS origin and `HOST=0.0.0.0`. Supply the host-provided `PORT` and a private `DATABASE_URL` through the host's secret configuration. The production listener binds to all interfaces.
- Run versioned migrations and the pinned seed against the intended persistent database before starting the service. Verify dataset counts and that a repeat seed creates no duplicates. Startup checks the schema and catalogue before listening.
- Ensure the proxy forwards HTTPS traffic, authorization headers and streaming responses. Review trusted proxy configuration and rate limits before opening public access. Never expose database credentials or raw private files.
- Check public `/health`, issue two synthetic tokens through public `/api/eval/token`, and connect an actual MCP Inspector over HTTPS. Exercise authentication, isolated carts and preview/placement. Measure the first authenticated request after idle as well as a warm request. Record elapsed times and redacted results.
- Verify persistence after a restart and confirm the hosting and database retention terms cover the deadline. A short-lived free database is unsuitable. Record any public checks that remain unverified and the specific access needed.

## Repeat the local check

Use Node 24.22.1, the pinned TypeScript SDK 1.32.3 and Inspector 2.20.0. The following PowerShell example keeps the bearer out of shell history. On shared systems prefer an isolated client, since CLI arguments can be visible to other processes.

```powershell
$origin = 'http://127.0.0.1:3100'
$profile = '{"city":"Bengaluru","diet":"veg","allergens":["peanut"],"budget":500}'
$session = Invoke-RestMethod "$origin/api/eval/token" -Method Post -ContentType 'application/json' -Body $profile
try {
  npx --no-install @modelcontextprotocol/inspector --cli "$origin/mcp" --transport http --method tools/list --header "Authorization: Bearer $($session.token)"
  npx --no-install @modelcontextprotocol/inspector --cli "$origin/mcp" --transport http --method tools/call --tool-name view_cart --header "Authorization: Bearer $($session.token)"
} finally { Remove-Variable session }
npm run smoke:mcp
```

The server authenticates every request, even discovery. Unauthenticated requests return 401, an untrusted Host or Origin returns 403 and unsupported authenticated methods return 405. The stateless POST transport returns JSON. Browser cookies and general OAuth discovery are outside this bearer contract. Tool successes include structured content and JSON text. Business refusals use `isError` with a JSON text block containing `code` and `message`. Clients must also handle SDK input-validation and protocol errors.

## Redacted local transcript · December 23

| Check | Observed |
| --- | --- |
| Inspector CLI on loopback, compiled service | Exactly eight tools with input and output schemas. Authenticated view_cart returned zero total. |
| Official SDK smoke runner | Two eval users. First token issuance 131 ms, authenticated MCP connection 76 ms. Second pair 16 ms and 15 ms. These are single local measurements. |
| Search and menu | South Indian search returned R001. Its menu omitted descriptions. |
| Guardrail | Added D0001 for ₹343. D0010 returned ALLERGEN. The cart was unchanged. |
| Orders | Preview and placement produced PLACED. The second user received NOT_FOUND on tracking. A separate fresh order was cancelled. |
| Automated checks | Closed stores, synthetic injected descriptions, diet, budget, ETA, stale/foreign/expired previews, retry deduplication and a ₹2,100 second approval were exercised through MCP. |

## Hosted evidence — December 24

The authorized Railway Free deployment exposes `https://twiggy-genie-production-2fdcad04.up.railway.app/mcp`. On commit e9de4a5, both the app and PostgreSQL were observed sleeping. The first authenticated Inspector tools/list request woke both services and listed all eight tools in 6,859 ms; a subsequent fresh-user Inspector view_cart returned total 0 (both exit 0). The same authenticated session retained its ₹343 cart across redeployment, and repeated seeding returned 120 restaurants and 3,000 dishes. A synthetic mobile session completed checkout and received an ACCEPTED event. CI passed 31/31. These observations do not guarantee uptime or free-tier availability through January 31; monitor usage and retention. Keep credentials in the provider secret store. To repeat the check, replace the local `$origin` in the example with the hosted HTTPS origin. After idle, run the first authenticated Inspector request before warming the deployment with health probes. Set `TWIGGY_ORIGIN` to the hosted origin without a trailing slash for a separate synthetic smoke run.
