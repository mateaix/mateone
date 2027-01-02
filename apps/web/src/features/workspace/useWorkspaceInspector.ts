import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildRawWorkspaceFileUrl,
  execWorkspaceCommand,
  fetchGitContext,
  fetchGitDiff,
  fetchRuntimeDefaultCwd,
  fetchWorkspaceTree,
  readWorkspaceFile,
  statLocalPath,
  type ExecutionPlane,
} from '../../lib/localRuntime';
import { resolveRootAndRelForLocalFile } from './WorkspaceMediaPreview';
import { getWorkspaceFilePreviewKind, isBinaryPreviewKind } from './filePreviewKind';
import {
  isExplicitPureChatMode,
  isPureChatRoot,
  setExplicitPureChatMode,
} from './directoryBrowseAdapter';
import {
  WORKSPACE_PURE_CHAT_RESET_EVENT,
  WORKSPACE_SWITCH_ROOT_EVENT,
  extractProjectWorktreeInfo,
} from '../projects/projectsStore';

export async function resolveLiveWorkspaceRoot(rawPath: string): Promise<string> {
  const trimmed = rawPath.trim();
  if (isPureChatRoot(trimmed)) return '.';
  try {
    const stat = await statLocalPath(trimmed);
    if (stat.exists && stat.is_dir) return trimmed;
    const wtInfo = extractProjectWorktreeInfo(trimmed);
    if (wtInfo) {
      const parentStat = await statLocalPath(wtInfo.projectRoot);
      if (parentStat.exists && parentStat.is_dir) return wtInfo.projectRoot;
    }
    return '.';
  } catch {
    return trimmed;
  }
}
import {
  WORKSPACE_ROOT_STORAGE_KEY,
  type FileEntry,
  type FileReadResult,
  type GitContextInfo,
  type GitDiffResult,
  type ShellExecResult,
} from './workspaceTypes';

