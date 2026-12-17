import { Check, Save, SlidersHorizontal } from 'lucide-react';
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
  return (
    <section
      data-testid="im-defaults-card"
      className="rounded-2xl border p-4"
      style={{
        backgroundColor: 'var(--mo-bg-elevated)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4" style={{ color: 'var(--mo-fg-secondary)' }} />
          <div>
            <h3 className="text-sm font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {t('im.defaultsTitle')}
            </h3>
            <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('im.defaultsSubtitle')}
            </p>
          </div>
        </div>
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
    </section>
  );
}
