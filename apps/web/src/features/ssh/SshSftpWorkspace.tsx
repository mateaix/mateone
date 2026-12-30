import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  ChevronRight,
  Download,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Maximize2,
  Minimize2,
  Pencil,
  Plug,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { UiInput } from '../../components/ui';
import { useI18n } from '../../i18n';
import { installDesktopDragDropListener } from '../../lib/desktopDragDrop';
import { LARGE_SFTP_FILE_BYTES } from './sshPerfUtils';
import { SftpLocalPane } from './SftpLocalPane';
import { buildSshRemoteFilePrompt } from './sshChatPrompts';
import { sshTransport } from './sshTransport';
import type {
  LineEnding,
  RemoteFileEntry,
  ReviewProposal,
  SftpTransferProgress,
} from './sshTypes';

const MAX_BROWSER_UPLOAD_BYTES = 25 * 1024 * 1024;
const CODE_EXTS =
  /\.(sh|bash|zsh|py|ts|tsx|js|jsx|mjs|cjs|json|ya?ml|toml|md|txt|conf|ini|env|sql|rs|java|go|css|html|xml)$/i;

interface UploadQueueItem {
  id: string;
  name: string;
  sizeBytes: number;
  status: 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

export interface SshSftpWorkspaceProps {
  hostId: string;
  hostLabel?: string;
  loopback?: boolean;
  mode?: 'drawer' | 'full';
  defaultDualPane?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  terminalVisible?: boolean;
  onToggleTerminal?: () => void;
  onClose?: () => void;
  hostConnected?: boolean;
  onConnectHost?: () => Promise<void>;
  onProposeReview: (title: string, script: string) => Promise<ReviewProposal | void> | void;
  onAttachToChat?: (prompt: string) => void;
}

function buildDraftScript(prompt: string): string {
  const clean = prompt.trim();
  const lower = clean.toLowerCase();
  const lines = [
    '#!/bin/sh',
    'set -eu',
    `# Auto-drafted ops script: ${clean || 'health check'}`,
  ];
  if (lower.includes('disk') || clean.includes('磁盘')) {
    lines.push("df -hP | awk 'NR==1 || +$5 >= 80 {print}'");
  }
  if (lower.includes('nginx')) {
    lines.push('systemctl status nginx --no-pager || true');
  }
  if (lower.includes('docker') || clean.includes('容器')) {
    lines.push('docker ps --format "table {{.Names}}\\t{{.Status}}\\t{{.Ports}}" || true');
  }
  if (lower.includes('mem') || clean.includes('内存')) {
    lines.push('free -m || vm_stat || true');
  }
  if (lines.length === 3) {
    lines.push('hostname && uptime');
    lines.push('df -hP | head -n 10');
  }
  return `${lines.join('\n')}\n`;
}

function parentPosix(path: string): string {
  const norm = path.replace(/\/+$/, '') || '/';
  if (norm === '/') return '/';
  const idx = norm.lastIndexOf('/');
  return idx <= 0 ? '/' : norm.slice(0, idx);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildBreadcrumbs(path: string): Array<{ label: string; path: string }> {
  const norm = path.replace(/\/+$/, '') || '/';
  const crumbs: Array<{ label: string; path: string }> = [{ label: '/', path: '/' }];
  if (norm === '/') return crumbs;
  const parts = norm.split('/').filter(Boolean);
  let acc = '';
  for (const part of parts) {
    acc += `/${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

export function SshSftpWorkspace({
  hostId,
  hostLabel,
  loopback = false,
  mode = 'drawer',
  defaultDualPane,
  expanded = false,
  onToggleExpand,
  terminalVisible,
  onToggleTerminal,
  onClose,
  hostConnected,
  onConnectHost,
  onProposeReview,
  onAttachToChat,
}: SshSftpWorkspaceProps) {
  const { t } = useI18n();
  const isFull = mode === 'full';
  const [dualPane, setDualPane] = useState<boolean>(defaultDualPane ?? isFull);
  const [localCwd, setLocalCwd] = useState('');
  const [localRefreshSignal, setLocalRefreshSignal] = useState(0);

  const [dirPath, setDirPath] = useState('/tmp');
  const [dirInput, setDirInput] = useState('/tmp');
  const [entries, setEntries] = useState<RemoteFileEntry[]>([]);
  const [remoteSelected, setRemoteSelected] = useState<Set<string>>(() => new Set());
  const [filterText, setFilterText] = useState('');
  const [showHidden, setShowHidden] = useState(true);

  const [editorOpen, setEditorOpen] = useState(!isFull);
  const [activeFile, setActiveFile] = useState<string>('/tmp/ops-check.sh');
  const [content, setContent] = useState<string>(buildDraftScript('disk & uptime health check'));
  const [savedContent, setSavedContent] = useState<string>(buildDraftScript('disk & uptime health check'));
  const [lineEnding, setLineEnding] = useState<LineEnding>('lf');
  const [truncated, setTruncated] = useState(false);
  const [isBinary, setIsBinary] = useState(false);
  const [largeFileBytes, setLargeFileBytes] = useState<number | null>(null);
  const [aiPrompt, setAiPrompt] = useState('');
  const [editorSelection, setEditorSelection] = useState('');

  useEffect(() => {
    setEditorSelection('');
  }, [activeFile]);

  useEffect(() => {
    if (expanded) {
      setDualPane(true);
      setEditorOpen(false);
    }
  }, [expanded]);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [mkdirName, setMkdirName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [uploads, setUploads] = useState<UploadQueueItem[]>([]);
  const [transferring, setTransferring] = useState(false);
  const [transfer, setTransfer] = useState<SftpTransferProgress | null>(null);

  const uploadInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const dirPathRef = useRef(dirPath);
  dirPathRef.current = dirPath;

  const isDirty =
    editorOpen && !isBinary && !truncated && content !== savedContent;

  const showStatus = useCallback((msg: string | null, isErr = false) => {
    setStatusMsg(msg);
    setStatusIsError(isErr);
  }, []);

  const loadDir = useCallback(
    async (target: string) => {
      if (!hostId || hostId === 'local-preview') return;
      setLoading(true);
      showStatus(null, false);
      try {
        const list = await sshTransport.sftpList(hostId, target);
        setEntries(list);
        setRemoteSelected(new Set());
        if (target === '~' || target === '.') {
          const resolved = list.length > 0 ? parentPosix(list[0].path) : '/';
          setDirPath(resolved);
          setDirInput(resolved);
        } else {
          setDirPath(target);
          setDirInput(target);
        }
      } catch (e) {
        setEntries([]);
        showStatus(e instanceof Error ? e.message : String(e), true);
      } finally {
        setLoading(false);
      }
    },
    [hostId, showStatus],
  );

  useEffect(() => {
    if (loopback || !hostId || hostId === 'local-preview') {
      setEntries([]);
      showStatus(null, false);
      return;
    }
    if (hostConnected === false) {
      setEntries([]);
      return;
    }
    void loadDir('~');
  }, [hostId, loopback, hostConnected, loadDir, showStatus]);

  useEffect(() => {
    if (expanded) {
      setDualPane(true);
    }
  }, [expanded]);

  // Subscribe to streaming transfer progress SSE events
  useEffect(() => {
    const unsub = sshTransport.subscribeEvents((eventName, payload) => {
      if (eventName !== 'ssh:sftp-progress' || !payload || typeof payload !== 'object') return;
      const p = payload as SftpTransferProgress;
      if (typeof p.bytesTransferred === 'number') {
        setTransfer(p);
      }
    });
    return () => unsub();
  }, []);

  // Streaming upload from local filesystem paths (64 KiB chunks, up to 256 MiB)
  const uploadLocalPaths = useCallback(
    async (paths: string[]) => {
      if (!paths.length || transferring || !hostId || hostId === 'local-preview') return;
      const targetDir = dirPathRef.current === '~' ? '/tmp' : dirPathRef.current.replace(/\/+$/, '') || '/';
      setTransferring(true);
      showStatus(null, false);
      let okCount = 0;
      let totalBytes = 0;
      try {
        for (const localPath of paths) {
          const res = await sshTransport.sftpUploadLocal(hostId, localPath, targetDir);
          okCount += 1;
          totalBytes += res.bytes;
        }
        if (okCount > 0) {
          showStatus(
            okCount === 1
              ? `已上传 1 个文件（${formatBytes(totalBytes)}）`
              : `已上传 ${okCount} 个文件（共 ${formatBytes(totalBytes)}）`,
            false,
          );
          await loadDir(targetDir);
        }
      } catch (e) {
        showStatus(e instanceof Error ? e.message : String(e), true);
      } finally {
        setTransferring(false);
        setTransfer(null);
      }
    },
    [hostId, loadDir, showStatus, transferring],
  );

  // Native Finder drag-and-drop on desktop Tauri (bypasses browser file-size limits)
  useEffect(() => {
    if (loopback || !hostId || hostId === 'local-preview' || hostConnected === false) return;
    if (!sshTransport.isDesktopTauri()) return;
    return installDesktopDragDropListener({
      onEnter: () => setDragActive(true),
      onLeave: () => setDragActive(false),
      onDrop: (paths) => {
        setDragActive(false);
        if (paths.length > 0) {
          void uploadLocalPaths(paths);
        }
      },
    });
  }, [hostId, hostConnected, loopback, uploadLocalPaths]);

  // Browser multi-file input / HTML5 drag-and-drop upload
  const handleBrowserUploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0 || !hostId || hostId === 'local-preview') return;
    const targetDir = dirPath === '~' ? '/tmp' : dirPath.replace(/\/+$/, '') || '/';

    for (const file of arr) {
      const id = `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (file.size > MAX_BROWSER_UPLOAD_BYTES) {
        setUploads((prev) => [
          {
            id,
            name: file.name,
            sizeBytes: file.size,
            status: 'error',
            progress: 0,
            error: t('ssh.sftp.fileTooLarge'),
          },
          ...prev,
        ]);
        continue;
      }
      setUploads((prev) => [
        { id, name: file.name, sizeBytes: file.size, status: 'uploading', progress: 35 },
        ...prev,
      ]);
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        setUploads((prev) =>
          prev.map((it) => (it.id === id ? { ...it, progress: 70 } : it)),
        );
        await sshTransport.sftpUploadBytes(hostId, `${targetDir}/${file.name}`, buf);
        setUploads((prev) =>
          prev.map((it) => (it.id === id ? { ...it, status: 'done', progress: 100 } : it)),
        );
      } catch (e) {
        setUploads((prev) =>
          prev.map((it) =>
            it.id === id
              ? {
                  ...it,
                  status: 'error',
                  progress: 0,
                  error: e instanceof Error ? e.message : String(e),
                }
              : it,
          ),
        );
      }
    }
    await loadDir(targetDir);
  };

