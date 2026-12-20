import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, Search, X } from 'lucide-react';
import { useI18n } from '../i18n';

export type ShortcutGroupId = 'navigation' | 'composer' | 'workspace';

export interface ShortcutDefinition {
  id: string;
  group: ShortcutGroupId;
  labelKey: string;
  keys: string[];
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  { id: 'cmd-palette', group: 'navigation', labelKey: 'shortcuts.item.commandPalette', keys: ['Mod', 'K'] },
  { id: 'new-task', group: 'navigation', labelKey: 'shortcuts.item.newTask', keys: ['Mod', 'N'] },
  { id: 'toggle-sidebar', group: 'navigation', labelKey: 'shortcuts.item.toggleSidebar', keys: ['Mod', 'B'] },
  { id: 'open-shortcuts', group: 'navigation', labelKey: 'shortcuts.item.openShortcuts', keys: ['Mod', '/'] },
  { id: 'send-message', group: 'composer', labelKey: 'shortcuts.item.sendMessage', keys: ['Enter'] },
  { id: 'newline', group: 'composer', labelKey: 'shortcuts.item.newline', keys: ['Shift', 'Enter'] },
  { id: 'paste-rich', group: 'composer', labelKey: 'shortcuts.item.pasteRich', keys: ['Mod', 'V'] },
  { id: 'palettes', group: 'composer', labelKey: 'shortcuts.item.palettes', keys: ['@', '/'] },
  { id: 'stop-stream', group: 'composer', labelKey: 'shortcuts.item.stopStream', keys: ['Esc'] },
  { id: 'find-in-chat', group: 'workspace', labelKey: 'shortcuts.item.findInChat', keys: ['Mod', 'F'] },
  { id: 'toggle-inspector', group: 'workspace', labelKey: 'shortcuts.item.toggleInspector', keys: ['Mod', '\\'] },
];

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const plat = `${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
  return plat.includes('mac');
}

export function formatShortcutKey(key: string, mac: boolean): string {
  if (key === 'Mod') return mac ? '⌘' : 'Ctrl';
  if (key === 'Shift') return mac ? '⇧' : 'Shift';
  return key;
}

export function filterShortcutDefinitions(
  query: string,
  items: ShortcutDefinition[],
  resolveLabel: (def: ShortcutDefinition) => string,
  mac = false,
): ShortcutDefinition[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => {
    const label = resolveLabel(item).toLowerCase();
    const keyText = item.keys.map((k) => formatShortcutKey(k, mac).toLowerCase()).join(' ');
    const rawKeys = item.keys.join(' ').toLowerCase();
    return label.includes(q) || keyText.includes(q) || rawKeys.includes(q) || item.id.includes(q);
  });
}

const GROUP_ORDER: ShortcutGroupId[] = ['navigation', 'composer', 'workspace'];

export function ShortcutCheatSheetModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mac = useMemo(() => isMacPlatform(), []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setTimeout(() => inputRef.current?.focus(), 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const sections = useMemo(() => {
    const filtered = filterShortcutDefinitions(
      query,
      SHORTCUT_DEFINITIONS,
      (def) => t(def.labelKey),
      mac,
    );
    return GROUP_ORDER.map((group) => ({
      group,
      title: t(`shortcuts.group.${group}`),
      items: filtered.filter((item) => item.group === group),
    })).filter((s) => s.items.length > 0);
  }, [query, t, mac]);

  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('shortcuts.title')}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="mo-popover-panel flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-primary)',
        }}
      >
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Keyboard className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{t('shortcuts.title')}</div>
              <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                {t('shortcuts.subtitle')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b px-4 py-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
          <div
            className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('shortcuts.searchPlaceholder')}
              className="w-full bg-transparent text-xs outline-none"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {sections.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('shortcuts.empty')}
            </div>
          ) : (
            sections.map((section) => (
              <div key={section.group} className="space-y-1.5">
                <div
                  className="text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  {section.title}
                </div>
                <div
                  className="divide-y rounded-xl border"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  {section.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <span>{t(item.labelKey)}</span>
                      <div className="flex shrink-0 items-center gap-1">
                        {item.keys.map((key, kIdx) => (
                          <span key={`${item.id}-${kIdx}`} className="inline-flex items-center gap-1">
                            {kIdx > 0 && item.id === 'palettes' && (
                              <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                /
                              </span>
                            )}
                            <kbd
                              className="inline-flex min-w-[22px] items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium"
                              style={{
                                backgroundColor: 'var(--mo-bg-surface)',
                                borderColor: 'var(--mo-border-default)',
                                color: 'var(--mo-fg-secondary)',
                              }}
                            >
                              {formatShortcutKey(key, mac)}
                            </kbd>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
