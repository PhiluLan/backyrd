# NukNuk Beta feedback and reviewed learning

This feature improves a real-world decision by showing what the search understood
and making specific mistakes correctable. It does not update model weights during
a search and it does not turn feedback into a spot rating or a ranking penalty.

## Product flow and source of truth

Profile → **NukNuk Feedback · Suchen prüfen** opens an account-owned search history.
Raw capture is off by default. The user first enables the separate optional
`decision_feedback_history` purpose through the existing consent ledger. Only
future committed searches are captured; withdrawing that purpose deletes the
raw snapshots and outstanding training grants/packages atomically. The screen
reads both consent states from the same authenticated history response instead
of inferring them from an empty list or a failed client-side consent check.
Each entry shows the original query, the actual validated interpretation, optional
individual meaning facts and their subject/modality/logic bindings, the original
clock/timezone reference, and the up-to-five candidates selected by the same versioned projection used
by the actual Mobile renderer, including provisional suggestions and their
unconfirmed status. That selection is frozen with the original snapshot. Formatting is deterministic; no second model summarizes or reinterprets
the request. The existing live Decision thumbs remain available.

Capture happens in the existing authenticated idempotency commit transaction via
`backyrd_decision_vnext_product_idempotency_commit_v2`, not through a client-supplied
snapshot. Replay does not replace the first snapshot. Identity is scoped by account
and decision ID. Detailed feedback pins the immutable snapshot instance through
a foreign key; expired/deleted snapshots cannot be replaced by a later reuse of
the same decision ID to revive old feedback or training eligibility. Only new committed searches have snapshots; historical requests
are never reconstructed. A committed response proves server preparation, not that
a person opened every suggestion or completed a visit. Clarification/error paths
which never commit a Product execution do not appear as completed searches.

Snapshots include the release, artifact, source-set and response hashes, actual
provider/model alias where available, configured instruction profile, and optional
`BACKYRD_NUKNUK_WEIGHTS_HASH`. A missing weights hash or provider model identifier
remains null; it is not proof of an exact checkpoint. Configure the weights hash
when pinning a future release and keep the matching model/adapter manifests in its
release evidence. This change does not switch the active model or assert a new
latency measurement.

The user distinguishes misunderstanding, unsuitable suggestions, incorrect spot
data, a changed wish, an unclear request, and other feedback. Their original text
and correction stay separate from the Admin's corrected training target. The user
sees submission/review progress and can withdraw an individual training grant.
Changing one's mind or making an unclear request is not automatically a model
mistake. Existing thumbs and detailed feedback use the same product feedback inbox.

## Authorization, consent and lifecycle

All account and Admin access uses authenticated RPCs. Client roles have no direct
table access. Snapshots are server-only writes; account history always filters on
`auth.uid()`. Admin detail/review RPCs check `admin_is_admin_v1()`. Learning review
uses optimistic revisions and a separate audit ledger; original user statements
are immutable through these interfaces. The audit records reviewer, time, revision,
decision, note and the package hash, without retaining obsolete raw target copies.

History is a product transparency function, not a training permission. Global
model-improvement consent is separate from personalization and analytics and uses
the existing consent ledger. Per-feedback training permission is off by default. Its grant records the time and
`beta-model-improvement-v1` notice version; withdrawals are audited as revisions.
Export requires BOTH live global consent and that specific feedback's grant, an
unexpired source snapshot, and an approved Admin package. A model-improvement consent ledger
change, or withdrawal of feedback history, removes outstanding per-case grants and packages, so regranting does not
resurrect a previously withdrawn example. Individual withdrawal also clears its
package and increments the revision. No system promises that deleting data reverses
weights already trained from it.