  const handleOpenFile = async (entry: RemoteFileEntry) => {
    if (renamingPath === entry.path) return;
    if (entry.isDir) {
      await loadDir(entry.path);
      return;
    }
    try {
      const file = await sshTransport.sftpRead(hostId, entry.path);
      setActiveFile(file.path);
      setContent(file.content);
      setSavedContent(file.content);
      setLineEnding(file.lineEnding);
      setTruncated(Boolean(file.truncated));
      setIsBinary(Boolean(file.isBinary));
      setLargeFileBytes(file.sizeBytes > LARGE_SFTP_FILE_BYTES ? file.sizeBytes : null);
      setEditorOpen(true);
      showStatus(null, false);
    } catch (e) {
      showStatus(e instanceof Error ? e.message : String(e), true);
    }
  };

  const downloadEntriesToLocalDir = async (list: RemoteFileEntry[], targetLocalDir: string) => {
    const files = list.filter((e) => !e.isDir);
    if (!files.length || transferring) return;
    setTransferring(true);
    showStatus(null, false);
    let okCount = 0;
    let totalBytes = 0;
    let lastName = '';
    try {
      for (const entry of files) {
        const res = await sshTransport.sftpDownloadLocal(hostId, entry.path, targetLocalDir);
        okCount += 1;
        totalBytes += res.bytes;
        lastName = res.fileName;
      }
      if (okCount > 0) {
        showStatus(
          okCount === 1
            ? `已下载 ${lastName}（${formatBytes(totalBytes)}）→ ${targetLocalDir}`
            : `已下载 ${okCount} 个文件（共 ${formatBytes(totalBytes)}）→ ${targetLocalDir}`,
          false,
        );
        setRemoteSelected(new Set());
        setLocalRefreshSignal((n) => n + 1);
      }
    } catch (e) {
      showStatus(e instanceof Error ? e.message : String(e), true);
    } finally {
      setTransferring(false);
      setTransfer(null);
    }
  };

