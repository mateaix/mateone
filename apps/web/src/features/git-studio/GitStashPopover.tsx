import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Archive, ArchiveRestore, Loader2, Play, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  applyGitStash,
  dropGitStash,
  fetchGitStashes,
  formatRelativeDate,
  isAbortError,
  pushGitStash,
  type StashEntry,
} from './gitStudioApi';

export interface GitStashPopoverProps {
  rootPath: string;
  hasChanges: boolean;
  onChanged: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function GitStashPopover({
  rootPath,
  hasChanges,
  onChanged,
  onNotify,
}: GitStashPopoverProps) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [open, setOpen] = useState(false);
  const [stashes, setStashes] = useState<StashEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const loadStashes = useCallback(
    async (signal?: AbortSignal) => {
      if (!rootPath) {
        setStashes([]);
        return;
      }
      setLoading(true);
      try {
        const res = await fetchGitStashes(rootPath, signal);
        if (!signal?.aborted) setStashes(res.stashes);
      } catch (err) {
        if (!signal?.aborted && !isAbortError(err)) {
          setStashes([]);
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [rootPath],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    if (open) {
      void loadStashes(ctrl.signal);
      return () => ctrl.abort();
    }
    if (!rootPath) {
      setStashes([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void loadStashes(ctrl.signal);
    }, 1500);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, rootPath, loadStashes]);

  useEffect(() => {
    if (!open) return;
    const updatePos = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = 320;
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left));
      setPos({ top: rect.bottom + 6, left });
    };
    updatePos();
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', updatePos);
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) void loadStashes();
  };

  const handlePush = async () => {
    if (busy || !hasChanges) return;
    setBusy(true);
    try {
      await pushGitStash(rootPath, message.trim() || undefined, includeUntracked);
      setMessage('');
      onNotify(t('gitStudio.stash.savedToast'));
      await Promise.all([loadStashes(), Promise.resolve(onChanged())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyOrPop = async (index: number, pop: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await applyGitStash(rootPath, index, pop);
      onNotify(pop ? t('gitStudio.stash.poppedToast') : t('gitStudio.stash.appliedToast'));
      await Promise.all([loadStashes(), Promise.resolve(onChanged())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleDrop = async (index: number) => {
    if (busy) return;
    setBusy(true);
    try {
      await dropGitStash(rootPath, index);
      onNotify(t('gitStudio.stash.droppedToast'));
      await loadStashes();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="git-stash-trigger"
        onClick={handleToggle}
        className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium"
        style={{ color: stashes.length > 0 ? '#059669' : 'var(--mo-fg-muted)' }}
        title={t('gitStudio.stash.title')}
      >
        <Archive className="h-3 w-3" />
        <span>{t('gitStudio.stash.button')}</span>
        {stashes.length > 0 && (
          <span
            className="rounded-full px-1 text-[9.5px] font-semibold"
            style={{ backgroundColor: 'rgba(16, 185, 129, 0.16)', color: '#059669' }}
          >
            {stashes.length}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            data-testid="git-stash-popover"
            className="fixed z-50 w-[320px] overflow-hidden rounded-xl border shadow-2xl"
            style={{
              top: `${pos.top}px`,
              left: `${pos.left}px`,
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              boxShadow: '0 16px 36px rgba(0,0,0,0.22)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-3 py-2 text-xs font-semibold"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            >
              <div className="flex items-center gap-1.5">
                <Archive className="h-3.5 w-3.5" />
                <span>{t('gitStudio.stash.title')}</span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-2 border-b p-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && hasChanges) void handlePush();
                }}
                placeholder={t('gitStudio.stash.messagePlaceholder')}
                className="h-7 w-full rounded-md border bg-transparent px-2 text-xs outline-none"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              />
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <label className="flex cursor-pointer items-center gap-1.5" style={{ color: 'var(--mo-fg-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={includeUntracked}
                    onChange={(e) => setIncludeUntracked(e.target.checked)}
                    className="h-3 w-3 rounded"
                  />
                  <span>{t('gitStudio.stash.includeUntracked')}</span>
                </label>
                <button
                  type="button"
                  disabled={busy || !hasChanges}
                  onClick={() => void handlePush()}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
                  style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                >
                  {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Archive className="h-3 w-3" />}
                  <span>{t('gitStudio.stash.push')}</span>
                </button>
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto p-1.5">
              {loading && stashes.length === 0 ? (
                <div className="flex items-center justify-center gap-1.5 py-6 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{t('gitStudio.common.loading')}</span>
                </div>
              ) : stashes.length === 0 ? (
                <div className="py-6 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('gitStudio.stash.empty')}
                </div>
              ) : (
                <div className="space-y-1">
                  {stashes.map((s) => (
                    <div
                      key={s.selector}
                      className="rounded-lg border p-2 text-xs"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-surface)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                          {s.selector}
                        </span>
                        <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                          {formatRelativeDate(s.date, isZh)}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11.5px]" style={{ color: 'var(--mo-fg-primary)' }} title={s.message}>
                        {s.message}
                      </div>
                      <div className="mt-1.5 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleApplyOrPop(s.index, false)}
                          className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded border px-1.5 text-[10px] font-medium disabled:opacity-50"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                        >
                          <Play className="h-2.5 w-2.5" />
                          <span>{t('gitStudio.stash.apply')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleApplyOrPop(s.index, true)}
                          className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded border px-1.5 text-[10px] font-medium text-emerald-600 disabled:opacity-50 dark:text-emerald-400"
                          style={{ borderColor: 'rgba(16,185,129,0.35)' }}
                        >
                          <ArchiveRestore className="h-2.5 w-2.5" />
                          <span>{t('gitStudio.stash.pop')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDrop(s.index)}
                          className="mo-hover inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border text-red-500 disabled:opacity-50"
                          style={{ borderColor: 'var(--mo-border-default)' }}
                          title={t('gitStudio.stash.drop')}
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
