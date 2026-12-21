import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectCompanionModelIssue,
  type CompanionModelHealthEnv,
} from '../features/bots/companionModelHealth';
import { buildCompanionRouteLabelsMap } from '../features/workspace/companionExecution';
import {
  addLearningReceipt,
  clearSessionContextReset,
  getSessionContextReset,
  handleContextResetCommand,
  listAllCompanionDmThreads,
  listAllLearningReceipts,
  saveCompanionDmThread,
  sliceMessagesAfterReset,
} from '../features/bots/companionUxStore';
import type { RawBotProfile } from '../features/bots/companionTypes';
import type { LocalCliHarnessInfo } from '../lib/localRuntime';

function makeHarness(kind: string, available: boolean, defaultModels?: string[]): LocalCliHarnessInfo {
  return {
    kind,
    displayName: kind,
    binary: kind,
    available,
    defaultModels,
  } as LocalCliHarnessInfo;
}

const HEALTH_ENV: CompanionModelHealthEnv = {
  cliHarnesses: [
    makeHarness('claude-code', true, ['claude-sonnet-4-5']),
    makeHarness('codex', true, ['gpt-4o']),
    makeHarness('missing-cli', false),
  ],
  localModels: [],
  providers: [],
};

function makeBot(partial: Partial<RawBotProfile>): RawBotProfile {
  return {
    id: partial.id ?? 'b1',
    name: partial.name ?? 'TestBot',
    defaultHarness: partial.defaultHarness ?? 'claude-code',
    defaultModel: partial.defaultModel ?? null,
    avatarJson: JSON.stringify({ status: 'active' }),
    skillsJson: '[]',
    toolsJson: '[]',
    updatedAt: 1000,
    ...partial,
  };
}

describe('companionUxBatch3 — model health detection', () => {
  it('flags missing harness and recommends healthy installed harness', () => {
    const issue = detectCompanionModelIssue(
      makeBot({ defaultHarness: 'nonexistent-cli', defaultModel: 'broken-model-v0' }),
      HEALTH_ENV,
    );
    expect(issue).not.toBeNull();
    expect(issue?.kind).toBe('missing_harness');
    expect(issue?.recommendedHarness).toBe('claude-code');
  });

  it('flags unknown non-family model IDs on an installed harness', () => {
    const issue = detectCompanionModelIssue(
      makeBot({ defaultHarness: 'codex', defaultModel: 'retired-custom-xyz' }),
      HEALTH_ENV,
    );
    expect(issue).not.toBeNull();
    expect(issue?.kind).toBe('missing_model');
    expect(issue?.recommendedHarness).toBe('codex');
  });

  it('does not false-positive on valid CLI or well-known model families', () => {
    expect(
      detectCompanionModelIssue(
        makeBot({ defaultHarness: 'claude-code', defaultModel: 'claude-sonnet-5-5' }),
        HEALTH_ENV,
      ),
    ).toBeNull();
    expect(
      detectCompanionModelIssue(
        makeBot({ defaultHarness: 'codex', defaultModel: 'gpt-4o' }),
        HEALTH_ENV,
      ),
    ).toBeNull();
    expect(
      detectCompanionModelIssue(
        makeBot({ defaultHarness: 'claude-code', defaultModel: null }),
        HEALTH_ENV,
      ),
    ).toBeNull();
    expect(
      detectCompanionModelIssue(
        makeBot({ defaultHarness: 'auto', defaultModel: null }),
        HEALTH_ENV,
      ),
    ).toBeNull();
  });

  it('follows active workspace selection cleanly when defaultHarness is auto', () => {
    const labels = buildCompanionRouteLabelsMap({
      attachedChips: [{ key: 'bot:b-auto', type: 'bot', label: 'AutoBot', content: '' }],
      bots: [{ id: 'b-auto', name: 'AutoBot', rolePrompt: '', defaultHarness: 'auto' }],
      modelSelection: 'local::ollama::gemma4',
      cliHarnesses: HEALTH_ENV.cliHarnesses,
      cliPrefsMap: {},
      resolveRoute: () => ({
        route: 'local',
        label: 'Gemma 4',
        localModelId: 'gemma4',
        cliHarnessKind: undefined,
      }),
      describeSelectionLabel: () => 'Gemma 4',
    });
    expect(labels?.['bot:b-auto']).toBe('Gemma 4');
  });
});

describe('companionUxBatch3 — /clear context reset & global search aggregators', () => {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', mockLocalStorage);
  });

  it('slices only messages after the /clear anchor and restores on undo', () => {
    const msgs = [
      { id: 'm1', createdAt: 10 },
      { id: 'm2', createdAt: 20 },
      { id: 'm3', createdAt: 30 },
    ];
    expect(handleContextResetCommand(null, msgs)).toBe(false);
    expect(handleContextResetCommand('s1', msgs)).toBe(true);
    expect(getSessionContextReset('s1')?.afterMessageId).toBe('m3');
    expect(sliceMessagesAfterReset('s1', msgs)).toEqual([]);

    const extended = [...msgs, { id: 'm4', createdAt: 40 }, { id: 'm5', createdAt: 50 }];
    expect(sliceMessagesAfterReset('s1', extended).map((m) => m.id)).toEqual(['m4', 'm5']);

    clearSessionContextReset('s1');
    expect(getSessionContextReset('s1')).toBeNull();
    expect(sliceMessagesAfterReset('s1', extended).map((m) => m.id)).toEqual([
      'm1',
      'm2',
      'm3',
      'm4',
      'm5',
    ]);
  });

  it('aggregates DM threads and learning receipts across all companions sorted desc', () => {
    saveCompanionDmThread({
      id: 't1',
      botId: 'b1',
      sessionId: 's1',
      title: 'DLP Design',
      createdAtMs: 100,
      updatedAtMs: 200,
    });
    saveCompanionDmThread({
      id: 't2',
      botId: 'b2',
      sessionId: 's2',
      title: 'Release Plan',
      createdAtMs: 150,
      updatedAtMs: 350,
    });
    expect(listAllCompanionDmThreads().map((t) => t.id)).toEqual(['t2', 't1']);

    addLearningReceipt({
      id: 'r1',
      botId: 'b1',
      messageId: 'm1',
      memoryId: 'mem1',
      category: 'preferences',
      summary: 'Prefer Rust',
      content: 'Prefer Rust for data plane',
      createdAtMs: 100,
    });
    addLearningReceipt({
      id: 'r2',
      botId: 'b2',
      messageId: 'm2',
      memoryId: 'mem2',
      category: 'projects',
      summary: 'Run verify.py',
      content: 'Always run verify.py before push',
      createdAtMs: 400,
    });
    expect(listAllLearningReceipts().map((r) => r.id)).toEqual(['r2', 'r1']);
  });
});