Original snapshots expire after 30 days and immediately become unreadable and
ineligible at expiry. The hourly retention job deletes expired snapshots, clears
learning packages/grants older than 30 days and removes old user correction fields.
Ordinary product feedback and its existing triage audit follow the existing product
feedback lifecycle; this feature does not silently delete that inbox. Account
deletion cascades through snapshots, feedback and learning reviews. The existing
account-data export includes own unexpired snapshots and original feedback,
excluding privileged Admin notes, training targets and reviewer identities. Do not log raw
queries, corrections, credentials or full RPC errors. No production records may be
used as development fixtures.

## Admin review

Open **Feedback** → the individual item → **Beta · Verständnis und Lernen**.
The original request/output and user correction are read-only. First identify the
failing stage: deterministic time/place resolution, retrieval, ranking and spot
data defects are not automatically language-understanding training labels. Fix
deterministic defects in their own backend stage instead of training around them. Author a corrected,
deidentified query and complete structured `meaning` + `moment` target, keep the
relevant reference date/time/timezone, assign a scenario group, and explicitly
review meaning and privacy/source use. Use the human decision rubric: irrelevant
entity IDs/order/relationship labels do not fail a case when group-level meaning
is preserved; explicit places, required actions, negation and requested time do.
Missing dates may default to today under the agreed policy; exact clock requests
must retain their reference. Automatic location is evaluated only with its actual
recorded evidence, never assumed retrospectively.

Pending packages can be saved as drafts. Approval passes the same source-bound
NukNuk target validator used by the existing training tooling via an authenticated
Admin server route. Schema-invalid targets cannot pass that route. The final export
validates again, including targets approved through direct Admin RPC access. Human
privacy review must remove names, contact details, private addresses, exact personal
coordinates and identifiers from BOTH query and target; a checkbox is not an
automatic anonymizer. Keep required city/dialect/time semantics. Ambiguous cases,
changed wishes, missing snapshots and non-consenting users stay out of training.

## Controlled batch training

Review the inbox regularly. Start a batch when there are enough useful reviewed
cases to cover repeated failures and independent validation/test scenario groups;
there is no automatic timer that buys GPU time or publishes weights.

1. Review selected IDs and a frozen scenario split plan. Near-duplicate dialect
   paraphrases and counterfactual variants share one scenario group; do not split
   variants between training and test. The existing audit rejects duplicate queries
   and conflicting assignments, but semantic near-duplicates still require review.
2. Build the canonical core with `npm run decision-vnext:build`. On a trusted
   operator machine, supply server-side `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY` without putting them in arguments, logs or artifacts.
3. Run:

   ```sh
   node scripts/decision-diagnostics/nuknuk-beta-feedback-export.mjs --export ids.json split-plan.json /private/tmp/nuknuk-beta-batch
   ```

   `ids.json` is an array of 1–200 feedback UUIDs. `split-plan.json` contains
   `{ "scenarioGroup": "zug-place", "split": "TRAIN" }` entries, with independent
   `VALIDATION` and `TEST` groups also present. The exporter fails the entire request
   if any selected case is no longer eligible. Output uses restrictive permissions,
   refuses overwrite, and contains deidentified reviewed cases, frozen hashes and
   standard train/valid/test JSONL from the existing exporter. It does not start a
   training job. The native serialization profile is `COMPACT_SEARCH_V7_R10`, matching the R10
   meaning-only compact search task. The exporter uses the existing compact
   request/schema/validator and ordered JSON serializer; it removes only empty
   optional meaning fields and never emits `moment` into this wire task. A
   normalization that would change the reviewed meaning blocks export for
   re-review. The canonical meaning+moment dataset stays as review provenance.
4. Combine the new training split with previously approved good replay examples
   through the existing versioned training package workflow. Keep the old benchmark
   and fresh held-out scenario groups separate. Do not relabel the fresh test split
   as training to improve a score. One Admin may perform both recorded review
   categories; this does not claim independent human gold.
