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

## Experiment receipt — 2026-11-30

**R11 did not pass the promotion gate. R10 remains live.** The complete paired Mac test finished, and the original R10 LaunchAgent, exact adapter identity, local authenticated gateway and public tunnel were verified after automatic restoration. The authorized interruption lasted 1,833.92 seconds (30 minutes 34 seconds), below the approved 40 minutes. No permanent model/configuration switch, production feedback import or App Decision was performed by this benchmark.

Training used the frozen 384 new TRAIN examples plus 128 previous TRAIN replay examples, one epoch and 128 updates. The selected checkpoint was 128 before TEST inference. All 64 adapter factors changed, were finite and exactly transposed between the HF and MLX exports; the original represented base and adapter configuration remained pinned. GPU training itself took 1,328.77 seconds. The owned Pod was deleted before the Mac candidate loaded; the nine pre-existing stopped Pods remained untouched, with no active spend or persistent volumes.

- Training source commit: `ae3cd4a2e3e716673c571de9ce85d29d88b6dcb3`.
- R10 adapter: `8ce019ee73a672fb138b147601fbf4cc481132963cc18527a449978e4fd9a53f`.
- R11 checkpoint 128 adapter: `f9a217738a4613692cb54a5f51f69408ecd97ee065c577579ad05163b99b23ab`.
- Comparison: R10 with its existing profile versus R11 with the new prompt/schema and deterministic temporal resolver. This does **not** isolate the adapter's causal contribution.
- Inputs: 144 fresh synthetic temporal TEST cases plus 20 known regression controls, each answered once per model on the same Mac, base, resource guard, cache policy and 5,120-token context limit. Every model returned HTTP 200 for all 164 requests. HTTP success is separate from semantic/canonical acceptance.

| New temporal family | R10 | R11 + resolver |
| --- | ---: | ---: |
| Now | 20/20 | 13/20 |
| Next weekday | 11/20 | 16/20 |
| Add 90 minutes | 13/20 | 13/20 |
| Add 120 minutes | 6/20 | 13/20 |
| Today / tomorrow / day after tomorrow | 20/20 | 20/20 |
| Month next year | 8/20 | 19/20 |
| Duration budget, not start delay | 10/12 | 0/12 |
| Negated delay, explicit now | 12/12 | 6/12 |
| **Total** | **100/144 (69.44%)** | **100/144 (69.44%)** |

There were 25 paired improvements and 25 paired regressions. This is a new, targeted temporal test rate; it is not a recalculation of historical overall understanding scores. R11's 44 failures were all temporal validation rejections: 11 unsupported selected fragments, 11 missing/exact-source binding failures, four typed intent/source mismatches and 18 references to an ineligible fact family. The 100 admitted temporal responses all passed the frozen city/goal/calendar checks. Rejected responses still count as failures; the gates were not weakened to turn them into passes.

Observed examples distinguish the causes:

- `r11-test-now-2`: request contains `Termin: jetzt.`; the model selects that entire exact fragment. NOW is correct, but the narrow parser accepts only the bare supported phrase. This is a formatting/contract boundary failure, not proof that the word "jetzt" was misunderstood.
- `r11-test-plus-90-1`: source says `i 90 Minute`; the model writes `in 90 Minuten`. The 90-minute intent is correct, but the promised verbatim source quotation is absent.
- `r11-test-next-weekday-1`: `Zischtig` is quoted correctly but mapped to ISO weekday 1 rather than 2. This is a genuine semantic parameter error.
- `r11-test-duration-not-delay-0`: the raw duration budget is correct, but an extra MINUTES_FROM_NOW entry incorrectly references the coffee fact. The typed interface is not learned reliably for this negative family.
- `r11-test-negated-delay-1`: Zürich becomes Winterthur, and the new intent references a concrete clock fact instead of a source marker. This includes a real location regression as well as an interface failure.

The pre-existing user rule allowing today's date when no date is given was initially implemented incompletely for pure duration cases. The evaluator was corrected equally for both models before inspecting R11 duration responses; a positive/negative regression test was added. R10 remained 100/144 after the correction. Input requests, targets, candidate selection and model weights were unchanged. The implementation receipt records both evaluator hashes and this correction; this is not described as an entirely untouched scoring implementation.

