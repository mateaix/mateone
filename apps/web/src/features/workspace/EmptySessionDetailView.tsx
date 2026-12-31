import type { ReactNode } from 'react';
import {
  AlertTriangle,
  Clock,
  Cpu,
  FolderOpen,
  Layers,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  SquarePen,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { AgentSession } from './workspaceTypes';

export type WorkspacePaneMode =
  | 'welcome'
  | 'loading-session'
  | 'session-error'
  | 'empty-session'
  | 'stream';

export function resolveWorkspacePaneMode(params: {
  selectedId: string | null;
  loadedSessionId: string | null;
  persistedMessageCount: number;
  hasActiveTurnOrCard: boolean;
  loading: boolean;
  loadError: string | null;
}): WorkspacePaneMode {
  if (params.hasActiveTurnOrCard || params.persistedMessageCount > 0) {
    return 'stream';
  }
  if (!params.selectedId) {
    return 'welcome';
  }
  if (params.loadError) {
    return 'session-error';
  }
  if (params.loading || params.loadedSessionId !== params.selectedId) {
    return 'loading-session';
  }
  return 'empty-session';
}

export interface EmptySessionDetailViewProps {
  mode: 'loading-session' | 'session-error' | 'empty-session';
  session?: AgentSession | null;
  error?: string | null;
  deleting?: boolean;
  composerNode: ReactNode;
  errorBannerNode?: ReactNode;
  onRetry: () => void;
  onPrefillTitle: (title: string) => void;
  onDeleteSession: () => void;
  onNewChat: () => void;
}

function formatSessionTimestamp(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '—';
  }
}

export function EmptySessionDetailView({
  mode,
  session,
  error,
  deleting = false,
  composerNode,
  errorBannerNode,
  onRetry,
  onPrefillTitle,
  onDeleteSession,
  onNewChat,
}: EmptySessionDetailViewProps) {
  const { t } = useI18n();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 py-8">
        {mode === 'loading-session' && (
          <div
            data-testid="session-detail-loading"
            className="flex flex-col items-center gap-3 text-center"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <Loader2 className="h-5 w-5 animate-spin opacity-80" />
            <span className="text-[13px]">{t('ws.emptySession.loading')}</span>
          </div>
        )}

        {mode === 'session-error' && (
          <div
            data-testid="session-detail-error"
            className="w-full max-w-lg rounded-2xl border p-6 shadow-sm"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-tone-danger-border)',
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: 'var(--mo-tone-danger-bg)',
                  borderColor: 'var(--mo-tone-danger-border)',
                  color: 'var(--mo-tone-danger-fg)',
                }}
              >
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <h3
                  className="text-[14px] font-semibold"
                  style={{ color: 'var(--mo-fg-primary)' }}
                >
                  {t('ws.emptySession.loadErrorTitle')}
                </h3>
                {error && (
                  <p
                    className="break-words font-mono text-[12px] leading-relaxed"
                    style={{ color: 'var(--mo-fg-secondary)' }}
                  >
                    {error}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t('stream.retryBtn')}</span>
              </button>
              <button
                type="button"
                onClick={onNewChat}
                className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium"
                style={{
                  backgroundColor: 'transparent',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                <span>{t('ws.emptySession.newChatBtn')}</span>
              </button>
            </div>
          </div>
        )}

        {mode === 'empty-session' && session && (
          <div
            data-testid="empty-session-detail"
            className="w-full max-w-xl rounded-2xl border p-6 shadow-sm"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-tone-warning-bg)',
                  borderColor: 'var(--mo-tone-warning-border)',
                  color: 'var(--mo-tone-warning-fg)',
                }}
              >
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>{t('ws.emptySession.badge')}</span>
              </span>
              {session.source && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10.5px]"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <Layers className="h-3 w-3 opacity-70" />
                  <span>{session.source}</span>
                </span>
              )}
            </div>

            <h3
              className="mt-3 select-text break-words text-[15px] font-semibold leading-snug"
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              {session.title}
            </h3>

            <p
              className="mt-2 text-[12.5px] leading-relaxed"
              style={{ color: 'var(--mo-fg-secondary)' }}
            >
              {t('ws.emptySession.desc')}
            </p>

            <div
              className="mt-4 grid grid-cols-1 gap-2 rounded-xl border p-3 text-[11.5px] sm:grid-cols-2"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Cpu className="h-3.5 w-3.5 shrink-0 opacity-70" style={{ color: 'var(--mo-fg-muted)' }} />
                <span className="shrink-0" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('ws.emptySession.metaEngine')}
                </span>
                <span className="truncate font-mono" style={{ color: 'var(--mo-fg-primary)' }}>
                  {session.harnessKind || '—'}
                </span>
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="h-3.5 w-3.5 shrink-0 opacity-70" style={{ color: 'var(--mo-fg-muted)' }} />
                <span className="shrink-0" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('ws.emptySession.metaUpdated')}
                </span>
                <span className="truncate tabular-nums" style={{ color: 'var(--mo-fg-primary)' }}>
                  {formatSessionTimestamp(session.updatedAt || session.createdAt)}
                </span>
              </div>
              {session.workingDir && (
                <div className="flex items-center gap-2 min-w-0 sm:col-span-2">
                  <FolderOpen
                    className="h-3.5 w-3.5 shrink-0 opacity-70"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  />
                  <span className="shrink-0" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('ws.emptySession.metaWorkdir')}
                  </span>
                  <span className="truncate font-mono" style={{ color: 'var(--mo-fg-primary)' }}>
                    {session.workingDir}
                  </span>
                </div>
              )}
              {session.source && (
                <div className="flex items-center gap-2 min-w-0 sm:col-span-2">
                  <Layers
                    className="h-3.5 w-3.5 shrink-0 opacity-70"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  />
                  <span className="shrink-0" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('ws.emptySession.metaSource')}
                  </span>
                  <span className="truncate font-mono" style={{ color: 'var(--mo-fg-primary)' }}>
                    {session.source}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onPrefillTitle(session.title.trim())}
                className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <SquarePen className="h-3.5 w-3.5" />
                <span>{t('ws.emptySession.prefillBtn')}</span>
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={onDeleteSession}
                className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--mo-tone-danger-bg)',
                  borderColor: 'var(--mo-tone-danger-border)',
                  color: 'var(--mo-tone-danger-fg)',
                }}
              >
                {deleting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                <span>
                  {deleting ? t('ws.emptySession.deletingBtn') : t('ws.emptySession.deleteBtn')}
                </span>
              </button>
              <button
                type="button"
                onClick={onNewChat}
                className="mo-hover inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium"
                style={{
                  backgroundColor: 'transparent',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                <span>{t('ws.emptySession.newChatBtn')}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="shrink-0 px-4 pb-4 pt-1">
        <div className="mx-auto w-full max-w-3xl space-y-2">
          {errorBannerNode}
          {composerNode}
        </div>
      </div>
    </div>
  );
}
