import {
  AlertTriangle,
  Database,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Lock,
  Paperclip,
  Puzzle,
  Quote,
  Wrench,
  X,
} from 'lucide-react';
import { openAttachedFileInCodeReader, isMarkdownFilePath } from '../../lib/desktopOpenFiles';
import { getReaderPreviewKind } from '../git-studio/codeReaderPreview';
import { openGitStudio } from '../git-studio/gitStudioApi';
import { getStoredWorkspaceRoot } from './workspaceTypes';
import { openDbDrawer } from '../database/dbApi';
import {
  AppIconBadge,
  COMBO_COLOR_THEMES,
  ComboGroupBadge,
  JEWEL_COLOR_THEMES,
  getAppIconTheme,
  normalizeComboColor,
  type ComboColorId,
} from '../apps/AppIconBadge';
import { CURATED_APP_COMBOS, getAppDisplayName, resolveScenarioApps } from '../apps/appsCatalog';
import { readComboColorOverrides, readSavedAppCombos } from '../apps/appsStore';
import { useI18n } from '../../i18n';
import { formatImageBytes } from './composerImages';
import { countPasteLines } from './composerLongPaste';
import { formatQuotePreviewText } from './quoteFormatting';
import type { AttachedContextChip } from './composerPalette';

export const DETACH_CONTEXT_EVENT = 'mateone:detach-context';

export interface DetachContextEventDetail {
  key?: string;
  clearScenario?: boolean;
}