5. Immediately before uploading/starting training, revalidate:

   ```sh
   node scripts/decision-diagnostics/nuknuk-beta-feedback-export.mjs --check /private/tmp/nuknuk-beta-batch/manifest.json
   ```

   This checks current consent, expiry, revision, source and package hashes, rebuilds
   the dataset from the current reviewed server records, and verifies the local
   dataset and train/valid/test file hashes. A
   failed check invalidates the whole local package; delete it and cancel any
   queued upload/job. Export files are not a perpetual consent grant. The current
   tool supplies this mandatory operator gate, not an autonomous RunPod scheduler
   or an automatic erasure agent for copies outside Backyrd. Keep batches short
   lived and private, and remove cloud datasets, volumes and local copies after
   the run or withdrawal. A future scheduler must enforce this same gate itself.
6. Check the actual RunPod balance and estimated run cost before each job, bounded
   by available credit. Train a separate versioned adapter; never overwrite active
   weights. No GPU job is launched by this feature.
7. Compare against the active baseline on the Mac using the agreed human relevance
   rubric, previous accepted cases, fresh tests, dialect/place/date slices, schema
   validity and latency including median and p95. Keep the user's accepted 9.6-second
   configuration as the comparator, not as a result asserted for a new build.
8. Human release review chooses a staged Beta rollout with an exact prior-model
   rollback. Approval/export does not constitute model or production release.

## Delivery and verification

Classification is the union of DATABASE_PR and PRODUCT_RELEASE: new schema/RPC/RLS,
Decision commit wiring, account-data export, shared wire parsing, Profile route, Admin review/API,
training export and real Mobile journey. Admin now consumes the canonical Decision
validator; prepare scripts and the Admin CI install/build this dependency explicitly.

Ship the forward migration before the compatible Decision backend, Admin and Mobile
artifacts, using the exact-source release workflow. Preserve v1 feedback/commit
RPCs for older installations. No production DDL, model switch or live service pause
is part of local implementation. If backend support is absent, the new screen
shows a load error and never fabricates historical requests or successful feedback.

Validation covers SQL ownership/Admin/consent/withdrawal/regrant/deletion, actual
target validation and grouped exports, wire bounds and deterministic display,
existing Decision runtime behavior and Mobile/Web projection, and the real Mobile Profile feedback journey
with synthetic intercepted requests. Browser success does not replace the native
bundle gate or a final selected-Beta device check before release.

After building Admin, `npm --prefix admin-dashboard run test:feedback-ui` checks the real
review screen using local synthetic transport. The Admin CI gate runs it as well.

The real consent-event account-erasure test exposed a pre-existing conflict:
the canonical Privacy Admin erasure function deletes consent events, while an
unconditional immutability trigger blocked that step. The separate forward
migration permits DELETE only inside its due, uncancelled `content_erasure`
transaction for the matching subject under the existing Privacy Admin authority.
Ordinary deletes and all updates remain blocked. Tests exercise normal mutation,
early/cancelled/ordinary-user erasure denial, and the real successful Admin flow.

## Founder publication request, 2026-11-30

The Founder separately approved the bounded erasure/retention scope and requested
publication including R10 9B. The exact approved SQL hash is recorded in the trust
anchor; classifier tests reject changed bytes, scope or paths. The release planner
selects only the two Beta feedback migrations. The previously shipped Spot
Knowledge migration is verified against release `46147124402` and the live
migration ledger, and is not reapplied, plus `decision-admin-diagnostic`, `decision-v13` and
`generate-data-export`. Booking, Auth changes and function retirements stay excluded.

`nuknuk-http.py` provides a dedicated localhost R10 OpenAI transport under the
existing resource supervisor (`--persistent-serving backyrd.nuknuk-http`). It pins
the accepted adapter/config hashes, bounds generation and context, validates the
current full/route/dialogue schemas, and retains only a verified 1,952-token system
prefix in RAM. Reference/user tails and disk caches are excluded. The separate
gateway authenticates before forwarding and verifies the `nuknuk-9b-r10` identity.
Model loading includes one synthetic warmup before readiness. Configuration binds
the model-compatible prompt-prefix hash, current schemas, local base model and adapter paths;
the gateway key remains outside source and artifacts.

