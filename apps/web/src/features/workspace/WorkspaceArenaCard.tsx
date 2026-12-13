import type { ReactNode } from 'react';
import { Check, CheckCircle2, Columns2, Loader2, RefreshCw, Scale } from 'lucide-react';
import { RichAnswerCard, ThinkingBlockCard } from '../../components/RichAnswerCard';
import type { UiSelectOption } from '../../components/ui';
import { WorkspaceDebateSection } from './WorkspaceDebateSection';
import type { ArenaState } from './workspaceTypes';

export interface WorkspaceArenaCardProps<TTool extends { status: string; name: string }> {
  arenaState: ArenaState<TTool>;
  isZh: boolean;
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
  isZh,
  streamElapsedSec,
  onRetryArenaSlots,
  onDismiss,
  onAdoptWinner,
  onStartDebate,
  onAdoptConsensus,
  renderSlotTools,
}: WorkspaceArenaCardProps<TTool>) {
  const isDebateActive = arenaState.mode === 'debate' || Boolean(arenaState.debate);
  const proposalsReady =
    !arenaState.left.streaming &&
    !arenaState.right.streaming &&
    Boolean(arenaState.left.buffer.trim()) &&
    Boolean(arenaState.right.buffer.trim());
  const anyDebateStreaming =
    arenaState.left.streaming ||
    arenaState.right.streaming ||
    Boolean(arenaState.debate?.critiqueA.streaming) ||
    Boolean(arenaState.debate?.critiqueB.streaming) ||
    Boolean(arenaState.debate?.verdict?.streaming);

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
            className="max-w-[82%] rounded-3xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {arenaState.displayPrompt}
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
              {isDebateActive
                ? isZh
                  ? '跨 Agent 共识辩论 · 3 轮裁决'
                  : 'Cross-Agent Consensus Debate'
                : isZh
                  ? '多模型 / 多 CLI 实时对比 PK'
                  : 'Side-by-Side Model / CLI Arena'}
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
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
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
                <span>{isZh ? '发起共识辩论' : 'Start Consensus Debate'}</span>
              </button>
            )}
            {(arenaState.left.error || arenaState.right.error) &&
              !arenaState.left.streaming &&
              !arenaState.right.streaming && (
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
                  <span>{isZh ? '重跑失败项' : 'Retry Failed'}</span>
                </button>
              )}
            <button
              type="button"
              onClick={onDismiss}
              className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-full border px-2.5 text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              {isZh ? '关闭对比' : 'Dismiss'}
            </button>
          </div>
        </div>

        {isDebateActive && (
          <div className="grid grid-cols-3 gap-2">
            {[
              { step: 1, label: isZh ? '1. 独立提案' : '1. Proposals' },
              { step: 2, label: isZh ? '2. 交叉质询' : '2. Cross-Critique' },
              { step: 3, label: isZh ? '3. 共识裁决' : '3. Verdict' },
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

        <div className="grid gap-3 md:grid-cols-2">
          {(['left', 'right'] as const).map((side) => {
            const slot = side === 'left' ? arenaState.left : arenaState.right;
            const runningSlotTool = [...slot.tools].reverse().find((item) => item.status === 'running');
            const slotPhase = runningSlotTool
              ? `${isZh ? '执行工具' : 'Tools'} · ${runningSlotTool.name}`
              : slot.thinking && !slot.buffer
                ? isZh
                  ? '思考中'
                  : 'Reasoning'
                : slot.buffer
                  ? isZh
                    ? '生成中'
                    : 'Generating'
                  : isZh
                    ? '连接中'
                    : 'Connecting';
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
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: 'var(--mo-pill-bg)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {side === 'left' ? 'A' : 'B'} · {slot.label}
                      </span>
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
                            <span>{isZh ? '重试' : 'Retry'}</span>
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
                        <span>{isZh ? '等待首字响应...' : 'Waiting for first token...'}</span>
                      </div>
                    </div>
                  )}
                </div>

                {!slot.streaming && slot.buffer.trim() && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => onAdoptWinner(side)}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--mo-send-bg)',
                        color: 'var(--mo-send-fg)',
                      }}
                    >
                      <Check className="h-3 w-3" />
                      <span>{isZh ? '采纳此回答' : 'Adopt Answer'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {arenaState.debate && onStartDebate && onAdoptConsensus && (
          <WorkspaceDebateSection
            debate={arenaState.debate}
            isZh={isZh}
            streamElapsedSec={streamElapsedSec}
            onRetryDebate={() => onStartDebate()}
            onAdoptConsensus={onAdoptConsensus}
          />
        )}
      </div>
    </div>
  );
}
