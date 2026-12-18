export interface TrustedWorkspaceRecord {
  path: string;
  trustedAtMs: number;
}

const TRUSTED_KEY = 'mateone.trustedWorkspaces.v1';
const TRUST_ENABLED_KEY = 'mateone.workspaceTrustEnabled.v1';

export function normalizeWorkspacePath(dir: string): string {
  const clean = dir.trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (!clean || clean === '/') return clean;
  return clean.replace(/\/+$/, '');
}

export function readWorkspaceTrustEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    const raw = localStorage.getItem(TRUST_ENABLED_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setWorkspaceTrustEnabled(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TRUST_ENABLED_KEY, enabled ? 'true' : 'false');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mateone:workspace-trust-changed'));
    }
  } catch {
    // ignore storage errors
  }
}

export function listTrustedWorkspaces(): TrustedWorkspaceRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(TRUSTED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TrustedWorkspaceRecord =>
        Boolean(item && typeof item === 'object' && typeof (item as TrustedWorkspaceRecord).path === 'string'),
    );
  } catch {
    return [];
  }
}

function writeTrustedWorkspaces(items: TrustedWorkspaceRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TRUSTED_KEY, JSON.stringify(items));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mateone:workspace-trust-changed'));
    }
  } catch {
    // ignore storage errors
  }
}

export function isWorkspaceTrusted(dir: string): boolean {
  const target = normalizeWorkspacePath(dir);
  if (!target || target === '.') return false;
  const trusted = listTrustedWorkspaces();
  return trusted.some((rec) => {
    const root = normalizeWorkspacePath(rec.path);
    if (!root) return false;
    if (root === '/') return target.startsWith('/');
    return target === root || target.startsWith(`${root}/`);
  });
}

export function trustWorkspace(dir: string, nowMs = Date.now()): TrustedWorkspaceRecord[] {
  const norm = normalizeWorkspacePath(dir);
  if (!norm || norm === '.') return listTrustedWorkspaces();
  const current = listTrustedWorkspaces().filter(
    (rec) => normalizeWorkspacePath(rec.path) !== norm,
  );
  const next = [{ path: norm, trustedAtMs: nowMs }, ...current];
  writeTrustedWorkspaces(next);
  return next;
}

export function revokeWorkspaceTrust(dir: string): TrustedWorkspaceRecord[] {
  const norm = normalizeWorkspacePath(dir);
  const next = listTrustedWorkspaces().filter(
    (rec) => normalizeWorkspacePath(rec.path) !== norm,
  );
  writeTrustedWorkspaces(next);
  return next;
}

export function clearAllTrustedWorkspaces(): void {
  writeTrustedWorkspaces([]);
}

export function needsWorkspaceTrustPrompt(params: {
  workspaceRoot: string;
  isLocalCliOrTool: boolean;
  permissionMode: string;
}): boolean {
  if (!params.isLocalCliOrTool) return false;
  if (params.permissionMode === 'plan') return false;
  if (!readWorkspaceTrustEnabled()) return false;
  const norm = normalizeWorkspacePath(params.workspaceRoot);
  if (!norm || norm === '.') return false;
  return !isWorkspaceTrusted(norm);
}
