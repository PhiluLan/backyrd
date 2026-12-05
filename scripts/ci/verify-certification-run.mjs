#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Artifact hashes establish integrity; the API establishes who actually ran the
// checks. A PR artifact can never become a production artifact by renaming it.
export function verifyCertificationRun({ run, jobs, repository, sourceSha, canonicalManualSource = false }) {
  const check = (value, reason) => { if (!value) throw new Error(reason); };
  check(run?.repository?.full_name === repository, 'certification_repository_mismatch');
  check(run.head_branch === 'main', 'certification_source_mismatch');
  check(run.status === 'completed' && run.conclusion === 'success', 'certification_run_not_green');
  const main = run.event === 'push' && run.path === '.github/workflows/risk-gate.yml';
  const manual = run.event === 'workflow_dispatch' && run.path === '.github/workflows/manual-product-artifact-certification.yml';
  check(main || manual, 'certification_workflow_untrusted');
  check(run.head_sha === sourceSha || (manual && canonicalManualSource), 'certification_source_mismatch');
  const names = main ? ['Product release certification', 'Risk-based merge gate'] : ['Exact canonical Main Product artifact'];
  check(names.every(name => jobs.some(job => job.name === name && job.status === 'completed' && job.conclusion === 'success')), 'certification_required_job_not_green');
  return { status: 'PASS', sourceSha, runId: run.id, path: run.path };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [repository, runId, sourceSha] = process.argv.slice(2);
    if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '') || !/^\d+$/.test(runId ?? '') || !/^[a-f0-9]{40}$/.test(sourceSha ?? '')) throw new Error('certification_arguments_invalid');
    const api = suffix => JSON.parse(execFileSync('gh', ['api', `repos/${repository}/actions/runs/${runId}${suffix}`], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
    execFileSync('git', ['merge-base', '--is-ancestor', sourceSha, 'refs/remotes/origin/main'], { stdio: 'ignore' });
    console.log(JSON.stringify(verifyCertificationRun({ run: api(''), canonicalManualSource: true, jobs: api('/jobs?per_page=100').jobs, repository, sourceSha })));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
