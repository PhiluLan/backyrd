import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
