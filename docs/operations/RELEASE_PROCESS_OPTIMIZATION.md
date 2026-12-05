# Release process optimization — 2026-12-05

The Founder authorized this change to the frozen delivery process. Product
behavior, live database, serving/model and paid plans are unchanged by this work.

## Measured baseline

GitHub job timestamps, rather than summed parallel jobs, establish these values:

| Actual workflow | Run | Wall time |
| --- | --- | ---: |
| Moderation feature PR Risk | 47540564410 | 8.37 min |
| Its Main Risk | 47541502224 | 8.67 min |
| Parallel duplicate manual PRODUCT certification | 47541521901 | 8.38 min |
| Actual Supabase deployment | 47542516953 | 1.48 min |
| Evidence-only receipt PR Risk | 47543135054 | 9.00 min |
| Coffee backend PR Risk | 47537437177 | 8.42 min |
| Coffee duplicate manual certification | 47538295280 | 8.43 min |
| Coffee actual deployment | 47539181389 | 1.08 min |

The moderation ready-PR-to-backend interval was approximately 21.3 minutes,
before its separate nine-minute receipt. Main Risk and manual certification ran
in parallel; adding them would overstate elapsed time. Historical multi-hour
work also included implementation, real failures, source/scoping corrections
and coordination. The pipeline alone does not explain all of it.

## Operating procedure

1. Finish the focused candidate locally; push one coherent reviewable change.
2. Read classification. Run only affected gates, preserving shared-dependency
   invalidation and fail-closed unknown paths. Do not add historical lab suites.
3. Fix a failing reproducer; reuse only input-bound successful gate evidence.
   PR publication-only fixes may retain an actually executed green runtime test
   job; they never relabel its artifact as a new SHA. Main always certifies its
   own exact tree. Runtime/lockfile/policy and routing changes invalidate reuse.
   Do not repeatedly cancel useful
   runs or restart complete suites for unrelated evidence edits.
4. Merge after the actual required Risk gate succeeds. For a backend-only
   release, the Main run now produces the deployable PRODUCT/BACKEND artifact.
5. Consume that artifact directly. No second manual build is needed. From a
   clean checkout of the exact canonical Main commit:

   ```sh
   npm run release:backend -- --sha <40-character-main-sha>
   npm run release:backend -- --sha <40-character-main-sha> --execute YES
   ```

   The first command verifies and prints the bound dispatch without deploying.
   The second dispatches the existing serialized manual production workflow.
   Neither command means deployment has finished: wait for its actual audit,
   then verify the changed scope and preserve unchanged live identities.
   `--run <id>` selects an explicit successful manual fallback certification.
6. If both backend and Mobile changed, publish backend dependencies first.
   A FULL/IOS_OTA artifact grants no backend release authority. Use the manual
   PRODUCT/BACKEND fallback for that separate target when required.
7. Publish a compatible iOS update from the sealed FULL/IOS_OTA package:

   ```sh
   npm --prefix mobile run release:ota:production -- \
     --artifact <downloaded-artifact-directory> --source <main-sha> \
     --hash <manifest-sha256> --run <successful-certification-run> \
     --runtime 1.1.2 --message 'Describe the user-visible change'
   ```

   Supply the production public Supabase environment locally. The default only
   verifies. Append `--publish YES` to publish the existing bytes with the pinned
   repository EAS executable, `--skip-bundler`, iOS and production only. No new
   iOS bundle is compiled during publication. Record the actual update identity;
   verify manifest/assets, and record device acceptance separately.
8. Record actual release evidence. The strict receipt lane independently checks
   the successful deployment and certification artifacts, hashes, source and
   applied scope. It never rebuilds Mobile/Edge for a proven metadata-only
   transition. Missing/expired proof fails; unrelated state edits get full checks.

Founder approval persists for the authorized release scope. Do not manufacture
new approval questions or weaken a required check. Do not hold all Main work
while an unrelated immutable artifact is being verified; serialize conflicting
backend scopes and mobile channel publication instead.

## Expected effect, to measure on subsequent releases

| Change | Removed work | Target, not a guaranteed SLA |
| --- | --- | --- |
| Proven evidence-only receipt | Full Product export/E2E/runtime rebuild | 1–3 min |
| Pure Admin UI | Triple shared preparation; unrelated Product work stays absent | 4–8 min |
| Backend-only | Mobile install/web export/browser journey/iOS export; duplicate manual build | 8–15 min after candidate is ready |
| Compatible iOS OTA | Publication-time rebuild; manual artifact copying | 15–25 min while both PR/Main FULL certification are required |

Measure Actions queue time separately from job execution and actual production
application. Report implementation/debugging separately. Never promise these
numbers before a real run establishes them.

