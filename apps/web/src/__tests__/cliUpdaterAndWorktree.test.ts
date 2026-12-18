import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanupWorktreeSafe } from '../lib/engineeringApi';
import { checkLocalCliUpdates, runLocalCliUpdate } from '../lib/localRuntime';

describe('cliUpdater and worktree cleanup helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches CLI update checks and runs matched package manager updates', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v1/harnesses/local-cli/check-updates') && init?.method === 'POST') {
        return new Response(
          JSON.stringify([
            {
              kind: 'codex',
              displayName: 'Codex CLI',
              currentVersion: '0.41.0',
              latestVersion: '0.42.0',
              updateAvailable: true,
              installSource: 'volta',
              writable: true,
              canAutoUpdate: true,
              updateCommand: 'volta install @openai/codex@latest',
              readOnlyReason: null,
              checkError: null,
            },
          ]),
          { status: 200 },
        );
      }
      if (url.endsWith('/v1/harnesses/local-cli/codex/update') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            kind: 'codex',
            ok: true,
            command: 'volta install @openai/codex@latest',
            previousVersion: '0.41.0',
            newVersion: '0.42.0',
            output: 'success',
            error: null,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: 'unexpected route' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const checks = await checkLocalCliUpdates();
    expect(checks).toHaveLength(1);
    expect(checks[0].updateAvailable).toBe(true);
    expect(checks[0].installSource).toBe('volta');

    const result = await runLocalCliUpdate('codex');
    expect(result.ok).toBe(true);
    expect(result.newVersion).toBe('0.42.0');
  });

  it('supports safe worktree cleanup and two-step force confirmation payload', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain('/v1/git/worktrees/cleanup');
      const body = JSON.parse(String(init?.body || '{}')) as { force?: boolean };
      if (!body.force) {
        return new Response(
          JSON.stringify({
            cleaned: false,
            reason: 'M src/app.ts',
            branchDeleted: false,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          cleaned: true,
          reason: 'Worktree removed cleanly',
          branchDeleted: true,
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const dirtyRes = await cleanupWorktreeSafe('/repo', '/repo/.mateone-worktrees/fix', false);
    expect(dirtyRes.cleaned).toBe(false);
    expect(dirtyRes.reason).toContain('src/app.ts');

    const forceRes = await cleanupWorktreeSafe('/repo', '/repo/.mateone-worktrees/fix', true);
    expect(forceRes.cleaned).toBe(true);
    expect(forceRes.branchDeleted).toBe(true);
  });
});
