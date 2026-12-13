import { ArrowUpRight, MessageSquare } from 'lucide-react';
import { UiModal } from '../../components/ui';
import { useI18n } from '../../i18n';
import type { ModelDescriptor } from './types';

export interface ProviderSessionSummary {
  id: string;
  title: string;
  harnessKind: string;
  modelId: string | null;
  status: string;
  updatedAt: number;
  inboxSection: string;
}

export interface ProviderMatchTarget {
  key: string;
  kind: 'personal' | 'builtin' | 'custom' | 'shared';
  title: string;
  customId?: string;
  models: ModelDescriptor[];
}

export function matchSessionsForProvider(
  entry: ProviderMatchTarget,
  sessions: ProviderSessionSummary[],
): ProviderSessionSummary[] {
  const nonArchived = sessions.filter((s) => s.inboxSection !== 'archived');
  if (entry.kind === 'personal') {
    return nonArchived;
  }

  const keyLow = entry.key.toLowerCase();
  const titleLow = entry.title.toLowerCase();
  const customIdLow = (entry.customId ?? '').toLowerCase();
  const modelIds = new Set(entry.models.map((m) => m.id.toLowerCase()));

  return nonArchived.filter((s) => {
    const mid = (s.modelId ?? '').trim().toLowerCase();
    if (mid && mid !== 'auto' && mid !== 'none') {
      if (customIdLow && mid.includes(customIdLow)) return true;
      if (mid.includes(keyLow) || (titleLow && mid.includes(titleLow))) return true;
      if (modelIds.has(mid)) return true;
      for (const knownId of modelIds) {
        if (knownId.length >= 4 && (mid.includes(knownId) || knownId.includes(mid))) {
          return true;
        }
      }
      return false;
    }

    const harness = (s.harnessKind ?? '').toLowerCase();
    if (keyLow === 'anthropic' && harness.includes('claude')) return true;
    if (keyLow === 'openai' && harness.includes('codex')) return true;
    if (keyLow === 'ollama' && harness.includes('ollama')) return true;
    if (keyLow === 'magpie' && harness.includes('magpie')) return true;
    return false;
  });
}

function formatRelTime(ts: number, isZh: boolean): string {
  if (!ts || ts <= 0) return isZh ? '刚刚' : 'just now';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return isZh ? '刚刚' : 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return isZh ? `${min} 分钟前` : `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return isZh ? `${hr} 小时前` : `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return isZh ? `${day} 天前` : `${day}d ago`;
}

export function ProviderTasksModal({
  open,
  onClose,
  providerTitle,
  sessions,
  onOpenSession,
}: {
  open: boolean;
  onClose: () => void;
  providerTitle: string;
  sessions: ProviderSessionSummary[];
  onOpenSession?: (sessionId: string) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  return (
    <UiModal
      open={open}
      onClose={onClose}
      size="md"
      title={t('models.tasksInUseTitle').replace('{provider}', providerTitle)}
      subtitle={t('models.tasksInUseSubtitle').replace('{count}', String(sessions.length))}
    >
      {sessions.length === 0 ? (
        <div
          className="rounded-xl border px-4 py-6 text-center text-xs"
          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
        >
          {t('models.noTasksInUse')}
        </div>
      ) : (
        <div className="space-y-1.5">
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                onClose();
                onOpenSession?.(s.id);
              }}
              className="mo-hover flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <MessageSquare className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    {s.title || (isZh ? '未命名任务' : 'Untitled Task')}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    <span
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                      style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          s.inboxSection === 'working' ? 'bg-emerald-500' : 'bg-blue-500'
                        }`}
                      />
                      {s.modelId || s.harnessKind}
                    </span>
                    <span>·</span>
                    <span>{formatRelTime(s.updatedAt, isZh)}</span>
                  </div>
                </div>
              </div>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
            </button>
          ))}
        </div>
      )}
    </UiModal>
  );
}
