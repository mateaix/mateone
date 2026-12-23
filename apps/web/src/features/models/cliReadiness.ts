import type { LocalCliHarnessInfo } from '../../lib/localRuntime';
import { HARNESS_OPTIONS } from '../orca/orcaTypes';
import type { LocalCliPeerPref } from './modelPrefs';

export interface ReadyHarnessOption {
  value: string;
  label: string;
  ready: boolean;
  available: boolean;
}

const PREFERRED_READY_ORDER = [
  'codex',
  'claude-code',
  'opencode',
  'gemini-cli',
  'kimi-code',
  'aider',
  'cursor-agent',
  'deepseek-harness',
  'qwen-code',
  'taiyi',
  'pi',
];

const PLACEHOLDER_SESSION_IDS = new Set(['draft-session', 'sess_orca_ui']);

export function isValidSessionId(sid: string | null | undefined): boolean {
  const trimmed = (sid ?? '').trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_SESSION_IDS.has(trimmed);
}

export function resolveWorkerWorktreePath(
  worktreePath: string,
  workspaceRoot: string,
): string {
  const wt = worktreePath.trim();
  if (!wt) return workspaceRoot.trim();
  if (wt.startsWith('/') || /^[A-Za-z]:[\\/]/.test(wt)) {
    return wt;
  }
  const root = workspaceRoot.trim().replace(/[\\/]+$/, '');
  if (!root || root === '.') return wt;
  const rel = wt.replace(/^\.[\\/]/, '');
  return `${root}/${rel}`;
}

export function isCliHarnessReady(
  h: LocalCliHarnessInfo,
  cliPrefsMap: Record<string, LocalCliPeerPref>,
): boolean {
  const pref = cliPrefsMap[h.kind];
  if (pref?.enabled === false) return false;
  const effectiveAvailable = h.available || Boolean(pref?.customBinaryPath?.trim());
  if (!effectiveAvailable) return false;
  return h.loggedIn || pref?.credentialMode === 'bridge';
}

export function buildReadyHarnessOptions(
  cliHarnesses: readonly LocalCliHarnessInfo[],
  cliPrefsMap: Record<string, LocalCliPeerPref>,
  labels: { ready: string; authNeeded: string; notInstalled: string },
  prefix?: string,
): ReadyHarnessOption[] {
  if (cliHarnesses.length === 0) {
    return HARNESS_OPTIONS.map((kind) => ({
      value: kind,
      label: `${prefix ?? ''}${kind}`,
      ready: false,
      available: false,
    }));
  }

  const byKind = new Map<string, LocalCliHarnessInfo>();
  for (const h of cliHarnesses) {
    byKind.set(h.kind, h);
  }
  for (const fallbackKind of HARNESS_OPTIONS) {
    if (!byKind.has(fallbackKind)) {
      byKind.set(fallbackKind, {
        kind: fallbackKind,
        binary: fallbackKind,
        displayName: fallbackKind,
        available: false,
        loggedIn: false,
        resolvedPath: null,
        version: null,
        installHint: null,
        loginCommand: null,
      });
    }
  }

  const options: ReadyHarnessOption[] = [];
  for (const h of byKind.values()) {
    const pref = cliPrefsMap[h.kind];
    const available = h.available || Boolean(pref?.customBinaryPath?.trim());
    const ready = isCliHarnessReady(h, cliPrefsMap);
    const statusLabel = ready
      ? labels.ready
      : available
        ? labels.authNeeded
        : labels.notInstalled;
    const baseName = h.displayName || h.kind;
    options.push({
      value: h.kind,
      label: `${prefix ?? ''}${baseName} · ${statusLabel}`,
      ready,
      available,
    });
  }

  options.sort((a, b) => {
    if (a.ready !== b.ready) return a.ready ? -1 : 1;
    if (a.available !== b.available) return a.available ? -1 : 1;
    const ai = PREFERRED_READY_ORDER.indexOf(a.value);
    const bi = PREFERRED_READY_ORDER.indexOf(b.value);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return a.label.localeCompare(b.label);
  });

  return options;
}

export function pickDefaultReadyHarness(
  cliHarnesses: readonly LocalCliHarnessInfo[],
  cliPrefsMap: Record<string, LocalCliPeerPref>,
  preferred?: string,
): string {
  if (preferred) {
    const match = cliHarnesses.find((h) => h.kind === preferred);
    if (match && isCliHarnessReady(match, cliPrefsMap)) return match.kind;
  }
  for (const kind of PREFERRED_READY_ORDER) {
    const match = cliHarnesses.find((h) => h.kind === kind);
    if (match && isCliHarnessReady(match, cliPrefsMap)) return match.kind;
  }
  const anyReady = cliHarnesses.find((h) => isCliHarnessReady(h, cliPrefsMap));
  if (anyReady) return anyReady.kind;
  const anyAvailable = cliHarnesses.find(
    (h) => h.available || Boolean(cliPrefsMap[h.kind]?.customBinaryPath?.trim()),
  );
  if (anyAvailable) return anyAvailable.kind;
  return preferred || 'codex';
}
