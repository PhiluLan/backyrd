#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, mkdtempSync, rmSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { productTestInput } from './product-test-input.mjs';
import { buildProductReleaseManifest, resolveProductReleaseIdentity, verifyProductReleaseManifest } from './product-release-manifest.mjs';
import { verifyIosOtaExport } from '../../mobile/scripts/verify-ios-ota-export.mjs';

export function verifyCandidateProducer({ run, jobs, repository, sourceSha, now = Date.now() }) {
  if (run?.repository?.full_name !== repository || run.event !== 'pull_request' || run.path !== '.github/workflows/risk-gate.yml'
    || run.head_sha !== sourceSha || run.status !== 'completed' || run.conclusion !== 'success') throw Error('promotion_producer_untrusted');
  for (const name of ['Product release certification', 'Risk-based merge gate']) {
    const job = jobs.find(job => job.name === name && job.status === 'completed' && job.conclusion === 'success');
    const age = now - Date.parse(job?.completed_at);
    if (!job || !Number.isFinite(age) || age < 0 || age > 24 * 60 * 60 * 1000) throw Error('promotion_real_recent_job_required');
  }
}
export function promoteTestedArtifact({ root, artifactDir, outputDir, sourceSha, runId, productionPlan }) {
  const raw = JSON.parse(readFileSync(resolve(artifactDir, 'release-manifest.json')));
  const prior = verifyProductReleaseManifest({ artifactDir, expectedHash: raw.manifestHash, expectedSourceSha: raw.sourceSha, expectedMode: 'PR_CANDIDATE' });
  const inputHash = productTestInput(root, prior.sourceSha);
  if (inputHash !== productTestInput(root, sourceSha)) throw Error('promotion_inputs_changed');
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const identity = resolveProductReleaseIdentity({ root, mode: 'POST_MERGE_MAIN', sourceSha, baseSha: git(['rev-parse', sourceSha + '^1']), checkoutSha: sourceSha, canonicalMainSha: sourceSha });
  for (const dir of ['packages/decision-vnext-core/dist', 'packages/user-intelligence-vnext-core/dist', 'packages/world-knowledge-core/dist']) {
    if (existsSync(resolve(artifactDir, 'bundle', dir))) cpSync(resolve(artifactDir, 'bundle', dir), resolve(root, dir), { recursive: true });
  }
  const { evidenceHash, ...previousEvidence } = prior.testEvidence;
  const testEvidence = { ...previousEvidence, contractVersion: 'backyrd.product-release-test-evidence@2.0', sourceSha: identity.sourceSha, sourceTreeSha: identity.sourceTreeSha,
    reusedExecution: { sourceSha: prior.sourceSha, sourceTreeSha: prior.sourceTreeSha, manifestHash: prior.manifestHash, inputHash, runId: Number(runId) } };
  const manifest = buildProductReleaseManifest({ root, sourceSha, outputDir, identity, testEvidence, productionPlan, deliveryTarget: prior.deliveryTarget ?? 'PRODUCT', certificationProfile: prior.certificationProfile ?? 'FULL',
    mobileBundle: (prior.certificationProfile ?? 'FULL') === 'FULL' ? resolve(artifactDir, 'bundle/mobile-update') : undefined });
  // New identity/plan, unchanged tested executable bytes. Never relabel the old manifest.
  for (const name of Object.keys(prior.components)) {
    if (JSON.stringify(prior.components[name]) !== JSON.stringify(manifest.components[name])) throw Error('promotion_component_bytes_changed:' + name);
  }
  verifyProductReleaseManifest({ artifactDir: outputDir, expectedHash: manifest.manifestHash, expectedSourceSha: sourceSha, expectedMode: 'POST_MERGE_MAIN', checkoutRoot: root });
  return manifest;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let temp;
  try {
    const args = Object.fromEntries(process.argv.slice(2).flatMap((key,index,all) => key.startsWith('--') ? [[key.slice(2),all[index+1]]] : []));
    const root = process.cwd(), sourceSha = args.sha;
    const git = values => execFileSync('git',values,{cwd:root,encoding:'utf8'}).trim();
    const gh = values => execFileSync('gh',values,{encoding:'utf8',maxBuffer:12*1024*1024});
    const api = path => JSON.parse(gh(['api',`repos/${process.env.GITHUB_REPOSITORY}/${path}`]));
    const currentHash = productTestInput(root,sourceSha);
    if (!/^[a-f0-9]{40}$/.test(sourceSha ?? '') || !/^[\w.-]+\/[\w.-]+$/.test(process.env.GITHUB_REPOSITORY ?? '')) throw Error('promotion_arguments_invalid');
    const parents=git(['show','-s','--format=%P',sourceSha]).split(' ');
    if(parents.length!==2){if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'reused=false\n');console.log('Non-merge Main requires fresh certification.');process.exit(0);}
    const candidates = git(['rev-list','--first-parent','--max-count=12',parents[1]]).split('\n');
    let reused = false;
    temp = mkdtempSync(join(tmpdir(),'backyrd-promote-'));
    for (const candidate of candidates) {
      if (productTestInput(root,candidate) !== currentHash) continue;
      const runs = api(`actions/workflows/risk-gate.yml/runs?event=pull_request&head_sha=${candidate}&status=success&per_page=5`).workflow_runs ?? [];
      for (const run of runs) {
        const jobs=api(`actions/runs/${run.id}/jobs?per_page=100`).jobs;
        try { verifyCandidateProducer({run,jobs,repository:process.env.GITHUB_REPOSITORY,sourceSha:candidate}); } catch { continue; }
        const dir=join(temp,String(run.id));
        const artifacts=api(`actions/runs/${run.id}/artifacts`).artifacts ?? [];
        if (!artifacts.some(a=>a.name===`backyrd-product-release-${candidate}`&&!a.expired)) continue;
        gh(['run','download',String(run.id),'--repo',process.env.GITHUB_REPOSITORY,'--name',`backyrd-product-release-${candidate}`,'--dir',dir]);
        const raw=JSON.parse(readFileSync(join(dir,'release-manifest.json')));
        if ((raw.certificationProfile??'FULL')!==args.profile || (raw.deliveryTarget??'PRODUCT')!==args.target) continue;
        if(args.profile==='FULL')verifyIosOtaExport(join(dir,'bundle/mobile-update'),process.env.EXPO_PUBLIC_SUPABASE_URL,process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
        const result=promoteTestedArtifact({root,artifactDir:dir,outputDir:resolve(args.output),sourceSha,runId:run.id});
        console.log(JSON.stringify({status:'PROMOTED_SAME_TESTED_BYTES',sourceSha,producerSha:candidate,producerRunId:run.id,manifestHash:result.manifestHash}));
        reused=true;break;
      }
      if(reused)break;
    }
    if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,`reused=${reused}\n`);
    if(!reused)console.log('No matching trusted recent PR artifact; full certification required.');
  } catch(error) { console.error(error.message);process.exitCode=1; }
  finally {if(temp)rmSync(temp,{recursive:true,force:true});}
}
