import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findCompanionIdBySessionHistory,
  listCompanionHistoryEntries,
  mergeCompanionHistoryWithSessions,
  recordCompanionHistoryEntry,
  resolveCompanionResumeSessionId,
} from '../features/bots/companionHistory';
import { saveCompanionDmThread } from '../features/bots/companionUxStore';
import type { RawBotProfile } from '../features/bots/companionTypes';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
}

describe('companionHistory', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('records, lists, and resolves companion sessions with main > history > topic priority', () => {
    const botBase: RawBotProfile = {
      id: 'bot_arch',
      name: '系统架构师',
      defaultHarness: 'codex',
    };
    expect(resolveCompanionResumeSessionId(botBase)).toBeNull();

    saveCompanionDmThread({
      id: 'th1',
      botId: 'bot_arch',
      sessionId: 'sess_topic',
      title: '缓存设计',
      createdAtMs: 100,
      updatedAtMs: 100,
    });
    expect(resolveCompanionResumeSessionId(botBase)).toBe('sess_topic');

    recordCompanionHistoryEntry({
      sessionId: 'sess_recent',
      botId: 'bot_arch',
      title: '模块拆分',
      updatedAtMs: 200,
      kind: 'chat',
    });
    expect(listCompanionHistoryEntries('bot_arch')[0]?.sessionId).toBe('sess_recent');
    expect(findCompanionIdBySessionHistory('sess_recent')).toBe('bot_arch');
    expect(resolveCompanionResumeSessionId(botBase)).toBe('sess_recent');

    const botWithCanonical: RawBotProfile = {
      ...botBase,
      avatarJson: JSON.stringify({ canonicalSessionId: 'sess_main' }),
    };
    expect(resolveCompanionResumeSessionId(botWithCanonical)).toBe('sess_main');
  });

  it('merges canonical, topics, history, and legacy [BotName] sessions while pruning deleted ones', () => {
    const bot: RawBotProfile = {
      id: 'bot_legacy',
      name: '架构师',
      defaultHarness: 'codex',
      updatedAt: 500,
      avatarJson: JSON.stringify({ canonicalSessionId: 'sess_main' }),
    };
    saveCompanionDmThread({
      id: 'th_live',
      botId: 'bot_legacy',
      sessionId: 'sess_topic_live',
      title: '线上话题',
      createdAtMs: 300,
      updatedAtMs: 300,
    });
    recordCompanionHistoryEntry({
      sessionId: 'sess_deleted',
      botId: 'bot_legacy',
      title: '已删除会话',
      updatedAtMs: 900,
      kind: 'chat',
    });

    const merged = mergeCompanionHistoryWithSessions({
      bot,
      liveSessions: [
        { id: 'sess_main', title: '架构主对话', updatedAt: 400 },
        { id: 'sess_topic_live', title: '[架构师] 线上话题', updatedAt: 350 },
        { id: 'sess_old', title: '[架构师] R27架构隔离', updatedAt: 200 },
        { id: 'sess_other', title: '普通无关会话', updatedAt: 999 },
      ],
    });

    expect(merged.map((m) => m.sessionId)).toEqual(['sess_main', 'sess_topic_live', 'sess_old']);
    expect(merged[0]?.kind).toBe('main');
    expect(merged[0]?.title).toBe('架构主对话');
    expect(merged[1]?.kind).toBe('topic');
    expect(merged[2]?.title).toBe('[架构师] R27架构隔离');
  });

  it('unwraps nested { session: { ... } } responses from /api/v1/sessions', () => {
    const bot: RawBotProfile = {
      id: 'bot_wrapped',
      name: '架构师',
      defaultHarness: 'codex',
      avatarJson: JSON.stringify({ canonicalSessionId: 'loc_main' }),
    };
    const merged = mergeCompanionHistoryWithSessions({
      bot,
      liveSessions: [
        { session: { id: 'loc_main', title: '架构设计目标', updatedAt: 500 } },
        { session: { id: 'loc_legacy', title: '[架构师] R27架构隔离', updatedAt: 300 } },
        { session: { id: 'loc_other', title: '无关任务', updatedAt: 900 } },
      ],
    });
    expect(merged.map((m) => m.sessionId)).toEqual(['loc_main', 'loc_legacy']);
    expect(merged[0]?.title).toBe('架构设计目标');
    expect(merged[0]?.kind).toBe('main');
  });
});
