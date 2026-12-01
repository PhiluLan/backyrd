import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const QUALITY_POLICY = Object.freeze({
  version: 'nuknuk.training-quality@1',
  families: Object.freeze(['now', 'next-weekday', 'plus-90', 'plus-120', 'days', 'month-next-year', 'duration-not-delay', 'negated-delay']),
  pairedTailMaximum: 0.05,
  maximumLatencyRatio: 1.10,
});

export const REPAIR_QUALITY_POLICY = Object.freeze({...QUALITY_POLICY,version:'nuknuk.training-quality@2',families:Object.freeze([...QUALITY_POLICY.families,'booking-polarity','guidance-polarity','area-grounding','sequence-same-place','location-intent','group-age','context-no-extra-demand'])});
export const CONTINUATION_QUALITY_POLICY=Object.freeze({...REPAIR_QUALITY_POLICY,version:'nuknuk.training-quality@3',parentDevRetention:true,requiredControls:Object.freeze(['cto-05-booking-preference','cto-06-exhibition-negation','cto-07-warm-water','cto-10-sequence-same-place'])});
function policyFor(version){if(!version||version===QUALITY_POLICY.version)return QUALITY_POLICY;if(version===REPAIR_QUALITY_POLICY.version)return REPAIR_QUALITY_POLICY;if(version===CONTINUATION_QUALITY_POLICY.version)return CONTINUATION_QUALITY_POLICY;throw Error('unknown_quality_policy');}

// Exact one-sided paired sign test on discordant cases. Neither token loss nor
// the number of correct JSON documents is evidence of semantic improvement.
export function pairedTail(improved, regressed) {
  if (![improved, regressed].every(n => Number.isSafeInteger(n) && n >= 0) || improved + regressed > 10000) throw Error('invalid_pair_counts');
  const n = improved + regressed;
  if (!n || improved === 0) return 1;
  if (improved <= regressed) return 1 - pairedTail(regressed + 1, improved - 1);
  let logTerm = -n * Math.LN2;
  for (let k = 1; k <= improved; k++) logTerm += Math.log(n - k + 1) - Math.log(k);
  let total = Math.exp(logTerm), term = total;
  for (let k = improved; k < n; k++) {
    term *= (n - k) / (k + 1);
    total += term;
  }
  return Math.min(1, total);
}

function index(rows, label, valueKey, allowed) {
  if (!Array.isArray(rows)) throw Error(`${label}_missing`);
  const map = new Map();
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.id || map.has(row.id) || !allowed.includes(row[valueKey])) throw Error(`${label}_invalid_or_duplicate`);
    map.set(row.id, row[valueKey]);
  }
  return map;
}

