# Judge walkthrough preparation

The competition asks the entrant to explain their own decisions, the code, AI usage and failures. This is a rehearsal guide, not a script to read during the assessment or a substitute for Rohan's own understanding. The project was built with substantial AI coding assistance directed and reviewed by Rohan; he should describe that honestly, including the initial Codex work and subsequent Dot implementation.

## The two-minute product demonstration

1. Open the [deployed app](https://twiggy-genie-production-2fdcad04.up.railway.app/). Start a fresh private demo in Bengaluru, vegetarian, peanut excluded, ₹500 budget. No payment or real delivery.
2. In Genie, ask: “Order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian.” Inspect the recommendation's item, restaurant, price, ETA, and basket. Explain why the model cannot invent or place a dish.
3. Say “make it two”. If it breaches the stricter ₹300 order cap, the cart must remain unchanged. Ask for a new preview and **read it** before confirming once. Orders shows the simulated event timeline; an early cancellation is explicit.
4. Browse manually, compare restaurant offers for one dish, and view the shared basket. This uses the same commerce service with no model call. Try Hinglish or an opt-in time/weather suggestion, then explain the editable voice draft and guest-group invite.

## Architecture to understand

- React/Vite views; Express owns authentication, chat streaming, REST and the eight official MCP tools. Genie calls the same HTTP MCP tools as an external client.
- PostgreSQL stores the organizer catalogue, profiles, versioned carts, order snapshots, confirmation records and event history. Authentication derives the owner from a short-lived token or session, not a supplied user ID.
- The deterministic intent parser extracts supported constraints; the commerce code filters and revalidates them. Gemini ranks an already-qualified shortlist. The model is deliberately not empowered to make payments, change constraints or mint consent.
- A preview is bound to cart/profile revisions. Any stale or mismatched approval is refused. A second separate approval is required above ₹2,000. Idempotency and transaction locking prevent duplicate orders.
- Cold starts and provider failures are separate issues: bounded database connection retries do not replay writes; ranking fallback is disclosed and cannot bypass fresh confirmation. An interrupted reply reconciles Basket and Orders instead of resending a potentially committed command.

## Evidence and limitations

Use [acceptance checklist](ACCEPTANCE.md), [MCP documentation](MCP.md), [architecture](../ARCHITECTURE.md), [published live Gemini report](../evals/results.day5.gemini.json) and the repository's actual CI results. The previous verified live Gemini result is 34/40, zero measured violations; the original fixtures are not altered. Six cases cannot exercise their literal expectation on the supplied catalogue/constraints. [Independent catalogue counts](../evals/feasibility.json) confirm zero matches even before additional filters: no paneer biryani in Pune, no Spice House 7, no chicken biryani in Delhi/Pune, and no Desserts-cuisine dish under ₹150 in Mumbai/Hyderabad. Reproduce with `node evals/feasibility.mjs`. This is evidence, not a new scoring rule. Supplemental tests cover high-value checkout and injected descriptions without pretending the missing restaurant or dish exists. The new CI regression runs all 40 original intents against genuine HTTP/MCP in local mode, separately from historical live Gemini evidence.

Be ready to explain a real failure: the provider/database/stream may fail; the response must preserve a safe basket and never automatically replay payment-like operations. Explain why an unrepresented allergen such as sesame cannot safely be treated as absent merely because it has no supported tag. The catalogue is a simulation and does not prove kitchen cross-contact safety. Voice accuracy depends on the browser and actual microphone; select Voice: Hindi before speaking Hindi and review the draft. The bounded Hinglish parser accepts “wo bhi 300 ke andar” and spoken “teen sau”; ambiguous “tika” clarifies rather than guessing. Optional semantic interpretation sends one short screened food preference fragment, never a full conversation, profile or credentials; proposed choices are filtered and require a user selection. Unknown exclusions fail closed. No hidden judge score or uninterrupted free-tier availability is guaranteed.

The AI walkthrough is the entrant's own one-attempt assessment. No assistant should take it or supply live answers.