The 20 known controls were also reviewed semantically using the user's relevance rules. R10: 19 understood, 19 canonical executable, 18 both. Its group/age failure is `fresh-r4-042`; its separately unsupported chess-registration outcome is `fresh-r4-015`. R11: 20 canonical executable, but only 18 clear semantic passes, one clear failure and one review case. `fresh-r4-049` loses Willisau and invents REQUIRED outdoor despite retaining step-free access. In `fresh-r4-042`, the total five people is correct, but three adults/two children and age nine are not clearly retained; keep this open for product review rather than declaring a confirmed pass or treating it as R10's different 4+9-children error. The remaining controls retain the primary intent under the user's rules, including flexible vegan assignment and irrelevant child relationship/gender. These controls are known regression checks, not independent new quality gold.

| Native localhost HTTP latency, 164 requests each | R10 | R11 |
| --- | ---: | ---: |
| Mean | 9.94 s | 10.24 s |
| Median | 9.56 s | 9.89 s |
| p95, nearest rank | 11.11 s | 12.61 s |

These are native model transport timings, excluding App retrieval/ranking/network and subsequent calendar resolution; they are not App end-to-end latency. R10's iterator was paused after completed case 86 for a separately authorized 196.75-second CTO test window, then resumed without restarting or replacing requests. That wait is outside recorded request latency. The ten separate chain tests were not imported as training labels or merged into this test denominator.

Actual prepaid balance was USD 20.9407965308 before allocation and USD 17.9797310226 at the final observation, a debit of **USD 2.9610655082**. The conservative runtime cost was USD 3.0017843984, below this run's USD 5 debit cap and with the USD 2 reserve intact. The earlier immediate post-deletion observation was USD 18.2402994726; use the later observation above for the report. No continuing GPU spend remains.

Validation: 813 core tests, six evaluator tests, nine CPU-only Mac restoration tests and the lineage/budget/controller/base tests passed. All 608 uploaded TRAIN/DEV surfaces passed the actual tokenizer/constrained-decoder audit; the independent calendar/duration oracle checked 624 authored cases. Those checks are not model-understanding scores. The operational test-code baseline passed CI run `46453815419` at commit `02ee3e167373e188cab77af0d87710987a998fd5`; the small evaluator correction is separately covered by its local regression test. Authored Swiss variants have assistant review, not independent native-speaker gold, and the clean temporal templates do not establish unrestricted dialect or complex multi-branch time understanding.

The diagnostic weakness is now concrete: the DEV loss check covered only the first 16 positive DEV rows (14 NOW, two weekday) and used teacher forcing. Its improvement from 0.56627 to 0.01144 did not test freely generated empty intent lists, fact references or contrast cases. Before another training run, require balanced freely generated DEV admission across all eight families; expand TRAIN with varied exact source spans, Swiss source copying, explicit empty intent lists for duration budgets, weekday parameters and non-temporal replay. Changes to permissible source-fragment formatting must be an explicit versioned contract decision with negative tests, not silent relabelling. Preserve this exposed TEST set as regression evidence and author a separate new holdout for the next claimed generalization result.

Local reproducibility receipts remain under the isolated training worktree's `.local/r11-temporal/`: `cloud-plan.json`, `cloud-attempt/state.json`, `checkpoint-admission.json`, `mac-evaluation/{cases,summary,r10-scores,r11-scores,r10-control-review,r11-control-review,implementation-freeze}.json`, the two raw response JSONL files, `mac-candidate/{plan,timing,restored}.json`, `public-restoration-check.json` and `account-final-observation.json`. Generated weights, raw outputs, billing data and secrets are not committed.

After integrating Main `6acf172a` (Librarian matching/ranking changes), all **819** integration core tests passed. Re-evaluating the archived responses with the integrated backend preserved every per-case grade for both models, including canonical state and city/goal/calendar checks. No additional model inference was required; the original experiment receipts remain intact.

## Mandatory quality policy for subsequent temporal candidates

`nuknuk.training-quality@1` is implemented in `scripts/decision-diagnostics/nuknuk-training-quality.mjs` and regression-tested in the Decision CI gate. A lower teacher-forced loss is never promotion evidence. The new evidence builder reads the completed native response/receipt files, verifies case/request/response bindings and recomputes semantic grades; it does not accept manually entered aggregate pass counts. A successful verdict establishes eligibility for review, never automatic deployment.

