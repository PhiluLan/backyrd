# Backyrd Product v1 — Active Surface

Status: **FROZEN**
Owner: CTO

This is the complete active Decision product. Anything not listed here has no
runtime, release or gate authority.

## Runtime

- Mobile: `mobile/app/(tabs)/wohin.tsx` (the hidden historical `decision.tsx`
  route redirects here; it does not evaluate or display a second Product path)
- Mobile contract: `mobile/packages/product-decision-contract/`
- Mobile transport: `mobile/lib/decision/productDecision.ts`
- Web transport: `web/lib/decision-web-api.ts` through the authenticated, same-origin `web/app/api/decision/route.ts` proxy to the single `decision-v13` function.
- Edge entrypoint: `supabase/functions/decision-v13/index.deploy.ts`
- Edge implementation: `supabase/functions/decision-v13/vnext-only.ts`

There is one route and one contract: Decision vNext Product v1 over
`decision-v13`. Legacy fallback, dual-run, Founder-only routing and parallel
Decision hosts are forbidden.

## Decision core

- `canonical.ts`
- `schema.ts`
- `opening-state.ts`
- `product-v1-contracts.ts`
- `product-v1-authority.ts`
- `product-v1-evaluator.ts` — typed legacy UI guards and consent-bound taste evidence
- `product-luna-provider.ts` — one bounded server-side model call
- `product-luna-librarian.ts` and `product-luna-librarian-assets.ts` — frozen meaning contract
- `product-librarian-{language,world-language,semantics,time,eligibility,matching,evaluator}.ts` — scoped deterministic matching and Product assessment
- `product-decision.ts`
- `product-decision-production-adapter.ts`

The package index exports only this Product surface. Historical Phase, Lab,
Dark/Shadow and Founder modules are retired history and must not be imported.

## Canonical dependencies

- World data only through `WorldKnowledgeReaderPort`.
- User data only through the minimized `RelevantUserProjection` and the
  consent-bound Product learning port.
- Product control, Auth, rate limit, idempotency and learning authority remain
  server-side and fail closed.

Browser consumers of World Knowledge import `@backyrd/world-knowledge-core/browser`.
This entry exposes UI catalogs and validators without Founder handoffs, research
or server HTTP entrypoints. Canonical serialization is shared; the package's
browser mapping selects the bundler-compatible SHA-256 adapter while Node/Edge
keep `node:crypto`. Hashes, validation rules and server authority are unchanged.
The default package entry and the existing Edge `server-runtime` mapping remain
compatible. Do not restore the old Admin alias to the default `dist/index.js`.

## Lossless Luna composition

The 2026-10-16 implementation candidate connects the existing single handler
to the frozen Luna contract and scoped Bibliothekar. Production activation is
tracked separately by the certified artifact and production state; a source
change is not evidence of a successful live deployment.

Authentication, rate limiting and release checks precede the one model call.
The provider keeps the tested model, prompt revision and schema, supplies a
trusted Europe/Zurich reference once, and sends only the wish plus explicit
UI context. Request identifiers, account identifiers and Spot inventory are
not sent to the model. Incomplete, refused, invalid or omitted typed mandatory
context fails honestly; there is no repair model call or old interpreter fallback.

The complete, original-bound plan travels through a server-only `understand`
port into canonical evaluation. It is never projected through the old intent/
facet vocabulary. The public context is a bounded display/learning summary,
identified as such; it does not drive matching. Raw source, participant labels
and provider output are neither public response fields nor durable decision
records. The old `product-ai-interpretation.ts` remains compatibility/test
coverage only and is not imported by the installed Edge composition.

Context v7 supplies the authorized, manifest-bound Basel municipality region;
other cities retain their full-city cohort. Original localities and exact
destination requirements are preserved. The existing v5/v6 RPCs remain compatible.
The context supplies the cohort and the consent-bound User projection. The Bibliothekar preserves offers,
linked areas, participant scope, alternatives, conditions, price coverage and
source-use permission. Unsupported knowledge remains unknown. Known hard
contradictions exclude before ranking. The whole cohort (up to 1,000) is assessed
before rejected candidates, personalization and the final presentation window.

