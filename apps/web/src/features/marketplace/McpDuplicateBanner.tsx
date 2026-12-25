import { useState } from 'react';
import { AlertTriangle, Check, Power } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { McpDuplicateConflict } from './mcpConfigParser';

const IGNORED_DUPLICATES_KEY = 'mateone.mcp.ignoredDuplicates.v1';

function readIgnoredDuplicateIds(): Set<string> {
  try {
    const raw = localStorage.getItem(IGNORED_DUPLICATES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    return new Set();
  }
}

function writeIgnoredDuplicateIds(ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(IGNORED_DUPLICATES_KEY, JSON.stringify([...ids]));
  } catch {
    // ignore quota errors
  }
}

export function McpDuplicateBanner({
  conflicts,
  onDisableMateOne,
  busyServerId,
}: {
  conflicts: readonly McpDuplicateConflict[];
  onDisableMateOne: (serverId: string) => void;
  busyServerId?: string | null;
}) {
  const { t } = useI18n();
  const [ignoredIds, setIgnoredIds] = useState<Set<string>>(() => readIgnoredDuplicateIds());

  const visible = conflicts.filter((c) => !ignoredIds.has(c.id));
  if (visible.length === 0) return null;

  function ignoreConflict(id: string) {
    setIgnoredIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      writeIgnoredDuplicateIds(next);
      return next;
    });
  }

  function reasonLabel(reason: McpDuplicateConflict['reason']): string {
    if (reason === 'endpoint') return t('marketplace.mcpDupReasonEndpoint');
    if (reason === 'package') return t('marketplace.mcpDupReasonPackage');
    return t('marketplace.mcpDupReasonName');
  }

  return (
    <div
      data-testid="mcp-duplicate-banner"
      className="space-y-2.5 rounded-2xl border p-4 text-xs"
      style={{
        backgroundColor: 'rgba(245, 158, 11, 0.08)',
        borderColor: 'rgba(245, 158, 11, 0.35)',
      }}
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('marketplace.mcpDupTitle', { count: visible.length })}
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
            {t('marketplace.mcpDupDesc')}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {visible.map((c) => (
          <div
            key={c.id}
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                  {c.mateoneName}
                </span>
                <span style={{ color: 'var(--mo-fg-muted)' }}>↔</span>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                >
                  {c.nativeSourceLabel}: {c.nativeName}
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px]"
                  style={{ backgroundColor: 'rgba(245, 158, 11, 0.14)', color: 'rgb(217, 119, 6)' }}
                >
                  {reasonLabel(c.reason)}
                </span>
                {c.affectsCli && (
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{ backgroundColor: 'rgba(239, 68, 68, 0.12)', color: 'rgb(220, 38, 38)' }}
                  >
                    {t('marketplace.mcpDupAffectsCli')}
                  </span>
                )}
              </div>
              <p className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {c.nativeEndpoint}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                data-testid={`mcp-dup-disable-${c.mateoneId}`}
                disabled={busyServerId === c.mateoneId}
                onClick={() => onDisableMateOne(c.mateoneId)}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium disabled:opacity-50"
                style={{
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <Power className="h-3 w-3 text-amber-500" />
                <span>{t('marketplace.mcpDupDisableMateOne')}</span>
              </button>
              <button
                type="button"
                data-testid={`mcp-dup-ignore-${c.id}`}
                onClick={() => ignoreConflict(c.id)}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <Check className="h-3 w-3" />
                <span>{t('marketplace.mcpDupKeepBoth')}</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
