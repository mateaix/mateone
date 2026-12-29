import { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../../i18n';
import { DbInlineChatCards } from '../database/DbInlineChatCards';
import {
  extractSshReviewTickets,
  SshInlineChatReviewCard,
} from '../ssh/SshInlineChatReviewCard';
import { formatToolCallDisplay } from './toolCallDisplay';
import { InlineProcessNoteText } from './InlineProcessNoteText';
import { ToolPayloadLightboxModal, type ToolPayloadPreview } from './ToolPayloadLightboxModal';
import { summarizeToolWorkGroups } from './workGroupSummary';
import type { PersistedToolCallItem } from './workspaceTypes';

export function PersistedToolCallsFold({
  tools,
  processNotes,
  quietTurn,
}: {
  tools: PersistedToolCallItem[];
  processNotes?: string[];
  quietTurn: boolean;
}) {
  const { t } = useI18n();
  const safeNotes = processNotes ?? [];
  const failedCount = tools.filter((item) => item.status === 'error').length;
  const hasErrors = failedCount > 0;
  // When the agent delivered a reply (!quietTurn), intermediate non-zero exits are
  // recovered retries — keep them collapsed and visually calm instead of a wall of red.
  const hasUnresolvedErrors = hasErrors && quietTurn;
  const hasRecoveredRetries = hasErrors && !quietTurn;
  const [expanded, setExpanded] = useState(hasUnresolvedErrors);
  const [inspecting, setInspecting] = useState<ToolPayloadPreview | null>(null);

  const formattedTools = useMemo(
    () =>
      tools.map((item) => ({
        item,
        display: formatToolCallDisplay({
          name: item.toolName,
          input: item.inputPreview,
          output: item.outputPreview,
        }),
      })),
    [tools],
  );

  const summary = useMemo(
    () =>
      summarizeToolWorkGroups(
        formattedTools.map(({ item, display }) => ({
          name: display.isCommand ? 'command' : item.toolName,
          status: item.status,
        })),
      ),
    [formattedTools],
  );

  const sshReviewTickets = useMemo(() => extractSshReviewTickets(tools), [tools]);

  if (tools.length === 0 && safeNotes.length === 0) return null;

  const summaryLabel = hasUnresolvedErrors
    ? t('stream.toolsFoldFailedSummary', { count: tools.length, failed: failedCount })
    : quietTurn
      ? t('stream.quietToolTurnSummary', { count: tools.length })
      : t('stream.toolsFoldSummary', { count: tools.length });

  const hasAllCommands = summary.breakdown.length === 1 && summary.breakdown[0].category === 'command';

  return (
    <div className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        data-testid="persisted-tools-toggle"
        className="group inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md py-0.5 pr-2 text-left transition-colors hover:opacity-100"
        aria-expanded={expanded}
        title={expanded ? t('stream.toolsFoldCollapse') : t('stream.toolsFoldExpand')}
        style={{ color: hasUnresolvedErrors ? 'var(--mo-status-error)' : 'var(--mo-fg-muted)' }}
      >
        {hasUnresolvedErrors ? (
          <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
        ) : hasAllCommands ? (
          <Terminal className="h-3.5 w-3.5 shrink-0 opacity-70" />
        ) : (
          <Wrench className="h-3.5 w-3.5 shrink-0 opacity-70" />
        )}
        <span className="truncate font-medium group-hover:text-[var(--mo-fg-secondary)]">
          {summaryLabel}
        </span>
        {hasRecoveredRetries && (
          <span
            data-testid="persisted-tools-retries-badge"
            className="hidden shrink-0 items-center gap-1 text-[11px] text-amber-600/85 dark:text-amber-400/85 sm:inline-flex"
          >
            · {t('stream.toolsFoldRetriesBadge', { failed: failedCount })}
          </span>
        )}
        {summary.breakdown.length > 0 && !hasAllCommands && (
          <span className="hidden items-center gap-1 text-[11px] opacity-75 sm:inline-flex">
            {summary.breakdown.map((b) => (
              <span key={b.category}>
                · {t(`tools.phase.${b.category}`)} {b.count}
              </span>
            ))}
          </span>
        )}
        {safeNotes.length > 0 && (
          <span className="hidden text-[11px] opacity-75 sm:inline">
            · {t('stream.processNotesBadge', { count: safeNotes.length })}
          </span>
        )}
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-65" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-65" />
        )}
      </button>

      {expanded && (
        <div
          data-testid="persisted-tools-body"
          className="ml-1.5 mt-1.5 space-y-1.5 border-l pl-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {safeNotes.length > 0 && (
            <div
              data-testid="persisted-process-notes"
              className="space-y-1 pb-0.5 text-[11.5px] leading-relaxed"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              {safeNotes.map((note, idx) => (
                <div key={`${idx}-${note.slice(0, 16)}`} className="whitespace-pre-wrap break-words">
                  <InlineProcessNoteText text={note} />
                </div>
              ))}
            </div>
          )}

          {formattedTools.map(({ item, display }) => {
            const isError = item.status === 'error';
            const isRecoveredRetry = isError && !hasUnresolvedErrors;
            return (
              <button
                key={item.toolCallId}
                type="button"
                onClick={() =>
                  setInspecting({
                    name: display.primary,
                    rawName: item.toolName,
                    status: item.status,
                    input: item.inputPreview,
                    output: item.outputPreview,
                  })
                }
                title={t('tools.inspectPayload')}
                className="mo-hover group block w-full cursor-pointer rounded-md px-1.5 py-1 text-left transition-colors"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  {isRecoveredRetry ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500/80" />
                  ) : isError ? (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500/85" />
                  )}
                  {display.isCommand && (
                    <span className="shrink-0 select-none font-mono text-[11px] opacity-50">$</span>
                  )}
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-[11.5px]"
                    style={{
                      color:
                        isError && !isRecoveredRetry
                          ? 'var(--mo-status-error)'
                          : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {display.primary}
                  </span>
                  <Maximize2 className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-60" />
                </div>
                {isError && display.errorDetail ? (
                  <div
                    className={`mt-1 pl-5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words ${
                      isRecoveredRetry ? 'line-clamp-2 opacity-70' : 'line-clamp-4 text-rose-500/90'
                    }`}
                    style={isRecoveredRetry ? { color: 'var(--mo-fg-muted)' } : undefined}
                  >
                    {display.errorDetail}
                  </div>
                ) : display.outputSummary ? (
                  <div
                    className="mt-0.5 truncate pl-5 font-mono text-[11px] opacity-65"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {display.outputSummary}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      )}

      <SshInlineChatReviewCard tickets={sshReviewTickets} />
      <DbInlineChatCards tools={tools} />
      <ToolPayloadLightboxModal payload={inspecting} onClose={() => setInspecting(null)} />
    </div>
  );
}
