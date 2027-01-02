export interface DiffRepoOption {
  path: string;
  label: string;
  kind: 'root' | 'subrepo' | 'extra-dir';
}

export function normalizeRepoPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed === '/') return '/';
  return trimmed.replace(/\/+$/, '') || '/';
}

function basenameOfPath(path: string): string {
  const norm = normalizeRepoPath(path);
  if (!norm || norm === '/') return norm || '.';
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) || norm : norm;
}

function parentDirOfPath(path: string): string {
  const norm = normalizeRepoPath(path);
  if (!norm || norm === '/' || norm === '.') return '';
  const idx = norm.lastIndexOf('/');
  if (idx <= 0) return '';
  return norm.slice(0, idx);
}

/**
 * Build deduplicated repository quick-switcher options for the Diff inspector.
 * Includes the current workspace root first, then nested or sibling managed projects
 * sharing the same parent directory, and finally any extra attached directories.
 */
export function buildDiffRepoOptions(params: {
  workspaceRoot: string;
  extraDirs: readonly string[];
  managedProjects: ReadonlyArray<{ rootPath: string; name?: string }>;
}): DiffRepoOption[] {
  const root = normalizeRepoPath(params.workspaceRoot);
  if (!root || root === '.') return [];

  const seen = new Set<string>();
  const options: DiffRepoOption[] = [];

  const rootProject = params.managedProjects.find(
    (p) => normalizeRepoPath(p.rootPath) === root,
  );
  seen.add(root);
  options.push({
    path: root,
    label: rootProject?.name?.trim() || basenameOfPath(root),
    kind: 'root',
  });

  const rootParent = parentDirOfPath(root);
  const hasMeaningfulParent = Boolean(
    rootParent && rootParent !== '/' && rootParent.includes('/', 1),
  );

  for (const project of params.managedProjects) {
    const p = normalizeRepoPath(project.rootPath);
    if (!p || p === '.' || seen.has(p)) continue;
    const isChild = root !== '/' && p.startsWith(`${root}/`);
    const projParent = parentDirOfPath(p);
    const isSibling = hasMeaningfulParent && projParent === rootParent;
    if (!isChild && !isSibling) continue;
    seen.add(p);
    options.push({
      path: p,
      label: project.name?.trim() || basenameOfPath(p),
      kind: 'subrepo',
    });
  }

  for (const rawDir of params.extraDirs) {
    const dir = normalizeRepoPath(rawDir);
    if (!dir || dir === '.' || seen.has(dir)) continue;
    seen.add(dir);
    options.push({
      path: dir,
      label: basenameOfPath(dir),
      kind: 'extra-dir',
    });
  }

  return options;
}
