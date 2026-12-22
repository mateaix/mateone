import { describe, expect, it } from 'vitest';
import { resolveGroupBaseRoute } from '../features/bots/groupRouting';
import type { LocalCliHarnessInfo } from '../lib/localRuntime';
import type { DiscoveredLocalModel } from '../features/models/types';
import type { ResolvedRoute } from '../features/workspace/workspaceTypes';

function makeCli(kind: string, loggedIn: boolean, available = true): LocalCliHarnessInfo {
  return {
    kind,
    binary: kind,
    displayName: kind,
    region: 'global',
    available,
    loggedIn,
    defaultModels: [],
    capabilities: {
      streaming: true,
      tools: true,
      resume: true,
      worktrees: true,
      planMode: true,
      effort: false,
      customBaseUrl: true,
      cancel: true,
      permissionModes: ['default'],
    },
  };
}

function makeModel(runtime: string, id: string): DiscoveredLocalModel {
  return {
    id,
    displayName: id,
    runtime,
    baseUrl: 'http://127.0.0.1:11434',
  };
}

const fakeResolveRoute = (sel: string): ResolvedRoute => {
  if (sel.startsWith('cli::')) {
    return { route: 'cli', cliHarnessKind: sel.slice('cli::'.length) };
  }
  if (sel.startsWith('local::')) {
    return { route: 'local', localBaseUrl: 'http://127.0.0.1:11434', modelId: sel.split('::')[2] };
  }
  return { route: 'auto' };
};

describe('Wave 6 group roundtable routing fallback', () => {
  it('prefers ready coding CLIs (codex) and never picks taiyi as implicit fallback', () => {
    const res = resolveGroupBaseRoute({
      cliHarnesses: [makeCli('taiyi', true), makeCli('opencode', true), makeCli('codex', true)],
      cliPrefsMap: {},
      localModels: [makeModel('ollama', 'gemma4:latest')],
      resolveRoute: fakeResolveRoute,
    });
    expect(res.baseSelection).toBe('cli::codex');
    expect(res.baseRoute.route).toBe('cli');
  });

  it('skips taiyi-only CLI and falls back to local Ollama model when no coding CLI is ready', () => {
    const res = resolveGroupBaseRoute({
      cliHarnesses: [makeCli('taiyi', true), makeCli('codex', false)],
      cliPrefsMap: {},
      localModels: [makeModel('magpie', 'codex/gpt-6.2-sol'), makeModel('ollama', 'gemma4:latest')],
      resolveRoute: fakeResolveRoute,
    });
    expect(res.baseSelection).toBe('local::ollama::gemma4:latest');
    expect(res.baseRoute.route).toBe('local');
  });

  it('returns auto only when neither CLI nor local models are available', () => {
    const res = resolveGroupBaseRoute({
      cliHarnesses: [makeCli('taiyi', true)],
      cliPrefsMap: {},
      localModels: [],
      resolveRoute: fakeResolveRoute,
    });
    expect(res.baseSelection).toBe('auto');
    expect(res.baseRoute.route).toBe('auto');
  });
});
