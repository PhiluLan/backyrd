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
training diagnostic, not an understanding percentage. The R14 candidate has no
Mac free-generation score yet and is not live. A new interruption approval is
required to execute the prepared paired comparison; no old window was reused.
