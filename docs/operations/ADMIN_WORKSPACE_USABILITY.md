# Admin workspace usability

Class: FAST_PR. Surface: Admin only; no SQL, Function, mobile, ranking or model change.

The overview starts with concrete tasks. Links open missing-image/open-profile
filters, pending Spots, feedback, existing knowledge reviews or moderation.
Counts are shown only where the existing current overview provides them. Product
telemetry stays in Product-Betrieb instead of dominating the task home.

The shared search uses the existing Admin-authorized current metrics RPCs for
Spots, people and Owner/Spot pairs, after two characters and a 300ms debounce.
Requests are cancelled when replaced or dismissed. Results are bounded to eight
per group, validated before internal routing, and never persisted. Partial
failures stay visible per group; unavailable/old contracts are not zero results.
No new provider, query permissions or background catalogue download is introduced.

Spots → Profilstand & Massenänderungen stores up to 20 named filter views in
localStorage, scoped to the signed-in Admin ID. Views store filter settings only,
never selection, signed preview tickets or profile data. Opening a view retains
any existing explicit selection, and the action bar reports selected Spots outside
the filter. Reloading clears selection. Name and actions remain visible even if
all optional columns are hidden. Catalogue and profile list column preferences
are independent. Preferences are browser-local, not synchronized across devices.
Corrupt stored values fall back safely; storage failures are shown honestly.

A contextual selection bar exposes shared field editing, placeholder image editing
and selection reset. Mobile positions it above the existing quick navigation.
Both actions enter the existing preview/signature/transaction path; they do not
change overwrite defaults, applicability, authorization or confirmation.

Acceptance: focused Admin lint, typecheck and production build; existing Admin
contracts and focused browser journeys for desktop/mobile, saved filters/reload,
column persistence, selection visibility, image action, account isolation,
storage failure, search partial failure/stale responses/direct routes, and all
existing safe bulk mutation/retry/reset regressions. Fixtures are synthetic;
no production Spot writes are used for testing.
