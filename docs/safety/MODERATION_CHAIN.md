# Moderation chain hardening

Status: core published and independently verified; not a whole-chain beta-safety acceptance.
Class: DATABASE_PR plus affected Admin, Mobile, Web and privileged Edge checks.
Implementation: PR #873; production source `febeb837a22fb5d127e547e7a153e0b57baf1bef`.

## Canonical chain

Source writes register actual content and attachments. The registry stamps an
immutable hash of the current author, entity, text, images and locale. Queued
workers claim bounded leases and record evidence only against that snapshot.
Human decisions and appeals require the same snapshot displayed in Admin.
A delayed worker cannot replace a human resolution. Source changes require new
evaluation; they do not restore a hidden source by themselves.

Provider decisions are signals. German personal abuse routes to human review,
including when an external provider fails. Technical exhaustion also routes to
human review, without asserting a violation. Content decisions retain the
violation history but never automatically create account sanctions. Legitimate
criticism remains allowed. Ambiguous quotations need context, not punishment.

Public Review rows, attachments, mirror Moments, public Web definer functions
and derived counters must obey the same visibility rule. Authors receive a
public explanation and access to the existing Safety Center appeal path.
Reporters cannot supply replacement source evidence or use a report to read
later private/deleted edits. Admin-only evidence remains behind authorization.

## Evidence and rollout

- `web/tests/moderation-orchestrator.test.mjs`: false-negative reproduction,
  normal criticism, obfuscation and precedence checks.
- `web/tests/moderation-workers.test.mjs`: injected transport/format/commit and
  lease failures; these tests make no real provider calls.
- `web/tests/moment-media-safety.test.mjs`: canonical references and bounded
  image reading.
- `supabase/tests/moderation_chain_hardening_v1.sql`: isolated transactional
  source visibility, RPC grants, actor ownership, snapshot, lease, human
  override, notice and appeal acceptance. Must pass in canonical database CI.

No historical batch is sent to providers by this migration. Hash backfill is
bounded and does not fire new evaluation jobs. Current terminal failures are
queued for a human without resubmitting paid evaluations. Historical signals
without snapshot hashes remain explicitly historical, not fresh proof.

Publish compatible SQL before Edge workers and Admin V2 consumers. Recheck all
related RPC grants and exact changed Function bundles after application. Preserve
existing release receipts, deferred Booking migrations and live Decision model.
Coordinate the exact Main/production boundary with the separate Context-v8 fix.
Do not merge or release while any selected gate is failing.

## Still required before claiming the whole chain beta-ready

- Core artifact certification and actual production checks passed (below).
  Retain the SQL receipt and synthetic Admin browser evidence.
- Source-aware media publication: public Review/profile buckets currently let
  old raw URLs outlive a DB hide. Hiding metadata is not byte revocation.
- The candidate now prevents authenticated UGC byte overwrites and key reuse
  after deletion, including a unique-key race guard. Its isolated SQL allow/deny acceptance passed; live RLS and migration presence
  are confirmed. Physical-device upload acceptance remains open; privileged
  recovery and account erasure remain possible.
- Public media byte revocation still needs a compatible rollout across every
  active upload/read surface before claiming complete moderation safety.
- Comment/parent visibility and protected evidence inspection now have SQL
  acceptance cases, now passed in canonical SQL execution. Owner-change
  and remaining identity consumer coverage still need explicit acceptance.
- Policy remains in its observed shadow mode; automatic enforcement must not be
  activated merely to conceal false negatives. Human-review routing and public
  availability must be evaluated separately.
- Live critical-path/foreground cache acceptance and operation/queue monitoring.

Production data is not a fixture. Do not generate live Decisions, Reviews,
Moments, notices or reports for acceptance without explicit fixture approval.

## Actual work evidence (2026-12-05, not a production receipt)

53 local behavioral tests pass; three Edge Deno checks pass. Admin and Mobile
TypeScript checks pass. The built Admin passed ten browser journeys at 390px
and Desktop. The added protected-image failure case passed as a focused retry
(the initial test matched Next's route announcer as a second alert; the product
correctly blocked submission). All browser traffic was synthetic; no live
content, notices, reports or provider calls were created.

