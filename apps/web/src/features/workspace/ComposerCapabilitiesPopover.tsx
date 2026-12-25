import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, Pin, Plug, Plus, Sparkles, Wrench } from 'lucide-react';
import { useI18n } from '../../i18n';
import { apiRequest } from '../../lib/api';
import { getConnectionConfig } from '../../lib/connection';
import {
  McpServerConfigModal,
  type McpConfigModalMode,
} from '../marketplace/McpServerConfigModal';
import { notifyMcpServersUpdated } from '../marketplace/mcpConfigParser';
import { normalizeMcpDisplayEndpoint } from '../marketplace/skillMarkdownParser';
import type { SkillSummary } from './composerPalette';
import { isBuiltinSkillSlug, mergeCatalogWithBuiltinSkills } from './proactiveCapabilities';
import type { LiveMcpToolSummary, McpServerSummary } from './skillMcpContext';
import { getStoredWorkspaceRoot } from './workspaceTypes';

export interface ComposerCapabilitiesPopoverProps {
  skills: readonly SkillSummary[];
  mcpServers: readonly McpServerSummary[];
  liveMcpTools: readonly LiveMcpToolSummary[];
  attachedKeys: ReadonlySet<string>;
  alwaysOnSlugs: readonly string[];
  onToggleAlwaysOn: (slug: string) => void;
  onAttachSkill: (skill: SkillSummary) => void;
  onAttachMcpTool: (toolName: string) => void;
  onAttachMcpServer: (serverId: string) => void;
  popoverPlacement?: 'above' | 'below';
}

interface FloatingCoords {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
}

