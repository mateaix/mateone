import { describe, expect, it } from 'vitest';
import { extractDeliverablesFromMessage } from '../deliverableArtifacts';
import {
  INLINE_SQUAD_PRESETS,
  assignReadyEnginesForSquad,
  buildSquadSynthesisMarkdown,
  type InlineSquadRunState,
} from '../inlineSquadPresets';
import type { LocalCliHarnessInfo } from '../../../lib/localRuntime';

function makeHarness(
  kind: string,
  displayName: string,
  loggedIn: boolean,
  customBaseUrl = true,
): LocalCliHarnessInfo {
  return {
    kind,
    displayName,
    binary: kind,
    region: 'global',
    vendor: kind,
    brandKey: kind,
    available: true,
    loggedIn,
    protocol: 'cli',
    defaultModels: [],
    capabilities: {
      streaming: true,
      tools: true,
      resume: true,
      worktrees: false,
      planMode: true,
      effort: true,
      customBaseUrl,
      cancel: true,
      permissionModes: [],
    },
  };
}

describe('inlineSquadPresets', () => {
  it('defines 3 concise two-role collaboration presets', () => {
    expect(INLINE_SQUAD_PRESETS.map((p) => p.id)).toEqual([
      'engineering',
      'product-design',
      'proposal',
    ]);
    for (const preset of INLINE_SQUAD_PRESETS) {
      expect(preset.roles).toHaveLength(2);
    }
  });

  it('assigns distinct ready engines and skips login-required CLIs', () => {
    const harnesses = [
      makeHarness('qoder', 'Qoder CLI', false, false),
      makeHarness('codex', 'Codex CLI', true),
      makeHarness('opencode', 'OpenCode', true),
    ];
    const assigned = assignReadyEnginesForSquad(2, harnesses, {}, []);
    expect(assigned.map((a) => a.preferredHarness)).toEqual(['codex', 'opencode']);

    const localFallback = assignReadyEnginesForSquad(
      2,
      [makeHarness('qoder', 'Qoder CLI', false, false)],
      {},
      [
        {
          id: 'gemma4:latest',
          displayName: 'Gemma 4',
          runtime: 'ollama',
          baseUrl: 'http://127.0.0.1:11434',
        },
      ],
    );
    expect(localFallback[0].preferredHarness).toBe('__local_model__');
    expect(localFallback[0].engineLabel).toBe('Gemma 4');
    expect(localFallback[1].engineLabel).toBe('Gemma 4');
  });

  it('builds exportable synthesis markdown recognized as a document deliverable', () => {
    const detail = 'Redis Stream supports consumer groups, persistence, and replay for safe horizontal scaling. '.repeat(5);
    const run: InlineSquadRunState = {
      runId: 'squad-1',
      presetId: 'proposal',
      presetTitle: '方案评审',
      goal: '评估升级 Redis Stream',
      status: 'done',
      startedAt: Date.now(),
      members: [
        {
          id: 'author',
          roleTitle: '主笔架构师',
          roleDesc: '',
          engineLabel: 'Codex CLI',
          preferredHarness: 'codex',
          status: 'done',
          buffer: detail,
          toolCount: 0,
        },
        {
          id: 'critic',
          roleTitle: '对抗评审官',
          roleDesc: '',
          engineLabel: 'Gemma 4',
          preferredHarness: '__local_model__',
          status: 'done',
          buffer: detail,
          toolCount: 1,
        },
      ],
    };

    const md = buildSquadSynthesisMarkdown(run, true);
    expect(md).toContain('# 方案评审：评估升级 Redis Stream');
    expect(md).toContain('## 主笔架构师（Codex CLI）');
    expect(md).toContain('## 对抗评审官（Gemma 4）');
    const items = extractDeliverablesFromMessage(md);
    expect(items.some((d) => d.kind === 'document')).toBe(true);
  });
});
