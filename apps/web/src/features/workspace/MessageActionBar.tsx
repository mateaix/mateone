import { useState, type ReactNode } from 'react';
import { Check, Copy, GitBranch, History, Link2, Pencil, Quote, RotateCcw } from 'lucide-react';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';

function ActionIconButton({
  label,
  testId,
  onClick,
  children,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-testid={testId}
      className="mo-action-icon-btn inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
    >
      {children}
      <span role="tooltip" className="mo-action-tooltip">
        {label}
      </span>
    </button>
  );
}

export function MessageActionBar({
  role,
  copyText,
  createdAt,
  badge,
  revealOnHover = false,
  onQuote,
  onEdit,
  onRegenerate,
  onShareLink,
  onFork,
  onRewind,
}: {
  role: 'user' | 'assistant';
  copyText: string;
  createdAt?: number;
  badge?: {
    live: boolean;
    engine: string;
    inputTokens?: number;
    outputTokens?: number;
  } | null;
  revealOnHover?: boolean;
  onQuote: (text: string) => void;
  onEdit?: (text: string) => void;
  onRegenerate?: () => void;
  onShareLink?: () => Promise<void>;
  onFork?: () => void;
  onRewind?: () => void;
}) {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  const forkLabel =
    locale === 'zh-CN' ? '分支新会话' : locale === 'ko' ? '새 세션 분기' : 'Fork session';
  const rewindLabel =
    locale === 'zh-CN' ? '回退到此处重编' : locale === 'ko' ? '이 지점으로 되돌리기' : 'Rewind to here';

  const handleCopy = () => {
    void copyTextToClipboard(copyText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleShare = async () => {
    if (!onShareLink) return;
    await onShareLink();
    setShared(true);
    setTimeout(() => setShared(false), 1800);
  };

  const timeLabel = createdAt
    ? new Date(createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div
      className={`flex flex-wrap items-center gap-1 pt-1.5 text-[11px] transition-opacity ${
        role === 'user' ? 'justify-end' : 'justify-start'
      } ${revealOnHover ? 'opacity-0 group-hover:opacity-100 focus-within:opacity-100' : ''}`}
      style={{ color: 'var(--mo-fg-muted)' }}
    >
      <div className={`inline-flex items-center gap-0.5 ${role === 'assistant' ? '-ml-1.5' : ''}`}>
        <ActionIconButton
          label={copied ? t('chat.copied') : t('chat.copy')}
          testId="msg-action-copy"
          onClick={handleCopy}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-primary)' }} strokeWidth={1.85} />
          ) : (
            <Copy className="h-3.5 w-3.5" strokeWidth={1.85} />
          )}
        </ActionIconButton>

        <ActionIconButton
          label={t('chat.quote')}
          testId="msg-action-quote"
          onClick={() => onQuote(copyText)}
        >
          <Quote className="h-3.5 w-3.5" strokeWidth={1.85} />
        </ActionIconButton>

        {role === 'user' && onEdit && (
          <ActionIconButton
            label={t('chat.edit')}
            testId="msg-action-edit"
            onClick={() => onEdit(copyText)}
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.85} />
          </ActionIconButton>
        )}

        {role === 'assistant' && onRegenerate && (
          <ActionIconButton
            label={t('chat.regenerate')}
            testId="msg-action-regenerate"
            onClick={onRegenerate}
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.85} />
          </ActionIconButton>
        )}

        {role === 'assistant' && onShareLink && (
          <ActionIconButton
            label={shared ? t('chat.linkCopied') : t('chat.shareLink')}
            testId="msg-action-share"
            onClick={() => void handleShare()}
          >
            {shared ? (
              <Check className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-primary)' }} strokeWidth={1.85} />
            ) : (
              <Link2 className="h-3.5 w-3.5" strokeWidth={1.85} />
            )}
          </ActionIconButton>
        )}

        {onFork && (
          <ActionIconButton label={forkLabel} testId="msg-action-fork" onClick={onFork}>
            <GitBranch className="h-3.5 w-3.5" strokeWidth={1.85} />
          </ActionIconButton>
        )}

        {role === 'user' && onRewind && (
          <ActionIconButton label={rewindLabel} testId="msg-action-rewind" onClick={onRewind}>
            <History className="h-3.5 w-3.5" strokeWidth={1.85} />
          </ActionIconButton>
        )}
      </div>

      {(badge || timeLabel) && (
        <span
          aria-hidden="true"
          className="mx-1 h-3 w-px"
          style={{ backgroundColor: 'var(--mo-border-default)' }}
        />
      )}

      {badge && (
        <span
          className="inline-flex h-5 items-center gap-1.5 rounded-full px-2 text-[10px] font-medium"
          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor: badge.live ? 'var(--mo-fg-secondary)' : 'var(--mo-fg-muted)',
            }}
          />
          {badge.live ? t('workspace.liveBadge') : t('workspace.fallbackBadge')} · {badge.engine}
          {((badge.inputTokens ?? 0) + (badge.outputTokens ?? 0)) > 0 && (
            <span className="font-mono opacity-80">
              · {((badge.inputTokens ?? 0) + (badge.outputTokens ?? 0)).toLocaleString()} tok
            </span>
          )}
        </span>
      )}

      {timeLabel && <span className="px-1 text-[10px] opacity-75">{timeLabel}</span>}
    </div>
  );
}
