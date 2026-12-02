# Mood and User Learning in the Product Decision chain

Implementation: review candidate; this document is not evidence of production activation.

## Responsibilities and non-AI fallback

NukNuk interprets the current request. The community Mood Engine describes a
venue. Canonical User Intelligence derives consent-bound personal evidence.
The Bibliothekar establishes eligibility and the Product ranker orders eligible
candidates. No additional model call or model-weight update is part of this chain.

Without a personal profile or consent, recommendations still use the current
request and verified World. Missing or malformed optional community evidence is
neutral and carries `COMMUNITY_MOOD_EVIDENCE_UNAVAILABLE` when malformed. It must
not turn an otherwise useful search into an interpretation failure.

## Active-code connections

- `backyrd_decision_vnext_product_context_v8` wraps the existing v5/v6/v7 catalog,
  event and regional authorization paths. It adds the canonical community profile
  for authorized candidates and the active, governed vocabulary. Blocked aliases
  and inactive concepts are excluded. There is no second client Mood taxonomy.
- Consented cold starts keep ranking neutral but can collect their first learning
  events. Missing prior knowledge never substitutes for missing consent.
- Current favorites provide bounded direct Spot relationships, only after consent.
  Removing a favorite removes its relationship on the next request; it never
  produces a negative preference. The previous Product-record-derived permanent
  `EXCLUDED` state is deliberately not propagated from contextual feedback.
- Product request, actual impression, open and situational rejection records enter
  the existing canonical memory outbox. The sealed Product ledger supplies only
  minimized visit context. The existing processor, User worker, change ledger,
  consent purge and erasure paths remain authoritative. No historical backfill is
  performed. Replaying an existing Product record cannot enqueue another event.
- Product Decision identifiers are opaque strings. They are retained as the
  canonical event session/source identity, never coerced into a legacy Decision
  UUID or inserted as fabricated legacy decisions.
- `backyrd_capture_event_time_evidence_v2` preserves existing pinned legacy
  Decision packages and merges future event-time qualified legacy evidence with
  verified current World venue classification and established community Moods.
  This closes the gap where discovery knew a Spot but the old N4 reader could
  not provide any learnable presence. World manifest validation and accepted
  registry/source-policy pairs are required. Fixture/test identities are excluded.
- Saves, removals, reviews, navigation and onboarding retain their existing
  canonical producers. Search-level product-quality/beta feedback remains separate
  from candidate satisfaction: a helpful search is not automatically a liked Spot.

The source of every community feature is retained in the immutable event-time
concept envelope. The complete envelope is hashed. Later Spot edits or additional
votes do not rewrite an earlier user's event. The 45-concept Taste space and the
frozen evidence strengths, independence requirements and negative guards are
unchanged. An opening/click is interest, never proof of a visit or satisfaction.

## Ranking policy

`decision-vnext-product-lexicographic-ranking-v9` and evaluation release v16:

1. Hard conditions, eligibility, primary intent/purpose and availability retain
   priority. Current contextual and verified atmosphere fit remain prior signals.
2. Explicit unconditional atmosphere/noise wishes can receive a community fit
   component, after verified situational fit and before personal relevance.
   Average matching community score is bounded to [0,1]; missing evidence is zero.
   Unselected alternatives/conditional branches cannot leak a positive boost.
3. A learned taste can match an established community feature of the candidate.
   The feature does not itself create a personal preference. Loud is not lively.
4. Personal scope matches the canonical `restaurant`/`cafe`, `time.evening`,
   `time.weekend`, `audience.family`, etc. Same-concept projections at several
   scopes cannot multiply their vote; an applicable context takes precedence over
   place scope, then global scope. UNKNOWN nodes are not treated as preferences.

Community ranking requires at least three eligible contributors. A Mood used as
learnable venue presence additionally requires three contributors to that concept
and community score >= 0.5. These are subjective community descriptions, never
certificates for a hard condition, opening time, dietary offering, price or safety.
The public two-person Mood display rule remains separate and unchanged.

Candidate reasons include a subjective-community explanation and evidence hash.
Ranking vectors carry optional `communityMoodFit`; the Mobile contract accepts
it. The Web validator accepts both older vectors and the new bounded finite value.
The model receives no raw history or personal review text.

## Validation and release

Targeted tests cover controlled ordering improvements, neutral consent fallback,
removal, incompatible favorites, unknown profiles, exact Swiss aliases, blocked
aliases, negative/unnecessary Moods, branches, scopes and no duplicate votes.
These are synthetic provider/structured-meaning tests, not a new live-model
understanding benchmark or a claim about beta-user recommendation accuracy.

The SQL rehearsal executes the real migration in a disposable local PostgreSQL
database against isolated prior host contracts; it checks roles, consent, cohort,
registry gates, timestamps, minimized context, source provenance and the actual
new trigger. Its resulting envelope is fed through the real User worker, checking
that one opening does not establish a durable personal preference. It is not a
rehearsal against a full production clone.

```sh
npm run decision-product:ci
npm run decision-vnext:test
node --test packages/user-intelligence-runtime/test/*.test.mjs
node scripts/ci/validate-canonical-product-mood-v1.mjs
# A disposable empty localhost PostgreSQL database is required for this test:
BACKYRD_MOOD_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:56482/postgres \
  node --test packages/decision-vnext-core/test/product-mood-learning-sql.test.mjs
```

Release through the existing PR/certification process. Apply the forward database
migration and the compatible Web validator before activating the new Edge
artifact. Old Web sessions with an earlier strict vector validator require reload
before receiving a new artifact response. Installed Mobile response shape is
unchanged. Check a consented and unconsented real critical path after deployment;
monitor canonical outbox/worker failures, profile-change reasons and latency.
Do not activate a new model or restart training as part of this release.

Rollback the application artifact through the existing release control. Prior
context functions remain available; existing queues can drain. Do not delete
canonical memory, reviews, favorites or profiles, and do not replay historical
Product records during rollback. The new functions/trigger can remain inactive
with the old release; contextual records remain context/interest in either case.

## Production receipt — 2026-12-02

PR #858 shipped from Main `5e00b3eb632516e991d04226688a8d7a7446b9be`.
Main Risk Gate 46962077100 and exact PRODUCT certification 46962106246 passed.
Production deployment 46964803566 passed with exactly the forward migration and
`decision-v13` v308 / `decision-admin-diagnostic` v104, both ACTIVE with JWT.
The recomputed audit identity is
`0c9135f0286c1fd0d43ec64916b875d5f4f9ab58abeff3127a8bf9490b35c0e5`.
The canonical receipt, artifact identity and function hashes are in
`delivery/production-state.json` under `supabase.moodUserLearningRelease`.

Independent read-only verification found the migration present, all four Booking
migrations absent and 452 approved Spots unchanged. The new context RPC denies
`anon` and `authenticated` while allowing `service_role`; both public Function
endpoints return 401 without a session. The compatible Web deployment 8237263632
was successful before Edge activation. No Auth, OTA, model or training change
was made. No synthetic Production learning/Decision records were inserted.

There were only four established community Mood profile rows at preflight;
coverage therefore remains limited by actual user evidence. The preflight
24-hour activity contained only three requests, too little for a quality or
performance comparison. An authenticated consumer request and physical-device
acceptance remain unverified because no valid local session was available.
These operational checks do not replace a controlled recommendation benchmark.
