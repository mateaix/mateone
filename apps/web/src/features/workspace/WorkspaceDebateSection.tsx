import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Gavel,
  Loader2,
  MessageSquareMore,
  RefreshCw,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { RichAnswerCard, ThinkingBlockCard } from '../../components/RichAnswerCard';
import type { ConsensusDebateState, DebateSlotResult } from './consensusDebate';

export interface WorkspaceDebateSectionProps {
  debate: ConsensusDebateState;
  blindMode?: boolean;
  isZh?: boolean;
  streamElapsedSec: number;
  onRetryDebate: () => void;
  onAdoptConsensus: () => void;
}

function renderSlotBody(
  slot: DebateSlotResult,
  streamElapsedSec: number,
  emptyLabel: string,
) {
  if (slot.error) {
    return (
      <div
        className="rounded-lg border px-2.5 py-2 text-xs break-words"
        style={{
          borderColor: 'color-mix(in srgb, var(--mo-status-error) 32%, var(--mo-border-default))',
          backgroundColor: 'var(--mo-bg-canvas)',
          color: 'var(--mo-status-error)',
        }}
      >
        {slot.error}
      </div>
    );
  }
  if (!slot.buffer) {
    return (
      <div className="space-y-2 py-1" aria-busy="true">
        <div className="mo-skeleton-line w-10/12" />
        <div className="mo-skeleton-line w-3/4" />
        <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>{emptyLabel}</span>
          <span className="font-mono tabular-nums">{streamElapsedSec.toFixed(1)}s</span>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {slot.thinking && (
        <ThinkingBlockCard
          text={slot.thinking}
          closed={Boolean(slot.buffer)}
          isStreaming={slot.streaming && !slot.buffer}
          elapsedSec={streamElapsedSec}
        />
      )}
      <RichAnswerCard content={slot.buffer} isStreaming={slot.streaming} />
      {!slot.streaming && slot.latencyMs != null && (
        <div
          className="flex items-center justify-end gap-1 font-mono text-[10px] tabular-nums"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          <CheckCircle2 className="h-3 w-3" />
          <span>{slot.latencyMs} ms</span>
        </div>
      )}
    </div>
  );
}

export function WorkspaceDebateSection({
  debate,
  blindMode = false,
  streamElapsedSec,
  onRetryDebate,
  onAdoptConsensus,
}: WorkspaceDebateSectionProps) {
  const { t } = useI18n();
  const [critiqueExpanded, setCritiqueExpanded] = useState(true);
  const critiqueBusy = debate.critiqueA.streaming || debate.critiqueB.streaming;
  const critiqueDone = !critiqueBusy;

  return (
    <div className="space-y-3 pt-1">
      {/* Round 2: Adversarial Cross-Critique */}
      <div
        data-testid="debate-critique-section"
        className="rounded-xl border"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: critiqueBusy
            ? 'var(--mo-composer-border-focus)'
            : 'var(--mo-border-default)',
        }}
      >
        <button
          type="button"
          onClick={() => setCritiqueExpanded((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left"
        >
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {critiqueExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
            )}
            <MessageSquareMore className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('debate.round2Title')}</span>
          </div>
          <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {critiqueBusy ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>{t('debate.peerReviewing')}</span>
              </span>
            ) : critiqueDone ? (
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" style={{ color: 'var(--mo-accent-primary)' }} />
                <span>{t('debate.critiquesComplete')}</span>
              </span>
            ) : null}
          </span>
        </button>

        {critiqueExpanded && (
          <div className="grid gap-3 border-t p-3.5 md:grid-cols-2" style={{ borderColor: 'var(--mo-border-default)' }}>
            {[
              { key: 'a', tag: t('debate.aCritiquesB'), slot: debate.critiqueA },
              { key: 'b', tag: t('debate.bCritiquesA'), slot: debate.critiqueB },
            ].map((item) => (
              <div
                key={item.key}
                className="min-w-0 space-y-2 rounded-xl border p-3"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex items-center justify-between gap-2 border-b pb-1.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                  <span
                    className="truncate rounded-full px-2 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    {item.tag} ·{' '}
                    {blindMode
                      ? item.key === 'a'
                        ? t('arena.blindModelA')
                        : t('arena.blindModelB')
                      : item.slot.label}
                  </span>
                </div>
                {renderSlotBody(
                  item.slot,
                  streamElapsedSec,
                  t('debate.reviewingPeer'),
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Round 3: Arbiter Consensus Verdict */}
      {debate.verdict && (
        <div
          data-testid="debate-verdict-card"
          className="relative space-y-3 overflow-hidden rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: debate.verdict.streaming
              ? 'var(--mo-composer-border-focus)'
              : 'var(--mo-accent-primary)',
          }}
        >
          {debate.verdict.streaming && (
            <div className="mo-arena-progress-track" aria-hidden="true">
              <div className="mo-arena-progress-bar" />
            </div>
          )}

          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <Gavel className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
              <span>{t('debate.round3Title')}</span>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {t('composer.judgeLabel')} · {blindMode ? t('arena.blindJudge') : debate.judgeLabel}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {debate.verdict.streaming ? (
                <span className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>{t('debate.synthesizing')}</span>
                </span>
              ) : debate.verdict.error ? (
                <button
                  type="button"
                  onClick={onRetryDebate}
                  className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{t('debate.retryVerdict')}</span>
                </button>
              ) : null}
            </div>
          </div>

          {renderSlotBody(
            debate.verdict,
            streamElapsedSec,
            t('debate.synthesizingDesc'),
          )}

          {!debate.verdict.streaming && debate.verdict.buffer.trim() && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-testid="debate-adopt-consensus-btn"
                onClick={onAdoptConsensus}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <Check className="h-3.5 w-3.5" />
                <span>{t('debate.adoptConsensus')}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
