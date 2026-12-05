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
    if (path === 'package.json' || path.endsWith('/package.json')) {
      const pkg = JSON.parse(git(['show', `${ref}:${path}`]));
      if (path === 'package.json') {
        const buildScripts = Object.fromEntries(Object.entries(pkg.scripts ?? {}).filter(([key]) => /build|prepare|install/.test(key) && !key.startsWith('release:')));
        return [JSON.stringify({ path, dependencies: Object.fromEntries(dependencyFields.filter(key => pkg[key] !== undefined).map(key => [key, pkg[key]])), buildScripts })];
      }
      pkg.scripts = Object.fromEntries(Object.entries(pkg.scripts ?? {}).filter(([key]) => !/^(?:test|ci)(?::|$)|^release:ota:/.test(key)));
      return [JSON.stringify({ path, package: pkg })];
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

// Resolve actual workspace consumers rather than treating every server package
// as an iPhone dependency. Read both revisions independently: adding/removing a
// dependency changes the fingerprint even when the other package stays equal.
export function clientRuntimePaths(root, ref, surface) {
  const base = { admin: 'admin-dashboard/', web: 'web/', ios: 'mobile/' }[surface];
  if (!base) throw Error('release_surface_unknown');
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
  const paths = git(['ls-tree', '-r', '--name-only', ref]).trim().split('\n');
  const packageDirs = paths.filter(path => /^packages\/.+\/package\.json$/.test(path)).map(path => path.slice(0, -'package.json'.length));
  const packageByName = new Map(packageDirs.map(dir => [JSON.parse(git(['show', `${ref}:${dir}package.json`])).name, dir]));
  const included = new Set([base]);
  const contents = new Map();
  let changed = true;
  while (changed) {
    changed = false;
    const add = dir => { if (dir && !included.has(dir)) { included.add(dir); changed = true; } };
    for (const path of paths) {
      if (!(path === 'tsconfig.json' || [...included].some(dir => path.startsWith(dir))) || !/\.(?:json|[cm]?[jt]sx?)$/.test(path) || /(?:^|\/)(?:test|tests|__tests__|type-tests|scripts)\//.test(path)) continue;
      let text = contents.get(path);
      if (text === undefined) { text = git(['show', `${ref}:${path}`]); contents.set(path, text); }
      if (path.endsWith('/package.json')) {
        const pkg = JSON.parse(text);
        for (const name of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies })) add(packageByName.get(name));
      }
      for (const match of text.matchAll(/["']([^"'\n]+)["']/g)) {
        const specifier = match[1];
        add(packageByName.get(specifier.split('/').slice(0, 2).join('/')));
        if (!specifier.startsWith('.')) continue;
        const target = new URL(specifier, `file:///${path}`).pathname.slice(1);
        add(packageDirs.find(dir => target === dir.slice(0, -1) || target.startsWith(dir)));
      }
      // Unknown dynamic workspace imports must over-include rather than omit
      // an executable dependency. This costs a deployment, never correctness.
      if (/\b(?:import|require)\s*\(\s*[^'"\s]/.test(text)) for (const dir of packageDirs) add(dir);
    }
  }
  return ['package.json', 'package-lock.json', 'tsconfig.json', '.npmrc', ...included];
}