function assessPhase(phase, name, reasons, policy=QUALITY_POLICY) {
  if (!phase || phase.mode !== 'FREE_GENERATION') {
    reasons.push(`${name}_FREE_GENERATION_REQUIRED`);
    return null;
  }
  if (name === 'TEST' && phase.holdoutStatus !== 'FRESH_LOCKED') reasons.push('FRESH_TEST_REQUIRED');
  if (phase.transportErrors?.baseline !== 0 || phase.transportErrors?.candidate !== 0) reasons.push(`${name}_CLEAN_TRANSPORT_REQUIRED`);
  if (!Array.isArray(phase.cases) || !phase.cases.length) throw Error(`${name}_cases_missing`);
  const cases = new Map(), scenarios = new Map();
  const groups = Object.fromEntries(policy.families.map(f => [f, { total: 0, baseline: 0, candidate: 0, locales: new Set() }]));
  for (const row of phase.cases) {
    if (!row || typeof row.id !== 'string' || !row.id || typeof row.query !== 'string' || !row.query.trim() || typeof row.scenarioGroup !== 'string' || !row.scenarioGroup || cases.has(row.id) || row.split !== name || !groups[row.family] || !['de', 'de-CH'].includes(row.locale)) throw Error(`${name}_case_inventory_invalid`);
    cases.set(row.id, row);
    groups[row.family].total++;
    groups[row.family].locales.add(row.locale);
  }
  const baseline = index(phase.baseline, `${name}_baseline`, 'ok', [true, false]);
  const candidate = index(phase.candidate, `${name}_candidate`, 'ok', [true, false]);
  for (const scores of [baseline, candidate]) {
    if (scores.size !== cases.size || [...scores.keys()].some(id => !cases.has(id))) throw Error(`${name}_incomplete_or_unpaired_scores`);
  }
  let improved = 0, regressed = 0, baselineCorrect = 0, candidateCorrect = 0;
  for (const [id, row] of cases) {
    const b = baseline.get(id), c = candidate.get(id);
    baselineCorrect += Number(b); candidateCorrect += Number(c);
    improved += Number(!b && c); regressed += Number(b && !c);
    groups[row.family].baseline += Number(b); groups[row.family].candidate += Number(c);
    const scenario = scenarios.get(row.scenarioGroup) ?? { baseline: 0, candidate: 0 };
    scenario.baseline += Number(b); scenario.candidate += Number(c); scenarios.set(row.scenarioGroup, scenario);
  }
  for (const [family, group] of Object.entries(groups)) {
    if (!group.total || group.locales.size !== 2) reasons.push(`${name}_COVERAGE_MISSING:${family}`);
    if (group.candidate < group.baseline) reasons.push(`${name}_FAMILY_REGRESSION:${family}`);
    delete group.locales;
  }
  if (name === 'TEST' && candidateCorrect <= baselineCorrect) reasons.push('TEST_NO_NET_GAIN');
  const scenarioImproved = [...scenarios.values()].filter(g => g.candidate > g.baseline).length;
  const scenarioRegressed = [...scenarios.values()].filter(g => g.candidate < g.baseline).length;
  const p = pairedTail(scenarioImproved, scenarioRegressed);
  if (name === 'TEST' && p > policy.pairedTailMaximum) reasons.push('TEST_GAIN_NOT_ESTABLISHED');
  return { total: cases.size, baselineCorrect, candidateCorrect, improved, regressed, scenarioImproved, scenarioRegressed, pairedScenarioTailProbability: p, groups };
}

function assessParentRetention(input,policy,reasons){
 if(!policy.parentDevRetention)return null;
 const parent=input.parentDev,dev=input.dev;
 if(!parent||parent.mode!=='FREE_GENERATION'||parent.transportErrors?.candidate!==0){reasons.push('DEV_PARENT_REFERENCE_REQUIRED');return null;}
 if(JSON.stringify(parent.cases)!==JSON.stringify(dev?.cases))throw Error('dev_parent_case_inventory_changed');
 const before=index(parent.candidate,'parent_dev_candidate','ok',[true,false]),after=index(dev.candidate,'dev_candidate','ok',[true,false]);
 if(before.size!==dev.cases.length||dev.cases.some(row=>!before.has(row.id)))throw Error('dev_parent_scores_incomplete');
 const groups={};for(const family of policy.families){const ids=dev.cases.filter(row=>row.family===family).map(row=>row.id);const previous=ids.filter(id=>before.get(id)).length,current=ids.filter(id=>after.get(id)).length;groups[family]={parent:previous,candidate:current};if(current<previous)reasons.push(`DEV_PARENT_FAMILY_REGRESSION:${family}`);}
 return {groups};
}

export function assessTrainingQuality(input) {
  const reasons = [];
  const report = { policy: QUALITY_POLICY, eligibleForPromotion: false, automaticActivation: false, reasons };
  try {
    if (!input || typeof input !== 'object') throw Error('quality_evidence_required');
    const policy=policyFor(input.policyVersion);report.policy=policy;
    report.dev = assessPhase(input.dev, 'DEV', reasons,policy);
    report.test = assessPhase(input.test, 'TEST', reasons,policy);
    report.parentRetention=assessParentRetention(input,policy,reasons);
    if (input.dev && input.test) {
      const ids = new Set(input.dev.cases?.map(row => row.id));
      const queries = new Set(input.dev.cases?.map(row => row.query?.normalize('NFKC').trim().toLocaleLowerCase('de-CH')));
      if (input.test.cases?.some(row => ids.has(row.id) || queries.has(row.query?.normalize('NFKC').trim().toLocaleLowerCase('de-CH')))) reasons.push('DEV_TEST_OVERLAP');
    }
    const before = index(input.controls?.baseline, 'control_baseline', 'status', ['PASS', 'FAIL', 'REVIEW']);
    const after = index(input.controls?.candidate, 'control_candidate', 'status', ['PASS', 'FAIL', 'REVIEW']);
    if (!before.size || before.size !== after.size || [...before.keys()].some(id => !after.has(id))) throw Error('control_inventory_unpaired');
    for (const [id, status] of after) {
      if (status === 'REVIEW') reasons.push(`CONTROL_REVIEW_REQUIRED:${id}`);
      if (before.get(id) === 'PASS' && status !== 'PASS') reasons.push(`CONTROL_REGRESSION:${id}`);
    }
    for(const id of policy.requiredControls??[])if(after.get(id)!=='PASS')reasons.push(`REQUIRED_CONTROL_NOT_FIXED:${id}`);
    for (const metric of ['meanSeconds', 'p95Seconds']) {
      const b = input.latency?.baseline?.[metric], c = input.latency?.candidate?.[metric];
      if (![b, c].every(n => typeof n === 'number' && Number.isFinite(n) && n > 0)) throw Error(`latency_invalid:${metric}`);
      if (c > b * QUALITY_POLICY.maximumLatencyRatio) reasons.push(`LATENCY_REGRESSION:${metric}`);
    }
  } catch (error) {
    reasons.push(`INVALID_EVIDENCE:${error.message}`);
  }
  report.eligibleForPromotion = reasons.length === 0;
  return report;
}

