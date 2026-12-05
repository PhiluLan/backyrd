import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
export const backendPaths = ['package.json', 'package-lock.json', 'supabase/functions/', 'supabase/migrations/', 'supabase/config.toml', 'supabase/auth/', 'packages/', 'decision-lab/src/'];
const dependencyFields = ['name', 'version', 'dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'overrides', 'workspaces', 'packageManager', 'engines'];
export function runtimeInput(root, ref, paths) {
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
  const rows = git(['ls-tree', '-rz', '--full-tree', ref]).split('\0').filter(Boolean).flatMap(row => {
    const path = row.slice(row.indexOf('\t') + 1);
    if (!paths.some(prefix => path === prefix || path.startsWith(prefix))) return [];
    if (/(^|\/)(?:__tests__|test|tests|type-tests|docs|scripts)\//.test(path) || /\.(?:test|spec)\.[^.]+$/.test(path) || /\.(?:md|snap)$/.test(path)) return [];
    // Root release commands do not alter a client bundle. Dependency graph,
    // overrides and lockfiles do; retain those rather than every script alias.
    if (path === 'package.json') {
      const pkg = JSON.parse(git(['show', `${ref}:${path}`]));
      return [JSON.stringify({ path, dependencies: Object.fromEntries(dependencyFields.filter(key => pkg[key] !== undefined).map(key => [key, pkg[key]])) })];
    }
    return [row];
  }).sort();
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
export function surfacePaths(surface) {
  const common = ['package.json', 'package-lock.json', 'packages/'];
  if (surface === 'admin') return [...common, 'admin-dashboard/'];
  if (surface === 'web') return [...common, 'web/'];
  if (surface === 'ios') return [...common, 'mobile/'];
  throw Error('release_surface_unknown');
}
