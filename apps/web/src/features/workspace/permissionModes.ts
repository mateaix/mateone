import { getConnectionConfig } from '../../lib/connection';

export type WorkspacePermissionMode =
  | 'default'
  | 'auto'
  | 'bypassPermissions'
  | 'plan'
  | 'acceptEdits';

export const PRIMARY_PERMISSION_MODES: readonly ('default' | 'auto' | 'bypassPermissions')[] = [
  'default',
  'auto',
  'bypassPermissions',
];

export const ALL_PERMISSION_MODES: readonly ('default' | 'auto' | 'bypassPermissions' | 'plan')[] = [
  'default',
  'auto',
  'bypassPermissions',
  'plan',
];

export function normalizeWorkspacePermissionMode(raw: unknown): WorkspacePermissionMode {
  if (raw === 'default' || raw === 'auto' || raw === 'bypassPermissions' || raw === 'plan') {
    return raw;
  }
  if (raw === 'acceptEdits') {
    // Map legacy acceptEdits cleanly onto auto-approval semantics.
    return 'auto';
  }
  return 'default';
}

export function cycleWorkspacePermissionMode(
  current: WorkspacePermissionMode,
): WorkspacePermissionMode {
  if (current === 'default') return 'auto';
  if (current === 'auto' || current === 'acceptEdits') return 'bypassPermissions';
  return 'default';
}

export type AutoReviewVerdict = 'allow' | 'ask' | 'block';

export interface AutoReviewDecision {
  verdict: AutoReviewVerdict;
  risk: string;
  reason: string;
  source: 'deterministic' | 'model' | 'fallback' | string;
}

export async function evaluateAutoPermissionViaRuntime(input: {
  kind: string;
  title: string;
  detail?: string;
  workspaceRoot?: string;
  userIntent?: string;
  harness?: string;
  signal?: AbortSignal;
}): Promise<AutoReviewDecision> {
  const base = (getConnectionConfig().localRuntimeUrl || 'http://127.0.0.1:8082').replace(/\/+$/, '');
  const ctrl = new AbortController();
  const external = input.signal;
  const onAbort = () => ctrl.abort();
  if (external) {
    if (external.aborted) ctrl.abort();
    else external.addEventListener('abort', onAbort, { once: true });
  }
  const timer = globalThis.setTimeout(() => ctrl.abort(), 7_500);
  try {
    const res = await fetch(`${base}/v1/permissions/evaluate-auto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        kind: input.kind,
        title: input.title,
        detail: input.detail ?? '',
        workspaceRoot: input.workspaceRoot,
        userIntent: input.userIntent,
        harness: input.harness,
        bridgeUrl: getConnectionConfig().localBridgeUrl,
      }),
    });
    if (!res.ok) {
      return {
        verdict: 'ask',
        risk: 'medium',
        reason: `Auto-review HTTP ${res.status}`,
        source: 'fallback',
      };
    }
    const data = (await res.json()) as Partial<AutoReviewDecision>;
    if (data.verdict === 'allow' || data.verdict === 'ask' || data.verdict === 'block') {
      return {
        verdict: data.verdict,
        risk: data.risk ?? 'medium',
        reason: data.reason ?? '',
        source: data.source ?? 'model',
      };
    }
    return {
      verdict: 'ask',
      risk: 'medium',
      reason: 'Invalid auto-review payload',
      source: 'fallback',
    };
  } catch {
    return {
      verdict: 'ask',
      risk: 'medium',
      reason: 'Auto-review classifier unavailable',
      source: 'fallback',
    };
  } finally {
    globalThis.clearTimeout(timer);
    external?.removeEventListener('abort', onAbort);
  }
}

export function isReadOnlyToolName(toolName: string): boolean {
  const lower = (toolName ?? '').trim().toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('read') ||
    lower.includes('list') ||
    lower.includes('search') ||
    lower.includes('find') ||
    lower.includes('grep') ||
    lower.includes('glob') ||
    lower.includes('stat') ||
    lower.includes('inspect') ||
    lower.includes('status') ||
    lower.includes('diff') ||
    lower.includes('log') ||
    lower.includes('get_') ||
    lower.includes('fetch_') ||
    lower.includes('snapshot') ||
    lower.includes('discover') ||
    lower.includes('explain')
  );
}