Classification-only evidence authorized for DISCOVERY can select a provisional
venue of the requested type. This never upgrades it to a confirmed hard fact.
The narrowly version-bound exception accepts only `DISCOVERY_ONLY_SPOT_TYPE`;
any unknown mandatory price, age, access, weather or time duty still prevents a
primary recommendation. Legal/price/opening permissions are unchanged. Known
venue identity is independently required: a drink does not turn an arbitrary
bar into a wine bar or prove a hotel has a restaurant.

Visitor explanations use fixed family wording and actual selected offer names
only where World permits EXPLANATION. Conditional or partial evidence is not
worded as an unconditional confirmation. No minimum age is inferred from an
unrelated offering. Confirmed diet, area and budget must form one coherent
visit. UI controls from older clients remain binding; their compatibility guard
reads typed explicit fields only, never the original prose.

The deployed composition requires `BACKYRD_DECISION_AI_INTENT_ENABLED=true`
for all verified authenticated accounts; there is no actor allowlist.
Disabled/unavailable Luna fails
closed; interaction events still use the same authenticated route. The model
is pinned by the frozen configuration, not the former AI_INTENT_MODEL setting.
There is no broad-plan cache yet: the narrower legacy cache cannot safely store
this different contract or omit reference-date/participant bindings. Existing
sealed idempotency and consent-bound learning controls remain enforced.

Limitations: the authorized context handles one destination area per request;
a cross-city alternative is not silently reduced to its first city. Unobserved
weather, unsupported bindings and missing scoped facts remain unresolved.
Exact-hour confirmation requires joint verified venue and offer schedules.
Matching never asserts booking availability.

Evaluation release v10 and ranking policy v4 bind this material composition and
the classification-only provisional selection rule. Public request/response
contract versions remain compatible. No schema or owner-authored Spot edits are
part of this change.

## Required gates

Every change runs repository/security baseline and the fail-closed change
classifier. The classifier selects the union of the affected Mobile, Web,
Admin, Shared, User, World, Decision, Database, supply-chain, delivery and
release gates. A required skipped or missing gate fails.

Product Decision changes run exactly:

1. canonical World/User/Decision build and type boundary;
2. current Product contract, ranking, learning, runtime and isolation tests;
3. single-route repository invariant;
4. Mobile/Web Product contract checks;
5. one current Product end-to-end journey.

Database changes additionally run immutable lineage, exact migration coverage,
clean boot, RLS/grants, authorization allow/deny and database lint. Evidence-
only repairs resume from an input-bound receipt instead of rerunning clean boot.

Production remains manual and deploys the exact CI-certified Release Manifest
artifact. No rebuild between certification and deployment is permitted.

## Retired history

Decision Lab waves, Phase‑1/2/3 harnesses, Week‑1/2/3 control planes, Founder
activation paths, synthetic shadow runtimes and their evidence have no current
authority. Their root commands are removed. Their repository paths are
read-only and fail closed on modification; deletion is allowed in a dedicated
cleanup change after remaining references are eliminated. Git is the archive.

Decision-v13 emits fixed-shape duration diagnostics for each canonical runtime
boundary (control check before, operation, control check after). These timings
contain no user text, actor identity, Spot identity, credentials, or model
payload; they are operational evidence for latency work and cannot affect a
Decision response.

The fixed timing stages distinguish interpretation from canonical evaluation.
CPU-only integration benchmarks use synthetic catalogs and explicit model/DB
test doubles; they are not end-to-end live latency or price measurements.

## Semantic alignment revision 3 (implementation candidate)

Task class: PRODUCT_RELEASE. Production still requires the exact certified Main
artifact and explicit release authorization. No schema migration, permission,
consent, rate limit, model or reasoning-effort change is part of this correction.

