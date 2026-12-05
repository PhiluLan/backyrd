import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
// Only factual operations reports are excluded. Policies, tests, workflows,
// native assets, dependencies, permissions and all runtime inputs stay bound.
export const reportOnlyInput = path => path === 'docs/operations/RELEASE_PROCESS_OPTIMIZATION.md'
  || /^docs\/operations\/releases\/.*\.md$/.test(path);
export function productTestInput(root, ref) {
  const records = execFileSync('git', ['ls-tree', '-rz', '--full-tree', ref], { cwd: root, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }).split('\0').filter(Boolean)
    .map(record => { const [header, ...path] = record.split('\t'); return { header, path: path.join('\t') }; })
    .filter(({ path }) => !reportOnlyInput(path)).sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return createHash('sha256').update(JSON.stringify({ contractVersion: 'backyrd.product-test-input@1', records })).digest('hex');
}
