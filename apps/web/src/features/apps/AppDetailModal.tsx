import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  ChevronDown,
  ChevronRight,
  CopyPlus,
  Play,
  Sparkles,
} from 'lucide-react';
import { UiModal } from '../../components/ui';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { getConnectionConfig } from '../../lib/connection';
import { mergeCatalogWithBuiltinSkills } from '../workspace/proactiveCapabilities';
import {
  getAppDisplayName,
  getAppTagline,
  getPluginDisplayLabel,
  normalizeAppPluginId,
  type ScenarioAppDef,
} from './appsCatalog';
import { AppIconBadge } from './AppIconBadge';
import { EmbeddedWorkflowsSection } from '../workflow/EmbeddedWorkflowsSection';
import { getStoredWorkspaceRoot } from '../workspace/workspaceTypes';

export function AppDetailModal({
  app,
  open,
  onClose,
  onLaunch,
  onEquip,
  onForkCustomize,
  onOpenPlugin,
  onOpenSkill,
  onOpenMcpTool,
}: {
  app: ScenarioAppDef | null;
  open: boolean;
  onClose: () => void;
  onLaunch: (app: ScenarioAppDef, starterPrompt?: string) => void;
  onEquip: (app: ScenarioAppDef, mode: 'create' | 'equip') => void;
  onForkCustomize?: (app: ScenarioAppDef) => void;
  onOpenPlugin?: (pluginId: string) => void;
  onOpenSkill?: (slug: string) => void;
  onOpenMcpTool?: (toolName: string) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [techExpanded, setTechExpanded] = useState(false);
  const [liveToolNames, setLiveToolNames] = useState<Set<string> | null>(null);
  const [livePluginMap, setLivePluginMap] = useState<Map<string, { name: string; enabled: boolean }> | null>(null);
  const [liveUserSkills, setLiveUserSkills] = useState<Array<{ id: string; slug: string; name: string; summary: string; contentMarkdown: string }>>([]);
  const builtinSkillMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of mergeCatalogWithBuiltinSkills(liveUserSkills, isZh)) {
      const key = (s.slug || s.name).trim().toLowerCase();
      map.set(key, s.summary || s.name);
    }
    return map;
  }, [liveUserSkills, isZh]);

  useEffect(() => {
    setTechExpanded(false);
    setLiveToolNames(null);
    setLivePluginMap(null);
    setLiveUserSkills([]);
  }, [app?.id, open]);

  useEffect(() => {
    if (!open || !techExpanded || !app) return;
    let cancelled = false;
    if (app.skillSlugs.length > 0) {
      apiRequest<Array<{ id: string; slug: string; name: string; summary: string; contentMarkdown: string }>>('/api/v1/skills')
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) setLiveUserSkills(rows);
        })
        .catch(() => {});
    }
    if (app.mcpTools.length > 0) {
      const base = getConnectionConfig().localMcpUrl.replace(/\/+$/, '');
      fetch(`${base}/v1/tools`, { signal: AbortSignal.timeout(1500) })
        .then((res) => (res.ok ? res.json() : null))
        .then((rows) => {
          if (cancelled) return;
          if (Array.isArray(rows)) {
            const names = new Set(
              rows
                .map((r) => (r && typeof r === 'object' ? String((r as { name?: unknown }).name ?? '') : ''))
                .filter(Boolean),
            );
            setLiveToolNames(names);
          } else {
            setLiveToolNames(new Set());
          }
        })
        .catch(() => {
          if (!cancelled) setLiveToolNames(new Set());
        });
    }
    if (app.pluginIds.length > 0) {
      apiRequest<Array<{ pluginId: string; name: string; enabled: boolean }>>('/api/v1/plugins')
        .then((rows) => {
          if (cancelled) return;
          const map = new Map<string, { name: string; enabled: boolean }>();
          if (Array.isArray(rows)) {
            for (const row of rows) {
              if (row && typeof row.pluginId === 'string') {
                map.set(normalizeAppPluginId(row.pluginId), {
                  name: row.name,
                  enabled: Boolean(row.enabled),
                });
              }
            }
          }
          setLivePluginMap(map);
        })
        .catch(() => {
          if (!cancelled) setLivePluginMap(new Map());
        });
    }
    return () => {
      cancelled = true;
    };
  }, [open, techExpanded, app?.id, app?.mcpTools.length, app?.pluginIds.length]);

  if (!app) return null;
  const name = getAppDisplayName(app, isZh);
  const tagline = getAppTagline(app, isZh);
  const description = isZh ? app.descriptionZh : app.descriptionEn;
  const deliverables = isZh ? app.deliverablesZh : app.deliverablesEn;
  const workflow = isZh ? app.workflowZh : app.workflowEn;
  const starters = isZh ? app.starterPromptsZh : app.starterPromptsEn;

  return (
    <UiModal
      open={open}
      onClose={onClose}
      title={name}
      subtitle={tagline}
      size="lg"
    >
      <div className="space-y-5">
        {/* Hero strip */}
        <div
          className="flex flex-wrap items-start gap-3.5 rounded-2xl border p-4"
          style={{
            backgroundColor: 'var(--mo-bg-elevated)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <AppIconBadge icon={app.icon} color={app.color} size="lg" live />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
              {description}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {deliverables.map((item) => (
                <span
                  key={item}
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--mo-pill-bg)',
                    color: 'var(--mo-fg-primary)',
                  }}
                >
                  {item}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Visual workflow steps */}
        <div className="space-y-2">
          <div className="text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            {t('apps.detail.workflowTitle')}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {workflow.map((step, idx) => (
              <div key={step} className="inline-flex items-center gap-1 whitespace-nowrap">
                {idx > 0 && (
                  <ArrowRight className="h-3 w-3 shrink-0 opacity-40" aria-hidden="true" />
                )}
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]"
                  style={{
                    backgroundColor: 'var(--mo-bg-surface)',
                    borderColor: 'var(--mo-border-default)',
                    color: 'var(--mo-fg-secondary)',
                  }}
                >
                  <span
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span>{step}</span>
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Starter templates */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            <Sparkles className="h-3.5 w-3.5 opacity-75" />
            <span>{t('apps.detail.startersTitle')}</span>
          </div>
          <div className="space-y-1.5">
            {starters.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => {
                  onClose();
                  onLaunch(app, prompt);
                }}
                className="mo-hover flex w-full cursor-pointer items-start justify-between gap-3 rounded-xl border px-3 py-2.5 text-left text-xs transition-colors"
                style={{
                  backgroundColor: 'var(--mo-bg-surface)',
                  borderColor: 'var(--mo-border-default)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                <span className="leading-relaxed">{prompt}</span>
                <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-50" />
              </button>
            ))}
          </div>
        </div>

        {/* Advanced capability summary (collapsed by default for beginners) */}
        <div
          className="rounded-xl border"
          style={{
            backgroundColor: 'var(--mo-bg-canvas)',
            borderColor: 'var(--mo-border-default)',
          }}
        >
          <button
            type="button"
            onClick={() => setTechExpanded((v) => !v)}
            className="mo-hover flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-[11px] font-medium"
            style={{ color: 'var(--mo-fg-muted)' }}
          >
            <span>{t('apps.detail.advancedToggle')}</span>
            {techExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>
          {techExpanded && (
            <div
              className="space-y-2 border-t px-3 py-2.5 text-[11px]"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <div className="space-y-1">
                <div className="font-medium">{t('apps.detail.bundledSkills')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {app.skillSlugs.length > 0 ? app.skillSlugs.map((slug) => {
                    const ready = builtinSkillMap.has(slug.trim().toLowerCase());
                    const hint = builtinSkillMap.get(slug.trim().toLowerCase()) ?? slug;
                    return (
                      <button
                        key={slug}
                        type="button"
                        data-testid={`app-detail-skill-${slug}`}
                        disabled={!onOpenSkill}
                        title={`${hint}${onOpenSkill ? ` · ${t('apps.detail.openSkillHint')}` : ''}`}
                        onClick={() => {
                          onClose();
                          onOpenSkill?.(slug);
                        }}
                        className={`group inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] transition-colors ${
                          onOpenSkill ? 'mo-hover cursor-pointer' : 'cursor-default'
                        }`}
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: ready
                              ? 'var(--mo-tone-success-solid)'
                              : 'var(--mo-tone-warning-solid)',
                          }}
                        />
                        <span>{slug}</span>
                        {onOpenSkill && (
                          <ArrowUpRight className="h-2.5 w-2.5 opacity-45 transition-opacity group-hover:opacity-100" />
                        )}
                      </button>
                    );
                  }) : <span>—</span>}
                </div>
              </div>
              <div className="space-y-1">
                <div className="font-medium">{t('apps.detail.bundledPlugins')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {app.pluginIds.length > 0 ? (
                    Array.from(new Set(app.pluginIds.map(normalizeAppPluginId))).map((pid) => {
                      const rec = livePluginMap?.get(pid);
                      const enabled = Boolean(rec?.enabled);
                      const label = getPluginDisplayLabel(pid, isZh);
                      const statusHint =
                        livePluginMap === null
                          ? label
                          : enabled
                            ? t('apps.detail.pluginEnabledHint')
                            : t('apps.detail.pluginDisabledHint');
                      return (
                        <button
                          key={pid}
                          type="button"
                          data-testid={`app-detail-plugin-${pid}`}
                          disabled={!onOpenPlugin}
                          title={`${label} · ${statusHint}${onOpenPlugin ? ` · ${t('apps.detail.openPluginHint')}` : ''}`}
                          onClick={() => {
                            onClose();
                            onOpenPlugin?.(pid);
                          }}
                          className={`group inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                            onOpenPlugin ? 'mo-hover cursor-pointer' : 'cursor-default'
                          }`}
                          style={{
                            backgroundColor: 'var(--mo-bg-surface)',
                            borderColor: 'var(--mo-border-default)',
                            color: 'var(--mo-fg-primary)',
                          }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor:
                                livePluginMap === null
                                  ? 'var(--mo-fg-muted)'
                                  : enabled
                                    ? 'var(--mo-tone-success-solid)'
                                    : 'var(--mo-tone-warning-solid)',
                            }}
                          />
                          <span>{label}</span>
                          {onOpenPlugin && (
                            <ArrowUpRight className="h-2.5 w-2.5 opacity-45 transition-opacity group-hover:opacity-100" />
                          )}
                        </button>
                      );
                    })
                  ) : (
                    <span>—</span>
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <div className="font-medium">{t('apps.detail.bundledTools')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {app.mcpTools.length > 0 ? app.mcpTools.map((toolName) => {
                    const online = liveToolNames?.has(toolName) ?? false;
                    const statusTitle =
                      liveToolNames === null
                        ? isZh
                          ? '正在检测本机 MCP 网关状态…'
                          : 'Checking local MCP gateway status…'
                        : online
                          ? isZh
                            ? '已在线 (:8084)'
                            : 'Online (:8084)'
                          : isZh
                            ? '本机 MCP 网关未在线或未注册此工具'
                            : 'Not reported by local MCP gateway';
                    return (
                      <button
                        key={toolName}
                        type="button"
                        data-testid={`app-detail-mcp-${toolName}`}
                        disabled={!onOpenMcpTool}
                        title={`${statusTitle}${onOpenMcpTool ? ` · ${t('apps.detail.openMcpToolHint')}` : ''}`}
                        onClick={() => {
                          onClose();
                          onOpenMcpTool?.(toolName);
                        }}
                        className={`group inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] transition-colors ${
                          onOpenMcpTool ? 'mo-hover cursor-pointer' : 'cursor-default'
                        }`}
                        style={{
                          backgroundColor: 'var(--mo-bg-surface)',
                          borderColor: 'var(--mo-border-default)',
                          color: 'var(--mo-fg-primary)',
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor:
                              liveToolNames === null
                                ? 'var(--mo-fg-muted)'
                                : online
                                  ? 'var(--mo-tone-success-solid)'
                                  : 'var(--mo-tone-warning-solid)',
                          }}
                        />
                        <span>{toolName}</span>
                        {onOpenMcpTool && (
                          <ArrowUpRight className="h-2.5 w-2.5 opacity-45 transition-opacity group-hover:opacity-100" />
                        )}
                      </button>
                    );
                  }) : <span>—</span>}
                </div>
              </div>
            </div>
          )}
        </div>

        <EmbeddedWorkflowsSection
          appId={app.id}
          workspaceRoot={getStoredWorkspaceRoot()}
        />

        {/* Footer CTAs */}
        <div
          className="flex flex-wrap items-center justify-end gap-2 border-t pt-4"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {onForkCustomize && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onForkCustomize(app);
              }}
              className="mo-hover mr-auto inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
              style={{
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <CopyPlus className="h-3.5 w-3.5" />
              <span>{t('apps.custom.forkCustomize')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onEquip(app, 'equip');
            }}
            className="mo-hover inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>{t('apps.action.equipExisting')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onEquip(app, 'create');
            }}
            className="mo-hover inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('apps.action.createCompanion')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onLaunch(app);
            }}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--mo-send-bg)',
              color: 'var(--mo-send-fg)',
            }}
          >
            <Play className="h-3.5 w-3.5" />
            <span>{t('apps.action.useNow')}</span>
          </button>
        </div>
      </div>
    </UiModal>
  );
}