const CURATED_COMBO_DEFAULT_COLORS: Record<string, ComboColorId> = {
  'combo-product-ship': 'cobalt',
  'combo-pitch-deck': 'magenta',
  'combo-biz-review': 'teal',
};

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(139, 92, 246, ${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function resolveComboMetaForAppIds(
  appIds: readonly string[],
  isZh = true,
): {
  color: ComboColorId;
  matchedName?: string;
  summary?: string;
} {
  const sig = [...new Set(appIds.map((id) => id.trim()).filter(Boolean))].sort().join('+');
  const overrides = readComboColorOverrides();
  const saved = readSavedAppCombos().find(
    (c) => [...new Set(c.appIds)].sort().join('+') === sig,
  );
  if (saved) {
    return {
      color: normalizeComboColor(overrides[saved.id] ?? saved.color ?? 'violet'),
      matchedName: saved.name,
    };
  }
  const curated = CURATED_APP_COMBOS.find(
    (c) => [...new Set(c.appIds)].sort().join('+') === sig,
  );
  if (curated) {
    const rawColor = overrides[curated.id] ?? CURATED_COMBO_DEFAULT_COLORS[curated.id] ?? 'violet';
    return {
      color: normalizeComboColor(rawColor),
      matchedName: isZh ? curated.nameZh : curated.nameEn,
      summary: isZh ? curated.summaryZh : curated.summaryEn,
    };
  }
  return { color: 'violet' };
}

export interface ComposerAttachmentTrayProps {
  quotedText: string | null;
  onClearQuote: () => void;
  attachmentNotice?: string | null;
  onDismissAttachmentNotice?: () => void;
  imageChips: AttachedContextChip[];
  pastedTextChips: AttachedContextChip[];
  contextChips: AttachedContextChip[];
  companionRouteLabels?: Record<string, string>;
  onRemoveChip: (key: string) => void;
  onPreviewImage: (index: number) => void;
  onPreviewPastedText: (chip: AttachedContextChip) => void;
}

export function ComposerDropOverlay({ visible }: { visible: boolean }) {
  const { t } = useI18n();
  if (!visible) return null;
  return (
    <div
      data-testid="composer-drop-overlay"
      className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-1 rounded-3xl border-2 border-dashed backdrop-blur-[2px]"
      style={{
        backgroundColor: 'rgba(59, 130, 246, 0.12)',
        borderColor: 'var(--mo-accent-primary)',
        color: 'var(--mo-fg-primary)',
      }}
    >
      <div
        className="flex h-9 w-9 items-center justify-center rounded-full"
        style={{ backgroundColor: 'rgba(59, 130, 246, 0.18)', color: 'var(--mo-accent-primary)' }}
      >
        <Paperclip className="h-4 w-4" />
      </div>
      <div className="text-xs font-semibold">{t('composer.dropOverlayTitle')}</div>
      <div className="text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
        {t('composer.dropOverlaySubtitle')}
      </div>
    </div>
  );
}

export function ComposerAttachmentTray({
  quotedText,
  onClearQuote,
  attachmentNotice,
  onDismissAttachmentNotice,
  imageChips,
  pastedTextChips,
  contextChips,
  companionRouteLabels,
  onRemoveChip,
  onPreviewImage,
  onPreviewPastedText,
}: ComposerAttachmentTrayProps) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');

  return (
    <>
      {quotedText && (
        <div
          className="mb-2 flex items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          <div className="flex min-w-0 items-start gap-1.5">
            <Quote
              className="mt-0.5 h-3 w-3 shrink-0"
              style={{ color: 'var(--mo-fg-secondary)' }}
            />
            <span className="line-clamp-2 text-[11px]">
              <strong className="mr-1 font-medium">{t('chat.quoting')}:</strong>
              {formatQuotePreviewText(quotedText)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClearQuote}
            className="mo-hover shrink-0 cursor-pointer rounded p-0.5"
            aria-label="Clear quote"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {attachmentNotice && (
        <div
          role="status"
          data-testid="composer-attachment-notice"
          className="mb-2 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            borderColor: 'rgba(239, 68, 68, 0.28)',
            color: 'var(--mo-status-error)',
          }}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{attachmentNotice}</span>
          </span>
          {onDismissAttachmentNotice && (
            <button
              type="button"
              onClick={onDismissAttachmentNotice}
              className="mo-hover shrink-0 cursor-pointer rounded p-0.5"
              aria-label="Dismiss notice"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {imageChips.length > 0 && (
        <div
          data-testid="composer-image-strip"
          className="mb-2 flex flex-wrap items-center gap-2"
        >
          {imageChips.map((chip, idx) => (
            <div
              key={chip.key}
              className="group relative h-14 w-14 overflow-hidden rounded-xl border"
              style={{
                backgroundColor: 'var(--mo-bg-canvas)',
                borderColor: 'var(--mo-border-default)',
              }}
              title={`${chip.label}${chip.sizeBytes ? ` (${formatImageBytes(chip.sizeBytes)})` : ''}`}
            >
              {chip.dataUrl ? (
                <button
                  type="button"
                  onClick={() => onPreviewImage(idx)}
                  className="h-full w-full cursor-pointer overflow-hidden"
                  aria-label={t('composer.imagePreviewTitle')}
                >
                  <img
                    src={chip.dataUrl}
                    alt={chip.label}
                    className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                  />
                </button>
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <ImageIcon className="h-5 w-5" style={{ color: 'var(--mo-fg-muted)' }} />
                </div>
              )}
              <button
                type="button"
                onClick={() => onRemoveChip(chip.key)}
                className="absolute right-1 top-1 inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white opacity-90 transition-opacity hover:bg-black/85"
                aria-label={`${t('common.remove')} ${chip.label}`}
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {pastedTextChips.length > 0 && (
        <div
          data-testid="composer-pasted-text-strip"
          className="mb-2 flex flex-wrap items-center gap-1.5"
        >
          {pastedTextChips.map((chip) => {
            const lines = chip.lineCount ?? countPasteLines(chip.content ?? '');
            return (
              <div
                key={chip.key}
                className="inline-flex max-w-full items-center gap-1 rounded-xl border px-2 py-1 text-[11px]"
                style={{
                  backgroundColor: 'var(--mo-bg-canvas)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <button
                  type="button"
                  onClick={() => onPreviewPastedText(chip)}
                  className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-left"
                  title={t('composer.pastedTextPreviewTitle')}
                >
                  <FileText
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--mo-accent-primary)' }}
                  />
                  <span className="truncate font-medium">{chip.label}</span>
                  <span
                    className="shrink-0 rounded px-1.5 py-px font-mono text-[10px]"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    {t('composer.pastedTextLines', { lines })}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveChip(chip.key)}
                  className="mo-hover ml-0.5 cursor-pointer rounded-full p-0.5"
                  style={{ color: 'var(--mo-fg-muted)' }}
                  aria-label={`${t('common.remove')} ${chip.label}`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {contextChips.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {contextChips.map((chip) => {
            const routeLabel = chip.type === 'bot' ? companionRouteLabels?.[chip.key] : undefined;
            const isAppChip = chip.type === 'skill' && chip.key.startsWith('app:');
            const isAppCreatorChip = chip.type === 'skill' && chip.key === 'skill:app-creator';
            const isSkill = chip.type === 'skill';
            const isMcp = chip.type === 'mcp';
            const isDb = chip.type === 'db';
            const isLocalFile = chip.type === 'local-file';
            const isWorkspaceFile = chip.type === 'file' && Boolean(chip.path);

            const appIds = isAppChip ? chip.key.slice(4).split('+').filter(Boolean) : [];
            const resolvedApps = isAppChip ? resolveScenarioApps(appIds) : [];
            const singleApp = resolvedApps.length === 1 ? resolvedApps[0] : null;
            const isComboApp = resolvedApps.length > 1;
            const comboMeta = isComboApp ? resolveComboMetaForAppIds(appIds, isZh) : null;

            const accentHex = singleApp
              ? getAppIconTheme(singleApp.icon, singleApp.color).mid
              : comboMeta
                ? COMBO_COLOR_THEMES[comboMeta.color].mid
                : isAppCreatorChip
                  ? JEWEL_COLOR_THEMES.amber.mid
                  : null;

            const has3dBadge = Boolean(singleApp || isComboApp || isAppCreatorChip);
            const chipText = isAppCreatorChip
              ? t('hero.appCreatorChip')
              : singleApp
                ? getAppDisplayName(singleApp, isZh)
                : isComboApp && comboMeta?.matchedName
                  ? comboMeta.matchedName
                  : isSkill || isMcp || isLocalFile
                    ? chip.label
                    : isDb
                      ? `@db:${chip.label}`
                      : `@${chip.label}`;
            const chipTitle = isAppCreatorChip
              ? t('hero.appCreatorTitle')
              : isLocalFile
                ? chip.path || chip.label
                : isAppChip
                ? isComboApp && comboMeta?.matchedName
                  ? `${chip.label}${chip.path ? ` · ${chip.path}` : ''}`
                  : chip.path || chip.label
                : isSkill
                  ? t('composer.skillAttachedTip', { name: chip.path || chip.label })
                  : isMcp
                    ? t('composer.mcpAttachedTip', { name: chip.path || chip.label })
                    : routeLabel
                      ? t('composer.companionRouteTip', { route: routeLabel })
                      : undefined;
            const chipTestId = isAppCreatorChip
              ? 'skill-chip-/app-creator'
              : isSkill
                ? `skill-chip-${chip.label}`
                : isMcp
                  ? `mcp-chip-${chip.label}`
                  : isDb
                    ? `db-chip-${chip.label}`
                    : undefined;

            return (
              <span
                key={chip.key}
                data-testid={chipTestId}
                className={`inline-flex items-center gap-1.5 rounded-full border py-0.5 text-[11px] ${
                  has3dBadge ? 'pl-1 pr-2' : 'px-2'
                }`}
                style={{
                  backgroundColor: accentHex
                    ? hexToRgba(accentHex, 0.11)
                    : isSkill
                      ? 'var(--mo-tone-violet-bg)'
                      : isMcp
                        ? 'var(--mo-tone-info-bg)'
                        : isDb
                          ? 'var(--mo-tone-success-bg)'
                          : 'var(--mo-bg-elevated)',
                  borderColor: accentHex
                    ? hexToRgba(accentHex, 0.32)
                    : isSkill
                      ? 'var(--mo-tone-violet-border)'
                      : isMcp
                        ? 'var(--mo-tone-info-border)'
                        : isDb
                          ? 'var(--mo-tone-success-border)'
                          : 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
                title={chipTitle}
              >
                {singleApp ? (
                  <AppIconBadge icon={singleApp.icon} color={singleApp.color} size="xs" />
                ) : comboMeta ? (
                  <ComboGroupBadge color={comboMeta.color} size="xs" />
                ) : isAppCreatorChip ? (
                  <AppIconBadge icon="sparkles" color="amber" size="xs" />
                ) : isSkill ? (
                  <Puzzle className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-tone-violet-icon)' }} />
                ) : isMcp ? (
                  <Wrench className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-tone-info-icon)' }} />
                ) : isDb ? (
                  <Database className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-tone-success-icon)' }} />
                ) : isLocalFile || isWorkspaceFile ? (
                  <FileCode2 className="h-3 w-3 shrink-0" style={{ color: 'var(--mo-tone-accent-icon)' }} />
                ) : null}
                {isDb ? (
                  <button
                    type="button"
                    onClick={() => openDbDrawer({ tab: 'console', connectionId: chip.connectionId })}
                    className="inline-flex cursor-pointer items-center gap-1 font-mono hover:underline"
                    title={isZh ? '点击打开 SQL 控制台' : 'Open SQL console'}
                  >
                    <span>{chipText}</span>
                    {chip.environment && (
                      <span
                        className="rounded px-1 py-px font-sans text-[9px] font-semibold uppercase"
                        style={{
                          backgroundColor:
                            chip.environment === 'prod'
                              ? 'rgba(239, 68, 68, 0.16)'
                              : 'var(--mo-pill-bg)',
                          color:
                            chip.environment === 'prod'
                              ? '#ef4444'
                              : 'var(--mo-fg-secondary)',
                        }}
                      >
                        {chip.environment}
                      </span>
                    )}
                    {chip.readOnly && <Lock className="h-2.5 w-2.5 text-emerald-500" />}
                  </button>
                ) : isLocalFile ? (
                  <button
                    type="button"
                    onClick={() =>
                      void openAttachedFileInCodeReader({
                        name: chip.label,
                        path: chip.path,
                        content: chip.content,
                      })
                    }
                    className="inline-flex cursor-pointer items-center gap-1 font-mono hover:underline"
                    title={chip.path || chip.label}
                  >
                    <span>{chipText}</span>
                  </button>
                ) : isWorkspaceFile && chip.path ? (
                  <button
                    type="button"
                    onClick={() =>
                      openGitStudio({
                        rootPath: getStoredWorkspaceRoot() || '.',
                        tab: 'reader',
                        path: chip.path,
                        previewMode: getReaderPreviewKind(chip.path) !== null,
                        previewMarkdown: isMarkdownFilePath(chip.path),
                        openNonce: Date.now(),
                      })
                    }
                    className="inline-flex cursor-pointer items-center gap-1 font-mono hover:underline"
                    title={chip.path}
                  >
                    <span>{chipText}</span>
                  </button>
                ) : (
                  <span className={has3dBadge ? 'font-medium' : 'font-mono'}>{chipText}</span>
                )}
                {routeLabel && (
                  <span
                    className="rounded px-1 py-px text-[10px] font-medium"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    → {routeLabel}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onRemoveChip(chip.key);
                    if (isAppChip || isAppCreatorChip) {
                      window.dispatchEvent(
                        new CustomEvent<DetachContextEventDetail>(DETACH_CONTEXT_EVENT, {
                          detail: { key: chip.key },
                        }),
                      );
                    }
                  }}
                  className="mo-hover cursor-pointer rounded-full p-0.5"
                  style={{ color: 'var(--mo-fg-muted)' }}
                  aria-label={`${t('common.remove')} ${chipText}`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            );
          })}
        </div>
      )}
    </>
  );
}
