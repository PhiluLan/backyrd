# Backyrd Delivery Workflow v2

Status: **FROZEN**

Owner: CTO

Applies to every change after the Decision-vNext single-route cutover.

## Objective

Preserve material security boundaries while removing repeated historical
certification from routine development. Each invariant is checked once by the
smallest authoritative gate. Historical evidence is not current Product
authority.

## Task classes

### FAST_PR

The default for isolated code, UI, tests and documentation. Repository and
secret invariants always run; only affected Mobile, Web, Admin, Shared, User,
World or Decision gates are added. Target feedback time: under 12 minutes.

### DATABASE_PR

For migrations, canonical SQL, database tests or the database harness. Runs
migration immutability, canonical clean boot, RLS, grants, and positive and
negative authorization tests. Database work is not automatically a Product
release.

### PRODUCT_RELEASE

For the installed Decision route, Product runtime, privileged Decision
function or release controls. Adds single-route validation, runtime boundary,
contract tests, one browser journey and the real Mobile bundle. It does not
replay Week 1/2/3 or Founder-Lab history.

### PRODUCTION_RELEASE

Manual workflow only. Requires an exact canonical Main SHA, explicit release
confirmation, recovery readiness, source-aware plan, apply, post-deploy smoke
and rollback criteria. A push can never trigger it.

Decision vNext continuity is the sole runtime-maintenance exception: after a
manual, exact-release Product activation and a separate postgres-only
authorization bound to that generation and its release, artifact and source-set
hashes, a database scheduler may append short leases for that same generation.
This is **not** an automated activation or deployment. It cannot authorize a
new generation, change an artifact, resurrect an expired lease, or override
Emergency-OFF. Each lease lasts at most 24 hours; missed scheduler runs expire
closed. A new release requires the normal manual Production process and a new
continuity authorization. Founder and CTO approved this policy change on
2026-10-01 for continuous Decision vNext operation.

### PRODUCT_SYSTEM_RECERTIFICATION

Weekly and manually runnable. Revalidates the current Product-v1 Decision,
World and User systems only. Historical phases, Week milestones, Founder Labs
and retired routes are Git history, not executable release authority. A failure
automatically opens a release-blocking incident. Development may continue, but
Production remains blocked until a successful run closes the incident.
Production also rejects a missing or older-than-eight-days recertification.

### SUPPLY_CHAIN

Runs for dependency manifests, lockfiles and GitHub Actions. Direct dependency
changes require the matching lockfile, installs must be reproducible without
package lifecycle scripts, newly introduced high/critical vulnerabilities are
rejected, and every third-party Action is pinned to a full commit SHA.

## Non-negotiable boundaries

- Published migrations are immutable; destructive changes fail closed.
- Exposed database objects require RLS, explicit grants and allow/deny tests.
- Privileged server code, Auth changes and Product routes receive release
  certification.
- Secrets and service-role credentials never enter clients or evidence.
- Decision has one Product route: Decision vNext. No legacy fallback.
- Learning is consent-bound; no consent means neutral projection and no write.
- Missing or skipped required gates fail the final `Risk-based merge gate`.
- Unknown or newly introduced repository paths are `UNKNOWN/HIGH` and block
  classification until the delivery policy assigns an explicit risk class.
- Cross-domain changes receive the set union of every affected gate. No
  "primary domain" may suppress another domain's checks.
- A Production release must consume the exact CI-certified artifact identity;
  rebuilding an unbound artifact at deployment time is forbidden.

## Retired from routine PRs

- Phase-2/Phase-3 recursive recertification
- Decision Founder Lab browser suites
- Week-1/2/3 dark-runtime reports and preflights
- Founder-activation and four-track rehearsals
- repeated generation of immutable historical reports
- unrelated Mobile/Web/Admin/Database rebuilds caused by workflow, package,
  documentation or integration-control changes

The retired tools are not callable from the root command surface and are not
active Product authority. Git history is their archive.

