import {
  CheckCircle2,
  FileDiff,
  FolderGit2,
  GitBranchPlus,
  GitMerge,
  Laptop,
  Play,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { RichAnswerCard } from '../../components/RichAnswerCard';
import { UiInput, UiStatusBadge } from '../../components/ui';
import type { OrcaWorkerView } from './orcaTypes';

export interface OrcaWorkerCardProps {
  worker: OrcaWorkerView;
  isZh?: boolean;
  liveStream?: { buffer: string; toolsCount: number; engine: string };
  taskDraft: string;
  reportDraft: string;
  onTaskDraftChange: (val: string) => void;
  onReportDraftChange: (val: string) => void;
  onRunWorker: () => void;
  onStopWorker: () => void;
  onSubmitManualReport: () => void;
  onIsolateWorktree: () => void;
  onInspectDiff: () => void;
  onMergeWorktree: () => void;
  onAcknowledge: () => void;
  onRemoveWorker: () => void;
}

export function OrcaWorkerCard({
  worker: w,
  liveStream,
  taskDraft,
  reportDraft,
  onTaskDraftChange,
  onReportDraftChange,
  onRunWorker,
  onStopWorker,
  onSubmitManualReport,
  onIsolateWorktree,
  onInspectDiff,
  onMergeWorktree,
  onAcknowledge,
  onRemoveWorker,
}: OrcaWorkerCardProps) {
  const { t } = useI18n();
  const effectiveStatus = liveStream ? 'running' : w.status;
  const statusActive =
    effectiveStatus === 'running' || effectiveStatus === 'done' || effectiveStatus === 'waiting';

  return (
    <div
      data-testid={`orca-worker-card-${w.id}`}
      className="space-y-2.5 rounded-2xl border p-3.5 transition-colors"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: w.needsAttention ? 'var(--mo-composer-border-focus)' : 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="truncate text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {w.name}
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-medium"
            style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
          >
            {w.role}
          </span>
          <span
            className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium"
            style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-primary)' }}
          >
            {w.harnessKind}
          </span>
          <span
            className="rounded-full border px-2 py-0.5 font-mono text-[10px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
          >
            {w.permissionMode || 'default'}
          </span>
          {w.hostDeviceId && (
            <span
              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <Laptop className="h-2.5 w-2.5" />
              {w.hostDeviceId}
            </span>
          )}
          {w.worktreePath && (
            <span
              className="inline-flex max-w-[220px] items-center gap-1 truncate font-mono text-[10px]"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={w.worktreePath}
            >
              <FolderGit2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{w.worktreePath.split('/').slice(-2).join('/')}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!w.worktreePath ? (
            <button
              type="button"
              onClick={onIsolateWorktree}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              title={t('orca.worker.worktreeTitle')}
            >
              <GitBranchPlus className="h-3 w-3" />
              <span>{t('orca.worker.worktreeBtn')}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onInspectDiff}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <FileDiff className="h-3 w-3" />
                <span>{t('orca.worker.diffBtn')}</span>
              </button>
              <button
                type="button"
                onClick={onMergeWorktree}
                title={t('orca.worker.mergeTitle')}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              >
                <GitMerge className="h-3 w-3" />
                <span>{t('orca.mergeCleanup')}</span>
              </button>
            </>
          )}

          <UiStatusBadge active={statusActive} label={effectiveStatus.toUpperCase()} />

          {w.needsAttention && (
            <button
              type="button"
              onClick={onAcknowledge}
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[10px] font-medium transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <CheckCircle2 className="h-3 w-3" />
              <span>{t('orca.worker.ackBtn')}</span>
            </button>
          )}

          {liveStream && (
            <button
              type="button"
              onClick={onStopWorker}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10px] font-medium text-red-500"
              style={{ borderColor: 'rgba(239, 68, 68, 0.35)' }}
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>{t('orca.worker.stopBtn')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRemoveWorker}
            className="cursor-pointer rounded-md p-1 text-[var(--mo-fg-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
            aria-label={`Remove ${w.name}`}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {w.assignedTask && (
        <div
          className="rounded-lg border px-2.5 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <span className="font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('orca.worker.assigned')}
          </span>
          {w.assignedTask}
        </div>
      )}

      {liveStream && (
        <div
          className="rounded-xl border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <div
            className="mb-1 flex items-center justify-between text-[10px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <span className="animate-pulse font-medium">
              {liveStream.engine} · {t('orca.worker.runningLive')}
            </span>
            {liveStream.toolsCount > 0 && (
              <span className="font-mono">{liveStream.toolsCount} tools</span>
            )}
          </div>
          {liveStream.buffer && <RichAnswerCard content={liveStream.buffer} isStreaming />}
        </div>
      )}

      {w.lastReportText && !liveStream && (
        <div
          className="max-h-56 overflow-y-auto rounded-xl border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <RichAnswerCard content={w.lastReportText} />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <UiInput
          value={taskDraft}
          onChange={(e) => onTaskDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && taskDraft.trim()) {
              e.preventDefault();
              onRunWorker();
            }
          }}
          placeholder={t('orca.worker.dispatchPlaceholder', {
            name: w.name,
            harness: w.harnessKind,
          })}
          className="h-8 min-w-[200px] flex-1"
        />
        <button
          type="button"
          disabled={Boolean(liveStream) || !taskDraft.trim()}
          onClick={onRunWorker}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium disabled:opacity-45"
          style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
        >
          <Play className="h-3 w-3" />
          <span>{t('orca.worker.runBtn')}</span>
        </button>
        <div className="flex items-center gap-1">
          <UiInput
            value={reportDraft}
            onChange={(e) => onReportDraftChange(e.target.value)}
            placeholder={t('orca.worker.manualNotePlaceholder')}
            className="h-8 w-36"
          />
          <button
            type="button"
            onClick={onSubmitManualReport}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px]"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            title={t('orca.worker.submitReportTitle')}
          >
            <Send className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