Canonical database CI exposed an appeal-notice uniqueness conflict and an old
media refresh trigger that discarded Mood text. The candidate now reuses the
existing notice triggers and corrects the existing media trigger; it does not
add a parallel attachment path. The unchanged caption/Mood acceptance criterion
is retained and now reports only synthetic observed values on failure. Full SQL execution passed in run 47469469179 / job 145514456477 on cfca6a7f.
The input-bound receipt is 4144b64468d85632a6944f80878852f8722f0ed366e9f691f8cd26800dcc853b.
Observed ACL e4991ef0f9ae237aa63123dd767f673c6f2e822061e9283952458e81c9ee953d
and schema 80aa7872731065fd83e0df69300837b84622329426d34627905055df070b1815
are recorded in the generated database release. Resume its evidence validation;
do not run the unchanged SQL again. Fresh backup 47469831184 succeeded. Exact
release certification and actual production publication are still pending.
The old fixed Storage policy count was updated together with explicit role/
operation checks and real metadata-only allow/deny acceptance.

The final artifact seal initially rejected the two workers' existing JWT-off
modes. The seal now permits only those two exact source-bound moderation workers,
not arbitrary anonymous Functions. The three handlers use the canonical pinned
Supabase SDK 2.112.4. The existing Edge closure/runtime gate now includes all
three selected safety handlers and requires their missing-configuration failure
states in an isolated runtime; it makes no provider call. This change modifies
protected artifact-control inputs, so the affected artifact certification runs
again. The database inputs remain byte-identical and its execution is reused.

## Actual production core acceptance (2026-12-05)

PR #873 merged after Risk 47472724903 succeeded. Main Risk 47473697279 and
manual PRODUCT certification 47473711629 succeeded for exact source
`febeb837a22fb5d127e547e7a153e0b57baf1bef`. Manifest
`9f88feb97a6ade637395745a6f47b61e51907f53fad6ecc5829c7b66e093e07a`
was downloaded and fully verified before production run 47474623345 succeeded.
Independent audit: `c80b20d3f2921a5909faee547c69be67ae96d64411381fdf8fdf80ca45772fd8`.

Only safety-evaluate 153 and safety-image-worker/text-worker 142 changed.
Fourteen live source files match the certified bytes. All three anonymous
requests returned 401 without claiming jobs or calling providers. Live read-only
checks confirm the exact migration, zero unhashed registry items, the private
media-key ledger's RLS, denied anonymous decisions and denied authenticated
automated-verdict writes. No deferred Booking migration applied; Context-v8
remains 15s. Decision 310, Diagnostic 106 and Owner-mail 144 are unchanged.
Both Main Web deployments report success. No production fixtures, provider test
calls, training, model changes or physical-device acceptance were performed.

The completed scope is archived in authority and the actual receipt lives in
`supabase.moderationChainRelease`. Normal code-only delivery is restored. Worker
receipts bind the newly observed immutable bundles; the older Decision/Mail,
Context-v8, Admin and iOS receipts remain historical evidence. This does not
activate shadow policies or assert public-media byte revocation.

## Protected-media follow-up (preparation, not cutover)

The next bounded database/Edge package prepares `content-media` and hard Spot
eligibility. It does not change public bucket flags, rewrite displayed media, revoke
Storage URL signing keys, enable automatic enforcement, or certify device behavior.
The existing shadow policy and human decisions remain authoritative.

Public image GETs check the current source before reading bytes. Private access uses
an encrypted, object-bound capability lasting at most 30 minutes; each GET verifies
the actual user and current database session/source eligibility again. No raw Storage
signed URL or plaintext JWT is returned. Deleted/revoked sessions and held sources
must fail closed. Original immutable object references remain the moderation evidence;
a transport alias cannot reset a hash, verdict, or queue. Source-bound compatibility
bindings are private and erased with their source.

Limits: 20 references/POST, 64 KiB request, 15 MiB image, bounded transport time,
120 requests/IP/minute, 4,000 global requests/hour and 2,048 MiB served/day, reserved in 64 KiB units to avoid charging tiny thumbnails
as full 1 MiB files. IP keys
are daily HMACs, not raw IP addresses. These constrain this endpoint, not all project
costs, and require monitoring before broad beta traffic. No provider is invoked.

Do not flip bucket flags until compatible Mobile/Web/Admin clients have shipped.
Public URL blocking alone does not revoke old signed URLs: the final cutover must
separately verify Storage-specific signing-key revocation/CDN invalidation without
rotating Auth keys. Previously downloaded bytes cannot be recalled.

Compatibility note: the atomic V1 Review-media RPC retains its existing client
ACL while V2 remains the active capture path. The preparation tightens own-project
object proof in the shared V1 finalizer; it does not revoke legacy RPC permissions
as an unrelated migration side effect.

