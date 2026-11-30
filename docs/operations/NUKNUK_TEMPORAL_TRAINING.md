# NukNuk R11 temporal training

R11 is an experimental candidate profile. R10 remains the live model until a separately reviewed rollout. No historical test is relabelled as training, and no production feedback enters this synthetic package.

The model identifies the visit-time intent and copies its exact source fragment into a `time.original` CONTEXT fact. A separate `timeIntents` entry binds its fact ID to a typed operation. A quote alone is never elevated into a required visit time. The resolver verifies source boundaries, intent/fragment agreement, scope, conflicting dates and identifiers, and computes calendar fields from the canonical reference in Europe/Zurich. Unsupported or ambiguous expressions fail closed. Existing canonical validation still applies.

Minutes are elapsed durations across DST. Calendar days and strictly future weekdays use local dates; the same weekday means seven days ahead. A month next year means the complete month, including leap-year bounds. No clock value is generated for a date-only request. Duration budgets are not start delays, and negated delays do not override an explicit now request.

The authored package contains 384 TRAIN, 96 DEV and 144 TEST examples in distinct wording/scenario groups. TRAIN adds 128 previously admitted non-temporal TRAIN replay cases. The synthetic Swiss spellings have assistant review, not independent native-speaker gold. A Python datetime/zoneinfo oracle independently checks arithmetic; negative duration cases check that no calendar time is invented. Native tokenizer/LLGuidance acceptance, including EOS and exact schema property ordering, is mandatory. TEST stays outside the GPU bundle.

The 9B represented-base trainer and owned-Pod controller are imported from the hash-verified R10 campaign runtime and extended with a distinct R11 recipe, lineage admission and prepaid scope. The original represented base and historical Mac anchor are checked before loading all 64 exact R10 adapter factors. A new optimizer trains only the adapter; base weights and live artifacts remain unchanged. One epoch, 512 examples, 128 updates, checkpoints 64 and 128. No test-based checkpoint selection.

Before allocation, read the actual prepaid balance and current GPU quote. This run reserves USD 2 and has a USD 5 run-debit cap, including a cleanup allowance. The independent local guard, provider-injected own-Pod guard, heartbeat deadline and exact owned-Pod deletion remain mandatory. Never restart an ambiguous allocation or spend on another attempt without accounting for the first.

Before Mac inference, freeze the candidate selection and test inputs, verify adapter/config hashes and respect the single-model resource guard. A temporary live-service pause requires authorization and automatic restoration of the existing R10 service. Record raw model output, resolved calendar output, canonical acceptance, understanding, normal/dialect/negative controls, latency and operational cleanup separately. Passing the calendar oracle is not a model-understanding score.

The matched Mac benchmark freezes 144 new temporal cases and 20 known regression controls before candidate inference. Controls retain the user's semantic review rules: group-wide dietary coverage is sufficient, incidental context is not a new constraint, and a missing date may default to today. Canonical acceptance alone is not semantic success for these controls. Report them separately from the fresh temporal set.

Operational commands (local paths are supplied explicitly):

```sh
node scripts/decision-diagnostics/nuknuk-temporal-evaluate.mjs freeze PACKAGE PREVIOUS_PAYLOAD EVALUATION
python3 -B scripts/decision-diagnostics/nuknuk-temporal-http-evaluate.py --root EVALUATION --kind r10
python3 -B scripts/decision-diagnostics/nuknuk-temporal-mac-test.py prepare --root CANDIDATE --operation OPERATION --checkpoint CHECKPOINT_128 --evaluation EVALUATION
python3 -B scripts/decision-diagnostics/nuknuk-temporal-mac-test.py run --root CANDIDATE
node scripts/decision-diagnostics/nuknuk-temporal-evaluate.mjs score EVALUATION RESPONSES r11
```

Candidate preparation requires a fully secured checkpoint 128, confirmed GPU deletion, the complete R10 baseline and the unchanged original Mac base. Its serving copy changes only model alias and pinned adapter hash, uses the same single-model guard and static cache, and has no public gateway. The approved test pause is bounded to 40 minutes: inference gets at most 35 minutes including startup; an independent process begins restoration by minute 36 or immediately on controller death. Restoration checks the unchanged LaunchAgent, exact R10 health identity and the gateway's authentication rejection before reporting success. A timeout yields an incomplete test report, never a fabricated pass or permanent model activation.

CPU checks for this operational boundary:

```sh
node --test scripts/decision-diagnostics/nuknuk-temporal-evaluate.test.mjs
python3 -B -m unittest discover -s scripts/decision-diagnostics -p test_nuknuk_temporal_mac_test.py
```
