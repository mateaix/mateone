import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderInput,
  Pencil,
  Play,
  Plus,
  Search,
  Server,
  Trash2,
  Unplug,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { HostConnectionStatus, SshHostAsset } from './sshTypes';

export interface SshHostSidebarProps {
  hosts: SshHostAsset[];
  activeHostId: string | null;
  onSelectConnect: (host: SshHostAsset, loopback?: boolean) => void;
  onDisconnect: (hostId: string) => void;
  onAddHost: () => void;
  onEditHost: (host: SshHostAsset) => void;
  onDeleteHost: (hostId: string) => void;
  onOpenImport: () => void;
  onOpenLocalPreview: () => void;
}

function statusDotClass(status: HostConnectionStatus): string {
  switch (status) {
    case 'connected':
      return 'bg-emerald-500 animate-pulse';
    case 'connecting':
    case 'reconnecting':
      return 'bg-amber-400 animate-pulse';
    case 'error':
      return 'bg-red-500';
    default:
      return 'bg-zinc-400/60';
  }
}

export function SshHostSidebar({
  hosts,
  activeHostId,
  onSelectConnect,
  onDisconnect,
  onAddHost,
  onEditHost,
  onDeleteHost,
  onOpenImport,
  onOpenLocalPreview,
}: SshHostSidebarProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const handleDeleteClick = (hostId: string) => {
    if (confirmDeleteId === hostId) {
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
      setConfirmDeleteId(null);
      onDeleteHost(hostId);
      return;
    }
    setConfirmDeleteId(hostId);
    if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    confirmTimerRef.current = window.setTimeout(() => {
      setConfirmDeleteId((cur) => (cur === hostId ? null : cur));
    }, 4000);
  };

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = hosts.filter((h) => {
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        h.hostname.toLowerCase().includes(q) ||
        h.group.toLowerCase().includes(q) ||
        h.tags.some((tg) => tg.toLowerCase().includes(q))
      );
    });
    const map = new Map<string, SshHostAsset[]>();
    for (const h of filtered) {
      const g = h.group || 'Default';
      const arr = map.get(g) ?? [];
      arr.push(h);
      map.set(g, arr);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [hosts, query]);

  const handleQuickEnter = () => {
    const first = grouped[0]?.[1]?.[0];
    if (first) onSelectConnect(first, false);
  };

  return (
    <aside
      data-testid="ssh-host-sidebar"
      className="flex max-h-[210px] min-h-0 w-full shrink-0 flex-col border-b md:h-full md:max-h-none md:w-[228px] md:border-b-0 md:border-r lg:w-[256px]"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="space-y-2 border-b p-3" style={{ borderColor: 'var(--mo-border-default)' }}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('ssh.hosts.title')} ({hosts.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="ssh-import-btn"
              onClick={onOpenImport}
              title={t('ssh.hosts.import')}
              className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <FolderInput className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="ssh-add-host-btn"
              onClick={onAddHost}
              title={t('ssh.hosts.add')}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div
          className="flex h-8 items-center gap-2 rounded-full border px-3"
          style={{
            backgroundColor: 'var(--mo-composer-bg)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleQuickEnter();
            }}
            placeholder={t('ssh.hosts.search')}
            className="w-full min-w-0 bg-transparent text-xs outline-none"
            style={{ color: 'var(--mo-fg-primary)' }}
          />
        </div>

        <button
          type="button"
          data-testid="ssh-local-preview-btn"
          onClick={onOpenLocalPreview}
          className="mo-hover flex h-7 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border text-[11px] font-medium"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundColor: 'var(--mo-composer-bg)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <Play className="h-3 w-3 text-emerald-500" />
          <span>{t('ssh.tabs.newLocal')}</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
        {grouped.length === 0 ? (
          <div className="px-2 py-8 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('ssh.hosts.empty')}
          </div>
        ) : (
          grouped.map(([group, items]) => {
            const isClosed = Boolean(collapsed[group]);
            return (
              <div key={group} className="space-y-1">
                <button
                  type="button"
                  onClick={() => setCollapsed((p) => ({ ...p, [group]: !p[group] }))}
                  className="flex w-full cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  {isClosed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  <span className="truncate">{group}</span>
                  <span className="opacity-60">({items.length})</span>
                </button>
                {!isClosed &&
                  items.map((h) => {
                    const active = h.id === activeHostId;
                    return (
                      <div
                        key={h.id}
                        className={`group rounded-xl border px-2.5 py-2 transition-colors ${
                          active ? 'shadow-2xs' : 'mo-hover border-transparent'
                        }`}
                        style={{
                          backgroundColor: active ? 'var(--mo-composer-bg)' : 'transparent',
                          borderColor: active ? 'var(--mo-border-default)' : 'transparent',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectConnect(h, false)}
                          className="flex w-full cursor-pointer items-start gap-2 text-left"
                        >
                          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${statusDotClass(h.status)}`} />
                          <span className="min-w-0 flex-1">
                            <span
                              className="block truncate text-xs font-medium"
                              style={{ color: 'var(--mo-fg-primary)' }}
                            >
                              {h.name}
                            </span>
                            <span
                              className="block truncate font-mono text-[10.5px]"
                              style={{ color: 'var(--mo-fg-muted)' }}
                            >
                              {h.username}@{h.hostname}:{h.port}
                            </span>
                            {h.status === 'error' && h.lastError && (
                              <span
                                className="mt-0.5 block truncate text-[10px] text-red-500"
                                title={h.lastError}
                              >
                                {h.lastError}
                              </span>
                            )}
                            {h.notes.trim() && (
                              <span
                                className="mt-0.5 block truncate text-[10px] opacity-80"
                                style={{ color: 'var(--mo-fg-secondary)' }}
                              >
                                {h.notes.trim()}
                              </span>
                            )}
                          </span>
                        </button>
                        <div className="mt-1.5 flex items-center justify-end gap-1 opacity-70 transition-opacity group-hover:opacity-100">
                          {h.status === 'connected' ? (
                            <button
                              type="button"
                              onClick={() => onDisconnect(h.id)}
                              title={t('ssh.hosts.disconnect')}
                              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded"
                              style={{ color: 'var(--mo-fg-secondary)' }}
                            >
                              <Unplug className="h-3 w-3" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSelectConnect(h, true)}
                              title={t('ssh.hosts.preview')}
                              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded"
                              style={{ color: 'var(--mo-fg-secondary)' }}
                            >
                              <Server className="h-3 w-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditHost(h)}
                            title={t('ssh.hosts.edit')}
                            className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded"
                            style={{ color: 'var(--mo-fg-secondary)' }}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            data-testid="ssh-host-delete-btn"
                            onClick={() => handleDeleteClick(h.id)}
                            title={confirmDeleteId === h.id ? t('ssh.hosts.confirmDelete') : t('ssh.hosts.delete')}
                            aria-label={confirmDeleteId === h.id ? t('ssh.hosts.confirmDelete') : t('ssh.hosts.delete')}
                            className={`inline-flex h-6 cursor-pointer items-center justify-center rounded px-1.5 text-[10px] font-medium ${
                              confirmDeleteId === h.id
                                ? 'bg-red-600 text-white'
                                : 'w-6 px-0 text-red-500/80 hover:bg-red-500/10'
                            }`}
                          >
                            {confirmDeleteId === h.id ? (
                              <span>{t('ssh.hosts.confirmDelete')}</span>
                            ) : (
                              <Trash2 className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
