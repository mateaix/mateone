import {
  CheckCircle2,
  Download,
  MessageSquare,
  Play,
  Plug,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiModal, UiStatusToggle } from '../../components/ui';
import type { PlaygroundMcpTool } from './McpToolPlaygroundModal';

export interface PluginDetailData {
  pluginId: string;
  name: string;
  version: string;
  schemaVersion: number;
  category?: string;
  license?: string;
  sourceModule?: string;
  description?: string;
  tools: string[];
  permissions: string[];
  installedId?: string;
  enabled?: boolean;
  canInstallCatalog?: boolean;
}

export function PluginDetailModal({
  plugin,
  rustMcpTools,
  busy = false,
  onClose,
  onInstall,
  onToggleEnabled,
  onUninstall,
  onOpenPlayground,
  onLaunchToolInChat,
}: {
  plugin: PluginDetailData | null;
  rustMcpTools: PlaygroundMcpTool[];
  busy?: boolean;
  onClose: () => void;
  onInstall?: () => void;
  onToggleEnabled?: () => void;
  onUninstall?: () => void;
  onOpenPlayground?: (tool: PlaygroundMcpTool) => void;
  onLaunchToolInChat?: (toolName: string) => void;
}) {
  const { t } = useI18n();
  if (!plugin) return null;

  const liveToolMap = new Map(rustMcpTools.map((tl) => [tl.name, tl]));
  const displaySource = plugin.sourceModule?.replace(/^builtin\//, '');

  return (
    <UiModal
      open={Boolean(plugin)}
      onClose={onClose}
      title={plugin.name}
      subtitle={`${plugin.pluginId}@${plugin.version}`}
      size="lg"
    >
      <div data-testid="plugin-detail-modal" className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: 'var(--mo-bg-surface)',
              borderColor: 'var(--mo-border-default)',
            }}
          >
            <Plug className="h-4 w-4" style={{ color: 'var(--mo-fg-primary)' }} />
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {plugin.category && (
              <span
                className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                style={{
                  backgroundColor: 'var(--mo-pill-bg)',
                  color: 'var(--mo-fg-secondary)',
                }}
              >
                {plugin.category}
              </span>
            )}
            {plugin.license && (
              <span
                className="rounded-full border px-2 py-0.5 text-[10.5px]"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-muted)',
                }}
              >
                {plugin.license}
              </span>
            )}
            {displaySource && (
              <span
                className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-muted)',
                }}
              >
                {displaySource}
              </span>
            )}
          </div>
        </div>

        {plugin.description && (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
            {plugin.description}
          </p>
        )}

        {/* Declared Tools */}
        <div className="space-y-2">
          <div
            className="flex items-center gap-1.5 text-[11px] font-semibold"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            <Wrench className="h-3.5 w-3.5 opacity-75" />
            <span>
              {t('marketplace.detailTools')} ({plugin.tools.length})
            </span>
          </div>
          {plugin.tools.length === 0 ? (
            <div
              className="rounded-xl border px-3 py-2 text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-muted)',
              }}
            >
              {t('marketplace.detailNoTools')}
            </div>
          ) : (
            <div
              className="divide-y rounded-xl border"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
              }}
            >
              {plugin.tools.map((toolName) => {
                const live = liveToolMap.get(toolName);
                return (
                  <div
                    key={toolName}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-mono text-[11.5px] font-medium">
                        {toolName}
                      </span>
                      {live && (
                        <span
                          className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium"
                          style={{
                            backgroundColor: 'rgba(16,185,129,0.12)',
                            color: '#059669',
                          }}
                        >
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          <span>{t('marketplace.detailLiveBadge')}</span>
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {live && onOpenPlayground && (
                        <button
                          type="button"
                          onClick={() => onOpenPlayground(live)}
                          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[10.5px] font-medium"
                          style={{
                            borderColor: 'var(--mo-border-default)',
                            backgroundColor: 'var(--mo-bg-canvas)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        >
                          <Play className="h-2.5 w-2.5" />
                          <span>{t('marketplace.detailTryTool')}</span>
                        </button>
                      )}
                      {live && onLaunchToolInChat && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onLaunchToolInChat(toolName);
                          }}
                          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-[10.5px] font-medium"
                          style={{
                            backgroundColor: 'var(--mo-send-bg)',
                            color: 'var(--mo-send-fg)',
                          }}
                        >
                          <MessageSquare className="h-2.5 w-2.5" />
                          <span>{t('marketplace.detailUseInChat')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Permissions */}
        <div className="space-y-2">
          <div
            className="flex items-center gap-1.5 text-[11px] font-semibold"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            <ShieldCheck className="h-3.5 w-3.5 opacity-75" />
            <span>
              {t('marketplace.detailPermissions')} ({plugin.permissions.length})
            </span>
          </div>
          {plugin.permissions.length === 0 ? (
            <div className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('marketplace.detailNoPermissions')}
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {plugin.permissions.map((perm) => (
                <span
                  key={perm}
                  className="rounded-full border px-2.5 py-0.5 font-mono text-[10.5px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  {perm}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {plugin.installedId ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onUninstall?.();
                  onClose();
                }}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium text-red-500 transition-colors hover:bg-red-500/10 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('common.delete')}</span>
              </button>
              <UiStatusToggle
                enabled={Boolean(plugin.enabled)}
                label={plugin.enabled ? t('marketplace.enabled') : t('marketplace.disabled')}
                onClick={() => onToggleEnabled?.()}
              />
            </>
          ) : (
            <>
              <span className="text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                Manifest v{plugin.schemaVersion}
              </span>
              {plugin.canInstallCatalog && onInstall && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onInstall();
                    onClose();
                  }}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--mo-send-bg)',
                    color: 'var(--mo-send-fg)',
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('marketplace.install')}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </UiModal>
  );
}
