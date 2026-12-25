# Interface design notes

The final design pass makes the conversation the primary action and the catalogue useful, instead of treating the screen as a promotional landing page. It changes presentation only; the existing agent, tools, catalogue, order checks, and data persistence are unchanged.

- One calm green accent, neutral surfaces, clear typography, readable prices, and a compact food list with the action visible before interaction.
- Plain language, consistent controls, a single primary action in each decision context, and no ornamental hero, sparkle, repeated labels, or decorative badges.
- Liquid Glass stays on the request input, its send control, and the order review interaction. Other controls are deliberately simpler, so the tactile interactions have a purpose.
- The self-hosted Figtree font is distributed with its original SIL Open Font License. The menu uses existing project illustrations, not outside photographs or invented food metadata.
- Preserve keyboard focus, native select behavior, reduced-motion support, and usable narrow/short layouts.

## References

- [Gokhan Kurt: How to unslop your UI, part 1](https://x.com/gkurttech/status/2136014514784989589), discussion and author replies. The video itself was unavailable during review.
- [Grant Evans: design review skills](https://github.com/gwevans/skills), for practical hierarchy and eliminating repetitive UI decoration.
- [Damir Sokolovsky: Unslop](https://github.com/heydamir/unslop), for restraint, character, and prioritizing content.
- [Emil Kowalski: Design Engineering](https://github.com/emilkowalski/skills/blob/main/skills/emil-design-eng/SKILL.md), for short deliberate transitions and reduced motion.
- [Swiggy add-dish flow](https://mobbin.com/explore/flows/5b80a85e-49f1-4b55-801c-619bdc7e1f8f), [DoorDash menu](https://mobbin.com/explore/screens/1109894d-6a48-4de6-aced-3fa9a2d302d7), [Wolt order summary](https://mobbin.com/explore/screens/476f122e-f081-4448-b70d-485f436b5d85), as interaction references, not copied screens.
- [Figtree](https://github.com/google/fonts/tree/main/ofl/figtree), self-hosted with its license.


## December 25 conversation-first liquid glass refinement

Owner reference: [Parcha](https://parchabill.netlify.app/). The shorter spelling returns 404; inspected the working public onboarding, desktop navigation, mobile bottom dock and glass control surfaces, plus the owner's existing Ask-view design screenshots. The salient details are a tactile refractive rim, clear rounded controls with a traveling selected lens and an uncluttered bottom composer. Twiggy keeps its own green palette and the required live basket.

- Real existing Bilal Gürşen WebGL glass kit now powers the navigation track, traveling GlassLens, primary actions, selected header/voice controls and the floating composer, with a solid/frosted fallback. Avoid a WebGL canvas on every product tile.
- The Genie interface is now a conversation-first chat workspace: centered empty-state suggestions, separate user and assistant messages, controlled scroll, multiline editor (Enter sends, Shift+Enter adds a line), voice draft/read-back actions, compact mobile basket shortcut and live side cart retained.
- Tool traces are required evidence, not removed. A readable compact Activity summary is collapsed by default; expanding it shows actual authenticated tool names and results. No internal reasoning is displayed.
- Navigation remains four hash-addressable views with keyboard-operable tabs, visible focus, responsive placement, accessible labels and reduced-motion fallback. Checkout, model, commerce, MCP and guardrails are unchanged.

Run `node tests/glass-chat.mjs` against a local synthetic instance for normal WebGL canvas readiness and actual moving active lens, compact trace disclosure and multiline input, plus the original responsive and guest/group/voice tests.


## Cross-device visual system

The December 25 design review applies one forest-green accent, warm neutral canvas, intentionally restrained glass controls and consistent page hierarchy across Browse, Genie, Basket, Orders and supporting dialogs. Desktop headers place navigation in a single row; tablets keep a centered navigation track, and phones retain the floating, keyboard-accessible bottom dock. Browse cards group identical dish names and retain all eligible exact offers in a responsive comparison sheet, not a native dropdown. No restaurant photography or invented menu facts are used. Order tracking and Browse use a matching compact dark-green surface.

Genie keeps its welcome and prompt suggestions when only order-status notices arrive, instead of showing an empty conversation. Checkout uses compact quantity steppers and one subtotal/explicit review action. Delivery tracking separates real catalogue facts from the progress timeline. The group invitation, preferences and review controls retain the same behavior.

Run `npm run build:web && node tests/experience-browser.mjs` for fixture-based, end-to-end UI coverage of all four routes at 320, 390, 540, 768, 1024 and 1440 CSS pixels plus 844×390 landscape; includes conversation, cart review/decline, group expansion and preferences. Run `node tests/offer-sheet-browser.mjs` for the responsive offer selector. `CHROME_EXECUTABLE`, `NO_WEBGL=1`, `TEST_WIDTH` and `SHOTS` can be used for controlled viewport and fallback verification. These fixture tests make no provider or live order calls. The existing backend, MCP and evaluation checks remain separate.