Before another paid run, freeze the failure hypothesis, TRAIN/DEV/TEST separation, replay scope, parent and evaluation policy. Subsequent symbolic-time preparation now rejects an incomplete DEV inventory before GPU allocation: all 96 DEV rows, all eight families, unique DEV identifiers and both German/Swiss variants are required. The symbolic worker's diagnostic loss covers all 96 rows; historical recipes retain their original diagnostic selection. This does not replace free generation. The complete DEV inference pack can be prepared without a GPU/model invocation:

```sh
node scripts/decision-diagnostics/nuknuk-temporal-evaluate.mjs freeze-dev PACKAGE DEV_EVALUATION
```

Collect and score actual freely generated baseline/candidate DEV responses before admitting a candidate to the final holdout. Selecting checkpoint/prompt/format is a DEV decision. Known TEST failures remain regression evidence; author and audit a separate holdout for the next generalization claim. New freezes start `holdoutStatus: UNVERIFIED`; record `FRESH_LOCKED` only after checking TRAIN/DEV, scenario groups and previously exposed tests, before inference. The quality builder preserves this status and never invents freshness for an old corpus.

Promotion requires complete free-generation DEV with no family regression and a net gain on fresh TEST; all eight TEST family totals must also avoid regression and include German and Swiss examples. The TEST gain must also pass a one-sided paired sign diagnostic (threshold 0.05) across declared scenario groups, rather than treating near variants as independent trials. This is evidence on a curated corpus, not a guarantee of unrestricted real-world improvement. Both transports must be complete and clean. Previously passed semantic controls cannot regress, open reviews block admission, and mean/p95 native latency must stay within the versioned 10% tolerance. Missing evidence fails closed. Canonical acceptance is not substituted for a semantic control review.

```sh
node scripts/decision-diagnostics/nuknuk-training-quality.mjs build DEV_EVALUATION TEST_EVALUATION new-evidence.json
node scripts/decision-diagnostics/nuknuk-training-quality.mjs assess new-evidence.json new-verdict.json
```

`build - TEST_EVALUATION ...` explicitly records missing DEV evidence for auditing a failed run; it cannot produce an eligible verdict. `assess` exits 0 for eligibility and 2 for a hold/rejection, writes an evidence-hash-bound verdict and refuses overwriting previous outputs. Changes to policy thresholds require a reviewed policy version, not adjusting flags after observing a failed TEST. This check is the required operational admission step for future temporal promotion; the current experimental workflow still has no automatic model-activation path.

The completed R11 run was replayed through this policy using only its saved responses. It is rejected for missing free-generation DEV, unverified future reuse of its exposed holdout, no net TEST gain, regressions in NOW/duration/negation, the new Willisau/outdoor control defect, the open group review and p95 degradation. Its historical scores and live R10 remain unchanged. No additional GPU run, Mac interruption or model inference was needed for this policy work.

## R12 targeted repair (prepared 2026-11-30)

R11 was rejected: 100/144 against R10 100/144, including duration and negation regressions. R12 starts from the unchanged selected R10 checkpoint128, never the rejected R11 adapter. No production activation is included.

R12 uses `nuknuk.visit-time-fact@1`: the model emits one ordinary `time.visit_intent` fact with a typed operation and semantic weekday/month enum; the existing deterministic calendar materializer computes dates and clocks. This deliberately removes R11's second generated list of foreign keys and exact source quotations. The model remains responsible for distinguishing visit time from context, duration and negation. This contract change requires separate R10-weight/new-profile DEV measurement; it is not evidence that training alone improved understanding. Existing R10/R11 profiles remain available and unchanged by opt-in selection.

The synthetic package contains 568 new TRAIN examples plus 128 previously audited non-temporal TRAIN replays, 128 DEV examples and 144 previously unseen TEST formulations. Fifteen groups cover the eight temporal groups plus booking polarity, guided/self-guided visits, unsupported area invention, sequence/same-place, destination versus travel/current location, ages versus group size, and context versus actual requirements. Four actual CTO defects (05/06/07/10) are controls; birthday handoff and retrieval/proof defects are excluded from ML error labels. Human relevance rulings, including aggregate vegan availability and today's default date, remain applicable.