// DEV may veto TEST, but never establish release eligibility on its own.
export function assessDevReadiness(input){
 const reasons=[];let dev=null,parentRetention=null;
 try{const policy=policyFor(input.policyVersion);dev=assessPhase(input.dev,'DEV',reasons,policy);parentRetention=assessParentRetention(input,policy,reasons);}
 catch(error){reasons.push(`INVALID_EVIDENCE:${error.message}`);}
 return {testAllowed:reasons.length===0,eligibleForPromotion:false,automaticActivation:false,reasons,dev,parentRetention};
}

// Build evidence from completed native responses, not from caller-entered pass counts.
export async function buildTrainingEvidence(devRoot, testRoot) {
  const { evaluateTemporalAnswer } = await import('./nuknuk-temporal-evaluate.mjs');
  const { contentHash } = await import('../../packages/decision-vnext-core/dist/canonical.js');
  const json = async path => JSON.parse(await readFile(path, 'utf8'));
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  const bindings = {};let policyVersion=QUALITY_POLICY.version;
  async function loadPhase(root, name, bindingPrefix=name) {
    if (!root) return null;
    const cases = await json(resolve(root, 'cases.json'));
    const freeze = await json(resolve(root, 'freeze.json'));
    if (freeze.casesHash !== contentHash(cases)) throw Error('frozen_cases_changed');
    if(freeze.policyVersion)policyVersion=policyFor(freeze.policyVersion).version;
    const candidate=freeze.candidateKind??'r11';if(!['r11','r12','r13'].includes(candidate))throw Error('candidate_profile_invalid');
    const data = { mode: 'FREE_GENERATION', holdoutStatus: name === 'TEST' ? freeze.holdoutStatus ?? 'UNVERIFIED' : 'DEV', cases: cases.filter(row => !row.control), transportErrors: {} };
    for (const kind of ['r10', candidate]) {
      const receipt = await json(resolve(root, kind + '-receipt.json'));
      const requestRaw = await readFile(resolve(root, kind + '-requests.json'));
      const responseRaw = await readFile(resolve(root, kind + '-responses.jsonl'));
      if (receipt.requestsSha256 !== digest(requestRaw) || receipt.responsesSha256 !== digest(responseRaw) || receipt.completed !== cases.length) throw Error('native_receipt_changed_or_incomplete');
      const requests = JSON.parse(requestRaw), records = responseRaw.toString().trim().split('\n').map(JSON.parse);
      const byId = new Map(records.map(row => [row.id, row]));
      if (records.length !== cases.length || byId.size !== records.length || requests.length !== cases.length) throw Error('native_inventory_incomplete_or_duplicate');
      for (let i = 0; i < cases.length; i++) {
        const request = requests[i], record = byId.get(cases[i].id);
        if (request.id !== cases[i].id || !record || record.requestSha256 !== digest(JSON.stringify(request.body))) throw Error('native_request_identity_changed');
        if (!Number.isFinite(record.seconds) || record.seconds <= 0) throw Error('native_latency_invalid');
      }
      const key = kind === 'r10' ? 'baseline' : 'candidate';
      data[key] = data.cases.map(row => ({ id: row.id, ok: evaluateTemporalAnswer(row, byId.get(row.id), { kind:kind==='r10'?(freeze.baselineProtocol??kind):(freeze.candidateProtocol??kind), model: `nuknuk-9b-${kind}` }).ok }));
      data.transportErrors[key] = records.filter(row => row.status !== 200).length;
      bindings[bindingPrefix + '-' + kind] = { adapterSha256: receipt.adapterSha256, requestsSha256: digest(requestRaw), responsesSha256: digest(responseRaw), casesHash: freeze.casesHash };
      if (name === 'TEST') {
        const values = records.map(row => row.seconds).sort((a,b) => a-b);
        data[key + 'Latency'] = { meanSeconds: values.reduce((a,b) => a+b, 0) / values.length, p95Seconds: values[Math.ceil(.95 * values.length) - 1] };
      }
    }
    return data;
  }
  const dev = await loadPhase(devRoot, 'DEV'), test = await loadPhase(testRoot, 'TEST');
  const selectedPolicy=policyVersion;let parentDev=null;
  if(devRoot){const freeze=await json(resolve(devRoot,'freeze.json'));if(freeze.parentDevRoot){if(resolve(freeze.parentDevRoot)===resolve(devRoot))throw Error('parent_dev_root_is_current_candidate');const parentFreeze=await json(resolve(freeze.parentDevRoot,'freeze.json'));if(parentFreeze.candidateKind!==freeze.parentDevKind||digest(await readFile(resolve(freeze.parentDevRoot,freeze.parentDevKind+'-receipt.json')))!==freeze.parentDevReceiptSha256)throw Error('parent_dev_receipt_changed');parentDev=await loadPhase(resolve(freeze.parentDevRoot),'DEV','PARENT_DEV');if(bindings['PARENT_DEV-'+freeze.parentDevKind].adapterSha256!==freeze.parentDevAdapterSha256)throw Error('parent_dev_adapter_changed');}}
  policyVersion=selectedPolicy;
  if(!testRoot)return {policyVersion,dev,parentDev,bindings};
  const controls = {};
  const candidate=(await json(resolve(testRoot,'freeze.json'))).candidateKind??'r11';
  const allCases = await json(resolve(testRoot, 'cases.json'));
  const expected = new Set(allCases.filter(row => row.control).map(row => row.id));
  for (const kind of ['r10', candidate]) {
    const reviewRaw = await readFile(resolve(testRoot, kind + '-control-review.json'));
    const review = JSON.parse(reviewRaw);
    const rows = review.reviews.map(row => ({ id: row.id, status: typeof row.understandingPassed === 'boolean' ? row.understandingPassed ? 'PASS' : 'FAIL' : row.understandingReview }));
    if (rows.length !== expected.size || rows.some(row => !expected.has(row.id))) throw Error('semantic_control_inventory_mismatch');
    controls[kind === 'r10' ? 'baseline' : 'candidate'] = rows;
    bindings[kind + '-semanticReviewSha256'] = digest(reviewRaw);
  }
  const latency = { baseline: test.baselineLatency, candidate: test.candidateLatency };
  delete test.baselineLatency; delete test.candidateLatency;
  bindings.evaluatorSha256 = digest(await readFile(new URL('./nuknuk-temporal-evaluate.mjs', import.meta.url)));
  return { policyVersion, dev, parentDev, test, controls, latency, bindings, testUse: 'first sealed inference only; exposed tests cannot be reused to select another candidate' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [mode, a, b, c] = process.argv.slice(2);
  if (mode === 'build' && a && b && c) {
    const evidence = await buildTrainingEvidence(a === '-' ? null : resolve(a), resolve(b));
    await writeFile(c, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  } else if (mode === 'dev-gate' && a && b) {
    const evidence=await buildTrainingEvidence(resolve(a),null);const report={...assessDevReadiness(evidence),bindings:evidence.bindings};
    await writeFile(b,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({testAllowed:report.testAllowed,reasons:report.reasons}));process.exitCode=report.testAllowed?0:2;
  } else if (mode === 'assess' && a && b) {
    const raw = await readFile(a);
    const report = { ...assessTrainingQuality(JSON.parse(raw)), evidenceSha256: createHash('sha256').update(raw).digest('hex') };
    await writeFile(b, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ eligibleForPromotion: report.eligibleForPromotion, reasons: report.reasons }));
    process.exitCode = report.eligibleForPromotion ? 0 : 2;
  } else throw Error('Usage: build DEV_DIR|- TEST_DIR new-evidence.json | assess evidence.json new-verdict.json');
}
