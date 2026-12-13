import {
  FileCode2,
  FolderOpen,
  GitBranch,
  GitCompare,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import type { ExecutionPlane } from '../../lib/localRuntime';
import type {
  FileEntry,
  FileReadResult,
  GitContextInfo,
  GitDiffResult,
  ShellExecResult,
} from './workspaceTypes';

export interface WorkspaceInspectorDrawerProps {
  t: (key: string) => string;
  isZh: boolean;
  inspectorTab: 'files' | 'diff' | 'terminal';
  onTabChange: (tab: 'files' | 'diff' | 'terminal') => void;
  execPlane: ExecutionPlane;
  workspaceRoot: string;
  onWorkspaceRootChange: (next: string) => void;
  fileFilter: string;
  onFileFilterChange: (next: string) => void;
  onRefreshFiles: () => void;
  filesError: string | null;
  filteredFiles: FileEntry[];
  selectedFile: FileReadResult | null;
  onOpenFile: (relPath: string) => void;
  diffStaged: boolean;
  onSetDiffStaged: (staged: boolean) => void;
  onRefreshDiff: () => void;
  gitContext: GitContextInfo | null;
  diffError: string | null;
  diffResult: GitDiffResult | null;
  termCmd: string;
  onTermCmdChange: (next: string) => void;
  termRunning: boolean;
  onRunCommand: (cmdOverride?: string) => void;
  termError: string | null;
  termOutput: ShellExecResult | null;
}

export function WorkspaceInspectorDrawer(props: WorkspaceInspectorDrawerProps) {
  const {
    t,
    isZh,
    inspectorTab,
    onTabChange,
    execPlane,
    workspaceRoot,
    onWorkspaceRootChange,
    fileFilter,
    onFileFilterChange,
    onRefreshFiles,
    filesError,
    filteredFiles,
    selectedFile,
    onOpenFile,
    diffStaged,
    onSetDiffStaged,
    onRefreshDiff,
    gitContext,
    diffError,
    diffResult,
    termCmd,
    onTermCmdChange,
    termRunning,
    onRunCommand,
    termError,
    termOutput,
  } = props;

  return (
    <aside
      className="flex w-96 shrink-0 flex-col border-l"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div
        className="flex h-12 shrink-0 items-center gap-1 border-b px-2.5"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        {(
          [
            { id: 'files', label: t('workspace.tab.files'), icon: FolderOpen },
            { id: 'diff', label: t('workspace.tab.diff'), icon: GitCompare },
            { id: 'terminal', label: t('workspace.tab.terminal'), icon: Terminal },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = inspectorTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium whitespace-nowrap ${
                active ? '' : 'mo-hover'
              }`}
              style={{
                backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                borderColor: active
                  ? 'var(--mo-composer-border-focus)'
                  : 'var(--mo-border-default)',
                color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
        <div className="flex items-center gap-1.5">
          <span
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[10px] font-medium"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-composer-bg)',
              color: 'var(--mo-fg-secondary)',
            }}
            title={
              execPlane === 'local'
                ? 'Local Rust Engine (:8082)'
                : 'Remote Java Backend'
            }
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor:
                  execPlane === 'local'
                    ? 'var(--mo-fg-secondary)'
                    : 'var(--mo-fg-muted)',
              }}
            />
            <span>
              {execPlane === 'local'
                ? isZh
                  ? '本地 Rust'
                  : 'Local Rust'
                : isZh
                  ? '远程后端'
                  : 'Remote'}
            </span>
          </span>
          <input
            value={workspaceRoot}
            onChange={(e) => onWorkspaceRootChange(e.target.value)}
            placeholder={t('workspace.filesRootPlaceholder')}
            className="h-7 min-w-0 flex-1 rounded-lg border px-2.5 font-mono text-[11px] outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          />
          <button
            type="button"
            onClick={() => {
              if (inspectorTab === 'files') onRefreshFiles();
              if (inspectorTab === 'diff') onRefreshDiff();
            }}
            className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border"
            style={{ borderColor: 'var(--mo-border-default)' }}
            aria-label={t('common.refresh')}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        {inspectorTab === 'files' && (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <input
              value={fileFilter}
              onChange={(e) => onFileFilterChange(e.target.value)}
              placeholder={t('workspace.filesFilterPlaceholder')}
              className="rounded-lg border px-2.5 py-1 text-xs"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
              }}
            />
            {filesError && (
              <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-400">
                {filesError}
              </div>
            )}
            <div
              className="max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {filteredFiles.map((f) => (
                <button
                  key={f.relativePath}
                  type="button"
                  onClick={() => onOpenFile(f.relativePath)}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px]"
                  style={{
                    color:
                      selectedFile?.relativePath === f.relativePath
                        ? 'var(--mo-fg-primary)'
                        : 'var(--mo-fg-secondary)',
                  }}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <FileCode2 className="h-3 w-3 shrink-0 opacity-70" />
                    <span className="truncate">{f.relativePath}</span>
                  </span>
                  <span
                    className="ml-2 shrink-0 text-[10px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    {f.sizeBytes}B
                  </span>
                </button>
              ))}
            </div>
            <div
              className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {selectedFile ? (
                <>
                  <div
                    className="mb-2 flex items-center justify-between border-b pb-1 text-[10px]"
                    style={{
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-muted)',
                    }}
                  >
                    <span>{selectedFile.relativePath}</span>
                    <span>
                      {selectedFile.sizeBytes} bytes{' '}
                      {selectedFile.truncated ? '(truncated)' : ''}
                    </span>
                  </div>
                  <pre className="whitespace-pre-wrap break-words leading-5">
                    {selectedFile.content}
                  </pre>
                </>
              ) : (
                <div
                  className="py-6 text-center text-xs"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  {t('workspace.selectFileHint')}
                </div>
              )}
            </div>
          </div>
        )}

        {inspectorTab === 'diff' && (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            {diffError && (
              <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-400">
                {diffError}
              </div>
            )}
            <div className="flex items-center justify-between text-xs">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                <GitBranch
                  className="h-3.5 w-3.5"
                  style={{ color: 'var(--mo-fg-secondary)' }}
                />
                <span>{gitContext?.branch ?? 'main'}</span>
                <span style={{ color: 'var(--mo-fg-muted)' }}>
                  ({gitContext?.headCommit?.slice(0, 7) ?? 'HEAD'})
                </span>
              </div>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onSetDiffStaged(false)}
                  className="cursor-pointer rounded border px-2 py-0.5 text-[11px]"
                  style={{
                    borderColor: !diffStaged
                      ? 'var(--mo-composer-border-focus)'
                      : 'var(--mo-border-default)',
                  }}
                >
                  {t('workspace.diffUnstaged')}
                </button>
                <button
                  type="button"
                  onClick={() => onSetDiffStaged(true)}
                  className="cursor-pointer rounded border px-2 py-0.5 text-[11px]"
                  style={{
                    borderColor: diffStaged
                      ? 'var(--mo-composer-border-focus)'
                      : 'var(--mo-border-default)',
                  }}
                >
                  {t('workspace.diffStaged')}
                </button>
              </div>
            </div>
            <div
              className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {diffResult?.diffText ? (
                diffResult.diffText.split(/\r?\n/).map((line, idx) => {
                  const color = line.startsWith('+')
                    ? '#4ade80'
                    : line.startsWith('-')
                      ? '#f87171'
                      : line.startsWith('@@')
                        ? '#38bdf8'
                        : 'var(--mo-fg-primary)';
                  return (
                    <div key={idx} style={{ color }}>
                      {line}
                    </div>
                  );
                })
              ) : (
                <div
                  className="py-6 text-center text-xs"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  {t('workspace.diffClean')}
                </div>
              )}
            </div>
          </div>
        )}

        {inspectorTab === 'terminal' && (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap gap-1">
              {['git status -s', 'pwd', 'ls -la'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onRunCommand(preset)}
                  className="cursor-pointer rounded border px-2 py-0.5 font-mono text-[10px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <input
                value={termCmd}
                onChange={(e) => onTermCmdChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onRunCommand()}
                placeholder={t('workspace.terminalPlaceholder')}
                className="flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-xs"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
              />
              <button
                type="button"
                disabled={termRunning}
                onClick={() => onRunCommand()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                style={{
                  backgroundColor: 'var(--mo-send-bg)',
                  color: 'var(--mo-send-fg)',
                }}
              >
                <Play className="h-3.5 w-3.5" />
                {t('workspace.terminalRun')}
              </button>
            </div>
            {termError && (
              <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-400">
                {termError}
              </div>
            )}
            {termOutput?.blocked && (
              <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>
                  {t('workspace.terminalBlocked')}: {termOutput.blockedReason}
                </span>
              </div>
            )}
            <div
              className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 font-mono text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
              }}
            >
              {termOutput ? (
                <>
                  <div
                    className="mb-2 flex items-center justify-between text-[10px]"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <span>exit {termOutput.exitCode}</span>
                    <span>{termOutput.durationMs}ms</span>
                  </div>
                  {termOutput.stdout && (
                    <pre className="whitespace-pre-wrap text-emerald-500">
                      {termOutput.stdout}
                    </pre>
                  )}
                  {termOutput.stderr && (
                    <pre className="mt-1 whitespace-pre-wrap text-red-500">
                      {termOutput.stderr}
                    </pre>
                  )}
                </>
              ) : (
                <div
                  className="py-6 text-center text-xs"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  $ _
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