Generation checked 4,202 earlier queries for exact overlap. Python datetime/zoneinfo independently checked 446 calendar/duration outcomes. The real tokenizer and constrained JSON decoder accepted all 824 TRAIN/DEV targets and rejected the compact-format negative control. These checks establish data/format consistency, not model quality or native-speaker validation.

Recipe: one epoch, 696 examples, accumulation4, 174 optimizer updates, checkpoints87/174, checkpoint174 selected before TEST. Full128 DEV inference, not a16-example sample. TEST is not uploaded. Current prepaid balance is rechecked before allocation; per-run debit cap6 USD including cleanup allowance, reserve2 USD, no auto-pay and no cumulative multi-day cap. Cost deadlines and owned-Pod cleanup remain enforced.

Founder authorized two Mac windows of at most60 minutes each, up to292 requests per model (DEV128 + TEST144 + known controls20). Each window must independently restore the unchanged R10 LaunchAgent and verify its adapter identity and gateway authorization. Candidate TEST remains sealed until the paired full DEV gate passes; failed DEV is a rejected candidate, not a reason to tune on TEST. Report per-family wins/losses, raw meaning, canonical acceptance and latency separately. No automatic rollout.

### R12 measured DEV result and retained production

R12 completed174 updates. Exact64-factor MLX/HF transpose and unchanged rank16/scale2 configuration passed. All owned GPU resources were removed; the original nine stopped Pods were untouched. Observed debit including the aborted first upload was4.0208065141 USD, conservative accounting4.0908998503 USD; independently verified prepaid balance13.9589245085 USD, active spend0.

The matched Mac baseline completed DEV128 with the new interface and TEST144 plus20 controls with the actual R10 interface (292 HTTP200). R10 restoration took55m16s. The R12 candidate completed DEV128, then the gate vetoed opening TEST:95/128 versus R10's73/128,27 paired wins and5 losses. Days fell10→8/12, and context without extra demands fell4→2/8. Next weekday9→14/14, monthly intent4→11/12 and negated delay3→6/6 improved. No candidate TEST calls were made. R10 was restored after about24m24s. This is DEV evidence only, not held-out generalization or a production release.

Inspection found residual start-versus-duration confusion, tomorrow versus day-after-tomorrow, unwanted now from current-location context, booking negation, walking versus self-guided visits, incorrect temperature routing, missing same-place binding and context promoted to food/noise requirements. Different downstream fields are not automatically equivalent; operative constraints and supplied user relevance rulings remain the rubric.

### R13 correction continuation, prepared before any held-out candidate test

R13 experimentally continues the exact closed R12 checkpoint174; R12 remains rejected for release. The live and primary comparison baseline stays R10. The interface, prompt, schema, greedy Mac settings and 128 DEV/144 TEST/20 known-control inputs remain unchanged; only the candidate alias and learned weights differ. TRAIN contains536 unique rows:312 targeted corrections,96 R12 TRAIN retention rows and128 original non-temporal TRAIN replays. Day, goal, language and reference assignment are decoupled; explicit contrasts cover optional/required noise, brought food and food elsewhere, group counts, temperature, reservation freedom and both binding dimensions. Synthetic Swiss German still has no independent native-speaker gold review.

Recipe is fixed at two complete passes (1,072 processed examples), accumulation4, learning rate5e-6,268 updates, checkpoints134/268, selection268 before TEST. Every DEV family remains included in GPU diagnostic loss; loss cannot establish quality. The independent oracle checks366 unique time/duration outcomes; the native decoder checks664 TRAIN/DEV targets. No TEST rows are uploaded.

Quality policy `nuknuk.training-quality@3` adds two stronger requirements before candidate TEST/approval: preserve the measured R12 DEV count in every family as well as the live R10 baseline, and pass all four original CTO understanding controls. Existing fresh paired TEST gain, family/control regressions, clean transport and mean/p95 latency limits remain enforced. Parent DEV receipts and adapter identity are pinned and raw answers are regraded. No TEST output was used to construct corrections or select weights.

R13 training uses a fresh current-balance admission, maximum6 USD debit and2 USD reserve, no auto-pay and owned-Pod cleanup. A further Mac service interruption is **not** covered by the two already consumed R12 windows. The prepared R13 controller requires a separate new approval for one window up to65 minutes/292 requests (60-minute evaluation budget, independent restore at61 minutes, bounded cleanup/restoration before65). It must not start using the earlier approval. There is no automatic activation.

