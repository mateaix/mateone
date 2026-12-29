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
import { DbInlineChatCards } from '../database/DbInlineChatCards';
import {
  extractSshReviewTickets,
  SshInlineChatReviewCard,
} from '../ssh/SshInlineChatReviewCard';
import { formatToolCallDisplay } from './toolCallDisplay';
import { formatQuotePreviewText } from './quoteFormatting';
import { InlineProcessNoteText } from './InlineProcessNoteText';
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
  const displayText = useMemo(() => formatQuotePreviewText(quoteText), [quoteText]);
  const canCollapse = displayText.split(/\r?\n/).length > 3 || displayText.length > 180;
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
        <span className="min-w-0 whitespace-pre-wrap break-words">{displayText}</span>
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

  const formattedTools = useMemo(
    () =>
      tools.map((tool) => ({
        tool,
        display: formatToolCallDisplay({ name: tool.name, input: tool.preview }),
      })),
    [tools],
  );

  const workSummary = useMemo(
    () =>
      summarizeToolWorkGroups(
        formattedTools.map(({ tool, display }) => ({
          name: display.isCommand ? 'command' : tool.name,
          status: tool.status,
        })),
      ),
    [formattedTools],
  );

  const runningItems = formattedTools.filter(({ tool }) => tool.status === 'running');
  const runningCount = runningItems.length;
  const errorCount = tools.filter((tool) => tool.status === 'error').length;
  const sshReviewTickets = useMemo(
    () => extractSshReviewTickets(tools.filter((tool) => tool.status !== 'running')),
    [tools],
  );
  const completedToolsForDb = useMemo(
    () => tools.filter((tool) => tool.status !== 'running'),
    [tools],
  );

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
  const activeEntry = runningItems[runningItems.length - 1];
  const activeElapsedSec = activeEntry
    ? Math.max(0.1, (nowMs - (startedAtMapRef.current[activeEntry.tool.id] ?? nowMs)) / 1000)
    : 0;

  return (
    <div data-testid="live-tool-timeline" className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        data-testid="live-tool-timeline-toggle"
        aria-expanded={!collapsed}
        className="group inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md py-0.5 pr-2 text-left transition-colors"
        style={{ color: activeEntry ? 'var(--mo-fg-secondary)' : 'var(--mo-fg-muted)' }}
      >
        {activeEntry ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--mo-fg-primary)' }} />
        ) : (
          <Terminal className="h-3.5 w-3.5 shrink-0 opacity-70" />
        )}
        <span className="shrink-0 font-medium">
          {runningCount > 0
            ? t('tools.runningSummary', { done: doneCount, total: tools.length })
            : t('tools.stepsSummary', { done: doneCount, total: tools.length })}
        </span>
        {errorCount > 0 && (
          runningCount > 0 ? (
            <span className="shrink-0 text-[11px] font-medium text-amber-600/85 dark:text-amber-400/85">
              · {t('tools.retriesCount', { count: errorCount })}
            </span>
          ) : (
            <span className="shrink-0 text-[11px] font-medium" style={{ color: 'var(--mo-status-error)' }}>
              · {t('tools.failedCount', { count: errorCount })}
            </span>
          )
        )}
        {!compact && tools.length >= 2 && workSummary.breakdown.length > 1 && (
          <span className="hidden items-center gap-1 text-[11px] opacity-75 sm:inline-flex">
            {workSummary.breakdown.map((b) => (
              <span key={b.category}>
                · {t(`tools.phase.${b.category}`)} {b.count}
              </span>
            ))}
          </span>
        )}
        {collapsed && activeEntry && (
          <>
            <span className="min-w-0 truncate font-mono text-[11px] opacity-80" style={{ color: 'var(--mo-fg-primary)' }}>
              {activeEntry.display.isCommand ? `$ ${activeEntry.display.primary}` : activeEntry.display.primary}
            </span>
            <span className="shrink-0 font-mono text-[10.5px] tabular-nums opacity-65">
              {activeElapsedSec.toFixed(1)}s
            </span>
          </>
        )}
        {collapsed ? (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-65" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-65" />
        )}
      </button>

      {!collapsed && (
        <div
          className={`ml-1.5 mt-1.5 ${compact ? 'max-h-32' : 'max-h-44'} space-y-1 overflow-y-auto border-l pl-3`}
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {processNotes && processNotes.length > 0 && (
            <div
              data-testid="live-process-notes"
              className="space-y-1 pb-0.5 text-[11.5px] leading-relaxed"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              {processNotes.slice(-3).map((note, idx) => (
                <div key={`${idx}-${note.slice(0, 16)}`} className="whitespace-pre-wrap break-words">
                  <InlineProcessNoteText text={note} />
                </div>
              ))}
            </div>
          )}
          {formattedTools.map(({ tool, display }, tIdx) => {
            const elapsedSec = Math.max(
              0.1,
              (nowMs - (startedAtMapRef.current[tool.id] ?? nowMs)) / 1000,
            );
            const isError = tool.status === 'error';
            const isRunning = tool.status === 'running';
            const liveTailLines =
              isRunning && tool.liveOutput
                ? tool.liveOutput
                    .replace(/\r/g, '\n')
                    .split('\n')
                    .map((line) => line.trimEnd())
                    .filter(Boolean)
                    .slice(-3)
                : [];
            return (
              <div key={`${tool.id}-${tIdx}`} className="space-y-1">
                <button
                  type="button"
                  onClick={() =>
                    setInspecting({
                      name: display.primary,
                      rawName: tool.name,
                      status: tool.status,
                      input: tool.preview,
                      output: tool.outputPreview || tool.liveOutput,
                    })
                  }
                  title={t('tools.inspectPayload')}
                  className="mo-hover group flex w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left text-[11.5px] transition-colors"
                >
                  {isRunning ? (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: 'var(--mo-fg-primary)' }} />
                  ) : isError ? (
                    runningCount > 0 ? (
                      <AlertCircle className="h-3 w-3 shrink-0 text-amber-500/80" />
                    ) : (
                      <AlertCircle className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-status-error)' }} />
                    )
                  ) : (
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500/85" />
                  )}
                  {display.isCommand && (
                    <span className="shrink-0 select-none font-mono text-[11px] opacity-50">$</span>
                  )}
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-[11.5px]"
                    style={{
                      color:
                        isError && runningCount === 0
                          ? 'var(--mo-status-error)'
                          : isRunning
                            ? 'var(--mo-fg-primary)'
                            : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {display.primary}
                  </span>
                  <span className="flex shrink-0 items-center gap-1 font-mono text-[10.5px] tabular-nums opacity-60">
                    {isRunning && <span>{elapsedSec.toFixed(1)}s</span>}
                    <Maximize2 className="h-2.5 w-2.5 opacity-0 transition-opacity group-hover:opacity-70" />
                  </span>
                </button>
                {liveTailLines.length > 0 && (
                  <pre
                    data-testid="live-tool-output-tail"
                    className="ml-5 max-h-16 overflow-hidden whitespace-pre-wrap break-all rounded-md border px-2 py-1 font-mono text-[10.5px] leading-snug"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-surface)',
                      color: 'var(--mo-fg-muted)',
                    }}
                  >
                    {liveTailLines.join('\n')}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      )}

      <SshInlineChatReviewCard tickets={sshReviewTickets} />
      <DbInlineChatCards tools={completedToolsForDb} />
      <ToolPayloadLightboxModal payload={inspecting} onClose={() => setInspecting(null)} />
    </div>
  );
}
