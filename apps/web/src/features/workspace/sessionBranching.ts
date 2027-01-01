import { useCallback, useState } from 'react';
import { translate } from '../../i18n';
import { apiRequest } from '../../lib/api';
import { collabHubApi } from '../../lib/collabHubApi';
import type { AttachedContextChip } from './composerPalette';
import {
  parseUserDisplayParts,
  type SessionDetailView,
  type SessionMessage,
  type SessionView,
} from './workspaceTypes';

export interface RestoredUserDraftExtras {
  quoteText?: string | null;
  chips?: AttachedContextChip[];
  preservedPrefix?: string;
}

export function extractPreservedPromptBlocks(rawContent: string): {
  bodyText: string;
  quoteText: string | null;
  preservedPrefix: string;
  attachmentChips: AttachedContextChip[];
} {
  const parsed = parseUserDisplayParts(rawContent);
  const attachmentChips: AttachedContextChip[] = [];
  const rawPreservedBlocks: string[] = [];

  for (let i = 0; i < parsed.attachments.length; i += 1) {
    const att = parsed.attachments[i];
    if (att.kind === 'attached-file') {
      attachmentChips.push({
        key: `local-file:${att.path || att.label}:${i}`,
        type: 'local-file',
        label: att.label,
        path: att.path,
        content: att.content,
        lineCount: att.lineCount,
      });
    } else if (att.kind === 'file') {
      attachmentChips.push({
        key: `file:${att.path || att.label}:${i}`,
        type: 'file',
        label: att.label,
        path: att.path || att.label,
        content: att.content,
      });
    } else if (att.kind === 'pasted-text') {
      attachmentChips.push({
        key: `pasted-text:${att.label}:${i}`,
        type: 'pasted-text',
        label: att.label,
        content: att.content,
        lineCount: att.lineCount,
      });
    } else if (att.kind === 'git-diff') {
      attachmentChips.push({
        key: `git-diff:${att.label}:${i}`,
        type: 'git-diff',
        label: att.label,
        path: att.path,
      });
    } else if (att.kind === 'memory') {
      attachmentChips.push({
        key: `memory:${att.label}:${i}`,
        type: 'memory',
        label: att.label,
      });
    } else if (att.kind === 'companion') {
      attachmentChips.push({
        key: `bot:${att.label}:${i}`,
        type: 'bot',
        label: att.label,
      });
    } else if (att.kind === 'extra-dir') {
      const safePath = (att.path || att.label).replace(/"/g, '&quot;');
      rawPreservedBlocks.push(`<extra-dir path="${safePath}"></extra-dir>`);
    }
  }

  for (let i = 0; i < parsed.images.length; i += 1) {
    const img = parsed.images[i];
    if (img.dataUrl) {
      attachmentChips.push({
        key: `image:${img.name}:${i}`,
        type: 'image',
        label: img.name,
        path: img.path,
        dataUrl: img.dataUrl,
        mimeType: img.mime,
      });
    }
  }

  return {
    bodyText: parsed.bodyText,
    quoteText: parsed.quoteText,
    preservedPrefix: rawPreservedBlocks.join('\n\n'),
    attachmentChips,
  };
}

export async function forkSessionAtMessagePure(params: {
  detail: SessionDetailView;
  upToSeq: number;
  locale?: string;
  isZh?: boolean;
}): Promise<{ id: string; title: string }> {
  const { detail, upToSeq, locale, isZh } = params;
  const effLocale = locale ?? (isZh ? 'zh-CN' : 'en');
  const srcSession = detail.session.session;
  const suffix = translate(effLocale, 'ws.branch.forkSuffix');
  const cleanTitle =
    srcSession.title.replace(/\s*\((Fork|分支|分岐|Bifurcación|분기)\)$/, '').trim() || 'Session';
  const created = await apiRequest<SessionView>('/api/v1/sessions', {
    method: 'POST',
    body: JSON.stringify({
      title: `${cleanTitle} ${suffix}`,
      harnessKind: srcSession.harnessKind || 'claude-code',
      workingDir: srcSession.workingDir || '.',
      providerId: srcSession.providerId || undefined,
      modelId: srcSession.modelId || undefined,
      imInboxBound: false,
    }),
  });
  const targetId = created.session.id;
  const toCopy = detail.messages
    .filter((m) => m.seq <= upToSeq && (Boolean(m.contentText?.trim()) || Boolean(m.toolCallsJson?.trim())))
    .sort((a, b) => a.seq - b.seq);

  for (const m of toCopy) {
    await apiRequest(`/api/v1/sessions/${encodeURIComponent(targetId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        role: m.role,
        harnessKind: m.harnessKind || srcSession.harnessKind,
        senderName: m.senderName || (m.role === 'user' ? 'User' : srcSession.harnessKind),
        contentText: m.contentText ?? '',
        toolCallsJson: m.toolCallsJson || undefined,
        usageJson: m.usageJson || undefined,
      }),
    });
  }

  return { id: targetId, title: created.session.title };
}

export function deriveEditedSessionTitle(nextText: string): string {
  const collapsed = nextText.replace(/\s+/g, ' ').trim();
  return collapsed.slice(0, 60);
}

export async function rewindSessionToUserMessagePure(params: {
  sessionId: string;
  targetUserMsg: SessionMessage;
}): Promise<string> {
  const { sessionId, targetUserMsg } = params;
  await apiRequest(
    `/api/v1/sessions/${encodeURIComponent(sessionId)}/messages?fromSeq=${targetUserMsg.seq}`,
    { method: 'DELETE' },
  );
  return parseUserDisplayParts(targetUserMsg.contentText ?? '').bodyText;
}

export function useSessionBranching(params: {
  selectedId: string | null;
  detail: SessionDetailView | null;
  streaming: boolean;
  locale?: string;
  isZh?: boolean;
  setDetail: React.Dispatch<React.SetStateAction<SessionDetailView | null>>;
  selectSession: (sid: string | null) => void;
  onRestoreDraft: (text: string, extras?: RestoredUserDraftExtras) => void;
  onResendAfterRewind?: (
    nextText: string,
    priorMessages: SessionMessage[],
    extras?: RestoredUserDraftExtras,
  ) => Promise<boolean | void> | void;
  onSessionsMutated?: () => void;
}) {
  const {
    selectedId,
    detail,
    streaming,
    locale,
    isZh,
    setDetail,
    selectSession,
    onRestoreDraft,
    onResendAfterRewind,
    onSessionsMutated,
  } = params;

  const [rewindTarget, setRewindTarget] = useState<SessionMessage | null>(null);

  const handleForkFromMessage = useCallback(
    async (msg: SessionMessage) => {
      if (!detail || streaming) return;
      const forked = await forkSessionAtMessagePure({ detail, upToSeq: msg.seq, locale, isZh });
      onSessionsMutated?.();
      selectSession(forked.id);
    },
    [detail, streaming, locale, isZh, onSessionsMutated, selectSession],
  );

  const handleConfirmRewind = useCallback(async () => {
    if (!selectedId || !rewindTarget || streaming) return;
    const rawTarget = rewindTarget.contentText ?? '';
    const restored = extractPreservedPromptBlocks(rawTarget);
    const restoredBody = await rewindSessionToUserMessagePure({
      sessionId: selectedId,
      targetUserMsg: rewindTarget,
    });
    const cutoffSeq = rewindTarget.seq;
    setRewindTarget(null);
    setDetail((cur) =>
      cur ? { ...cur, messages: cur.messages.filter((m) => m.seq < cutoffSeq) } : cur,
    );
    void collabHubApi.tripRewindFence(selectedId, cutoffSeq).catch(() => {});
    onRestoreDraft(restored.bodyText || restoredBody, {
      quoteText: restored.quoteText,
      chips: restored.attachmentChips,
      preservedPrefix: restored.preservedPrefix,
    });
    onSessionsMutated?.();
  }, [selectedId, rewindTarget, streaming, setDetail, onRestoreDraft, onSessionsMutated]);

  const handleCommitInlineEdit = useCallback(
    async (targetUserMsg: SessionMessage, nextText: string) => {
      const trimmed = nextText.trim();
      if (!selectedId || streaming || !trimmed) return;
      const preserved = extractPreservedPromptBlocks(targetUserMsg.contentText ?? '');
      await rewindSessionToUserMessagePure({
        sessionId: selectedId,
        targetUserMsg,
      });
      const cutoffSeq = targetUserMsg.seq;
      const priorMessages = (detail?.messages ?? []).filter((m) => m.seq < cutoffSeq);
      const isEditingFirstTurn = priorMessages.length === 0;
      const nextTitle = isEditingFirstTurn ? deriveEditedSessionTitle(trimmed) : '';
      setDetail((cur) => {
        if (!cur) return cur;
        if (isEditingFirstTurn && nextTitle) {
          return {
            ...cur,
            session: {
              ...cur.session,
              session: { ...cur.session.session, title: nextTitle },
            },
            messages: priorMessages,
          };
        }
        return { ...cur, messages: priorMessages };
      });
      if (isEditingFirstTurn && nextTitle) {
        await apiRequest(`/api/v1/sessions/${encodeURIComponent(selectedId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: nextTitle }),
        }).catch(() => {});
      }
      void collabHubApi.tripRewindFence(selectedId, cutoffSeq).catch(() => {});
      onSessionsMutated?.();
      const effectiveText = preserved.preservedPrefix
        ? `${preserved.preservedPrefix}\n\n${trimmed}`
        : trimmed;
      await onResendAfterRewind?.(effectiveText, priorMessages, {
        quoteText: preserved.quoteText,
        chips: preserved.attachmentChips,
        preservedPrefix: preserved.preservedPrefix,
      });
    },
    [selectedId, detail, streaming, setDetail, onSessionsMutated, onResendAfterRewind],
  );

  return {
    rewindTarget,
    setRewindTarget,
    handleForkFromMessage,
    handleConfirmRewind,
    handleCommitInlineEdit,
  };
}