### R13 training receipts before Mac evaluation

R13 completed all268 updates over536 unique TRAIN rows and1,072 processed examples. The selected final checkpoint268 is secured locally. Independent admission verifies all64 factors changed from the R12 parent, are finite float32 and exactly match the HF-to-MLX transpose; the rank16/scale2 configuration is unchanged. Selected MLX SHA256 is `90ac651c1a59bfbca6211cb75d027c22f2f8565bc493273a6e887d708364b4cc`, HF SHA256 `9564a484850f9190fafc75fa4faed3a58fd203f49f726c4f06e40f75ea001c98`. No base-weight merge or production activation occurred.

The owned Pod was removed and independently verified absent. All nine preexisting stopped Pods remained unchanged; no network/global volumes or active GPU spend remain. After cleanup, observed debit was4.2204953029 USD and conservative runtime accounting4.3705255737 USD, below the6 USD cap. Verified prepaid balance was9.7384292056 USD; provider billing can settle later. This is separate from R12's4.0208065141 USD observed debit.

At this training-admission checkpoint, no R13 Mac inference or candidate TEST had run. The additional65-minute window was requested only after training, checkpoint admission and cleanup were concrete. It required a new explicit reply before any service interruption. Training completion and lower diagnostic loss do not establish repaired understanding. Local evidence is under `.local/r13-repair/`: `cloud-attempt/{state.json,final-secured/results/}`, `checkpoint-admission.json`, `account-after.json`, `cost-summary.json`, `continuation-state.json` and the human-readable `testbericht.html`. Weights, raw responses and billing receipts stay outside Git.

### R13 measured Mac DEV result, 2026-12-01

Founder explicitly approved the additional window: “Testfenster freigegeben”. The separate one-window65-minute authorization was recorded and bound before stopping R10. R13 completed all128 DEV requests, all HTTP200. Raw-response admission measured **103/128 (80.47%)**, against matched-interface R10 **73/128 (57.03%)** and R12 **95/128 (74.22%)**. This is exposed DEV evidence, not an independent new TEST or an overall live-app accuracy claim. Compared with R12,12 cases improved and4 regressed; against R10,35 improved and5 regressed.

