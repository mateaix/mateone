import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  Lock,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import { getConnectionConfig } from '../../lib/connection';
import { useI18n } from '../../i18n';
import { UiStatusBadge, UiStatusToggle } from '../../components/ui';
import { normalizeMcpDisplayEndpoint } from './skillMarkdownParser';
import { findAppsUsingMcpServer, type ScenarioAppDef } from '../apps/appsCatalog';
import { PluginCardLinkedApps } from './PluginLinkedAppsStrip';
import { McpDuplicateBanner } from './McpDuplicateBanner';
import type { PlaygroundMcpTool } from './McpToolPlaygroundModal';
import type { McpConfigModalMode } from './McpServerConfigModal';
import type {
  CatalogMcpTemplateLike,
  McpDuplicateConflict,
  McpServerView,
} from './mcpConfigParser';

export interface McpTemplateCardItem extends CatalogMcpTemplateLike {
  category: string;
  description: string;
  descriptionZh: string;
  license: string;
  defaultSeed: boolean;
}

export function McpHubPanel({
  rustMcpOnline,
  rustMcpTools,
  servers,
  duplicates,
  templates,
  customApps,
  testingServerId,
  busyKey,
  onOpenConfigModal,
  onConnectTemplate,
  onTestServer,
  onToggleServer,
  onDeleteServer,
  onOpenBuiltinPlayground,
  onOpenServerPlayground,
  onLaunchInChat,
  onLaunchAppInChat,
}: {
  rustMcpOnline: boolean;
  rustMcpTools: PlaygroundMcpTool[];
  servers: McpServerView[];
  duplicates?: readonly McpDuplicateConflict[];
  templates: McpTemplateCardItem[];
  customApps?: readonly ScenarioAppDef[];
  testingServerId: string | null;
  busyKey: string | null;
  onOpenConfigModal: (mode: McpConfigModalMode, opts?: { editing?: McpServerView; template?: McpTemplateCardItem }) => void;
  onConnectTemplate: (item: McpTemplateCardItem) => void;
  onTestServer: (server: McpServerView) => void;
  onToggleServer: (server: McpServerView) => void;
  onDeleteServer: (id: string) => void;
  onOpenBuiltinPlayground: (toolName: string) => void;
  onOpenServerPlayground: (server: McpServerView, toolName: string) => void;
  onLaunchInChat?: (params: { mcpTool?: string; mcpServerId?: string }) => void;
  onLaunchAppInChat?: (app: ScenarioAppDef) => void;
}) {
  const { t, locale } = useI18n();
  const preferZh = locale.toLowerCase().startsWith('zh');
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const localMcpUrl = getConnectionConfig().localMcpUrl;

  function isSelfGateway(s: McpServerView): boolean {
    return /rust mcp gateway/i.test(s.name) || /127\.0\.0\.1:8084|localhost:8084/i.test(s.endpointOrCommand);
  }

  function isGuidedTemplate(item: McpTemplateCardItem): boolean {
    return Boolean(item.envHint?.trim()) || item.id === 'mcp-filesystem';
  }

  return (
    <div className="space-y-6">
      {/* Foolproof Quick-Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="mcp-quick-import-local"
            onClick={() => onOpenConfigModal('import')}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('marketplace.mcpModeImport')}</span>
          </button>
          <button
            type="button"
            data-testid="mcp-quick-paste-json"
            onClick={() => onOpenConfigModal('paste')}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            <span>{t('marketplace.mcpModePaste')}</span>
          </button>
          <button
            type="button"
            data-testid="mcp-quick-manual-add"
            onClick={() => onOpenConfigModal('form')}
            className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('marketplace.mcpManualConfig')}</span>
          </button>
        </div>
      </div>

      {/* Duplicate MCP Conflict Guard */}
      <McpDuplicateBanner
        conflicts={duplicates ?? []}
        onDisableMateOne={(serverId) => {
          const target = servers.find((x) => x.id === serverId);
          if (target && target.enabled) onToggleServer(target);
        }}
      />

      {/* Live Rust MCP Gateway Banner */}
      {rustMcpOnline && (
        <div
          className="rounded-2xl border p-4 text-xs"
          style={{ backgroundColor: 'var(--mo-composer-bg)', borderColor: 'var(--mo-border-default)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
              >
                <Wrench className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-primary)' }} />
              </span>
              <span>{t('marketplace.rustMcpBanner', { count: rustMcpTools.length })}</span>
              <UiStatusBadge active label={t('marketplace.online')} />
            </div>
            <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {localMcpUrl}/mcp
            </span>
          </div>
          {rustMcpTools.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {rustMcpTools.map((tl) => (
                <button
                  key={tl.name}
                  type="button"
                  data-testid={`mcp-tool-pill-${tl.name}`}
                  onClick={() => onOpenBuiltinPlayground(tl.name)}
                  className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px]"
                  style={{
                    borderColor: 'var(--mo-border-default)',
                    backgroundColor: 'var(--mo-bg-surface)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                  title={tl.description || t('marketplace.testTool')}
                >
                  <Play className="h-2.5 w-2.5 opacity-70" />
                  <span>{tl.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Connected MCP Servers */}
      {servers.length > 0 && (
        <div className="space-y-2.5">
          <div className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
            {t('marketplace.connectedMcpCount', { count: servers.length })}
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {servers.map((s) => {
              const selfGw = isSelfGateway(s);
              const discoveredTools = selfGw ? rustMcpTools : (s.cachedTools ?? []);
              const isTesting = testingServerId === s.id;
              const isExpanded = Boolean(expandedTools[s.id]);
              const isConnected = selfGw ? rustMcpOnline : s.lastProbeStatus === 'connected';
              const isError = !selfGw && s.lastProbeStatus === 'error';

              return (
                <div
                  key={s.id}
                  data-testid={`mcp-server-card-${s.id}`}
                  className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                  style={{
                    backgroundColor: 'var(--mo-composer-bg)',
                    borderColor: isError ? 'rgba(239, 68, 68, 0.35)' : 'var(--mo-border-default)',
                  }}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                          style={{ backgroundColor: 'var(--mo-bg-elevated)' }}
                        >
                          <Server className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold">{s.name}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className="inline-block rounded-full px-2 py-0.5 font-mono text-[10px]"
                              style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                            >
                              {s.transport}
                            </span>
                            {isConnected ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                                style={{ backgroundColor: 'rgba(16, 185, 129, 0.14)', color: 'rgb(16, 185, 129)' }}
                              >
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                {t('marketplace.mcpConnectedTools', { count: discoveredTools.length })}
                              </span>
                            ) : isError ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                                style={{ backgroundColor: 'rgba(239, 68, 68, 0.14)', color: 'rgb(239, 68, 68)' }}
                              >
                                {t('marketplace.mcpStatusError')}
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px]"
                                style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-muted)' }}
                              >
                                {t('marketplace.mcpStatusUntested')}
                              </span>
                            )}
                            {!selfGw && s.enabled && isConnected && (
                              <span
                                className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px]"
                                style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-secondary)' }}
                              >
                                {t('marketplace.mcpReadyForClis')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {!selfGw && (
                          <button
                            type="button"
                            onClick={() => onOpenConfigModal('form', { editing: s })}
                            className="cursor-pointer rounded-lg p-1 text-[var(--mo-fg-muted)] transition-colors hover:bg-[var(--mo-bg-elevated)] hover:text-[var(--mo-fg-primary)]"
                            aria-label={`Edit ${s.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteServer(s.id)}
                          className="cursor-pointer rounded-lg p-1 text-[var(--mo-fg-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
                          aria-label={`Delete ${s.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p
                      className="truncate font-mono text-[11px]"
                      style={{ color: 'var(--mo-fg-muted)' }}
                      title={normalizeMcpDisplayEndpoint(s, localMcpUrl)}
                    >
                      {normalizeMcpDisplayEndpoint(s, localMcpUrl)}
                    </p>

                    {s.hasEnvSecret && (
                      <div
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                        style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-secondary)' }}
                      >
                        <Lock className="h-2.5 w-2.5 text-emerald-500" />
                        <span className="font-mono">
                          {(s.envKeys ?? []).length > 0 ? s.envKeys!.join(', ') : t('marketplace.encryptedEnv')}
                        </span>
                      </div>
                    )}

                    {isError && s.lastProbeError && (
                      <div
                        className="rounded-xl border px-2.5 py-1.5 text-[10px] leading-relaxed"
                        style={{
                          backgroundColor: 'rgba(239, 68, 68, 0.08)',
                          borderColor: 'rgba(239, 68, 68, 0.25)',
                          color: 'var(--mo-status-error)',
                        }}
                      >
                        {s.lastProbeError}
                      </div>
                    )}

                    <PluginCardLinkedApps
                      apps={findAppsUsingMcpServer(
                        { name: s.name, endpointOrCommand: s.endpointOrCommand, cachedTools: s.cachedTools },
                        customApps,
                      )}
                      onLaunchApp={onLaunchAppInChat}
                    />

                    {!selfGw && discoveredTools.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTools((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                          }
                          className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-medium"
                          style={{ color: 'var(--mo-fg-secondary)' }}
                        >
                          {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                          <span>{t('marketplace.mcpViewToolsCount', { count: discoveredTools.length })}</span>
                        </button>
                        {isExpanded && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {discoveredTools.map((tl) => (
                              <button
                                key={tl.name}
                                type="button"
                                onClick={() => onOpenServerPlayground(s, tl.name)}
                                className="mo-hover inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]"
                                style={{
                                  borderColor: 'var(--mo-border-default)',
                                  backgroundColor: 'var(--mo-bg-surface)',
                                  color: 'var(--mo-fg-primary)',
                                }}
                                title={tl.description || t('marketplace.testTool')}
                              >
                                <Play className="h-2 w-2 opacity-70" />
                                <span>{tl.name}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div
                    className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5"
                    style={{ borderColor: 'var(--mo-border-default)' }}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selfGw && rustMcpTools.length > 0 ? (
                        <button
                          type="button"
                          data-testid="mcp-test-tools-btn"
                          onClick={() =>
                            onOpenBuiltinPlayground(
                              rustMcpTools.find((tl) => tl.name === 'mateone_echo')?.name ??
                                rustMcpTools[0].name,
                            )
                          }
                          className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium"
                          style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                        >
                          <Play className="h-2.5 w-2.5" />
                          <span>{t('marketplace.testTool')}</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            data-testid={`mcp-test-btn-${s.id}`}
                            disabled={isTesting}
                            onClick={() => onTestServer(s)}
                            className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium disabled:opacity-50"
                            style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                          >
                            <RefreshCw className={`h-2.5 w-2.5 ${isTesting ? 'animate-spin' : ''}`} />
                            <span>{t('marketplace.mcpTestConnection')}</span>
                          </button>
                          {onLaunchInChat && s.enabled && (
                            <button
                              type="button"
                              onClick={() => onLaunchInChat({ mcpServerId: s.id })}
                              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium"
                              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                            >
                              <MessageSquare className="h-2.5 w-2.5" />
                              <span>{t('marketplace.useInChat')}</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                    <UiStatusToggle
                      enabled={s.enabled}
                      label={s.enabled ? t('marketplace.enabled') : t('marketplace.disabled')}
                      onClick={() => onToggleServer(s)}
                      testId={`mcp-toggle-${s.id}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Recommended MCP Templates */}
      {templates.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--mo-fg-muted)' }}>
            <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--mo-fg-secondary)' }} />
            <span>{t('marketplace.catalogMcpCount', { count: templates.length })}</span>
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {templates.map((item) => {
              const guided = isGuidedTemplate(item);
              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                  }}
                >
                  <div className="space-y-2">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold">
                        {preferZh ? item.nameZh : item.name}
                      </div>
                      <span
                        className="mt-1 inline-block rounded-full px-2 py-0.5 font-mono text-[10px]"
                        style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                      >
                        {item.transport} · {item.license}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                      {preferZh ? item.descriptionZh : item.description}
                    </p>
                    <p className="truncate font-mono text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
                      {item.endpointOrCommand}
                    </p>
                  </div>

                  <div className="flex justify-end border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                    <button
                      type="button"
                      disabled={busyKey === `mcp:${item.id}`}
                      onClick={() => {
                        if (guided) {
                          onOpenConfigModal('form', { template: item });
                        } else {
                          onConnectTemplate(item);
                        }
                      }}
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-3 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                    >
                      <Plus className="h-3 w-3" />
                      <span>
                        {item.id === 'mcp-filesystem'
                          ? t('marketplace.mcpConfigureFolder')
                          : guided
                            ? t('marketplace.configureAdd')
                            : t('marketplace.oneClickAdd')}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
