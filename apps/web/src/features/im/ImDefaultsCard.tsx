import { Check, Save, SlidersHorizontal } from 'lucide-react';
import {
  UiButton,
  UiInput,
  UiSegmentedControl,
  UiSelect,
  type UiSelectOption,
} from '../../components/ui';
import type { GroupPolicy, ImDefaultsConfig } from './imCatalog';

export function ImDefaultsCard({
  defaultsCfg,
  setDefaultsCfg,
  defaultsSaving,
  defaultsSavedAt,
  botSelectOptions,
  onSave,
  tr,
}: {
  defaultsCfg: ImDefaultsConfig;
  setDefaultsCfg: React.Dispatch<React.SetStateAction<ImDefaultsConfig>>;
  defaultsSaving: boolean;
  defaultsSavedAt: number | null;
  botSelectOptions: UiSelectOption[];
  onSave: () => void;
  tr: (en: string, zh: string, ko?: string) => string;
}) {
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
              {tr('Default Routing & Session Policy', 'IM 默认路由与会话策略', '기본 라우팅 및 세션 정책')}
            </h3>
            <p className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {tr(
                'Applied automatically when new IM channels are bound.',
                '新接入 IM 渠道时默认继承此伙伴、工作区目录与群聊响应策略。',
                '새 IM 채널을 연결할 때 기본 동반자·작업 폴더·그룹 정책으로 적용됩니다.',
              )}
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
            ? tr('Saving...', '保存中...', '저장 중...')
            : defaultsSavedAt
              ? tr('Saved', '已保存', '저장됨')
              : tr('Save Defaults', '保存默认配置', '기본값 저장')}
        </UiButton>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block space-y-1 text-xs">
          <span style={{ color: 'var(--mo-fg-secondary)' }}>
            {tr('Default Companion', '默认响应伙伴', '기본 동반자')}
          </span>
          <UiSelect
            variant="field"
            value={defaultsCfg.defaultBotId ?? ''}
            onChange={(val) =>
              setDefaultsCfg((prev) => ({ ...prev, defaultBotId: val || null }))
            }
            options={botSelectOptions}
            ariaLabel={tr('Default Companion', '默认响应伙伴', '기본 동반자')}
          />
        </label>

        <label className="block space-y-1 text-xs">
          <span style={{ color: 'var(--mo-fg-secondary)' }}>
            {tr('Default Working Directory', '默认工作目录', '기본 작업 디렉토리')}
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
            {tr('Group Reply Policy', '群聊触发策略', '그룹 응답 정책')}
          </span>
          <UiSegmentedControl<GroupPolicy>
            value={
              defaultsCfg.groupPolicy === 'always' || defaultsCfg.groupPolicy === 'dm_only'
                ? defaultsCfg.groupPolicy
                : 'mention_only'
            }
            onChange={(val) => setDefaultsCfg((prev) => ({ ...prev, groupPolicy: val }))}
            options={[
              { id: 'mention_only', label: tr('@Mention', '@触发', '@멘션') },
              { id: 'always', label: tr('Always', '全量', '항상') },
              { id: 'dm_only', label: tr('DM Only', '仅私聊', 'DM만') },
            ]}
          />
        </div>

        <div className="space-y-1 text-xs">
          <span className="block" style={{ color: 'var(--mo-fg-secondary)' }}>
            {tr('Auto-Chunk Long Replies', '超长消息自动分段', '긴 응답 자동 분할')}
          </span>
          <UiSegmentedControl<'on' | 'off'>
            value={defaultsCfg.autoChunk ? 'on' : 'off'}
            onChange={(val) =>
              setDefaultsCfg((prev) => ({ ...prev, autoChunk: val === 'on' }))
            }
            options={[
              { id: 'on', label: tr('Enabled', '开启', '활성') },
              { id: 'off', label: tr('Off', '关闭', '끔') },
            ]}
          />
        </div>
      </div>
    </section>
  );
}
