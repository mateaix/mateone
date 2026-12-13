import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  execWorkspaceCommand,
  fetchGitContext,
  fetchGitDiff,
  fetchWorkspaceTree,
  readWorkspaceFile,
  type ExecutionPlane,
} from '../../lib/localRuntime';
import type {
  FileEntry,
  FileReadResult,
  GitContextInfo,
  GitDiffResult,
  ShellExecResult,
} from './workspaceTypes';

export function useWorkspaceInspector(workspaceRoot: string, inspectorOpen: boolean) {
  const [inspectorTab, setInspectorTab] = useState<'files' | 'diff' | 'terminal' | 'monitor'>('files');
  const [fileFilter, setFileFilter] = useState('');
  const [fileEntries, setFileEntries] = useState<FileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<FileReadResult | null>(null);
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

  const loadFiles = useCallback(async () => {
    setFilesError(null);
    try {
      const { entries, plane } = await fetchWorkspaceTree(workspaceRoot, 4, 250);
      setExecPlane(plane);
      setFileEntries(entries);
    } catch (e) {
      setFilesError(e instanceof Error ? e.message : 'Failed to list files');
      setFileEntries([]);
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
        setExecPlane(diffRes.plane);
        setGitContext(ctxRes.info);
        setDiffResult(diffRes.result);
      } catch (e) {
        setDiffError(e instanceof Error ? e.message : 'Failed to load git diff');
      }
    },
    [workspaceRoot],
  );

  useEffect(() => {
    if (!inspectorOpen) return;
    if (inspectorTab === 'files') {
      void loadFiles();
    } else if (inspectorTab === 'diff') {
      void loadGitDiff(diffStaged);
    }
  }, [inspectorOpen, inspectorTab, diffStaged, loadFiles, loadGitDiff]);

  const handleOpenFile = useCallback(
    async (relativePath: string) => {
      setFilesError(null);
      try {
        const { result: res, plane } = await readWorkspaceFile(
          workspaceRoot,
          relativePath,
          128 * 1024,
        );
        setExecPlane(plane);
        setSelectedFile(res);
      } catch (e) {
        setFilesError(e instanceof Error ? e.message : 'Failed to read file');
      }
    },
    [workspaceRoot],
  );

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
    handleRunCommand,
    filteredFiles,
  };
}
