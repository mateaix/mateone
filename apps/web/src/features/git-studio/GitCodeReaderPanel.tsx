import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Crosshair,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  History,
  ListTree,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  RefreshCw,
  Save,
  Search,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiContextMenu, UiProcessLoader, type UiContextMenuItem } from '../../components/ui';
import {
  computeMarkdownTableColumnLayout,
  extractTableGridFromChildren,
} from '../../components/markdownTableLayout';
import { copyTextToClipboard } from '../../lib/clipboard';
import { isTauriDesktop } from '../../lib/connection';
import { openPathInEditor, revealPathInFileManager } from '../../lib/localRuntime';
import {
  applyTabCloseAction,
  buildCodeSelectionChatPrompt,
  computeCodeContentMinWidthPx,
  evictInactiveTabPayloads,
  extractPathBasename,
  formatPathWithLine,
  joinWorkspacePath,
  type CodeSelectionAiAction,
  type TabCloseMode,
} from './gitStudioContextHelpers';
import {
  extractCodeSymbols,
  findMatchesInLines,
  symbolKindBadge,
} from './codeOutline';
import {
  fetchCodeBlame,
  fetchCodeFile,
  fetchProjectDir,
  fetchProjectFileIndex,
  isAbortError,
  saveCodeFile,
  searchProjectCode,
  statusBadgeColor,
  type BlameLine,
  type CodeFileResponse,
  type CodeSnippetPayload,
  type DirEntryItem,
  type SearchMatchItem,
} from './gitStudioApi';
import {
  CodeGlobalSearchModal,
  groupMatchesByFile,
  splitMatchSpan,
  type GlobalSearchMode,
} from './CodeGlobalSearchModal';
import {
  CodeSelectionPopover,
  type ActiveCodeTextSelection,
} from './CodeSelectionPopover';
import { SplitResizer, readStoredSplitSize } from './SplitResizer';
import { highlightCodeLine, inferLanguageFromPath } from './syntaxHighlight';
import { gpuTransformStyle, useVirtualRows } from './useVirtualRows';

interface OpenTab {
  path: string;
  data: CodeFileResponse | null;
  loading: boolean;
  error: string | null;
  dirty: boolean;
  draft: string;
  blame: BlameLine[] | null;
  blameLoading: boolean;
  blameError: string | null;
  isVirtual?: boolean;
  suggestedPath?: string;
  lastAccessedAt?: number;
}

