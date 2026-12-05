# Global NukNuk serving

The Founder requested on 2026-12-01 that every Backyrd consumer uses NukNuk,
including dialogue, and that Luna is removed from active Decision paths. Training
remains paused. The consumer route and Admin diagnostic now instantiate NukNuk
r12 directly; there is no actor cohort selector, OpenAI-key dependency or alternate
provider fallback. Existing semantic contract/type names are retained for wire
compatibility; they do not select an external model. Internal preview and local
full-chain diagnostics use NukNuk as well. Unrelated safety/spot-authoring providers
and their shared credentials are outside this change.

## Capacity and deadlines

The authenticated Mac gateway has one active inference and one FIFO waiting slot.
Waiting is bounded to 12 seconds; the overall gateway request budget is 25 seconds.
This permits two overlapping ordinary requests to finish without concurrent access
to the shared hybrid KV/APC state. It does not increase GPU throughput. Queue-full
or expired admission returns HTTP 429, fixed code MODEL_BUSY and Retry-After: 2.
Consumer transport preserves this as DECISION_NUKNUK_BUSY; updated clients show
an availability message rather than asking users to reformulate their wish.
Older clients retain their generic unavailable recovery path. No hidden retries.
Routing also stops on availability errors. Network/HTTP failures or invalid
provider envelopes during an atomic update remain unavailable responses; they
are never relabeled as an unclear user request.

Disconnected waiting clients are removed; upstream work receives an abort signal.
The native generator checks client disconnect and its remaining time budget at
iteration boundaries and clears cache state after an interrupted generation.
The gateway passes its remaining budget, capped by the existing 27-second native
limit. A blocked generation can still exceed an iteration deadline; native health
then becomes degraded after a two-second grace period so the existing supervisor
can recover it. Health reports busy/age/counters without request text or identities.
The Edge budget remains 30 seconds and Mobile transport remains 33 seconds.

Resource protection remains fail closed: same pressure, disk, footprint, swap,
single-model and independent-heartbeat limits. Optional top-memory attribution
cannot itself stop an otherwise verified safe worker. Failures of critical probes
still stop it and now record the probe name and exception class without raw command
output. The operational monitor/journal failure is not claimed to have a proven
historical root cause.

## Dialogue and observability

R12 dialogue updates use the existing cited atomic change protocol. Unchanged
facts survive. A replacement cannot switch a fact to a different semantic family
or delete it without a same-family representation; uncertain updates fail closed.
A closed set of unambiguous short answers (vegan for one meal, indoor/outdoor for
one activity) can update that one criterion directly, retaining location, date,
phase and unrelated facts. Multi-activity, conditional or ambiguous updates stay
on the structured model path. New plans/off-topic answers keep the existing
NukNuk route classifier. There is no Luna fallback.

The native configuration must include the current R12 atomic schema as well as
its full-request and dialogue-route schemas before publishing the global handler.
All schemas remain strict; IDs in atomic updates are bound to the prior facts.
Reference-clock arithmetic stays in the backend.

Atomic prompts retain the exact frozen prefix and reference, plus visit-time and
atomic-update rules. They omit redundant first-search examples: the first real
budget-dialogue acceptance request otherwise reached 4,983 tokens and was
correctly rejected by the 4,800-token input bound. The shortened request has
3,324 tokens with the same 1,952-token prefix hash. Neither the context limit nor
the model/cache budget was raised. Initial-request understanding remains a
separate R14 quality limitation and must not be inferred from protocol acceptance.

Native generation and gateway queue timing are carried separately. model_ms is
zero for a no-model request and null if generation timing is unavailable; it no
longer includes the concurrently awaited context prefetch. Stage timers continue
to measure that work. Ordinary users cannot obtain the special personal diagnostic
trace; its existing configured-user authorization remains separate from routing.

## Release and rollback

Publish through a reviewed Main PR, exact PRODUCT artifact certification and the
existing two-function deployment pipeline. Prepare a new immutable native operation
directory from Main, retaining the R14 adapter hash and old operation directory.
Recheck at least 45 GiB disk reserve, model identity, native readiness, authenticated
public requests, overlapping requests, cancellation and dialogue retention. Use
an independent rollback watcher while switching the managed service. Never remove
the model lock to manufacture apparent parallelism.

Launchd removal is asynchronous. After bootout, wait for the old registration
and all three owned listener ports (4040, 8088, 8092) to disappear before bootstrap.
Bound both waits; rollback must also confirm registration and the old operation's
ready identity. A transient old health response alone is not proof of restoration.

