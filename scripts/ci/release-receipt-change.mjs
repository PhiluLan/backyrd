import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual as equal } from 'node:util';

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }).trim();
const read = (root, sha, path) => JSON.parse(git(root, ['show', `${sha}:${path}`]));
const metadata = ['delivery/production-state.json', 'delivery/product-authority-v1.json'];
const sha = /^[a-f0-9]{40}$/, hash = /^[a-f0-9]{64}$/;

// This is a classification proof, not deployment authority. Only immutable
// historical records may be added. Unknown transitions keep full certification.
export function classifyReleaseReceiptChange({ root, baseSha, headSha, changedFiles }) {
  try {
    if (!changedFiles.includes(metadata[0]) || !changedFiles.includes(metadata[1]) || !changedFiles.every(path => metadata.includes(path) || /^docs\/.*\.md$/.test(path))) return null;
    const beforeState = read(root, baseSha, metadata[0]), afterState = read(root, headSha, metadata[0]);
    const before = read(root, baseSha, metadata[1]), after = read(root, headSha, metadata[1]);
    const stateWithoutSupabase = ({ supabase, ...rest }) => rest;
    if (!equal(stateWithoutSupabase(beforeState), stateWithoutSupabase(afterState))) return null;
    const oldState = beforeState.supabase, newState = afterState.supabase;
    const receipts = [];
    const transitions = (oldDoc, newDoc, authority) => {
      for (const [key, value] of Object.entries(oldDoc)) {
        if (equal(value, newDoc[key])) continue;
        // The only removable authority is a completed delivery scope, archived
        // byte-for-byte. No migration/grant/runtime authority can be rewritten.
        if (newDoc[key] !== undefined || !/^(?:additiveProductMigrationScope|\w+DeliveryScope)$/.test(key)) return false;
        if (!Object.entries(newDoc).some(([name, archived]) => /^completed\w+Scope$/.test(name) && oldDoc[name] === undefined && equal(archived, value))) return false;
      }
      for (const [key, value] of Object.entries(newDoc)) {
        if (oldDoc[key] !== undefined) continue;
        if (/^completed\w+Scope$/.test(key) && Object.entries(oldDoc).some(([name, prior]) => newDoc[name] === undefined && equal(prior, value))) continue;
        if (authority && key === 'codeOnlyDeliveryScope') {
          // Restore only a previously reviewed Main-ancestor declaration. A
          // new or expanded function list requires the normal full path.
          const history = git(root, ['log', '-30', '--format=%H', baseSha, '--', metadata[1]]).split('\n');
          if (!history.some(rev => equal(read(root, rev, metadata[1]).codeOnlyDeliveryScope, value))) return false;
          continue;
        }
        if (!/^[a-zA-Z]\w*Release$/.test(key) || value?.status !== 'APPLIED_AND_VERIFIED' || !sha.test(value.sourceSha ?? '') || !hash.test(value.manifestHash ?? '') || !hash.test(value.auditHash ?? '') || !Number.isSafeInteger(value.deploymentRunId) || value.deploymentRunId <= 0 || !Number.isSafeInteger(value.certificationRunId) || value.certificationRunId <= 0) return false;
        if (!equal(authority ? newState[key] : after[key], value)) return false;
        git(root, ['merge-base', '--is-ancestor', value.sourceSha, baseSha]);
        if (authority) receipts.push({ key, ...value });
      }
      return true;
    };
    if (!transitions(before, after, true) || !transitions(oldState, newState, false) || receipts.length === 0) return null;
    return { contractVersion: 'backyrd.receipt-only-change@1', receipts };
  } catch { return null; }
}
