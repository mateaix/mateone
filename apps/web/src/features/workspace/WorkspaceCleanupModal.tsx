import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, HardDrive, RefreshCw, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  executeWorkspaceCleanup,
  scanWorkspaceCleanup,
  type CleanupCandidateItem,
  type WorkspaceCleanupExecuteResponse,
  type WorkspaceCleanupScanResponse,
} from '../../lib/engineeringApi';

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(value)} B` : `${value.toFixed(value >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function selectDefaultSafeCandidateIds(candidates: CleanupCandidateItem[]): string[] {
  return candidates.filter((c) => c.safeDefault).map((c) => c.id);
}

export function WorkspaceCleanupModal({
  open,
  workspaceRoot,
  onClose,
}: {
  open: boolean;
  workspaceRoot: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [scan, setScan] = useState<WorkspaceCleanupScanResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [allowDirty, setAllowDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WorkspaceCleanupExecuteResponse | null>(null);

  const runScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await scanWorkspaceCleanup(workspaceRoot);
      setScan(res);
      setSelectedIds(new Set(selectDefaultSafeCandidateIds(res.candidates)));
      setAllowDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [workspaceRoot]);

  useEffect(() => {
    if (!open) return;
    void runScan();
  }, [open, runScan]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const candidates = scan?.candidates ?? [];
  const selectedBytes = useMemo(
    () =>
      candidates
        .filter((c) => selectedIds.has(c.id))
        .reduce((sum, c) => sum + c.sizeBytes, 0),
    [candidates, selectedIds],
  );
  const hasDirtySelected = useMemo(
    () => candidates.some((c) => selectedIds.has(c.id) && !c.safeDefault),
    [candidates, selectedIds],
  );

  if (!open) return null;

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleClean = async () => {
    if (!scan || selectedIds.size === 0) return;
    setCleaning(true);
    setError(null);
    try {
      const res = await executeWorkspaceCleanup(
        scan.root || workspaceRoot,
        Array.from(selectedIds),
        allowDirty,
      );
      setResult(res);
      const nextScan = await scanWorkspaceCleanup(scan.root || workspaceRoot);
      setScan(nextScan);
      setSelectedIds(new Set(selectDefaultSafeCandidateIds(nextScan.candidates)));
      setAllowDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCleaning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="workspace-cleanup-modal"
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4" style={{ color: 'var(--mo-fg-secondary)' }} />
            <h3 className="text-sm font-semibold">{t('workspace.cleanup.title')}</h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void runScan()}
              title={t('common.refresh')}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border disabled:opacity-50"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <div
            className="flex items-center justify-between rounded-xl border px-3 py-2"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div>
              <div className="font-mono text-[11px] truncate max-w-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
                {scan?.root || workspaceRoot || '.'}
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('workspace.cleanup.reclaimableSummary', {
                  total: formatBytesCompact(scan?.totalReclaimableBytes ?? 0),
                  selected: formatBytesCompact(selectedBytes),
                })}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(selectDefaultSafeCandidateIds(candidates)))}
                className="cursor-pointer rounded border px-2 py-0.5 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                {t('workspace.cleanup.selectSafe')}
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="cursor-pointer rounded border px-2 py-0.5 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
              >
                {t('workspace.cleanup.clearSelection')}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-400">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-500">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  {t('workspace.cleanup.completed', {
                    count: result.removedIds.length,
                    freed: formatBytesCompact(result.freedBytes),
                  })}
                </span>
              </div>
              {result.skipped.length > 0 && (
                <div
                  data-testid="workspace-cleanup-skipped-banner"
                  className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-500"
                >
                  <div className="font-medium">
                    {t('workspace.cleanup.skippedSummary', { count: result.skipped.length })}
                  </div>
                  {result.skipped.map((item) => (
                    <div key={item.id} className="truncate font-mono text-[10px]">
                      {item.id}: {item.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div
            className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border p-2"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            {loading && candidates.length === 0 ? (
              <div className="py-6 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('workspace.cleanup.scanning')}
              </div>
            ) : candidates.length === 0 ? (
              <div className="py-6 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('workspace.cleanup.empty')}
              </div>
            ) : (
              candidates.map((c) => {
                const checked = selectedIds.has(c.id);
                return (
                  <label
                    key={c.id}
                    data-testid={`cleanup-row-${c.id}`}
                    className="flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2"
                    style={{
                      borderColor: checked
                        ? 'var(--mo-composer-border-focus)'
                        : 'var(--mo-border-default)',
                      backgroundColor: checked ? 'var(--mo-bg-elevated)' : 'transparent',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleId(c.id)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[11px] font-medium">
                          {c.relativePath}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] font-semibold">
                          {formatBytesCompact(c.sizeBytes)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        <span className="rounded border px-1 py-0.2" style={{ borderColor: 'var(--mo-border-default)' }}>
                          {c.category}
                        </span>
                        <span>{t('workspace.cleanup.filesCount', { count: c.fileCount })}</span>
                        {!c.safeDefault && (
                          <span className="inline-flex items-center gap-1 text-amber-500">
                            <AlertTriangle className="h-3 w-3" />
                            <span>{c.warning || t('workspace.cleanup.dirtyWarning')}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>

          {hasDirtySelected && (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-500">
              <input
                type="checkbox"
                checked={allowDirty}
                onChange={(e) => setAllowDirty(e.target.checked)}
              />
              <span>{t('workspace.cleanup.confirmDirty')}</span>
            </label>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 border-t px-4 py-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="mo-hover cursor-pointer rounded-lg border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('common.close')}
          </button>
          <button
            type="button"
            data-testid="workspace-cleanup-execute-btn"
            disabled={cleaning || selectedIds.size === 0 || (hasDirtySelected && !allowDirty)}
            onClick={() => void handleClean()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>
              {cleaning
                ? t('workspace.cleanup.cleaning')
                : t('workspace.cleanup.cleanSelected', {
                    size: formatBytesCompact(selectedBytes),
                  })}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
