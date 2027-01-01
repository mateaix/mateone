import { describe, expect, it, vi } from 'vitest';
import {
  createSuggestionDraftTracker,
  invalidateActiveSuggestion,
  mergeSuggestionIntoDraft,
} from '../features/workspace/suggestionDraftMerge';
import {
  escapeMarkdownAttachmentName,
  formatMessagesAsMarkdown,
  formatUserMessageForCopy,
} from '../features/workspace/messageShareExport';
import { resolveSquadMemberPermissionMode } from '../features/workspace/useInlineSquad';
import { resolveContextLimit } from '../features/workspace/sessionTelemetry';
import {
  applySessionCompactionToHistory,
  buildCompactedContextDigest,
  computeCompactionBudget,
} from '../features/workspace/contextCompaction';
import { buildPromptWithHistoryPure } from '../features/workspace/workspaceRouting';
import {
  detectListContinuationIndent,
  normalizeEditedQueuedText,
} from '../features/workspace/useTurnQueue';
import {
  STREAMING_SESSIONS_EVENT,
  clearActiveStreamingSession,
  getActiveStreamingSessionIds,
} from '../features/workspace/useStreamBuffer';
import type { SessionMessage } from '../features/workspace/workspaceTypes';

function makeMsg(id: string, seq: number, role: 'user' | 'assistant', contentText: string): SessionMessage {
  return {
    id,
    sessionId: 'sess-audit',
    seq,
    role,
    harnessKind: null,
    senderName: role === 'assistant' ? 'Assistant' : 'User',
    contentText,
    usageJson: null,
    createdAt: 1_700_000_000_000 + seq * 1_000,
  };
}

describe('suggestionDraftMerge active suggestion tracking', () => {
  it('replaces an unedited active suggestion when clicking another suggestion', () => {
    const tracker = createSuggestionDraftTracker();
    const first = mergeSuggestionIntoDraft('', 'Summarize my subscriptions', tracker);
    expect(first).toEqual({
      nextDraft: 'Summarize my subscriptions',
      shouldAutoSend: true,
    });

    const swapped = mergeSuggestionIntoDraft(
      first.nextDraft,
      'Organize photos into a timeline',
      tracker,
    );
    expect(swapped).toEqual({
      nextDraft: 'Organize photos into a timeline',
      shouldAutoSend: false,
    });
  });

  it('preserves manually typed text even when identical to a previously clicked suggestion', () => {
    const tracker = createSuggestionDraftTracker();
    const firstText = 'Summarize my subscriptions';
    mergeSuggestionIntoDraft('', firstText, tracker);

    // User clears draft and manually re-types identical text
    invalidateActiveSuggestion(tracker);

    const next = mergeSuggestionIntoDraft(firstText, 'Organize photos into a timeline', tracker);
    expect(next).toEqual({
      nextDraft: 'Organize photos into a timeline\n\nSummarize my subscriptions',
      shouldAutoSend: false,
    });
  });

  it('replaces only the leading unedited suggestion and keeps appended notes', () => {
    const tracker = createSuggestionDraftTracker();
    mergeSuggestionIntoDraft('', 'First suggestion', tracker);
    const merged = mergeSuggestionIntoDraft(
      'First suggestion\n\nMy extra constraint',
      'Second suggestion',
      tracker,
    );
    expect(merged).toEqual({
      nextDraft: 'Second suggestion\n\nMy extra constraint',
      shouldAutoSend: false,
    });
  });
});

describe('messageShareExport Markdown escaping and user copy formatting', () => {
  it('escapes HTML entity triggers and normalizes newlines in attachment names', () => {
    expect(escapeMarkdownAttachmentName('a&amp;b.txt')).toBe('a\\&amp;b.txt');
    expect(escapeMarkdownAttachmentName('x&lt;y&gt;\nz.md')).toBe('x\\&lt;y\\&gt; z.md');
    expect(escapeMarkdownAttachmentName('- note *1*')).toBe('\\- note \\*1\\*');
    expect(escapeMarkdownAttachmentName('1. draft_[v2].md')).toBe('\\1. draft\\_\\[v2\\].md');
  });

  it('includes escaped attachment names in copy and Markdown export', () => {
    const rawMixed =
      '<attached-file path="/tmp/a&amp;b.txt">payload</attached-file>\n\nCheck this file';
    expect(formatUserMessageForCopy(rawMixed)).toBe(
      'Check this file\n\nAttachments: /tmp/a\\&amp;b.txt',
    );

    const rawOnlyAttachment =
      '<attached-file path="/tmp/a&amp;b.txt">payload</attached-file>';
    expect(formatUserMessageForCopy(rawOnlyAttachment)).toBe(
      'Attachments: /tmp/a\\&amp;b.txt',
    );

    expect(formatUserMessageForCopy('Plain text only')).toBe('Plain text only');

    const md = formatMessagesAsMarkdown(
      [{ id: 'u1', role: 'user', text: 'Check', attachmentNames: ['a&amp;b.txt'] }],
      'Entity Test',
    );
    expect(md).toContain('Attachments: a\\&amp;b.txt');
  });
});

