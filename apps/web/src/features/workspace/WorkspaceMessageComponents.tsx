import { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Quote, Terminal } from 'lucide-react';
import type { LiveToolItem, ResolvedCompanionAvatar } from './workspaceTypes';

export function AssistantAvatar({
  companion,
  pulsing = false,
}: {
  companion: ResolvedCompanionAvatar | null;
  pulsing?: boolean;
}) {
  if (companion) {
    const glyph =
      companion.avatarEmoji?.trim() ||
      companion.name.trim().slice(0, 1).toUpperCase() ||
      'A';
    return (
      <div
        data-avatar-kind="companion"
        title={companion.name}
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold select-none ${
          pulsing ? 'animate-pulse' : ''
        }`}
        style={{
          backgroundColor: 'var(--mo-bg-elevated)',
          borderColor: pulsing ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        {glyph}
      </div>
    );
  }
  return (
    <img
      src="/logo.svg"
      alt="MateOne"
      title="MateOne"
      data-avatar-kind="mateone"
      className={`mt-0.5 h-7 w-7 shrink-0 rounded-lg select-none ${pulsing ? 'animate-pulse' : ''}`}
    />
  );
}

export function UserQuoteCard({ quoteText, isZh }: { quoteText: string; isZh: boolean }) {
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
          {expanded ? (isZh ? '收起引用' : 'Collapse quote') : isZh ? '展开全部引用' : 'Show full quote'}
        </button>
      )}
    </div>
  );
}

export function LiveToolTimeline({
  tools,
  isZh,
  compact = false,
}: {
  tools: LiveToolItem[];
  isZh: boolean;
  compact?: boolean;
}) {
  if (tools.length === 0) {
    return null;
  }
  const doneCount = tools.filter((t) => t.status !== 'running').length;
  const activeTool = [...tools].reverse().find((t) => t.status === 'running');
  return (
    <div
      className="overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: activeTool ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
      }}
    >
      <div
        className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]"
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
            {isZh ? '执行步骤' : 'Task steps'} · {doneCount}/{tools.length}
          </span>
          {activeTool && (
            <span className="truncate font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-primary)' }}>
              {activeTool.name}
            </span>
          )}
        </div>
      </div>
      <div className={`${compact ? 'max-h-32' : 'max-h-44'} divide-y overflow-y-auto`} style={{ borderColor: 'var(--mo-border-default)' }}>
        {tools.map((tool, tIdx) => (
          <div
            key={`${tool.id}-${tIdx}`}
            className="flex items-start gap-2 px-3 py-1.5 text-[11px]"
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
                <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {tool.status}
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
          </div>
        ))}
      </div>
    </div>
  );
}