R10 is explicitly bound to its tested compatibility prompt/vocabulary through
`BACKYRD_NUKNUK_PERSONAL_SEARCH_PROFILE=r10`; the alias is `nuknuk-9b-r10`.
The Beta export uses the same `COMPACT_SEARCH_V7_R10` profile and records its
vocabulary identity. The default canonical profile remains available separately.

The current canonical vocabulary/prompt differs from the historical isolated R10
speed measurement. Verify actual HTTP outputs with the current backend validator
and measure completed HTTP responses before activation; do not transfer the old
9.6-second figure or infer a new understanding score. Test maintenance must have
an independent timed restoration of the original LaunchAgent. Keep its exact
configuration and remote model/profile settings available for rollback. Change
model identity and profile together, retaining the existing rollout audience.

An additional encrypted Production Backup start was rejected by automatic
approval review pending explicit export consent. No such export was started.
The independent scheduled backup run `46410037774` subsequently completed on
canonical Main `95782d7a`; this fresh existing receipt is used instead, so the
additional backup approval request is obsolete. Publication
still uses green required PR checks, exact-Main certification, verified restore
evidence, the bounded production plan and post-deploy checks.

R10 is selected only for new searches within the existing NukNuk audience.
`selectProductNuknuk` routes recognized dialogue updates to the existing canonical
Luna provider before invocation; this is a capability selection, not a retry or
legacy Decision route. Snapshots identify the provider actually used. Direct
R10 provider calls reject dialogue inputs, since transport-level schema validity
does not establish semantic support for the newer atomic-update task.

The current-profile compatibility test found place-role regressions and was
rejected. The R10-compatible HTTP run completed 20/20 requests, with 19 accepted
by the current backend and one refused mobility/accessibility contract. The
known-request HTTP mean was 9.84 seconds (native warmup/model loading, public
network and candidate search excluded); this is not a new understanding score.
The original 35B service was restored and health-verified after testing. Detailed
synthetic receipts stay in the ignored local release directory.

## Production release — 30 November 2026

The feedback backend, Admin review flow, iOS production updates for runtimes 1.1.0 and 1.1.1, and R10 9B serving are live. The existing NukNuk cohort is preserved; new searches use R10 and dialogue changes retain canonical Luna. Feedback is consent-based and enters human-reviewed batch training, never automatic online weight updates.

The [release receipt](releases/NUKNUK_BETA_FEEDBACK_2026_11_30.json) binds the deployed migrations, function versions, certified iOS publications and model hashes. Publication was verified with EAS; physical-device installation and the additional public manifest download were not verified (HTTP 403). Existing local operational receipts contain the private endpoint-independent rollback material; no credentials or user data are included here.

## Readable review flow

Mobile compares the original query with a deterministic display of the captured full meaning, not the legacy display context (whose null intents and default booleans are not user facts). Required, preferred, excluded and unnecessary needs retain their roles, subjects, alternatives, weather conditions, bindings and numeric bounds. Only recorded values are shown; absent full meaning is explicitly unavailable. The query is never parsed again for this screen. The Admin retains the original structured snapshot.

The default view shows four understanding entries, compact candidate names and availability, and a persistent feedback shortcut. Remaining entries and candidate reasons are expandable. No sentiment is preselected; detail fields appear after a choice. Training consent and per-case permission remain separate and default off.

Validation: Mobile typecheck, focused lint, contracts and presentation regression tests. The actual screen was additionally rendered with React Native Web at 390×844 using an isolated synthetic snapshot and mocked network boundaries: captured meaning visible, feedback shortcut visible, positive feedback submitted with training permission false, and no render errors. This checks the shared screen layout and interaction; it is not a physical iPhone installation test.

## Guided Admin review