The real four-branch context fixture reproduced an existing compatibility defect:
V3 still accepted only registry 2.1 while current authoring publishes 2.5. A third
forward migration aligns only its registry/policy allowlist to the already active
V5/V7 pairs. No World validation, ordering, cohort bound, consent, RLS, model or
ranking rule is relaxed. The same full v8 test checks the ordinary and held source
through both event switches and regional switches.

## Actual protected-media preparation release (2026-12-05)

PR #875 source `9d3ae406821eaa7da542a9c31c10c19751aef40c` passed Main
Risk 47486375232 and manual PRODUCT certification 47486393207. Its fully
verified sealed manifest is
`9bb87fc217b8ff85c17a6370c185071ea8a21b84b8e5b0557139e90a6a81cc23`.
PR #876 subsequently repaired the Production restore-archive scope condition;
its Risk 47487838931 succeeded. Product, SQL and authority bytes remain identical
to the certified canonical Main ancestor.

Actual manual production run 47488653606 succeeded. Independent audit
`1772abb785672d98790b4b024b9571f5bbfe102280e1803aeadc8e906ed8d5c6`
confirms only the three preparation migrations and new `content-media` version 1
were applied. All 31 pre-existing Function identities remain unchanged (32 total).
Seven live source files match the sealed artifact byte for byte. A real existing
public Spot image returned identical 1,456,130 bytes and SHA-256 through Storage
and the gateway; the latter returned `Cache-Control: no-store, max-age=0`.
An unauthenticated private-grant POST returned 401/authentication_required.
Live read-only checks confirm all three migrations, zero deferred Booking
migrations and the unchanged outer Context-v8 15s timeout.

The actual receipt is `supabase.moderationMediaPreparationRelease`. Completed
scope is archived and ordinary code-only delivery restored without advancing the
global migration baseline. This is preparation, not public URL revocation: bucket
privacy/signing keys, compatible client rollout and physical-device acceptance
remain separate. No source-data fixtures, provider calls or training were created.

## Compatible client candidate (not a storage cutover)

Mobile Spot artwork/gallery and profile images, Web/Owner canonical artwork, and
Admin Spot/profile/Review/Moment previews use the prepared source-authorized
transport. Local picker drafts stay local. Private access is obtained with the
captured real session, and responses are discarded if that session changes.
Client capabilities are transient and are stripped before reporting an image or
persisting a source. A failed protected image never falls back to the raw Storage
URL. Moment text remains available when an attachment is unavailable.

Local acceptance on the candidate: Mobile and Admin TypeScript pass; 289 Admin
contracts pass (one pre-existing optional skip); the isolated production Admin
build passes. All 15 built-UI browser cases pass at 390/1280px, including current
session image access, denied-image placeholders, no raw-URL fallback, deletion
confirmation/retry, non-Admin denial, and moderation evidence failure. Browser
transport uses synthetic fixtures only; these are not production-user or physical
iPhone acceptance. Seven session/response/transport tests also pass. Existing
Web and Mobile contract results remain tied to their actual source inputs.

Before the final bucket/key cutover, preserve the observed legacy relative Review
photo stored in the historical Spot bucket, with a source/hash-bound mapping;
transport must not invent ownership or change its moderation snapshot. Verify
original-reference identity for backfills and pending Spot-photo deletion jobs.
Neither these client changes nor the preparation receipt proves old public/signed
Storage URLs have been revoked.

## Actual compatible-client publication (2026-12-05)

Client PR #878 passed Risk 47489910487 and merged as `e6c251a0` (Main Risk
47490368012 SUCCESS). Its first manual OTA certificate 47490386330 failed on an
obsolete synthetic own-project image URL; no OTA was published from that failure.
Harness-only PR #879 retained the startup/splash assertions and moved its fixtures
to valid Storage references and the protected gateway. The complete real local
Expo-export journey passed; PR Risk 47491274681 and exact Main Risk 47491526810
then succeeded. No application or authorization criterion was relaxed.

Exact source `bfbaae166a1ebc1c0b022ca7ff8a88602b6bc357` passed manual IOS_OTA
certification 47491537449. Fully verified manifest:
`965905498527c4f56ee56d28b9a9fda9dd65c671a9b2ccec0e08ee49e87cc98b`.
It was published with `--skip-bundler`, Production environment/channel, iOS 1.1.2:
group `b14f51c2-629a-4e1d-a7ad-a076e6483416`, update
`01a24508-1925-7263-a5ca-c9649fd18ac1`.