Luna prompt revision `backyrd.luna-prompt@3` preserves the original frozen prompt,
schema and 127 meaning families. The appended instruction distinguishes actual
offer duties from general experiential purpose and companion context. It uses
canonical IDs from the same finite World vocabulary as matching; unknown terms
remain free values and never fall back to a similar known category. Named water,
view and area requirements remain separate, without duplicating a waterbody as
an additional free-text location duty. There is still one provider call and no
repair model call. Keep prompt, matching (`@10`) and shared World language (`@6`)
hashes bound to the certified release.

Undated dayparts describe a generic meal/experience window. They preserve the
original fact, respect any documented offer schedule and remain explicit context
in the assessment, without a dated opening or booking claim. Actual dates, weekdays, clocks and exclusions remain explicit. A known
contradiction at the requested time still excludes a candidate. A valid visit
window with unknown venue/offer hours preserves factual fit and reports unknown
availability; it does not claim that the offer is open. Unresolved or
contradictory requested time expressions remain unresolved. A meal must not fall back to
venue opening alone. Product availability remains `not_requested` when no
calendar availability is being claimed.

A documented consumable coffee can witness coffee drinking on that same offer;
it cannot establish a venue type, meal or workshop. Indoor/outdoor requirements
under either `offer.area` or `location.setting` use the linked activity area,
never an unrelated cafe. The engine does not re-read source prose or downgrade
unknown activity values to preferences/context.

All explicitly supplied participant ages remain visible even if a model group
lists only some people. A partial member list is not authority for headcount,
capacity or a total-price calculation. Per-offer minimum ages remain scoped to
the actual participants, global entry restrictions still apply, and missing child
entry documentation still remains unknown rather than claiming unrestricted
admission. A companion relationship is context; a genuine partner requirement
continues to need supporting offer evidence.

Acceptance covers the ten diagnostic wishes on a fixed, previously authorized
canonical Spot snapshot with a neutral synthetic actor, plus deterministic
positive/negative regressions and the active handler contract tests. Real model
captures stay outside Git. Such local replay is not a production HTTP/auth test,
a general language accuracy estimate, or proof of on-device availability.

### Confirmed identity and independent availability

Verified, current venue identity uses its existing DISCOVERY authorization for
positive category matching, including a required category. This is not a new
HARD_CONSTRAINTS grant: a Wine Bar identity cannot prove admission, meal, price,
accessibility or any other service. Exclusions retain their separate source
use-case check. Missing, conflicting, stale or unauthorized category evidence
stays unconfirmed. The former provisional-category ranking exception is removed.

Without a time wish, the evaluator does not infer a visit now from the system
clock, current opening state or weekday. A spot's publication/safety and actual
entry restrictions remain independent. With a valid requested window, unknown
hours are a nonblocking availability notice. Attributes retain their factual
witnesses; unavailable slots that are actually documented remain exclusions.
The response distinguishes confirmed fit from `actualAvailability: unknown` and
includes a readable unconfirmed-time notice. No opening claim is synthesized.

## Search purpose and supporting conditions

Proof policy v3 separates a search direction from supporting visit conditions.
An indoor/outdoor area, rain protection, access feature, capacity, location,
price or time alone cannot prove a suitable experience. Property-led discovery
such as cuisine, atmosphere, a view or a named facility remains supported.
Missing direction produces an empty result with a clarification; a candidate
without evidence for the requested experience cannot re-enter the presentation
window as an unrelated fallback. Conditional weather plans retain their own
branch proofs. Provisional copy describes partial evidence without asserting
that the whole offer fits.

An explicit `offer.access` fact whose value resolves exactly to `step_free`
is projected to the executable `participation.accessibility` family at the
existing NukNuk search boundary. Value, modality, basis, fact ID and subjects
are preserved, as is the original validated output for provenance. This is
wire compatibility, not a new inferred requirement: other access rules remain
unsupported unless independently implemented, and step-free entrance evidence
does not prove general wheelchair suitability. Existing eligibility and
accessibility evidence requirements remain authoritative.

Bibliothekar matching revision 70 (evaluators 27/28) refines selected offers
without changing NukNuk output, prompts or model weights:

