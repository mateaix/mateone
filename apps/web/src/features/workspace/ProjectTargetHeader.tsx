import { Cloud, FolderOpen, History, Laptop, Loader2, MonitorSmartphone, Server } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { BrowseTargetOption } from './remoteBrowseAdapters';

export interface ProjectTargetHeaderProps {
  targets: BrowseTargetOption[];
  selectedTargetId: string;
  onSelectTarget: (targetId: string) => void;
  activeTab: 'browse' | 'existing';
  onSelectTab: (tab: 'browse' | 'existing') => void;
  existingCount: number;
  loadingTargets?: boolean;
}

export function ProjectTargetHeader({
  targets,
  selectedTargetId,
  onSelectTarget,
  activeTab,
  onSelectTab,
  existingCount,
  loadingTargets = false,
}: ProjectTargetHeaderProps) {
  const { t } = useI18n();

  const renderIcon = (kind: BrowseTargetOption['kind']) => {
    switch (kind) {
      case 'server':
        return <Server className="h-3 w-3 shrink-0" />;
      case 'cloud':
        return <Cloud className="h-3 w-3 shrink-0" />;
      case 'device':
        return <MonitorSmartphone className="h-3 w-3 shrink-0" />;
      default:
        return <Laptop className="h-3 w-3 shrink-0" />;
    }
  };

  const showTargetBar = targets.length > 1;
  const showTabBar = targets.length > 1 || existingCount > 0;

  if (!showTargetBar && !showTabBar) return null;

  return (
    <div
      className={`flex flex-wrap items-center gap-2 border-b pb-2.5 ${
        showTargetBar ? 'justify-between' : 'justify-end'
      }`}
      style={{ borderColor: 'var(--mo-border-default)' }}
    >
      {/* Target machine / device pills (only shown when remote targets exist) */}
      {showTargetBar && (
        <div
          className="flex flex-wrap items-center gap-1"
          data-testid="project-picker-targets"
        >
          {targets.map((target) => {
            const active = target.id === selectedTargetId;
            const displayLabel =
              target.kind === 'local' ? t('projectPicker.targetLocal') : target.label;
            return (
              <button
                key={target.id}
                type="button"
                data-testid={`project-picker-target-${target.id}`}
                onClick={() => onSelectTarget(target.id)}
                className="mo-hover inline-flex min-h-[30px] cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--mo-bg-elevated)' : 'var(--mo-bg-surface)',
                  borderColor: active
                    ? 'var(--mo-composer-border-focus)'
                    : 'var(--mo-border-default)',
                  color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
                }}
                title={target.subtitle || displayLabel}
              >
                {renderIcon(target.kind)}
                <span className="max-w-[140px] truncate">{displayLabel}</span>
                {target.kind !== 'local' && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: target.online
                        ? 'var(--mo-status-success, #16a34a)'
                        : 'var(--mo-fg-muted)',
                    }}
                    title={target.online ? displayLabel : t('projectPicker.targetOffline')}
                  />
                )}
              </button>
            );
          })}
          {loadingTargets && (
            <Loader2
              className="ml-1 h-3 w-3 animate-spin"
              style={{ color: 'var(--mo-fg-muted)' }}
            />
          )}
        </div>
      )}

      {/* Dual tabs: Browse / Existing Projects */}
      <div
        className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border p-0.5"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
        }}
        role="tablist"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'browse'}
          data-testid="project-picker-tab-browse"
          onClick={() => onSelectTab('browse')}
          className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
          style={{
            backgroundColor: activeTab === 'browse' ? 'var(--mo-bg-elevated)' : 'transparent',
            color: activeTab === 'browse' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
          }}
        >
          <FolderOpen className="h-3 w-3 shrink-0" />
          <span>{t('projectPicker.tabBrowse')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'existing'}
          data-testid="project-picker-tab-existing"
          onClick={() => onSelectTab('existing')}
          className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
          style={{
            backgroundColor: activeTab === 'existing' ? 'var(--mo-bg-elevated)' : 'transparent',
            color: activeTab === 'existing' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)',
          }}
        >
          <History className="h-3 w-3 shrink-0" />
          <span>{t('projectPicker.tabExisting')}</span>
          {existingCount > 0 && (
            <span
              className="ml-0.5 rounded-full px-1.5 py-px font-mono text-[9.5px] leading-none"
              style={{
                backgroundColor: 'var(--mo-pill-bg)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              {existingCount}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
