import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeSidebarGroupBadge,
  cycleGroupNotificationMode,
  getGroupNotificationMode,
  getGroupUnread,
  hasSelfMention,
  markGroupRead,
  recordGroupIncomingMessage,
  setGroupNotificationMode,
} from '../features/bots/companionUxStore';
import {
  executeCompanionControlPlan,
  isCompanionControlPrompt,
  parseCompanionControlIntent,
} from '../lib/companionControl';
import type { RawBotProfile } from '../features/bots/companionTypes';

const MOCK_BOTS: RawBotProfile[] = [
  {
    id: 'bot_arch',
    name: '架构顾问',
    rolePrompt: '负责系统架构设计',
    systemInstructions: null,
    defaultHarness: 'claude-code',
    defaultModel: 'claude-sonnet-4-5',
    avatarJson: JSON.stringify({ status: 'active' }),
    skillsJson: '[]',
    toolsJson: '[]',
    updatedAt: 1000,
  },
  {
    id: 'bot_qa',
    name: 'QA助手',
    rolePrompt: 'Automated testing',
    systemInstructions: null,
    defaultHarness: 'codex',
    defaultModel: 'gpt-4o',
    avatarJson: JSON.stringify({ status: 'active' }),
    skillsJson: '[]',
    toolsJson: '[]',
    updatedAt: 2000,
  },
];

describe('companionUxBatch2 — sidebar unread & mute tiering', () => {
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

  it('detects explicit @me/@我 mentions and excludes @all/@全体', () => {
    expect(hasSelfMention('请 @我 确认一下发布计划')).toBe(true);
    expect(hasSelfMention('Hey @me can you check this?')).toBe(true);
    expect(hasSelfMention('@all 请大家同步进度')).toBe(false);
    expect(hasSelfMention('@全体 今天开会')).toBe(false);
    expect(hasSelfMention('@架构顾问 帮我审查代码')).toBe(false);
  });

  it('computes tiered badges strictly for all / mentions / none modes', () => {
    expect(
      computeSidebarGroupBadge({ unreadCount: 4, mentionMeCount: 0, lastReadAtMs: 0 }, 'all'),
    ).toEqual({
      showBlueMention: false,
      blueMentionCount: 0,
      showGrayUnread: true,
      grayUnreadCount: 4,
      showMutedIcon: false,
      collapsedBlueDot: false,
      collapsedGrayContribution: 4,
    });

    expect(
      computeSidebarGroupBadge({ unreadCount: 3, mentionMeCount: 1, lastReadAtMs: 0 }, 'all'),
    ).toEqual({
      showBlueMention: true,
      blueMentionCount: 1,
      showGrayUnread: false,
      grayUnreadCount: 3,
      showMutedIcon: false,
      collapsedBlueDot: true,
      collapsedGrayContribution: 0,
    });

    expect(
      computeSidebarGroupBadge({ unreadCount: 5, mentionMeCount: 0, lastReadAtMs: 0 }, 'mentions'),
    ).toEqual({
      showBlueMention: false,
      blueMentionCount: 0,
      showGrayUnread: false,
      grayUnreadCount: 0,
      showMutedIcon: true,
      collapsedBlueDot: false,
      collapsedGrayContribution: 0,
    });

    expect(
      computeSidebarGroupBadge({ unreadCount: 5, mentionMeCount: 2, lastReadAtMs: 0 }, 'mentions'),
    ).toEqual({
      showBlueMention: true,
      blueMentionCount: 2,
      showGrayUnread: false,
      grayUnreadCount: 0,
      showMutedIcon: false,
      collapsedBlueDot: true,
      collapsedGrayContribution: 0,
    });

    expect(
      computeSidebarGroupBadge({ unreadCount: 8, mentionMeCount: 3, lastReadAtMs: 0 }, 'none'),
    ).toEqual({
      showBlueMention: false,
      blueMentionCount: 0,
      showGrayUnread: false,
      grayUnreadCount: 0,
      showMutedIcon: true,
      collapsedBlueDot: false,
      collapsedGrayContribution: 0,
    });
  });

  it('persists notification mode cycles and unread counters cleanly', () => {
    expect(getGroupNotificationMode('g1')).toBe('all');
    expect(cycleGroupNotificationMode('g1')).toBe('mentions');
    expect(cycleGroupNotificationMode('g1')).toBe('none');
    expect(cycleGroupNotificationMode('g1')).toBe('all');
    setGroupNotificationMode('g1', 'mentions');
    expect(getGroupNotificationMode('g1')).toBe('mentions');

    recordGroupIncomingMessage('g1', { mentionsMe: false });
    recordGroupIncomingMessage('g1', { mentionsMe: true });
    expect(getGroupUnread('g1').unreadCount).toBe(2);
    expect(getGroupUnread('g1').mentionMeCount).toBe(1);

    markGroupRead('g1');
    expect(getGroupUnread('g1').unreadCount).toBe(0);
    expect(getGroupUnread('g1').mentionMeCount).toBe(0);
  });
});