- A standalone coffee visit, including coffee with cake or baked goods,
  prefers a verified primary café or selected `CAFE` offering over incidental
  coffee in a restaurant. Initially this affected ordering only; the standalone
  coffee selection policy below supersedes that part. Mixed exhibition/coffee
  requests retain their non-food purpose and all admission requirements.
- Open discovery with a stated child aged six or younger gives an explicitly
  selected `MOVEMENT_PLAY` or `CHILDREN_COURSE` offering contextual priority.
  Generic all-ages admission is not a dedicated children's experience; actual
  minimum/maximum age and accompaniment rules remain eligibility conditions.
- Whole-dish exclusions for the bounded Pizza/Burger/Sushi identities apply
  to the positively selected dish in the same activity, not every dish at the
  venue. A hybrid/unclear selected offer stays unconfirmed. Ingredients,
  allergens, dietary exclusions, other scopes and unrecognized dishes retain
  the existing evidence requirements. Alternatives remain separate branches.
- An undated sequence of flexible offers at one spot can be confirmed from
  its selected offerings and common recurring hours. Verified venue hours may
  be inherited where the existing flexible-offer policy allows this. Explicit
  conflicting hours, missing/unverified venue hours, dated validity, mandatory
  booking, fixed programmes, cyclic orders and timed visits stay unresolved or
  fail as appropriate. Offers from different spots cannot be joined. No
  `SAME_PLACE` binding is added: actual same-spot evidence can satisfy the
  requested sequence without rewriting or adding a user requirement. This
  establishes a discovery combination, not a dated visit or booking; public
  reasons retain that distinction.

NukNuk compact search v7 retains open undertakings as the existing
`open_discovery` activity, separately from companions, ages and other criteria.
Its bounded source guard covers explicit open-action wording without choosing
a concrete activity. Specific requests, alternatives, scope and exclusions
remain authoritative. Explicit numeric participant-age loss fails validation
and uses the existing bounded repair; no age or group size is invented.
Open discovery uses documented cultural, outdoor, attraction, sport and play
offers from the canonical offer catalogue. A generic venue visit additionally
requires a discovery venue type; an unrelated room or an all-ages meal does
not establish an activity. Selected activity areas and documented age limits
remain binding. No raw query or intermediate translation is persisted.

Spatial conditions apply to the actual requested offers both for global visits
and explicitly scoped activities. An unscoped discovery duty cannot borrow a
room from unrelated drinks or catering. The compact adapter binds its derived
discovery to the sole activity entity when that scope is unambiguous; separate
activities keep their own areas.

Typed companion interpretation is shared between matching, entry checks and
the public context summary. A minor companion's daughter/son relationship
preserves family context; explicit absent accompaniment or a known minor
requester prevents unsupported adult-accompaniment inference. Recipient roles
alone do not establish presence. No numeric age or group size is inferred.
An open undertaking with a minor companion requires documented suitability on
the actual activity: a child programme or explicit all-ages suitability. This
is a search-purpose check, separate from access restrictions. Missing entry
rules remain informational, known age restrictions remain binding, and a
specific meal/activity with child context does not acquire an invented play
requirement. A bar/restaurant with an actual suitable activity remains eligible.

A monetary condition uses the requested cost component, not whichever tariff
is cheapest at the venue. Dietary-food/restaurant searches cannot borrow drink
prices. The complete selected price range must meet a hard bound; an overlap
is UNKNOWN, not proof of an affordable matching option. Exact-price conditions
need an exact tariff; mandatory fees must be documented as included before a
total is confirmed. A known base already above a cap still contradicts it.
Optional price preferences remain optional and do not exclude candidates.

The compact Product boundary rejects missing or contradictory representations
of a single unambiguous currency-bound source limit (amount, currency,
comparison and preference), including loss of an adjacent explicit per-person
unit. A numeric limit is not an unstructured qualitative-price duty.
The same bounded source reading supplies an explicit instruction with the
verbatim source fragment; it never replaces the model's offer/component scope.
It does not silently rewrite the model output. The existing one-shot repair
gets the specific defect; a repeated contradiction never reaches matching.
Multiple components, unsupported phrasing and negated comparisons are not
flattened into this narrow source check. Reported/historical amounts, quoted
phrases and explicitly irrelevant bounds do not generate source facts.
Historical full-meaning training
snapshots retain their versioned review rules and are not rewritten by it.

