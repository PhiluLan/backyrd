# R14 native model activation

The Founder selected corrected R14 checkpoint160 for the live App on 2026-12-01
and requested a pause in training afterward. This choice authorizes activation
with the measured limitations; it does not claim every regression was repaired.

Model alias: `nuknuk-9b-r14`. MLX adapter:
`b585b6cf18d6b6fdad63838ded18336d0c9dcacb52ab89e689b153c163db9edb`;
HF adapter: `1da303dd31ee840abd1a14030151c8b62b1f31c03a312743f3e48046e68c1189`.
The closed R13 parent and corrected training/resource receipts were verified.
The adapter configuration remains
`b31013cd9d43e92b94b6c23f8459f64cdd8de87eeeaa6eb2e813e8cd5590f68a`.

The existing `r12` search protocol, static prefix, decoder/resource limits,
endpoint, authentication, cohort routing and Luna dialogue fallback remain the
release contract. Native server and authenticated gateway must agree on the
explicit model alias and exact adapter identity. Failed R15 is not admitted.
No backend source, SQL, Auth, OTA or application UI change is required for this
weight switch. The current deployed backend already supports the r12 contract.
Only model alias and weights-hash runtime settings change; all other secret
digests must remain unchanged. No secret values enter Git or reports.

Prepare from canonical Main after this PR merges. Copy the exact selected adapter,
validate configuration and source hashes, preserve the original R13 LaunchAgent,
and arm an independent rollback watcher before stopping the existing service.
Require local identity, authenticated public structured-meaning smoke, and remote
runtime-setting readback before marking activation accepted. On failure restore
R13 service plus its two identity settings. Record the immutable Main SHA and
activation evidence in the release receipt. Existing R13 remains the rollback.

Measured limitations: in the earlier paired 116-case R13/R14 diagnostic R14 passed
98 versus91, with10 improvements and3 regressions. In the different R14/R15 cohort,
R14 passed83 versus81. These percentages cannot be compared across cohorts.
Remaining issues include dialect/time interpretation and output mapping; this
release does not claim general dialect mastery. Public-provider verification is
separate from an authenticated consumer-device App search-chain test.

Training is paused by Founder instruction. Do not allocate another training Pod
or launch another experiment until the Founder resumes training explicitly.

## Verified activation

Status: **ACTIVE**, 2026-12-01 13:20 UTC.
Canonical native source: `5e06456aa5acc56b6de1421d79041aa6060b4abe`, [PR835](https://github.com/PhiluLan/backyrd/pull/835);
CI risk gate and Product artifact certification: run46652908462, PASS.

The authenticated public coffee/Bern probe passed in 7.77 seconds.
A second public request through the production provider boundary correctly
resolved Zug and90minutes from the current reference, in 9.13 seconds with exactly one
model call. Independent readback confirmed the R14 model/hash, managed LaunchAgent
and r12 profile. Exactly two runtime-setting digests changed; the other44 remained
unchanged. The existing NukNuk personal cohort and Luna dialogue fallback remain
in force. No authenticated consumer-device or complete recommendation-chain
verification is claimed by these provider probes.

The first start was rejected by the unchanged30-GiB disk reserve guard. The
independent rollback restored and verified R13. After checking for inactive builds,
only reproducible Xcode intermediate files were removed; source, final build
products, data and models were retained. The second start passed with more than
32GiB free. No resource threshold was weakened. R13 remains an available rollback.

Training is now **PAUSED_BY_FOUNDER**. No owned training job is running and no
new training allocation is authorized until explicit resumption. The operational
control and full private activation receipts are under `.local/operations/` and
`.local/r14-release-preparation/`; credentials and raw traces remain outside Git.

## Availability incident after activation — 2026-12-01

The App reported an unreachable model after activation. Investigation found the
local model port closed and repeated `DISK_RESERVE_BELOW_30_GIB` startup failures.
The initially recovered reserve of roughly 32 GiB had fallen below the unchanged
30-GiB runtime floor. The earlier successful probes did not establish a durable
storage margin; no conclusion about R14 understanding follows from this outage.

The repair removed only the reproducible npm download cache `_cacache` after
checking for active package installers. Installed dependencies, projects, model
weights, training evidence and build products were preserved. Available space
increased from roughly 30 GiB to 48.4 GiB. No resource threshold, model, protocol,
credential, audience, backend setting or training state was changed.

The same managed R14 service was cleanly restarted. Its exact selected adapter
and unchanged LaunchAgent were confirmed. Remote model/profile/weights, endpoint
and gateway key were matched by digest without exposing values. An authenticated
public request through the production provider boundary then resolved Zug and
90 minutes from the current reference correctly in 9.11 seconds with one model
call. This verifies the model connection, not a consumer-device App interaction.

For future host releases, require at least **45 GiB available before restart**
and recheck storage after model warmup and public verification. The runtime's
30-GiB protection remains unchanged. Resolve storage pressure through inactive,
reproducible caches rather than repeatedly freeing only enough to cross the floor.
Private evidence is under `.local/r14-release-preparation/availability-repair/`.
Training remains paused until the Founder explicitly resumes it.

## Bounded simple-meal interpretation

The 2026-12-01 Basel dinner diagnostic reproduced two separate faults: duplicate
fact identifiers rejected before retrieval, and semantically accepted outputs
which omitted evening or invented a mandatory drink. Renaming identifiers alone
is not a valid repair. The original failing consumer payload was not retained;
these findings come from controlled model reproductions.

The existing deterministic simple-search path now also accepts a closed meal
sentence grammar: optional `lecker`, `essen`/`essen gehen`, optional
`heute`/`morgen`/`übermorgen` with optional `Abend`, and an optional destination
from the existing Basel discovery municipality catalog. The meal, destination
and time blocks may occur in either order; capitalization is immaterial. Every
word must match. Other cities, dietary requirements, company, budgets, negations,
conditions, multiple activities and additional time details use the ordinary
model path. This is bounded software interpretation, not improved R14 weights.

Relative dates use the shared Europe/Zurich calendar implementation. `Abend`
becomes a required `time.day_phase=EVENING`, without inventing an exact start
clock. `lecker` is a preference; no drink requirement is created. The generated
meaning passes the existing contract, unique-ID/reference checks and a full
criterion equality check before retrieval. No untrusted model facts are deleted
or renamed. A non-matching sentence is never partially consumed.

This path is enabled for the existing personal r12 cohort under the existing
`BACKYRD_NUKNUK_FAST_SIMPLE_SEARCH` switch (explicit `false` disables it). No cohort,
authentication, model, prompt, decoder, database or training configuration changes.
An empty mood array is absence of a constraint; nonempty explicit criteria,
dialogue, alternatives and prior/rejected candidates retain the ordinary path.
The regression suite covers both reported orders/case variants, local midnight,
year/DST boundaries, negative controls, and the authenticated HTTP-handler route
against synthetic dinner, lunch-only and drinks-only venues. This fixture test
is not a claim of a consumer-device production test.
