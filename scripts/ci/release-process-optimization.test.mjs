import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releaseCertificationScope } from './release-certification-scope.mjs';
const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
test('Admin CI prepares canonical dependencies once and still runs contracts, types, production build and real journeys', () => {
  const scripts = JSON.parse(read('admin-dashboard/package.json')).scripts;
  assert.equal(scripts['check:ci'], 'npm run prepare:ci && npm --ignore-scripts run test:contracts && npm --ignore-scripts run typecheck && npm --ignore-scripts run build');
  const admin = read('.github/workflows/risk-gate.yml').split('\n  admin:')[1].split('\n  shared:')[0];
  assert.match(admin, /npm run check:ci/); assert.match(admin, /npm run test:feedback-ui/); assert.match(admin, /ubuntu-24.04/);
});
test('Main certification is reusable for backend delivery without automatic deployment', () => {
  const risk = read('.github/workflows/risk-gate.yml');
  assert.match(risk, /delivery-target/); assert.match(risk, /certification-profile/);
  assert.match(risk, /--certification-profile "\$CERTIFICATION_PROFILE" --delivery-target "\$DELIVERY_TARGET"/);
  assert.match(risk, /if: needs.classify.outputs.certification-profile == 'FULL'/);
  assert.match(risk, /release-receipt-change.test.mjs/);
  assert.match(risk, /verify-release-receipt.mjs/);
  assert.doesNotMatch(risk, /gh workflow run supabase-production|eas update/);
  assert.equal((read('.github/workflows/supabase-production.yml').match(/verify-certification-run.mjs/g) || []).length, 2);
});
test('manual fallback keeps exact immutable Main ancestry, target-specific work and target-specific concurrency', () => {
  const manual = read('.github/workflows/manual-product-artifact-certification.yml');
  assert.match(manual, /merge-base --is-ancestor "\$CANONICAL_MAIN_SHA" refs\/remotes\/origin\/main/);
  assert.match(manual, /if: inputs.delivery_target == 'IOS_OTA'/);
  assert.match(manual, /manual-product-artifact-.*inputs.delivery_target/);
  assert.match(manual, /profile=BACKEND/);
  assert.doesNotMatch(manual, /test "\$\(git rev-parse refs\/remotes\/origin\/main\)" = "\$CANONICAL_MAIN_SHA"/);
});

for (const flag of ['mobile', 'shared', 'workflowChange', 'pipelineControl']) {
  test('changed ' + flag + ' cannot take the backend-only profile', () => assert.deepEqual(releaseCertificationScope({ [flag]: true }), { deliveryTarget: 'IOS_OTA', certificationProfile: 'FULL' }));
}
test('backend, Admin and SQL keep their own gates without an invented Mobile test claim', () => assert.deepEqual(releaseCertificationScope({ database: true, admin: true, privilegedServer: true }), { deliveryTarget: 'PRODUCT', certificationProfile: 'BACKEND' }));

test('the actual manual binding accepts an immutable Main ancestor even when dispatch ran from a newer Main', () => {
  const root = mkdtempSync(join(tmpdir(), 'manual-certification-ancestor-'));
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    git(['init', '-qb', 'main']); git(['config', 'user.email', 'test@example.invalid']); git(['config', 'user.name', 'Test']);
    writeFileSync(join(root, 'source'), 'one'); git(['add', '.']); git(['commit', '-qm', 'one']); const requested = git(['rev-parse', 'HEAD']);
    writeFileSync(join(root, 'source'), 'two'); git(['commit', '-qam', 'two']); const main = git(['rev-parse', 'HEAD']);
    git(['update-ref', 'refs/remotes/origin/main', main]); git(['checkout', '--detach', requested]);
    const workflow = read('.github/workflows/manual-product-artifact-certification.yml');
    const block = workflow.split('      - name: Bind certification to immutable canonical Main ancestry')[1].split('      - uses:')[0];
    const script = block.split('        run: |\n')[1].split('\n').map(line => line.replace(/^          /, '')).join('\n');
    const wrapper = 'git() { if [ "$1" = fetch ]; then return 0; fi; command git "$@"; }\nset -e\n';
    execFileSync('bash', ['-c', wrapper + script], { cwd: root, env: { ...process.env, GITHUB_SHA: main, CANONICAL_MAIN_SHA: requested }, stdio: 'pipe' });
    git(['checkout', '--orphan', 'unrelated']); git(['commit', '--allow-empty', '-qm', 'unrelated']);
    assert.throws(() => execFileSync('bash', ['-c', wrapper + script], { cwd: root, env: { ...process.env, GITHUB_SHA: main, CANONICAL_MAIN_SHA: git(['rev-parse', 'HEAD']) }, stdio: 'pipe' }));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('unrelated Main commits cannot cancel the exact artifact a release is waiting for', () => {
  const risk = read('.github/workflows/risk-gate.yml');
  assert.match(risk, /group: risk-gate-v2-\$\{\{ github.event_name == 'push' && github.sha \|\| github.ref \}\}/);
  assert.match(risk, /cancel-in-progress: \$\{\{ github.event_name == 'pull_request' \}\}/);
});

test('prior receipt rejection tests execute in both the CI gate and the local delivery command', () => {
  const path = 'scripts/ci/resolve-prior-gates.test.mjs';
  assert.ok(JSON.parse(read('package.json')).scripts['ci:delivery-policy'].includes(path));
  assert.ok(read('.github/workflows/risk-gate.yml').split('\n  delivery-policy:')[1].split('\n  release-certification:')[0].includes(path));
});