The public Production endpoint returns this exact update/runtime. All 52 asset
identities belong to the sealed artifact. Using the protocol-provided asset request
headers, the actually downloaded 5,632,236-byte Hermes bundle matches the certified
bytes (SHA-256 `dbf578635f1673df95caa108df3ebc6560f2c17e32e2e983e7ce2d15e0a48900`).
Production public configuration matches both manifest and bundle. No ephemeral
asset-authorization headers are committed. Both Production Web deployments from
this same source succeeded: Admin 8305533977 and Public/Owner 8305513067.

`mobile.latestPublishedIos` records this delivery; its previous search-context
recovery receipt is preserved separately. This updates compatible rendering, not
Storage privacy/signing keys or automatic shadow enforcement. Advanced moderation
evidence signing and legacy/cutover acceptance remain separate follow-up work.
Physical iPhone installation and authenticated Consumer replay remain unverified.


## Protected-media cutover candidate (not applied)

The next bounded DATABASE_PR preserves original object ownership and source hashes
while replacing persisted transport aliases, denying client-minted Storage bearer
URLs, and retaining current, hash-bound legacy Review evidence for human review.
It keeps the existing service-only two-phase Spot-photo deletion, checks physical
shared references, and blocks new references while that object is being deleted.
The Admin decision controls require actual image load, not merely a resolved URL.
Acceptance includes positive upload/read, revoked-session and cross-source denial,
human hide/reversal/removal, source deletion and private audit evidence.

This candidate is not a production receipt. Bucket privacy, old signing-key
revocation, CDN purge and old-link denial require separate observed release proof.
The previously shipped client update is compatible; no model change is involved.


### Cutover candidate execution proof

Canonical clean boot, existing core/race authorization checks and all four changed
SQL acceptance files passed on source `46403bd8316e54c917aedc6faa27b472ca77709b`
in Risk run 47496513894, database job 145600879464. The actual execution receipt is
`d2cb1f0f6c8174f5876debb63bf2077ed4e76461f237354321f58ca606a65717`;
the generated release record binds its observed ACL and schema fingerprints.
The job then correctly rejected the initially missing generated release record.
Resume release-evidence validation from this input-identical receipt; source,
SQL, tests, harness, CLI 2.80.0 and PostgreSQL 17.6.1.095 remain unchanged.

The tests found and repaired a canonical Storage bootstrap that reopened the
buckets, a Gallery policy invoking a private helper as the client, and a
PostgreSQL regex repetition limit that rejected valid private capabilities.
Case-variant aliases, maximum capability length, malformed aliases, the actual
author appeal/human reversal path, shared-image deletion guards, positive
upload/read and revoked sessions are exercised in the real database. The one
historical compatibility association is frozen to the observed source/object,
path digest and timestamps; this is not a generic provenance inference rule.

This is still execution evidence, not proof of production application or old
signed-link revocation. Physical device acceptance and the Storage signing-key/
CDN step remain separate. A read-only operational snapshot found 387 human-review
cases, 199 terminal image jobs and four historical failed cases without jobs;
these numbers do not establish violations. No historical provider jobs were
replayed, no content adjudicated, and shadow policy remains unchanged.


### Production guard repair before cutover

Main 657332bf passed its exact Product certificate (47498328286, manifest
c122e9bdae3163ed5edc7c7674a3f05faa87be161cacf387c041e299e8acc50c)
and Main Risk 47498305587. Admin production 8306390751 succeeded; the canonical
public alias serves the new viewer/session-bound helper. Backend attempt
47499213345 stopped before mutation: its old preserved-Function shell guard
required every receipt to have JWT enabled, including unchanged content-media 1,
which intentionally uses per-request media authorization with gateway JWT off.
A fresh read confirms cutover SQL absent and three buckets still public.

The narrow Delivery repair compares each live mode with the canonical plan and
its explicit receipt. A JWT-off receipt must explicitly declare false; missing
legacy flags continue to require true. Bundles, active status, minimum version,
non-deploy scope and all research-worker receipts remain enforced. Actual jq
positive/negative fixtures exercise the shell expression. No runtime, SQL or
policy bytes change; this is not permission to bypass the guard or change modes.

### Transport-only snapshot preservation (applied and independently verified)

The media cutover `20261205063250` remains immutable and unapplied. A read-only
preflight found historical profile/Review captures whose text differs from the
current collector. Replacing only their image address must not refresh those
captures, replay a mirror, enqueue embeddings, or supersede human decisions.
`20261205085919` therefore adds a private, fail-closed transport comparator to
the eight existing source hooks. It compares every other source column and the
parsed bucket, immutable path and original reference. Social attachments retain
the collector's storage-path precedence; parent/order/source changes remain real
edits. Inserts, deletes and actual edits keep their existing moderation paths.
No rows are backfilled by this preparation.

