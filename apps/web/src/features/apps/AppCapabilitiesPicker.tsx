import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Plug, Puzzle } from 'lucide-react';
import { useI18n } from '../../i18n';
import { apiRequest } from '../../lib/api';
import { getConnectionConfig } from '../../lib/connection';
import { UiInput } from '../../components/ui';
import { mergeCatalogWithBuiltinSkills } from '../workspace/proactiveCapabilities';
import type { SkillSummary } from '../workspace/composerPalette';

interface LiveToolOption {
  name: string;
  description?: string;
  serverId?: string;
}

export function AppCapabilitiesPicker({
  selectedSkillSlugs,
  selectedMcpTools,
  onChangeSkills,
  onChangeMcpTools,
}: {
  selectedSkillSlugs: readonly string[];
  selectedMcpTools: readonly string[];
  onChangeSkills: (next: string[]) => void;
  onChangeMcpTools: (next: string[]) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale.toLowerCase().startsWith('zh');
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [userSkills, setUserSkills] = useState<SkillSummary[]>([]);
  const [mcpTools, setMcpTools] = useState<LiveToolOption[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiRequest<SkillSummary[]>('/api/v1/skills')
      .then((list) => {
        if (!cancelled && Array.isArray(list)) setUserSkills(list);
      })
      .catch(() => {});
    const mcpBase = getConnectionConfig().localMcpUrl.replace(/\/+$/, '');
    fetch(`${mcpBase}/v1/tools`, { signal: AbortSignal.timeout(1500) })
      .then((res) => (res.ok ? res.json() : null))
      .then((rows) => {
        if (!cancelled && Array.isArray(rows)) setMcpTools(rows as LiveToolOption[]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const allSkills = useMemo(
    () => mergeCatalogWithBuiltinSkills(userSkills, isZh),
    [userSkills, isZh],
  );

  const q = query.trim().toLowerCase();
  const filteredSkills = useMemo(
    () =>
      allSkills.filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.slug.toLowerCase().includes(q),
      ),
    [allSkills, q],
  );

  const filteredTools = useMemo(
    () =>
      mcpTools.filter(
        (tl) =>
          !q ||
          tl.name.toLowerCase().includes(q) ||
          (tl.description ?? '').toLowerCase().includes(q),
      ),
    [mcpTools, q],
  );

  const selectedSkillSet = useMemo(
    () => new Set(selectedSkillSlugs.map((s) => s.trim().toLowerCase())),
    [selectedSkillSlugs],
  );
  const selectedToolSet = useMemo(() => new Set(selectedMcpTools), [selectedMcpTools]);

  function toggleSkill(slug: string) {
    const clean = slug.trim().toLowerCase();
    if (selectedSkillSet.has(clean)) {
      onChangeSkills(selectedSkillSlugs.filter((s) => s.trim().toLowerCase() !== clean));
    } else {
      onChangeSkills([...selectedSkillSlugs, slug]);
    }
  }

  function toggleTool(toolName: string) {
    if (selectedToolSet.has(toolName)) {
      onChangeMcpTools(selectedMcpTools.filter((n) => n !== toolName));
    } else {
      onChangeMcpTools([...selectedMcpTools, toolName]);
    }
  }

  const showSearch = allSkills.length + mcpTools.length > 10;

  return (
    <div
      className="rounded-2xl border"
      style={{ backgroundColor: 'var(--mo-bg-canvas)', borderColor: 'var(--mo-border-default)' }}
    >
      <button
        type="button"
        data-testid="app-builder-capabilities-toggle"
        onClick={() => setExpanded((v) => !v)}
        className="mo-hover flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-[11px] font-medium"
        style={{ color: 'var(--mo-fg-secondary)' }}
      >
        <span className="truncate">
          {t('apps.builder.capabilitiesToggle')}
          <span className="ml-2 font-normal opacity-75">
            {t('apps.builder.capabilitiesSummary', {
              skills: selectedSkillSlugs.length,
              tools: selectedMcpTools.length,
            })}
          </span>
        </span>
        {expanded ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
      </button>

      {expanded && (
        <div
          className="max-h-60 space-y-3 overflow-y-auto border-t p-3 text-xs"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {showSearch && (
            <UiInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('apps.builder.filterCapabilities')}
            />
          )}

          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-[10.5px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
              <Puzzle className="h-3 w-3" />
              <span>{t('apps.builder.skillsSection')}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {filteredSkills.map((sk) => {
                const active = selectedSkillSet.has(sk.slug.trim().toLowerCase());
                return (
                  <button
                    key={sk.slug}
                    type="button"
                    data-testid={`app-cap-skill-${sk.slug}`}
                    title={sk.summary || `/${sk.slug}`}
                    onClick={() => toggleSkill(sk.slug)}
                    className="cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                      borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                      color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                    }}
                  >
                    {sk.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-[10.5px] font-medium" style={{ color: 'var(--mo-fg-muted)' }}>
              <Plug className="h-3 w-3" />
              <span>{t('apps.builder.mcpToolsSection')}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {filteredTools.length === 0 ? (
                <span className="text-[10.5px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  —
                </span>
              ) : (
                filteredTools.map((tl) => {
                  const active = selectedToolSet.has(tl.name);
                  const isExternal = tl.name.includes('__');
                  return (
                    <button
                      key={tl.name}
                      type="button"
                      data-testid={`app-cap-mcp-${tl.name}`}
                      title={tl.description || tl.name}
                      onClick={() => toggleTool(tl.name)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--mo-send-bg)' : 'var(--mo-bg-surface)',
                        borderColor: active ? 'var(--mo-send-bg)' : 'var(--mo-border-default)',
                        color: active ? 'var(--mo-send-fg)' : 'var(--mo-fg-secondary)',
                      }}
                    >
                      <span>{tl.name}</span>
                      {isExternal && <span className="opacity-70">ext</span>}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
