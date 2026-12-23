import { describe, expect, it } from 'vitest';
import type { LocalCliHarnessInfo } from '../lib/localRuntime';
import {
  buildReadyHarnessOptions,
  isValidSessionId,
  pickDefaultReadyHarness,
  resolveWorkerWorktreePath,
} from '../features/models/cliReadiness';
import { BUILTIN_SLASH_COMMANDS } from '../features/workspace/composerPalette';

function mkCli(
  kind: string,
  displayName: string,
  available: boolean,
  loggedIn: boolean,
): LocalCliHarnessInfo {
  return {
    kind,
    binary: kind,
    displayName,
    available,
    loggedIn,
    resolvedPath: available ? `/usr/local/bin/${kind}` : null,
    version: available ? '1.0.0' : null,
    installHint: null,
    loginCommand: null,
  };
}

describe('Round 2: CLI readiness, /team, and Orca path/session guards', () => {
  const labels = { ready: 'Ready', authNeeded: 'Auth needed', notInstalled: 'Not installed' };

  it('sorts ready CLIs first, auth-needed second, and not-installed last', () => {
    const harnesses = [
      mkCli('claude-code', 'Claude Code', false, false),
      mkCli('qoder', 'Qoder CLI', true, false),
      mkCli('codex', 'Codex CLI', true, true),
      mkCli('aider', 'Aider CLI', true, true),
    ];
    const opts = buildReadyHarnessOptions(harnesses, {}, labels, 'Lead: ');
    expect(opts[0].value).toBe('codex');
    expect(opts[0].label).toContain('Lead: Codex CLI · Ready');
    expect(opts[1].value).toBe('aider');
    expect(opts[2].value).toBe('qoder');
    expect(opts[2].label).toContain('Auth needed');
    expect(opts.find((o) => o.value === 'claude-code')?.label).toContain('Not installed');
    // Includes all fallback known harnesses plus newly discovered ones like aider
    expect(opts.some((o) => o.value === 'aider')).toBe(true);
    expect(opts.length).toBeGreaterThanOrEqual(16);
  });

  it('picks a ready default harness when preferred CLI is uninstalled', () => {
    const harnesses = [
      mkCli('claude-code', 'Claude Code', false, false),
      mkCli('codex', 'Codex CLI', true, true),
    ];
    expect(pickDefaultReadyHarness(harnesses, {}, 'claude-code')).toBe('codex');
    expect(pickDefaultReadyHarness(harnesses, {}, 'codex')).toBe('codex');
  });

  it('treats bridge-mode available CLI as ready', () => {
    const harnesses = [mkCli('kimi-code', 'Kimi Code', true, false)];
    expect(
      pickDefaultReadyHarness(
        harnesses,
        { 'kimi-code': { enabled: true, credentialMode: 'bridge' } },
        'kimi-code',
      ),
    ).toBe('kimi-code');
  });

  it('rejects placeholder session IDs and resolves relative worktree paths', () => {
    expect(isValidSessionId('')).toBe(false);
    expect(isValidSessionId('draft-session')).toBe(false);
    expect(isValidSessionId('sess_orca_ui')).toBe(false);
    expect(isValidSessionId('loc_4e0b754cd51a')).toBe(true);

    expect(
      resolveWorkerWorktreePath('.mateone-worktrees/qa', '/Users/mate/Codes/mate/mateone'),
    ).toBe('/Users/mate/Codes/mate/mateone/.mateone-worktrees/qa');
    expect(
      resolveWorkerWorktreePath('/tmp/wt-abs', '/Users/mate/Codes/mate/mateone'),
    ).toBe('/tmp/wt-abs');
  });

  it('exposes /team built-in slash command', () => {
    const teamCmd = BUILTIN_SLASH_COMMANDS.find((c) => c.name === 'team');
    expect(teamCmd).toBeDefined();
    expect(teamCmd?.actionKind).toBe('action');
  });
});