## Developer contract

Every task states its class, owned paths, acceptance tests and release impact.
Developers run the affected local fast lane. CI is authoritative for selected
gates. A red gate is fixed at its root; it is never bypassed and does not cause
unrelated domain recertification.

### Root-cause repair and resume

After a gate has completed its expensive execution successfully, a later
evidence, report, packaging, or presentation failure does not authorize a
second full run. The gate records an input-bound receipt and resumes only the
failed downstream step. A full rerun is required only when an input protected
by that gate changes: source or migration bytes, its tests or harness, toolchain
identity, database image, authorization policy, or another declared semantic
input. Receipt mismatch fails closed.

The GitHub database job retains its execution receipt and schema/ACL snapshot
even when downstream release evidence is missing. A subsequent run may download
a receipt only from the same repository and workflow at an ancestor commit.
It verifies all protected inputs, the pinned CLI and database image before
resuming release-evidence validation. Changed inputs run the full gate. This
retains one authoritative database gate; it does not add or waive a check.

For an incremental pull-request update, the previous head itself is the gate
receipt carrier. Reuse is allowed only when GitHub reports the exact named gate
as successful for that head, Git proves `base -> previous head -> new head`, and
the incremental diff does not select that gate. Repository/security always runs
again. A missing check, cancelled job, untrusted check provider, force-push,
unrelated lineage, unknown path, or newly affected risk class forces the gate
to run. The full PR remains the source of blocked reasons and the incremental
diff can only remove already-proven executions; it can never clear a blocker.

For every red gate the repair loop is fixed:

1. isolate one root cause;
2. run the smallest reproducing test;
3. run the affected gate from its last valid receipt;
4. let CI run the classifier-selected union once on the final candidate.

Developers must not restart complete Decision, database, four-track, browser,
or repository suites after an evidence-only correction when their input-bound
receipt is still valid. Repeated full loops require a documented invalidated
input, not habit or uncertainty.

This workflow may change only through a Delivery Policy change with positive
and negative classifier tests. A new gate requires an owner, a precise trigger,
a unique invariant, and removal or replacement of overlapping checks.

## Measurement window

The next optimization review happens after 50–100 merged PRs. The evidence set
is median/p95 PR feedback time, duration per gate, failure rate, false-positive
rate, skipped-required-gate incidents and defects found per gate. Gates are
then changed from observed protection value, not from intuition.

## Release identity

Human release control converges on one hierarchical Release Manifest. It binds
source/tree SHAs, World/User/Decision artifacts, migration set, test evidence,
build artifact, runtime policy and Production plan. Component hashes remain
machine-verifiable children; the manifest hash is the single release identity
shown to humans.

### iOS-only artifact certification

The existing manual Product artifact workflow accepts `delivery_target`:
`PRODUCT` (default, unchanged backend/migration recovery gates) or `IOS_OTA`.
Both targets bind the exact canonical Main commit, complete sealed bytes,
historical recovery evidence and runtime closure tests. IOS_OTA additionally
binds the tested web export and production Hermes export; PRODUCT/BACKEND
contains no Mobile update or claim of a Mobile journey. No artifact is rebuilt for publication.

`IOS_OTA` records pending migrations exactly as pending; it does not authorize
or apply them. Their separately approved backend release may remain pending while
an independent app update ships. Supabase's two artifact verification steps
require `PRODUCT`, and the production preflight independently rejects iOS-only
artifacts before considering remote observations. iOS publication must verify
`--expected-delivery-target IOS_OTA` in addition to source, mode and manifest hash.
An iOS certificate must never be used as database or Edge Function authority.
Routine Risk Gate certification selects IOS_OTA/FULL for affected client/shared
boundaries, and PRODUCT/BACKEND for backend-only work. A successful exact-Main
PRODUCT artifact is used directly by the manual production workflow. A separate
manual certification is only a fallback for another target or expired artifact;
migration-specific approval gates remain unchanged.

