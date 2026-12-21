import { CompanionAvatar } from '../bots/CompanionAvatar';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Maximize2,
  Quote,
  Terminal,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { ToolPayloadLightboxModal, type ToolPayloadPreview } from './ToolPayloadLightboxModal';
import { summarizeToolWorkGroups } from './workGroupSummary';
import type { LiveToolItem, ResolvedCompanionAvatar } from './workspaceTypes';

export function AssistantAvatar({
  companion,
  pulsing = false,
}: {
  companion: ResolvedCompanionAvatar | null;
  pulsing?: boolean;
}) {
  if (companion) {
    return (
      <div data-avatar-kind="companion" title={companion.name} className="mt-0 h-7 w-7 shrink-0 text-xs font-semibold">
        <CompanionAvatar emoji={companion.avatarEmoji} name={companion.name} color={companion.color} live={pulsing} />
      </div>
    );
  }
  return (
    <img
      src="/logo.svg"
      alt="MateOne"
      title="MateOne"
      data-avatar-kind="mateone"
      className={`mt-0 h-7 w-7 shrink-0 rounded-lg select-none ${pulsing ? 'animate-pulse' : ''}`}
    />
  );
}

export function UserQuoteCard({ quoteText }: { quoteText: string; isZh?: boolean }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const canCollapse = quoteText.split(/\r?\n/).length > 3 || quoteText.length > 180;
  return (
    <div
      className="rounded-xl border border-l-2 px-2.5 py-1.5 text-xs"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
        borderLeftColor: 'var(--mo-composer-border-focus)',
        color: 'var(--mo-fg-secondary)',
      }}
    >
      <div
        className={`flex items-start gap-1.5 font-mono text-[11px] leading-relaxed ${
          expanded ? '' : 'line-clamp-3'
        }`}
      >
        <Quote className="mt-0.5 h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
        <span className="min-w-0 whitespace-pre-wrap break-words">{quoteText}</span>
      </div>
      {canCollapse && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 cursor-pointer text-[10.5px] font-medium hover:underline"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          {expanded ? t('quote.collapse') : t('quote.expand')}
        </button>
      )}
    </div>
  );
}