describe('companionUxBatch2 — conversational companion control', () => {
  it('detects read/write/delete companion commands while rejecting conceptual questions', () => {
    expect(isCompanionControlPrompt('查看所有伙伴')).toBe(true);
    expect(isCompanionControlPrompt('/bot list')).toBe(true);
    expect(isCompanionControlPrompt('暂停 架构顾问')).toBe(true);
    expect(isCompanionControlPrompt('恢复 架构顾问')).toBe(true);
    expect(isCompanionControlPrompt('把架构顾问的模型换成 claude-sonnet-5-5')).toBe(true);
    expect(isCompanionControlPrompt('让架构顾问记住 必须跑 verify.py')).toBe(true);
    expect(isCompanionControlPrompt('删除伙伴 QA助手')).toBe(true);
    expect(isCompanionControlPrompt('list all companions')).toBe(true);
    expect(isCompanionControlPrompt('pause companion QA助手')).toBe(true);
    expect(isCompanionControlPrompt('delete companion QA助手')).toBe(true);

    expect(isCompanionControlPrompt('怎么暂停伙伴？')).toBe(false);
    expect(isCompanionControlPrompt('explain how companions work')).toBe(false);
    expect(isCompanionControlPrompt('暂停定时任务 晨报')).toBe(false);
  });

  it('parses list, toggle, update, remember, and destructive delete plans accurately', () => {
    const listPlan = parseCompanionControlIntent('查看所有伙伴', MOCK_BOTS, 'zh-CN');
    expect(listPlan?.kind).toBe('bot_list');
    expect(listPlan?.autoExecutable).toBe(true);

    const pausePlan = parseCompanionControlIntent('暂停 架构顾问', MOCK_BOTS, 'zh-CN');
    expect(pausePlan?.kind).toBe('bot_toggle_status');
    expect(pausePlan?.payload.botId).toBe('bot_arch');
    expect(pausePlan?.payload.targetStatus).toBe('paused');

    const updatePlan = parseCompanionControlIntent(
      '把架构顾问的模型换成 claude-sonnet-5-5',
      MOCK_BOTS,
      'zh-CN',
    );
    expect(updatePlan?.kind).toBe('bot_update');
    expect(updatePlan?.payload.botId).toBe('bot_arch');
    expect(updatePlan?.payload.defaultModel).toBe('claude-sonnet-5-5');

    const memPlan = parseCompanionControlIntent(
      '让架构顾问记住 发布前必须运行 verify.py',
      MOCK_BOTS,
      'zh-CN',
    );
    expect(memPlan?.kind).toBe('bot_memory_add');
    expect(memPlan?.payload.botId).toBe('bot_arch');
    expect(memPlan?.payload.content).toBe('发布前必须运行 verify.py');

    const delPlan = parseCompanionControlIntent('删除伙伴 QA助手', MOCK_BOTS, 'zh-CN');
    expect(delPlan?.kind).toBe('bot_delete');
    expect(delPlan?.destructive).toBe(true);
    expect(delPlan?.confirmFieldKey).toBe('confirmName');
    expect(delPlan?.expectedConfirmValue).toBe('QA助手');
    expect(delPlan?.payload.botId).toBe('bot_qa');
  });

  it('refuses delete execution when confirmName does not match exact companion name', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const delPlan = parseCompanionControlIntent('删除伙伴 QA助手', MOCK_BOTS, 'zh-CN');
    expect(delPlan).not.toBeNull();

    const wrongRes = await executeCompanionControlPlan(delPlan!, { confirmName: '错误名字' }, 'zh-CN');
    expect(wrongRes.ok).toBe(false);
    expect(wrongRes.kind).toBe('bot_delete');
    expect(fetchSpy).not.toHaveBeenCalled();

    const emptyRes = await executeCompanionControlPlan(delPlan!, { confirmName: '   ' }, 'zh-CN');
    expect(emptyRes.ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
  });
});