Dialogue update v3 asks for atomic `changes`, not a complete replacement. Each
change carries the retained fact ID, replacement (or null for removal) and a
verbatim answer citation together. The host mechanically derives the existing
checked removal protocol from these records, including simultaneous area and
party-size changes. Unchanged facts remain retained. Legacy recorded patches
remain replayable; conflicting replacements fail before duplicate IDs can enter
the merged handoff. No additional repair loop or model call is added for dialogue.
Source hints from the first wish are not carried into the delta instructions:
the checked previous meaning retains them, and a cited later answer may change them.
For a single correction, an explicitly retained date or clock is protected in
both the change-ID schema and merge validation. With several turns, the original
date is not locked back over an earlier valid update. Plain, canonical activity
refusals after an undertaking receive a bounded source-family check; conditions,
alternatives, venue wording and consumption are outside that check.

An excluded `experience.activity` with a proven required activity concerns
participation in the selected offers. A separate optional sauna does not ban a
selected swimming offer. An excluded activity declared in that selected offer
still fails. Missing actual activity witnesses, generic visits and unknown
activity declarations remain unknown. Excluded venue types (`offer.kind`),
explicit offer/area scopes, food, atmosphere, safety and access rules keep
their existing semantics. Event exclusions keep their event-specific proof.

This is a PRODUCT_RELEASE change in Decision core and its existing regression
tests. It changes no client contract, database schema, grants, consent or
learning policy. Publication still requires the exact-Main certified Product
artifact and manual Production release; source code alone is not live evidence.


### Celebration handoff and offer selection

Matching revision 71, World experience language revision 30 and evaluators
29/30 extend the existing Bibliothekar path. Known party/birthday/children's
birthday concepts can use scoped activity evidence when emitted as
`experience.outcome`, `experience.activity` or `offer.kind`. The original model
family, ID, scope and modality remain unchanged. `experience.occasion` retains
its context-only contract. Arbitrary outcomes, learning goals, unrelated themes,
generic child friendliness and a generic private-party offering cannot prove a
children's birthday. Explicit party exclusions remain binding. No new Spot field,
provider instruction, prompt, adapter or model training is introduced.

After mandatory evidence, availability and preferences, equally eligible offer
alternatives prefer an ordinary visit over an unrequested guided/instructed
format or a documented child-specific offer. An explicitly requested child
activity or known young-child family visit can prefer the child-specific offer;
this is relevance, not proof of age eligibility. Explicit formats, required
constraints and availability retain precedence. Authored audience data and typed
offer kinds supply the signal; the user sentence is not reparsed.

A generic `VISIT` spanning documented indoor and outdoor areas cannot confirm a
required setting from one matching subsection alone. Every evidence path,
including authored `location.setting`, retains this scope uncertainty. Purely
indoor visits and restaurant seating alternatives remain supported. Such mixed
visits stay unconfirmed with a specific scope explanation instead of claiming a
fully indoor or outdoor experience.


For a standalone beer, wine, cocktail, spirits, generic drinks or apéro visit,
the same primary-purpose axis prefers positively classified bars, pubs,
breweries and other drinks venues over incidental restaurant beverages. A
restaurant's generic `DRINKS` offer alone cannot earn this priority. Beverage
availability, entry rules, requested time and all other hard conditions are
still proven first. A meal or museum plus a drink retains its main purpose;
unselected alternative branches do not supply ranking duties. Coffee keeps its
separate dedicated-café rule. For drinks, restaurant alternatives are retained, not declared
unable to serve drinks.

The same typed visit-purpose helper also chooses between eligible offers within
a spot: standalone coffee prefers an actual `CAFE` offer, while a drinks visit
prefers an existing `DRINKS` or `APERITIF` offer over a meal or tasting that merely
lists that beverage. A missing dedicated offer is never invented and does not
remove an otherwise valid alternative. Mandatory constraints, availability,
preferences and the minimal complete offer set remain ahead of these purpose
and audience tie-breakers.


