import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Save, SlidersHorizontal } from 'lucide-react';
import {
  UiButton,
  UiInput,
  UiSegmentedControl,
  UiSelect,
  type UiSelectOption,
} from '../../components/ui';
import { useI18n } from '../../i18n';
import type { GroupPolicy, ImDefaultsConfig } from './imCatalog';

export function ImDefaultsCard({
  defaultsCfg,
  setDefaultsCfg,
  defaultsSaving,
  defaultsSavedAt,
  botSelectOptions,
  onSave,
}: {
  defaultsCfg: ImDefaultsConfig;
  setDefaultsCfg: React.Dispatch<React.SetStateAction<ImDefaultsConfig>>;
  defaultsSaving: boolean;
  defaultsSavedAt: number | null;
  botSelectOptions: UiSelectOption[];
  onSave: () => void;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  const selectedBotLabel = defaultsCfg.defaultBotId
    ? botSelectOptions.find((o) => o.value === defaultsCfg.defaultBotId)?.label ??
      t('im.defaultsSummaryAuto')
    : t('im.defaultsSummaryAuto');

  const policyLabel =
    defaultsCfg.groupPolicy === 'always'
      ? t('im.policyAlways')
      : defaultsCfg.groupPolicy === 'dm_only'
        ? t('im.policyDmOnlyShort')
        : t('im.policyMentionShort');

  const chunkLabel = defaultsCfg.autoChunk
    ? t('im.defaultsSummaryChunkOn')
    : t('im.defaultsSummaryChunkOff');

  const dirBase = defaultsCfg.defaultWorkingDir?.trim()
    ? defaultsCfg.defaultWorkingDir.trim().replace(/\/+$/, '').split('/').pop()
    : '';

  const summaryParts = [selectedBotLabel, policyLabel, chunkLabel, dirBase].filter(Boolean);

  return (
    <section
      data-testid="im-defaults-card"
      className="rounded-2xl border"
      style={{
        backgroundColor: 'var(--mo-bg-elevated)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <button
        type="button"
        data-testid="im-defaults-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-left transition-colors"
      >
        <div className="flex min-w-0 items-center gap-2">
          <SlidersHorizontal
            className="h-4 w-4 shrink-0"
            style={{ color: 'var(--mo-fg-secondary)' }}
          />
          <span className="text-sm font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('im.defaultsTitle')}
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="truncate text-xs"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            {summaryParts.join(' · ')}
          </span>
          {expanded ? (
            <ChevronDown
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--mo-fg-muted)' }}
            />
          ) : (
            <ChevronRight
              className="h-4 w-4 shrink-0"
              style={{ color: 'var(--mo-fg-muted)' }}
            />
          )}
        </div>
      </button>

      {expanded && (
        <div
          data-testid="im-defaults-body"
          className="space-y-3 border-t p-4"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('im.defaultsSubtitle')}
            </p>
            <UiButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={onSave}
              disabled={defaultsSaving}
              className="gap-1.5"
            >
              {defaultsSavedAt && !defaultsSaving ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {defaultsSaving
                ? t('im.saving')
                : defaultsSavedAt
                  ? t('im.saved')
                  : t('im.saveDefaults')}
            </UiButton>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('im.defaultCompanion')}
              </span>
              <UiSelect
                variant="field"
                value={defaultsCfg.defaultBotId ?? ''}
                onChange={(val) =>
                  setDefaultsCfg((prev) => ({ ...prev, defaultBotId: val || null }))
                }
                options={botSelectOptions}
                ariaLabel={t('im.defaultCompanion')}
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('im.defaultWorkingDir')}
              </span>
              <UiInput
                value={defaultsCfg.defaultWorkingDir ?? ''}
                onChange={(e) =>
                  setDefaultsCfg((prev) => ({
                    ...prev,
                    defaultWorkingDir: e.target.value || null,
                  }))
                }
                placeholder="/path/to/workspace"
              />
            </label>

            <div className="space-y-1 text-xs">
              <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('im.groupReplyPolicy')}
              </span>
              <UiSegmentedControl<GroupPolicy>
                value={
                  defaultsCfg.groupPolicy === 'always' || defaultsCfg.groupPolicy === 'dm_only'
                    ? defaultsCfg.groupPolicy
                    : 'mention_only'
                }
                onChange={(val) => setDefaultsCfg((prev) => ({ ...prev, groupPolicy: val }))}
                options={[
                  { id: 'mention_only', label: t('im.policyMentionShort') },
                  { id: 'always', label: t('im.policyAlways') },
                  { id: 'dm_only', label: t('im.policyDmOnlyShort') },
                ]}
              />
            </div>

            <div className="space-y-1 text-xs">
              <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('im.autoChunkReplies')}
              </span>
              <UiSegmentedControl<'on' | 'off'>
                value={defaultsCfg.autoChunk ? 'on' : 'off'}
                onChange={(val) =>
                  setDefaultsCfg((prev) => ({ ...prev, autoChunk: val === 'on' }))
                }
                options={[
                  { id: 'on', label: t('im.toggleOn') },
                  { id: 'off', label: t('im.toggleOff') },
                ]}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
