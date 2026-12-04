// Real built Admin UI, with synthetic browser transport. No production access.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { draftUnderstandingDataset } from '../../scripts/decision-diagnostics/nuknuk-understanding-cases.mjs';
const root = resolve(new URL('..', import.meta.url).pathname);
const probe = createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r));
const port = probe.address().port; await new Promise(r => probe.close(r));
const server = spawn(process.execPath, [resolve(root, 'node_modules/next/dist/bin/next'), 'start', '--port', String(port), '--hostname', '127.0.0.1'], {
  cwd: root, env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ci-public-placeholder' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = ''; server.stdout.on('data', v => logs += v); server.stderr.on('data', v => logs += v);
const browser = await chromium.launch({ headless: true });
const id = '23000000-0000-4000-8000-000000000001', subject = '13000000-0000-4000-8000-000000000001';
const original = draftUnderstandingDataset().cases[0];
const snapshot = { version: 1, query: original.content.query, meaning: original.content.target.meaning,
  reference: original.content.reference, interpretation: { targetCity: 'Basel', primaryIntent: 'EAT' },
  candidates: [{ presentation: { name: 'Synthetisches Restaurant', locality: 'Basel' } }] };
const learning = { snapshot, correction: 'Bitte den Anlass und die Gruppe beachten.', kind: 'understanding', training_allowed: true,
  consent_active: true, disposition: 'pending', package: null, revision: 0, history: [] };
const now = Math.floor(Date.now() / 1000), encode = v => Buffer.from(JSON.stringify(v)).toString('base64url');
const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: subject, role: 'authenticated', exp: now + 3600, iat: now })}.fixture`;
const session = { access_token: token, refresh_token: 'fixture', expires_at: now + 3600, expires_in: 3600, token_type: 'bearer',
  user: { id: subject, aud: 'authenticated', role: 'authenticated', email: 'synthetic@invalid', app_metadata: {}, user_metadata: {} } };
let conflict = true;
let page;
const writes = [], ordinaryWrites = [], unexpected = [];
let ordinaryRevision = 0, ordinaryNote = '', ordinaryStatus = 'new';
try {
  const url = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(url)).ok) { ready = true; break; } } catch { /* local startup only */ }
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(ready, `Local Admin did not start: ${logs}`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  await context.addInitScript(value => localStorage.setItem('sb-example-auth-token', JSON.stringify(value)), session);
  await context.route('**/*', async route => {
    const request = route.request(), requestUrl = new URL(request.url()), path = requestUrl.pathname;
    const send = value => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(value) });
    if (requestUrl.origin === url && path === '/api/feedback/learning-review') {
      const body = request.postDataJSON(); writes.push(body);
      if (conflict) {
        learning.revision = 1;
        learning.package = { ...body.package, scenario_group: original.scenarioGroup };
        return route.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"feedback_revision_conflict"}' });
      }
      learning.revision++; learning.disposition = body.disposition; learning.package = body.package;
      learning.history.unshift({ revision: learning.revision, disposition: body.disposition, note: body.note, created_at: new Date().toISOString() });
      return send({ revision: learning.revision });
    }
    if (requestUrl.origin === url) return route.continue();
    if (requestUrl.origin !== 'https://example.invalid') { unexpected.push(request.url()); return route.abort(); }
    if (path === '/auth/v1/user') return send(session.user);
    if (path === '/auth/v1/token') return send(session);
    if (path === '/rest/v1/rpc/admin_is_admin_v1') return send(true);
    if (path === '/rest/v1/rpc/admin_product_feedback_learning_detail_v1') return send(learning);
    if (path === '/rest/v1/rpc/admin_review_product_feedback_v1') {
      const body = request.postDataJSON(); ordinaryWrites.push(body);
      ordinaryRevision++; ordinaryStatus = body.p_status; ordinaryNote = body.p_note;
      return send(ordinaryRevision);
    }
    if (path === '/rest/v1/rpc/admin_product_feedback_detail_v1') return send({ feedback: {
      id, surface: 'profile', sentiment: 'almost', message: 'Originales Beta-Feedback bleibt unverändert.',
      created_at: '2026-11-30T10:00:00Z', review_status: ordinaryStatus, issue_kind: null, issue_ref: '', internal_note: ordinaryNote,
      review_revision: ordinaryRevision, reviewed_at: null, decision_id: 'decision-fixture', decision_context: null,
      client_context: { platform: 'ios', app_version: '1.1.1', update_id: null },
    }, history: [] });
    if (path === '/rest/v1/rpc/admin_list_product_feedback_v2') return send({ rows: [], summary: { total: 0, new: 0, reviewing: 0, done: 0, helpful: 0, almost: 0, not_helpful: 0 }, page_size: 30 });
    return send([]);
  });
  page = await context.newPage(); page.setDefaultTimeout(15000);
  await page.goto(`${url}/feedback/${id}`);
  await page.getByRole('heading', { name: 'Feedback prüfen', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Was wollte die Person – und was kam an?', exact: true }).waitFor();
  await page.getByText(learning.correction, { exact: true }).waitFor();
  const query = page.getByLabel('Deidentifizierte Trainingsanfrage', { exact: true });
  assert.equal(await query.isVisible(), false, 'technical training fields stay collapsed');
  assert.equal(await page.getByText('Vorhaben: nicht angegeben', { exact: true }).count(), 0);
  await page.getByLabel('Status', { exact: true }).selectOption('done');
  await page.getByRole('button', { name: 'Prüfung speichern', exact: true }).click();
  assert.equal(ordinaryWrites.length, 0, 'closing a review still requires a reason');
  await page.getByLabel('Dein Prüfergebnis', { exact: true }).fill('Anfrage und Korrektur verglichen; Ort und Gruppenwunsch bestätigt.');
  await page.getByRole('button', { name: 'Prüfung speichern', exact: true }).click();
  await page.getByText('Prüfung gespeichert. Für ein Modelltraining bleibt eine separate fachliche Freigabe erforderlich.', { exact: true }).waitFor();
  await page.getByText(learning.correction, { exact: true }).waitFor();
  assert.equal(ordinaryWrites.length, 1); assert.equal(ordinaryWrites[0].p_expected_revision, 0);
  assert.equal(writes.length, 0, 'ordinary review never grants training approval');
  assert.equal(await query.isVisible(), false);
  const directory = process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR;
  if (directory) { await mkdir(directory, { recursive: true }); await page.screenshot({ path: resolve(directory, 'admin-feedback-guided-1440.png'), fullPage: true }); }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'guided review fits narrow screens');
  if (directory) await page.screenshot({ path: resolve(directory, 'admin-feedback-guided-390.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByText('Expertenbereich: Trainingsfall vorbereiten und freigeben', { exact: true }).click();
  assert.equal(await query.inputValue(), original.content.query);
  await page.getByLabel('Korrigierter Zielwert (vollständiges meaning und moment)', { exact: true }).fill(JSON.stringify(original.content.target));
  await page.getByLabel('Szenariogruppe für getrennte Trainings- und Testfälle', { exact: true }).fill(`${original.scenarioGroup}-review`);
  await page.getByLabel('Entscheidung', { exact: true }).selectOption('approved');
  await page.getByLabel('Bedeutung und Relevanz nach menschlichem Bewertungsmaßstab geprüft', { exact: true }).check();
  await page.getByLabel('Persönliche Angaben entfernt, Herkunft und Szenariogruppe geprüft', { exact: true }).check();
  await page.getByLabel('Begründung', { exact: true }).fill('Bedeutung und Datenschutz im synthetischen Fall geprüft.');
  await page.getByRole('button', { name: 'Lernfall prüfen und speichern', exact: true }).click();
  await page.getByText('Inzwischen geändert. Deine Eingaben bleiben erhalten; lade zuerst den aktuellen Stand.', { exact: false }).waitFor();
  assert.equal(await query.inputValue(), original.content.query);
  assert.equal(await page.getByRole('button', { name: 'Lernfall prüfen und speichern', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: 'Aktuellen Stand laden', exact: true }).click();
  await page.getByText('Aktueller Stand geladen. Dein Entwurf bleibt erhalten. Vergleiche den Serverstand und bestätige die Prüfungen erneut.', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Szenariogruppe für getrennte Trainings- und Testfälle', { exact: true }).inputValue(), `${original.scenarioGroup}-review`);
  await page.getByLabel('Bedeutung und Relevanz nach menschlichem Bewertungsmaßstab geprüft', { exact: true }).check();
  await page.getByLabel('Persönliche Angaben entfernt, Herkunft und Szenariogruppe geprüft', { exact: true }).check();
  conflict = false;
  await page.getByRole('button', { name: 'Lernfall prüfen und speichern', exact: true }).click();
  await page.getByText('Prüfung gespeichert. Ein späterer Export prüft Schema, Einwilligung und Gültigkeit erneut.', { exact: true }).waitFor();
  await page.getByText('Originales Beta-Feedback bleibt unverändert.', { exact: true }).waitFor();
  assert.equal(writes.length, 2); assert.equal(writes[1].revision, 1);
  if (directory) await page.screenshot({ path: resolve(directory, 'admin-beta-feedback.png'), fullPage: true });
  await query.fill(`${original.content.query} `);
  assert.equal(await page.getByLabel('Bedeutung und Relevanz nach menschlichem Bewertungsmaßstab geprüft', { exact: true }).isChecked(), false);
  assert.equal(await page.getByLabel('Persönliche Angaben entfernt, Herkunft und Szenariogruppe geprüft', { exact: true }).isChecked(), false);
  assert.equal(await page.getByRole('button', { name: 'Lernfall prüfen und speichern', exact: true }).isDisabled(), true);
  learning.snapshot = null;
  await page.reload();
  await page.getByText('Die ursprüngliche Anfrage und das genaue Verständnis sind nicht mehr verfügbar oder wurden nicht aufgezeichnet. Fehlende Angaben werden nicht rekonstruiert.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Prüfung speichern', exact: true }).waitFor();
  assert.equal(await query.isVisible(), false);
  assert.deepEqual(unexpected, []);
  // Reuse this built, synthetic-only Admin server for the community critical path.
  const community = spawnSync(process.execPath, [resolve(root, '../node_modules/@playwright/test/cli.js'),
    'test', '--config', resolve(root, 'playwright.config.ts')], {
    cwd: root, env: { ...process.env, BACKYRD_ADMIN_TEST_URL: url }, stdio: 'inherit',
  });
  assert.equal(community.status, 0, 'Admin community-content browser acceptance failed');
  process.stdout.write(JSON.stringify({ suite: 'admin-beta-feedback-ui', status: 'PASS', syntheticTransport: true,
    guidedReviewWithoutJson: true, normalReviewDoesNotApproveTraining: true, narrowLayout: true, missingSnapshotHonest: true, immutableOriginal: true, correctedTarget: true, staleRevisionPreservesDraft: true, editClearsReviewChecks: true, productionActions: 0 }) + '\n');
} catch (error) {
  if (page) { process.stderr.write((await page.locator('body').innerText()) + '\n');
    if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({ path: resolve(process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR, 'admin-beta-feedback-failure.png'), fullPage: true }); }
  throw error;
} finally { await browser.close(); server.kill('SIGTERM'); }