  const handleDownload = async (entry: RemoteFileEntry) => {
    if (entry.isDir) return;
    if (dualPane && localCwd) {
      await downloadEntriesToLocalDir([entry], localCwd);
      return;
    }
    if (sshTransport.isDesktopTauri()) {
      const picked = await sshTransport.pickLocalDirectory();
      if (!picked) return;
      await downloadEntriesToLocalDir([entry], picked);
      return;
    }
    try {
      const bytes = await sshTransport.sftpDownloadBytes(hostId, entry.path);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = entry.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      showStatus(e instanceof Error ? e.message : String(e), true);
    }
  };

  const handleBatchDownload = async () => {
    const selectedEntries = entries.filter((e) => !e.isDir && remoteSelected.has(e.path));
    if (!selectedEntries.length) return;
    if (dualPane && localCwd) {
      await downloadEntriesToLocalDir(selectedEntries, localCwd);
      return;
    }
    if (sshTransport.isDesktopTauri()) {
      const picked = await sshTransport.pickLocalDirectory();
      if (!picked) return;
      await downloadEntriesToLocalDir(selectedEntries, picked);
      return;
    }
    for (const entry of selectedEntries) {
      await handleDownload(entry);
    }
    setRemoteSelected(new Set());
  };

  const handleStartNewScript = () => {
    const base = dirPath === '~' ? '/tmp' : dirPath.replace(/\/+$/, '') || '/tmp';
    const nextPath = `${base}/script.sh`;
    const body = '#!/usr/bin/env bash\nset -euo pipefail\n\n';
    setActiveFile(nextPath);
    setContent(body);
    setSavedContent('');
    setLineEnding('lf');
    setTruncated(false);
    setIsBinary(false);
    setLargeFileBytes(null);
    setEditorOpen(true);
    showStatus(null, false);
  };

  const handleSave = async () => {
    if (truncated || isBinary) {
      showStatus('当前文件为只读/二进制预览，禁止覆盖保存', true);
      return;
    }
    try {
      const saveAsLf = lineEnding !== 'crlf';
      const executable = activeFile.trim().toLowerCase().endsWith('.sh');
      await sshTransport.sftpWrite(hostId, activeFile, content, saveAsLf, executable);
      setSavedContent(content);
      showStatus(t('ssh.sftp.saved'), false);
      await loadDir(dirPath);
    } catch (e) {
      showStatus(e instanceof Error ? e.message : String(e), true);
    }
  };

