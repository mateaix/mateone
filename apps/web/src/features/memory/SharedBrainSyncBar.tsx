import { useState } from 'react';
import { Building2, CloudDownload, RefreshCw } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { memoryApi } from '../../lib/localMemoryStore';
import { useI18n } from '../../i18n';

interface RemoteSharedMemory {
  id: string;
  scopeId: string;
  category: string;
  title: string;
  content: string;
  tags: string[];
  importance: number;
  pinned: boolean;
}

export function SharedBrainSyncBar({
  orgCount,
  onSynced,
}: {
  orgCount: number;
  onSynced: (message: string) => void;
}) {
  const { t } = useI18n();
  const [syncing, setSyncing] = useState(false);

  const handlePullOrgKnowledge = async () => {
    setSyncing(true);
    try {
      const remoteItems = await apiRequest<RemoteSharedMemory[]>('/api/v1/enterprise/shared-memories');
      const res = await memoryApi.syncOrgMemories(remoteItems);
      onSynced(
        t('memory.orgSyncDone', {
          imported: res.imported,
          skipped: res.skippedExisting,
          total: res.totalOrg,
        }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onSynced(t('memory.orgSyncFailed', { message: msg }));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div
      data-testid="shared-brain-bar"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <Building2 className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-accent-primary)' }} />
        <span className="font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
          {t('memory.orgBrainTitle')}
        </span>
        <span
          className="rounded-full px-2 py-0.5 text-[10px] font-medium"
          style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
        >
          {t('memory.orgBrainCount', { count: orgCount })}
        </span>
        <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('memory.orgBrainDesc')}
        </span>
      </div>

      <button
        type="button"
        data-testid="memory-sync-org-btn"
        disabled={syncing}
        onClick={() => void handlePullOrgKnowledge()}
        className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium disabled:opacity-50"
        style={{
          backgroundColor: 'var(--mo-composer-bg)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        {syncing ? (
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <CloudDownload className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
        )}
        <span>{syncing ? t('memory.orgSyncingBtn') : t('memory.orgSyncBtn')}</span>
      </button>
    </div>
  );
}