## Deliberate retained controls

- Main PR and required Risk gate; no admin bypass or auto-merge.
- Manual production confirmation bound to SHA, manifest and actual trusted CI.
- Exact migration hashes, immutable published SQL, RLS/grants allow/deny tests,
  bounded backfills, remote preflight, deferred Booking scope and recovery proof.
- Moderation/consent/privacy guards, secret scanning and pinned supply chain.
- Verified current production identities and independent post-deployment audit.
- Deep system checks stay scheduled/manual, not routine historical recertification.

Legacy manifests with no certificationProfile retain their original FULL rules.
BACKEND evidence cannot be used for an OTA, contain Mobile update bytes, or claim
an iOS export/browser journey. No old evidence has been relabeled or deleted.

## Provider and structural constraints

Vercel's real automatic unaffected-project skipping saves deployment quota;
an Ignored Build Step cancellation still counts. Our root workspaces currently
cover web/packages, while Admin/Mobile and non-workspace changes can be treated
as global. Merely adding an ignore script cannot honestly fix the rate limit.
The initially expired local Vercel API session returned HTTP 403 and was then
renewed using the official pinned CLI. A subsequent authenticated read confirmed
`enableAffectedProjectsDeployments=true` on both backyrd-intelligence and
backyrd-web. No account setting, paid plan, Git integration or deployment trigger
was changed.
Do not disable automatic production without a tested replacement publishing
path. A workspace/lockfile consolidation is needed to make that existing setting
effective for the currently global paths; toggling it again cannot solve that.
Existing public-Web quota remains a provider limit.
See [Vercel monorepos](https://vercel.com/docs/monorepos) and the
[quota change](https://vercel.com/changelog/skipped-monorepo-deployments-no-longer-count-against-limits).

The historical SQL baseline intentionally leaves four Booking migrations
deferred. Do not advance it blindly or replace migration-specific safeguards
with an unrestricted generic batch. Receipt histories stay in Git; consolidating
that legacy planner is separate from removing redundant certification.

Native/TestFlight builds and App Store processing are separate from JS OTA.
No claim about Apple's duration, new paid resources or model training is made.

## Executed verification

Code checkpoint `0124f7bba723ef688a7faea0a62396552a82562f` passed
[full Risk run 47549088309](https://github.com/PhiluLan/backyrd/actions/runs/47549088309),
including the actually executed Admin/Mobile gates and FULL Product certificate
(7.97 minutes for that Product job). The new controls received their full
checks; no runtime test was skipped as a shortcut while changing its routing.

The strict receipt verifier also independently accepted the existing actual
moderation deployment 47542516953, certificate 47541521901 and audit
`661a4b65bd817b4799733f0d3b48e8806f59a3213a642e8570d9333254012a3f`
without rebuilding or changing any production state.

## Complete path: commands and verified boundaries

```sh
# Default: verify and plan; does not publish.
npm run release:run -- --sha <green-main-sha> --message 'Release description'
# Explicit activation, serialized backend -> Admin -> Public/Owner -> iOS.
npm run release:run -- --sha <green-main-sha> --message 'Release description' --execute YES
# Controlled exact-source review preview, no production promotion.
npm run release:web -- --sha <pr-head-sha> --surface admin --target preview --preview-run <green-risk-run> --execute YES
# Prepare common SQL authority from committed SQL/tests/database evidence.
npm run release:prepare-sql -- --id <release-id> --evidence delivery/database-releases/<id>.json --write YES
# After actual SQL deployment, generate the receipt locally for normal review.
npm run release:record -- --backend-run <successful-deployment-run> --write YES
```

The common SQL command deliberately requires existing tested database evidence;
it does not synthesize an ACL/schema fingerprint or execute production SQL.
When backup proof ages out, refresh the existing backup workflow, not the budget
or restore rules. `release:record` uses immutable provider artifacts, never IDs
copied manually into an invented success record.

The controlled replacement Vercel preview was actually built and reached READY:
`dpl_7JFPdanxBL8pkRXBCTKHV9pyo54B`, source
`1694e6cc6011d4e8527ed21315f6e3b63973ca28`. It changes no production site.
The committed `git.deploymentEnabled:false` now replaces automatic Git deploys
at both project roots. This prevents new unnecessary quota use; it does not
retroactively refund historical quota or authorize a paid plan change.

Expected savings from PR-to-Main promotion are the removed second iOS export,
installed Mobile journey and Edge rebuild for byte-identical protected inputs.
The exact Main manifest and gates still run. These are avoided operations, not
a guaranteed wall-clock promise: runner queues, real changed-input tests,
backup age and provider limits still affect elapsed time. Actual new Main timing
must be recorded after the optimization's own reviewed merge.