  const handleConfirmMkdir = async () => {
    const name = mkdirName.trim();
    if (!name) return;
    try {
      const next = `${dirPath.replace(/\/+$/, '')}/${name}`;
      await sshTransport.sftpMkdir(hostId, next);
      setMkdirName('');
      setMkdirOpen(false);
      showStatus(`已创建目录「${name}」`, false);
      await loadDir(dirPath);
    } catch (e) {
      showStatus(e instanceof Error ? e.message : String(e), true);
    }
  };

  const handleConfirmRename = async (entry: RemoteFileEntry) => {
    const nextName = renameDraft.trim();
    if (!nextName || nextName === entry.name) {
      setRenamingPath(null);
      return;
    }
    try {
      const nextPath = `${parentPosix(entry.path).replace(/\/+$/, '')}/${nextName}`;
      await sshTransport.sftpRename(hostId, entry.path, nextPath);
      if (activeFile === entry.path) setActiveFile(nextPath);
      setRenamingPath(null);
      showStatus(`已重命名为「${nextName}」`, false);
      await loadDir(dirPath);
    } catch (e) {
      showStatus(e instanceof Error ? e.message : String(e), true);
    }
  };

  const handleConfirmRemove = async (entry: RemoteFileEntry) => {
    try {
      await sshTransport.sftpRemove(hostId, entry.path, entry.isDir);
      if (activeFile === entry.path) {
        setEditorOpen(false);
        setContent('');
        setSavedContent('');
      }
      setConfirmDeletePath(null);
      showStatus(`已删除「${entry.name}」`, false);
      await loadDir(dirPath);
    } catch (e) {
      showStatus(e instanceof Error ? e.message : String(e), true);
    }
  };

  const handleToggleLineEnding = () => {
    if (lineEnding === 'crlf') {
      setContent((prev) => prev.replace(/\r\n/g, '\n').replace(/\r/g, '\n'));
      setLineEnding('lf');
    } else {
      setContent((prev) => prev.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r\n'));
      setLineEnding('crlf');
    }
  };

  const handleAiDraft = () => {
    setContent(buildDraftScript(aiPrompt));
    setLineEnding('lf');
    setIsBinary(false);
    setTruncated(false);
    if (!activeFile.endsWith('.sh')) {
      setActiveFile(`${dirPath.replace(/\/+$/, '')}/ops-draft.sh`);
    }
    setEditorOpen(true);
  };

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
  const allRemoteSelected =
    visibleFiles.length > 0 && visibleFiles.every((f) => remoteSelected.has(f.path));
  const someRemoteSelected =
    !allRemoteSelected && visibleFiles.some((f) => remoteSelected.has(f.path));
  const selectedRemoteCount = useMemo(
    () => entries.filter((e) => !e.isDir && remoteSelected.has(e.path)).length,
    [entries, remoteSelected],
  );

  const toggleRemoteSelect = (path: string) => {
    setRemoteSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleRemoteSelectAll = () => {
    setRemoteSelected((prev) => {
      const next = new Set(prev);
      if (allRemoteSelected) {
        for (const f of visibleFiles) next.delete(f.path);
      } else {
        for (const f of visibleFiles) next.add(f.path);
      }
      return next;
    });
  };

  const breadcrumbs = useMemo(() => buildBreadcrumbs(dirPath), [dirPath]);
  const transferPct = useMemo(() => {
    if (!transfer) return 0;
    if (transfer.done) return 100;
    if (!transfer.totalBytes) return 0;
    return Math.min(100, Math.round((transfer.bytesTransferred / transfer.totalBytes) * 100));
  }, [transfer]);

  const onDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleBrowserUploadFiles(e.dataTransfer.files);
    }
  };

