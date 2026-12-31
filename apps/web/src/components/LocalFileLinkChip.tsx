import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Paperclip,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { copyTextToClipboard } from '../lib/clipboard';
import { isTauriDesktop } from '../lib/connection';
import {
  dispatchOpenLocalFile,
  normalizeWorkspaceRelativePath,
  resolveAbsolutePath,
  type ParsedLocalFileRef,
} from '../lib/localPathLinks';
import { openPathInEditor, revealPathInFileManager } from '../lib/localRuntime';
import { openGitStudio } from '../features/git-studio/gitStudioApi';
import { openAttachedFileInCodeReader } from '../lib/desktopOpenFiles';
import { getStoredWorkspaceRoot } from '../features/workspace/workspaceTypes';

interface ContextMenuState {
  x: number;
  y: number;
}

export function LocalFileLinkChip({
  fileRef,
  label,
}: {
  fileRef: ParsedLocalFileRef;
  label?: string;
}) {
  const { t } = useI18n();
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isDesktop = isTauriDesktop();

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        close();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', close, true);
    };
  }, [menu]);

  const resolveLivePaths = () => {
    const liveRoot = getStoredWorkspaceRoot();
    return {
      relPath: normalizeWorkspaceRelativePath(fileRef.path, liveRoot),
      absPath: resolveAbsolutePath(fileRef.path, liveRoot),
    };
  };

  const handleOpenInspector = () => {
    const { relPath } = resolveLivePaths();
    dispatchOpenLocalFile(relPath, 'open', fileRef.line);
    setMenu(null);
  };

  const handleOpenInCodeReader = () => {
    const liveRoot = getStoredWorkspaceRoot();
    const { relPath, absPath } = resolveLivePaths();
    const hasRoot = Boolean(liveRoot && liveRoot !== '.');
    const isAbs =
      absPath.startsWith('/') || absPath.startsWith('~/') || /^[a-zA-Z]:[\\/]/.test(absPath);
    if (!hasRoot && isAbs) {
      void openAttachedFileInCodeReader({
        name: absPath.split(/[\\/]/).pop() || absPath,
        path: absPath,
      });
      setMenu(null);
      return;
    }
    openGitStudio({
      rootPath: hasRoot ? liveRoot : '',
      tab: 'reader',
      path: relPath,
      line: fileRef.line,
    });
    setMenu(null);
  };

  const handleAttach = () => {
    const { relPath } = resolveLivePaths();
    dispatchOpenLocalFile(relPath, 'attach');
    setMenu(null);
  };

  const handleCopyPath = () => {
    const { absPath } = resolveLivePaths();
    void copyTextToClipboard(fileRef.line ? `${absPath}:${fileRef.line}` : absPath);
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
      setMenu(null);
    }, 600);
  };

  const handleReveal = () => {
    const { absPath } = resolveLivePaths();
    void revealPathInFileManager(absPath);
    setMenu(null);
  };

  const handleOpenEditor = () => {
    const { absPath } = resolveLivePaths();
    void openPathInEditor(absPath, fileRef.line);
    setMenu(null);
  };

  const menuLeft = menu
    ? Math.max(8, Math.min(menu.x, (typeof window !== 'undefined' ? window.innerWidth : 1024) - 224))
    : 0;
  const menuTop = menu
    ? Math.max(8, Math.min(menu.y, (typeof window !== 'undefined' ? window.innerHeight : 768) - 208))
    : 0;

  return (
    <>
      <button
        type="button"
        data-testid="local-file-link-chip"
        onClick={handleOpenInspector}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        title={t('fileLink.tooltip')}
        className="mo-chip-file mx-0.5 inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md px-1.5 py-px align-baseline font-mono text-[12px] leading-snug"
      >
        <FileCode2 className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-chip-file-icon)' }} />
        <span className="truncate">{label ?? fileRef.displayLabel}</span>
      </button>

      {menu &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="mo-popover-panel fixed z-[80] w-52 rounded-xl border p-1 text-xs shadow-xl"
            style={{
              left: menuLeft,
              top: menuTop,
              backgroundColor: 'var(--mo-composer-bg)',
              borderColor: 'var(--mo-composer-border)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={handleOpenInspector}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              <FileCode2 className="h-3.5 w-3.5 opacity-75" />
              <span>{t('fileLink.openInspector')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleOpenInCodeReader}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              <ExternalLink className="h-3.5 w-3.5 opacity-75" />
              <span>{t('fileLink.openInCodeReader')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleAttach}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              <Paperclip className="h-3.5 w-3.5 opacity-75" />
              <span>{t('fileLink.attachContext')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={handleCopyPath}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" style={{ color: 'var(--mo-tone-success-icon)' }} />
              ) : (
                <Copy className="h-3.5 w-3.5 opacity-75" />
              )}
              <span>{copied ? t('fileLink.copiedPath') : t('fileLink.copyPath')}</span>
            </button>
            <div className="my-1 border-t" style={{ borderColor: 'var(--mo-border-default)' }} />
            {isDesktop && (
              <button
                type="button"
                role="menuitem"
                onClick={handleReveal}
                className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
              >
                <FolderOpen className="h-3.5 w-3.5 opacity-75" />
                <span>{t('fileLink.revealInFinder')}</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={handleOpenEditor}
              className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left"
            >
              <ExternalLink className="h-3.5 w-3.5 opacity-75" />
              <span>{t('fileLink.openInEditor')}</span>
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