### Meal offer and usable service confirmation (matching @72)

A generic `GASTRONOMY` offer proves a full meal only through scoped, known
`food.meal_extent` or `experience.activity` meal evidence. A recorded snack-only
extent takes precedence over a broad lunch/dining category. Dedicated collection,
made-to-order and catering offers do not establish an ordinary meal visit;
explicit takeaway requests retain those offers. Specific dish/snack requests and
cafés with documented meals remain supported. Venue names are not eligibility rules.

Without an authored calendar, a meal offer explicitly captioned “am Freitag und
Samstag” cannot inherit every weekday from venue hours. Such captions only
restrict confirmation; they never invent a service timetable. An explicit typed
calendar remains authoritative. Ambiguous captions remain unconfirmed.

For a flexible dated full-meal request without an explicit duration, confirmation
requires 60 continuous minutes of overlapping venue, kitchen and offering service.
A shorter explicitly bounded request uses its own window; exact-time requests and
coffee/snack visits retain their existing semantics. A short positive overlap is
`UNKNOWN` (`MEAL_VISIT_WINDOW_TOO_SHORT_TO_CONFIRM`), not a claim of closure.
This is a versioned conservative confirmation policy, not an invented user
requirement. Special closures and verified restrictive calendars still win.
NukNuk output and stored Spot Knowledge are unchanged.


## Decision transport replay and short App switches

A repeated Product request keeps its original Decision identity and durable
response. The production idempotency port must return the independently stored
SHA-256 after verifying actor, payload, release, generation and expiry. Replay
validation checks those sealed bytes, recursive response/envelope/candidate/
presentation/vector hashes, actor/session/request bindings, original learning
identities, current privacy state and current eligibility. A later clock or
decayed preference score is not evidence that the stored response was tampered
with. New-execution recursive reconstruction remains unchanged. Replays still
perform a current evaluation; this change does not claim fewer model calls.

The first native resume implementation was insufficient in a real iPhone test:
a failed suspended transport could be followed by another failed long transport,
while the server still produced matches. It also started a second expensive
model/context evaluation. Successful server storage is not an App acceptance.

Native Mobile now keeps one original evaluation. After a failed suspended
transport, it waits for foreground and reads only that actor/payload/release-bound
durable result on the same authenticated endpoint (`x-backyrd-decision-result: 1`).
The service-only read RPC returns the original sealed bytes for at most 120 seconds
after commit. It rechecks current control, consent, hard visibility and unchanged
World/event sources. Original canonical learning receipts must already exist;
reads create no learning or model calls. Missing results are explicitly PENDING,
never an empty successful recommendation. Changed, expired or unauthorized
results are not returned.

Result reads share the existing authenticated rate limits. Mobile uses at most
ten short reads (five-second transports, three-second pauses, a 35-second read
window inside the 120-second lifecycle window). Further App switches pause reads
until foreground; ordinary server/semantic/auth errors are not automatically
re-evaluated. A result still unavailable after that bound offers honest manual
recovery without blaming the user's network. Account changes cannot join or
resume another account's pending work. Process death and extended background
execution are not covered. Physical-iPhone acceptance after the new publication
is required separately from mock and SQL checks.


### Standalone coffee selection — ranking policy v10

A pure coffee visit (also coffee with cake/baked goods) is selected from eligible
independent café experiences when at least one exists. The result window is not
filled with restaurants that merely list coffee. A smaller matching list is
intentional. This uses the existing verified primary-category/selected-CAFE proof
and applies only after every hard condition, availability and admission gate.
The evaluator carries typed request purpose as internal selection context; it
is removed from public limitations rather than shown as an invented uncertainty.

An explicit restaurant request, a non-food activity with coffee, and a required
meal alternative keep their original purposes. If no independent café passes the
gates, the existing eligible alternatives remain; a closed or inaccessible café
never suppresses an otherwise valid option. Coffee availability is not relabeled
as false. The policy never names particular venues, fabricates an offer, alters
personal preferences or changes NukNuk weights/prompts.