After successful acceptance, align the provider setting to nuknuk and search
profile to r12. All authenticated consumer accounts then use the same NukNuk path;
keys and cohorts are not sent to the model. No SQL migration, training allocation
or model-weight change is required. Client copy updates require a separately
certified OTA for the installed runtime; backend routing is independent of OTA.
For a native failure, restore the previous pinned R14 operation if necessary;
an unsupported newer dialogue must remain explicitly unavailable. For a critical
backend failure use the existing AI-understanding emergency-OFF and retain the
NukNuk-only routes while preparing a certified repair. Do not restore an older
Luna-capable backend as an automatic fallback. The Founder explicitly requested
NukNuk for every consumer, including dialogue.

Verified delivery and remaining beta limits are recorded in
[the 2026-12-01 release receipt](releases/NUKNUK_GLOBAL_SERVING_2026_12_01.json).
The bounded queue is not a sustained-load SLA. Earlier intermittent Linux
first-impression test failures remain a separate observability investigation;
their cause is not claimed fixed by this serving release. Initial R14 semantic
mistakes are likewise distinct from transport/protocol acceptance. No physical
iPhone or authenticated Production consumer search was used for this verification.

The 17 Founder-approved old, closed temporary Git packs were removed using the
frozen file/inode/size plan. Git references were unchanged; disk reserve rose
from about 34.1 to 53.2 GiB. Current/new packs and active Git processes were left
alone. A shared development volume remains a capacity risk; monitor reserve and
Git maintenance growth before expanding the beta.

## Short App-switch result recovery — 2026-12-05

The completed-result release is actually applied from Main `c11344a11be6200c8cdca1698524cb4c7a7b1a2e`:
Decision 312 and Diagnostic 108, plus the service-only result-read RPC. The
canonical backend receipt is `supabase.decisionCompletedResultRelease` in
`delivery/production-state.json`; the preceding Review/Safety/Storage receipts
remain intact. Original account/payload/release seals, current consent and hard
visibility, unchanged World/event sources and original learning completion are
checked before the original result is returned. Recovery performs no model,
context-evaluation or learning write. R14 and its serving configuration are
unchanged. The RPC has a 3 s budget; the existing context-v8 budget remains 15 s.

Production iOS 1.1.2 update `01a24637-f212-7c32-8a4e-d63bbc0ec5ee` is publicly
verified against its certified artifact, including all 51 non-launch assets and
the actual Hermes bytes. The preceding full Review OTA receipt is archived as
`mobile.completedReviewAbusePrepublicationIosRelease`. The active SQL/additive
scopes are archived and the normal Decision-only code scope is restored; this
receipt step does not deploy again. Existing daily media backup 47510451030 was
used under the unchanged 24-hour workflow check; no new data export was started.

Physical-device acceptance remains open: install the new update, issue the
coffee request, briefly switch Apps, and verify that the original result appears
after returning. Saved server matches alone do not pass this check. Force-quit,
process death and extended background execution are not promised. The earlier
failed device attempts remain failures in the incident record.

## Standalone coffee selection — 2026-12-05

The targeted coffee-selection release is actually applied from Main
`17c1e2b77797f0acaa0dd186eca755e1bcfcf591`: Decision 313 and Diagnostic 109,
ranking policy v10 / evaluation release v17. The actual backend receipt is
`supabase.coffeeVisitSelectionRelease` in `delivery/production-state.json`.
Two Functions changed; the other 30 Functions, SQL, Auth, Booking, NukNuk R14,
the result-read RPC and the existing iOS OTA remain unchanged.

If a standalone coffee visit has eligible independent café experiences, its
result window contains those experiences instead of being padded with incidental
restaurant coffee. Every hard condition, opening/admission rule and offer proof
still runs first. Explicit restaurants, meal alternatives and non-food mixed
visits keep their own purpose. When no independent café qualifies, existing
eligible alternatives are retained. The internal selection context is not a
public uncertainty. No venue-name list or personal-preference rewrite is used.

A controlled comparison with the four actual canonical profiles and saved time
returns Acero/Kaphi instead of Acero/Kaphi/Basso/Gifthüttli. This uses a neutral
isolated test projection, not the real personal projection or the full city
catalog. The unchanged published Mobile contract accepts the response. No model
call, new OTA or production fixture was used for verification; a new user search
remains the physical acceptance step. To revert, prepare a reviewed code-only
policy change while retaining the completed App-switch recovery and actual
SQL receipts; do not redeploy an obsolete SQL-bearing artifact as a shortcut.
