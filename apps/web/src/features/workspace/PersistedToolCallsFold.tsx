import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useI18n } from '../../i18n';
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
  const [expanded, setExpanded] = useState(hasErrors);
  const [inspecting, setInspecting] = useState<ToolPayloadPreview | null>(null);

  const summary = useMemo(
    () => summarizeToolWorkGroups(tools.map((item) => ({ name: item.toolName, status: item.status }))),
    [tools],
  );

  if (tools.length === 0 && safeNotes.length === 0) return null;

  const summaryLabel = hasErrors
    ? t('stream.toolsFoldFailedSummary', { count: tools.length, failed: failedCount })
    : quietTurn
      ? t('stream.quietToolTurnSummary', { count: tools.length })
      : t('stream.toolsFoldSummary', { count: tools.length });

  return (
    <div
      className="rounded-xl border text-xs"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: hasErrors ? 'rgba(244, 63, 94, 0.45)' : 'var(--mo-border-default)',
        color: 'var(--mo-fg-secondary)',
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left"
        aria-expanded={expanded}
        title={expanded ? t('stream.toolsFoldCollapse') : t('stream.toolsFoldExpand')}
      >
        <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5 font-medium">
          {hasErrors ? (
            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
          ) : (
            <Wrench className="h-3.5 w-3.5 shrink-0 opacity-75" />
          )}
          <span className={`truncate ${hasErrors ? 'text-rose-500' : ''}`}>{summaryLabel}</span>
          {summary.breakdown.length > 0 && (
            <span className="hidden items-center gap-1 sm:inline-flex">
              {summary.breakdown.map((b) => (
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
          {safeNotes.length > 0 && (
            <span
              className="hidden rounded-full px-1.5 py-px text-[10px] font-normal sm:inline-flex"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              {t('stream.processNotesBadge', { count: safeNotes.length })}
            </span>
          )}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] opacity-75">
          <span>{expanded ? t('stream.toolsFoldCollapse') : t('stream.toolsFoldExpand')}</span>
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </span>
      </button>

      {expanded && (
        <div
          className="space-y-1.5 border-t px-3 py-2"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {safeNotes.length > 0 && (
            <div
              data-testid="persisted-process-notes"
              className="space-y-1 rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              <div className="text-[10px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('stream.processNotesLabel')}
              </div>
              {safeNotes.map((note, idx) => (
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
          {tools.map((item) => (
            <button
              key={item.toolCallId}
              type="button"
              onClick={() =>
                setInspecting({
                  name: item.toolName,
                  status: item.status,
                  input: item.inputPreview,
                  output: item.outputPreview,
                })
              }
              title={t('tools.inspectPayload')}
              className="mo-hover group block w-full cursor-pointer rounded-lg border px-2.5 py-1.5 text-left"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="flex items-center justify-between gap-1.5 font-mono text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                <span className="flex min-w-0 items-center gap-1.5">
                  {item.status === 'error' ? (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  )}
                  <span className="font-semibold">{item.toolName}</span>
                  {item.inputPreview && (
                    <span className="truncate opacity-70">{item.inputPreview}</span>
                  )}
                </span>
                <Maximize2 className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-65" />
              </div>
              {item.outputPreview && (
                <div className="mt-1 line-clamp-2 font-mono text-[10px] opacity-75">
                  {item.outputPreview}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      <ToolPayloadLightboxModal payload={inspecting} onClose={() => setInspecting(null)} />
    </div>
  );
}
