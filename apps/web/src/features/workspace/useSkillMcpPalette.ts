import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import { getConnectionConfig } from '../../lib/connection';
import type { AttachedContextChip, SkillSummary } from './composerPalette';
import { DETACH_CONTEXT_EVENT, type DetachContextEventDetail } from './ComposerAttachmentTray';
import { MATEONE_MCP_UPDATED_EVENT } from '../marketplace/mcpConfigParser';
import { mergeCatalogWithBuiltinSkills } from './proactiveCapabilities';
import {
  buildAppPlaybookChip,
  buildMcpServerChip,
  buildMcpToolChip,
  buildSkillChip,
  consumeLaunchContextFromUrl,
  type LiveMcpToolSummary,
  type McpServerSummary,
} from './skillMcpContext';

export const ATTACH_CONTEXT_EVENT = 'mateone:attach-context';

export interface AttachContextEventDetail {
  skillSlug?: string;
  skill?: SkillSummary;
  mcpTool?: string;
  mcpServerId?: string;
  appIds?: string[];
}

export function useSkillMcpPalette(params: {
  skills: readonly SkillSummary[];
  setAttachedChips: React.Dispatch<React.SetStateAction<AttachedContextChip[]>>;
  focusComposer: () => void;
}) {
  const { skills, setAttachedChips, focusComposer } = params;
  const [mcpServers, setMcpServers] = useState<McpServerSummary[]>([]);
  const [liveMcpTools, setLiveMcpTools] = useState<LiveMcpToolSummary[]>([]);

  const loadMcpCatalog = useCallback(async () => {
    const mcpBase = getConnectionConfig().localMcpUrl.replace(/\/+$/, '');
    const [servers, tools] = await Promise.all([
      apiRequest<McpServerSummary[]>('/api/v1/mcp/servers').catch(() => []),
      fetch(`${mcpBase}/v1/tools`, { signal: AbortSignal.timeout(1500) })
        .then(async (res) => (res.ok ? ((await res.json()) as LiveMcpToolSummary[]) : []))
        .catch(() => []),
    ]);
    setMcpServers(Array.isArray(servers) ? servers : []);
    setLiveMcpTools(Array.isArray(tools) ? tools : []);
  }, []);

  useEffect(() => {
    const additions = consumeLaunchContextFromUrl(
      skills,
      mcpServers,
      liveMcpTools,
      getConnectionConfig().localMcpUrl,
    );
    if (additions.length === 0) return;
    setAttachedChips((prev) => {
      const seen = new Set(prev.map((c) => c.key));
      const next = [...prev];
      for (const item of additions) {
        if (!seen.has(item.key)) {
          seen.add(item.key);
          next.push(item);
        }
      }
      return next;
    });
    focusComposer();
  }, [skills, mcpServers, liveMcpTools, setAttachedChips, focusComposer]);

  useEffect(() => {
    const onAttach = (ev: Event) => {
      const detail = (ev as CustomEvent<AttachContextEventDetail>).detail;
      if (!detail) return;
      const baseUrl = getConnectionConfig().localMcpUrl;
      const additions: AttachedContextChip[] = [];
      if (detail.skill) {
        additions.push(buildSkillChip(detail.skill));
      } else if (detail.skillSlug) {
        const mergedSkills = mergeCatalogWithBuiltinSkills(skills);
        const s = mergedSkills.find(
          (it) => it.slug === detail.skillSlug || it.id === detail.skillSlug,
        );
        if (s) additions.push(buildSkillChip(s));
      }
      if (detail.mcpTool) {
        const tl = liveMcpTools.find((it) => it.name === detail.mcpTool);
        if (tl) additions.push(buildMcpToolChip(tl, baseUrl));
      }
      if (detail.mcpServerId) {
        const sv = mcpServers.find((it) => it.id === detail.mcpServerId);
        if (sv) additions.push(buildMcpServerChip(sv));
      }
      if (detail.appIds && detail.appIds.length > 0) {
        let isZh = false;
        try {
          const saved = localStorage.getItem('mateone.locale');
          isZh = saved ? saved.toLowerCase().startsWith('zh') : (navigator.language || '').toLowerCase().startsWith('zh');
        } catch {
          // ignore
        }
        const appChip = buildAppPlaybookChip(detail.appIds, isZh);
        if (appChip) additions.push(appChip);
      }
      if (additions.length === 0) return;
      const isAppCreatorAttach = detail.skillSlug === 'app-creator';
      const isAppLaunchAttach = Boolean(detail.appIds && detail.appIds.length > 0);
      setAttachedChips((prev) => {
        const base = prev.filter((c) => {
          if (isAppLaunchAttach && (c.key.startsWith('app:') || c.key === 'skill:app-creator')) {
            return false;
          }
          if (isAppCreatorAttach && c.key.startsWith('app:')) {
            return false;
          }
          return true;
        });
        const seen = new Set(base.map((c) => c.key));
        const next = [...base];
        for (const item of additions) {
          if (!seen.has(item.key)) {
            seen.add(item.key);
            next.push(item);
          }
        }
        return next;
      });
      focusComposer();
    };
    window.addEventListener(ATTACH_CONTEXT_EVENT, onAttach);
    const onDetach = (ev: Event) => {
      const detail = (ev as CustomEvent<DetachContextEventDetail>).detail;
      if (!detail?.clearScenario) return;
      setAttachedChips((prev) =>
        prev.filter((c) => !c.key.startsWith('app:') && c.key !== 'skill:app-creator'),
      );
    };
    window.addEventListener(DETACH_CONTEXT_EVENT, onDetach);
    const onMcpUpdated = () => {
      void loadMcpCatalog();
    };
    window.addEventListener(MATEONE_MCP_UPDATED_EVENT, onMcpUpdated);
    return () => {
      window.removeEventListener(ATTACH_CONTEXT_EVENT, onAttach);
      window.removeEventListener(DETACH_CONTEXT_EVENT, onDetach);
      window.removeEventListener(MATEONE_MCP_UPDATED_EVENT, onMcpUpdated);
    };
  }, [skills, mcpServers, liveMcpTools, setAttachedChips, focusComposer, loadMcpCatalog]);

  return {
    mcpServers,
    liveMcpTools,
    liveMcpBaseUrl: getConnectionConfig().localMcpUrl,
    loadMcpCatalog,
  };
}
