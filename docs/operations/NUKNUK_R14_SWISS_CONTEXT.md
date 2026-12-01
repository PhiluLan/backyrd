# R14 Swiss context continuation

The Founder authorized publishing R13 and continuing from that exact checkpoint
with a Swiss German focus on 2026-12-01. This research round does not authorize
promoting its candidate automatically. Production uses the separate R13 release.

Parent: closed R13 checkpoint 268, MLX
`90ac651c1a59bfbca6211cb75d027c22f2f8565bc493273a6e887d708364b4cc`,
HF `9564a484850f9190fafc75fa4faed3a58fd203f49f726c4f06e40f75ea001c98`.
The represented quantized base, rank, scale, tokenizer and R12 typed-time profile
stay fixed. The optimizer is reset; this is a weights continuation, not restored
optimizer state. The worker admits only the closed R13 lineage and exact transpose.

The contextual lexicon is an authoring aid, not a live replacement rule. The first
round has 384 synthetic Swiss contrast examples, 128 R13 TRAIN retention examples
and 128 earlier non-temporal TRAIN examples. There are 96 separate synthetic Swiss
DEV requests across twelve families. No TEST records enter the GPU bundle. The
exposed fresh-100 comparison is regression evidence, not a new acceptance sample.
These examples are not certified native-speaker coverage of all dialects.

Priority distinctions: weekdays, today versus now, tomorrow versus day after,
start delay versus available duration, destination versus current location/train,
cool versus warm, reservation freedom, guided/self-guided access, negated delay,
context without invented dates, and sequence/same-place binding. Replay preserves
other constraints including group structure. Validate grammar and labels before
training; declining DEV loss alone does not establish improved understanding.

Recipe: 640 examples, one pass, 160 updates, gradient accumulation four,
learning rate 5e-6, seed 20261209, checkpoints 80 and 160. Before allocation read
current prepaid credit and idle resources; reserve at least USD2, cap this round
at USD6 including cleanup allowance, no auto-pay or persistent volume. Existing
host and Pod deadline guards and owned-resource deletion remain mandatory.
Evaluation must compare the exact parent and candidate with the same prompts,
references, decoder and product rubric, and report regressions as well as gains.
Any new Mac service interruption needs a bounded authorized window.

An early first attempt was discarded after an authoring review found that the
negative same-place phrase required a different place instead of merely permitting
a location change. Revised wording explicitly permits switching. The restart uses
one pass to bound combined costs and reduce repetition. Its cost ledger includes
the discarded attempt; no weights from that attempt are reused or promoted.

## Lexical evidence and coverage limits