### Isolated research migration release (2026-10-24)

Founder authorized the exact current-profile research import migration and its
untested recovery risk, and explicitly requested isolation from four pending
Booking migrations. The source-aware plan binds both the selected and deferred
file hashes. No Auth or Function deployment may join this scope. Preflight and
apply use a disposable migration directory excluding only the four deferred
files; the Git checkout and remote migration history are never rewritten.
Manual exact-Main release, certified Product artifact and Production environment
remain required. A successful encrypted backup less than 24 hours old is checked.

The full shipped baseline must not advance past deferred migrations. After apply,
record the separate verified release receipt under
`supabase.isolatedResearchRelease` in `delivery/production-state.json`, with the
exact migration, source SHA, deployment run and manifest hash. The planner only
excludes that exact research migration; deferred Booking migrations stay visible
and require their own scope approval. Removing the isolated scope later does not
mark Booking as applied. Missing/mismatched receipts fail closed in dry-run.

### Isolated Volta coordinate release

The two Volta coordinate corrections use a separate, hash-bound migration scope.
The planner requires the verified research receipt, a successful Production Backup
less than 24 hours old, and the exact two SQL files. It keeps all four Booking
migrations deferred and permits no Auth or Function deployment. Preflight and
apply use the same disposable migration directory containing only the selected
pending SQL. The iOS map update is certified and published separately as an
`IOS_OTA` artifact; that artifact cannot authorize database deployment.

After verifying both `public.spots` rows at the approved shared coordinates,
record the source SHA, deployment run, manifest hash, and exact two migration
hashes under `supabase.isolatedVoltaRelease` in `delivery/production-state.json`.
This receipt excludes only those two migrations from future source-aware plans;
Booking remains pending.

### Bounded regional Decision release

`regionalDecisionDeliveryScope` is a separate migration-specific authority proposal,
not an extension of code-only delivery. It binds exactly
`20261031090327_decision_regional_catalog_v1.sql` and its registered SHA256, the
four deferred Booking migrations and their SHA256 values, the shipped baseline,
a recent successful backup run, and only the authenticated `decision-v13` and
`decision-admin-diagnostic` functions. It cannot coexist with another active
isolated or code-only scope, deploy Auth changes, retire functions, or include
additional SQL. The artifact still binds the exact changed Function source sets.

The planner represents this bounded scope in `isolatedResearchScope` to reuse
the established disposable migration workspace, backup check, exact-set dry-run
and deployment audit. Its distinct contract version is checked before reuse.
The SQL needs its own explicit Founder risk acceptance in the additive scope;
registering its hash in source is not execution authority.

Publish the backend before enabling the new optional client request field.
Keep the old client request builders during the backend release, then activate
`SEARCH_CONTEXT` in Web and the certified iOS OTA. Verify the active backend
identity and a regular authenticated diagnostic before calling the release live.

After verified application, record `supabase.regionalDecisionRelease` with
`APPLIED_AND_VERIFIED`, the exact migration, source SHA, deployment run ID and
manifest hash. Return to code-only delivery with the four Booking exclusions;
the independently validated receipt excludes only this SQL. Do not advance the
full database baseline across deferred Booking migrations or invent receipts.

### Bounded Admin profile release (2026-12-02)

Founder authorized the complete Admin overview/navigation/profile coverage and
bulk editing release. `adminProfileDeliveryScope` binds exactly the two Admin
migration files and their hashes, the four deferred Booking files, a fresh
successful Production Backup and the independent verified database/media
restore receipt. It deploys no Functions, Auth changes, retirements or OTA.
The existing isolated multi-migration planner/workspace/recovery checks support
this exact second batch; they do not accept arbitrary future migrations.

`preservedProductFunctionReceipt` binds the already deployed Decision bundles
in addition to the existing unrelated Function receipts. Live bundle identities
must match before application; adding an unexpected Function is rejected.
Manual exact-Main Product artifact certification and Production deployment stay
mandatory. After verified apply, record `supabase.adminProfileRelease` with the
exact pair, Main SHA, deployment run and manifest. That receipt excludes only
the Admin pair; the full database baseline cannot advance across Booking.