export function ComposerCapabilitiesPopover({
  skills,
  mcpServers,
  liveMcpTools,
  attachedKeys,
  alwaysOnSlugs,
  onToggleAlwaysOn,
  onAttachSkill,
  onAttachMcpTool,
  onAttachMcpServer,
  popoverPlacement = 'above',
}: ComposerCapabilitiesPopoverProps) {
  const { t, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'skills' | 'mcp'>('skills');
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [mcpModalMode, setMcpModalMode] = useState<McpConfigModalMode>('form');
  const [coords, setCoords] = useState<FloatingCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const catalogSkills = useMemo(
    () => mergeCatalogWithBuiltinSkills(skills, isZh),
    [skills, isZh],
  );
  const enabledServers = useMemo(
    () => mcpServers.filter((s) => s.enabled !== false),
    [mcpServers],
  );
  const alwaysOnSet = useMemo(() => new Set(alwaysOnSlugs), [alwaysOnSlugs]);
  const mcpCount = liveMcpTools.length + enabledServers.length;

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(340, Math.max(264, vw - 24));
    const spaceAbove = rect.top - 12;
    const spaceBelow = vh - rect.bottom - 12;
    const openAbove =
      popoverPlacement === 'above'
        ? spaceAbove >= 260 || spaceAbove >= spaceBelow
        : spaceBelow < 260 && spaceAbove > spaceBelow;
    const left = Math.max(12, Math.min(vw - width - 12, rect.left));
    if (openAbove) {
      setCoords({ left, width, bottom: Math.max(12, vh - rect.top + 8) });
    } else {
      setCoords({ left, width, top: Math.min(vh - 280, rect.bottom + 8) });
    }
  }, [popoverPlacement]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, updatePosition]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="composer-capabilities-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('proactive.capabilitiesTitle')}
        aria-label={t('proactive.capabilitiesTitle')}
        onClick={() => setOpen((v) => !v)}
        className="mo-hover relative inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg @[420px]:h-7 @[420px]:w-7"
        style={{
          backgroundColor: open ? 'var(--mo-bg-elevated)' : 'transparent',
          color: open || alwaysOnSlugs.length > 0 ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
        }}
      >
        <Sparkles className="h-3.5 w-3.5" />
        {alwaysOnSlugs.length > 0 && (
          <span
            className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: 'var(--mo-accent-primary)' }}
          />
        )}
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={t('proactive.capabilitiesTitle')}
            data-testid="composer-capabilities-popover"
            onWheel={(e) => e.stopPropagation()}
            style={{
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              ...(coords.top !== undefined ? { top: `${coords.top}px` } : {}),
              ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : {}),
              color: 'var(--mo-fg-primary)',
            }}
            className="mo-popover-panel fixed z-[85] flex max-h-[380px] flex-col overflow-hidden rounded-2xl text-xs shadow-2xl"
          >
            <div
              className="flex shrink-0 items-center gap-1 border-b px-2.5 py-2"
              style={{ borderColor: 'var(--mo-border-default)' }}
            >
              <button
                type="button"
                data-testid="cap-tab-skills"
                onClick={() => setTab('skills')}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium"
                style={{
                  backgroundColor: tab === 'skills' ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: tab === 'skills' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                <Sparkles className="h-3 w-3" />
                <span>{t('proactive.tabSkills')}</span>
              </button>
              <button
                type="button"
                data-testid="cap-tab-mcp"
                onClick={() => setTab('mcp')}
                className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium"
                style={{
                  backgroundColor: tab === 'mcp' ? 'var(--mo-bg-elevated)' : 'transparent',
                  color: tab === 'mcp' ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                }}
              >
                <Plug className="h-3 w-3" />
                <span>{t('proactive.tabMcp')}</span>
                {mcpCount > 0 && (
                  <span
                    className="rounded-full px-1 text-[9.5px] leading-tight tabular-nums"
                    style={{
                      backgroundColor: 'var(--mo-pill-bg)',
                      color: 'var(--mo-fg-secondary)',
                    }}
                  >
                    {mcpCount}
                  </span>
                )}
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-2">
              {tab === 'skills' ? (
                catalogSkills.map((skill) => {
                  const slug = (skill.slug || skill.name).trim().toLowerCase();
                  const attached = attachedKeys.has(`skill:${slug}`);
                  const pinned = alwaysOnSet.has(slug);
                  const builtin = isBuiltinSkillSlug(slug) && skill.id.startsWith('builtin:');
                  return (
                    <div
                      key={skill.id}
                      className="flex items-center gap-1.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-[var(--mo-pill-bg)]"
                    >
                      <button
                        type="button"
                        data-testid={`cap-skill-attach-${slug}`}
                        onClick={() => {
                          onAttachSkill(skill);
                          setOpen(false);
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer flex-col text-left"
                      >
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[12px] font-medium">{skill.name}</span>
                          {builtin && (
                            <span
                              className="shrink-0 rounded px-1 py-0.5 text-[9px] leading-none"
                              style={{
                                backgroundColor: 'var(--mo-bg-canvas)',
                                color: 'var(--mo-fg-muted)',
                              }}
                            >
                              {t('proactive.builtinBadge')}
                            </span>
                          )}
                          {attached && (
                            <span
                              className="inline-flex shrink-0 items-center gap-0.5 text-[10px]"
                              style={{ color: 'var(--mo-accent-primary)' }}
                            >
                              <Check className="h-3 w-3" />
                              <span>{t('proactive.attached')}</span>
                            </span>
                          )}
                        </span>
                        {skill.summary && (
                          <span
                            className="mt-0.5 line-clamp-1 text-[10.5px]"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {skill.summary}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        data-testid={`cap-skill-pin-${slug}`}
                        title={pinned ? t('proactive.alwaysOnActive') : t('proactive.alwaysOn')}
                        aria-label={pinned ? t('proactive.alwaysOnActive') : t('proactive.alwaysOn')}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleAlwaysOn(slug);
                        }}
                        className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-1.5 text-[10px] font-medium transition-colors"
                        style={{
                          backgroundColor: pinned ? 'var(--mo-bg-elevated)' : 'transparent',
                          borderColor: pinned
                            ? 'var(--mo-composer-border-focus)'
                            : 'var(--mo-border-default)',
                          color: pinned ? 'var(--mo-accent-primary)' : 'var(--mo-fg-muted)',
                        }}
                      >
                        <Pin className="h-3 w-3" />
                        <span>{t('proactive.alwaysOn')}</span>
                      </button>
                    </div>
                  );
                })
              ) : mcpCount === 0 ? (
                <div
                  className="flex flex-col items-center justify-center gap-1.5 px-4 py-8 text-center text-[11px]"
                  style={{ color: 'var(--mo-fg-muted)' }}
                >
                  <Plug className="h-5 w-5 opacity-45" />
                  <span>{t('proactive.emptyMcp')}</span>
                </div>
              ) : (
                <>
                  {liveMcpTools.map((tool) => (
                    <button
                      key={`tool:${tool.name}`}
                      type="button"
                      data-testid={`cap-mcp-tool-${tool.name}`}
                      onClick={() => {
                        onAttachMcpTool(tool.name);
                        setOpen(false);
                      }}
                      className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-left"
                    >
                      <Wrench className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-[11.5px] font-medium">
                          {tool.name}
                        </span>
                        {tool.description && (
                          <span
                            className="block truncate text-[10.5px]"
                            style={{ color: 'var(--mo-fg-muted)' }}
                          >
                            {tool.description}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                  {enabledServers.map((server) => (
                    <button
                      key={`srv:${server.id}`}
                      type="button"
                      data-testid={`cap-mcp-server-${server.id}`}
                      onClick={() => {
                        onAttachMcpServer(server.id);
                        setOpen(false);
                      }}
                      className="mo-hover flex w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-left"
                    >
                      <span className="relative shrink-0">
                        <Plug className="h-3.5 w-3.5 opacity-70" />
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full ${
                            server.lastProbeStatus === 'connected'
                              ? 'bg-emerald-500'
                              : server.lastProbeStatus === 'error'
                                ? 'bg-red-500'
                                : 'bg-zinc-400/60'
                          }`}
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11.5px] font-medium">
                          {server.name}
                        </span>
                        <span
                          className="block truncate font-mono text-[10px]"
                          style={{ color: 'var(--mo-fg-muted)' }}
                        >
                          {server.transport} · {normalizeMcpDisplayEndpoint(server, getConnectionConfig().localMcpUrl)}
                        </span>
                      </span>
                    </button>
                  ))}
                </>
              )}
            </div>
            {tab === 'mcp' && (
              <div
                data-testid="cap-mcp-quick-connect"
                className="flex shrink-0 items-center justify-between gap-2 border-t px-2.5 py-2"
                style={{ borderColor: 'var(--mo-border-default)' }}
              >
                <button
                  type="button"
                  data-testid="cap-mcp-add-inline"
                  onClick={() => {
                    setOpen(false);
                    setMcpModalMode('form');
                    setMcpModalOpen(true);
                  }}
                  className="mo-hover inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                >
                  <Plus className="h-3 w-3" />
                  <span>{t('proactive.mcpQuickAdd')}</span>
                </button>
                <button
                  type="button"
                  data-testid="cap-mcp-import-inline"
                  onClick={() => {
                    setOpen(false);
                    setMcpModalMode('import');
                    setMcpModalOpen(true);
                  }}
                  className="mo-hover inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-full border px-2.5 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  <Download className="h-3 w-3" />
                  <span>{t('proactive.mcpQuickImport')}</span>
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
      <McpServerConfigModal
        open={mcpModalOpen}
        initialMode={mcpModalMode}
        workspaceRoot={getStoredWorkspaceRoot() || undefined}
        onClose={() => setMcpModalOpen(false)}
        onSaved={(saved, autoTest) => {
          notifyMcpServersUpdated();
          if (autoTest) {
            void apiRequest(`/api/v1/mcp/servers/${saved.id}/test`, {
              method: 'POST',
              body: '{}',
            })
              .catch(() => null)
              .finally(() => notifyMcpServersUpdated());
          }
        }}
        onImportedMany={(_count, autoTestIds) => {
          notifyMcpServersUpdated();
          if (autoTestIds.length > 0) {
            void Promise.all(
              autoTestIds.map((id) =>
                apiRequest(`/api/v1/mcp/servers/${id}/test`, {
                  method: 'POST',
                  body: '{}',
                }).catch(() => null),
              ),
            ).finally(() => notifyMcpServersUpdated());
          }
        }}
      />
    </>
  );
}
