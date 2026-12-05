import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyCertificationRun } from './verify-certification-run.mjs';
const sourceSha = 'a'.repeat(40), repository = 'PhiluLan/backyrd';
const run = { id: 1, repository: { full_name: repository }, head_sha: sourceSha, head_branch: 'main', status: 'completed', conclusion: 'success', event: 'push', path: '.github/workflows/risk-gate.yml' };
const jobs = ['Product release certification', 'Risk-based merge gate'].map(name => ({ name, status: 'completed', conclusion: 'success' }));
const verify = (r = run, j = jobs) => verifyCertificationRun({ run: r, jobs: j, repository, sourceSha });
test('the successful exact Main artifact is deployable without a duplicate manual build', () => assert.equal(verify().status, 'PASS'));
test('manual exact Main certification remains available', () => assert.equal(verify({ ...run, event: 'workflow_dispatch', path: '.github/workflows/manual-product-artifact-certification.yml' }, [{ name: 'Exact canonical Main Product artifact', status: 'completed', conclusion: 'success' }]).status, 'PASS'));
for (const delta of [
  { repository: { full_name: 'attacker/backyrd' } }, { head_sha: 'b'.repeat(40) }, { head_branch: 'feature' },
  { status: 'in_progress' }, { conclusion: 'failure' }, { event: 'pull_request' }, { path: '.github/workflows/untrusted.yml' },
]) test('untrusted certification fails closed: ' + JSON.stringify(delta), () => assert.throws(() => verify({ ...run, ...delta })));
for (const conclusion of ['skipped', 'failure', 'cancelled']) test('required real job cannot be ' + conclusion, () => assert.throws(() => verify(run, [{ ...jobs[0], conclusion }, jobs[1]]), /required_job/));
test('missing certification job cannot borrow a green aggregate', () => assert.throws(() => verify(run, [jobs[1]]), /required_job/));

test('manual canonical ancestor certification is allowed only after a separate ancestry proof', () => {
  const args = { repository, sourceSha, jobs: [{ name: 'Exact canonical Main Product artifact', status: 'completed', conclusion: 'success' }], run: { ...run, head_sha: 'b'.repeat(40), event: 'workflow_dispatch', path: '.github/workflows/manual-product-artifact-certification.yml' } };
  assert.throws(() => verifyCertificationRun(args), /source_mismatch/);
  assert.equal(verifyCertificationRun({ ...args, canonicalManualSource: true }).status, 'PASS');
});