### Exact Owner access email delivery (2026-12-03)

The existing code-only planner also accepts an Owner-access-only scope containing
exactly `send-spot-claim-approved-email`, bound by `ownerAccessSourceSetHash`.
This is a narrow Delivery Policy extension, not a general allowance for arbitrary
functions. The declared candidate must be the actual changed source set and JWT
verification remains mandatory. Extra Functions, new SQL, Auth changes, retirements
or unbound source changes fail closed. Existing exact Function receipts preserve
Decision and other unrelated live bundles. Canonical Main certification, manual
Production release, audit and post-deploy checks remain unchanged; no gate is added
or removed. Positive/negative planner and classifier contracts cover this path.

Publish the compatible Web Owner routes before the email Function. After actual
verification, record the new email Function identity as a preserved Function receipt
and restore the prior Decision-only code-delivery scope. Never invent that receipt
or apply the four deferred Booking migrations as part of Owner presentation work.

### Admin browser runner stability (2026-12-03)

The Admin gate pins `ubuntu-24.04` instead of the moving `ubuntu-latest` image.
Main run 47194900140 used Ubuntu 26.04: after a stopped first attempt, the
unchanged retry exhausted its 12-minute job limit during Chromium system-package
installation. Contracts, type checking and build had already passed. Pinning the
runner isolates that environment change; it does not establish that every slow
download is caused by the OS version. Keep the same dependency installation,
browser tests, job timeout and merge requirements. Verify the actual browser
journeys on the pinned runner before treating the repair as successful.
The canonical routing policy therefore includes `risk-gate.yml` in the Admin
surface: changing that gate must run its real browser checks, not only YAML and
delivery-policy validation.
Routing-control edits also invalidate incremental gate reuse. An ancestor's
aggregate green result must not stand in for a newly selected gate that the
ancestor never executed; the new full plan runs before merge.

### Bounded Admin community-content release (2026-12-04)

`adminCommunityContentDeliveryScope` binds exactly the requested Admin content
removal RPC/list/guard migration and its immutable hash. The DDL defines an
Admin-only operation; applying it deletes no existing content. It selects no
Edge Functions, Auth deployment, retirements or OTA, and keeps all four Booking
migrations deferred. Existing verified Function receipts retain Decision and
Owner-mail bundles. The existing batch planner, fresh successful Production
Backup, verified database/media restore identity and manual exact-Main Product
certification remain mandatory. Extra SQL or runtime changes are rejected.

Publish this backend migration before enabling the Admin UI. After actual apply,
record `supabase.adminCommunityContentRelease` with the exact migration, source,
run and manifest; restore the prior code-only scope. This receipt excludes only
that exact applied migration and never advances the global baseline past Booking.
Admin deletion must require a human reason, preserve its immutable governance
record, and must not silently create an account sanction. Review removal deletes
its canonical row and related records through existing FKs and aggregate triggers;
mirrored Moments become deleted. Moment removal retains its source Review.
Media files are retained, not permanently purged. Removed identities cannot be
reused through ordinary client writes. Recovery is an accountable support action
using the restricted audit evidence, not a client-side undo or bypass of the guards.

### Bounded moderation-chain release (2026-12-05)

`moderationChainDeliveryScope` binds exactly the moderation forward migration
and its hash, `safety-evaluate`, `safety-image-worker`, and `safety-text-worker`.
Each Function source set is pinned. Consumer evaluation keeps JWT; the two cron
workers retain their existing secret-authenticated gateway mode and reject weak,
missing or incorrect secrets. This is not a new anonymous execution allowance.
The existing batch planner, exact-Main Product artifact, verified SQL execution,
fresh successful encrypted backup, restore identity and manual Production
workflow remain required. Extra SQL/Functions, changed gateway modes, Auth
changes and the four deferred Booking migrations fail closed.

