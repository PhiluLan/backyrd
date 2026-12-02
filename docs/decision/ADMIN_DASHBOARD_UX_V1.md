# Admin Dashboard UX V1

## Active workspaces (2026-12-02 implementation)

Backyrd Admin has eight primary workspaces: Übersicht, Spots, Events,
Decision & NukNuk, Menschen & Owner, Moderation, Analytics, System & Einstellungen.
The persistent desktop sidebar and mobile drawer share the same navigation.
Contextual links expose the selected workspace's tasks without nested accordions.
The mobile quick navigation links Übersicht, Spots, Decision and Moderation.

The organization follows the requested anny reference at a pattern level:
clear workspaces, contextual navigation and readable action cards. The supplied
organization URL requires sign-in; an exact authenticated visual comparison is
not claimed. Backyrd retains its own dark theme, typography and pink accent.

## Overview and honest operational state

`/dashboard` reuses the current Product projection through `CurrentOverview`.
`/founder` uses that same component with technical detail enabled under System;
there is no second data authority or runtime. The legacy Founder overview RPC
and its recommendation funnel are no longer the dashboard source.

The overview shows tasks, current 24-hour Product counts, canonical World
coverage and Trust attention. A stored technical response is not an assessment
of understanding or recommendation quality. Snapshot coverage is not a Spot
quality score. A failed refresh marks retained data stale.

Backup verification must not be inferred from fixed configuration strings.
The operations API returns `NOT_CHECKED` until a current evidence source is
connected. Provider counters describe observed operations, not verified budget
rules or invoices. The navigation footer describes the protected Admin area,
not an unconditional live-data guarantee.

## Retired surfaces

Launch readiness and historical Spot Health are retired from active navigation.
Their original routes explain the archival status and point to current work.
Launch-gate detail no longer edits old gates. No historical rows or evidence are
deleted; Git preserves the previous screen implementations.

Google identity review and enrichment live under `/spots/[id]/identity` and
`/spots/[id]/enrichment`, accessible from Spot editing. Old Google tool URLs
redirect to these canonical paths, including the duplicated Backfill URL.
Review creation is retired; Review deletion is no longer a direct table action
in the Review viewer. Consequential review decisions remain in Safety moderation.
Owner-change moderation is visible in the Moderation workspace.

## Current reporting contract

The forward migration `20261202174203_admin_current_metrics.sql` updates eight
existing RPCs, preserving names, authorization and grants:

- `admin_growth_intelligence_v2` (historical coverage clarification)
- `admin_spots_intelligence_v1`
- `admin_users_intelligence_v1`
- `admin_user_detail_intelligence_v1`
- `admin_partners_intelligence_v1`
- `admin_spot_detail_intelligence_v1`
- `backyrd_admin_user_intelligence_cockpit_list_v1`
- `backyrd_admin_user_intelligence_cockpit_detail_v1`

The additive `metricsVersion: current-product@1.0` marker distinguishes updated
projections during staged deployment. User/Owner/detail views reject historical
metric envelopes. The Spot directory remains available for profile maintenance
while suppressing unsupported old usage metrics until its envelope is current.

Decision usage counts use the existing consent-bound `decision_vnext_completed`
and `decision_vnext_candidate_opened` analytics. Without active optional
analytics consent, a personal Decision count is null (not measurable). Reporting
adds no tracking or collection and does not bypass consent.

Current per-Spot impression denominators are unavailable, so impression/CTR
fields are null. The interface shows measured candidate opens instead. Spot
views count actual opening events, not every event with a Spot ID; joined
Reviews/Favorites must not multiply event counts. The daily chart uses a
Europe/Zurich `day` key consistently.

User Intelligence's Decision references come from retained Product learning
records, not legacy `decision_sessions`. They do not prove all searches,
interpretation, successful results or a directly attributable profile change.
No original wish or interpretation is reconstructed. Actual memory/learning and
profile-change ledgers remain independently visible.

The growth page distinguishes no measured vNext events from no usage. An
isolated regression proves the existing analytics bridge rejected a valid
vNext UUID against the legacy decision_sessions FK. The two existing capture
triggers now retain that UUID in properties.product_decision_id and leave the
legacy decision_id column null. The legacy FK and optional-consent trigger stay
intact; no retrospective backfill or new event family is added. This proves a
concrete failure mechanism, not the reason for every absent Production event.
Consent, model serving, ranking, runtime control and historic telemetry remain
unchanged.

## Validation and delivery

