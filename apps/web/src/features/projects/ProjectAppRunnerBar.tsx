import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Loader2,
  Play,
  ScrollText,
  Square,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { openWorkspaceFileNative } from '../../lib/localRuntime';
import { isPureChatRoot } from '../workspace/directoryBrowseAdapter';
import {
  fetchProjectRuntimeStatus,
  installToolchain,
  startProjectRuntime,
  stopProjectRuntime,
  type ProjectRuntimeStatusDto,
} from './projectsApi';

export function ProjectAppRunnerBar({
  rootPath,
  projectName,
  variant = 'card',
}: {
  rootPath: string;
  projectName?: string;
  variant?: 'card' | 'compact';
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<ProjectRuntimeStatusDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validRoot = rootPath.trim() && !isPureChatRoot(rootPath);

  const loadStatus = useCallback(async () => {
    if (!validRoot) {
      setStatus(null);
      return;
    }
    try {
      const next = await fetchProjectRuntimeStatus(rootPath);
      setStatus(next);
    } catch {
      // keep silent when runtime temporarily unreachable
    }
  }, [rootPath, validRoot]);

  useEffect(() => {
    setError(null);
    setShowLogs(false);
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!status?.running) return;
    const timer = window.setInterval(() => void loadStatus(), 4000);
    return () => window.clearInterval(timer);
  }, [status?.running, loadStatus]);

  if (!validRoot || !status || status.profile.kind === 'none') {
    return null;
  }

  const { profile } = status;
  const labelName = projectName || rootPath.split('/').filter(Boolean).pop() || '';
  const isCompact = variant === 'compact';

  const handleStart = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await startProjectRuntime(rootPath);
      setStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await stopProjectRuntime(rootPath);
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenNative = async () => {
    if (!profile.entryFile) return;
    setError(null);
    try {
      await openWorkspaceFileNative(rootPath, profile.entryFile, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInstallRuntime = async () => {
    if (!profile.runtimeRequired || installing) return;
    setInstalling(true);
    setError(null);
    try {
      const res = await installToolchain(profile.runtimeRequired);
      if (!res.ok) {
        setError(res.error || t('toolchains.installFailed', { name: profile.runtimeRequired }));
      }
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      data-testid="project-app-runner-bar"
      className={isCompact ? 'space-y-1.5 rounded-lg border px-2.5 py-2' : 'space-y-2 rounded-2xl border px-4 py-3'}
      style={{
        backgroundColor: status.running ? 'rgba(16, 185, 129, 0.06)' : 'var(--mo-bg-surface)',
        borderColor: status.running ? 'rgba(16, 185, 129, 0.30)' : 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${status.running ? 'bg-emerald-500' : ''}`}
            style={status.running ? undefined : { backgroundColor: 'var(--mo-fg-muted)', opacity: 0.45 }}
          />
          <div className="min-w-0">
            <div
              className={`truncate font-semibold ${isCompact ? 'text-[11px]' : 'text-xs'}`}
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              {status.running
                ? t('projectRunner.runningTitle', { name: labelName })
                : profile.kind === 'native'
                  ? t('projectRunner.nativeTitle', { app: profile.label })
                  : t('projectRunner.stoppedTitle', { name: labelName })}
            </div>
            {!isCompact && (
              <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {status.running && status.url
                  ? status.url
                  : profile.kind === 'native'
                    ? (profile.entryFile ?? '')
                    : t('projectRunner.noTerminalHint')}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {!profile.runtimeAvailable && profile.runtimeRequired ? (
            <>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>{t('projectRunner.missingRuntime', { name: profile.runtimeRequired })}</span>
              </span>
              <button
                type="button"
                data-testid="project-runner-install-btn"
                disabled={installing}
                onClick={() => void handleInstallRuntime()}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                {installing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3 shrink-0" />}
                <span>{t('toolchains.install')}</span>
              </button>
            </>
          ) : profile.kind === 'native' ? (
            <button
              type="button"
              data-testid="project-runner-native-btn"
              onClick={() => void handleOpenNative()}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <ExternalLink className="h-3 w-3 shrink-0" />
              <span>{t('projectRunner.openNative', { app: profile.label })}</span>
            </button>
          ) : status.running ? (
            <>
              {status.url && (
                <a
                  href={status.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="project-runner-open-btn"
                  className="inline-flex h-7 items-center gap-1 rounded-full px-3 text-[11px] font-semibold transition-opacity hover:opacity-90"
                  style={{ backgroundColor: '#10b981', color: '#ffffff' }}
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span>{t('projectRunner.openWeb')}</span>
                </a>
              )}
              {status.managed && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowLogs((v) => !v)}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    <ScrollText className="h-3 w-3 shrink-0" />
                    <span>{t('projectRunner.logs')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="project-runner-stop-btn"
                    disabled={busy}
                    onClick={() => void handleStop()}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium disabled:opacity-50"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Square className="h-3 w-3 shrink-0" />}
                    <span>{t('projectRunner.stop')}</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <button
              type="button"
              data-testid="project-runner-start-btn"
              disabled={busy}
              onClick={() => void handleStart()}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 shrink-0" />}
              <span>{t('projectRunner.start')}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-500 dark:text-red-400">
          {error}
        </div>
      )}

      {showLogs && status.logs.length > 0 && (
        <pre
          className="max-h-40 overflow-auto rounded-lg border p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {status.logs.slice(-60).join('\n')}
        </pre>
      )}
    </div>
  );
}
