import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Wrench, XCircle } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { PersistedToolCallItem } from './workspaceTypes';

export function PersistedToolCallsFold({
  tools,
  quietTurn,
}: {
  tools: PersistedToolCallItem[];
  quietTurn: boolean;
}) {
  const { t } = useI18n();
  const failedCount = tools.filter((item) => item.status === 'error').length;
  const hasErrors = failedCount > 0;
  const [expanded, setExpanded] = useState(hasErrors);
  if (tools.length === 0) return null;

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
        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
          {hasErrors ? (
            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
          ) : (
            <Wrench className="h-3.5 w-3.5 shrink-0 opacity-75" />
          )}
          <span className={`truncate ${hasErrors ? 'text-rose-500' : ''}`}>{summaryLabel}</span>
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
          {tools.map((item) => (
            <div
              key={item.toolCallId}
              className="rounded-lg border px-2.5 py-1.5"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="flex items-center gap-1.5 font-mono text-[11px]" style={{ color: 'var(--mo-fg-primary)' }}>
                {item.status === 'error' ? (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                )}
                <span className="font-semibold">{item.toolName}</span>
                {item.inputPreview && (
                  <span className="truncate opacity-70">{item.inputPreview}</span>
                )}
              </div>
              {item.outputPreview && (
                <div className="mt-1 line-clamp-2 font-mono text-[10px] opacity-75">
                  {item.outputPreview}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
