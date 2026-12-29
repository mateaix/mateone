import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  ChevronRight,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Laptop,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { sshTransport } from './sshTransport';
import type { LocalFsEntry, LocalFsShortcut } from './sshTypes';

const CODE_EXTS =
  /\.(sh|bash|zsh|py|ts|tsx|js|jsx|mjs|cjs|json|ya?ml|toml|md|txt|conf|ini|env|sql|rs|java|go|css|html|xml)$/i;

export interface SftpLocalPaneProps {
  busy: boolean;
  remoteDirLabel: string;
  refreshSignal?: number;
  onUpload: (paths: string[]) => void;
  onCwdChange: (cwd: string) => void;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildLocalBreadcrumbs(rawPath: string): Array<{ label: string; path: string }> {
  const raw = rawPath.trim();
  if (!raw) return [];
  const isWin = /^[a-zA-Z]:[\\/]/.test(raw) || (raw.includes('\\') && !raw.startsWith('/'));
  const sep = isWin ? '\\' : '/';
  const parts = raw.split(/[\\/]+/).filter(Boolean);
  const items: Array<{ label: string; path: string }> = [];
  if (isWin && parts.length > 0) {
    const drive = parts[0];
    let acc = `${drive}\\`;
    items.push({ label: drive, path: acc });
    for (let i = 1; i < parts.length; i += 1) {
      acc = i === 1 ? `${drive}\\${parts[i]}` : `${acc}\\${parts[i]}`;
      items.push({ label: parts[i], path: acc });
    }
  } else {
    items.push({ label: '/', path: '/' });
    let acc = '';
    for (const part of parts) {
      acc = `${acc}${sep}${part}`;
      items.push({ label: part, path: acc });
    }
  }
  return items;
}

export function SftpLocalPane({
  busy,
  remoteDirLabel,
  refreshSignal = 0,
  onUpload,
  onCwdChange,
}: SftpLocalPaneProps) {
  const [cwd, setCwd] = useState('');
  const [cwdInput, setCwdInput] = useState('');
  const [parentDir, setParentDir] = useState<string | null>(null);
  const [shortcuts, setShortcuts] = useState<LocalFsShortcut[]>([]);
  const [entries, setEntries] = useState<LocalFsEntry[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [filterText, setFilterText] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [mkdirName, setMkdirName] = useState('');
  const reqSeqRef = useRef(0);
  const isTauri = sshTransport.isDesktopTauri();

  const loadDir = useCallback(
    async (target?: string | null) => {
      const seq = reqSeqRef.current + 1;
      reqSeqRef.current = seq;
      setLoading(true);
      setError(null);
      try {
        const res = await sshTransport.localFsList(target);
        if (seq !== reqSeqRef.current) return;
        setCwd(res.cwd);
        setCwdInput(res.cwd);
        setParentDir(res.parent ?? null);
        setShortcuts(Array.isArray(res.shortcuts) ? res.shortcuts : []);
        setEntries(Array.isArray(res.entries) ? res.entries : []);
        setSelected(new Set());
        onCwdChange(res.cwd);
      } catch (e) {
        if (seq !== reqSeqRef.current) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (seq === reqSeqRef.current) setLoading(false);
      }
    },
    [onCwdChange],
  );

  useEffect(() => {
    void loadDir(null);
  }, [loadDir]);

  useEffect(() => {
    if (refreshSignal > 0 && cwd) {
      void loadDir(cwd);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal]);

  const visibleEntries = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return entries.filter((e) => {
      if (!showHidden && e.name.startsWith('.')) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, filterText, showHidden]);

  const visibleFiles = useMemo(() => visibleEntries.filter((e) => !e.isDir), [visibleEntries]);
  const folderCount = useMemo(
    () => visibleEntries.filter((e) => e.isDir).length,
    [visibleEntries],
  );
  const fileCount = visibleFiles.length;

  const allVisibleSelected =
    visibleFiles.length > 0 && visibleFiles.every((f) => selected.has(f.path));
  const someVisibleSelected =
    !allVisibleSelected && visibleFiles.some((f) => selected.has(f.path));
  const selectedPaths = useMemo(() => Array.from(selected), [selected]);
  const breadcrumbs = useMemo(() => buildLocalBreadcrumbs(cwd), [cwd]);

  const toggleSelect = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const f of visibleFiles) next.delete(f.path);
      } else {
        for (const f of visibleFiles) next.add(f.path);
      }
      return next;
    });
  };

  const handlePickDir = async () => {
    const picked = await sshTransport.pickLocalDirectory();
    if (picked) {
      await loadDir(picked);
    }
  };

  const handleCreateDir = async () => {
    const name = mkdirName.trim();
    if (!name || !cwd) return;
    setLoading(true);
    setError(null);
    try {
      await sshTransport.localFsMkdir(cwd, name);
      setMkdirName('');
      setMkdirOpen(false);
      await loadDir(cwd);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      data-testid="sftp-local-pane"
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      {/* Layer 1: Title, shortcut chips, pick/mkdir */}
      <div
        className="flex min-h-[40px] flex-wrap items-center gap-2 border-b px-2.5 py-1.5"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-canvas)',
        }}
      >
        <div className="inline-flex shrink-0 items-center gap-1.5">
          <span
            className="inline-flex h-5 w-5 items-center justify-center rounded-md border"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <Laptop className="h-3 w-3" />
          </span>
          <strong className="text-[12px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            本地文件
          </strong>
        </div>

        <div
          className="inline-flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg border p-0.5"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {shortcuts.map((s) => {
            const active = cwd === s.path;
            return (
              <button
                key={s.path}
                type="button"
                onClick={() => void loadDir(s.path)}
                className="cursor-pointer whitespace-nowrap rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--mo-bg-canvas)' : 'transparent',
                  color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                {s.label}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {isTauri && (
            <button
              type="button"
              data-testid="sftp-local-pick-dir"
              onClick={() => void handlePickDir()}
              className="mo-hover inline-flex h-6 cursor-pointer items-center rounded-md border px-2 text-[10.5px] font-medium"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              选目录
            </button>
          )}
          <button
            type="button"
            data-testid="sftp-local-mkdir-btn"
            onClick={() => setMkdirOpen((v) => !v)}
            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[10.5px] font-medium"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <FolderPlus className="h-3 w-3" />
            <span>新建</span>
          </button>
        </div>
      </div>

      {/* Layer 2: Parent / path input / refresh / dotfile toggle */}
      <div
        className="flex items-center gap-1.5 border-b px-2.5 py-1.5"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <button
          type="button"
          disabled={!parentDir}
          onClick={() => parentDir && void loadDir(parentDir)}
          title="上一级"
          aria-label="本地上一级"
          className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border disabled:opacity-35"
          style={{
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <input
          value={cwdInput}
          data-testid="sftp-local-cwd"
          aria-label="本地路径"
          onChange={(e) => setCwdInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void loadDir(cwdInput);
          }}
          className="h-7 min-w-0 flex-1 rounded-md border px-2 font-mono text-[11px] outline-none"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        />
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadDir(cwd || null)}
          title="刷新本地目录"
          aria-label="刷新本地目录"
          className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border disabled:opacity-45"
          style={{
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button
          type="button"
          onClick={() => setShowHidden((v) => !v)}
          title={showHidden ? '隐藏点文件' : '显示点文件'}
          className="inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-md border px-1.5 font-mono text-[10.5px] font-medium"
          style={{
            backgroundColor: showHidden ? 'var(--mo-bg-canvas)' : 'transparent',
            borderColor: showHidden ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
            color: showHidden ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
          }}
        >
          .*
        </button>
      </div>

      {/* Layer 3: Breadcrumbs + filter */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <div
          data-testid="sftp-local-crumbs"
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto text-[10.5px]"
          style={{ color: 'var(--mo-fg-muted)' }}
        >
          {breadcrumbs.map((c, idx) => (
            <span key={c.path} className="inline-flex shrink-0 items-center">
              {idx > 0 && <ChevronRight className="mx-0.5 h-3 w-3 opacity-50" />}
              <button
                type="button"
                onClick={() => void loadDir(c.path)}
                className="mo-hover cursor-pointer rounded px-1 py-0.5 font-mono hover:text-[var(--mo-fg-primary)]"
                style={{
                  color:
                    idx === breadcrumbs.length - 1
                      ? 'var(--mo-fg-primary)'
                      : 'var(--mo-fg-muted)',
                }}
              >
                {c.label}
              </button>
            </span>
          ))}
        </div>
        <div
          className="flex h-6 w-36 shrink-0 items-center gap-1 rounded-md border px-1.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            type="search"
            value={filterText}
            data-testid="sftp-local-filter"
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="筛选当前目录…"
            className="w-full min-w-0 bg-transparent text-[10.5px] outline-none"
            style={{ color: 'var(--mo-fg-primary)' }}
          />
        </div>
      </div>

      {/* Inline mkdir */}
      {mkdirOpen && (
        <div
          className="flex items-center gap-1.5 border-b px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <input
            value={mkdirName}
            autoFocus
            onChange={(e) => setMkdirName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreateDir();
              if (e.key === 'Escape') setMkdirOpen(false);
            }}
            placeholder="输入新本地目录名…"
            className="h-7 min-w-0 flex-1 rounded-md border px-2 font-mono text-[11px] outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
          <button
            type="button"
            onClick={() => void handleCreateDir()}
            className="h-7 cursor-pointer rounded-md px-2.5 text-[11px] font-medium"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            创建
          </button>
          <button
            type="button"
            onClick={() => setMkdirOpen(false)}
            className="mo-hover h-7 cursor-pointer rounded-md border px-2 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            取消
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 border-b border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-600 dark:text-red-300">
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button
            type="button"
            aria-label="关闭错误"
            onClick={() => setError(null)}
            className="shrink-0 cursor-pointer opacity-75 hover:opacity-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Column headers */}
      <div
        className="grid grid-cols-[20px_minmax(0,1fr)_64px_62px] items-center gap-1.5 border-b px-2.5 py-1 text-[10.5px] font-medium"
        style={{
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-muted)',
          backgroundColor: 'var(--mo-bg-canvas)',
        }}
      >
        <input
          type="checkbox"
          data-testid="sftp-local-select-all"
          checked={allVisibleSelected}
          ref={(el) => {
            if (el) el.indeterminate = someVisibleSelected;
          }}
          disabled={visibleFiles.length === 0}
          aria-label="全选本地文件"
          onChange={toggleSelectAll}
          className="cursor-pointer"
        />
        <span>名称</span>
        <span className="text-right">大小</span>
        <span className="text-right">操作</span>
      </div>

      {/* Scrollable entries + floating batch pill */}
      <div className="relative min-h-[160px] flex-1 overflow-y-auto p-1">
        {visibleEntries.length === 0 && !loading ? (
          <div
            className="flex flex-col items-center justify-center gap-2 py-12 text-[11px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <FolderOpen className="h-6 w-6 opacity-45" />
            <span>{entries.length ? '没有匹配的本地文件' : '此目录为空'}</span>
          </div>
        ) : (
          <ul className="space-y-0.5 pb-12">
            {visibleEntries.map((e) => {
              const checked = selected.has(e.path);
              const isCode = !e.isDir && CODE_EXTS.test(e.name);
              return (
                <li
                  key={e.path}
                  data-testid={`sftp-local-entry-${e.name}`}
                  onClick={() => (e.isDir ? void loadDir(e.path) : toggleSelect(e.path))}
                  onDoubleClick={() => {
                    if (!e.isDir && !busy) onUpload([e.path]);
                  }}
                  className="mo-hover grid cursor-pointer grid-cols-[20px_minmax(0,1fr)_64px_62px] items-center gap-1.5 rounded-lg px-1.5 py-1.5"
                  style={{
                    backgroundColor: checked ? 'rgba(59,130,246,0.12)' : 'transparent',
                    opacity: e.name.startsWith('.') ? 0.72 : 1,
                  }}
                >
                  {e.isDir ? (
                    <span />
                  ) : (
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`选择 ${e.name}`}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        toggleSelect(e.path);
                      }}
                      onChange={() => undefined}
                      className="cursor-pointer"
                    />
                  )}
                  <span className="flex min-w-0 items-center gap-1.5">
                    {e.isDir ? (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    ) : isCode ? (
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                    )}
                    <span
                      className="truncate font-mono text-[11px]"
                      style={{ color: 'var(--mo-fg-primary)' }}
                      title={e.name}
                    >
                      {e.name}
                    </span>
                  </span>
                  <span
                    className="text-right font-mono text-[10px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {e.isDir ? '' : formatSize(e.size)}
                  </span>
                  <span className="flex justify-end">
                    {e.isDir ? (
                      <ChevronRight className="h-3.5 w-3.5 opacity-45" style={{ color: 'var(--mo-fg-muted)' }} />
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`sftp-local-upload-${e.name}`}
                        title={`上传到远程目录 ${remoteDirLabel}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onUpload([e.path]);
                        }}
                        className="inline-flex cursor-pointer items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-medium hover:opacity-85 disabled:opacity-45"
                        style={{
                          backgroundColor: 'var(--mo-bg-canvas)',
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        <span>上传</span>
                        <ArrowRight className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {selectedPaths.length > 0 && (
          <div
            data-testid="sftp-local-batch-bar"
            className="sticky bottom-1.5 mx-auto flex w-fit items-center gap-2 rounded-full border px-3 py-1 shadow-md"
            style={{
              backgroundColor: 'var(--mo-send-bg)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-send-fg)',
            }}
          >
            <span className="text-[11px] font-medium">已选 {selectedPaths.length} 项</span>
            <button
              type="button"
              data-testid="sftp-local-batch-upload"
              disabled={busy}
              title={`上传到 ${remoteDirLabel}`}
              onClick={() => onUpload(selectedPaths)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold hover:bg-white/25 disabled:opacity-50"
            >
              <span>上传所选</span>
              <ArrowRight className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="cursor-pointer text-[10.5px] opacity-80 hover:opacity-100"
            >
              清空
            </button>
          </div>
        )}
      </div>

      {/* Footer */}
      <div
        className="flex items-center justify-between gap-2 border-t px-2.5 py-1 text-[10.5px]"
        style={{
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-muted)',
          backgroundColor: 'var(--mo-bg-canvas)',
        }}
      >
        <span>
          {filterText.trim()
            ? `匹配 ${visibleEntries.length} / ${entries.length} 项`
            : `${folderCount} 个文件夹 · ${fileCount} 个文件`}
        </span>
        <span className="hidden sm:inline">双击文件直接上传</span>
      </div>
    </div>
  );
}