The weekday distinctions and common date words were cross-checked against the
[ETH international student handbook](https://ethz.ch/content/dam/ethz/main/education/internationales/pdf-de/handbook.pdf)
and [Hueber's own Swiss German teaching material](https://edit.hueber.de/media/36/Menschen_A1_Kopiervorlage_Schweizerdeutsch.pdf).
These sources confirm the Tuesday/Thursday distinction, not universal spelling
or full dialect coverage. The [municipality of Riehen](https://www.riehen.ch/)
itself uses the local form in its yearbook title. The synthetic sentence pairs
are original authoring; no textbook sentences or bulk dictionary content were
copied into the training bundle.

The initial DEV is deliberately narrow: short Swiss requests in twelve known
families, mostly coffee as the language-independent anchor. The twenty existing
regression controls add other activities and group/context cases. This measures
the targeted repair, not complete dialect mastery. Further regional vocabulary
and ambiguous morning/tomorrow variants require native review and separate
unexposed evaluation before any such coverage claim.

## Prepared Mac comparison

The comparison contains 96 Swiss DEV requests and twenty previously exposed
fresh-100 regression controls, 116 per model. Both use the identical R12 protocol,
fixed references, decoder limits, train-only warmup and 1952-token static prefix.
The grading tests retain the Founder's accepted today default and reject invented
money even when available duration is understood correctly.

`nuknuk-temporal-mac-test.py prepare-swiss` admits only a completed corrected R14
checkpoint 160 with the exact R13 parent, and requires a separate Founder-approved
window: one interruption up to fifty minutes, 232 measured requests plus two train-only warmup calls (234 total).
The existing R10/R13 comparison permissions do not authorize this interruption.
The independent watcher restores the actual live R13 identity and unchanged
LaunchAgent. The candidate is never publicly activated. No comparison was run
merely by preparing these files; quality remains unmeasured until execution.

## Completed GPU result — 2026-12-01

The corrected run completed all 160 updates / 640 training examples. The final
MLX adapter is `b585b6cf18d6b6fdad63838ded18336d0c9dcacb52ab89e689b153c163db9edb`;
HF is `1da303dd31ee840abd1a14030151c8b62b1f31c03a312743f3e48046e68c1189`.
Admission verified the exact live-R13 parent, 64 changed finite float32 factors,
exact HF/MLX transpose, unchanged adapter configuration and closed owned resources.
The discarded first attempt was not used as a parent.

Observed account debit at the post-run check: USD4.4026144527; conservative total
including both attempts: USD4.7096998160, below the USD6 round cap. Displayed credit
was USD5.2354447196; provider billing can settle later. Both owned Pods were removed,
the nine preexisting stopped Pods were unchanged, and no hourly compute remained.
R13 remained healthy on the Mac after training.

Teacher-forced DEV mean loss changed from 0.0238041091 to 0.0103346403. This is a
training diagnostic, not an understanding percentage. At that checkpoint, free-generation quality was still unmeasured. The subsequent
Founder-approved comparison below supplies that measurement; R14 remains not live.


## Completed paired Mac comparison — 2026-12-01

The Founder explicitly authorized one new interruption up to fifty minutes.
Both series completed: 116 measured requests and one TRAIN-only warmup per model.
The exact original R13 LaunchAgent, adapter and public authentication boundary
were independently verified restored after 2337.709 seconds (38m58s), within
3000 seconds. No candidate activation, prompt change or further GPU allocation
occurred. The comparison used the same frozen cases, references, represented
base, R12 protocol, decoder and static prefix; only adapters differed.

| Scope | R13 | R14 | Improved | Regressed |
| --- | --- | --- | --- | --- |
| New synthetic Swiss DEV | 79/96 | 85/96 | 8 | 2 |
| Previously exposed controls | 12/20 | 13/20 | 2 | 1 |
| Combined diagnostic | 91/116 (78.45%) | 98/116 (84.48%) | 10 | 3 |

All automatic decisions were retained after technical semantic review using the
Founder's existing product rubric. Equivalent exhibition labels, consistent group
totals and the accepted today default were reviewed without penalizing them.
This is assistant review, not independent native-speaker certification. Two R13
HTTP422 failures count as operational failures, not demonstrated dialect losses.
Both models' decoded outputs produced identical validation results under the
research and current production validators. All 232 recorded request-body hashes,
response receipts and the pre-inference grading-source freeze were verified.
The twenty repeated parent controls were byte-identical to their earlier outputs.

Mean native request time was 9.232s for R13 and 8.871s for R14; median 8.683s and
8.674s; p95 11.709s and 10.705s. These include every measured request, including
failures; they are not complete App search-chain timings. Model order was fixed,
so this single paired run does not establish a repeatable speed improvement.

The main dialect objective remains unmet: Ziistig and Dunschtig still map to the
wrong weekday; all four chüel cases remain wrong. The two temperature gains fix
canonical warm-water output mapping, not chüel understanding. Weekday results
worsen from 6/8 to 5/8. The three regressions are:

- `r14-dev-weekday-7`: Mäntig becomes TUESDAY instead of MONDAY.
- `r14-dev-same-place-2`: the explicitly required same-place binding disappears.
- `r14-regression-fresh100-056`: preferred spontaneous access uses
  participation.format instead of participation.booking and fails the contract.

Four optional-place-change cases improve, but no explicit required-same-place
case passes R14. Other remaining controls include NOW, delay versus duration,
invented monetary budget, unsupported exhibition output, invented clock time and
optional noise made mandatory. Understanding and output-contract defects must
remain separately described; both can prevent a valid product decision.

**Decision: keep R13 live; do not promote R14 from this result.** The combined gain
is real within this diagnostic, but it does not prove broad Swiss understanding.
Future authoring should use minimal pairs with identical city, activity and time
reference, varying only the target word, and independently vary these contexts.
The existing synthetic templates may create confounding associations; this is a
hypothesis to test, not an established cause. Keep fresh acceptance cases separate
from these now-exposed DEV/control records. No further paid round is started here.

Local ignored evidence is under `.local/r14-swiss/`: `reviewed-comparison.json`,
`human-review.json`, `request-body-integrity.json`, per-model receipts and raw
responses, `public-restoration-check.json`, and the readable `testbericht.html`.
Weights, request traces and account material are deliberately excluded from Git.


## R15 continuation prepared — 2026-12-01

After reviewing the comparison, the Founder requested further training directly
from R14. The next candidate is named R15 to retain an independently reversible
R14 checkpoint. Its exact parent is corrected R14 checkpoint160, MLX
`b585b6cf18d6b6fdad63838ded18336d0c9dcacb52ab89e689b153c163db9edb`,
HF `1da303dd31ee840abd1a14030151c8b62b1f31c03a312743f3e48046e68c1189`.
R13 remains live. No new Mac interruption or public activation is authorized by
this training instruction.

The new 640-row TRAIN package contains 384 targeted examples and 256 retained
TRAIN examples (128 R13 retention and 128 earlier replay). Targeted allocation:
168 weekday, 64 temperature, 64 sequence/same-place, 32 booking, and 56 time-boundary
examples. Each weekday is varied within the same city/activity/time context;
cool/warm, required/optional location change and required/preferred spontaneous
access likewise have counterparts in every context. This removes the prior
city/parity confounding in these contrasts. Exact previously exposed queries
are excluded from newly authored examples.

DEV contains 96 separate requests: 28 weekday, 16 temperature, 16 same-place,
12 booking and 24 time-boundary. Another 96 TEST requests stay exclusively on the
Mac, with different sentence frames and reference years; they never enter the
GPU bundle. These are still synthetic diagnostics, not certified all-dialect
coverage. Gold schema validation, native token/grammar admission, split checks
and the independent time oracle precede allocation. The GPU package passes
admission with 295 independently checked time targets and no truncation.

Recipe: one pass, 160 updates, learning rate 5e-6, seed20261210, checkpoints80/160.
Optimizer moments reset; represented base and adapter configuration are unchanged.
The existing controller enforces fresh account/idle-resource checks, at most USD6
round debit, USD2 reserve, no auto-pay and owned-Pod cleanup. At the latest planning
check, available prepaid balance was USD5.0138911752. The full-round admission
requires at least USD8; allocation has **not** started. The Founder was asked to
top up while all local preparation proceeded. Recheck actual balance immediately
before allocation; the earlier planning snapshot cannot authorize new spend.

The local package and GPU-ready bundle are under `.local/r15-swiss/`. Training
completion and quality improvement must be measured and documented separately;
this section records preparation, not a successful training run.


### R15 execution and comparison authorization

The prepaid/idle-resource recheck now passes and the guarded R15 GPU round has
started from the frozen e16cd784 worker/package. This is not yet a completed
training result. The original live service remains R13 during GPU work.

The Founder separately approved a new post-training Mac window of at most fifty
minutes. The prepared paired comparison has 96 local-only synthetic TEST requests
plus twenty exposed controls (116 per model), with one TRAIN-only warmup each.
Both R14 and R15 use the same references, protocol, decoder and static prefix;
no evaluation input enters the GPU bundle. All 234 prompt surfaces passed CPU-only
prefix admission (maximum4304 prompt tokens, shared1952-token prefix).
The service controller requires the new R15-specific approval and exact R14 parent,
and restores the actual live R13 via its independent watcher. Previous R14 pause
authority cannot authorize this run. No pause starts before closed GPU-resource
and final-artifact admission. R15 remains a test candidate, never a public release.