R12→R13 gains: days8→11/12, temperature/area0→6/8, context without extra demands2→4/8. Losses: location-intent5→4/6 and group-age6→4/8 (also below R10's5/8). Other family counts stayed unchanged. The new location failure retained Riehen/coffee but invented tomorrow. Three newly failing group scenarios lost the stated city; two also produced wrong group totals. A group-family failure therefore does not automatically mean every age or person assignment was lost. Short Swiss visit-time expressions still become duration budgets in four90/120-minute cases.

Policy v3 rejected DEV for the live group-family regression and the R12-parent location/group regressions. **No R13 TEST calls occurred**:144 fresh cases and20 known controls, including all four original CTO controls, remain unopened for the candidate. Their improvement is not claimed. The controller's exit1 wraps the expected DEV-gate exit2; it is not a transport failure. Its `finally` restored exact R10 after1397.93seconds (23m18s), below the3900second limit. Unchanged adapter/LaunchAgent plus local/public gateway authentication were independently checked; the owned R13 supervisor is stopped. No activation or additional cloud allocation occurred.

Descriptive native DEV timings for128 requests: R10 mean10.882s, median10.051s, p9517.793s; R12 mean10.409s, median9.963s, p9516.450s; R13 mean9.853s, median8.921s, p9516.525s. These are model response times, not full search-chain latency or a complete held-out speed admission. Evidence: `dev-comparison.json`, `dev-failure-diagnosis.json`, `release-assessment.json`, `mac-r13/{dev-gate,restored,timing}.json`, native response/receipt bindings and `public-restoration-check.json` under the same local operation. Preserve the unopened TEST and investigate the four new failures before another paid correction; do not relax thresholds or relabel them merely to pass.

### Explicitly requested fresh100 product comparison

Founder subsequently requested100 new cases answered by R13 and the current R10. This authorizes a separate comparison despite the existing DEV veto; it does not change historical grades, waive live-release review or authorize activation. The original144+20 candidate holdout stays untouched. The new synthetic100 are frozen before any model response:50 German/50 Swiss,15 families and50 declared paired scenario clusters. Exact overlap is checked against5,358 prior local queries. The author knows the earlier DEV defects; this is not a blinded or usage-weighted population sample and has no independent native-speaker gold review.

R10 uses its actual R10 request builder/schema, R13 the R12 typed-time profile intended for it. The comparison measures these product configurations together, not a causal weights-only training effect. Both use the same queries/reference instants, greedy decode settings and base/resource guard. Separate test aliases reject normal app requests during the measurement. A single newly authorized window is bounded to55 minutes/200 test calls, with an independent restoration timer at51 minutes and bounded cleanup before55. Previous consumed windows are not reused. The existing Mac controller owns both sequential model processes and always restores unchanged R10; no cloud allocation is needed.

All200 gold outputs passed the unchanged meaning validators and semantic checks. Python independently checked46 calendar and6 duration outcomes; actual tokenizer/decoder admission checked200 targets, graph references, context limits and the unchanged1,952-token static prefix. Before any inference, five Swiss “z Baden” cases were changed to Solothurn because the frozen validator confuses unanchored Baden with bathing even for correct gold; supported German Baden cases remain. This excluded technical boundary is recorded in local preflight metadata rather than called an ML failure. Local operation: `.local/r13-fresh100-20261201/`; frozen input and output receipts remain outside Git. New data/admission tests and identity/restoration regressions run in Decision CI.

### Fresh100 completed result, 2026-12-01

Both models completed100/100 HTTP200, with request/response/receipt hashes verified against the frozen cases, test aliases and selected adapter hashes. Automatic complete-meaning scores were R10 **51/100** and R13 **68/100**. Technical review covered all55 R10 failures/extra-duty flags and all32 R13 flags; unflagged automatic passes were retained. This was assistant review, not independent native-speaker or Founder review. R10's reviewed count remains **51/100**, R13 becomes **69/100**: a valid guided-tour plus exhibition representation was accepted despite the automatic check expecting a dedicated format fact. R10 review accepted equivalent available-time capacity and activity-scoped same-place bindings while identifying additional unwanted origin/proximity and child-access exclusions. Every changed label is separately recorded; original automatic labels and raw outputs remain untouched.

Reviewed pairing: **25 cases better with R13,7 better with R10,44 both correct,24 both wrong**, net **+18 percentage points**. German:31→40/50; Swiss German:20→29/50. R13 gains include starts in90minutes1→5/6, starts in120minutes0→5/6 and month-next-year2→6/6. Reviewed now falls5→4/6 and group cases6→5/8. Guidance ties4/6; temperature remains weak0→1/6 and context ties2/8. This confirms a gain on this targeted fresh corpus while retaining material residual errors; it does not establish reliable coverage of every Swiss dialect or all live traffic.

Native100-request timings: R10 mean10.4256s, median9.6578s, p9515.4798s; R13 mean9.6819s, median8.8336s, p9515.4643s. R13 mean is about7.1% lower in this single ordered run; tail latency is essentially unchanged. This is not full search-chain latency. R10's actual profile versus R13's typed-time profile deliberately measures the two product configurations, not weights alone.

The owned controller exited0 and restored unchanged R10 after2232.78seconds (37m13s), within55 minutes. Adapter, managed LaunchAgent, unchanged plist and both local/public gateway authentication were independently confirmed without further inference. All26 source/data/runtime-bound files stayed unchanged; a post-run build-stability check found no grading-build modification during the calls. No new cloud allocation, further training or permanent switch occurred. R13's prior DEV veto stays recorded; this explicitly requested comparison is not automatic rollout eligibility. The original144+20 candidate holdout remains untouched, and this fresh100 corpus is now exposed evaluation evidence for future work.

Evidence under the same local operation: `automatic-comparison.json`, `reviewed-comparison.json`, `human-review.json`, `evaluation/{cases,freeze,review-policy,r10-receipt,r13-receipt}.json`, raw response JSONL, `mac/{plan,timing,restored}.json`, `public-restoration-check.json`, `result-consistency.json` and the human-readable/filterable `testbericht.html` with all100 paired outputs. Model inference is complete; no future pause is authorized by the consumed window. Validation for the comparison source:37 Node checks and17 CPU-only identity/restoration checks, native200-target admission, independent52-outcome oracle, raw per-case hash binding and final100-case report/JSON/script consistency checks passed.
