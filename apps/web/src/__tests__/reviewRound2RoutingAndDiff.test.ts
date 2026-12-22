import { describe, expect, it } from 'vitest';
import diffReviewer from '../features/workspace/InteractiveDiffReviewer.tsx?raw';
import changeSet from '../features/workspace/TurnChangeSetCard.tsx?raw';
import lightbox from '../features/workspace/ToolPayloadLightboxModal.tsx?raw';
import { resolveGroupBaseRoute } from '../features/bots/groupRouting';
import type { LocalCliHarnessInfo } from '../lib/localRuntime';
import type { ResolvedRoute } from '../features/workspace/workspaceTypes';

describe('Review Round 2: CLI bridge capability, plan error guards, and semantic diff tokens', () => {
  it('skips bridge-configured CLIs whose capabilities.customBaseUrl is false', () => {
    const cliHarnesses = [
      {
        kind: 'qoder',
        displayName: 'Qoder CLI',
        available: true,
        loggedIn: false,
        capabilities: {
          customBaseUrl: false,
          streaming: true,
          resume: false,
          images: false,
        },
      },
      {
        kind: 'codex',
        displayName: 'Codex CLI',
        available: true,
        loggedIn: true,
        capabilities: {
          customBaseUrl: true,
          streaming: true,
          resume: true,
          images: true,
        },
      },
    ] as unknown as LocalCliHarnessInfo[];

    const fakeResolve = (sel: string): ResolvedRoute => {
      if (sel.startsWith('cli::')) {
        return {
          route: 'cli',
          harnessKind: sel.slice('cli::'.length),
          label: sel,
        } as ResolvedRoute;
      }
      if (sel.startsWith('local::')) {
        const [, runtime, modelId] = sel.split('::');
        return { route: 'local', runtime, modelId, label: sel } as ResolvedRoute;
      }
      return { route: 'none', label: 'auto' } as ResolvedRoute;
    };

    const res = resolveGroupBaseRoute({
      cliHarnesses,
      cliPrefsMap: {
        qoder: { enabled: true, credentialMode: 'bridge' },
        codex: { enabled: true, credentialMode: 'native' },
      } as unknown as Record<string, { enabled: boolean; credentialMode: 'native' | 'bridge' }>,
      localModels: [],
      resolveRoute: fakeResolve,
    });
    expect(res.baseSelection).toBe('cli::codex');

    const localFallback = resolveGroupBaseRoute({
      cliHarnesses: [cliHarnesses[0]],
      cliPrefsMap: {
        qoder: { enabled: true, credentialMode: 'bridge' },
      } as unknown as Record<string, { enabled: boolean; credentialMode: 'native' | 'bridge' }>,
      localModels: [
        { runtime: 'ollama', id: 'gemma4:latest', displayName: 'Gemma 4' } as never,
      ],
      resolveRoute: fakeResolve,
    });
    expect(localFallback.baseSelection).toBe('local::ollama::gemma4:latest');
  });

  it('uses semantic theme tokens instead of hardcoded diff/status hex colors and localizes Close', () => {
    expect(diffReviewer).toContain('var(--mo-diff-add-fg)');
    expect(diffReviewer).toContain('var(--mo-diff-del-fg)');
    expect(diffReviewer).not.toContain("'#16a34a'");
    expect(diffReviewer).not.toContain("'#dc2626'");

    expect(changeSet).toContain('var(--mo-status-error)');
    expect(changeSet).not.toContain("'#dc2626'");

    expect(lightbox).toContain('var(--mo-diff-add-fg)');
    expect(lightbox).not.toContain("'#10b981'");
    expect(lightbox).toContain("aria-label={t('common.close')}");
    expect(lightbox).not.toContain('aria-label="Close"');
  });
});
