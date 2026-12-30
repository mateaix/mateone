import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  FolderCheck,
  Globe,
  Layers,
  Printer,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import { HtmlPreviewLightboxModal } from '../../components/MarkdownHtmlPreviewBlock';
import { publishArtifact } from '../artifacts/artifactsApi';
import { saveProjectDeliverable } from '../projects/projectsApi';
import { extractProjectWorktreeInfo, findProjectByRootPath } from '../projects/projectsStore';
import { getStoredWorkspaceRoot } from './workspaceTypes';
import {
  buildStandaloneDocumentHtml,
  downloadTextFile,
  extractDeliverablesFromMessage,
  formatBytesCompact,
  printMarkdownAsPdf,
  slugifyDeliverableFilename,
  wrapHtmlForSandboxPreview,
  type HtmlDeliverable,
} from './deliverableArtifacts';

export function DeliverableArtifactCard({ content }: { content: string }) {
  const { t } = useI18n();
  const [previewItem, setPreviewItem] = useState<HtmlDeliverable | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedArtifactMap, setSavedArtifactMap] = useState<Record<string, string>>({});
  const [archivedMap, setArchivedMap] = useState<Record<string, 'saving' | 'saved' | 'error'>>({});
  const currentRoot = getStoredWorkspaceRoot();
  const activeProject = useMemo(
    () => findProjectByRootPath(currentRoot),
    [content, currentRoot],
  );
  const archiveRoot = activeProject
    ? (extractProjectWorktreeInfo(currentRoot) ? currentRoot : activeProject.rootPath)
    : null;

  const handleArchive = async (id: string, filename: string, body: string) => {
    if (!archiveRoot) return;
    setArchivedMap((prev) => ({ ...prev, [id]: 'saving' }));
    try {
      await saveProjectDeliverable({
        root: archiveRoot,
        filename,
        content: body,
        autoCheckpoint: true,
      });
      setArchivedMap((prev) => ({ ...prev, [id]: 'saved' }));
    } catch {
      setArchivedMap((prev) => ({ ...prev, [id]: 'error' }));
      window.setTimeout(() => {
        setArchivedMap((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }, 2500);
    }
  };

  const items = useMemo(
    () =>
      extractDeliverablesFromMessage(content, {
        htmlTitle: t('deliverable.htmlFallbackTitle'),
        docTitle: t('deliverable.docFallbackTitle'),
      }),
    [content, t],
  );

  if (items.length === 0) return null;

  return (
    <>
      <div
        data-testid="deliverable-artifact-card"
        className="mt-2.5 space-y-2"
      >
        {items.map((item) => {
          if (item.kind === 'html') {
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-accent-primary)',
                    }}
                  >
                    <Globe className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div
                      className="truncate text-[12.5px] font-medium"
                      style={{ color: 'var(--mo-fg-primary)' }}
                    >
                      {item.title}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {t('deliverable.htmlMeta', { size: formatBytesCompact(item.sizeBytes) })}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="deliverable-preview-btn"
                    onClick={() => setPreviewItem(item)}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--mo-send-bg)',
                      color: 'var(--mo-send-fg)',
                    }}
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('deliverable.livePreview')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="deliverable-download-html-btn"
                    onClick={() =>
                      downloadTextFile(
                        slugifyDeliverableFilename(item.title, 'html'),
                        wrapHtmlForSandboxPreview(item.code),
                        'text/html;charset=utf-8',
                      )
                    }
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: 'var(--mo-bg-canvas)',
                      borderColor: 'var(--mo-border-default)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    <Download className="h-3 w-3" />
                    <span>{t('deliverable.downloadHtml')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="deliverable-save-artifact-btn"
                    onClick={async () => {
                      const existing = savedArtifactMap[item.id];
                      if (existing) {
                        window.history.pushState(null, '', `/artifacts?id=${encodeURIComponent(existing)}`);
                        window.dispatchEvent(new PopStateEvent('popstate'));
                        return;
                      }
                      try {
                        const res = await publishArtifact({
                          html: wrapHtmlForSandboxPreview(item.code),
                          title: item.title,
                          kind: 'web',
                          agent: 'chat-deliverable',
                          label: 'Saved from Chat',
                        });
                        setSavedArtifactMap((prev) => ({ ...prev, [item.id]: res.meta.id }));
                      } catch {
                        // silent fallback if local runtime unavailable
                      }
                    }}
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: savedArtifactMap[item.id] ? 'var(--mo-tone-accent-bg)' : 'var(--mo-bg-canvas)',
                      borderColor: savedArtifactMap[item.id] ? 'var(--mo-tone-accent-border)' : 'var(--mo-border-default)',
                      color: savedArtifactMap[item.id] ? 'var(--mo-tone-accent-fg)' : 'var(--mo-fg-primary)',
                    }}
                  >
                    <Layers className="h-3 w-3" />
                    <span>
                      {savedArtifactMap[item.id]
                        ? t('artifacts.openInStudio')
                        : t('artifacts.saveToHub')}
                    </span>
                  </button>
                  {activeProject && (
                    <button
                      type="button"
                      disabled={archivedMap[item.id] === 'saving'}
                      onClick={() =>
                        void handleArchive(
                          item.id,
                          slugifyDeliverableFilename(item.title, 'html'),
                          wrapHtmlForSandboxPreview(item.code),
                        )
                      }
                      className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium disabled:opacity-60"
                      style={{
                        backgroundColor:
                          archivedMap[item.id] === 'saved'
                            ? 'var(--mo-tone-success-bg)'
                            : archivedMap[item.id] === 'error'
                              ? 'var(--mo-tone-danger-bg)'
                              : 'var(--mo-bg-canvas)',
                        borderColor:
                          archivedMap[item.id] === 'saved'
                            ? 'var(--mo-tone-success-border)'
                            : archivedMap[item.id] === 'error'
                              ? 'var(--mo-tone-danger-border)'
                              : 'var(--mo-border-default)',
                        color:
                          archivedMap[item.id] === 'saved'
                            ? 'var(--mo-tone-success-fg)'
                            : archivedMap[item.id] === 'error'
                              ? 'var(--mo-tone-danger-fg)'
                              : 'var(--mo-fg-primary)',
                      }}
                    >
                      <FolderCheck className="h-3 w-3" />
                      <span>
                        {archivedMap[item.id] === 'saved'
                          ? t('deliverable.archived')
                          : archivedMap[item.id] === 'error'
                            ? t('deliverable.archiveFailed')
                            : t('deliverable.archiveToProject')}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          }

          const isCopied = copiedId === item.id;
          return (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <FileText className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div
                    className="truncate text-[12.5px] font-medium"
                    style={{ color: 'var(--mo-fg-primary)' }}
                  >
                    {item.title}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                    {t('deliverable.docMeta', {
                      sections: item.sectionCount,
                      chars: item.charCount,
                    })}
                    {item.diagramCount > 0 &&
                      ` · ${t('deliverable.docDiagrams', { count: item.diagramCount })}`}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="deliverable-export-md-btn"
                  onClick={() =>
                    downloadTextFile(
                      slugifyDeliverableFilename(item.title, 'md'),
                      item.markdown,
                      'text/markdown;charset=utf-8',
                    )
                  }
                  className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <Download className="h-3 w-3" />
                  <span>{t('deliverable.exportMd')}</span>
                </button>
                <button
                  type="button"
                  data-testid="deliverable-export-html-btn"
                  onClick={() =>
                    downloadTextFile(
                      slugifyDeliverableFilename(item.title, 'html'),
                      buildStandaloneDocumentHtml(item.title, item.markdown),
                      'text/html;charset=utf-8',
                    )
                  }
                  className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <FileCode2 className="h-3 w-3" />
                  <span>{t('deliverable.exportHtml')}</span>
                </button>
                <button
                  type="button"
                  data-testid="deliverable-print-pdf-btn"
                  onClick={() => printMarkdownAsPdf(item.title, item.markdown)}
                  className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  <Printer className="h-3 w-3" />
                  <span>{t('deliverable.printPdf')}</span>
                </button>
                <button
                  type="button"
                  data-testid="deliverable-copy-doc-btn"
                  onClick={() => {
                    void copyTextToClipboard(item.markdown);
                    setCopiedId(item.id);
                    window.setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1500);
                  }}
                  className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  {isCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{isCopied ? t('chat.copied') : t('deliverable.copyDoc')}</span>
                </button>
                {activeProject && (
                  <button
                    type="button"
                    disabled={archivedMap[item.id] === 'saving'}
                    onClick={() =>
                      void handleArchive(
                        item.id,
                        slugifyDeliverableFilename(item.title, 'md'),
                        item.markdown,
                      )
                    }
                    className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium disabled:opacity-60"
                    style={{
                      backgroundColor:
                        archivedMap[item.id] === 'saved'
                          ? 'var(--mo-tone-success-bg)'
                          : archivedMap[item.id] === 'error'
                            ? 'var(--mo-tone-danger-bg)'
                            : 'var(--mo-bg-canvas)',
                      borderColor:
                        archivedMap[item.id] === 'saved'
                          ? 'var(--mo-tone-success-border)'
                          : archivedMap[item.id] === 'error'
                            ? 'var(--mo-tone-danger-border)'
                            : 'var(--mo-border-default)',
                      color:
                        archivedMap[item.id] === 'saved'
                          ? 'var(--mo-tone-success-fg)'
                          : archivedMap[item.id] === 'error'
                            ? 'var(--mo-tone-danger-fg)'
                            : 'var(--mo-fg-primary)',
                    }}
                  >
                    <FolderCheck className="h-3 w-3" />
                    <span>
                      {archivedMap[item.id] === 'saved'
                        ? t('deliverable.archived')
                        : archivedMap[item.id] === 'error'
                          ? t('deliverable.archiveFailed')
                          : t('deliverable.archiveToProject')}
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <HtmlPreviewLightboxModal
        open={Boolean(previewItem)}
        title={previewItem?.title ?? ''}
        code={previewItem?.code ?? ''}
        onClose={() => setPreviewItem(null)}
      />
    </>
  );
}