Class: DATABASE_PR plus affected Admin/Web gates. Relevant TypeScript,
contracts, isolated desktop/mobile journeys and SQL authorization/report tests
are required. SQL acceptance fixtures cover legacy exclusion, current counts,
unknown denominators, no-consent nullability, current learning references,
anonymous/ordinary-user denial and bounded report ranges.

Implementation does not imply Production activation. SQL needs the manual,
exact-Main, source-aware migration release; unrelated pending Booking migrations
must remain deferred. UI and migration can be staged independently because the
source marker fails honestly. No migration has been applied merely by committing
this document.

## Profile coverage and explicit bulk changes

`/spots/profile-status` is the Spots submenu for factual profile coverage. It
uses the same category/offer/area-aware checks as the editor, not the number of
projection pointers. A fully answered profile does not establish factual truth
or recommendation quality. Unreadable/unapproved profiles are separate from
missing answers; chosen covers, generic placeholders and missing covers are
reported separately. Partial loading never claims a complete catalogue.

Filters combine category, place type (for example Restaurant inside EAT), name,
city, profile state, cover state, and any/all selected missing questions. Selection
is an explicit set of Spot IDs, retained visibly across filter changes. Entire
filtered groups can be added only after the catalogue has been checked.

Bulk edits stage one shared factual attribute or one generic cover image at a
time. They reuse the canonical field controls and category relevance rules.
Identity, coordinates, classification and complete offer/area documents are
excluded. The safe default fills only missing/expired answers or absent covers;
existing false/zero answers and held values are protected. Explicit replace is
available with a per-Spot before/after preview. Images upload once to an
actor-bound Admin namespace in spot-photos; shared placeholders do not create
fake gallery records or delete existing media.

The authenticated same-origin API bounds batches to 25 reads and signs each
30-minute preview for the actor, operation, Spot, change and expected profile.
The server-only signing key is never returned. The transactional Admin RPC
serializes with canonical publishing, rejects stale previews, invokes the
existing claim/publish or cover writer, verifies readback and records a private,
RLS-protected per-Spot audit. Idempotency binds actor plus exact payload.
Results distinguish applied, held, conflict, skipped and unconfirmed. Retrying
unconfirmed requests reuses the same preview/operation; successful requests are
not sent again. A replay is a historical acknowledgement, not a claim that a
later independent edit never happened. There is no global all-Spots transaction.

The default overview replaces the misleading coverage ring with an entry to
this workspace. Technical projection coverage and incident/emergency-access
counters remain in Product/System operations rather than the everyday overview.

Acceptance: planner/signature tests, real local SQL allow/deny, drift,
idempotency, missing-vs-replace and canonical publication tests, plus isolated
mobile/desktop browser selection/preview/partial-failure/retry journeys. No
Production Spot is a test fixture. Publication requires the normal manual SQL
and Admin release; merely adding this workspace does not activate it live.

Per-question coverage reports answered/applicable/missing **Spots** inside the
category/place-type/text scope. Multiple offers cannot inflate the denominator;
a question is answered for a Spot only when all its applicable offers/areas
answer it. Clicking the missing count sets the corresponding gap filter.

Selected covers may be absolute URLs or keys in the existing spot-photos
bucket. Mobile and Admin already resolve these keys. Public Web now resolves
that same source for its canonical image component, Spot structured data and
Open Graph images. No gallery/Google fallback or new image-priority path is
introduced. Pure resolution and actual component-render tests cover shared
placeholder keys and existing absolute URLs.

## Live acceptance, 2026-12-02

Main 950e0576 was published with exactly the two Admin migrations through
Production run 46954427271 and certified artifact run 46952477812. Both migrations
were read back as applied; 452 approved Spots remained, the bulk writer denied
anonymous access, and the private audit had RLS enabled with zero test writes.
Authenticated Safari acceptance loaded all 484 catalogue rows (452 evaluable,
32 unavailable), filtered real Spots, selected multiple rows and verified both
fill-missing and explicit-replace previews. No fictional value was saved.

A follow-up regression covers clearing a prepared number back to its initially
empty value: that transition must discard the draft and any issued UI preview,
just like other edits. The former dirty-only callback retained a stale preview;
the stable callback now invalidates on either transition. The isolated browser
reproducer failed before the change and passed afterward.

The authenticated Anny Home and Resources views were subsequently inspected in
Safari with the user's authorization. Useful references are grouped persistent
navigation, a compact header, bounded dashboard widgets, saved list views,
filter chips and a contextual selection toolbar. No booking, customer or billing
data was changed. Saved personal views, global search and inline cell editing
are observed reference patterns, not features claimed by this Admin release.