Delivery is two bounded releases: first this one forward migration with the
unchanged cutover and four Booking migrations physically excluded; after its
actual applied receipt, the original cutover may be inserted with the sealed
`--include-all` flag. Its dry-run must still identify that exact single file.
This is not a failed-migration correction and creates no rollback claim. The
prior deployment attempt stopped before mutation on a gateway-mode guard.
The new SQL acceptance uses transactional synthetic historical snapshots and a
human hold; production user content is never rewritten merely to pass preflight.

Preparation SQL acceptance actually executed in CI 47503124703 at ee6be675:
receipt b30630d99a8d14ed4586b2b6185ea5e14762988b318a93f003a32e8e22495429,
ACL 8b483166fb30c05f742a51da6afae44dd92727f15f1c347cf912c3573676bfb0,
schema 691fec3d5a4808e74b3722be298db760aabeabcf2d12c26979b2ddf2e01a83a6.
The SQL execution passed; the job initially failed only because its generated
release evidence had not yet been attached. It is not a production execution.

Actual preparation deployment 47505187795 SUCCESS from Main b391c23b6ea1b08f902cbbde42cbd730645b3275,
exact PRODUCT certification 47504418655 / Main risk 47504399949 SUCCESS.
Manifest d8a9b848a6e5f5428b0400ec1bb3662cb8978bf424ffd89cef1d2efafb5c8b1b;
independently reproduced audit a983cdefdc08075697b2c878d0d7f4c5262642a4a492e4b8645544ece1ef28ac.
All ten live SQL bodies match the sealed source byte for byte; all 32 actual
Edge Function versions, gateway modes and bundle hashes remain unchanged.
796 registry items retain the identical hash/lifecycle digest; 997 decision
events remain unchanged. The two private helpers are denied to anon and
ordinary authenticated clients. Security advisors remain 7/7 with no additions.
A read-only projection of current standard media addresses found no unexplained
collector refreshes; the immutable cutover still contains its separate narrow
legacy Review binding and transactional all-snapshot guard. Three protected
buckets are still public. No provider/Decision tests or production fixtures ran.

The active scope now proposes only the original cutover migration and its two
Safety Functions, backed by the actual preparation receipt. It is NOT an
applied-cutover receipt. Storage signing-key revocation, CDN purge and physical
device/authenticated acceptance remain open; whole-chain Beta acceptance is false.

### Actual protected-media cutover (technical delivery complete; acceptance open)

Production 47507010791 SUCCESS from Main 7a133fd3a804e98bf7dd02e637a17786be86439b;
PRODUCT certificate 47506264805 and Main risk 47506249097 SUCCESS.
Manifest eab453f7eec0f12399aa330deb94904d1e2546ca083beae7e74f4f0bc0a42405;
independent audit 4c852d3900ea6c03057bdb7db91190c7ca60ecbc8c555ab6ad9f73d896adf3de.
Exactly the original migration 20261205063250 applied; Booking remains 0/4 and
Auth unchanged. All 23 live SQL bodies and 16 deployed Edge file instances
(9 unique files) match the certified source byte for byte. Of all 32 live
Functions, only Safety evaluate154/JWTtrue and image-worker143/JWTfalse changed.
Decision310/Diagnostic106/Mail144/Media1/Text142 remain unchanged.
All four protected buckets are private. The 796 registry hash/lifecycle digest
and the count of 997 decision events are unchanged; all four tested source
types have complete registry coverage. No new security-advisor findings.
Existing compatible Admin8306390751 and iOS delivery remain source-compatible;
no additional client publication or model/adapter/prompt/training change occurred.

The first CDN purge request was rejected without mutation for an unnecessary
Content-Type on an empty DELETE. The corrected documented request returned200
for all four buckets. Afterward the previously cached raw-public canary returned
400 while the protected gateway returned200 with exactly the original image
SHA256 and no-store; private grant and both Safety endpoints denied anonymous
requests401. No production fixtures, Decisions, provider tests or Learning
writes were created.

