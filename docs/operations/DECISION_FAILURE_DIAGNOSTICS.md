# Decision failure diagnosis and recovery

Class: DATABASE_PR + PRODUCT_RELEASE. Surfaces: the canonical NukNuk provider/Decision HTTP boundary, service-only operations activity and Admin diagnosis, Mobile contract/transport, and Web proxy/presentation.

The 2026-12-02 08:21 Zurich coffee request failed at INTERPRETATION before retrieval. The original raw answer and validator error were not retained. Its individual underlying cause remains unknown; a later synthetic/model probe is not a replay and cannot establish that cause. This change makes future failures diagnosable; it is not a model-training or understanding-quality claim.

## Failure ownership

The provider preserves the first observed cause as a fixed machine reason: transport/HTTP, missing/oversize/invalid body, model identity/refusal/truncation, JSON/schema/contract rejection, source/meaning guard, or unsupported capability. Meaning-role rejection retains the specific issue code instead of only the former aggregate message. Schema paths are retained only if every segment is from the fixed technical field vocabulary; unknown model-supplied field names and values are discarded. Unknown exceptions are explicitly unknown, never serialized or guessed.

Public error codes distinguish `DECISION_NUKNUK_OUTPUT_INVALID` and `DECISION_NUKNUK_MEANING_INVALID` (502), unsupported capability (422), busy (429), timeout (504), and unavailable (503). Valid clarification/new-plan/off-topic control paths remain distinct. The historical `DECISION_NUKNUK_UNRESOLVED` is accepted by new clients as an unclassified processing failure, not evidence that the user's wording is deficient. Validation is not relaxed; rejected meanings never reach candidate search.

Each technical execution has an independent server-generated support UUID shared by timing/failure logs and the public error reference. It is not the actor, Product request or idempotency identifier. The reference and bounded public error/status survive the existing Mobile error report. Internal reasons, profile and configured model/weights identity do not enter the public error. The model name is compared with the provider response; the stored weights hash is configured identity, not a fresh weights attestation.

## Operations and privacy

The additive nullable `failure_diagnostic` column extends the existing activity table and its existing service-only overview RPC. It has bounded keys/types; the writer additionally allowlists literal reason codes and strips all exception messages, paths outside the schema vocabulary, prompts, raw responses, endpoint URLs, tokens and unknown fields. There is no new account linkage or training write. RLS/grants and Admin authorization stay unchanged. Existing seven-day row retention also removes these diagnostics. Historical nulls remain unknown; no guessed backfill occurs.

Admin Activity shows category, exact fixed reason, safe schema location when available, HTTP status, support reference and configured model/profile/weights. Direct authorized Admin test failures return the same safe envelope with the failing stage, remain failed tests, and are included in the explicit diagnostic download. Unauthorized callers cannot retrieve it. Provider health checks remain separate from understanding or recommendation success.

## User recovery

Mobile and Web map recognized codes to shared German copy. Broken interpretation uses “Da hat sich NukNuk kurz verheddert. Probieren wir’s noch einmal?” and a manual “Noch einmal versuchen”. Busy, timeout, outage and local connectivity have separate messages. An unsupported condition offers “Wunsch anpassen” rather than repeating an unexecutable request. Only the existing validated clarification path asks for missing details. Empty search results retain their existing separate presentation. The loading cancel action stays pinned above the composer so a long wish or a small viewport cannot hide it. Independent discovery suggestions remain explicitly independent, with no fabricated match, learning event, automatic retry, or alternate AI provider.

## Validation and rollout

Tests use isolated synthetic transport/meanings: the reported coffee wording and natural variants with a valid bounded morning handoff, injected transport/body/envelope/JSON/contract/semantic/capability failures, HTTP-to-activity and client propagation, privacy scrubbing, Admin allow/deny, safe recovery actions, and SQL shape/authorization checks. They do not measure live R14 accuracy or establish the original response. The existing exported-app journey injects a 502 for the exact question, checks charming copy/reference/no automatic resend, then verifies manual retry through the same wish.

The implementation initially deferred this migration from code-only delivery. The explicitly authorized release now binds its exact hash through the existing isolated activity-release path, both authenticated Decision functions, the unchanged four Booking exclusions, and verified backup/restore evidence. The manual exact-Main workflow applies the migration before deploying the two bound functions; Auth, model identity and other functions stay outside this scope.

Deploy the forward migration before new activity writers, then Consumer/Admin Edge and Admin UI, and release the certified Mobile/Web clients. The optional diagnostics field preserves old rows/writers/readers; new clients also understand old unresolved responses. The implementation PR itself performed no Production changes. The subsequent explicit release request authorizes the manually bound migration, Function deployment and certified OTA; it does not authorize a model switch. Preserve unrelated pending migrations and use the existing exact-Main release process. On a defect, revert code via a normal Main release and leave the nullable additive column/retention intact; do not drop recorded diagnostics or restore Production as a convenience.
