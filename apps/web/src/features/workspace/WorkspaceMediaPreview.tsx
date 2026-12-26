import { useEffect, useState } from 'react';
import { Box, ExternalLink, FolderOpen, Maximize2, Minimize2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  buildRawWorkspaceFileUrl,
  openWorkspaceFileNative,
} from '../../lib/localRuntime';
import { getBinaryFileLabel, type WorkspaceFilePreviewKind } from './filePreviewKind';
import { Workspace3dModelPreview } from './Workspace3dModelPreview';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface WorkspaceMediaPreviewProps {
  workspaceRoot: string;
  relativePath: string;
  sizeBytes: number;
  kind: Extract<WorkspaceFilePreviewKind, 'image' | 'model3d' | 'binary'>;
  revision?: number;
}

export function WorkspaceMediaPreview({
  workspaceRoot,
  relativePath,
  sizeBytes,
  kind,
  revision = 0,
}: WorkspaceMediaPreviewProps) {
  const { t } = useI18n();
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [imgError, setImgError] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const rawUrl = buildRawWorkspaceFileUrl(workspaceRoot, relativePath, revision);

  useEffect(() => {
    setImgDims(null);
    setImgError(false);
    setZoomed(false);
    setActionError(null);
  }, [relativePath, revision]);

  const handleOpenNative = async (reveal: boolean) => {
    setActionError(null);
    try {
      await openWorkspaceFileNative(workspaceRoot, relativePath, reveal);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  if (kind === 'model3d') {
    return (
      <div className="flex h-full min-h-[360px] flex-col gap-2">
        <div className="min-h-0 flex-1">
          <Workspace3dModelPreview url={rawUrl} relativePath={relativePath} revision={revision} />
        </div>
        {actionError && (
          <div className="rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-[10px] text-red-400">
            {actionError}
          </div>
        )}
      </div>
    );
  }

  if (kind === 'image') {
    return (
      <div className="flex h-full min-h-[300px] flex-col gap-2">
        <div
          className="relative flex min-h-[260px] flex-1 items-center justify-center overflow-auto rounded-md border p-2"
          style={{
            borderColor: 'var(--mo-border-default)',
            backgroundImage:
              'linear-gradient(45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.12) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.12) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.12) 75%)',
            backgroundSize: '16px 16px',
            backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
          }}
        >
          {imgError ? (
            <div className="text-center text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('inspector.imageLoadFailed')}
            </div>
          ) : (
            <img
              src={rawUrl}
              alt={relativePath}
              data-testid="inspector-image-preview"
              onLoad={(e) => {
                const el = e.currentTarget;
                setImgDims({ w: el.naturalWidth, h: el.naturalHeight });
              }}
              onError={() => setImgError(true)}
              onClick={() => setZoomed((z) => !z)}
              className={
                zoomed
                  ? 'max-w-none cursor-zoom-out rounded shadow-sm'
                  : 'max-h-[460px] max-w-full cursor-zoom-in rounded object-contain shadow-sm'
              }
            />
          )}
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          <div className="flex items-center gap-2">
            {imgDims && (
              <span className="tabular-nums">
                {imgDims.w} × {imgDims.h} px
              </span>
            )}
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="mo-hover inline-flex h-5 cursor-pointer items-center gap-1 rounded border px-1.5 font-sans"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {zoomed ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
              <span>{zoomed ? t('inspector.fitScreen') : t('inspector.actualSize')}</span>
            </button>
          </div>
          {actionError && <span className="truncate text-red-400">{actionError}</span>}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="inspector-binary-card"
      className="flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-xl border p-6 text-center"
      style={{
        borderColor: 'var(--mo-border-default)',
        backgroundColor: 'var(--mo-bg-surface)',
      }}
    >
      <div
        className="flex h-12 w-12 items-center justify-center rounded-2xl border"
        style={{
          borderColor: 'var(--mo-border-default)',
          backgroundColor: 'var(--mo-bg-elevated)',
          color: 'var(--mo-accent-primary)',
        }}
      >
        <Box className="h-6 w-6" />
      </div>
      <div className="space-y-1">
        <div
          className="inline-flex items-center rounded-full px-2 py-0.5 font-sans text-[10px] font-semibold"
          style={{
            backgroundColor: 'var(--mo-pill-bg)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {getBinaryFileLabel(relativePath)}
        </div>
        <div className="max-w-[280px] truncate font-sans text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
          {relativePath.split('/').pop() ?? relativePath}
        </div>
        <div className="font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
          {formatBytes(sizeBytes)} · {relativePath}
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2 font-sans">
        <button
          type="button"
          data-testid="inspector-open-native-btn"
          onClick={() => void handleOpenNative(false)}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-opacity hover:opacity-90"
          style={{
            backgroundColor: 'var(--mo-send-bg)',
            color: 'var(--mo-send-fg)',
          }}
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{t('inspector.openNative')}</span>
        </button>
        <button
          type="button"
          data-testid="inspector-reveal-native-btn"
          onClick={() => void handleOpenNative(true)}
          className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium"
          style={{
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>{t('inspector.revealNative')}</span>
        </button>
      </div>
      {actionError && (
        <div className="max-w-full rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[10px] text-red-400">
          {actionError}
        </div>
      )}
    </div>
  );
}
