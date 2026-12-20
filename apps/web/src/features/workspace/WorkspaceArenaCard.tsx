import { useEffect, useState, type ReactNode } from 'react';
import {
  Check,
  CheckCircle2,
  Columns2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileDown,
  GitCompareArrows,
  Loader2,
  RefreshCw,
  Scale,
  Trophy,
  Zap,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import { RichAnswerCard, ThinkingBlockCard } from '../../components/RichAnswerCard';
import type { UiSelectOption } from '../../components/ui';
import { ArenaDiffView } from './ArenaDiffView';
import {
  buildArenaComparisonSummary,
  buildArenaMarkdownReport,
  computeSlotMetrics,
  detectFasterSide,
  formatSlotCost,
} from './arenaMetrics';
import {
  clearArenaStats,
  formatTopArenaLeaders,
  readArenaStats,
  recordArenaTie,
  recordArenaWin,
  type ArenaStatsMap,
} from './arenaStatsStore';
import { ImageLightboxModal } from './ImageLightboxModal';
import { UserMessageImageStrip } from './UserMessageImageStrip';
import { WorkspaceDebateSection } from './WorkspaceDebateSection';
import { parseUserDisplayParts, type ArenaState } from './workspaceTypes';

export interface WorkspaceArenaCardProps<TTool extends { status: string; name: string }> {
  arenaState: ArenaState<TTool>;
  isZh?: boolean;
  streamElapsedSec: number;
  onRetryArenaSlots: (sides: Array<'left' | 'right'>) => void;
  onDismiss: () => void;
  onAdoptWinner: (side: 'left' | 'right') => void;
  onStartDebate?: (judgeSel?: string) => void;
  onAdoptConsensus?: () => void;
  modelSourceOptions?: UiSelectOption[];
  judgeSelection?: string;
  renderSlotTools: (tools: TTool[]) => ReactNode;
}

export function WorkspaceArenaCard<TTool extends { status: string; name: string }>({
  arenaState,
  streamElapsedSec,
  onRetryArenaSlots,
  onDismiss,
  onAdoptWinner,
  onStartDebate,
  onAdoptConsensus,
  renderSlotTools,
}: WorkspaceArenaCardProps<TTool>) {
  const { t } = useI18n();
  const [blindMode, setBlindMode] = useState(false);
  const [viewMode, setViewMode] = useState<'side-by-side' | 'diff'>('side-by-side');
  const [copiedSide, setCopiedSide] = useState<'left' | 'right' | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const [tieRecorded, setTieRecorded] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [stats, setStats] = useState<ArenaStatsMap>(() => readArenaStats());

  const isDebateActive = arenaState.mode === 'debate' || Boolean(arenaState.debate);
  const proposalsReady =
    !arenaState.left.streaming &&
    !arenaState.right.streaming &&
    Boolean(arenaState.left.buffer.trim()) &&
    Boolean(arenaState.right.buffer.trim());
  const bothFinished = !arenaState.left.streaming && !arenaState.right.streaming;
  const anyDebateStreaming =
    arenaState.left.streaming ||
    arenaState.right.streaming ||
    Boolean(arenaState.debate?.critiqueA.streaming) ||
    Boolean(arenaState.debate?.critiqueB.streaming) ||
    Boolean(arenaState.debate?.verdict?.streaming);

  const fasterSide = detectFasterSide(arenaState.left, arenaState.right);
  const summary = proposalsReady
    ? buildArenaComparisonSummary(arenaState.left, arenaState.right)
    : null;
  const leaders = formatTopArenaLeaders(stats, 5);
  const parsedUser = parseUserDisplayParts(arenaState.composedPrompt || arenaState.displayPrompt);

  const displayLabelFor = (side: 'left' | 'right') => {
    if (blindMode) {
      return side === 'left' ? t('arena.blindModelA') : t('arena.blindModelB');
    }
    return side === 'left' ? arenaState.left.label : arenaState.right.label;
  };

  const handleCopySide = (side: 'left' | 'right', text: string) => {
    void copyTextToClipboard(text);
    setCopiedSide(side);
    setTimeout(() => setCopiedSide((cur) => (cur === side ? null : cur)), 1500);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        setBlindMode((v) => !v);
      } else if (key === 'd' && proposalsReady) {
        e.preventDefault();
        setViewMode((v) => (v === 'diff' ? 'side-by-side' : 'diff'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [proposalsReady]);

  const buildReport = () =>
    buildArenaMarkdownReport({
      prompt: arenaState.displayPrompt || arenaState.composedPrompt,
      left: arenaState.left,
      right: arenaState.right,
      blindMode,
      blindLabelA: t('arena.blindModelA'),
      blindLabelB: t('arena.blindModelB'),
      verdictLabel: t('debate.round3Title'),
      verdictText: arenaState.debate?.verdict?.buffer,
      freeLabel: t('arena.costFree'),
    });

  const handleExportMarkdown = () => {
    void copyTextToClipboard(buildReport());
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 1800);
  };

  const handleDownloadMarkdown = () => {
    const blob = new Blob([buildReport()], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mateone-pk-comparison.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleRecordTie = () => {
    setStats(recordArenaTie(arenaState.left.label, arenaState.right.label));
    setTieRecorded(true);
  };

  const handleAdopt = (side: 'left' | 'right') => {
    const winnerLabel = side === 'left' ? arenaState.left.label : arenaState.right.label;
    const loserLabel = side === 'left' ? arenaState.right.label : arenaState.left.label;
    setStats(recordArenaWin(winnerLabel, loserLabel));
    setBlindMode(false);
    onAdoptWinner(side);
  };

  const activeStage = arenaState.debate?.phase === 'synthesis' || arenaState.debate?.phase === 'complete'
    ? 3
    : arenaState.debate?.phase === 'critique'
      ? 2
      : 1;

  return (
    <div className="space-y-3">
      {!arenaState.userMessagePersisted && (
        <div className="flex justify-end">
          <div
            className="max-w-[82%] space-y-2 rounded-3xl px-4 py-2.5 text-sm leading-relaxed"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {parsedUser.images.length > 0 && (
              <UserMessageImageStrip
                images={parsedUser.images}
                onOpenGallery={(idx) => setGalleryIndex(idx)}
              />
            )}
            {parsedUser.quoteText && (
              <blockquote
                className="border-l-2 pl-2.5 text-xs whitespace-pre-wrap opacity-80"
                style={{ borderColor: 'var(--mo-border-strong)' }}
              >
                {parsedUser.quoteText}
              </blockquote>
            )}
            {parsedUser.bodyText && (
              <div className="whitespace-pre-wrap">{parsedUser.bodyText}</div>
            )}
          </div>
        </div>
      )}

      <div
        className="space-y-3 rounded-2xl border p-4"
        style={{
          backgroundColor: 'var(--mo-composer-bg)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center gap-2 text-xs font-semibold"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            {isDebateActive ? (
              <Scale className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
            ) : (
              <Columns2 className="h-4 w-4" style={{ color: 'var(--mo-fg-secondary)' }} />
            )}
            <span>
              {isDebateActive ? t('arena.debateTitle') : t('arena.sideBySideTitle')}
            </span>
            {anyDebateStreaming && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-primary)' }}
              >
                <Loader2 className="h-3 w-3 animate-spin" />
                <span className="font-mono tabular-nums">{streamElapsedSec.toFixed(1)}s</span>
              </span>
            )}
            {leaders.length > 0 && !blindMode && (
              <div className="relative">
                <button
                  type="button"
                  data-testid="arena-leaderboard-btn"
                  onClick={() => setShowLeaderboard((v) => !v)}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-normal"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: showLeaderboard ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                    color: 'var(--mo-fg-muted)',
                  }}
                >
                  <Trophy className="h-2.5 w-2.5 text-amber-500" />
                  <span>
                    {t('arena.statsBadge', {
                      label: leaders[0].label,
                      wins: leaders[0].wins,
                    })}
                  </span>
                </button>
                {showLeaderboard && (
                  <div
                    data-testid="arena-leaderboard-popover"
                    className="absolute left-0 top-7 z-30 w-64 space-y-2 rounded-xl border p-3 shadow-xl"
                    style={{
                      backgroundColor: 'var(--mo-bg-surface)',
                      borderColor: 'var(--mo-border-default)',
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                        {t('arena.leaderboardTitle')}
                      </span>
                      <button
                        type="button"
                        data-testid="arena-leaderboard-clear"
                        onClick={() => {
                          clearArenaStats();
                          setStats({});
                          setShowLeaderboard(false);
                        }}
                        className="cursor-pointer text-[10px] hover:underline"
                        style={{ color: 'var(--mo-fg-muted)' }}
                      >
                        {t('arena.statsClear')}
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {leaders.map((item, idx) => {
                        const ties = item.ties ?? 0;
                        const total = Math.max(1, item.wins + item.losses + ties);
                        const rate = Math.round((item.wins / total) * 100);
                        return (
                          <div key={item.label} className="space-y-0.5 text-[10.5px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                                #{idx + 1} {item.label}
                              </span>
                              <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                {item.wins}W-{item.losses}L{ties > 0 ? `-${ties}T` : ''} · {t('arena.leaderboardWinRate', { pct: rate })}
                              </span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--mo-bg-canvas)' }}>
                              <div
                                className="h-full rounded-full bg-amber-500/80"
                                style={{ width: `${rate}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="arena-blind-toggle"
              onClick={() => setBlindMode((v) => !v)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
              style={{
                backgroundColor: blindMode ? 'var(--mo-send-bg)' : 'transparent',
                borderColor: blindMode ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                color: blindMode ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
              }}
            >
              {blindMode ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              <span>{blindMode ? t('arena.revealModels') : t('arena.blindMode')}</span>
            </button>

            {proposalsReady && (
              <button
                type="button"
                data-testid="arena-diff-toggle"
                onClick={() =>
                  setViewMode((v) => (v === 'diff' ? 'side-by-side' : 'diff'))
                }
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                style={{
                  backgroundColor: viewMode === 'diff' ? 'var(--mo-send-bg)' : 'transparent',
                  borderColor: viewMode === 'diff' ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                  color: viewMode === 'diff' ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                }}
              >
                {viewMode === 'diff' ? (
                  <Columns2 className="h-3 w-3" />
                ) : (
                  <GitCompareArrows className="h-3 w-3" />
                )}
                <span>
                  {viewMode === 'diff' ? t('arena.viewSideBySide') : t('arena.viewDiff')}
                </span>
              </button>
            )}

            {proposalsReady && (
              <button
                type="button"
                data-testid="arena-export-md-btn"
                onClick={handleExportMarkdown}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: copiedReport ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)',
                }}
              >
                {copiedReport ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <FileDown className="h-3 w-3" />
                )}
                <span>
                  {copiedReport ? t('arena.exportedMarkdown') : t('arena.exportMarkdown')}
                </span>
              </button>
            )}

            {proposalsReady && (
              <button
                type="button"
                data-testid="arena-download-md-btn"
                onClick={handleDownloadMarkdown}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <Download className="h-3 w-3" />
                <span>{t('arena.downloadMarkdown')}</span>
              </button>
            )}

            {proposalsReady && !arenaState.debate && onStartDebate && (
              <button
                type="button"
                data-testid="arena-start-debate-btn"
                onClick={() => onStartDebate()}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <Scale className="h-3 w-3" />
                <span>{t('arena.startDebate')}</span>
              </button>
            )}

            {(arenaState.left.error || arenaState.right.error) && bothFinished && (
              <button
                type="button"
                onClick={() => {
                  const failedSides: Array<'left' | 'right'> = [];
                  if (arenaState.left.error) failedSides.push('left');
                  if (arenaState.right.error) failedSides.push('right');
                  onRetryArenaSlots(failedSides);
                }}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <RefreshCw className="h-3 w-3" />
                <span>{t('arena.retryFailed')}</span>
              </button>
            )}

            {bothFinished && (
              <button
                type="button"
                data-testid="arena-retry-both-btn"
                onClick={() => onRetryArenaSlots(['left', 'right'])}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <RefreshCw className="h-3 w-3" />
                <span>{t('arena.retryBoth')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onDismiss}
              className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-full border px-2.5 text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              {t('arena.dismiss')}
            </button>
          </div>
        </div>

        {summary && (
          <div
            data-testid="arena-summary-strip"
            className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-1.5 text-[10.5px]"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {summary.fasterSide && summary.latencyDeltaMs != null && (
              <span className="inline-flex items-center gap-1 font-medium text-amber-500">
                <Zap className="h-3 w-3" />
                <span>
                  {t('arena.summaryFasterDelta', {
                    side: summary.fasterSide === 'left' ? 'A' : 'B',
                    delta: (summary.latencyDeltaMs / 1000).toFixed(1),
                    ratio: summary.speedRatio ? ` (${summary.speedRatio}×)` : '',
                  })}
                </span>
              </span>
            )}
            <span className="rounded-full px-2 py-0.5 font-mono text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-primary)' }}>
              {t('arena.summarySimilarity', { pct: summary.similarityPct })}
            </span>
            {(summary.leftTokens > 0 || summary.rightTokens > 0) && (
              <span className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('arena.summaryTokenPair', { a: summary.leftTokens, b: summary.rightTokens })}
              </span>
            )}
            <button
              type="button"
              data-testid="arena-tie-btn"
              disabled={tieRecorded}
              onClick={handleRecordTie}
              className="mo-hover ml-auto inline-flex h-5 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] font-medium disabled:cursor-default disabled:opacity-75"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: tieRecorded ? 'var(--mo-pill-bg)' : 'var(--mo-bg-surface)',
                color: tieRecorded ? 'var(--mo-accent-primary)' : 'var(--mo-fg-secondary)',
              }}
            >
              {tieRecorded ? <Check className="h-2.5 w-2.5 text-emerald-500" /> : <Scale className="h-2.5 w-2.5" />}
              <span>{tieRecorded ? t('arena.tieRecorded') : t('arena.markTie')}</span>
            </button>
          </div>
        )}

        {isDebateActive && (
          <div className="grid grid-cols-3 gap-2">
            {[
              { step: 1, label: t('arena.stage1') },
              { step: 2, label: t('arena.stage2') },
              { step: 3, label: t('arena.stage3') },
            ].map((item) => {
              const active = activeStage >= item.step;
              return (
                <div
                  key={item.step}
                  className="rounded-lg border px-2.5 py-1 text-center text-[11px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--mo-bg-surface)' : 'transparent',
                    borderColor: active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                    color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                >
                  {item.label}
                </div>
              );
            })}
          </div>
        )}

        {viewMode === 'diff' && proposalsReady ? (
          <ArenaDiffView
            leftText={arenaState.left.buffer}
            rightText={arenaState.right.buffer}
            leftLabel={displayLabelFor('left')}
            rightLabel={displayLabelFor('right')}
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {(['left', 'right'] as const).map((side) => {
              const slot = side === 'left' ? arenaState.left : arenaState.right;
              const metrics = computeSlotMetrics(slot);
              const costBadge = formatSlotCost(slot.costUsdMicros, slot.engine, t('arena.costFree'));
              const isFastest = fasterSide === side;
              const runningSlotTool = [...slot.tools].reverse().find((item) => item.status === 'running');
              const slotPhase = runningSlotTool
                ? `${t('arena.slotTools')} · ${runningSlotTool.name}`
                : slot.thinking && !slot.buffer
                  ? t('arena.slotReasoning')
                  : slot.buffer
                    ? t('arena.slotGenerating')
                    : t('arena.slotConnecting');
              return (
                <div
                  key={side}
                  className="relative flex min-w-0 flex-col justify-between space-y-3 overflow-hidden rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: slot.streaming
                      ? 'var(--mo-composer-border-focus)'
                      : 'var(--mo-border-default)',
                  }}
                >
                  {slot.streaming && (
                    <div className="mo-arena-progress-track" aria-hidden="true">
                      <div className="mo-arena-progress-bar" />
                    </div>
                  )}
                  <div className="space-y-2">
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 border-b pb-2"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: 'var(--mo-pill-bg)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        >
                          {side === 'left' ? 'A' : 'B'} · {displayLabelFor(side)}
                        </span>
                        {!blindMode && slot.supplier && (
                          <span
                            className="rounded-full border px-1.5 py-0.5 text-[9.5px] font-medium"
                            style={{
                              borderColor: 'var(--mo-border-default)',
                              color: 'var(--mo-fg-muted)',
                            }}
                          >
                            {slot.supplier}
                          </span>
                        )}
                        {isFastest && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-500">
                            <Zap className="h-2.5 w-2.5" />
                            <span>{t('arena.fastestBadge')}</span>
                          </span>
                        )}
                      </div>
                      {slot.streaming ? (
                        <span
                          className="inline-flex items-center gap-1.5 text-[10px] font-medium"
                          style={{ color: 'var(--mo-fg-secondary)' }}
                        >
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>{slotPhase}</span>
                          <span className="font-mono tabular-nums">
                            {streamElapsedSec.toFixed(1)}s
                          </span>
                        </span>
                      ) : slot.latencyMs != null ? (
                        <span
                          className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          <CheckCircle2
                            className="h-3 w-3"
                            style={{ color: 'var(--mo-fg-secondary)' }}
                          />
                          <span>{slot.latencyMs} ms</span>
                          {metrics.outputTokens > 0 && (
                            <span>· {metrics.outputTokens} tok</span>
                          )}
                          {metrics.tokensPerSec != null && (
                            <span>· {metrics.tokensPerSec} tok/s</span>
                          )}
                          {costBadge && (
                            <span>· {costBadge}</span>
                          )}
                        </span>
                      ) : null}
                    </div>

                    {slot.tools.length > 0 && renderSlotTools(slot.tools)}

                    {slot.thinking && (
                      <ThinkingBlockCard
                        text={slot.thinking}
                        closed={Boolean(slot.buffer)}
                        isStreaming={slot.streaming && !slot.buffer}
                        elapsedSec={streamElapsedSec}
                      />
                    )}

                    {slot.error ? (
                      <div
                        className="space-y-2 rounded-lg border px-2.5 py-2 text-xs"
                        style={{
                          borderColor:
                            'color-mix(in srgb, var(--mo-status-error) 32%, var(--mo-border-default))',
                          backgroundColor: 'var(--mo-bg-canvas)',
                          color: 'var(--mo-status-error)',
                        }}
                      >
                        <div className="break-words">{slot.error}</div>
                        {!slot.streaming && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => onRetryArenaSlots([side])}
                              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium"
                              style={{
                                borderColor: 'var(--mo-border-default)',
                                backgroundColor: 'var(--mo-composer-bg)',
                                color: 'var(--mo-fg-primary)',
                              }}
                            >
                              <RefreshCw className="h-2.5 w-2.5" />
                              <span>{t('arena.slotRetry')}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ) : slot.buffer ? (
                      <RichAnswerCard content={slot.buffer} isStreaming={slot.streaming} />
                    ) : (
                      <div className="space-y-2.5 py-2" aria-busy="true">
                        <div className="mo-skeleton-line w-11/12" />
                        <div className="mo-skeleton-line w-4/5" />
                        <div className="mo-skeleton-line w-3/5" />
                        <div
                          className="flex items-center gap-2 pt-1 text-[11px]"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          <span className="mo-bounce-dots" aria-hidden="true">
                            <span />
                            <span />
                            <span />
                          </span>
                          <span>{t('arena.waitingFirstToken')}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {!slot.streaming && slot.buffer.trim() && (
                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => handleCopySide(side, slot.buffer)}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        {copiedSide === side ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedSide === side ? t('arena.copied') : t('arena.copyAnswer')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRetryArenaSlots([side])}
                        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                        style={{
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-secondary)',
                        }}
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>{t('arena.slotRetry')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdopt(side)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--mo-send-bg)',
                          color: 'var(--mo-send-fg)',
                        }}
                      >
                        <Check className="h-3 w-3" />
                        <span>{t('arena.adoptAnswer')}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {arenaState.debate && onStartDebate && onAdoptConsensus && (
          <WorkspaceDebateSection
            debate={arenaState.debate}
            blindMode={blindMode}
            streamElapsedSec={streamElapsedSec}
            onRetryDebate={() => onStartDebate()}
            onAdoptConsensus={onAdoptConsensus}
          />
        )}
      </div>

      {galleryIndex !== null && (
        <ImageLightboxModal
          images={parsedUser.images
            .filter((img): img is typeof img & { dataUrl: string } => Boolean(img.dataUrl))
            .map((img) => ({ src: img.dataUrl, alt: img.name }))}
          initialIndex={galleryIndex}
          onClose={() => setGalleryIndex(null)}
        />
      )}
    </div>
  );
}
