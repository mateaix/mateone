import { useMemo, useRef, useState, type RefObject } from 'react';
import { MessageSquareDashed, Send, Square, Users, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { VoiceInputButton } from '../workspace/VoiceInputButton';
import { mergeDictationTranscript } from '../workspace/useVoiceDictation';
import { CompanionAvatar } from './CompanionAvatar';
import type { NormalizedBotProfile } from './companionTypes';
import type { GroupQuoteMeta } from './companionUxStore';

interface MentionCandidate {
  id: string;
  label: string;
  subtitle: string;
  bot?: NormalizedBotProfile;
}

export function BotGroupComposer({
  draft,
  setDraft,
  textareaRef,
  memberBots,
  replyQuote,
  onClearQuote,
  isBusy,
  roundtableMode,
  onToggleRoundtable,
  onInsertMention,
  onSend,
  onStop,
}: {
  draft: string;
  setDraft: React.Dispatch<React.SetStateAction<string>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  memberBots: NormalizedBotProfile[];
  replyQuote: GroupQuoteMeta | null;
  onClearQuote: () => void;
  isBusy: boolean;
  roundtableMode: boolean;
  onToggleRoundtable: () => void;
  onInsertMention: (name: string) => void;
  onSend: () => void;
  onStop: () => void;
}) {
  const { t } = useI18n();
  const [caret, setCaret] = useState(0);
  const [menuIndex, setMenuIndex] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const activeRef = textareaRef ?? localRef;

  const atMatch = useMemo(() => {
    const safe = Math.max(0, Math.min(caret, draft.length));
    const before = draft.slice(0, safe);
    const m = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (!m) return null;
    const query = m[1] ?? '';
    return {
      query,
      from: safe - query.length - 1,
      to: safe,
    };
  }, [draft, caret]);

  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    if (!atMatch || atMatch.from === dismissedAt) return [];
    const q = atMatch.query.toLowerCase();
    const list: MentionCandidate[] = [
      { id: 'all', label: 'all', subtitle: t('groupComposer.mentionAllDesc') },
      ...memberBots.map((b) => ({
        id: b.id,
        label: b.name,
        subtitle: b.defaultHarness + (b.defaultModel ? ` · ${b.defaultModel}` : ''),
        bot: b,
      })),
    ];
    return q
      ? list.filter((c) => c.label.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q))
      : list;
  }, [atMatch, dismissedAt, memberBots, t]);

  const applyCandidate = (cand: MentionCandidate) => {
    if (!atMatch) return;
    const inserted = `@${cand.label} `;
    const next = `${draft.slice(0, atMatch.from)}${inserted}${draft.slice(atMatch.to)}`;
    const nextCaret = atMatch.from + inserted.length;
    setDraft(next);
    setCaret(nextCaret);
    setMenuIndex(0);
    setTimeout(() => {
      activeRef.current?.focus();
      activeRef.current?.setSelectionRange(nextCaret, nextCaret);
    }, 0);
  };

  return (
    <div className="relative border-t p-3" style={{ borderColor: 'var(--mo-border-default)' }}>
      {mentionCandidates.length > 0 && (
        <div
          data-testid="group-mention-popover"
          className="absolute right-3 bottom-full left-3 z-30 mb-1 max-h-48 overflow-y-auto rounded-xl border p-1 shadow-lg"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {mentionCandidates.map((cand, idx) => (
            <button
              key={cand.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyCandidate(cand);
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs"
              style={{
                backgroundColor: idx === menuIndex ? 'var(--mo-bg-surface)' : 'transparent',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {cand.bot ? (
                <div className="h-5 w-5 shrink-0 text-[10px]">
                  <CompanionAvatar
                    emoji={cand.bot.avatar.emoji}
                    color={cand.bot.avatar.color}
                    name={cand.bot.name}
                  />
                </div>
              ) : (
                <Users className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
              )}
              <span className="font-medium">@{cand.label}</span>
              <span className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {cand.subtitle}
              </span>
            </button>
          ))}
        </div>
      )}

      {replyQuote && (
        <div
          data-testid="group-composer-quote-bar"
          className="mb-2 flex items-center justify-between gap-2 rounded-xl border-l-2 px-3 py-1.5 text-[11px]"
          style={{
            borderColor: 'var(--mo-accent-primary)',
            backgroundColor: 'var(--mo-bg-surface)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <div className="min-w-0 truncate">
            <span className="font-semibold">{replyQuote.senderName}: </span>
            <span>{replyQuote.excerpt}</span>
          </div>
          <button
            type="button"
            onClick={onClearQuote}
            className="mo-hover shrink-0 cursor-pointer opacity-70 hover:opacity-100"
            aria-label={t('common.cancel')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap gap-1">
          {memberBots.map((mb) => (
            <button
              key={mb.id}
              type="button"
              onClick={() => onInsertMention(mb.name)}
              className="mo-hover cursor-pointer rounded-full border px-2 py-0.5 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              @{mb.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          data-testid="group-roundtable-toggle"
          aria-pressed={roundtableMode}
          data-state={roundtableMode ? 'active' : 'inactive'}
          onClick={onToggleRoundtable}
          disabled={memberBots.length < 2}
          title={t('groupComposer.roundtableTitle')}
          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] font-medium disabled:opacity-40"
          style={{
            backgroundColor: roundtableMode ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
            borderColor: roundtableMode ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
            color: roundtableMode ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
          }}
        >
          <MessageSquareDashed className="h-3 w-3" />
          <span>{t('groupComposer.roundtableBtn')}</span>
        </button>
      </div>

      {roundtableMode && (
        <div
          data-testid="group-roundtable-banner"
          className="mb-2 flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-[11px]"
          style={{
            borderColor: 'var(--mo-accent-primary)',
            backgroundColor: 'var(--mo-bg-surface)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            <MessageSquareDashed className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
            <span className="truncate">{t('groupComposer.roundtableActiveBanner')}</span>
          </span>
          <button
            type="button"
            onClick={onToggleRoundtable}
            className="mo-hover shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('groupComposer.roundtableExit')}
          </button>
        </div>
      )}

      <div className="flex items-end gap-2">
        <textarea
          ref={activeRef}
          rows={1}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setMenuIndex(0);
            setDismissedAt(null);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(120, e.target.scrollHeight)}px`;
          }}
          onClick={(e) => setCaret(e.currentTarget.selectionStart ?? draft.length)}
          onKeyUp={(e) => setCaret(e.currentTarget.selectionStart ?? draft.length)}
          onKeyDown={(e) => {
            if (mentionCandidates.length > 0 && !e.nativeEvent.isComposing) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setMenuIndex((i) => (i + 1) % mentionCandidates.length);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setMenuIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                const target = mentionCandidates[menuIndex] ?? mentionCandidates[0];
                if (target) applyCandidate(target);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setDismissedAt(atMatch?.from ?? null);
                return;
              }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSend();
            }
          }}
          placeholder={
            roundtableMode
              ? t('groupComposer.roundtablePlaceholder')
              : t('bots.groups.messagePlaceholder')
          }
          className="max-h-32 min-h-[36px] min-w-0 flex-1 resize-none rounded-xl border bg-transparent px-3 py-2 text-xs leading-relaxed outline-none"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-canvas)',
          }}
        />
        <VoiceInputButton
          disabled={isBusy}
          onTranscript={(chunk) => {
            const curCaret = activeRef.current?.selectionStart ?? draft.length;
            const merged = mergeDictationTranscript(draft, curCaret, chunk);
            setDraft(merged.text);
            setCaret(merged.nextCaret);
            setTimeout(() => {
              activeRef.current?.focus();
              activeRef.current?.setSelectionRange(merged.nextCaret, merged.nextCaret);
            }, 0);
          }}
        />
        {isBusy ? (
          <button
            type="button"
            onClick={onStop}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            aria-label={t('common.stop')}
          >
            <Square className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={onSend}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full disabled:opacity-40"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            aria-label={t('common.send')}
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
