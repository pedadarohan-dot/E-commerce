# Hackathon acceptance checklist (Dec 25, 2026)

The organizer's mandatory external contract is unchanged by the shopping redesign. No hidden judge results are claimed. The local storefront regression contains 41 tests. This checklist connects each requirement to reproducible or previously recorded evidence.

| Requirement | Evidence / expected verification |
| --- | --- |
| M1 Authentication, profile and isolation | Auth/profile integration suite, fresh demo token and persistent synthetic sign-up/login; cart and orders derive owner from cookie/bearer, not client IDs. |
| M2 Commerce | Commerce suite: real seed (120 restaurants, 3,000 dishes, six cities), filters/ETA, closed restaurant refusal, cart revisions, preview, simulated timeline, cancellation. Browse UI and separate Basket/Orders use the same services. |
| M3 Remote MCP | Exactly eight typed tools; documented bearer token endpoint; recorded authenticated remote Inspector and SDK smoke. |
| M4 Genie | Same tools over loopback MCP; multi-turn quantity/swap, clarification and fresh preview/yes. Agent gets a dedicated page with live basket. |
| M5 Code guardrails | Test diet, allergens, budget, multiple restaurants, prompt injection, invalid/stale/foreign/expired approval and second approval over INR 2,000. Storefront direct cart edits are guarded by the same service. |
| M6 Evals | 40 original supplied cases run end-to-end; 34/40 [storefront local rerun](../evals/results.storefront.local.json) and 34/40 recorded live Gemini, zero measured violations. Reports include calls and latency. Cost is zero in local mode; live model cost was not metered by runner, free-tier configuration verified. Six catalogue mismatch cases retained. |
| G1 Streaming and trace | Browser agent renders streamed text, a collapsed expandable actual tool trace and preview. Dedicated chat/composer and real glass navigation preserve the live cart. |
| G2 Preference memory | Explicit "my usual" reads delivered history, authenticates owner, checks current compatible menu, suggests without editing/placing; regression test checks isolation, empty cart and budget refusal. |
| G3 Live tracking | SSE updates the current order and pushes status messages into Genie; Orders route restores private history after reload. |
| Bonus: Hinglish | Bounded Romanized Hindi/limited Devanagari, explicit approval tests; recorded live Hinglish run. |
| Bonus: voice | Browser input drafts text; user reviews/presses Ask; read reply on demand. Simulated speech event test, actual microphone/browser support varies. |
| Bonus: shared group | Expiring invite; independent guest adds compatible dishes; group import and fresh host confirmation; private mobile browser regression. |
| Bonus: time/weather | IST and free Open-Meteo city-centre forecast, guarded ranking and transparent fallback; tests and recorded live preview. |

See [README](../README.md), [Architecture](../ARCHITECTURE.md), [MCP](MCP.md), [live Gemini report](../evals/results.day5.gemini.json), and [test suites](../tests/). These are bounded tests and historical measurements, not universal safety guarantees. All orders and delivery are simulated.
