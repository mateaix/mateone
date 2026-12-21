import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Folder,
  FolderOpen,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { compactParentHint } from './directoryBrowseAdapter';
import { filterWorkspaceRoots, getRecentWorkspaceRoots } from './ProjectFolderDialog';
import {
  getFavoriteWorkspaceRoots,
  mergePinnedAndRecentRoots,
} from './workspaceProjectsStore';

export interface AddExtraDirSubpanelProps {
  workspaceRoot: string;
  extraDirs: string[];
  onBack: () => void;
  onSelectDir: (dirPath: string) => void;
  onBrowseMore: () => void;
}

export function AddExtraDirSubpanel({
  workspaceRoot,
  extraDirs,
  onBack,
  onSelectDir,
  onBrowseMore,
}: AddExtraDirSubpanelProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pending, setPending] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const allCandidates = useMemo(() => {
    const favorites = getFavoriteWorkspaceRoots();
    const recents = getRecentWorkspaceRoots();
    return mergePinnedAndRecentRoots(favorites, recents, [workspaceRoot, ...extraDirs]);
  }, [workspaceRoot, extraDirs]);

  const showSearch = allCandidates.length >= 5;

  const filtered = useMemo(
    () => filterWorkspaceRoots(allCandidates, query),
    [allCandidates, query],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filtered.length]);

  useEffect(() => {
    if (showSearch) {
      requestAnimationFrame(() => searchRef.current?.focus());
    }
  }, [showSearch]);

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-candidate-idx="${activeIndex}"]`);
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      (el as HTMLElement).scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const handlePick = (dirPath: string) => {
    if (pending) return;
    setPending(true);
    try {
      onSelectDir(dirPath);
    } finally {
      setPending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filtered.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[activeIndex];
      if (target) handlePick(target.path);
      return;
    }
    if (e.key === 'Backspace' && !query) {
      e.preventDefault();
      onBack();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onBack();
    }
  };

  return (
    <div
      data-testid="add-extra-dir-subpanel"
      onKeyDown={handleKeyDown}
      onWheel={(e) => e.stopPropagation()}
      tabIndex={showSearch ? undefined : -1}
      className="space-y-2 outline-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-1">
        <button
          type="button"
          data-testid="add-extra-dir-back"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onBack}
          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] font-medium"
          style={{ color: 'var(--mo-fg-secondary)' }}
        >
          <ArrowLeft className="h-3 w-3 shrink-0" />
          <span>{t('wsQuick.back')}</span>
        </button>
        <span
          className="truncate text-[11px] font-semibold"
          style={{ color: 'var(--mo-fg-primary)' }}
        >
          {t('wsQuick.addExtraDirTitle')}
        </span>
        <span className="w-8 shrink-0" aria-hidden="true" />
      </div>

      {/* Writable-scope hint */}
      <p
        className="rounded-lg border px-2 py-1 text-[10.5px] leading-snug"
        style={{
          backgroundColor: 'var(--mo-bg-canvas)',
          borderColor: 'var(--mo-border-default)',
          color: 'var(--mo-fg-muted)',
        }}
      >
        {t('wsQuick.writableScopeHint')}
      </p>

      {/* Adaptive search box (shown when >= 5 candidates) */}
      {showSearch && (
        <div
          className="flex items-center gap-1.5 rounded-lg border px-2 py-1"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <Search className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('wsQuick.searchDirsPlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: 'var(--mo-fg-primary)' }}
          />
          {query && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setQuery('')}
              className="mo-hover cursor-pointer rounded p-0.5"
              style={{ color: 'var(--mo-fg-muted)' }}
              aria-label={t('common.cancel')}
            >
              <X className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      )}

      {/* Candidate list */}
      <div
        ref={listRef}
        className="max-h-[180px] space-y-0.5 overflow-y-auto overscroll-contain"
        onWheel={(e) => e.stopPropagation()}
      >
        {filtered.length === 0 ? (
          <div className="py-4 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('wsQuick.noCandidates')}
          </div>
        ) : (
          filtered.map((item, idx) => {
            const active = idx === activeIndex;
            const hint = compactParentHint(item.path);
            return (
              <button
                key={item.path}
                type="button"
                data-candidate-idx={idx}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handlePick(item.path)}
                disabled={pending}
                className="mo-hover flex min-h-[36px] w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-left"
                style={{
                  backgroundColor: active ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: 'var(--mo-fg-primary)',
                }}
                title={item.path}
              >
                {item.pinned ? (
                  <Star
                    className="h-3 w-3 shrink-0 fill-current"
                    style={{ color: 'var(--mo-accent-primary)' }}
                  />
                ) : (
                  <Folder
                    className="h-3 w-3 shrink-0 opacity-75"
                    style={{ color: 'var(--mo-fg-secondary)' }}
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-medium">{item.name}</span>
                  {hint && (
                    <span
                      className="block truncate font-mono text-[9.5px]"
                      style={{ color: 'var(--mo-fg-muted)' }}
                    >
                      {hint}
                    </span>
                  )}
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Browse more folders */}
      <div
        className="border-t pt-1.5"
        style={{ borderColor: 'var(--mo-border-default)' }}
      >
        <button
          type="button"
          data-testid="add-extra-dir-browse-more"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onBrowseMore}
          className="mo-hover flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium"
          style={{
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span>{t('wsQuick.browseMoreFolders')}</span>
        </button>
      </div>
    </div>
  );
}
