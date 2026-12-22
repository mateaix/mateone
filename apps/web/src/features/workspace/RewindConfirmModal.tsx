import { useMemo } from 'react';
import { Bot, Info, Undo2, User } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiModal } from '../../components/ui';
import { stripReasoningTags } from './contextCompaction';
import { parseUserDisplayParts, type SessionMessage } from './workspaceTypes';

export interface RewindImpactSummary {
  total: number;
  userCount: number;
  assistantCount: number;
  hasToolActivity: boolean;
  previewItems: Array<{ id: string; role: string; excerpt: string }>;
}

export function summarizeRewindImpact(
  removedMessages: ReadonlyArray<Pick<SessionMessage, 'id' | 'role' | 'contentText' | 'usageJson'>>,
): RewindImpactSummary {
  let userCount = 0;
  let assistantCount = 0;
  let hasToolActivity = false;
  const previewItems: Array<{ id: string; role: string; excerpt: string }> = [];

  for (const m of removedMessages) {
    const raw = m.contentText ?? '';
    let cleaned = '';
    if (m.role === 'user') {
      userCount += 1;
      cleaned = parseUserDisplayParts(raw).bodyText;
    } else if (m.role === 'assistant') {
      assistantCount += 1;
      cleaned = stripReasoningTags(raw);
      if (/```diff\b/i.test(cleaned)) hasToolActivity = true;
      if (m.usageJson && /"toolCalls"\s*:\s*\[\s*\{/.test(m.usageJson)) {
        hasToolActivity = true;
      }
    } else {
      cleaned = raw;
    }
    const singleLine = cleaned.replace(/\s+/g, ' ').trim();
    const excerpt =
      singleLine.length > 90 ? `${singleLine.slice(0, 90)}...` : singleLine;
    if (previewItems.length < 6) {
      previewItems.push({ id: m.id, role: m.role, excerpt: excerpt || '—' });
    }
  }

  return {
    total: removedMessages.length,
    userCount,
    assistantCount,
    hasToolActivity,
    previewItems,
  };
}

export function RewindConfirmModal({
  open,
  removedCount,
  targetMessage,
  removedMessages,
  onClose,
  onConfirm,
}: {
  open: boolean;
  removedCount: number;
  targetMessage?: SessionMessage | null;
  removedMessages?: SessionMessage[];
  isZh?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const impact = useMemo(
    () => (removedMessages?.length ? summarizeRewindImpact(removedMessages) : null),
    [removedMessages],
  );
  const restoredPrompt = useMemo(() => {
    if (!targetMessage) return '';
    return parseUserDisplayParts(targetMessage.contentText ?? '').bodyText.trim();
  }, [targetMessage]);

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={t('rewind.modalTitle')}
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>{t('rewind.modalConfirm')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {restoredPrompt && (
          <div
            data-testid="rewind-target-preview"
            className="rounded-xl border p-2.5"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div
              className="mb-1 text-[10.5px] font-medium uppercase tracking-wide"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              {t('rewind.restorePromptLabel')}
            </div>
            <p
              className="line-clamp-3 whitespace-pre-wrap break-words text-xs leading-relaxed"
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              {restoredPrompt}
            </p>
          </div>
        )}

        {impact ? (
          <div
            data-testid="rewind-impact-summary"
            className="rounded-xl border p-2.5"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div
              className="mb-1.5 text-xs font-medium"
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              {t('rewind.impactSummary', {
                total: impact.total,
                users: impact.userCount,
                assistants: impact.assistantCount,
              })}
            </div>
            <ul className="max-h-36 space-y-1 overflow-y-auto">
              {impact.previewItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start gap-1.5 text-[11px] leading-snug"
                  style={{ color: 'var(--mo-fg-secondary)' }}
                >
                  {item.role === 'user' ? (
                    <User className="mt-0.5 h-3 w-3 shrink-0 opacity-70" />
                  ) : (
                    <Bot className="mt-0.5 h-3 w-3 shrink-0 opacity-70" />
                  )}
                  <span className="truncate">{item.excerpt}</span>
                </li>
              ))}
            </ul>
            {impact.total > impact.previewItems.length && (
              <div
                className="mt-1.5 text-[10.5px]"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                {t('rewind.moreRemoved', {
                  count: impact.total - impact.previewItems.length,
                })}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('rewind.modalBody', {
              count: removedCount,
              following: Math.max(0, removedCount - 1),
            })}
          </p>
        )}

        <div
          className="flex items-start gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('rewind.chatOnlyHint')}</span>
        </div>
      </div>
    </UiModal>
  );
}