Subsequent code-only releases recognize the two applied Beta migrations through
`supabase.nuknukBetaFeedbackRelease` in the canonical production state. The
planner verifies exact migration hashes and source ancestry, retains the old
global baseline and all four deferred Booking migrations, and selects no SQL.
The code-only scope binds the two Decision functions; the unchanged data-export
function remains pinned to its existing verified production identity.

The Feedback detail page has three steps: read the user's response, compare the captured query/meaning and correction, and record the next action with an ordinary review note. `new` leaves it open, `reviewing` retains work to clarify or correct, and `done` closes the ordinary review with a mandatory explanation. These actions do not approve a training package or start training.

Mobile and Admin use the same deterministic presentation of recorded meaning. Candidate reasons, review history and technical metadata are progressively disclosed. Missing snapshots are explicitly unavailable; a legacy summary is only a labelled fallback, never a reconstruction of the query.

The collapsed expert area retains the separate training review, complete curated target, scenario separation, consent checks, semantic/privacy attestations and revision conflicts. A positive user's approval is evidence for human review, not automatic training approval. Operators can complete the normal feedback workflow without opening or editing JSON.

### R13 release authorization — 2026-12-01

The Founder explicitly authorized switching the existing NukNuk live audience to
R13 after reviewing the new 100-case paired comparison: R10 51/100, R13 69/100
(automatic score 68/100; one representation-equivalence review). This is an
explicit release exception to the earlier DEV regression veto; the veto and the
seven fresh-set regressions remain recorded. The synthetic benchmark is not a
production accuracy estimate. Swiss German remains the main training priority.

R13 uses model alias `nuknuk-9b-r13`, MLX adapter SHA-256
`90ac651c1a59bfbca6211cb75d027c22f2f8565bc493273a6e887d708364b4cc`,
unchanged rank-16 adapter config SHA-256
`b31013cd9d43e92b94b6c23f8459f64cdd8de87eeeaa6eb2e813e8cd5590f68a`,
and `BACKYRD_NUKNUK_PERSONAL_SEARCH_PROFILE=r12`. The profile is a protocol
version, not the weight version. Deploy the compatible typed-time materializer
before selecting this profile. Set `BACKYRD_NUKNUK_MODEL` and
`BACKYRD_NUKNUK_WEIGHTS_HASH` consistently in the backend and serving service.
Keep the existing audience and Luna dialogue fallback. R10 and its previous
service configuration remain the rollback target. Local inference uses the same
resource guard, static prefix, quantized base and generation limits as testing.

Feedback snapshots retain model/profile/weight identity. The existing reviewed
feedback exporter produces R10-format examples; it is not an automatic R13
training input. A future training batch must explicitly validate/conform examples
to its selected profile. Never mix R10 calendar targets with R13 typed-time labels
silently. Positive feedback alone does not authorize weight updates.

Further Swiss German work continues from the exact R13 checkpoint, with
contextual vocabulary and contrast examples, replay, and separated evaluation.
The exposed 100 cases are now regression data, not a fresh acceptance set.
Check current prepaid RunPod credit immediately before allocating compute and
retain host/worker cost and cleanup guards. No automatic live candidate promotion.

R13 activation completed on 2026-12-01 after PR832, exact-Main certification
46603939034 and Production deployment 46605127436 (audit PASS). `decision-v13`
version 298 is ACTIVE with JWT verification. The Mac service serves the pinned
R13 adapter; the authenticated public café/Bern smoke passed in 7.67 seconds.
This verifies public model transport and semantic boundary, not an authenticated
consumer-device search. The existing cohort remains unchanged. See the
[release receipt](releases/NUKNUK_R13_2026_12_01.json).

The first macOS LaunchAgent registration attempt returned input/output error 5;
the independent watcher restored R10 and its model metadata. The successful
second attempt waited for complete LaunchAgent unregistration before bootstrap.
Future service switches must wait for both service unregistration and model port
release, retain independent restoration, and verify actual health after rollback.