export interface GitCodeReaderPanelProps {
  rootPath: string;
  refreshRevision?: number;
  isActive?: boolean;
  onRepoMutated?: () => Promise<void> | void;
  initialFilePath?: string | null;
  initialExtraPaths?: string[];
  initialOpenNonce?: number;
  initialLine?: number | null;
  initialSnippet?: CodeSnippetPayload | null;
  initialPreviewMarkdown?: boolean;
  onOpenFileHistory: (path: string) => void;
  onJumpToCommit: (oid: string, filePath?: string) => void;
  onSendToChat?: (prompt: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const CODE_ROW_HEIGHT = 20;
const READER_TREE_WIDTH_KEY = 'mateone.gitStudio.readerTreeWidth';

function isMarkdownPath(path?: string | null): boolean {
  if (!path) return false;
  const lower = path.toLowerCase();
  return (
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    lower.endsWith('.mdx') ||
    lower.endsWith('.mdown') ||
    lower.endsWith('.mkd')
  );
}

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function findCodeLineFromNode(node: Node | null): number | null {
  if (!node) return null;
  const el =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;
  const row = el?.closest?.('[data-code-line]');
  if (!row) return null;
  const raw = row.getAttribute('data-code-line');
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function renderLineWithFindMatches(
  rawLine: string,
  lineMatches: Array<{ column: number; length: number; isActive: boolean }>,
  codeLang: string | undefined,
): React.ReactNode {
  if (lineMatches.length === 0) {
    const html = highlightCodeLine(rawLine, codeLang);
    return (
      <span
        className="px-3 whitespace-pre"
        style={{ color: 'var(--mo-fg-primary)' }}
        dangerouslySetInnerHTML={{ __html: html || ' ' }}
      />
    );
  }
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < lineMatches.length; i += 1) {
    const m = lineMatches[i];
    if (m.column < cursor) continue;
    if (m.column > cursor) {
      parts.push(<span key={`t-${i}`}>{rawLine.slice(cursor, m.column)}</span>);
    }
    parts.push(
      <mark
        key={`m-${i}`}
        style={{
          backgroundColor: m.isActive ? 'rgba(245, 158, 11, 0.55)' : 'rgba(250, 204, 21, 0.30)',
          color: 'var(--mo-fg-primary)',
          borderRadius: '2px',
        }}
      >
        {rawLine.slice(m.column, m.column + m.length)}
      </mark>,
    );
    cursor = m.column + m.length;
  }
  if (cursor < rawLine.length) {
    parts.push(<span key="tail">{rawLine.slice(cursor)}</span>);
  }
  return (
    <span className="px-3 whitespace-pre" style={{ color: 'var(--mo-fg-primary)' }}>
      {parts.length > 0 ? parts : escapeHtml(rawLine) || ' '}
    </span>
  );
}

function formatShortDate(unixSec: number): string {
  if (!Number.isFinite(unixSec) || unixSec <= 0) return '';
  const d = new Date(unixSec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${da}`;
}

function blameHeatColor(unixSec: number, minTs: number, maxTs: number): string {
  if (!Number.isFinite(unixSec) || unixSec <= 0) return '#f59e0b';
  if (maxTs <= minTs) return '#10b981';
  const ratio = Math.max(0, Math.min(1, (unixSec - minTs) / (maxTs - minTs)));
  if (ratio > 0.78) return '#10b981'; // very recent
  if (ratio > 0.45) return '#3b82f6'; // moderate
  if (ratio > 0.2) return '#8b5cf6'; // older
  return '#64748b'; // legacy
}

export function GitCodeReaderPanel({
  rootPath,
  refreshRevision,
  isActive = true,
  onRepoMutated,
  initialFilePath,
  initialExtraPaths,
  initialOpenNonce,
  initialLine,
  initialSnippet,
  initialPreviewMarkdown,
  onOpenFileHistory,
  onJumpToCommit,
  onSendToChat,
  onNotify,
}: GitCodeReaderPanelProps) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  const [sidebarTab, setSidebarTab] = useState<'tree' | 'search'>('tree');
  const [treeWidth, setTreeWidth] = useState(() => readStoredSplitSize(READER_TREE_WIDTH_KEY, 260, 170, 480));
  // Zed-style lazy directory cache: relDir -> DirEntryItem[] ("" = repo root)
  const [dirCache, setDirCache] = useState<Map<string, DirEntryItem[]>>(() => new Map());
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());
  const [treeFilter, setTreeFilter] = useState('');

  // Server-side filtered file path results (keeps 49k+ repos instant on main thread)
  const [filteredIndexPaths, setFilteredIndexPaths] = useState<string[]>([]);
  const [filterLoading, setFilterLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [isRegex, setIsRegex] = useState(false);
  const [searchIncludeGlob, setSearchIncludeGlob] = useState('');
  const [collapsedSearchFiles, setCollapsedSearchFiles] = useState<Set<string>>(() => new Set());
  const [searchMatches, setSearchMatches] = useState<SearchMatchItem[]>([]);
  const [searchTruncated, setSearchTruncated] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearchMode, setGlobalSearchMode] = useState<GlobalSearchMode>('all');
  const [globalSearchSeed, setGlobalSearchSeed] = useState('');
  const lastShiftTapRef = useRef<{ ts: number; clean: boolean }>({ ts: 0, clean: false });

  // In-file Find (⌘F) state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findActiveIdx, setFindActiveIdx] = useState(0);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  // Symbol Outline (⌘⇧O) state
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [outlineQuery, setOutlineQuery] = useState('');

  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; path: string } | null>(null);
  const [treeContextMenu, setTreeContextMenu] = useState<{
    x: number;
    y: number;
    path: string;
    isDir: boolean;
    line?: number;
  } | null>(null);
  const [codeContextMenu, setCodeContextMenu] = useState<{
    x: number;
    y: number;
    line: number;
    selectedText: string;
  } | null>(null);

  const openTabContextMenu = useCallback((x: number, y: number, path: string) => {
    setTreeContextMenu(null);
    setCodeContextMenu(null);
    setTabContextMenu({ x, y, path });
  }, []);

  const openTreeContextMenu = useCallback(
    (x: number, y: number, path: string, isDir: boolean, line?: number) => {
      setTabContextMenu(null);
      setCodeContextMenu(null);
      setTreeContextMenu({ x, y, path, isDir, line });
    },
    [],
  );

  const openCodeContextMenu = useCallback((x: number, y: number, line: number, selectedText: string) => {
    setTabContextMenu(null);
    setTreeContextMenu(null);
    setCodeContextMenu({ x, y, line, selectedText });
  }, []);
  const [snippetSavePath, setSnippetSavePath] = useState('');
  // Default OFF for instant clean code opening (zero unexplained username column).
  const [showBlame, setShowBlame] = useState(false);
  const [editing, setEditing] = useState(false);
  const [markdownPreview, setMarkdownPreview] = useState(() =>
    Boolean(initialPreviewMarkdown && isMarkdownPath(initialFilePath)),
  );
  const [saving, setSaving] = useState(false);
  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  const [selStart, setSelStart] = useState<number | null>(null);
  const [selEnd, setSelEnd] = useState<number | null>(null);
  const [textSelection, setTextSelection] = useState<ActiveCodeTextSelection | null>(null);
  const [selectionAskOpen, setSelectionAskOpen] = useState(false);
  const readerPaneRef = useRef<HTMLDivElement | null>(null);
  const [selectedBlame, setSelectedBlame] = useState<{ line: BlameLine; top: number } | null>(null);

  const loadDirectory = useCallback(
    async (relDir: string, signal?: AbortSignal) => {
      if (!rootPath) return;
      setLoadingDirs((prev) => {
        const next = new Set(prev);
        next.add(relDir);
        return next;
      });
      try {
        const res = await fetchProjectDir(rootPath, relDir, signal);
        if (signal?.aborted) return;
        setDirCache((prev) => {
          const next = new Map(prev);
          next.set(relDir, res.entries);
          return next;
        });
      } catch (err) {
        if (!signal?.aborted && !isAbortError(err)) {
          onNotify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        if (!signal?.aborted) {
          setLoadingDirs((prev) => {
            const next = new Set(prev);
            next.delete(relDir);
            return next;
          });
        }
      }
    },
    [rootPath, onNotify],
  );

  // Reset state and load root directory only on repo switch (<5ms).
  useEffect(() => {
    const ctrl = new AbortController();
    setTabs([]);
    setActivePath(null);
    setDirCache(new Map());
    setExpandedDirs(new Set());
    setLoadingDirs(new Set());
    setFilteredIndexPaths([]);
    setSelectedBlame(null);
    setGlobalSearchOpen(false);
    setShowBlame(false);
    setTabContextMenu(null);
    setTreeContextMenu(null);
    setCodeContextMenu(null);
    void loadDirectory('', ctrl.signal);
    return () => ctrl.abort();
  }, [loadDirectory]);

  // Server-side filtered filename search (debounced 120ms, abortable).
  useEffect(() => {
    const q = treeFilter.trim();
    if (!q || !rootPath) {
      setFilteredIndexPaths([]);
      setFilterLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setFilterLoading(true);
    const timer = window.setTimeout(() => {
      fetchProjectFileIndex(rootPath, { q, limit: 120, signal: ctrl.signal })
        .then((res) => {
          if (!ctrl.signal.aborted) setFilteredIndexPaths(res.files);
        })
        .catch((err) => {
          if (!ctrl.signal.aborted && !isAbortError(err)) {
            onNotify(err instanceof Error ? err.message : String(err), true);
          }
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setFilterLoading(false);
        });
    }, 120);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [rootPath, treeFilter, onNotify]);

  const loadBlameForTab = useCallback(
    async (path: string) => {
      if (!rootPath) return;
      setTabs((prev) =>
        prev.map((tb) =>
          tb.path === path ? { ...tb, blameLoading: true, blameError: null } : tb,
        ),
      );
      try {
        const res = await fetchCodeBlame(rootPath, path);
        setTabs((prev) =>
          prev.map((tb) =>
            tb.path === path
              ? {
                  ...tb,
                  blame: res.blame,
                  blameLoading: false,
                  blameError: res.blameError ?? null,
                }
              : tb,
          ),
        );
      } catch (err) {
        if (!isAbortError(err)) {
          const msg = err instanceof Error ? err.message : String(err);
          setTabs((prev) =>
            prev.map((tb) =>
              tb.path === path ? { ...tb, blameLoading: false, blameError: msg } : tb,
            ),
          );
        }
      }
    },
    [rootPath],
  );

  const openVirtualSnippet = useCallback(
    (snippet: CodeSnippetPayload, targetLine?: number | null) => {
      const virtualKey = snippet.suggestedPath
        ? `snippet:${snippet.suggestedPath}`
        : `snippet:${snippet.language || 'code'}-${snippet.code.length}`;
      const lineCount = snippet.code ? snippet.code.replace(/\r\n/g, '\n').split('\n').length : 0;
      const virtualData: CodeFileResponse = {
        rootPath: rootPath || '.',
        path: snippet.suggestedPath || snippet.title || `${snippet.language || 'code'}.txt`,
        sizeBytes: new TextEncoder().encode(snippet.code).length,
        lineCount,
        binary: false,
        truncated: false,
        readonly: false,
        content: snippet.code,
        language: snippet.language || inferLanguageFromPath(snippet.suggestedPath),
        blame: [],
      };
      setActivePath(virtualKey);
      setSnippetSavePath(snippet.suggestedPath || '');
      setEditing(false);
      setSelectedBlame(null);
      setSelStart(null);
      setSelEnd(null);
      setHighlightLine(targetLine ?? null);
      setTabs((prev) => {
        const exists = prev.find((tb) => tb.path === virtualKey);
        if (exists) {
          return prev.map((tb) =>
            tb.path === virtualKey
              ? { ...tb, data: virtualData, draft: snippet.code, loading: false, error: null }
              : tb,
          );
        }
        return [
          ...prev,
          {
            path: virtualKey,
            data: virtualData,
            loading: false,
            error: null,
            dirty: false,
            draft: snippet.code,
            blame: [],
            blameLoading: false,
            blameError: null,
            isVirtual: true,
            suggestedPath: snippet.suggestedPath,
          },
        ];
      });
    },
    [rootPath],
  );

  const openFile = useCallback(
    async (path: string, targetLine?: number, fallbackSnippet?: CodeSnippetPayload | null) => {
      setActivePath(path);
      setEditing(false);
      setSelectedBlame(null);
      setSelStart(null);
      setSelEnd(null);
      setHighlightLine(targetLine ?? null);

      const now = Date.now();
      setTabs((prev) => {
        const exists = prev.find((tb) => tb.path === path);
        if (exists) {
          return prev.map((tb) => (tb.path === path ? { ...tb, lastAccessedAt: now } : tb));
        }
        return [
          ...prev,
          {
            path,
            data: null,
            loading: true,
            error: null,
            dirty: false,
            draft: '',
            blame: null,
            blameLoading: false,
            blameError: null,
            lastAccessedAt: now,
          },
        ];
      });

      try {
        // Always fetch code WITHOUT blame first for <5ms instant opening!
        const data = await fetchCodeFile(rootPath, path, false);
        setTabs((prev) => {
          const updated = prev.map((tb) =>
            tb.path === path
              ? {
                  ...tb,
                  data,
                  loading: false,
                  error: null,
                  draft: tb.dirty ? tb.draft : data.content,
                  lastAccessedAt: Date.now(),
                }
              : tb,
          );
          return evictInactiveTabPayloads(updated, path);
        });
        if (showBlame && !data.binary) {
          void loadBlameForTab(path);
        }
      } catch (err) {
        if (!isAbortError(err)) {
          if (fallbackSnippet) {
            // File not yet on disk: seamlessly replace loading tab with virtual snippet
            setTabs((prev) => prev.filter((tb) => tb.path !== path));
            openVirtualSnippet(
              { ...fallbackSnippet, suggestedPath: fallbackSnippet.suggestedPath || path },
              targetLine,
            );
            return;
          }
          const msg = err instanceof Error ? err.message : String(err);
          setTabs((prev) =>
            prev.map((tb) => (tb.path === path ? { ...tb, loading: false, error: msg } : tb)),
          );
        }
      }
    },
    [rootPath, showBlame, loadBlameForTab, openVirtualSnippet],
  );

  const dirCacheRef = useRef(dirCache);
  dirCacheRef.current = dirCache;

  const expandAncestorsForFile = useCallback(
    (relPath: string) => {
      const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const parts = normalized.split('/').filter(Boolean);
      if (parts.length <= 1) return;
      const ancestors: string[] = [];
      for (let i = 1; i < parts.length; i += 1) {
        ancestors.push(parts.slice(0, i).join('/'));
      }
      setExpandedDirs((prev) => {
        const next = new Set(prev);
        for (const dir of ancestors) next.add(dir);
        return next;
      });
      for (const dir of ancestors) {
        if (!dirCacheRef.current.has(dir)) {
          void loadDirectory(dir);
        }
      }
    },
    [loadDirectory],
  );

  useEffect(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    const extras = initialExtraPaths ?? [];
    for (const p of [...extras, ...(initialFilePath ? [initialFilePath] : [])]) {
      const trimmed = p?.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        ordered.push(trimmed);
      }
    }

    if (ordered.length > 0) {
      const primary = initialFilePath?.trim() || ordered[0];
      for (const p of ordered) {
        if (p !== primary) {
          void openFile(p);
        }
      }
      expandAncestorsForFile(primary);
      if (initialPreviewMarkdown && isMarkdownPath(primary)) {
        setEditing(false);
        setMarkdownPreview(true);
      }
      if (rootPath && rootPath !== '.') {
        void openFile(primary, initialLine ?? undefined, initialSnippet);
      } else if (initialSnippet) {
        openVirtualSnippet(initialSnippet, initialLine);
      } else {
        void openFile(primary, initialLine ?? undefined);
      }
    } else if (initialSnippet) {
      openVirtualSnippet(initialSnippet, initialLine);
    }
  }, [
    initialFilePath,
    initialExtraPaths,
    initialOpenNonce,
    initialLine,
    initialSnippet,
    initialPreviewMarkdown,
    rootPath,
    openFile,
    openVirtualSnippet,
    expandAncestorsForFile,
  ]);

  const activeTab = useMemo(
    () => tabs.find((tb) => tb.path === activePath) ?? null,
    [tabs, activePath],
  );

  useEffect(() => {
    if (activeTab && (!isMarkdownPath(activeTab.path) || editing)) {
      setMarkdownPreview(false);
    }
  }, [activeTab, editing]);

  const toggleBlame = useCallback(() => {
    const next = !showBlame;
    setShowBlame(next);
    setSelectedBlame(null);
    if (next && activeTab?.data && !activeTab.data.binary && activeTab.blame === null && !activeTab.blameLoading) {
      void loadBlameForTab(activeTab.path);
    }
  }, [showBlame, activeTab, loadBlameForTab]);

  const handleSave = useCallback(async () => {
    if (!activeTab || !activeTab.data || activeTab.data.readonly || saving) return;
    if (activeTab.isVirtual) {
      const targetPath = snippetSavePath.trim().replace(/^\/+/, '');
      if (!targetPath) {
        onNotify(t('gitStudio.reader.saveToFileEmpty'), true);
        return;
      }
      setSaving(true);
      try {
        await saveCodeFile(rootPath, targetPath, activeTab.draft);
        onNotify(t('gitStudio.reader.saved', { path: targetPath }));
        const virtualKey = activeTab.path;
        setTabs((prev) => prev.filter((tb) => tb.path !== virtualKey));
        setDirCache(new Map());
        setFilteredIndexPaths([]);
        void loadDirectory('');
        await openFile(targetPath);
        void onRepoMutated?.();
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setSaving(false);
      }
      return;
    }
    setSaving(true);
    try {
      await saveCodeFile(rootPath, activeTab.path, activeTab.draft);
      setTabs((prev) =>
        prev.map((tb) =>
          tb.path === activeTab.path
            ? {
                ...tb,
                dirty: false,
                blame: null,
                data: tb.data ? { ...tb.data, content: tb.draft } : null,
              }
            : tb,
        ),
      );
      onNotify(t('gitStudio.reader.saved', { path: activeTab.path }));
      if (showBlame) {
        void loadBlameForTab(activeTab.path);
      }
      void onRepoMutated?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  }, [activeTab, rootPath, saving, onNotify, t, showBlame, loadBlameForTab, snippetSavePath, loadDirectory, openFile, onRepoMutated]);

  const openGlobalSearch = useCallback((mode: GlobalSearchMode, seed?: string) => {
    setGlobalSearchMode(mode);
    if (seed !== undefined) {
      setGlobalSearchSeed(seed);
    } else if (mode === 'text') {
      const sel = window.getSelection()?.toString().trim() ?? '';
      setGlobalSearchSeed(sel.length > 0 && sel.length <= 100 && !sel.includes('\n') ? sel : searchQuery);
    } else {
      setGlobalSearchSeed('');
    }
    setGlobalSearchOpen(true);
  }, [searchQuery]);

  // Keyboard shortcuts: Double-Shift (Search Everywhere), Cmd+P (Files), Cmd+Alt+O (Symbols), Cmd+Shift+F (Find in Files), Cmd+F, Cmd+Shift+O, Cmd+S, Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const now = Date.now();
          if (lastShiftTapRef.current.clean && now - lastShiftTapRef.current.ts <= 340) {
            lastShiftTapRef.current = { ts: 0, clean: false };
            e.preventDefault();
            openGlobalSearch('all');
            return;
          }
          lastShiftTapRef.current = { ts: now, clean: true };
        }
        return;
      }
      // Any non-Shift key invalidates a pending double-Shift tap (prevents misfiring when typing uppercase letters)
      lastShiftTapRef.current.clean = false;

      if (e.key === 'Escape') {
        if (globalSearchOpen) {
          setGlobalSearchOpen(false);
          return;
        }
        if (textSelection) {
          setSelectionAskOpen(false);
          setTextSelection(null);
          return;
        }
        if (outlineOpen) {
          setOutlineOpen(false);
          return;
        }
        if (findOpen) {
          setFindOpen(false);
          return;
        }
        if (selectedBlame) {
          setSelectedBlame(null);
          return;
        }
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'l' && !e.shiftKey && !e.altKey && textSelection && onSendToChat) {
        e.preventDefault();
        setSelectionAskOpen(true);
        return;
      }
      if (key === 'p' && !e.shiftKey) {
        e.preventDefault();
        openGlobalSearch('files', '');
      } else if (key === 'o' && e.altKey && !e.shiftKey) {
        e.preventDefault();
        openGlobalSearch('symbols', '');
      } else if (key === 'f' && e.shiftKey) {
        e.preventDefault();
        openGlobalSearch('text');
      } else if (key === 'f' && !e.shiftKey && activeTab?.data && !activeTab.data.binary) {
        e.preventDefault();
        setFindOpen(true);
        window.setTimeout(() => findInputRef.current?.focus(), 30);
      } else if (key === 'o' && e.shiftKey && activeTab?.data && !activeTab.data.binary) {
        e.preventDefault();
        setOutlineOpen((v) => !v);
        setOutlineQuery('');
      } else if (key === 's' && editing && activeTab?.dirty) {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, activeTab, handleSave, selectedBlame, findOpen, outlineOpen, globalSearchOpen, openGlobalSearch, textSelection, onSendToChat]);

  const handleTabCloseMode = useCallback(
    (targetPath: string, mode: TabCloseMode) => {
      const next = applyTabCloseAction(tabs, activePath, targetPath, mode);
      setTabs(next.tabs);
      if (next.activePath !== activePath) {
        setActivePath(next.activePath);
        setEditing(false);
        setSelectedBlame(null);
      }
      if (next.tabs.length === 0) {
        setEditing(false);
        setSelectedBlame(null);
      }
    },
    [tabs, activePath],
  );

  const closeTab = (path: string, e: React.MouseEvent) => {
    e.stopPropagation();
    handleTabCloseMode(path, 'close');
  };

  const tabContextMenuItems = useMemo<UiContextMenuItem[]>(() => {
    if (!tabContextMenu) return [];
    const targetPath = tabContextMenu.path;
    const idx = tabs.findIndex((tb) => tb.path === targetPath);
    const targetTab = idx >= 0 ? tabs[idx] : null;
    if (!targetTab) return [];
    const isVirtual = Boolean(targetTab.isVirtual);
    const absPath = joinWorkspacePath(rootPath, targetTab.path);
    const items: UiContextMenuItem[] = [
      {
        id: 'close',
        testId: 'code-tab-ctx-close',
        label: t('gitStudio.reader.ctxClose'),
        icon: <X className="h-3.5 w-3.5" />,
        onSelect: () => handleTabCloseMode(targetPath, 'close'),
      },
      {
        id: 'close-others',
        testId: 'code-tab-ctx-close-others',
        label: t('gitStudio.reader.ctxCloseOthers'),
        disabled: tabs.length <= 1,
        onSelect: () => handleTabCloseMode(targetPath, 'others'),
      },
      {
        id: 'close-left',
        testId: 'code-tab-ctx-close-left',
        label: t('gitStudio.reader.ctxCloseLeft'),
        icon: <ArrowLeftToLine className="h-3.5 w-3.5" />,
        disabled: idx <= 0,
        onSelect: () => handleTabCloseMode(targetPath, 'left'),
      },
      {
        id: 'close-right',
        testId: 'code-tab-ctx-close-right',
        label: t('gitStudio.reader.ctxCloseRight'),
        icon: <ArrowRightToLine className="h-3.5 w-3.5" />,
        disabled: idx < 0 || idx >= tabs.length - 1,
        onSelect: () => handleTabCloseMode(targetPath, 'right'),
      },
      {
        id: 'close-all',
        testId: 'code-tab-ctx-close-all',
        label: t('gitStudio.reader.ctxCloseAll'),
        icon: <XCircle className="h-3.5 w-3.5" />,
        onSelect: () => handleTabCloseMode(targetPath, 'all'),
      },
      { kind: 'divider', id: 'div-path' },
      {
        id: 'copy-rel',
        label: t('gitStudio.ctx.copyRelPath'),
        icon: <Copy className="h-3.5 w-3.5" />,
        disabled: isVirtual,
        onSelect: () => {
          void copyTextToClipboard(targetTab.path);
          onNotify(t('gitStudio.reader.copiedPath'));
        },
      },
      {
        id: 'copy-abs',
        label: t('gitStudio.ctx.copyAbsPath'),
        icon: <Copy className="h-3.5 w-3.5" />,
        disabled: isVirtual,
        onSelect: () => {
          void copyTextToClipboard(absPath);
          onNotify(t('gitStudio.ctx.copiedAbsPath'));
        },
      },
      {
        id: 'copy-name',
        label: t('gitStudio.ctx.copyName'),
        icon: <Copy className="h-3.5 w-3.5" />,
        disabled: isVirtual,
        onSelect: () => {
          void copyTextToClipboard(extractPathBasename(targetTab.path));
          onNotify(t('gitStudio.ctx.copiedName'));
        },
      },
      {
        id: 'history',
        label: t('gitStudio.reader.history'),
        icon: <History className="h-3.5 w-3.5" />,
        disabled: isVirtual,
        onSelect: () => onOpenFileHistory(targetTab.path),
      },
    ];
    if (onSendToChat && !isVirtual) {
      items.push({
        id: 'send-to-chat',
        label: t('gitStudio.ctx.sendToChat'),
        icon: <MessageSquarePlus className="h-3.5 w-3.5" />,
        onSelect: () => {
          const prompt = isZh
            ? `请帮我查看 \`${targetTab.path}\`：`
            : `Please inspect \`${targetTab.path}\`:`;
          onSendToChat(prompt);
        },
      });
    }
    if (isTauriDesktop() && !isVirtual) {
      items.push({
        id: 'open-external',
        label: t('gitStudio.ctx.openInEditor'),
        icon: <ExternalLink className="h-3.5 w-3.5" />,
        onSelect: () => {
          void openPathInEditor(absPath);
        },
      });
      items.push({
        id: 'reveal',
        label: t('gitStudio.ctx.revealInFinder'),
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => {
          void revealPathInFileManager(absPath);
        },
      });
    }
    return items;
  }, [tabContextMenu, tabs, rootPath, t, isZh, handleTabCloseMode, onNotify, onOpenFileHistory, onSendToChat]);

  const treeContextMenuItems = useMemo<UiContextMenuItem[]>(() => {
    if (!treeContextMenu) return [];
    const { path, isDir, line } = treeContextMenu;
    const absPath = joinWorkspacePath(rootPath, path);
    const items: UiContextMenuItem[] = [];

    if (!isDir) {
      items.push({
        id: 'open-file',
        label: t('gitStudio.ctx.openFile'),
        icon: <FileCode2 className="h-3.5 w-3.5" />,
        onSelect: () => {
          void openFile(path, line);
        },
      });
      items.push({ kind: 'divider', id: 'div-open' });
    } else {
      const isExpanded = expandedDirs.has(path);
      items.push({
        id: 'toggle-dir',
        label: isExpanded ? t('gitStudio.ctx.collapseDir') : t('gitStudio.ctx.expandDir'),
        icon: isExpanded ? <Folder className="h-3.5 w-3.5" /> : <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => {
          const willOpen = !expandedDirs.has(path);
          setExpandedDirs((prev) => {
            const next = new Set(prev);
            if (willOpen) next.add(path);
            else next.delete(path);
            return next;
          });
          if (willOpen && !dirCache.has(path)) {
            void loadDirectory(path);
          }
        },
      });
      items.push({
        id: 'refresh-dir',
        label: t('gitStudio.ctx.refreshDir'),
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onSelect: () => {
          void loadDirectory(path);
        },
      });
      items.push({
        id: 'filter-in-dir',
        label: t('gitStudio.ctx.filterInDir'),
        icon: <Search className="h-3.5 w-3.5" />,
        onSelect: () => {
          setSidebarTab('tree');
          setTreeFilter(path.endsWith('/') ? path : `${path}/`);
        },
      });
      items.push({ kind: 'divider', id: 'div-dir' });
    }

    items.push({
      id: 'copy-rel',
      testId: 'code-tree-ctx-copy-rel',
      label: t('gitStudio.ctx.copyRelPath'),
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(path);
        onNotify(t('gitStudio.reader.copiedPath'));
      },
    });
    if (line && line > 0) {
      items.push({
        id: 'copy-rel-line',
        label: t('gitStudio.ctx.copyRelPathWithLine'),
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          void copyTextToClipboard(formatPathWithLine(path, line));
          onNotify(t('gitStudio.ctx.copiedPathWithLine'));
        },
      });
    }
    items.push({
      id: 'copy-abs',
      testId: 'code-tree-ctx-copy-abs',
      label: t('gitStudio.ctx.copyAbsPath'),
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(absPath);
        onNotify(t('gitStudio.ctx.copiedAbsPath'));
      },
    });
    if (line && line > 0) {
      items.push({
        id: 'copy-abs-line',
        label: t('gitStudio.ctx.copyAbsPathWithLine'),
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          void copyTextToClipboard(formatPathWithLine(absPath, line));
          onNotify(t('gitStudio.ctx.copiedPathWithLine'));
        },
      });
    }
    items.push({
      id: 'copy-name',
      testId: 'code-tree-ctx-copy-name',
      label: t('gitStudio.ctx.copyName'),
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => {
        void copyTextToClipboard(extractPathBasename(path));
        onNotify(t('gitStudio.ctx.copiedName'));
      },
    });

    const hasToolActions = !isDir || Boolean(onSendToChat) || isTauriDesktop();
    if (hasToolActions) {
      items.push({ kind: 'divider', id: 'div-tools' });
    }
    if (!isDir) {
      items.push({
        id: 'history',
        label: t('gitStudio.reader.history'),
        icon: <History className="h-3.5 w-3.5" />,
        onSelect: () => onOpenFileHistory(path),
      });
    }
    if (onSendToChat) {
      items.push({
        id: 'send-to-chat',
        label: t('gitStudio.ctx.sendToChat'),
        icon: <MessageSquarePlus className="h-3.5 w-3.5" />,
        onSelect: () => {
          const lineSuffix = line && line > 0 ? (isZh ? `（第 ${line} 行）` : ` (line ${line})`) : '';
          const prompt = isZh
            ? `请帮我查看 \`${path}\`${lineSuffix}：`
            : `Please inspect \`${path}\`${lineSuffix}:`;
          onSendToChat(prompt);
        },
      });
    }
    if (isTauriDesktop()) {
      items.push({
        id: 'open-external',
        label: t('gitStudio.ctx.openInEditor'),
        icon: <ExternalLink className="h-3.5 w-3.5" />,
        onSelect: () => {
          void openPathInEditor(absPath, line);
        },
      });
      items.push({
        id: 'reveal',
        label: t('gitStudio.ctx.revealInFinder'),
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => {
          void revealPathInFileManager(absPath);
        },
      });
    }
    return items;
  }, [
    treeContextMenu,
    rootPath,
    t,
    isZh,
    expandedDirs,
    dirCache,
    loadDirectory,
    openFile,
    onNotify,
    onOpenFileHistory,
    onSendToChat,
  ]);

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchQuery.trim();
    if (!q || !rootPath) return;
    setSearching(true);
    setSearchError(null);
    setCollapsedSearchFiles(new Set());
    try {
      const res = await searchProjectCode(rootPath, q, {
        caseSensitive,
        wholeWord,
        isRegex,
        includeGlob: searchIncludeGlob.trim() || undefined,
        contextLines: 1,
        limit: 200,
      });
      setSearchMatches(res.matches);
      setSearchTruncated(res.truncated);
    } catch (err) {
      if (!isAbortError(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        setSearchError(msg);
        setSearchMatches([]);
        onNotify(msg, true);
      }
    } finally {
      setSearching(false);
    }
  };

  const groupedSearchMatches = useMemo(
    () => groupMatchesByFile(searchMatches),
    [searchMatches],
  );

  const activeDirScope = useMemo(() => {
    if (!activePath || !activePath.includes('/')) return null;
    return activePath.slice(0, activePath.lastIndexOf('/'));
  }, [activePath]);

  const recentTabPaths = useMemo(
    () =>
      [...tabs]
        .filter((tb) => !tb.isVirtual)
        .sort((a, b) => (b.lastAccessedAt ?? 0) - (a.lastAccessedAt ?? 0))
        .map((tb) => tb.path),
    [tabs],
  );

  const rawLines = useMemo(
    () => (activeTab?.data && !activeTab.data.binary ? activeTab.data.content.split('\n') : []),
    [activeTab?.data],
  );
  const codeLang = activeTab?.data?.language || inferLanguageFromPath(activeTab?.path);

  const findMatches = useMemo(
    () => (findOpen && findQuery ? findMatchesInLines(rawLines, findQuery, findCaseSensitive) : []),
    [findOpen, findQuery, findCaseSensitive, rawLines],
  );

  const findMatchesByLine = useMemo(() => {
    const map = new Map<number, Array<{ column: number; length: number; isActive: boolean }>>();
    findMatches.forEach((m, idx) => {
      const list = map.get(m.line) ?? [];
      list.push({ column: m.column, length: m.length, isActive: idx === findActiveIdx });
      map.set(m.line, list);
    });
    return map;
  }, [findMatches, findActiveIdx]);

  useEffect(() => {
    setFindActiveIdx(0);
  }, [findQuery, findCaseSensitive, activeTab?.path]);

  // Lazy: never scan 15k+ lines with regex unless the Outline popover is actually open.
  const codeSymbols = useMemo(
    () =>
      outlineOpen && activeTab?.data && !activeTab.data.binary
        ? extractCodeSymbols(activeTab.data.content, codeLang)
        : [],
    [outlineOpen, activeTab?.data, codeLang],
  );

  const filteredSymbols = useMemo(() => {
    const q = outlineQuery.trim().toLowerCase();
    if (!q) return codeSymbols;
    return codeSymbols.filter((s) => s.name.toLowerCase().includes(q));
  }, [codeSymbols, outlineQuery]);

  const codeVirtual = useVirtualRows(rawLines.length, CODE_ROW_HEIGHT, 24);
  const visibleLines = useMemo(
    () => rawLines.slice(codeVirtual.startIndex, codeVirtual.endIndex),
    [rawLines, codeVirtual.startIndex, codeVirtual.endIndex],
  );

  // Scroll to active find match
  useEffect(() => {
    if (!findOpen || findMatches.length === 0 || editing) return;
    const active = findMatches[Math.min(findActiveIdx, findMatches.length - 1)];
    if (active) {
      codeVirtual.scrollToIndex(active.line - 1, 'center');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findActiveIdx, findMatches.length, findOpen, editing]);

  const stepFindMatch = (delta: number) => {
    if (findMatches.length === 0) return;
    setFindActiveIdx((prev) => (prev + delta + findMatches.length) % findMatches.length);
  };

  const revealActiveFile = useCallback(async () => {
    if (!activePath) return;
    setSidebarTab('tree');
    setTreeFilter('');
    const parts = activePath.split('/').filter(Boolean);
    const ancestors: string[] = [];
    for (let i = 0; i < parts.length - 1; i += 1) {
      ancestors.push(parts.slice(0, i + 1).join('/'));
    }
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      for (const a of ancestors) next.add(a);
      return next;
    });
    for (const a of ancestors) {
      if (!dirCache.has(a)) {
        await loadDirectory(a);
      }
    }
  }, [activePath, dirCache, loadDirectory]);

  const refreshTree = useCallback(() => {
    setDirCache(new Map());
    setFilteredIndexPaths([]);
    void loadDirectory('');
    for (const d of expandedDirs) {
      void loadDirectory(d);
    }
  }, [expandedDirs, loadDirectory]);

  const tabsSnapshotRef = useRef<OpenTab[]>(tabs);
  tabsSnapshotRef.current = tabs;
  const activePathSnapshotRef = useRef<string | null>(activePath);
  activePathSnapshotRef.current = activePath;
  const lastSyncedRevRef = useRef<number>(refreshRevision ?? 0);

  useEffect(() => {
    if (!isActive || refreshRevision === undefined || !rootPath) return;
    if (refreshRevision === lastSyncedRevRef.current) return;
    lastSyncedRevRef.current = refreshRevision;
    refreshTree();
    setTabs((prev) => prev.map((tb) => (tb.blame ? { ...tb, blame: null } : tb)));
    const curPath = activePathSnapshotRef.current;
    const cur = curPath ? tabsSnapshotRef.current.find((tb) => tb.path === curPath) : null;
    if (cur && !cur.dirty && !cur.isVirtual) {
      const target = cur.path;
      void fetchCodeFile(rootPath, target, false)
        .then((data) => {
          setTabs((prev) =>
            prev.map((tb) =>
              tb.path === target && !tb.dirty
                ? { ...tb, data, draft: data.content, error: null }
                : tb,
            ),
          );
          if (showBlame && !data.binary) {
            void loadBlameForTab(target);
          }
        })
        .catch(() => {
          // keep current tab content silently if file vanished
        });
    }
  }, [isActive, refreshRevision, rootPath, refreshTree, showBlame, loadBlameForTab]);

  // Scroll to target line when jumping from search results.
  useEffect(() => {
    if (highlightLine && rawLines.length > 0 && !editing) {
      codeVirtual.scrollToIndex(highlightLine - 1, 'center');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightLine, activeTab?.path, rawLines.length, editing]);

  const blameByLine = useMemo(() => {
    const map = new Map<number, BlameLine>();
    for (const b of activeTab?.blame ?? []) {
      map.set(b.line, b);
    }
    return map;
  }, [activeTab?.blame]);

  const blameRange = useMemo(() => {
    let min = Infinity;
    let max = 0;
    for (const b of activeTab?.blame ?? []) {
      if (b.authorTime > 0) {
        if (b.authorTime < min) min = b.authorTime;
        if (b.authorTime > max) max = b.authorTime;
      }
    }
    return { min: Number.isFinite(min) ? min : 0, max };
  }, [activeTab?.blame]);

  const hasBlameData = showBlame && Boolean(activeTab?.blame && activeTab.blame.length > 0);
  const codeContentMinWidthPx = useMemo(
    () =>
      computeCodeContentMinWidthPx(rawLines, {
        charWidthPx: 7.4,
        gutterWidthPx: (hasBlameData ? 264 : 0) + 48,
        paddingPx: 56,
      }),
    [rawLines, hasBlameData],
  );

  const handleLineClick = (lineNo: number, shiftKey: boolean) => {
    setTextSelection(null);
    setSelectionAskOpen(false);
    if (shiftKey && selStart !== null) {
      setSelEnd(lineNo);
    } else {
      setSelStart(lineNo);
      setSelEnd(lineNo);
    }
  };

  useEffect(() => {
    setTextSelection(null);
    setSelectionAskOpen(false);
  }, [activePath, editing, markdownPreview]);

  const handleCodeTextSelection = useCallback(() => {
    if (!activeTab?.data || activeTab.data.binary || editing) {
      setTextSelection(null);
      setSelectionAskOpen(false);
      return;
    }
    const containerEl = codeVirtual.containerRef.current;
    const paneEl = readerPaneRef.current;
    const sel = window.getSelection();
    if (!containerEl || !paneEl || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
      setTextSelection(null);
      setSelectionAskOpen(false);
      return;
    }
    const text = sel.toString();
    if (!text.trim()) {
      setTextSelection(null);
      setSelectionAskOpen(false);
      return;
    }
    const anchorOk = sel.anchorNode ? containerEl.contains(sel.anchorNode) : false;
    const focusOk = sel.focusNode ? containerEl.contains(sel.focusNode) : false;
    if (!anchorOk || !focusOk) return;

    const range = sel.getRangeAt(0);
    const selRect = range.getBoundingClientRect();
    if (selRect.width === 0 && selRect.height === 0) return;

    let startLine = findCodeLineFromNode(range.startContainer);
    let endLine = findCodeLineFromNode(range.endContainer);
    if (startLine !== null && endLine !== null && endLine < startLine) {
      const tmp = startLine;
      startLine = endLine;
      endLine = tmp;
    }
    if (
      startLine !== null &&
      endLine !== null &&
      endLine > startLine &&
      range.endOffset === 0
    ) {
      endLine = Math.max(startLine, endLine - 1);
    }

    const paneRect = paneEl.getBoundingClientRect();
    setTextSelection({
      text,
      startLine,
      endLine: startLine !== null ? (endLine ?? startLine) : null,
      selTop: selRect.top - paneRect.top,
      selBottom: selRect.bottom - paneRect.top,
      selCenterX: selRect.left + selRect.width / 2 - paneRect.left,
    });
  }, [activeTab, editing, codeVirtual.containerRef]);

  const handleSendTextSelectionToChat = useCallback(
    (action: CodeSelectionAiAction, customQuestion?: string) => {
      if (!onSendToChat || !activeTab?.data || !textSelection) return;
      const absPath = activeTab.isVirtual
        ? undefined
        : joinWorkspacePath(rootPath, activeTab.path);
      const prompt = buildCodeSelectionChatPrompt({
        relPath: activeTab.path,
        absPath,
        startLine: textSelection.startLine,
        endLine: textSelection.endLine,
        snippet: textSelection.text,
        language: codeLang ?? '',
        action,
        customQuestion,
        locale: isZh ? 'zh' : 'en',
      });
      onSendToChat(prompt);
      setSelectionAskOpen(false);
      setTextSelection(null);
      window.getSelection()?.removeAllRanges();
    },
    [onSendToChat, activeTab, textSelection, rootPath, codeLang, isZh],
  );

  const normalizedRange = useMemo(() => {
    if (selStart === null) return null;
    const end = selEnd ?? selStart;
    return { start: Math.min(selStart, end), end: Math.max(selStart, end) };
  }, [selStart, selEnd]);

  const handleSendSelectionToChat = () => {
    if (!onSendToChat || !activeTab?.data) return;
    const start = normalizedRange ? normalizedRange.start : 1;
    const end = normalizedRange ? normalizedRange.end : Math.min(rawLines.length, 60);
    const snippet = rawLines.slice(start - 1, end).join('\n');
    const absPath = activeTab.isVirtual
      ? undefined
      : joinWorkspacePath(rootPath, activeTab.path);
    const prompt = buildCodeSelectionChatPrompt({
      relPath: activeTab.path,
      absPath,
      startLine: start,
      endLine: end,
      snippet,
      language: codeLang ?? '',
      action: 'explain',
      locale: isZh ? 'zh' : 'en',
    });
    onSendToChat(prompt);
  };

  const codeContextMenuItems = useMemo<UiContextMenuItem[]>(() => {
    if (!codeContextMenu || !activeTab) return [];
    const { line, selectedText } = codeContextMenu;
    const isVirtual = Boolean(activeTab.isVirtual);
    const absPath = joinWorkspacePath(rootPath, activeTab.path);
    const coversClickedLine =
      normalizedRange !== null && line >= normalizedRange.start && line <= normalizedRange.end;
    const rangeStart = coversClickedLine ? normalizedRange.start : line;
    const rangeEnd = coversClickedLine ? normalizedRange.end : line;
    const items: UiContextMenuItem[] = [];

    if (selectedText.length > 0) {
      items.push({
        id: 'copy-content',
        label: t('gitStudio.ctx.copySelection'),
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          void copyTextToClipboard(selectedText);
          onNotify(t('gitStudio.reader.copiedCode'));
        },
      });
      items.push({ kind: 'divider', id: 'div-copy' });
    } else if (coversClickedLine) {
      items.push({
        id: 'copy-content',
        label: t('gitStudio.ctx.copySelection'),
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          const snippet = rawLines.slice(normalizedRange.start - 1, normalizedRange.end).join('\n');
          void copyTextToClipboard(snippet);
          onNotify(t('gitStudio.reader.copiedCode'));
        },
      });
      items.push({ kind: 'divider', id: 'div-copy' });
    } else if (line > 0) {
      items.push({
        id: 'copy-content',
        label: t('gitStudio.ctx.copyLine'),
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          void copyTextToClipboard(rawLines[line - 1] ?? '');
          onNotify(t('gitStudio.reader.copiedCode'));
        },
      });
      items.push({ kind: 'divider', id: 'div-copy' });
    }

    items.push({
      id: 'copy-rel',
      testId: 'code-body-ctx-copy-rel',
      label: t('gitStudio.ctx.copyRelPath'),
      icon: <Copy className="h-3.5 w-3.5" />,
      disabled: isVirtual,
      onSelect: () => {
        void copyTextToClipboard(activeTab.path);
        onNotify(t('gitStudio.reader.copiedPath'));
      },
    });
    if (line > 0 && !isVirtual) {
      items.push({
        id: 'copy-rel-line',
        testId: 'code-body-ctx-copy-rel-line',
        label: t('gitStudio.ctx.copyRelPathWithLine'),
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          void copyTextToClipboard(formatPathWithLine(activeTab.path, rangeStart, rangeEnd));
          onNotify(t('gitStudio.ctx.copiedPathWithLine'));
        },
      });
    }
    items.push({
      id: 'copy-abs',
      testId: 'code-body-ctx-copy-abs',
      label: t('gitStudio.ctx.copyAbsPath'),
      icon: <Copy className="h-3.5 w-3.5" />,
      disabled: isVirtual,
      onSelect: () => {
        void copyTextToClipboard(absPath);
        onNotify(t('gitStudio.ctx.copiedAbsPath'));
      },
    });
    if (line > 0 && !isVirtual) {
      items.push({
        id: 'copy-abs-line',
        label: t('gitStudio.ctx.copyAbsPathWithLine'),
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => {
          void copyTextToClipboard(formatPathWithLine(absPath, rangeStart, rangeEnd));
          onNotify(t('gitStudio.ctx.copiedPathWithLine'));
        },
      });
    }
    items.push({
      id: 'copy-name',
      label: t('gitStudio.ctx.copyName'),
      icon: <Copy className="h-3.5 w-3.5" />,
      disabled: isVirtual,
      onSelect: () => {
        void copyTextToClipboard(extractPathBasename(activeTab.path));
        onNotify(t('gitStudio.ctx.copiedName'));
      },
    });

    const canSend = Boolean(onSendToChat && activeTab.data && !activeTab.data.binary);
    const canGit = !isVirtual && !activeTab.data?.binary;
    const canDesktop = isTauriDesktop() && !isVirtual;
    if (canSend || canGit || canDesktop) {
      items.push({ kind: 'divider', id: 'div-actions' });
    }
    if (canSend && onSendToChat) {
      items.push({
        id: 'send-to-chat',
        label: t('gitStudio.ctx.sendToChat'),
        icon: <MessageSquarePlus className="h-3.5 w-3.5" />,
        onSelect: () => {
          const langTag = codeLang ?? '';
          if (selectedText.trim()) {
            const loc =
              line > 0
                ? isZh
                  ? `（第 ${line} 行）`
                  : ` (line ${line})`
                : '';
            onSendToChat(
              isZh
                ? `请帮我分析文件 \`${activeTab.path}\`${loc}：\n\n\`\`\`${langTag}\n${selectedText}\n\`\`\``
                : `Please review \`${activeTab.path}\`${loc}:\n\n\`\`\`${langTag}\n${selectedText}\n\`\`\``,
            );
          } else if (coversClickedLine && normalizedRange) {
            const snippet = rawLines.slice(normalizedRange.start - 1, normalizedRange.end).join('\n');
            onSendToChat(
              isZh
                ? `请帮我分析文件 \`${activeTab.path}\`（第 ${normalizedRange.start}-${normalizedRange.end} 行）：\n\n\`\`\`${langTag}\n${snippet}\n\`\`\``
                : `Please review \`${activeTab.path}\` (lines ${normalizedRange.start}-${normalizedRange.end}):\n\n\`\`\`${langTag}\n${snippet}\n\`\`\``,
            );
          } else if (line > 0) {
            const snippet = rawLines[line - 1] ?? '';
            onSendToChat(
              isZh
                ? `请帮我分析文件 \`${activeTab.path}\`（第 ${line} 行）：\n\n\`\`\`${langTag}\n${snippet}\n\`\`\``
                : `Please review \`${activeTab.path}\` (line ${line}):\n\n\`\`\`${langTag}\n${snippet}\n\`\`\``,
            );
          } else {
            onSendToChat(
              isZh
                ? `请帮我查看 \`${activeTab.path}\`：`
                : `Please inspect \`${activeTab.path}\`:`,
            );
          }
        },
      });
    }
    if (canGit) {
      items.push({
        id: 'toggle-blame',
        label: t('gitStudio.ctx.toggleBlame'),
        icon: <UserCheck className="h-3.5 w-3.5" />,
        onSelect: () => toggleBlame(),
      });
      items.push({
        id: 'history',
        label: t('gitStudio.reader.history'),
        icon: <History className="h-3.5 w-3.5" />,
        onSelect: () => onOpenFileHistory(activeTab.path),
      });
    }
    if (canDesktop) {
      items.push({
        id: 'open-external',
        label: t('gitStudio.ctx.openInEditor'),
        icon: <ExternalLink className="h-3.5 w-3.5" />,
        onSelect: () => {
          void openPathInEditor(absPath, line > 0 ? rangeStart : undefined);
        },
      });
      items.push({
        id: 'reveal',
        label: t('gitStudio.ctx.revealInFinder'),
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        onSelect: () => {
          void revealPathInFileManager(absPath);
        },
      });
    }
    return items;
  }, [
    codeContextMenu,
    activeTab,
    rootPath,
    normalizedRange,
    rawLines,
    codeLang,
    t,
    isZh,
    onNotify,
    onSendToChat,
    onOpenFileHistory,
    toggleBlame,
  ]);

  const toggleDir = (item: DirEntryItem) => {
    const key = item.compactPath || item.path;
    const willOpen = !expandedDirs.has(key);
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (willOpen) next.add(key);
      else next.delete(key);
      return next;
    });
    if (willOpen && !dirCache.has(key)) {
      void loadDirectory(key);
    }
  };

  const renderDirEntries = (relDir: string, depth = 0) => {
    const entries = dirCache.get(relDir);
    if (!entries) {
      if (loadingDirs.has(relDir)) {
        return (
          <div
            className="flex items-center gap-1.5 py-1 text-[11px]"
            style={{ paddingLeft: `${12 + depth * 12}px`, color: 'var(--mo-fg-muted)' }}
          >
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>{t('gitStudio.common.loading')}</span>
          </div>
        );
      }
      return null;
    }

    return entries.map((entry) => {
      const dirKey = entry.compactPath || entry.path;
      const itemPath = entry.isDir ? dirKey : entry.path;
      const isExpanded = entry.isDir && expandedDirs.has(dirKey);
      const isActive = !entry.isDir && activePath === entry.path;
      const isCtxTarget = treeContextMenu?.path === itemPath;
      const stColor = !entry.ignored && entry.gitStatus ? statusBadgeColor(entry.gitStatus) : undefined;
      return (
        <div key={entry.path}>
          <button
            type="button"
            data-testid="code-tree-row"
            onClick={() => (entry.isDir ? toggleDir(entry) : void openFile(entry.path))}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openTreeContextMenu(e.clientX, e.clientY, itemPath, entry.isDir);
            }}
            className="mo-hover flex w-full cursor-pointer select-none items-center gap-1 py-[3px] pr-2 text-left text-[11.5px]"
            style={{
              paddingLeft: `${8 + depth * 12}px`,
              backgroundColor: isActive || isCtxTarget ? 'var(--mo-bg-elevated)' : 'transparent',
              color: entry.ignored
                ? 'var(--mo-fg-muted)'
                : stColor ?? (isActive ? 'var(--mo-fg-primary)' : 'var(--mo-fg-secondary)'),
              opacity: entry.ignored ? 0.58 : 1,
            }}
            title={entry.compactPath || entry.path}
          >
            {entry.isDir ? (
              <>
                {isExpanded ? (
                  <ChevronDown className="h-3 w-3 shrink-0 opacity-65" />
                ) : (
                  <ChevronRight className="h-3 w-3 shrink-0 opacity-65" />
                )}
                {isExpanded ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 opacity-80" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 opacity-80" />
                )}
              </>
            ) : (
              <>
                <span className="w-3 shrink-0" />
                <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </>
            )}
            <span className="min-w-0 flex-1 truncate">
              {entry.compactLabel || entry.name}
            </span>
            {!entry.ignored && entry.gitStatus && (
              <span className="shrink-0 font-mono text-[9.5px] font-bold" style={{ color: stColor }}>
                {entry.isDir ? '•' : entry.gitStatus}
              </span>
            )}
          </button>
          {entry.isDir && isExpanded && (
            <div>{renderDirEntries(dirKey, depth + 1)}</div>
          )}
        </div>
      );
    });
  };

  return (
    <div className="relative flex h-full min-h-0 flex-1 overflow-hidden" data-testid="git-code-reader">
      {/* Left Sidebar: Zed-style Lazy Tree / Search */}
      <aside
        className="flex shrink-0 flex-col"
        style={{
          width: `${treeWidth}px`,
          backgroundColor: 'var(--mo-bg-surface)',
        }}
      >
        <div
          className="flex shrink-0 items-center border-b"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <button
            type="button"
            onClick={() => setSidebarTab('tree')}
            className="flex-1 cursor-pointer border-b-2 py-2 text-[11px] font-semibold"
            style={{
              borderColor: sidebarTab === 'tree' ? 'var(--mo-fg-primary)' : 'transparent',
              color: sidebarTab === 'tree' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            {t('gitStudio.reader.treeTab')}
          </button>
          <button
            type="button"
            data-testid="reader-search-tab-btn"
            onClick={() => setSidebarTab('search')}
            className="flex-1 cursor-pointer border-b-2 py-2 text-[11px] font-semibold"
            style={{
              borderColor: sidebarTab === 'search' ? 'var(--mo-fg-primary)' : 'transparent',
              color: sidebarTab === 'search' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
            }}
          >
            {t('gitStudio.reader.searchTab')}
          </button>
          <button
            type="button"
            data-testid="reader-open-global-search-btn"
            onClick={() => openGlobalSearch('all')}
            title="Search Everywhere (⇧⇧ / ⌘P / ⌘⇧F)"
            className="mo-hover mr-1 inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 font-mono text-[9.5px]"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <Search className="h-3 w-3" />
            <span>⇧⇧</span>
          </button>
        </div>

        {sidebarTab === 'tree' ? (
          <>
            <div className="flex shrink-0 items-center gap-1 p-2">
              <div className="relative flex min-w-0 flex-1 items-center">
                <Search className="pointer-events-none absolute left-2 h-3 w-3" style={{ color: 'var(--mo-fg-muted)' }} />
                <input
                  value={treeFilter}
                  onChange={(e) => setTreeFilter(e.target.value)}
                  placeholder={t('gitStudio.reader.filterPlaceholder')}
                  className="h-7 w-full rounded-md border bg-transparent pl-7 pr-6 text-[11px] outline-none"
                  style={{ borderColor: 'var(--mo-border-default)' }}
                />
                {treeFilter && (
                  <button
                    type="button"
                    onClick={() => setTreeFilter('')}
                    className="absolute right-1.5 cursor-pointer opacity-60 hover:opacity-100"
                    style={{ color: 'var(--mo-fg-muted)' }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              {activePath && (
                <button
                  type="button"
                  onClick={() => void revealActiveFile()}
                  className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                  title={t('gitStudio.reader.revealActiveFile')}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={refreshTree}
                className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                title={t('gitStudio.action.refresh')}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
              {treeFilter.trim() ? (
                filterLoading ? (
                  <div className="flex items-center justify-center p-4">
                    <UiProcessLoader variant="inline" title={t('gitStudio.common.loading')} />
                  </div>
                ) : filteredIndexPaths.length === 0 ? (
                  <div className="p-4 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('gitStudio.reader.noMatches')}
                  </div>
                ) : (
                  <div className="space-y-0.5 px-1">
                    {filteredIndexPaths.map((p) => {
                      const slash = p.lastIndexOf('/');
                      const name = slash >= 0 ? p.slice(slash + 1) : p;
                      const dir = slash >= 0 ? p.slice(0, slash) : '';
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => void openFile(p)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openTreeContextMenu(e.clientX, e.clientY, p, false);
                          }}
                          className="mo-hover flex w-full cursor-pointer select-none items-center gap-1.5 rounded px-2 py-1 text-left"
                          style={{
                            backgroundColor:
                              activePath === p || treeContextMenu?.path === p
                                ? 'var(--mo-bg-elevated)'
                                : 'transparent',
                          }}
                        >
                          <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[11.5px]" style={{ color: 'var(--mo-fg-primary)' }}>
                              {name}
                            </div>
                            {dir && (
                              <div className="truncate font-mono text-[9.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                                {dir}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                renderDirEntries('')
              )}
            </div>
          </>
        ) : (
          <>
            <form onSubmit={runSearch} className="shrink-0 space-y-1.5 border-b p-2" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="flex items-center gap-1">
                <div className="relative flex min-w-0 flex-1 items-center">
                  <Search className="pointer-events-none absolute left-2 h-3 w-3" style={{ color: 'var(--mo-fg-muted)' }} />
                  <input
                    ref={searchInputRef}
                    data-testid="reader-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t('gitStudio.reader.searchPlaceholder')}
                    className="h-7 w-full rounded-md border bg-transparent pl-7 pr-2 text-[11px] outline-none"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => openGlobalSearch('text', searchQuery)}
                  title="弹出 IDEA 大窗搜索 (⌘⇧F)"
                  className="mo-hover inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                >
                  <Maximize2 className="h-3 w-3" />
                </button>
              </div>
              <input
                value={searchIncludeGlob}
                onChange={(e) => setSearchIncludeGlob(e.target.value)}
                placeholder="文件掩码，如 *.rs, *.tsx"
                className="h-6 w-full rounded-md border bg-transparent px-2 font-mono text-[10px] outline-none"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              />
              <div className="flex items-center justify-between gap-1 text-[10.5px]">
                <div className="flex items-center gap-1">
                  {(
                    [
                      { key: 'aa', active: caseSensitive, label: 'Aa', title: t('gitStudio.reader.caseSensitive'), toggle: () => setCaseSensitive((v) => !v) },
                      { key: 'ww', active: wholeWord, label: 'W', title: '全字匹配', toggle: () => setWholeWord((v) => !v) },
                      { key: 'rx', active: isRegex, label: '.*', title: '正则表达式', toggle: () => setIsRegex((v) => !v) },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={opt.toggle}
                      title={opt.title}
                      className="cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                      style={{
                        borderColor: opt.active ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                        backgroundColor: opt.active ? 'rgba(59, 130, 246, 0.14)' : 'transparent',
                        color: opt.active ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  className="cursor-pointer rounded px-2 py-0.5 font-medium"
                  style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                >
                  {searching ? '...' : t('gitStudio.reader.searchTab')}
                </button>
              </div>
            </form>
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
              {searchError ? (
                <div className="p-3 text-center text-[11px] text-red-500">
                  {searchError}
                </div>
              ) : groupedSearchMatches.length === 0 ? (
                <div className="p-4 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('gitStudio.reader.noMatches')}
                </div>
              ) : (
                <div className="space-y-1">
                  {groupedSearchMatches.map((grp) => {
                    const isCollapsed = collapsedSearchFiles.has(grp.path);
                    return (
                      <div key={grp.path} className="rounded">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedSearchFiles((prev) => {
                              const next = new Set(prev);
                              if (next.has(grp.path)) next.delete(grp.path);
                              else next.add(grp.path);
                              return next;
                            })
                          }
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openTreeContextMenu(e.clientX, e.clientY, grp.path, false);
                          }}
                          className="mo-hover flex w-full cursor-pointer select-none items-center gap-1 rounded px-1.5 py-1 text-left font-mono text-[10.5px]"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-3 w-3 shrink-0 opacity-55" />
                          ) : (
                            <ChevronDown className="h-3 w-3 shrink-0 opacity-55" />
                          )}
                          <FileCode2 className="h-3 w-3 shrink-0 opacity-65" />
                          <span className="min-w-0 flex-1 truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }} title={grp.path}>
                            {extractPathBasename(grp.path)}
                          </span>
                          <span
                            className="shrink-0 rounded-full px-1.5 text-[9.5px]"
                            style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-muted)' }}
                          >
                            {grp.items.length}
                          </span>
                        </button>
                        {!isCollapsed && (
                          <div className="ml-3 space-y-0.5 border-l pl-1.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                            {grp.items.map((m, idx) => {
                              const segs = splitMatchSpan(m.preview, m.column, m.matchLen ?? searchQuery.trim().length);
                              return (
                                <button
                                  key={`${m.path}:${m.line}:${idx}`}
                                  type="button"
                                  onClick={() => void openFile(m.path, m.line)}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    openTreeContextMenu(e.clientX, e.clientY, m.path, false, m.line);
                                  }}
                                  className="mo-hover flex w-full cursor-pointer select-none items-baseline gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[10px]"
                                >
                                  <span className="shrink-0 opacity-60" style={{ color: 'var(--mo-fg-muted)' }}>
                                    {m.line}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--mo-fg-secondary)' }}>
                                    {segs.map((s, si) =>
                                      s.match ? (
                                        <mark
                                          key={si}
                                          className="rounded-sm bg-amber-400/35 text-amber-800 dark:text-amber-200"
                                        >
                                          {s.text}
                                        </mark>
                                      ) : (
                                        <span key={si}>{s.text}</span>
                                      ),
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {searchTruncated && (
                    <div className="px-2 py-1 text-center text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      结果已截断（点击右上角大窗筛选掩码）
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </aside>

      <SplitResizer
        direction="vertical"
        size={treeWidth}
        min={170}
        max={480}
        defaultSize={260}
        storageKey={READER_TREE_WIDTH_KEY}
        onChange={setTreeWidth}
      />

      {/* Right: Multi-tab GPU-Virtualized Code Reader with On-Demand Blame */}
      <div
        ref={readerPaneRef}
        data-testid="code-reader-pane"
        className="relative flex min-w-0 flex-1 flex-col overflow-hidden"
      >
        {tabs.length > 0 && (
          <div
            className="flex shrink-0 items-center overflow-x-auto border-b"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-surface)',
            }}
          >
            {tabs.map((tb) => {
              const active = tb.path === activePath;
              const name = tb.path.split('/').pop() ?? tb.path;
              return (
                <button
                  key={tb.path}
                  type="button"
                  data-testid="code-reader-tab"
                  data-tab-path={tb.path}
                  onClick={() => {
                    if (!tb.data && !tb.loading && !tb.error && !tb.isVirtual) {
                      void openFile(tb.path);
                      return;
                    }
                    const now = Date.now();
                    setTabs((prev) =>
                      prev.map((item) =>
                        item.path === tb.path ? { ...item, lastAccessedAt: now } : item,
                      ),
                    );
                    setActivePath(tb.path);
                    setEditing(false);
                    setSelectedBlame(null);
                  }}
                  onAuxClick={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      e.stopPropagation();
                      handleTabCloseMode(tb.path, 'close');
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openTabContextMenu(e.clientX, e.clientY, tb.path);
                  }}
                  className="group flex shrink-0 cursor-pointer select-none items-center gap-1.5 border-r border-b-2 px-3 py-1.5 text-[11.5px]"
                  style={{
                    borderRightColor: 'var(--mo-border-default)',
                    borderBottomColor: active ? 'var(--mo-fg-primary)' : 'transparent',
                    backgroundColor: active ? 'var(--mo-bg-canvas)' : 'transparent',
                    color: active ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                  title={tb.path}
                >
                  <FileCode2 className="h-3 w-3 shrink-0 opacity-75" />
                  <span className="max-w-[160px] truncate">{name}</span>
                  {tb.dirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => closeTab(tb.path, e)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') closeTab(tb.path, e as unknown as React.MouseEvent);
                    }}
                    className="ml-0.5 rounded p-0.5 opacity-60 hover:bg-black/10 hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Active File Action Bar */}
        {activeTab && (
          <div
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-canvas)',
            }}
          >
            <div
              className="flex min-w-0 items-center gap-1.5 overflow-hidden"
              onContextMenu={(e) => {
                if (!activeTab || activeTab.isVirtual) return;
                e.preventDefault();
                e.stopPropagation();
                openTreeContextMenu(e.clientX, e.clientY, activeTab.path, false);
              }}
            >
              <div className="flex min-w-0 items-center gap-0.5 overflow-hidden font-mono" style={{ color: 'var(--mo-fg-secondary)' }}>
                {activeTab.path.split('/').map((seg, i, arr) => {
                  const isLast = i === arr.length - 1;
                  const dirPath = arr.slice(0, i + 1).join('/');
                  return (
                    <span key={`${dirPath}-${i}`} className="flex min-w-0 shrink-0 items-center gap-0.5">
                      {i > 0 && <ChevronRight className="h-3 w-3 shrink-0 opacity-45" />}
                      {isLast ? (
                        <span className="truncate font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                          {seg}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSidebarTab('tree');
                            setTreeFilter('');
                            setExpandedDirs((prev) => {
                              const next = new Set(prev);
                              for (let j = 0; j <= i; j += 1) {
                                next.add(arr.slice(0, j + 1).join('/'));
                              }
                              return next;
                            });
                            if (!dirCache.has(dirPath)) {
                              void loadDirectory(dirPath);
                            }
                          }}
                          className="mo-hover cursor-pointer rounded px-0.5 hover:underline"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {seg}
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={async () => {
                  await copyTextToClipboard(activeTab.path);
                  onNotify(t('gitStudio.reader.copiedPath'));
                }}
                className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded"
                style={{ color: 'var(--mo-fg-muted)' }}
                title={t('gitStudio.reader.copyPath')}
              >
                <Copy className="h-3 w-3" />
              </button>
              {activeTab.data?.gitStatus && (
                <span
                  className="shrink-0 rounded px-1.5 py-0 font-mono text-[10px] font-bold"
                  style={{
                    color: statusBadgeColor(activeTab.data.gitStatus),
                    backgroundColor: `${statusBadgeColor(activeTab.data.gitStatus)}1f`,
                  }}
                >
                  {activeTab.data.gitStatus}
                </span>
              )}
              {activeTab.data && !activeTab.data.binary && (
                <span
                  className="hidden shrink-0 rounded px-1.5 py-0 font-mono text-[10px] xl:inline"
                  style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-muted)' }}
                >
                  {[
                    codeLang ?? 'text',
                    `${activeTab.data.lineCount}L`,
                    formatByteSize(activeTab.data.sizeBytes),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {activeTab.data && !activeTab.data.binary && (
                <>
                  <button
                    type="button"
                    data-testid="reader-find-btn"
                    onClick={() => {
                      setFindOpen((v) => !v);
                      window.setTimeout(() => findInputRef.current?.focus(), 30);
                    }}
                    className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-1.5 font-medium"
                    style={{
                      borderColor: findOpen ? 'rgba(245, 158, 11, 0.45)' : 'var(--mo-border-default)',
                      backgroundColor: findOpen ? 'rgba(245, 158, 11, 0.12)' : 'transparent',
                      color: findOpen ? '#b45309' : 'var(--mo-fg-secondary)',
                    }}
                    title={t('gitStudio.reader.findTooltip')}
                  >
                    <Search className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    data-testid="reader-outline-btn"
                    onClick={() => {
                      setOutlineOpen((v) => !v);
                      setOutlineQuery('');
                    }}
                    className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 font-medium"
                    style={{
                      borderColor: outlineOpen ? 'rgba(16, 185, 129, 0.45)' : 'var(--mo-border-default)',
                      backgroundColor: outlineOpen ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
                      color: outlineOpen ? '#059669' : 'var(--mo-fg-secondary)',
                    }}
                    title={t('gitStudio.reader.outlineTooltip')}
                  >
                    <ListTree className="h-3 w-3" />
                    <span className="hidden md:inline">{t('gitStudio.reader.outline')}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                data-testid="reader-toggle-blame-btn"
                onClick={toggleBlame}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 font-medium"
                style={{
                  borderColor: showBlame ? 'rgba(16, 185, 129, 0.45)' : 'var(--mo-border-default)',
                  backgroundColor: showBlame ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
                  color: showBlame ? '#059669' : 'var(--mo-fg-secondary)',
                }}
                title={t('gitStudio.reader.blameTooltip')}
              >
                {activeTab.blameLoading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <UserCheck className="h-3 w-3" />
                )}
                <span>{t('gitStudio.reader.blameLabel')}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenFileHistory(activeTab.path)}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 font-medium"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <History className="h-3 w-3" />
                <span>{t('gitStudio.reader.history')}</span>
              </button>
              {onSendToChat && activeTab.data && !activeTab.data.binary && (
                <button
                  type="button"
                  onClick={handleSendSelectionToChat}
                  className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  <MessageSquarePlus className="h-3 w-3" />
                  <span>{t('gitStudio.reader.sendToChat')}</span>
                </button>
              )}
              {activeTab.data && !activeTab.data.binary && isMarkdownPath(activeTab.path) && !editing && (
                <button
                  type="button"
                  data-testid="reader-markdown-preview-toggle"
                  onClick={() => setMarkdownPreview((v) => !v)}
                  className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 font-medium"
                  style={{
                    borderColor: markdownPreview ? 'rgba(16, 185, 129, 0.45)' : 'var(--mo-border-default)',
                    backgroundColor: markdownPreview ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
                    color: markdownPreview ? '#059669' : 'var(--mo-fg-secondary)',
                  }}
                >
                  <Eye className="h-3 w-3" />
                  <span>
                    {markdownPreview
                      ? t('gitStudio.reader.markdownSource')
                      : t('gitStudio.reader.markdownPreview')}
                  </span>
                </button>
              )}
              {activeTab.data && !activeTab.data.readonly && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing((v) => !v);
                      setSelectedBlame(null);
                    }}
                    className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded border px-2 font-medium"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                  >
                    {editing ? <Eye className="h-3 w-3" /> : <Edit3 className="h-3 w-3" />}
                    <span>{editing ? t('gitStudio.reader.view') : t('gitStudio.reader.edit')}</span>
                  </button>
                  {editing && activeTab.dirty && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSave()}
                      className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 font-semibold"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <Save className="h-3 w-3" />
                      <span>{t('gitStudio.reader.save')}</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Virtual Snippet Save-to-File Banner */}
        {activeTab?.isVirtual && (
          <div
            data-testid="reader-snippet-save-bar"
            className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5 text-xs"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-diff-hunk-bg)',
              color: 'var(--mo-diff-hunk-fg)',
            }}
          >
            <span className="shrink-0 font-medium">{t('gitStudio.reader.snippetBadge')}</span>
            <input
              value={snippetSavePath}
              onChange={(e) => setSnippetSavePath(e.target.value)}
              placeholder={t('gitStudio.reader.saveToFilePlaceholder')}
              className="h-6 min-w-[180px] flex-1 max-w-sm rounded border bg-transparent px-2 font-mono text-[11px] outline-none"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)', backgroundColor: 'var(--mo-bg-canvas)' }}
            />
            <button
              type="button"
              disabled={saving || !rootPath || rootPath === '.'}
              onClick={() => void handleSave()}
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2.5 text-[11px] font-semibold disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Save className="h-3 w-3" />
              <span>{t('gitStudio.reader.saveToFile')}</span>
            </button>
          </div>
        )}

        {/* In-file Find Bar (⌘F) */}
        {activeTab && findOpen && !editing && !activeTab.data?.binary && (
          <div
            data-testid="reader-find-bar"
            className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-xs"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-surface)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
            <input
              ref={findInputRef}
              data-testid="reader-find-input"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  stepFindMatch(e.shiftKey ? -1 : 1);
                } else if (e.key === 'Escape') {
                  setFindOpen(false);
                }
              }}
              placeholder={t('gitStudio.reader.findPlaceholder')}
              className="h-6 min-w-[160px] flex-1 max-w-xs rounded border bg-transparent px-2 text-xs outline-none"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
            />
            <button
              type="button"
              onClick={() => setFindCaseSensitive((v) => !v)}
              className="mo-hover inline-flex h-6 cursor-pointer items-center rounded border px-1.5 font-mono text-[10.5px] font-semibold"
              style={{
                borderColor: findCaseSensitive ? 'rgba(16, 185, 129, 0.5)' : 'var(--mo-border-default)',
                backgroundColor: findCaseSensitive ? 'rgba(16, 185, 129, 0.14)' : 'transparent',
                color: findCaseSensitive ? '#059669' : 'var(--mo-fg-muted)',
              }}
              title={t('gitStudio.reader.caseSensitive')}
            >
              Aa
            </button>
            <span className="min-w-[44px] text-center font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {findQuery ? `${findMatches.length > 0 ? findActiveIdx + 1 : 0} / ${findMatches.length}` : ''}
            </span>
            <button
              type="button"
              disabled={findMatches.length === 0}
              onClick={() => stepFindMatch(-1)}
              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border disabled:opacity-40"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={findMatches.length === 0}
              onClick={() => stepFindMatch(1)}
              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border disabled:opacity-40"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFindOpen(false)}
              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded"
              style={{ color: 'var(--mo-fg-muted)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Explicit Self-Explanatory Blame Header Strip */}
        {activeTab && showBlame && !editing && !activeTab.data?.binary && (
          <div
            className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1 text-[10.5px]"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'rgba(16, 185, 129, 0.06)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            <span className="truncate">
              {activeTab.blameLoading
                ? t('gitStudio.reader.blameLoading')
                : activeTab.blameError
                  ? activeTab.blameError
                  : t('gitStudio.reader.blameBanner')}
            </span>
            <button
              type="button"
              onClick={() => {
                setShowBlame(false);
                setSelectedBlame(null);
              }}
              className="mo-hover inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded"
              title={t('gitStudio.common.cancel')}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Code Surface (GPU-virtualized) */}
        <div
          ref={codeVirtual.containerRef}
          onScroll={() => {
            codeVirtual.onScroll();
            if (selectedBlame) setSelectedBlame(null);
            if (!selectionAskOpen && textSelection) setTextSelection(null);
          }}
          onMouseUp={handleCodeTextSelection}
          onKeyUp={(e) => {
            if (e.shiftKey || e.key.startsWith('Arrow')) {
              handleCodeTextSelection();
            }
          }}
          className="mo-code-hscroll min-h-0 flex-1 overflow-auto font-mono text-[12px]"
        >
          {!activeTab ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              <FileCode2 className="h-8 w-8 opacity-35" />
              <span>{t('gitStudio.reader.selectFileHint')}</span>
            </div>
          ) : activeTab.loading ? (
            <UiProcessLoader
              variant="panel"
              compactCard
              scene="code"
              title={t('gitStudio.loading.fileTitle')}
              subtitle={activeTab.path}
              steps={[
                t('gitStudio.loading.stepReadDisk'),
                t('gitStudio.loading.stepHighlight'),
              ]}
            />
          ) : activeTab.error ? (
            <div className="flex h-full items-center justify-center text-xs text-red-500">
              {activeTab.error}
            </div>
          ) : activeTab.data?.binary ? (
            <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('gitStudio.reader.binaryFile')}
            </div>
          ) : editing ? (
            <textarea
              wrap="off"
              value={activeTab.draft}
              onChange={(e) => {
                const next = e.target.value;
                setTabs((prev) =>
                  prev.map((tb) =>
                    tb.path === activeTab.path
                      ? { ...tb, draft: next, dirty: next !== (tb.data?.content ?? '') }
                      : tb,
                  ),
                );
              }}
              className="mo-code-hscroll h-full w-full resize-none overflow-auto whitespace-pre bg-transparent p-4 font-mono text-[12px] leading-[1.6] outline-none"
              style={{ color: 'var(--mo-fg-primary)' }}
              spellCheck={false}
            />
          ) : markdownPreview && !editing && activeTab.data && !activeTab.data.binary && isMarkdownPath(activeTab.path) ? (
            <div
              data-testid="reader-markdown-preview"
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openCodeContextMenu(e.clientX, e.clientY, 0, window.getSelection()?.toString() ?? '');
              }}
              className="mx-auto max-w-4xl px-6 py-5 font-sans text-[13.5px] leading-[1.7]"
              style={{ color: 'var(--mo-fg-primary)' }}
            >
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  h1: ({ children }) => (
                    <h1
                      className="mb-3 border-b pb-1.5 text-xl font-bold"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      {children}
                    </h1>
                  ),
                  h2: ({ children }) => (
                    <h2
                      className="mb-2 mt-5 border-b pb-1 text-lg font-semibold"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      {children}
                    </h2>
                  ),
                  h3: ({ children }) => <h3 className="mb-1.5 mt-4 text-base font-semibold">{children}</h3>,
                  p: ({ children }) => <p className="my-2">{children}</p>,
                  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-6">{children}</ul>,
                  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-6">{children}</ol>,
                  blockquote: ({ children }) => (
                    <blockquote
                      className="my-3 border-l-2 pl-3 italic"
                      style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {children}
                    </blockquote>
                  ),
                  pre: ({ children }) => (
                    <pre
                      className="my-3 overflow-x-auto rounded-lg border p-3 font-mono text-[12px] leading-[1.55]"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-surface)',
                      }}
                    >
                      {children}
                    </pre>
                  ),
                  code: ({ className, children }) =>
                    className ? (
                      <code className={className}>{children}</code>
                    ) : (
                      <code
                        className="rounded px-1 py-0.5 font-mono text-[12px]"
                        style={{ backgroundColor: 'var(--mo-bg-surface)' }}
                      >
                        {children}
                      </code>
                    ),
                  table: ({ children }) => {
                    const grid = extractTableGridFromChildren(children);
                    const layout = computeMarkdownTableColumnLayout(grid, 760);
                    return (
                      <div className="my-3 overflow-x-auto">
                        <table
                          className="mo-md-table w-full border-collapse text-xs"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            ...(layout.columnCount > 0
                              ? {
                                  tableLayout: 'fixed' as const,
                                  minWidth:
                                    layout.minTableWidthPx > 0
                                      ? `${layout.minTableWidthPx}px`
                                      : undefined,
                                }
                              : {}),
                          }}
                        >
                          {layout.columnCount > 0 && (
                            <colgroup>
                              {layout.widthsPct.map((pct, idx) => (
                                <col key={idx} style={{ width: `${pct.toFixed(3)}%` }} />
                              ))}
                            </colgroup>
                          )}
                          {children}
                        </table>
                      </div>
                    );
                  },
                  th: ({ children }) => (
                    <th
                      className="border px-2.5 py-1.5 text-left align-top font-semibold break-words [overflow-wrap:anywhere]"
                      style={{
                        borderColor: 'var(--mo-border-default)',
                        backgroundColor: 'var(--mo-bg-surface)',
                      }}
                    >
                      {children}
                    </th>
                  ),
                  td: ({ children }) => (
                    <td
                      className="border px-2.5 py-1.5 align-top break-words [overflow-wrap:anywhere]"
                      style={{ borderColor: 'var(--mo-border-default)' }}
                    >
                      {children}
                    </td>
                  ),
                }}
              >
                {activeTab.dirty ? activeTab.draft : activeTab.data.content}
              </ReactMarkdown>
            </div>
          ) : (
            <div className="min-w-full">
              {activeTab.data?.truncated && (
                <div className="sticky left-0 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-700 dark:text-amber-300">
                  {t('gitStudio.reader.truncated')}
                </div>
              )}
              <div
                className="relative min-w-full"
                style={{
                  height: `${codeVirtual.totalHeight}px`,
                  minWidth: `${codeContentMinWidthPx}px`,
                }}
              >
                <div className="absolute inset-x-0 top-0" style={gpuTransformStyle(codeVirtual.offsetY)}>
                  {visibleLines.map((rawLine, idx) => {
                    const ln = codeVirtual.startIndex + idx + 1;
                    const blame = hasBlameData ? blameByLine.get(ln) : undefined;
                    const prevBlame = hasBlameData && ln > 1 ? blameByLine.get(ln - 1) : undefined;
                    const sameAsPrev = Boolean(blame && prevBlame && blame.oid === prevBlame.oid);
                    const isHighlighted = highlightLine === ln;
                    const inSelection =
                      normalizedRange !== null && ln >= normalizedRange.start && ln <= normalizedRange.end;
                    const lineMatches = findOpen && findQuery ? findMatchesByLine.get(ln) ?? [] : [];
                    const barColor = blame
                      ? blame.isUncommitted
                        ? '#f59e0b'
                        : blameHeatColor(blame.authorTime, blameRange.min, blameRange.max)
                      : 'transparent';
                    return (
                      <div
                        key={ln}
                        data-code-line={ln}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openCodeContextMenu(e.clientX, e.clientY, ln, window.getSelection()?.toString() ?? '');
                        }}
                        className="flex items-center"
                        style={{
                          height: `${CODE_ROW_HEIGHT}px`,
                          lineHeight: `${CODE_ROW_HEIGHT}px`,
                          backgroundColor: isHighlighted
                            ? 'rgba(245, 158, 11, 0.16)'
                            : inSelection
                              ? 'rgba(59, 130, 246, 0.12)'
                              : 'transparent',
                        }}
                      >
                        {hasBlameData && (
                          <div
                            className="relative flex h-full w-[264px] shrink-0 select-none items-center border-r pr-2 text-[10px]"
                            style={{
                              borderColor: 'var(--mo-border-default)',
                              color: blame?.isUncommitted ? '#d97706' : 'var(--mo-fg-muted)',
                            }}
                          >
                            <span
                              className="h-full w-[2.5px] shrink-0"
                              style={{ backgroundColor: barColor, opacity: sameAsPrev ? 0.35 : 0.85 }}
                            />
                            {blame && (!sameAsPrev || idx === 0) ? (
                              blame.isUncommitted ? (
                                <span className="truncate pl-2 italic">{t('gitStudio.reader.uncommitted')}</span>
                              ) : (
                                <button
                                  type="button"
                                  data-testid={`blame-jump-${ln}`}
                                  onClick={(e) => {
                                    const btnRect = e.currentTarget.getBoundingClientRect();
                                    const pane = e.currentTarget.closest('[data-testid="code-reader-pane"]');
                                    const paneRect = pane ? pane.getBoundingClientRect() : null;
                                    const paneTop = paneRect ? paneRect.top : 0;
                                    const maxTop = paneRect ? Math.max(48, paneRect.height - 165) : 400;
                                    const relTop = Math.min(maxTop, Math.max(48, btnRect.bottom - paneTop + 4));
                                    setSelectedBlame({ line: blame, top: relTop });
                                  }}
                                  className="mo-hover flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 pl-2 text-left"
                                  title={`${blame.shortOid} · ${blame.author} · ${formatShortDate(blame.authorTime)}\n${blame.summary}`}
                                >
                                  <span className="max-w-[68px] shrink-0 truncate font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                                    {blame.author}
                                  </span>
                                  <span className="shrink-0 opacity-75">
                                    {formatShortDate(blame.authorTime)}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate opacity-70">
                                    · {blame.summary}
                                  </span>
                                </button>
                              )
                            ) : (
                              <span className="block pl-2 opacity-20">&nbsp;</span>
                            )}
                          </div>
                        )}
                        <span
                          onClick={(e) => handleLineClick(ln, e.shiftKey)}
                          className="w-12 shrink-0 cursor-pointer select-none border-r px-2 text-right text-[10.5px]"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            color: inSelection ? '#2563eb' : 'var(--mo-fg-muted)',
                          }}
                        >
                          {ln}
                        </span>
                        {renderLineWithFindMatches(rawLine, lineMatches, codeLang)}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Symbol Outline Popover (⌘⇧O) */}
        {outlineOpen && activeTab?.data && !activeTab.data.binary && (
          <div
            data-testid="reader-outline-popover"
            className="absolute right-3 top-20 z-40 w-[300px] overflow-hidden rounded-xl border shadow-2xl"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              boxShadow: '0 18px 42px rgba(0,0,0,0.24)',
            }}
          >
            <div
              className="flex items-center gap-2 border-b px-2.5 py-2"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <ListTree className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--mo-fg-muted)' }} />
              <input
                value={outlineQuery}
                onChange={(e) => setOutlineQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setOutlineOpen(false);
                  if (e.key === 'Enter' && filteredSymbols.length > 0) {
                    const sym = filteredSymbols[0];
                    setHighlightLine(sym.line);
                    codeVirtual.scrollToIndex(sym.line - 1, 'center');
                    setOutlineOpen(false);
                  }
                }}
                placeholder={t('gitStudio.reader.outlinePlaceholder')}
                autoFocus
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: 'var(--mo-fg-primary)' }}
              />
              <button
                type="button"
                onClick={() => setOutlineOpen(false)}
                className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-1">
              {filteredSymbols.length === 0 ? (
                <div className="py-6 text-center text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('gitStudio.reader.outlineEmpty')}
                </div>
              ) : (
                filteredSymbols.map((sym, idx) => {
                  const badge = symbolKindBadge(sym.kind);
                  return (
                    <button
                      key={`${sym.line}:${sym.name}:${idx}`}
                      type="button"
                      onClick={() => {
                        setHighlightLine(sym.line);
                        codeVirtual.scrollToIndex(sym.line - 1, 'center');
                        setOutlineOpen(false);
                      }}
                      className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left text-[11.5px]"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      <span
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded font-mono text-[9.5px] font-bold"
                        style={{ color: badge.color, backgroundColor: `${badge.color}1f` }}
                      >
                        {badge.label}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-mono">{sym.name}</span>
                      <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        :{sym.line}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Floating Text-Selection Analysis & Search Popover */}
        {textSelection && activeTab?.data && !activeTab.data.binary && !editing && (
          <CodeSelectionPopover
            selection={textSelection}
            filePath={activeTab.path}
            paneWidth={readerPaneRef.current?.clientWidth || 720}
            paneHeight={readerPaneRef.current?.clientHeight || 540}
            isZh={isZh}
            canAskAi={Boolean(onSendToChat)}
            canSearch={Boolean(rootPath)}
            customInputOpen={selectionAskOpen}
            onOpenCustomInput={setSelectionAskOpen}
            onTriggerAi={handleSendTextSelectionToChat}
            onTriggerSearch={(q) => {
              setGlobalSearchMode('text');
              setGlobalSearchSeed(q);
              setGlobalSearchOpen(true);
              setSelectionAskOpen(false);
              setTextSelection(null);
            }}
            onCopyRef={() => {
              const loc = formatPathWithLine(
                activeTab.path,
                textSelection.startLine,
                textSelection.endLine,
              );
              const payload = `\`${loc}\`\n\n\`\`\`${codeLang ?? ''}\n${textSelection.text}\n\`\`\``;
              void copyTextToClipboard(payload);
              onNotify(t('gitStudio.reader.copiedCode'));
            }}
            onClose={() => {
              setSelectionAskOpen(false);
              setTextSelection(null);
            }}
          />
        )}

        {/* Floating Selection Action Bar */}
        {normalizedRange && !textSelection && activeTab?.data && !activeTab.data.binary && !editing && (
          <div
            data-testid="reader-selection-bar"
            className="absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs shadow-xl"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              boxShadow: '0 10px 30px rgba(0,0,0,0.22)',
            }}
          >
            <span className="font-mono text-[11px] font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('gitStudio.reader.linesSelected', {
                start: normalizedRange.start,
                end: normalizedRange.end,
              })}
            </span>
            <span className="h-3.5 w-px" style={{ backgroundColor: 'var(--mo-border-default)' }} />
            {onSendToChat && (
              <button
                type="button"
                onClick={handleSendSelectionToChat}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <MessageSquarePlus className="h-3 w-3" />
                <span>{t('gitStudio.reader.askAi')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                const snippet = rawLines.slice(normalizedRange.start - 1, normalizedRange.end).join('\n');
                await copyTextToClipboard(snippet);
                onNotify(t('gitStudio.reader.copiedCode'));
              }}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              <Copy className="h-3 w-3" />
              <span>{t('gitStudio.reader.copyCode')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelStart(null);
                setSelEnd(null);
              }}
              className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full"
              style={{ color: 'var(--mo-fg-muted)' }}
              title={t('gitStudio.common.cancel')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Instant Blame Commit Popover Card (anchored inside code pane, never overlaps file tree!) */}
        {selectedBlame && activeTab && (
          <div
            data-testid="blame-commit-popover"
            className="absolute left-3 z-40 w-[340px] max-w-[calc(100%-24px)] space-y-2.5 rounded-xl border p-3.5 shadow-2xl"
            style={{
              top: `${Math.max(48, selectedBlame.top)}px`,
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              boxShadow: '0 18px 42px rgba(0,0,0,0.28)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-mono text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  <span className="rounded px-1.5 py-0.5 font-semibold" style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-primary)' }}>
                    {selectedBlame.line.shortOid}
                  </span>
                  <span>{selectedBlame.line.author}</span>
                  <span>·</span>
                  <span>{formatShortDate(selectedBlame.line.authorTime)}</span>
                </div>
                <div className="mt-1.5 text-xs font-medium leading-snug" style={{ color: 'var(--mo-fg-primary)' }}>
                  {selectedBlame.line.summary}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBlame(null)}
                className="mo-hover inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <button
                type="button"
                data-testid="blame-popover-view-diff"
                onClick={() => {
                  const oid = selectedBlame.line.oid;
                  const path = activeTab.path;
                  setSelectedBlame(null);
                  onJumpToCommit(oid, path);
                }}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
              >
                <span>{t('gitStudio.reader.viewFileDiffInLog')}</span>
                <ArrowRight className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  await copyTextToClipboard(selectedBlame.line.oid);
                  onNotify(t('gitStudio.log.copiedOid', { oid: selectedBlame.line.shortOid }));
                }}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <Copy className="h-3 w-3" />
                <span>{t('gitStudio.log.copyOid')}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <CodeGlobalSearchModal
        open={globalSearchOpen}
        rootPath={rootPath}
        initialMode={globalSearchMode}
        initialQuery={globalSearchSeed}
        activeDirScope={activeDirScope}
        recentPaths={recentTabPaths}
        onClose={() => setGlobalSearchOpen(false)}
        onOpenFile={(path, line) => void openFile(path, line)}
        onDockToSidebar={(payload) => {
          setSidebarTab('search');
          setSearchQuery(payload.query);
          setCaseSensitive(payload.caseSensitive);
          setWholeWord(payload.wholeWord);
          setIsRegex(payload.isRegex);
          setSearchIncludeGlob(payload.includeGlob);
          setSearchMatches(payload.matches);
          setSearchTruncated(payload.truncated);
          setCollapsedSearchFiles(new Set());
        }}
        onSendToChat={onSendToChat}
        onNotify={onNotify}
      />

      <UiContextMenu
        open={Boolean(tabContextMenu)}
        position={tabContextMenu ? { x: tabContextMenu.x, y: tabContextMenu.y } : null}
        items={tabContextMenuItems}
        onClose={() => setTabContextMenu(null)}
        testId="code-tab-context-menu"
      />

      <UiContextMenu
        open={Boolean(treeContextMenu)}
        position={treeContextMenu ? { x: treeContextMenu.x, y: treeContextMenu.y } : null}
        items={treeContextMenuItems}
        onClose={() => setTreeContextMenu(null)}
        testId="code-tree-context-menu"
      />

      <UiContextMenu
        open={Boolean(codeContextMenu)}
        position={codeContextMenu ? { x: codeContextMenu.x, y: codeContextMenu.y } : null}
        items={codeContextMenuItems}
        onClose={() => setCodeContextMenu(null)}
        testId="code-body-context-menu"
      />
    </div>
  );
}