After actual deployment, independently verify SQL/grants, all three bundles,
unauthorized rejection and unchanged Decision/Owner-mail identities. Record only
that observed release under `supabase.moderationChainRelease`, archive the scope,
and restore the prior code-only scope without advancing the global baseline
across Booking. Public-media revocation and physical-device acceptance remain
separate observations; this release alone does not certify the entire platform
as beta safe. No new gate is introduced.


### Bounded protected-media cutover (2026-12-05)

`moderationMediaCutoverDeliveryScope` binds one exact forward migration and only
`safety-evaluate` plus `safety-image-worker`, retaining their existing gateway
modes and pinned source sets. It preserves all prior SQL receipts and unchanged
Functions. It may not apply Auth or Booking, add unrelated SQL, or change models.
The compatible Admin evidence UI must be published before this migration makes
the four protected buckets private. Actual database authorization, fresh backup,
verified restore identity, exact-Main certification and manual deployment remain
required. Signing-key revocation, CDN purge and old-link denial are separate
observations, not implied by a successful migration. Only after actual verified
application may `supabase.moderationMediaCutoverRelease` exclude this exact SQL
from later plans; never advance the global baseline past deferred Booking.

## Founder-approved release optimization — 2026-12-05

This amendment supersedes the earlier requirement to build Mobile for every
backend certification and to obtain a second manual PRODUCT artifact after a
successful exact-Main backend certification. It does not waive any production,
authorization, moderation, consent, migration or recovery boundary.

- **Backend:** `PRODUCT` / `BACKEND` certifies single-route, shared client/backend
  contracts and real Edge runtime bundles. It contains no Mobile update and
  makes no browser/device-test claim. Changed clients, shared contracts or CI
  routing controls retain the `FULL` profile, including the installed Mobile
  journey and production iOS export. Database execution/ACL tests remain their
  own input-bound gate.
- **Build once:** the successful Main Risk workflow's exact PRODUCT artifact is
  accepted directly by the manual production workflow. The workflow run,
  repository, event, Main identity, actual certification job, aggregate gate,
  artifact digest, plan and all deployed bytes are verified. PR candidates are
  never production authority. Manual certification remains a fallback for an
  additional delivery target or an expired artifact.
- **PR-only publication fixes:** unchanged runtime test results may be reused
  from an actual successful Product job for explicitly listed publication-only
  files. An aggregate green status alone is insufficient. This creates no new
  artifact and authorizes no production release. Mixed runtime/lockfile/policy
  changes, test deletion and routing changes invalidate that reuse. Main still
  certifies its own exact tree before production.
- **Immutable Main:** an exact canonical Main ancestor may be certified and
  deployed; unrelated Main work need not be frozen for the entire operation.
  Main CI is keyed by immutable SHA and cannot be cancelled by a later Main
  push; PR updates still supersede old candidates. Serialize conflicting
  production scopes and preserve current remote-state
  preflight checks. A new Main tree never inherits a fictitious certification.
- **Receipts:** only the strict append-only receipt transformation is fast.
  Existing state and historical receipts remain immutable; scopes can only be
  archived byte-for-byte and the ordinary code scope restored byte-for-byte
  from reviewed ancestry. The paired receipt must match independent successful
  GitHub deployment/certification artifacts. Unknown edits fall back to full
  certification. Secret/repository and delivery-policy gates still run.
- **Admin:** prepare shared build dependencies once per CI job, then execute
  the same contracts, TypeScript, production build and browser journeys.
- **OTA:** use the sealed IOS_OTA artifact via `publish-certified-ios.mjs`;
  the production npm shortcut no longer rebundles. FULL evidence, canonical
  source, trusted green CI, embedded production configuration and exact runtime
  remain mandatory. Physical-device acceptance is a separate observed result.