export function useWorkspaceInspector(
  workspaceRoot: string,
  inspectorOpen: boolean,
  options?: {
    hasInspectedChangeSet?: boolean;
    onOpenInspector?: () => void;
    onAttachFilePath?: (path: string) => void;
    onWorkspaceRootResolved?: (cwd: string) => void;
  },
) {
  const hasInspectedChangeSet = Boolean(options?.hasInspectedChangeSet);
  const gitContextRootRef = useRef<string | null>(null);
  const onOpenInspectorRef = useRef(options?.onOpenInspector);
  onOpenInspectorRef.current = options?.onOpenInspector;
  const onAttachFilePathRef = useRef(options?.onAttachFilePath);
  onAttachFilePathRef.current = options?.onAttachFilePath;
  const onWorkspaceRootResolvedRef = useRef(options?.onWorkspaceRootResolved);
  onWorkspaceRootResolvedRef.current = options?.onWorkspaceRootResolved;
  const [inspectorTab, setInspectorTab] = useState<'files' | 'diff' | 'terminal' | 'monitor'>('files');
  const [fileFilter, setFileFilter] = useState('');
  const [fileEntries, setFileEntries] = useState<FileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<FileReadResult | null>(null);
  const selectedFileRef = useRef<FileReadResult | null>(null);
  selectedFileRef.current = selectedFile;
  const fileEntriesRef = useRef<FileEntry[]>([]);
  fileEntriesRef.current = fileEntries;
  const [filesError, setFilesError] = useState<string | null>(null);

  const [gitContext, setGitContext] = useState<GitContextInfo | null>(null);
  const [diffStaged, setDiffStaged] = useState(false);
  const [diffResult, setDiffResult] = useState<GitDiffResult | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [execPlane, setExecPlane] = useState<ExecutionPlane>('local');

  const [termCmd, setTermCmd] = useState('git status -s');
  const [termRunning, setTermRunning] = useState(false);
  const [termOutput, setTermOutput] = useState<ShellExecResult | null>(null);
  const [termError, setTermError] = useState<string | null>(null);

  const loadFiles = useCallback(async (): Promise<FileEntry[]> => {
    if (isPureChatRoot(workspaceRoot)) {
      setFilesError(null);
      fileEntriesRef.current = [];
      setFileEntries([]);
      return [];
    }
    setFilesError(null);
    try {
      const { entries, plane } = await fetchWorkspaceTree(workspaceRoot, 4, 250);
      setExecPlane(plane);
      fileEntriesRef.current = entries;
      setFileEntries(entries);
      return entries;
    } catch (e) {
      setFilesError(e instanceof Error ? e.message : 'Failed to list files');
      fileEntriesRef.current = [];
      setFileEntries([]);
      return [];
    }
  }, [workspaceRoot]);

  const loadGitDiff = useCallback(
    async (staged: boolean) => {
      setDiffError(null);
      try {
        const [ctxRes, diffRes] = await Promise.all([
          fetchGitContext(workspaceRoot),
          fetchGitDiff(workspaceRoot, staged),
        ]);
        gitContextRootRef.current = workspaceRoot;
        setExecPlane(diffRes.plane);
        setGitContext(ctxRes.info);
        setDiffResult(diffRes.result);
      } catch (e) {
        setDiffError(e instanceof Error ? e.message : 'Failed to load git diff');
      }
    },
    [workspaceRoot],
  );

  const loadGitContextOnly = useCallback(async () => {
    try {
      const ctxRes = await fetchGitContext(workspaceRoot);
      gitContextRootRef.current = workspaceRoot;
      setExecPlane(ctxRes.plane);
      setGitContext(ctxRes.info);
    } catch {
      // keep snapshot viewing fast even if git context probe fails
    }
  }, [workspaceRoot]);

  useEffect(() => {
    if (!inspectorOpen) return;
    if (inspectorTab === 'files') {
      void loadFiles();
    } else if (inspectorTab === 'diff') {
      if (hasInspectedChangeSet) {
        if (!gitContext || gitContextRootRef.current !== workspaceRoot) {
          void loadGitContextOnly();
        }
        return;
      }
      void loadGitDiff(diffStaged);
    }
  }, [inspectorOpen, inspectorTab, diffStaged, hasInspectedChangeSet, workspaceRoot, gitContext, loadFiles, loadGitDiff, loadGitContextOnly]);

  const handleOpenFile = useCallback(
    async (relativePath: string) => {
      setFilesError(null);
      const previewKind = getWorkspaceFilePreviewKind(relativePath);
      const entry = fileEntriesRef.current.find((f) => f.relativePath === relativePath);
      const hydrateBinarySize = (rev: number) => {
        if (entry?.sizeBytes || typeof fetch !== 'function') return;
        const target = resolveRootAndRelForLocalFile(workspaceRoot, relativePath);
        const url = buildRawWorkspaceFileUrl(target.root, target.relPath, rev);
        void fetch(url, { method: 'HEAD' })
          .then((res) => {
            const len = Number(res.headers.get('content-length') ?? '');
            if (res.ok && Number.isFinite(len) && len >= 0) {
              setSelectedFile((prev) =>
                prev && prev.relativePath === relativePath && prev.revision === rev
                  ? { ...prev, sizeBytes: len }
                  : prev,
              );
            }
          })
          .catch(() => {
            // keep 0B fallback if HEAD fails
          });
      };

      if (isBinaryPreviewKind(previewKind)) {
        const rev = Date.now();
        setSelectedFile({
          relativePath,
          content: '',
          sizeBytes: entry?.sizeBytes ?? 0,
          truncated: false,
          mediaKind: previewKind as 'image' | 'model3d' | 'binary',
          revision: rev,
        });
        hydrateBinarySize(rev);
        return;
      }
      try {
        const { result: res, plane } = await readWorkspaceFile(
          workspaceRoot,
          relativePath,
          128 * 1024,
        );
        setExecPlane(plane);
        setSelectedFile({ ...res, revision: Date.now() });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/binary|utf-?8|unprocessable|\b422\b/i.test(msg)) {
          const rev = Date.now();
          setSelectedFile({
            relativePath,
            content: '',
            sizeBytes: entry?.sizeBytes ?? 0,
            truncated: false,
            mediaKind: 'binary',
            revision: rev,
          });
          hydrateBinarySize(rev);
          return;
        }
        setFilesError(msg || 'Failed to read file');
      }
    },
    [workspaceRoot],
  );

  const refreshFilesAndSelected = useCallback(async () => {
    await loadFiles();
    const current = selectedFileRef.current;
    if (current && !isPureChatRoot(workspaceRoot)) {
      await handleOpenFile(current.relativePath);
    }
  }, [handleOpenFile, loadFiles, workspaceRoot]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const trimmed = workspaceRoot.trim();
    if (trimmed && trimmed !== '.') {
      setExplicitPureChatMode(false);
      window.localStorage.setItem(WORKSPACE_ROOT_STORAGE_KEY, trimmed);
      window.dispatchEvent(new CustomEvent('mateone:workspace-root-synced', { detail: { rootPath: trimmed } }));
    } else if (isExplicitPureChatMode()) {
      window.localStorage.setItem(WORKSPACE_ROOT_STORAGE_KEY, '.');
      window.dispatchEvent(new CustomEvent('mateone:workspace-root-synced', { detail: { rootPath: '.' } }));
    }
  }, [workspaceRoot]);

  useEffect(() => {
    const trimmed = workspaceRoot.trim();
    if (trimmed && trimmed !== '.') return;
    if (isExplicitPureChatMode()) return;
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('session')) {
      return;
    }
    let cancelled = false;
    void fetchRuntimeDefaultCwd().then((cwd) => {
      if (!cancelled && cwd && !isExplicitPureChatMode()) {
        onWorkspaceRootResolvedRef.current?.(cwd);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceRoot]);

  useEffect(() => {
    const onResetPureChat = () => {
      setExplicitPureChatMode(true);
      onWorkspaceRootResolvedRef.current?.('.');
    };
    const onSwitchRoot = (ev: Event) => {
      const nextRoot = (ev as CustomEvent<{ rootPath?: string }>).detail?.rootPath?.trim();
      if (!nextRoot) return;
      setExplicitPureChatMode(isPureChatRoot(nextRoot));
      onWorkspaceRootResolvedRef.current?.(nextRoot);
    };
    window.addEventListener(WORKSPACE_PURE_CHAT_RESET_EVENT, onResetPureChat);
    window.addEventListener(WORKSPACE_SWITCH_ROOT_EVENT, onSwitchRoot);
    return () => {
      window.removeEventListener(WORKSPACE_PURE_CHAT_RESET_EVENT, onResetPureChat);
      window.removeEventListener(WORKSPACE_SWITCH_ROOT_EVENT, onSwitchRoot);
    };
  }, []);

  useEffect(() => {
    const trimmed = workspaceRoot.trim();
    if (isPureChatRoot(trimmed)) return;
    let cancelled = false;
    void resolveLiveWorkspaceRoot(trimmed).then((resolved) => {
      if (cancelled || resolved === trimmed) return;
      const pure = isPureChatRoot(resolved);
      setExplicitPureChatMode(pure);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(WORKSPACE_ROOT_STORAGE_KEY, pure ? '.' : resolved);
      }
      onWorkspaceRootResolvedRef.current?.(pure ? '.' : resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceRoot]);

  useEffect(() => {
    const w = window as unknown as {
      __mateonePendingQuickOpen?: { path: string; mode: 'open' | 'attach'; line?: number };
      __mateonePendingInspectorTab?: 'files' | 'diff' | 'terminal' | 'monitor';
      __mateonePendingTerminalCmd?: string;
      __mateoneHighlightLine?: { path: string; line: number | null };
    };
    const applyQuickOpen = (detail?: { path?: string; mode?: 'open' | 'attach'; line?: number }) => {
      if (!detail?.path) return;
      if (detail.mode === 'attach') {
        onAttachFilePathRef.current?.(detail.path);
      } else {
        setInspectorTab('files');
        onOpenInspectorRef.current?.();
        w.__mateoneHighlightLine = { path: detail.path, line: detail.line ?? null };
        window.dispatchEvent(
          new CustomEvent('mateone:highlight-file-line', {
            detail: { path: detail.path, line: detail.line ?? null },
          }),
        );
        const targetPath = detail.path;
        void loadFiles().then(() => handleOpenFile(targetPath));
      }
    };
    const applyTab = (tab?: 'files' | 'diff' | 'terminal' | 'monitor') => {
      if (!tab) return;
      setInspectorTab(tab);
      onOpenInspectorRef.current?.();
    };
    const applyTerminalPrefill = (cmd?: string) => {
      const clean = (cmd ?? '').trim();
      if (!clean) return;
      setTermCmd(clean);
      setInspectorTab('terminal');
      onOpenInspectorRef.current?.();
    };

    if (w.__mateonePendingQuickOpen) {
      const pending = w.__mateonePendingQuickOpen;
      delete w.__mateonePendingQuickOpen;
      applyQuickOpen(pending);
    }
    if (w.__mateonePendingInspectorTab) {
      const pendingTab = w.__mateonePendingInspectorTab;
      delete w.__mateonePendingInspectorTab;
      applyTab(pendingTab);
    }
    if (w.__mateonePendingTerminalCmd) {
      const pendingCmd = w.__mateonePendingTerminalCmd;
      delete w.__mateonePendingTerminalCmd;
      applyTerminalPrefill(pendingCmd);
    }

    const onQuickOpen = (ev: Event) => {
      delete w.__mateonePendingQuickOpen;
      applyQuickOpen(
        (ev as CustomEvent<{ path: string; mode: 'open' | 'attach'; line?: number }>).detail,
      );
    };
    const onOpenTab = (ev: Event) => {
      delete w.__mateonePendingInspectorTab;
      applyTab((ev as CustomEvent<{ tab: 'files' | 'diff' | 'terminal' | 'monitor' }>).detail?.tab);
    };
    const onPrefillTerminal = (ev: Event) => {
      delete w.__mateonePendingTerminalCmd;
      applyTerminalPrefill((ev as CustomEvent<{ command?: string }>).detail?.command);
    };
    window.addEventListener('mateone:quick-open-file', onQuickOpen);
    window.addEventListener('mateone:open-inspector-tab', onOpenTab);
    window.addEventListener('mateone:prefill-terminal', onPrefillTerminal);
    return () => {
      window.removeEventListener('mateone:quick-open-file', onQuickOpen);
      window.removeEventListener('mateone:open-inspector-tab', onOpenTab);
      window.removeEventListener('mateone:prefill-terminal', onPrefillTerminal);
    };
  }, [handleOpenFile]);

  const handleRunCommand = useCallback(
    async (cmdOverride?: string) => {
      const cmd = (cmdOverride ?? termCmd).trim();
      if (!cmd) return;
      if (cmdOverride) setTermCmd(cmdOverride);
      setTermRunning(true);
      setTermError(null);
      try {
        const { result: res, plane } = await execWorkspaceCommand(workspaceRoot, cmd, 15);
        setExecPlane(plane);
        setTermOutput(res);
      } catch (e) {
        setTermError(e instanceof Error ? e.message : 'Command execution failed');
      } finally {
        setTermRunning(false);
      }
    },
    [termCmd, workspaceRoot],
  );

  const clearSelectedFile = useCallback(() => {
    setSelectedFile(null);
  }, []);

  const filteredFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    return fileEntries
      .filter((f) => !f.isDir && (!q || f.relativePath.toLowerCase().includes(q)))
      .slice(0, 120);
  }, [fileEntries, fileFilter]);

  return {
    inspectorTab,
    setInspectorTab,
    fileFilter,
    setFileFilter,
    fileEntries,
    selectedFile,
    clearSelectedFile,
    filesError,
    gitContext,
    diffStaged,
    setDiffStaged,
    diffResult,
    diffError,
    execPlane,
    setExecPlane,
    termCmd,
    setTermCmd,
    termRunning,
    termOutput,
    termError,
    loadFiles,
    loadGitDiff,
    handleOpenFile,
    refreshFilesAndSelected,
    handleRunCommand,
    filteredFiles,
  };
}