export function LiveToolTimeline({
  tools,
  processNotes,
  compact = false,
}: {
  tools: LiveToolItem[];
  processNotes?: string[];
  isZh?: boolean;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const [inspecting, setInspecting] = useState<ToolPayloadPreview | null>(null);
  const startedAtMapRef = useRef<Record<string, number>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const workSummary = useMemo(() => summarizeToolWorkGroups(tools), [tools]);

  const runningTools = tools.filter((tool) => tool.status === 'running');
  const runningCount = runningTools.length;
  const errorCount = tools.filter((tool) => tool.status === 'error').length;

  useEffect(() => {
    const now = Date.now();
    for (const tool of tools) {
      if (!startedAtMapRef.current[tool.id]) {
        startedAtMapRef.current[tool.id] = now;
      }
    }
  }, [tools]);

  useEffect(() => {
    if (runningCount === 0) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, [runningCount]);

  if (tools.length === 0) {
    return null;
  }
  const doneCount = tools.filter((tool) => tool.status !== 'running').length;
  const activeTool = runningTools[runningTools.length - 1];
  const activeElapsedSec = activeTool
    ? Math.max(0.1, (nowMs - (startedAtMapRef.current[activeTool.id] ?? nowMs)) / 1000)
    : 0;

  return (
    <div
      data-testid="live-tool-timeline"
      className="overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: activeTool ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
      }}
    >
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        data-testid="live-tool-timeline-toggle"
        aria-expanded={!collapsed}
        className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] transition-colors ${
          !collapsed || activeTool ? 'border-b' : ''
        }`}
        style={{
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-secondary)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5 font-medium">
          {activeTool ? (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: 'var(--mo-fg-primary)' }} />
          ) : (
            <Terminal className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          )}
          <span className="shrink-0">
            {runningCount > 0
              ? t('tools.runningSummary', { done: doneCount, total: tools.length })
              : t('tools.stepsSummary', { done: doneCount, total: tools.length })}
          </span>
          {errorCount > 0 && (
            <span
              className="shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium"
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.12)',
                color: 'var(--mo-status-error)',
              }}
            >
              {t('tools.failedCount', { count: errorCount })}
            </span>
          )}
          {!compact && tools.length >= 2 && workSummary.breakdown.length > 0 && (
            <span className="hidden items-center gap-1 sm:inline-flex">
              {workSummary.breakdown.map((b) => (
                <span
                  key={b.category}
                  className="rounded-full px-1.5 py-px font-mono text-[10px] font-normal"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    color: 'var(--mo-fg-muted)',
                  }}
                >
                  {t(`tools.phase.${b.category}`)} {b.count}
                </span>
              ))}
            </span>
          )}
          {activeTool && (
            <span className="truncate font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-primary)' }}>
              {activeTool.name}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {activeTool && (
            <span className="font-mono text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
              {activeElapsedSec.toFixed(1)}s
            </span>
          )}
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-muted)' }} />
          )}
        </div>
      </button>

      {collapsed && activeTool && (
        <div
          data-testid="live-tool-collapsed-banner"
          className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: 'var(--mo-fg-primary)' }} />
            <span className="shrink-0 font-mono font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {activeTool.name}
            </span>
            {activeTool.preview && (
              <span className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {activeTool.preview}
              </span>
            )}
          </div>
          <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
            {activeElapsedSec.toFixed(1)}s
          </span>
        </div>
      )}

      {!collapsed && (
        <div className={`${compact ? 'max-h-32' : 'max-h-44'} divide-y overflow-y-auto`} style={{ borderColor: 'var(--mo-border-default)' }}>
          {processNotes && processNotes.length > 0 && (
            <div
              data-testid="live-process-notes"
              className="space-y-1 px-3 py-1.5 text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              {processNotes.slice(-3).map((note, idx) => (
                <div
                  key={`${idx}-${note.slice(0, 16)}`}
                  className="border-l-2 pl-2 whitespace-pre-wrap break-words"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                >
                  {note}
                </div>
              ))}
            </div>
          )}
          {tools.map((tool, tIdx) => {
            const elapsedSec = Math.max(
              0.1,
              (nowMs - (startedAtMapRef.current[tool.id] ?? nowMs)) / 1000,
            );
            return (
              <button
                key={`${tool.id}-${tIdx}`}
                type="button"
                onClick={() =>
                  setInspecting({
                    name: tool.name,
                    status: tool.status,
                    input: tool.preview,
                  })
                }
                title={t('tools.inspectPayload')}
                className="mo-hover group flex w-full cursor-pointer items-start gap-2 px-3 py-1.5 text-left text-[11px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: tool.status === 'running' ? 'var(--mo-bg-canvas)' : 'transparent',
                }}
              >
                <span className="mt-0.5 shrink-0">
                  {tool.status === 'running' ? (
                    <Loader2 className="h-3 w-3 animate-spin" style={{ color: 'var(--mo-fg-primary)' }} />
                  ) : tool.status === 'error' ? (
                    <AlertCircle className="h-3 w-3" style={{ color: 'var(--mo-status-error)' }} />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" style={{ color: 'var(--mo-fg-secondary)' }} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="truncate font-mono font-medium"
                      style={{
                        color:
                          tool.status === 'error'
                            ? 'var(--mo-status-error)'
                            : tool.status === 'running'
                              ? 'var(--mo-fg-primary)'
                              : 'var(--mo-fg-secondary)',
                      }}
                    >
                      {tool.name}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums" style={{ color: 'var(--mo-fg-muted)' }}>
                      <span>{tool.status === 'running' ? `${elapsedSec.toFixed(1)}s` : tool.status}</span>
                      <Maximize2 className="h-2.5 w-2.5 opacity-0 transition-opacity group-hover:opacity-70" />
                    </span>
                  </div>
                  {tool.preview && (
                    <div
                      className="mt-0.5 truncate font-mono text-[10px]"
                      style={{
                        color: tool.status === 'error' ? 'var(--mo-status-error)' : 'var(--mo-fg-muted)',
                      }}
                      title={tool.preview}
                    >
                      {tool.preview}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <ToolPayloadLightboxModal payload={inspecting} onClose={() => setInspecting(null)} />
    </div>
  );
}
