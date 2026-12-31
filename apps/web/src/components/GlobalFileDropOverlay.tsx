import { useCallback, useEffect, useRef, useState } from 'react';
import { FileCode2 } from 'lucide-react';
import { useI18n } from '../i18n';
import { installDesktopDragDropListener } from '../lib/desktopDragDrop';
import {
  openDroppedPathsInCodeReader,
  openHtml5FilesInCodeReader,
} from '../lib/desktopOpenFiles';

const SUPPORTED_FORMAT_CHIPS = [
  'Markdown',
  'HTML',
  'SVG',
  'JSON',
  'CSV',
  'PDF',
  'Image',
  'Code',
];

export function GlobalFileDropOverlay() {
  const { t } = useI18n();
  const [active, setActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const dragDepthRef = useRef(0);

  const showSkippedToast = useCallback(
    (skipped: string[]) => {
      if (skipped.length === 0) return;
      const msg = t('dropOpen.unsupportedToast', {
        files: skipped.slice(0, 3).join(', ') + (skipped.length > 3 ? ` +${skipped.length - 3}` : ''),
      });
      setToast(msg);
      window.setTimeout(() => {
        setToast((prev) => (prev === msg ? null : prev));
      }, 3600);
    },
    [t],
  );

  // Tauri native drag-drop (global fallback when no scoped view like Chat/SFTP claims it)
  useEffect(() => {
    return installDesktopDragDropListener({
      priority: 'global',
      onEnter: () => setActive(true),
      onLeave: () => setActive(false),
      onDrop: (paths) => {
        setActive(false);
        void openDroppedPathsInCodeReader(paths).then(({ skipped }) => {
          showSkippedToast(skipped);
        });
      },
    });
  }, [showSkippedToast]);

  // Browser HTML5 drag-drop fallback (ignores events already handled by scoped zones)
  useEffect(() => {
    const isFileDrag = (e: DragEvent) =>
      Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));

    const onDragEnter = (e: DragEvent) => {
      if (e.defaultPrevented || !isFileDrag(e)) return;
      dragDepthRef.current += 1;
      setActive(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (e.defaultPrevented || !isFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setActive(true);
    };
    const onDragLeave = () => {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setActive(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      dragDepthRef.current = 0;
      setActive(false);
      if (e.defaultPrevented || !e.dataTransfer?.files?.length) return;
      e.preventDefault();
      void openHtml5FilesInCodeReader(e.dataTransfer.files).then(({ skipped }) => {
        showSkippedToast(skipped);
      });
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [showSkippedToast]);

  return (
    <>
      {active && (
        <div
          data-testid="global-code-reader-drop-overlay"
          className="pointer-events-none fixed inset-3 z-[80] flex items-center justify-center rounded-2xl border-2 border-dashed backdrop-blur-[2px] transition-opacity"
          style={{
            borderColor: 'var(--mo-tone-accent-border)',
            backgroundColor: 'color-mix(in srgb, var(--mo-tone-accent-bg) 72%, transparent)',
          }}
        >
          <div
            className="flex max-w-md flex-col items-center gap-3 rounded-2xl border px-7 py-5 text-center shadow-lg"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-strong)',
            }}
          >
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: 'var(--mo-tone-accent-bg)',
                borderColor: 'var(--mo-tone-accent-border)',
                color: 'var(--mo-tone-accent-icon)',
              }}
            >
              <FileCode2 className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {t('dropOpen.title')}
              </div>
              <p className="text-xs" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('dropOpen.subtitle')}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {SUPPORTED_FORMAT_CHIPS.map((label) => (
                <span
                  key={label}
                  className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-chip-file-bg)',
                    borderColor: 'var(--mo-chip-file-border)',
                    color: 'var(--mo-chip-file-fg)',
                  }}
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[85] rounded-xl border px-3.5 py-2 text-xs font-medium shadow-md"
          style={{
            backgroundColor: 'var(--mo-tone-warning-bg)',
            borderColor: 'var(--mo-tone-warning-border)',
            color: 'var(--mo-tone-warning-fg)',
          }}
        >
          {toast}
        </div>
      )}
    </>
  );
}
