import { useState, type ComponentType } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  Pin,
  PinOff,
  RotateCcw,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { UiButton, UiModal } from './ui';
import {
  reorderSidebarNavIds,
  resetSidebarNavPrefs,
  toggleHiddenNavId,
  togglePinnedNavId,
  writeSidebarNavPrefs,
  type CustomizableNavId,
  type SidebarNavPrefs,
} from './sidebarNavPrefs';

export interface SidebarNavCustomizeModalProps {
  open: boolean;
  prefs: SidebarNavPrefs;
  labels: Record<CustomizableNavId, string>;
  icons: Record<CustomizableNavId, ComponentType<{ className?: string }>>;
  onChange: (next: SidebarNavPrefs) => void;
  onClose: () => void;
}

export function SidebarNavCustomizeModal({
  open,
  prefs,
  labels,
  icons,
  onChange,
  onClose,
}: SidebarNavCustomizeModalProps) {
  const { t } = useI18n();
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  const commit = (next: SidebarNavPrefs) => {
    onChange(writeSidebarNavPrefs(next));
  };

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={t('sidebarNav.title')}
      size="md"
    >
      <div className="space-y-3">
        <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
          {t('sidebarNav.subtitle')}
        </p>

        <div className="space-y-1">
          {prefs.order.map((id, idx) => {
            const Icon = icons[id];
            const pinned = prefs.pinnedIds.includes(id);
            const hidden = prefs.hiddenIds.includes(id);
            const isOver = overIdx === idx && dragIdx !== null && dragIdx !== idx;
            return (
              <div
                key={id}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOverIdx(idx);
                }}
                onDragLeave={() => setOverIdx((cur) => (cur === idx ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIdx !== null && dragIdx !== idx) {
                    commit({ ...prefs, order: reorderSidebarNavIds(prefs.order, dragIdx, idx) });
                  }
                  setDragIdx(null);
                  setOverIdx(null);
                }}
                onDragEnd={() => {
                  setDragIdx(null);
                  setOverIdx(null);
                }}
                data-testid={`sidebar-nav-row-${id}`}
                className="flex items-center justify-between gap-2 rounded-xl border px-2 py-1.5 transition-colors"
                style={{
                  backgroundColor: hidden ? 'transparent' : 'var(--mo-bg-canvas)',
                  borderColor: isOver ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  opacity: hidden ? 0.55 : 1,
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <GripVertical
                    className="h-3.5 w-3.5 shrink-0 cursor-grab opacity-50"
                    aria-hidden="true"
                  />
                  <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  <span
                    className="truncate text-xs font-medium"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    {labels[id]}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() =>
                      commit({ ...prefs, order: reorderSidebarNavIds(prefs.order, idx, idx - 1) })
                    }
                    className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md disabled:cursor-not-allowed disabled:opacity-30"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    title={t('sidebarNav.moveUp')}
                    aria-label={t('sidebarNav.moveUp')}
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === prefs.order.length - 1}
                    onClick={() =>
                      commit({ ...prefs, order: reorderSidebarNavIds(prefs.order, idx, idx + 1) })
                    }
                    className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md disabled:cursor-not-allowed disabled:opacity-30"
                    style={{ color: 'var(--mo-fg-muted)' }}
                    title={t('sidebarNav.moveDown')}
                    aria-label={t('sidebarNav.moveDown')}
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => commit(togglePinnedNavId(prefs, id))}
                    className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md"
                    style={{
                      color: pinned ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                      backgroundColor: pinned ? 'var(--mo-bg-elevated)' : 'transparent',
                    }}
                    title={pinned ? t('sidebarNav.unpin') : t('sidebarNav.pin')}
                    aria-label={pinned ? t('sidebarNav.unpin') : t('sidebarNav.pin')}
                  >
                    {pinned ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3 opacity-60" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => commit(toggleHiddenNavId(prefs, id))}
                    className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md"
                    style={{ color: hidden ? '#ef4444' : 'var(--mo-fg-muted)' }}
                    title={hidden ? t('sidebarNav.show') : t('sidebarNav.hide')}
                    aria-label={hidden ? t('sidebarNav.show') : t('sidebarNav.hide')}
                  >
                    {hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div
          className="flex items-center justify-between gap-2 border-t pt-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <UiButton
            variant="ghost"
            size="sm"
            onClick={() => onChange(resetSidebarNavPrefs())}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t('sidebarNav.reset')}</span>
          </UiButton>
          <UiButton variant="primary" size="sm" onClick={onClose}>
            {t('sidebarNav.done')}
          </UiButton>
        </div>
      </div>
    </UiModal>
  );
}
