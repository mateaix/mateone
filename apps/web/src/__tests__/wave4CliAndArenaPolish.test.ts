import { describe, expect, it } from 'vitest';
import {
  computeLineDiff,
  computeTextOverlapSimilarityPct,
} from '../features/workspace/arenaMetrics';
import { buildModelSourceOptions } from '../features/workspace/workspaceRouting';
import { translate } from '../i18n';
import type { LocalCliHarnessInfo } from '../lib/localRuntime';

function makeHarness(
  kind: string,
  displayName: string,
  customBaseUrl: boolean,
  loggedIn: boolean,
): LocalCliHarnessInfo {
  return {
    kind,
    binary: kind,
    displayName,
    region: 'domestic',
    available: true,
    loggedIn,
    defaultModels: [],
    capabilities: {
      streaming: true,
      tools: true,
      resume: true,
      worktrees: true,
      planMode: true,
      effort: false,
      customBaseUrl,
      cancel: true,
      permissionModes: ['default', 'plan'],
    },
  };
}

describe('Wave 4 CLI auth honesty and Arena token overlap similarity', () => {
  it('shows loginRequired instead of autoBridge when unauthenticated CLI lacks customBaseUrl', () => {
    const opts = buildModelSourceOptions({
      t: (key) => translate('zh-CN', key),
      locale: 'zh-CN',
      cloudModels: [],
      wallet: null,
      cliHarnesses: [
        makeHarness('qoder', 'Qoder CLI', false, false),
        makeHarness('kimi-code', 'Kimi Code CLI', true, false),
        makeHarness('codex', 'Codex CLI', true, true),
      ],
      cliPrefsMap: {},
      localModels: [],
      hiddenModelMap: {},
      providers: [],
      currentSelection: 'auto',
    });

    const qoder = opts.find((o) => o.value === 'cli::qoder');
    const kimi = opts.find((o) => o.value === 'cli::kimi-code');
    const codex = opts.find((o) => o.value === 'cli::codex');

    expect(qoder?.description).toContain(translate('zh-CN', 'ws.route.loginRequired'));
    expect(qoder?.description).not.toContain('Bridge');
    expect(kimi?.description).toContain(translate('zh-CN', 'ws.route.autoBridge'));
    expect(codex?.description).toContain(translate('zh-CN', 'ws.route.signedIn'));
  });

  it('computes meaningful similarity for differently formatted overlapping prose', () => {
    const left = [
      '1. **Rust** 通过所有权和 Result 类型在编译期强制错误处理。',
      '2. **Go** 通过显式返回 error 值让调用方逐层处理错误。',
    ].join('\n');
    const right = [
      '- Rust 使用 Result<T, E> 与所有权规则来约束错误处理。',
      '- Go 返回显式 error 值并鼓励即时检查错误。',
    ].join('\n');

    const sim = computeTextOverlapSimilarityPct(left, right);
    expect(sim).toBeGreaterThan(25);
    expect(computeLineDiff(left, right).similarityPct).toBe(sim);
    expect(computeTextOverlapSimilarityPct(left, left)).toBe(100);
    expect(computeTextOverlapSimilarityPct('Rust ownership', '香蕉苹果橘子')).toBe(0);
  });
});