  if (isFull && hostConnected === false && onConnectHost) {
    return (
      <div
        data-testid="ssh-sftp-workspace"
        className="flex h-full flex-col items-center justify-center gap-3 rounded-xl border p-8 text-center text-xs"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        <Folder className="h-8 w-8 opacity-50" />
        <span>{t('ssh.sftp.emptyDir')}</span>
        <button
          type="button"
          disabled={connecting}
          onClick={() => {
            setConnecting(true);
            void onConnectHost().finally(() => setConnecting(false));
          }}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-50"
          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
        >
          <Plug className="h-3.5 w-3.5" />
          <span>{t('ssh.sftp.connectAndBrowse')}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="ssh-sftp-workspace"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-xl border text-xs"
      style={{
        backgroundColor: 'var(--mo-bg-canvas)',
        borderColor: dragActive ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
      }}
    >
      {/* Drag-and-Drop Overlay */}
      {dragActive && (
        <div
          data-testid="ssh-sftp-drop-overlay"
          className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-emerald-500 bg-emerald-500/10 backdrop-blur-[1px]"
        >
          <Upload className="h-7 w-7 text-emerald-500" />
          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {t('ssh.sftp.dropHint', { path: dirPath })}
          </span>
        </div>
      )}

      {/* Hidden Multi-File Input */}
      <input
        ref={uploadInputRef}
        data-testid="ssh-sftp-file-input"
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleBrowserUploadFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Top Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
            <Folder className="h-3.5 w-3.5" />
          </span>
          <strong className="text-[12.5px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            SFTP 文件与脚本
          </strong>
          <div
            className="inline-flex items-center rounded-lg border p-0.5"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <button
              type="button"
              data-testid="sftp-dual-toggle"
              onClick={() => setDualPane((v) => !v)}
              className="cursor-pointer rounded-md px-2.5 py-0.5 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: dualPane ? 'var(--mo-bg-surface)' : 'transparent',
                color: dualPane ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              {dualPane ? '双栏对比' : '仅远端'}
            </button>
            {onToggleExpand && (
              <button
                type="button"
                data-testid="sftp-expand-toggle"
                onClick={onToggleExpand}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors"
                style={{ color: 'var(--mo-fg-secondary)' }}
              >
                {expanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                <span>{expanded ? '恢复分屏' : '全屏双栏'}</span>
              </button>
            )}
          </div>
          {onToggleTerminal && (
            <button
              type="button"
              data-testid="sftp-toggle-terminal"
              onClick={onToggleTerminal}
              title={terminalVisible ? '隐藏底部终端 (Ctrl+`)' : '打开底部终端 (Ctrl+`)'}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
                terminalVisible
                  ? 'border-[var(--mo-accent-primary)]/50 bg-[var(--mo-accent-primary)]/10 text-[var(--mo-accent-primary)]'
                  : 'mo-hover'
              }`}
              style={
                terminalVisible
                  ? undefined
                  : {
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-secondary)',
                    }
              }
            >
              <Terminal className="h-3 w-3" />
              <span>{terminalVisible ? '隐藏终端' : '打开终端'}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMkdirOpen((v) => !v)}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>新建目录</span>
          </button>
          <button
            type="button"
            onClick={handleStartNewScript}
            className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>新建脚本</span>
          </button>
          <button
            type="button"
            onClick={() => setEditorOpen((v) => !v)}
            className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium ${
              editorOpen
                ? 'border-[var(--mo-accent-primary)]/40 bg-[var(--mo-accent-primary)]/10 text-[var(--mo-accent-primary)]'
                : 'mo-hover'
            }`}
            style={
              editorOpen
                ? undefined
                : {
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }
            }
          >
            <FileText className="h-3.5 w-3.5" />
            <span>脚本编辑</span>
          </button>
          <button
            type="button"
            data-testid="ssh-sftp-upload-btn"
            disabled={transferring}
            onClick={() => uploadInputRef.current?.click()}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            title={t('ssh.sftp.upload')}
            aria-label={t('ssh.sftp.upload')}
          >
            <Upload className="h-3 w-3" />
            <span>{t('ssh.sftp.upload')}</span>
          </button>
          {onClose && (
            <button
              type="button"
              data-testid="sftp-close-btn"
              onClick={onClose}
              aria-label={t('ssh.sftp.closeDrawer')}
              title={t('ssh.sftp.closeDrawer')}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Streaming Transfer Progress Bar */}
      {transfer && (
        <div
          data-testid="sftp-transfer-bar"
          className="space-y-1 border-b px-3 py-1.5"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-accent-primary)',
          }}
        >
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {transfer.direction === 'upload' ? '上传中' : '下载中'} · {transfer.fileName}
            </span>
            <span className="shrink-0 font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {transferPct}% · {formatBytes(transfer.bytesTransferred)} / {formatBytes(transfer.totalBytes)}
            </span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-zinc-500/20">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${transferPct}%`,
                backgroundColor: 'var(--mo-accent-primary)',
              }}
            />
          </div>
        </div>
      )}

      {/* Browser File-Input Upload Queue */}
      {uploads.length > 0 && (
        <div
          data-testid="ssh-sftp-upload-queue"
          className="max-h-28 space-y-1 overflow-y-auto border-b px-3 py-1.5"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-bg-surface)',
          }}
        >
          <div className="flex items-center justify-between text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
            <span>{t('ssh.sftp.uploadQueue')} ({uploads.length})</span>
            <button type="button" onClick={() => setUploads([])} className="cursor-pointer opacity-75 hover:opacity-100">
              {t('ssh.batch.clear')}
            </button>
          </div>
          {uploads.map((u) => (
            <div key={u.id} className="flex items-center justify-between gap-2 text-[10.5px]">
              <span className="flex min-w-0 items-center gap-1.5">
                {u.status === 'done' ? (
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                ) : u.status === 'error' ? (
                  <XCircle className="h-3 w-3 shrink-0 text-red-500" />
                ) : (
                  <RefreshCw className="h-3 w-3 shrink-0 animate-spin text-sky-500" />
                )}
                <span className="truncate font-mono" style={{ color: 'var(--mo-fg-primary)' }}>
                  {u.name}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                <span>{formatBytes(u.sizeBytes)}</span>
                <span>{u.error || (u.status === 'done' ? t('ssh.sftp.uploadDone') : t('ssh.sftp.uploading'))}</span>
                <button
                  type="button"
                  onClick={() => setUploads((prev) => prev.filter((x) => x.id !== u.id))}
                  className="cursor-pointer opacity-60 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Status Notice */}
      {statusMsg && (
        <div
          className={`flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] ${
            statusIsError
              ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span className="min-w-0 flex-1 break-words">{statusMsg}</span>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => showStatus(null, false)}
            className="shrink-0 cursor-pointer opacity-75 hover:opacity-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Dual-Pane Grid */}
      <div
        data-testid={dualPane ? 'sftp-dual-panes' : 'sftp-single-pane'}
        className={`grid min-h-0 flex-1 gap-2 overflow-hidden p-2 ${
          dualPane ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {dualPane && (
          <SftpLocalPane
            busy={transferring}
            remoteDirLabel={dirPath}
            refreshSignal={localRefreshSignal}
            onUpload={(paths) => void uploadLocalPaths(paths)}
            onCwdChange={setLocalCwd}
          />
        )}

        {/* Remote Pane */}
        <div
          className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {/* Remote Header Layer 1 */}
          <div
            className="flex min-h-[40px] items-center justify-between gap-2 border-b px-2.5 py-1.5"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-canvas)',
            }}
          >
            <div className="inline-flex min-w-0 items-center gap-1.5">
              <span
                className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <Server className="h-3 w-3" />
                {hostConnected !== false && (
                  <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-white dark:ring-zinc-900" />
                )}
              </span>
              <strong className="truncate text-[12px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                远程 · {hostLabel || hostId}
              </strong>
            </div>
            {dualPane && localCwd && (
              <span
                className="hidden shrink-0 rounded-full border px-2 py-0.5 text-[10px] sm:inline"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-muted)',
                  backgroundColor: 'var(--mo-bg-surface)',
                }}
                title={localCwd}
              >
                点下载直存左侧
              </span>
            )}
          </div>

          {/* Remote Header Layer 2: path bar */}
          <div
            className="flex items-center gap-1.5 border-b px-2.5 py-1.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <button
              type="button"
              onClick={() => void loadDir(parentPosix(dirPath))}
              title={t('ssh.sftp.parentDir')}
              aria-label={t('ssh.sftp.parentDir')}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <input
              value={dirInput}
              onChange={(e) => setDirInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadDir(dirInput);
              }}
              placeholder={t('ssh.sftp.path')}
              aria-label="远端路径"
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
              onClick={() => void loadDir(dirPath)}
              title={t('ssh.sftp.refresh')}
              aria-label={t('ssh.sftp.refresh')}
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border disabled:opacity-45"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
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

          {/* Remote Header Layer 3: breadcrumbs + filter */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <div
              data-testid="sftp-remote-crumbs"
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
                data-testid="sftp-filter"
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="筛选当前目录…"
                className="w-full min-w-0 bg-transparent text-[10.5px] outline-none"
                style={{ color: 'var(--mo-fg-primary)' }}
              />
            </div>
          </div>

          {/* Inline mkdir bar */}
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
                data-testid="sftp-mkdir-input"
                autoFocus
                onChange={(e) => setMkdirName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleConfirmMkdir();
                  if (e.key === 'Escape') setMkdirOpen(false);
                }}
                placeholder="输入新远端目录名…"
                className="h-7 min-w-0 flex-1 rounded-md border px-2 font-mono text-[11px] outline-none"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              />
              <button
                type="button"
                data-testid="sftp-mkdir-confirm"
                onClick={() => void handleConfirmMkdir()}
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

          {/* Remote column headers */}
          <div
            className="grid grid-cols-[20px_minmax(0,1fr)_64px_40px_76px] items-center gap-1.5 border-b px-2.5 py-1 text-[10.5px] font-medium"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-muted)',
              backgroundColor: 'var(--mo-bg-canvas)',
            }}
          >
            <input
              type="checkbox"
              data-testid="sftp-remote-select-all"
              checked={allRemoteSelected}
              ref={(el) => {
                if (el) el.indeterminate = someRemoteSelected;
              }}
              disabled={visibleFiles.length === 0}
              aria-label="全选远端文件"
              onChange={toggleRemoteSelectAll}
              className="cursor-pointer"
            />
            <span>名称</span>
            <span className="text-right">大小</span>
            <span className="text-right">权限</span>
            <span className="text-right">操作</span>
          </div>

          {/* Remote entries + floating batch pill */}
          <div className="relative min-h-[160px] flex-1 overflow-y-auto p-1">
            {visibleEntries.length === 0 && !loading ? (
              <div
                className="flex flex-col items-center justify-center gap-2 py-12 text-[11px]"
                style={{ color: 'var(--mo-fg-muted)' }}
              >
                <FolderOpen className="h-6 w-6 opacity-45" />
                <span>{entries.length ? '没有匹配的远端文件' : '空目录（可从左侧上传或拖入文件）'}</span>
              </div>
            ) : (
              <ul className="space-y-0.5 pb-12">
                {visibleEntries.map((entry) => {
                  const checked = remoteSelected.has(entry.path);
                  const isRenaming = renamingPath === entry.path;
                  const isConfirmingDel = confirmDeletePath === entry.path;
                  const isCode = !entry.isDir && CODE_EXTS.test(entry.name);
                  return (
                    <li
                      key={entry.path}
                      className="mo-hover flex min-h-[30px] items-center rounded-lg px-1.5 py-1"
                      style={{
                        backgroundColor:
                          checked || (editorOpen && activeFile === entry.path)
                            ? 'rgba(59,130,246,0.12)'
                            : 'transparent',
                        opacity: entry.name.startsWith('.') ? 0.72 : 1,
                      }}
                    >
                      {isRenaming ? (
                        <div className="flex w-full items-center gap-1.5">
                          <input
                            value={renameDraft}
                            data-testid="sftp-rename-input"
                            autoFocus
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleConfirmRename(entry);
                              if (e.key === 'Escape') setRenamingPath(null);
                            }}
                            className="h-6 min-w-0 flex-1 rounded border px-2 font-mono text-[11px] outline-none"
                            style={{
                              backgroundColor: 'var(--mo-bg-canvas)',
                              borderColor: 'var(--mo-border-default)',
                              color: 'var(--mo-fg-primary)',
                            }}
                          />
                          <button
                            type="button"
                            data-testid="sftp-rename-confirm"
                            onClick={() => void handleConfirmRename(entry)}
                            className="h-6 cursor-pointer rounded px-2 text-[10.5px] font-medium"
                            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                          >
                            确定
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingPath(null)}
                            className="mo-hover h-6 cursor-pointer rounded border px-2 text-[10.5px]"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div className="grid w-full grid-cols-[20px_minmax(0,1fr)_64px_40px_76px] items-center gap-1.5">
                          {entry.isDir ? (
                            <span />
                          ) : (
                            <input
                              type="checkbox"
                              checked={checked}
                              aria-label={`选择 ${entry.name}`}
                              onChange={() => toggleRemoteSelect(entry.path)}
                              className="cursor-pointer"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => void handleOpenFile(entry)}
                            className="flex min-w-0 cursor-pointer items-center gap-1.5 text-left"
                          >
                            {entry.isDir ? (
                              <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                            ) : isCode ? (
                              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                            ) : (
                              <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                            )}
                            <span
                              className="truncate font-mono text-[11px]"
                              style={{ color: 'var(--mo-fg-primary)' }}
                              title={entry.name}
                            >
                              {entry.name}
                            </span>
                          </button>
                          <span
                            className="text-right font-mono text-[10px]"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {entry.isDir ? '' : formatBytes(entry.size)}
                          </span>
                          <span
                            className="text-right font-mono text-[10px]"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {entry.permissions}
                          </span>
                          <span className="flex items-center justify-end gap-0.5">
                            {isConfirmingDel ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleConfirmRemove(entry)}
                                  className="cursor-pointer rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-medium text-white"
                                >
                                  确认
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePath(null)}
                                  className="cursor-pointer rounded border px-1 py-0.5 text-[10px]"
                                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                                >
                                  取消
                                </button>
                              </>
                            ) : (
                              <>
                                {!entry.isDir && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDownload(entry)}
                                    title={dualPane && localCwd ? `下载到 ${localCwd}` : t('ssh.sftp.download')}
                                    aria-label={`${t('ssh.sftp.download')} ${entry.name}`}
                                    className="mo-hover cursor-pointer rounded p-1"
                                    style={{ color: 'var(--mo-fg-secondary)' }}
                                  >
                                    <Download className="h-3 w-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingPath(entry.path);
                                    setRenameDraft(entry.name);
                                    setConfirmDeletePath(null);
                                  }}
                                  title={t('ssh.sftp.rename')}
                                  aria-label={`${t('ssh.sftp.rename')} ${entry.name}`}
                                  className="mo-hover cursor-pointer rounded p-1"
                                  style={{ color: 'var(--mo-fg-secondary)' }}
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePath(entry.path)}
                                  title={t('ssh.hosts.delete')}
                                  aria-label={`${t('ssh.hosts.delete')} ${entry.name}`}
                                  className="cursor-pointer rounded p-1 text-red-500/75 hover:bg-red-500/10"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {selectedRemoteCount > 0 && (
              <div
                data-testid="sftp-remote-batch-bar"
                className="sticky bottom-1.5 mx-auto flex w-fit items-center gap-2 rounded-full border px-3 py-1 shadow-md"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <span className="text-[11px] font-medium">已选 {selectedRemoteCount} 项</span>
                <button
                  type="button"
                  data-testid="sftp-remote-batch-download"
                  disabled={transferring}
                  onClick={() => void handleBatchDownload()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold hover:bg-white/25 disabled:opacity-50"
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span>下载所选</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRemoteSelected(new Set())}
                  className="cursor-pointer text-[10.5px] opacity-80 hover:opacity-100"
                >
                  清空
                </button>
              </div>
            )}
          </div>

          {/* Remote Footer */}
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
            <span className="hidden sm:inline">点击文件编辑 · 拖入文件上传</span>
          </div>
        </div>
      </div>

      {/* Collapsible Bottom Script / Text Editor */}
      {editorOpen && (
        <div
          className="flex h-[240px] shrink-0 flex-col border-t"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          {/* AI Draft Bar */}
          <div
            className="flex items-center gap-1.5 border-b px-2.5 py-1.5"
            style={{ borderColor: 'var(--mo-border-default)' }}
          >
            <UiInput
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAiDraft();
              }}
              placeholder={t('ssh.sftp.aiPromptPlaceholder')}
              className="h-7 min-w-0 flex-1 text-[11px]"
            />
            <button
              type="button"
              onClick={handleAiDraft}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-accent-primary)' }}
            >
              <Sparkles className="h-3 w-3" />
              <span>{t('ssh.sftp.aiDraft')}</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              title="收起编辑器"
              aria-label="收起编辑器"
              className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* File path + LF + Dirty */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-1">
            <input
              value={activeFile}
              onChange={(e) => setActiveFile(e.target.value)}
              className="min-w-0 flex-1 bg-transparent font-mono text-[11px] outline-none"
              style={{ color: 'var(--mo-fg-secondary)' }}
            />
            <div className="flex items-center gap-1.5">
              {isDirty && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-300">
                  未保存
                </span>
              )}
              <button
                type="button"
                onClick={handleToggleLineEnding}
                className="cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                title={t('ssh.sftp.normalizeLf')}
              >
                {lineEnding}
              </button>
            </div>
          </div>

          {truncated && (
            <div
              data-testid="sftp-truncated-warn"
              className="flex items-center gap-1.5 border-y border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[10.5px] text-amber-600 dark:text-amber-300"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>文件超过 2 MiB 预览上限，已切换为只读模式，禁止覆盖保存。</span>
            </div>
          )}

          {!truncated && largeFileBytes !== null && (
            <div className="flex items-center gap-1.5 border-y border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[10.5px] text-amber-600 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{(largeFileBytes / 1024).toFixed(0)} KiB</span>
            </div>
          )}

          {isBinary ? (
            <div
              className="flex flex-1 flex-col items-center justify-center gap-2 border-y text-[11px]"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              <span>二进制文件不支持在线编辑，可直接下载到本地查看。</span>
            </div>
          ) : (
            <textarea
              value={content}
              readOnly={truncated}
              onChange={(e) => setContent(e.target.value)}
              onSelect={(e) => {
                const el = e.currentTarget;
                setEditorSelection(el.value.slice(el.selectionStart, el.selectionEnd));
              }}
              onMouseUp={(e) => {
                const el = e.currentTarget;
                setEditorSelection(el.value.slice(el.selectionStart, el.selectionEnd));
              }}
              onKeyUp={(e) => {
                const el = e.currentTarget;
                setEditorSelection(el.value.slice(el.selectionStart, el.selectionEnd));
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  void handleSave();
                }
              }}
              className="min-h-0 flex-1 resize-none border-y p-2.5 font-mono text-[11.5px] leading-relaxed outline-none"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-primary)',
              }}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
            <button
              type="button"
              disabled={isBinary || truncated}
              onClick={() => void handleSave()}
              className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[11px] font-medium disabled:opacity-45"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            >
              <Save className="h-3 w-3 shrink-0" />
              <span>{t('ssh.sftp.save')}</span>
            </button>
            <div className="flex flex-wrap items-center gap-1.5">
              {onAttachToChat && !isBinary && (
                <button
                  type="button"
                  data-testid="sftp-editor-ask-ai"
                  onClick={() => {
                    const sel = editorSelection.trim();
                    onAttachToChat(
                      buildSshRemoteFilePrompt({
                        hostLabel: hostLabel ?? hostId,
                        hostId,
                        remotePath: activeFile,
                        snippet: sel || content,
                        isSelection: Boolean(sel),
                      }),
                    );
                  }}
                  className="mo-hover inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[11px] font-medium"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-accent-primary)',
                  }}
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span>{editorSelection.trim() ? 'AI 分析选中' : 'AI 审查文件'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={isBinary || truncated}
                onClick={() => {
                void Promise.resolve(onProposeReview(`Script: ${activeFile}`, content))
                  .then((created) => {
                    if (created) {
                      showStatus(
                        created.status === 'approved'
                          ? t('ssh.review.noticeAutoApproved', { id: created.id })
                          : created.blockedByPolicy
                            ? t('ssh.review.noticeBlocked', { id: created.id })
                            : t('ssh.review.noticePending', { id: created.id }),
                        false,
                      );
                    } else {
                      showStatus(t('ssh.sftp.sentToReview'), false);
                    }
                  })
                  .catch((e) => showStatus(e instanceof Error ? e.message : String(e), true));
              }}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-amber-500/20 px-3 text-[11px] font-medium text-amber-600 hover:bg-amber-500/30 disabled:opacity-45 dark:text-amber-300"
            >
              <ShieldAlert className="h-3 w-3 shrink-0" />
              <span>{t('ssh.sftp.sendReview')}</span>
            </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