**Acceptance remains open.** An unexpired legacy signed canary still returns200.
Storage URL-signing keys have NOT been rotated/revoked. Rotation alone is not
revocation; the previous Storage key must be revoked, followed by another CDN
purge and a new denial probe. Browser caches/past downloads are not claimed
revoked. Native Mac remains locked; authorized GitHub-to-Supabase browser flow
reached a GitHub login form, not an authenticated Dashboard. No password/session
was extracted or fabricated. Authenticated physical-device acceptance and the
controlled review of historical failed moderation jobs remain open. Automatic
policy stays shadow; no bulk enforcement or automatic provider replay occurred.
Whole-chain Beta acceptance is therefore false despite successful technical
cutover. The actual receipt is supabase.moderationMediaCutoverRelease; SQL scope
is archived and ordinary code-only authority restored with actual new Safety
fingerprints. All earlier receipts and the global baseline are preserved.

## Direct Review abuse before publication

The versioned `direct-personal-abuse-v1` rule holds unequivocal direct personal
insults synchronously in the existing source registration transaction. It does
not activate the global shadow AI policy. The exact reported example, common
normalization/obfuscation, and edits are covered by the isolated SQL acceptance.
Ordinary negative experience reports and reported/quoted insults are not
automatically hidden by this narrow rule. This is bounded detection, not a
guarantee of catching every formulation.

A held Review and its linked Moment obey the existing visibility controls. The
case enters the Admin human queue with a snapshot-bound signal and provisional
reason; no automatic account sanction is imposed. Workers cannot release the
hold, including after a clean author edit. A database case-update guard also
preserves the human queue against an immediate image endpoint's preparatory
`evaluating` write. Snapshot registration suppresses an additional provider pass
for held Reviews. A human can approve or remove the
current snapshot; the existing notice/appeal path remains authoritative.

The existing owner-only Safety Center action list also includes provisional
holds, labeled as in review rather than decided; appeals remain available after
a human decision. The author-only `safety_review_publication_status_v1` RPC exposes status and a
public reason, never another author's private content. Mobile and Web confirm
publication only after a confirmed published result. A saved but held Review
explains the automatic flag and human review. An unavailable status read says
saved/visibility unconfirmed and does not invite another submission.

Acceptance: `supabase/tests/review_direct_abuse_prepublication_v1.sql`, shared
publication tests, Admin moderation-case browser journey, and the Product
mobile journey's published/held/status-unavailable cases. No production UGC
fixtures or external provider calls are required. Publish exact SQL then the
certified clients, preserving other releases and deferred Booking migrations.

## Actual direct Review abuse publication (2026-12-05)

PR #888 passed Risk 47514712615. Canonical Main
`8a1115d77833366de37b04fde9455f5b502f007d` passed Main Risk 47515484183
and PRODUCT certification 47515509085. Production 47516360370 succeeded;
manifest `80e10b335e454bee21ca8655cfab63dabe3705aebed9e5d249a1f3bb30b02ed7`,
independently reproduced audit
`7e8a4b314872b2bf2013d2a4c3f318a99995e7ca5fd9081f1e6afea8c1ff0d89`.
Exactly migration 20261205104551 applied; zero Functions/Auth/Booking changes.
All nine installed SQL bodies match the tested migration; both triggers are
enabled. Original phrase and direct vocative detect true; ordinary criticism
and reported abuse detect false in read-only production calls. Global policy
stays shadow. All 32 Edge identities remain unchanged, including Decision311,
Diagnostic107, Safety154/143/Text142, Media1 and Mail144. Context-v8 remains15s.

Certified iOS runtime1.1.2 update `01a2460b-d811-7215-965b-0ae9129ff2ba`,
group `73310225-1045-4837-8e0b-e9fb85e982e7`, is published. Its public
Production manifest, 51 non-launch asset identities and actual served Hermes
bytes match the Main IOS_OTA artifact (certification47515484183, manifest
`9520b9a9fbb657ac8e715d0d06a56f7cc9f82412cfa2317c28a4119104f38e95`).
The independent downloader uses the SDK's multipart extension asset headers;
these short-lived credentials are never committed or printed. Anonymous status
RPC returns401. No production UGC fixtures or provider test calls were created.

The existing Admin human queue accepts held cases without a frontend upgrade.
Vercel rejected both Main frontend deployments at its existing daily limit.
The new Admin banner/list label and Web publication confirmation are therefore
implemented/tested but not yet publicly delivered. No paid upgrade was made.
Physical-device/authenticated production submission acceptance and whole-chain
beta acceptance remain open. The actual SQL receipt is
`supabase.reviewAbusePrepublicationRelease`; completed SQL authority is archived
and the normal code-only scope restored. Historical receipts and the prior iOS
update remain preserved.
