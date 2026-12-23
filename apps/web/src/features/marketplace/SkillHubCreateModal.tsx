import { Plus, Upload } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiInput, UiModal, UiSelect, UiTextarea } from '../../components/ui';

export interface SkillHubCreateModalProps {
  open: boolean;
  onClose: () => void;
  tab: 'plugins' | 'skills' | 'mcp';
  title: string;
  primaryCtaLabel: string;
  onSubmit: () => void;
  editingSkillSlug: string | null;
  skillSlug: string;
  setSkillSlug: (v: string) => void;
  skillName: string;
  setSkillName: (v: string) => void;
  skillSummary: string;
  setSkillSummary: (v: string) => void;
  skillMarkdown: string;
  setSkillMarkdown: (v: string) => void;
  onTriggerImportSkill: () => void;
  pluginId: string;
  setPluginId: (v: string) => void;
  pluginName: string;
  setPluginName: (v: string) => void;
  pluginVersion: string;
  setPluginVersion: (v: string) => void;
  mcpName: string;
  setMcpName: (v: string) => void;
  mcpTransport: 'stdio' | 'streamable_http' | 'sse';
  setMcpTransport: (v: 'stdio' | 'streamable_http' | 'sse') => void;
  mcpEndpoint: string;
  setMcpEndpoint: (v: string) => void;
  mcpEnvJson: string;
  setMcpEnvJson: (v: string) => void;
}

export function SkillHubCreateModal(props: SkillHubCreateModalProps) {
  const { t } = useI18n();
  const { open, onClose, tab, title, primaryCtaLabel, onSubmit } = props;

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={title}
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            {t('marketplace.cancel')}
          </button>
          <button
            type="button"
            data-testid="skillhub-modal-submit"
            onClick={onSubmit}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
            style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{primaryCtaLabel}</span>
          </button>
        </>
      }
    >
      {tab === 'skills' && (
        <div className="space-y-3 text-xs">
          {!props.editingSkillSlug && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={props.onTriggerImportSkill}
                className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              >
                <Upload className="h-3 w-3" />
                <span>{t('marketplace.importSkillFile')}</span>
              </button>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Slug</span>
              <UiInput
                value={props.skillSlug}
                disabled={Boolean(props.editingSkillSlug)}
                onChange={(e) => props.setSkillSlug(e.target.value)}
                placeholder="rust-audit"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('marketplace.fieldDisplayName')}
              </span>
              <UiInput
                value={props.skillName}
                onChange={(e) => props.setSkillName(e.target.value)}
                placeholder="Rust Audit"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('marketplace.fieldSummary')}
            </span>
            <UiTextarea
              rows={2}
              value={props.skillSummary}
              onChange={(e) => props.setSkillSummary(e.target.value)}
              placeholder={t('marketplace.fieldSummaryPlaceholder')}
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              Markdown Instructions
            </span>
            <UiTextarea
              rows={6}
              value={props.skillMarkdown}
              onChange={(e) => props.setSkillMarkdown(e.target.value)}
              className="font-mono"
            />
          </label>
        </div>
      )}

      {tab === 'plugins' && (
        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>Plugin ID</span>
            <UiInput
              value={props.pluginId}
              onChange={(e) => props.setPluginId(e.target.value)}
              placeholder="github-pr-helper"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('marketplace.fieldPluginName')}
              </span>
              <UiInput
                value={props.pluginName}
                onChange={(e) => props.setPluginName(e.target.value)}
                placeholder="GitHub PR Helper"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('marketplace.fieldVersion')}
              </span>
              <UiInput
                value={props.pluginVersion}
                onChange={(e) => props.setPluginVersion(e.target.value)}
                placeholder="1.0.0"
              />
            </label>
          </div>
        </div>
      )}

      {tab === 'mcp' && (
        <div className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('marketplace.fieldServerName')}
              </span>
              <UiInput
                value={props.mcpName}
                onChange={(e) => props.setMcpName(e.target.value)}
                placeholder="postgres-ro"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {t('marketplace.fieldTransport')}
              </span>
              <UiSelect
                variant="field"
                ariaLabel="MCP Transport"
                value={props.mcpTransport}
                onChange={(next) => props.setMcpTransport(next as 'stdio' | 'streamable_http' | 'sse')}
                options={[
                  { value: 'stdio', label: 'stdio' },
                  { value: 'streamable_http', label: 'streamable_http' },
                  { value: 'sse', label: 'sse' },
                ]}
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('marketplace.fieldEndpoint')}
            </span>
            <UiInput
              value={props.mcpEndpoint}
              onChange={(e) => props.setMcpEndpoint(e.target.value)}
              placeholder="npx -y @modelcontextprotocol/server-filesystem ."
              className="font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {t('marketplace.fieldEnvJson')}
            </span>
            <UiTextarea
              rows={3}
              value={props.mcpEnvJson}
              onChange={(e) => props.setMcpEnvJson(e.target.value)}
              placeholder='{"API_KEY":"..."}'
              className="font-mono"
            />
          </label>
        </div>
      )}
    </UiModal>
  );
}