describe('useInlineSquad permission mode inheritance', () => {
  it('preserves plan mode for read-only roles and inherits auto or bypassPermissions', () => {
    expect(resolveSquadMemberPermissionMode('plan', 'auto')).toBe('plan');
    expect(resolveSquadMemberPermissionMode('plan', 'bypassPermissions')).toBe('plan');
    expect(resolveSquadMemberPermissionMode('default', 'auto')).toBe('auto');
    expect(resolveSquadMemberPermissionMode('acceptEdits', 'auto')).toBe('auto');
    expect(resolveSquadMemberPermissionMode('default', 'bypassPermissions')).toBe(
      'bypassPermissions',
    );
    expect(resolveSquadMemberPermissionMode('acceptEdits', 'default')).toBe('acceptEdits');
    expect(resolveSquadMemberPermissionMode('default', undefined)).toBe('default');
  });
});

describe('small-context compaction budget and history trimming', () => {
  it('detects explicit small windows and local runtimes without overriding cloud defaults', () => {
    expect(resolveContextLimit('local::ollama::qwen3-vl:8b')).toBe(32_768);
    expect(resolveContextLimit('ollama/llama3.2')).toBe(32_768);
    expect(resolveContextLimit('custom-model-16k')).toBe(16_384);
    expect(resolveContextLimit('model-context-64k')).toBe(65_536);
    expect(resolveContextLimit('lm-studio/mistral')).toBe(32_768);
    expect(resolveContextLimit('GPT-6.3-astra')).toBe(200_000);
    expect(resolveContextLimit('gemini-2.5-pro')).toBe(1_000_000);
    expect(resolveContextLimit('deepseek-chat')).toBe(128_000);
  });

  it('scales compaction reserve proportionally on 32K windows instead of taking 16384', () => {
    const budget32k = computeCompactionBudget(32_768, 85);
    expect(budget32k.reserveTokens).toBe(6_553);
    expect(budget32k.usableInputTokens).toBe(26_215);
    expect(budget32k.compactTriggerTokens).toBeLessThanOrEqual(budget32k.usableInputTokens);

    const budget200k = computeCompactionBudget(200_000, 85);
    expect(budget200k.reserveTokens).toBe(16_384);
    expect(budget200k.usableInputTokens).toBe(183_616);
  });

  it('caps digest growth and applies compaction plus target-window trimming to history', () => {
    const hugeMessages = Array.from({ length: 12 }, (_, idx) =>
      makeMsg(
        `m${idx}`,
        idx + 1,
        idx % 2 === 0 ? 'user' : 'assistant',
        `# Heading ${idx}\n` + 'x'.repeat(2_000),
      ),
    );
    const digest = buildCompactedContextDigest(hugeMessages, 'keep auth fixes', 'en');
    expect(digest.length).toBeLessThanOrEqual(2_400);

    const compacted = applySessionCompactionToHistory(
      hugeMessages,
      {
        sessionId: 'sess-audit',
        afterMessageId: 'm5',
        messageCount: 6,
        estimatedTokensBefore: 12_000,
        focusInstruction: 'keep auth fixes',
        digest: 'Summary of earlier turns',
        compactedAtMs: Date.now(),
      },
      4_096,
    );
    expect(compacted[0].id).toBe('__compaction_digest__');
    expect(compacted[0].contentText).toContain('Summary of earlier turns');
    expect(compacted.length).toBeLessThan(7);

    const prompt = buildPromptWithHistoryPure(hugeMessages, 'Follow-up question', {
      compaction: {
        sessionId: 'sess-audit',
        afterMessageId: 'm9',
        messageCount: 10,
        estimatedTokensBefore: 20_000,
        focusInstruction: null,
        digest: 'Prior work completed',
        compactedAtMs: Date.now(),
      },
      contextWindowTokens: 32_768,
    });
    expect(prompt).toContain('Prior work completed');
    expect(prompt).toContain('Follow-up question');
    expect(prompt).not.toContain('Heading 0');
  });
});

describe('useTurnQueue list continuation indent normalization', () => {
  it('detects list continuation indent width', () => {
    expect(detectListContinuationIndent('- item')).toBe(2);
    expect(detectListContinuationIndent('1. item')).toBe(3);
    expect(detectListContinuationIndent('  * nested')).toBe(4);
    expect(detectListContinuationIndent('plain text')).toBe(0);
  });

  it('strips one layer of list indent from pasted continuation lines while keeping deeper indent and nested lists', () => {
    const pastedInBullet = '- first line\n  second line\n    user code\n  third line';
    expect(normalizeEditedQueuedText(pastedInBullet)).toBe(
      '- first line\nsecond line\n  user code\nthird line',
    );

    const orderedWithShortLine = '1. first\n   second\n short\n   third';
    expect(normalizeEditedQueuedText(orderedWithShortLine)).toBe(
      '1. first\nsecond\n short\nthird',
    );

    const nestedList = '    - item 1\n      - nested\n    - item 2  ';
    expect(normalizeEditedQueuedText(nestedList)).toBe('- item 1\n  - nested\n- item 2');
  });
});

describe('useStreamBuffer active streaming cleanup', () => {
  it('safely handles clearActiveStreamingSession without spurious events', () => {
    const spy = vi.fn();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const mockTarget = new EventTarget();
    mockTarget.addEventListener(STREAMING_SESSIONS_EVENT, spy);
    (globalThis as { window?: unknown }).window = mockTarget;
    try {
      expect(getActiveStreamingSessionIds()).toEqual([]);
      clearActiveStreamingSession(null);
      clearActiveStreamingSession('non-existent-id');
      expect(spy).not.toHaveBeenCalled();
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
