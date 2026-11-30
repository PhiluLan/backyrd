# Spotpflege: weniger Schritte, verlässliches Wissen

Class: FAST_PR, affected Web and Admin; SUPPLY_CHAIN for the required Web Next.js 16.4.3 → 16.4.6 security patch. The Admin already uses 16.4.6. No Mobile, model, Decision matching, database, RPC or authorization contract changes.

## One editor, three destinations

Both Admin and Owner use the existing `WorldProductCorrection` / `ExperienceInput` path. The first view is the offer list, without a separate dashboard or guided setup. The primary navigation is always visible, including on small screens:

- **Angebote:** actual experiences, direct category choices, and optional physical areas.
- **Besuch & Ausstattung:** shared hours, prices, services, atmosphere, visit rules and facilities, through directly visible topic buttons.
- **Spotprofil:** basic identity/contact and place classification.

The separate review action retains actual required-field issues, conflicts, held-content review and confirmation notices. Optional unanswered fields do not become required tasks. The creation page no longer claims that arbitrary keywords directly establish recommendation facts; its existing creation contract remains unchanged.

## Short, specific offer editing

At most four relevant questions start an empty offer. Bars/cafés ask about drinks, stays about minimum nights and accommodation, sports about experience level. Stored answers outside the starter set appear as compact labelled values, with a direct edit action and a visible notice for conditions. They remain editable even if no longer offered for the current category. Newly added questions open their typed input immediately.

`Merkmale`, `Preise` and `Zeiten` are direct views of one retained draft. Further structured questions can be found by label and deliberately added, instead of opening another complete questionnaire. Free notes remain notes. They do not automatically establish structured search evidence.

Indoor/outdoor selection still uses `setSimpleOfferSetting`: it never deletes areas, overwrites a named area, widens access evidence, or copies common hours. Complex existing assignments keep their precise area editor. Common facilities are not asked again by default when the actor can edit the central facility field. Explicit scoped exceptions, negative answers that a positive facility list cannot express, stored answers and Basic-owner permissions remain available.

## Persistence and authority

There are no new storage fields or projections. Existing append-only RPCs, actor allowlists, validation, idempotency keys, manifest readback and public-visibility checks remain authoritative. An unconfirmed or mismatching readback remains an error with the draft available to retry. Unknown never silently becomes No or an invented price, time or entry rule.

Leaving a dirty field/offer for another primary section stays guarded. Topic/price/time views retain the draft. The optional public-text preparation is explicitly opened, preserves its existing consent and human review requirements, and does not run automatically.

## Acceptance

- Admin and Owner TypeScript and production builds.
- Existing Admin and Web contract suites; scope/retention checks include every supported question and category offer catalogue.
- Owner browser journeys at 320, 390 and 1280 px: preserve old prices, times, areas, conditional notes; change, save and reload; add a typed question; verify category starters.
- Existing denial, failed-save/retry, discard and mismatched-readback journeys.
- Admin desktop/mobile journeys including retained draft across the media tab.

Browser transport is intercepted with synthetic actors and profiles. These checks establish UI and client save behavior, not a production mutation or a new model-understanding accuracy measurement. No live Spot content is changed for testing.

Observed local acceptance: 12 core Owner journeys, two Admin viewport journeys, two consent/review journeys and one kitchen-hours selection regression and one shared price/permission regression passed. Both production builds passed; final source is also checked by the selected CI gates. Scoped UI lint has zero errors and one pre-existing draft-dependency warning. The production dependency audit reports zero known vulnerabilities after the Next.js patch.
