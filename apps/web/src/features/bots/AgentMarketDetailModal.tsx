import {
  ArrowUpRight,
  Brain,
  Check,
  Download,
  Loader2,
  MessageSquare,
  Plug,
  Plus,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiModal } from '../../components/ui';
import type { EnterpriseRolePack } from '../../lib/enterpriseP2';

export function AgentMarketDetailModal({
  pack,
  displayName,
  displayDesc,
  hired,
  busy = false,
  installedPluginIds,
  installableToolIds,
  installingToolId = null,
  onInstallTool,
  onSelectStarterPrompt,
  onClose,
  onHireAndChat,
  onChatNow,
}: {
  pack: EnterpriseRolePack | null;
  displayName: string;
  displayDesc: string;
  hired: boolean;
  busy?: boolean;
  installedPluginIds: ReadonlySet<string>;
  installableToolIds?: ReadonlySet<string>;
  installingToolId?: string | null;
  onInstallTool?: (pluginId: string) => void;
  onSelectStarterPrompt?: (prompt: string) => void;
  onClose: () => void;
  onHireAndChat: () => void;
  onChatNow?: () => void;
}) {
  const { t, locale } = useI18n();
  if (!pack) return null;

  const isZh = locale === 'zh-CN';
  const instructionsText = isZh && pack.systemInstructionsZh ? pack.systemInstructionsZh : pack.systemInstructions;
  const skills = pack.recommendedSkills ?? [];
  const tools = pack.recommendedTools ?? [];
  const remembers = isZh && pack.remembersZh?.length ? pack.remembersZh : (pack.remembers ?? []);
  const starters =
    isZh && pack.starterPromptsZh?.length ? pack.starterPromptsZh : pack.starterPrompts;

  return (
    <UiModal
      open={Boolean(pack)}
      onClose={onClose}
      title={`${pack.emoji} ${displayName}`}
      subtitle={t(`rolePacks.dept.${pack.department}`)}
      size="lg"
    >
      <div data-testid="agent-market-detail-modal" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="min-w-0 flex-1 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
            {displayDesc}
          </p>
          <button
            type="button"
            data-testid="agent-market-detail-cta"
            disabled={busy}
            onClick={() => {
              if (hired && onChatNow) {
                onChatNow();
                onClose();
              } else {
                onHireAndChat();
              }
            }}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--mo-send-bg)',
              color: 'var(--mo-send-fg)',
            }}
          >
            {hired ? (
              <>
                <MessageSquare className="h-3.5 w-3.5" />
                <span>{t('rolePacks.chatNowBtn')}</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                <span>{t('rolePacks.hireAndChatBtn')}</span>
              </>
            )}
          </button>
        </div>

        {/* Role & Instructions */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Sparkles className="h-3.5 w-3.5 opacity-75" />
            <span>{t('rolePacks.sectionRole')}</span>
          </div>
          <div
            className="rounded-xl border px-3 py-2.5 text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-secondary)',
            }}
          >
            {instructionsText}
          </div>
        </div>

        {/* Recommended Skills */}
        {skills.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <Wrench className="h-3.5 w-3.5 opacity-75" />
              <span>
                {t('rolePacks.sectionSkills')} · {skills.length}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {skills.map((slug) => (
                <span
                  key={slug}
                  className="rounded-full border px-2.5 py-0.5 font-mono text-[10.5px]"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  /{slug}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Recommended Tools / Plugins with live installation check */}
        {tools.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <Plug className="h-3.5 w-3.5 opacity-75" />
              <span>{t('rolePacks.sectionTools')}</span>
            </div>
            <ul
              className="divide-y rounded-xl border"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              {tools.map((toolId) => {
                const isInstalled = installedPluginIds.has(toolId);
                const canInstall = !isInstalled && Boolean(installableToolIds?.has(toolId) && onInstallTool);
                const isInstalling = installingToolId === toolId;
                return (
                  <li
                    key={toolId}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <span className="truncate font-mono text-[11.5px]" style={{ color: 'var(--mo-fg-primary)' }}>
                      {toolId}
                    </span>
                    {isInstalled ? (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: 'rgba(16,185,129,0.12)',
                          color: '#059669',
                        }}
                      >
                        <Check className="h-2.5 w-2.5" />
                        <span>{t('rolePacks.toolInstalled')}</span>
                      </span>
                    ) : canInstall ? (
                      <button
                        type="button"
                        data-testid={`agent-market-install-tool-${toolId}`}
                        disabled={Boolean(installingToolId)}
                        onClick={() => onInstallTool?.(toolId)}
                        className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium transition-colors disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--mo-bg-canvas)',
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        {isInstalling ? (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        ) : (
                          <Download className="h-2.5 w-2.5" />
                        )}
                        <span>
                          {isInstalling
                            ? t('rolePacks.installingToolBtn')
                            : t('rolePacks.installToolBtn')}
                        </span>
                      </button>
                    ) : (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: 'var(--mo-pill-bg)',
                          color: 'var(--mo-fg-muted)',
                        }}
                      >
                        <span>{t('rolePacks.toolNotInstalled')}</span>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Memory Focus */}
        {remembers.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <Brain className="h-3.5 w-3.5 opacity-75" />
              <span>{t('rolePacks.sectionRemembers')}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {remembers.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full px-2.5 py-0.5 text-[10.5px]"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Starter Prompts */}
        {starters.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
                {t('rolePacks.sectionStarters')}
              </div>
              {onSelectStarterPrompt && (
                <span className="text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {t('rolePacks.starterClickHint')}
                </span>
              )}
            </div>
            <div className="space-y-1">
              {starters.map((prompt, idx) => (
                <button
                  key={prompt}
                  type="button"
                  data-testid={`agent-market-starter-${idx}`}
                  disabled={busy}
                  onClick={() => onSelectStarterPrompt?.(prompt)}
                  className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11.5px] transition-colors disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--mo-bg-canvas)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <span className="min-w-0 flex-1">{prompt}</span>
                  {onSelectStarterPrompt && (
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-50" />
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </UiModal>
  );
}
