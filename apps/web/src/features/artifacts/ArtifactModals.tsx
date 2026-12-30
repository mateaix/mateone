import { useEffect, useState } from 'react';
import {
  Box,
  Boxes,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Link2,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { renderSVG } from 'uqr';
import { useI18n } from '../../i18n';
import { copyTextToClipboard } from '../../lib/clipboard';
import {
  compileBlenderArtifact,
  createArtifactFromTemplate,
  createArtifactShare,
  deleteArtifactShare,
  formatTitledShareLink,
  getArtifactShare,
  importArtifactShare,
  resolveExportUrl,
  updateShareConfig,
  type ArtifactSummary,
  type ArtifactTemplate,
  type BlenderStatus,
  type Scene3dPresetInfo,
  type ShareConfig,
} from './artifactsApi';

function ModalShell({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[88vh] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl border shadow-2xl`}
        style={{
          backgroundColor: 'var(--mo-bg-surface)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <h3 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--mo-fg-muted)' }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function TemplatePickerModal({
  open,
  templates,
  onClose,
  onCreated,
}: {
  open: boolean;
  templates: ArtifactTemplate[];
  onClose: () => void;
  onCreated: (artifactId: string) => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [folder, setFolder] = useState('');
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErr(null);
      setCreatingId(null);
    }
  }, [open]);

  const handlePick = async (tpl: ArtifactTemplate) => {
    setCreatingId(tpl.id);
    setErr(null);
    try {
      const res = await createArtifactFromTemplate({
        templateId: tpl.id,
        title: title.trim() || undefined,
        folder: folder.trim() || undefined,
      });
      setTitle('');
      setFolder('');
      onCreated(res.meta.id);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setCreatingId(null);
    }
  };

  const twoD = templates.filter((x) => x.category !== '3d');
  const threeD = templates.filter((x) => x.category === '3d');

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={t('artifacts.modal.templateTitle')}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('artifacts.modal.optionalTitle')}
            className="rounded-xl border px-3 py-2 text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
          <input
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            placeholder={t('artifacts.modal.optionalFolder')}
            className="rounded-xl border px-3 py-2 text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
        </div>

        {err && (
          <div
            className="rounded-xl border px-3 py-2 text-xs"
            style={{
              backgroundColor: 'var(--mo-diff-error-bg)',
              borderColor: 'var(--mo-diff-error-border)',
              color: 'var(--mo-diff-error-fg)',
            }}
          >
            {err}
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
            <Boxes className="h-3.5 w-3.5" style={{ color: 'var(--mo-accent-primary)' }} />
            <span>{t('artifacts.modal.category3d')}</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {threeD.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                disabled={creatingId !== null}
                onClick={() => void handlePick(tpl)}
                className="mo-hover group flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition hover:border-[var(--mo-border-focus)] disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {tpl.supportsBlender ? (
                      <Boxes className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
                    ) : (
                      <Box className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
                    )}
                    <span>{tpl.name}</span>
                  </span>
                  {creatingId === tpl.id && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--mo-accent-primary)' }} />
                  )}
                </div>
                <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {tpl.description}
                </p>
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('artifacts.modal.category2d')}</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {twoD.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                disabled={creatingId !== null}
                onClick={() => void handlePick(tpl)}
                className="mo-hover flex cursor-pointer flex-col items-start gap-1 rounded-xl border p-3 text-left transition disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {tpl.name}
                  </span>
                  {creatingId === tpl.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                </div>
                <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                  {tpl.description}
                </p>
              </button>
            ))}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}

export function BlenderSceneWizardModal({
  open,
  blender,
  presets,
  onClose,
  onCreated,
}: {
  open: boolean;
  blender: BlenderStatus | null;
  presets: Scene3dPresetInfo[];
  onClose: () => void;
  onCreated: (artifactId: string) => void;
}) {
  const { t } = useI18n();
  const [preset, setPreset] = useState(presets[0]?.id || 'architectural_pavilion');
  const [title, setTitle] = useState('');
  const [lighting, setLighting] = useState('sunset');
  const [renderPreview, setRenderPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErr(null);
      setBusy(false);
      if (presets[0]) setPreset(presets[0].id);
    }
  }, [open, presets]);

  const handleCreate = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (blender?.available) {
        const res = await compileBlenderArtifact({
          preset,
          title: title.trim() || undefined,
          lighting,
          renderPreview,
          label: `Blender preset: ${preset}`,
        });
        onCreated(res.publish.meta.id);
      } else {
        const res = await createArtifactFromTemplate({
          templateId: 'scene3d',
          title: title.trim() || undefined,
        });
        onCreated(res.meta.id);
      }
      setTitle('');
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={t('artifacts.modal.blenderTitle')}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div
          className="flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: blender?.available ? 'var(--mo-diff-badge-add-bg)' : 'var(--mo-warning-bg)',
            borderColor: blender?.available
              ? 'color-mix(in srgb, var(--mo-diff-badge-add-fg) 25%, transparent)'
              : 'var(--mo-warning-border)',
            color: blender?.available ? 'var(--mo-diff-badge-add-fg)' : 'var(--mo-warning-fg)',
          }}
        >
          <span className="font-medium">
            {blender?.available
              ? `${blender.version || 'Blender'} · ${t('artifacts.blenderReady')}`
              : t('artifacts.blenderFallbackWebgl')}
          </span>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11.5px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('artifacts.modal.sceneTitle')}
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('artifacts.modal.sceneTitlePlaceholder')}
            className="w-full rounded-xl border px-3 py-2 text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[11.5px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('artifacts.modal.choosePreset')}
          </label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {presets.map((p) => {
              const selected = p.id === preset;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPreset(p.id);
                    setLighting(p.defaultLighting);
                  }}
                  className="cursor-pointer rounded-xl border p-3 text-left transition"
                  style={{
                    backgroundColor: selected
                      ? 'color-mix(in srgb, var(--mo-accent-primary) 10%, var(--mo-bg-canvas))'
                      : 'var(--mo-bg-canvas)',
                    borderColor: selected ? 'var(--mo-accent-primary)' : 'var(--mo-border-default)',
                  }}
                >
                  <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                    {p.name}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--mo-fg-muted)' }}>
                    {p.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {(['studio', 'sunset', 'night', 'clay'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLighting(l)}
                className="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-medium capitalize"
                style={{
                  backgroundColor: lighting === l ? 'var(--mo-send-bg)' : 'var(--mo-bg-canvas)',
                  borderColor: lighting === l ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                  color: lighting === l ? 'var(--mo-send-fg)' : 'var(--mo-fg-muted)',
                }}
              >
                {l}
              </button>
            ))}
          </div>
          {blender?.available && (
            <label className="flex cursor-pointer items-center gap-2 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              <input
                type="checkbox"
                checked={renderPreview}
                onChange={(e) => setRenderPreview(e.target.checked)}
              />
              <span>{t('artifacts.modal.renderPreviewPng')}</span>
            </label>
          )}
        </div>

        {err && (
          <div
            className="rounded-xl border px-3 py-2 text-xs"
            style={{
              backgroundColor: 'var(--mo-diff-error-bg)',
              borderColor: 'var(--mo-diff-error-border)',
              color: 'var(--mo-diff-error-fg)',
            }}
          >
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="mo-hover cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-medium"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-muted)',
            }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCreate()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Boxes className="h-3.5 w-3.5" />}
            <span>
              {busy
                ? t('artifacts.modal.compiling3d')
                : blender?.available
                  ? t('artifacts.modal.compileBlender')
                  : t('artifacts.modal.createWebgl3d')}
            </span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function ShareArtifactModal({
  item,
  onClose,
  onUpdated,
}: {
  item: ArtifactSummary | null;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { t } = useI18n();
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [bundleUrl, setBundleUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setErr(null);
    setShareUrl(null);
    setBundleUrl(null);
    void getArtifactShare(item.meta.id)
      .then((res) => {
        if (res.share && res.shareUrl) {
          setShareUrl(res.shareUrl);
          setBundleUrl(res.bundleUrl || null);
        }
      })
      .catch(() => {});
  }, [item]);

  if (!item) return null;

  const qrSvg = shareUrl ? renderSVG(shareUrl, { border: 1, pixelSize: 4 }) : null;

  const handleEnable = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await createArtifactShare(item.meta.id, true);
      setShareUrl(res.shareUrl);
      setBundleUrl(res.bundleUrl);
      await copyTextToClipboard(formatTitledShareLink(item.meta.title, res.shareUrl));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      onUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    setErr(null);
    try {
      await deleteArtifactShare(item.meta.id);
      setShareUrl(null);
      setBundleUrl(null);
      onUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={true}
      onClose={onClose}
      title={`${t('artifacts.modal.shareTitle')} · ${item.meta.title}`}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        <div
          className="rounded-xl border p-3.5 text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-muted)',
          }}
        >
          <div className="mb-1 flex items-center gap-1.5 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--mo-diff-badge-add-fg)' }} />
            <span>{t('artifacts.modal.shareSafetyTitle')}</span>
          </div>
          {t('artifacts.modal.shareSafetyDesc')}
        </div>

        {shareUrl ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={shareUrl}
                className="flex-1 rounded-xl border px-3 py-2 font-mono text-[11.5px] outline-none"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              />
              <button
                type="button"
                onClick={async () => {
                  await copyTextToClipboard(formatTitledShareLink(item.meta.title, shareUrl));
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
                className="mo-hover inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl border px-3 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5" style={{ color: 'var(--mo-diff-badge-add-fg)' }} />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copied ? t('artifacts.copied') : t('artifacts.copy')}</span>
              </button>
              <a
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                data-open-external="true"
                className="mo-hover inline-flex h-9 w-9 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
                title={t('artifacts.openInTab')}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            {qrSvg && (
              <div className="flex items-center gap-4 rounded-xl border p-3" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}>
                <div
                  className="h-28 w-28 shrink-0 overflow-hidden rounded-lg bg-white p-1.5"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
                <div className="space-y-1.5 text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
                  <div className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                    {t('artifacts.modal.qrHint')}
                  </div>
                  {bundleUrl && (
                    <button
                      type="button"
                      onClick={() => void copyTextToClipboard(bundleUrl)}
                      className="mo-hover inline-flex cursor-pointer items-center gap-1 text-[11px] underline-offset-2 hover:underline"
                      style={{ color: 'var(--mo-accent-primary)' }}
                    >
                      <Link2 className="h-3 w-3" />
                      <span>{t('artifacts.modal.copyBundleUrl')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <a
                  href={resolveExportUrl(item.meta.id, 'html')}
                  className="mo-hover inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>HTML</span>
                </a>
                <a
                  href={resolveExportUrl(item.meta.id, 'zip')}
                  className="mo-hover inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>ZIP</span>
                </a>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStop()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--mo-diff-error-bg)',
                  borderColor: 'var(--mo-diff-error-border)',
                  color: 'var(--mo-diff-error-fg)',
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('artifacts.modal.stopShare')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <a
                href={resolveExportUrl(item.meta.id, 'html')}
                className="mo-hover inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('artifacts.exportHtml')}</span>
              </a>
              <a
                href={resolveExportUrl(item.meta.id, 'zip')}
                className="mo-hover inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>{t('artifacts.exportZip')}</span>
              </a>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnable()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
              <span>{t('artifacts.modal.createShareLink')}</span>
            </button>
          </div>
        )}

        {err && (
          <div
            className="rounded-xl border px-3 py-2 text-xs"
            style={{
              backgroundColor: 'var(--mo-diff-error-bg)',
              borderColor: 'var(--mo-diff-error-border)',
              color: 'var(--mo-diff-error-fg)',
            }}
          >
            {err}
          </div>
        )}
      </div>
    </ModalShell>
  );
}

export function ImportShareModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (artifactId: string) => void;
}) {
  const { t } = useI18n();
  const [raw, setRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErr(null);
      setBusy(false);
    }
  }, [open]);

  const handleImport = async () => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setBusy(true);
    setErr(null);
    try {
      let res;
      if (trimmed.startsWith('{')) {
        res = await importArtifactShare({ bundle: JSON.parse(trimmed) });
      } else {
        res = await importArtifactShare({ url: trimmed });
      }
      setRaw('');
      onImported(res.meta.id);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={t('artifacts.modal.importTitle')}
      maxWidth="max-w-lg"
    >
      <div className="space-y-3.5">
        <div
          className="flex items-start gap-2 rounded-xl border p-3 text-xs"
          style={{
            backgroundColor: 'var(--mo-diff-badge-add-bg)',
            borderColor: 'color-mix(in srgb, var(--mo-diff-badge-add-fg) 25%, transparent)',
            color: 'var(--mo-diff-badge-add-fg)',
          }}
        >
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t('artifacts.modal.importSecurityNote')}</span>
        </div>
        <textarea
          rows={4}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder={t('artifacts.modal.importPlaceholder')}
          className="w-full rounded-xl border p-3 font-mono text-xs outline-none"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-primary)',
          }}
        />
        {err && (
          <div
            className="rounded-xl border px-3 py-2 text-xs"
            style={{
              backgroundColor: 'var(--mo-diff-error-bg)',
              borderColor: 'var(--mo-diff-error-border)',
              color: 'var(--mo-diff-error-fg)',
            }}
          >
            {err}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="mo-hover cursor-pointer rounded-xl border px-3.5 py-2 text-xs"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={busy || !raw.trim()}
            onClick={() => void handleImport()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{t('artifacts.importLink')}</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function ShareServerConfigModal({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: ShareConfig;
  onClose: () => void;
  onSaved: (next: ShareConfig) => void;
}) {
  const { t } = useI18n();
  const [publicBaseUrl, setPublicBaseUrl] = useState(initial.publicBaseUrl || '');
  const [customShareServer, setCustomShareServer] = useState(initial.customShareServer || '');
  const [lanEnabled, setLanEnabled] = useState(Boolean(initial.lanEnabled));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setPublicBaseUrl(initial.publicBaseUrl || '');
      setCustomShareServer(initial.customShareServer || '');
      setLanEnabled(Boolean(initial.lanEnabled));
    }
  }, [open, initial]);

  const handleSave = async () => {
    setBusy(true);
    try {
      const saved = await updateShareConfig({
        publicBaseUrl: publicBaseUrl.trim() || undefined,
        customShareServer: customShareServer.trim() || undefined,
        lanEnabled,
      });
      onSaved(saved);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={t('artifacts.modal.shareConfigTitle')}
      maxWidth="max-w-lg"
    >
      <div className="space-y-3.5">
        <div className="space-y-1">
          <label className="text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('artifacts.modal.publicBaseUrl')}
          </label>
          <input
            value={publicBaseUrl}
            onChange={(e) => setPublicBaseUrl(e.target.value)}
            placeholder="http://192.168.1.100:19080"
            className="w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('artifacts.modal.customShareServer')}
          </label>
          <input
            value={customShareServer}
            onChange={(e) => setCustomShareServer(e.target.value)}
            placeholder="https://artifacts.your-team.example.com"
            className="w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none"
            style={{
              backgroundColor: 'var(--mo-bg-canvas)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs" style={{ color: 'var(--mo-fg-primary)' }}>
          <input
            type="checkbox"
            checked={lanEnabled}
            onChange={(e) => setLanEnabled(e.target.checked)}
          />
          <span>{t('artifacts.modal.enableLanShare')}</span>
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="mo-hover cursor-pointer rounded-xl border px-3.5 py-2 text-xs"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{t('common.save')}</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