- **Ordering:** publish additive backend dependencies before activating their
  client UI. Previews are review surfaces, not proof that SQL is already live.
  Keep old clients compatible while publishing. Never call a deployment finished
  solely because a preview or CI build passed.

Operational commands, measurements and remaining provider constraints are in
[Release process optimization](RELEASE_PROCESS_OPTIMIZATION.md).

## Complete release train — Founder amendment 2026-12-05

This extends the optimization above. It does not waive required gates, Main PR
review, SQL/ACL execution, source binding, authorization, privacy or recovery.

1. **One tested build.** FULL Main certification produces `PRODUCT` with the
   complete sealed iOS bundle. Backend and iOS publishers consume that same
   artifact; iOS still requires FULL evidence, compatible runtime and embedded
   production configuration. A separate `IOS_OTA` manual artifact remains valid
   for iOS only. A backend publisher never accepts an iOS-only attestation.
2. **PR execution, explicit Main identity.** On a two-parent Main merge the
   certification job may adopt an actual, recent (24h), successful PR Product
   execution from this repository. All tracked protected inputs must be equal;
   only factual release reports are excluded. Workflows, policy, tests, native
   assets, locks and runtime code are protected. The Main job computes a new
   manifest and plan, verifies component-byte equality and records the real PR
   producer SHA/run in evidence v2. It never renames a PR manifest as Main.
   A missing/expired/nonmatching producer falls back to fresh certification.
3. **One manual command.** `npm run release:run -- --sha <canonical-main-sha>
   --execute YES --message '<release text>'` verifies green Main, reconciles
   the latest actual backend attempt, deploys only changed dependencies and
   waits for the actual backend audit. Only then may changed Admin/Public-Owner
   surfaces and iOS activate. Default is read-only planning. A journal is an
   observation, not authority to bypass a new remote-state check.
4. **Explicit web publishing.** Git deployment is disabled in both Vercel
   project roots. This prevents irrelevant deploys at the trigger, unlike an
   Ignored Build Step, which still consumes deployments. Controlled previews
   use an exact green PR candidate; production requires green canonical Main
   and an independently verified compatible backend audit. Project/team/repo,
   commit, READY and actual production promotion are checked. Existing intents
   are reconciled before creating a deployment. Provider quota, payment and
   build errors remain failures; this amendment buys no plan upgrade.
5. **Common bounded SQL.** `release:prepare-sql` derives a reviewed JSON scope
   from committed migrations and existing database evidence. It binds 1–8
   exact migrations, actual test bytes/fingerprints, both allow/deny test
   markers, fresh backup and the existing verified restore identity. The
   canonical planner/workdir/preflight/apply path remains authoritative. The
   common path permits only the authenticated Decision functions; public media,
   JWT-off workers, Auth changes, retirement and Booking retain specialized
   reviewed policies. Extra SQL or changed source bytes fail closed. New common
   SQL delivery does not require adding feature constants to planner code.
6. **Receipts from actual runs.** Every backend deployment retains its exact
   certification identity in the immutable audit artifact. For code-only
   releases this artifact is the operational release record; a metadata-only
   receipt PR is optional rather than another prerequisite for unrelated work.
   For bounded SQL, `release:record -- --backend-run <id> --write YES` fetches
   the real successful deployment and certification, verifies both manifests,
   emits paired receipts, archives the reviewed scopes and restores the exact
   prior code-only declaration. Review/normal receipt gate still applies; no
   auto-merge and no fabricated applied ledger. Legacy receipts stay intact.

Recovery: a failed or still-running newest backend attempt blocks dependent
clients. Reconcile it before a new attempt; do not silently select older green
state. A successful backend followed by a frontend failure is a partial release,
not a rollback claim. Re-running the train rechecks remote identities and skips
unchanged live web surfaces. A failed/unknown OTA publish must be reconciled
against EAS before retry; do not blindly publish another update. Physical-device
acceptance and account-authenticated product acceptance remain separate from
transport/artifact publication.
