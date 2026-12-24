import { buildCombinedAppPlaybook, resolveScenarioApps } from '../apps/appsCatalog';
import {
  buildProjectQualitySystemPrompt,
  getCachedProjectDocsSummary,
} from '../projects/projectQualityLoop';
import { findProjectByRootPath } from '../projects/projectsStore';
import type { AttachedContextChip, SkillSummary } from './composerPalette';
import { mergeCatalogWithBuiltinSkills, readAlwaysOnSkillSlugs } from './proactiveCapabilities';
import { getStoredWorkspaceRoot } from './workspaceTypes';

export interface McpServerSummary {
  id: string;
  name: string;
  transport: string;
  endpointOrCommand: string;
  enabled: boolean;
}

export interface LiveMcpToolSummary {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  input_schema?: Record<string, unknown>;
  serverId?: string;
  server_id?: string;
}

const MAX_SKILL_INSTRUCTION_CHARS = 6000;

export function buildSkillChip(skill: SkillSummary): AttachedContextChip {
  const cleanSlug = (skill.slug || skill.name).replace(/^\/+/, '');
  return {
    key: `skill:${cleanSlug}`,
    type: 'skill',
    label: `/${cleanSlug}`,
    path: skill.summary || skill.name,
    content: skill.contentMarkdown,
  };
}

export function buildMcpToolChip(
  tool: LiveMcpToolSummary,
  liveMcpBaseUrl: string,
): AttachedContextChip {
  const base = (liveMcpBaseUrl || 'http://127.0.0.1:8084').replace(/\/+$/, '');
  const schema = tool.inputSchema ?? tool.input_schema;
  return {
    key: `mcp:tool:${tool.name}`,
    type: 'mcp',
    label: `mcp:${tool.name}`,
    path: tool.description || `${base}/mcp`,
    content: JSON.stringify(
      {
        kind: 'tool',
        name: tool.name,
        endpoint: `${base}/v1/tools/call`,
        mcpEndpoint: `${base}/mcp`,
        description: tool.description ?? '',
        inputSchema: schema ?? null,
      },
      null,
      2,
    ),
  };
}

export function buildMcpServerChip(server: McpServerSummary): AttachedContextChip {
  return {
    key: `mcp:server:${server.id}`,
    type: 'mcp',
    label: `mcp:${server.name}`,
    path: `${server.transport} · ${server.endpointOrCommand}`,
    content: JSON.stringify(
      {
        kind: 'server',
        name: server.name,
        transport: server.transport,
        endpointOrCommand: server.endpointOrCommand,
      },
      null,
      2,
    ),
  };
}

export function buildSkillAndMcpSystemPrompt(
  chips: readonly AttachedContextChip[],
  liveMcpBaseUrl: string,
  allSkills?: readonly SkillSummary[],
): string | undefined {
  const explicitSkills = chips.filter((c) => c.type === 'skill');
  const seenSkillSlugs = new Set(
    explicitSkills.map((c) => c.label.replace(/^\/+/, '').trim().toLowerCase()),
  );
  const alwaysOnSlugs = readAlwaysOnSkillSlugs();
  const alwaysOnChips: AttachedContextChip[] = [];
  if (alwaysOnSlugs.length > 0) {
    const catalog = mergeCatalogWithBuiltinSkills(allSkills ?? []);
    for (const slug of alwaysOnSlugs) {
      if (seenSkillSlugs.has(slug)) continue;
      const found = catalog.find(
        (s) => (s.slug || s.name).trim().toLowerCase() === slug,
      );
      if (found) {
        seenSkillSlugs.add(slug);
        alwaysOnChips.push(buildSkillChip(found));
      }
    }
  }
  const skillChips = [...explicitSkills, ...alwaysOnChips];
  const mcpChips = chips.filter((c) => c.type === 'mcp');
  const sections: string[] = [];

  if (skillChips.length > 0) {
    const blocks = skillChips.map((chip) => {
      const body = (chip.content ?? '').trim().slice(0, MAX_SKILL_INSTRUCTION_CHARS);
      const header = chip.path ? `### Skill ${chip.label} — ${chip.path}` : `### Skill ${chip.label}`;
      return body ? `${header}\n${body}` : header;
    });
    sections.push(
      `[ATTACHED SKILLS]\nFollow these attached skill instructions carefully when relevant to the user's request:\n\n${blocks.join('\n\n')}`,
    );
  }

  if (mcpChips.length > 0) {
    const base = (liveMcpBaseUrl || 'http://127.0.0.1:8084').replace(/\/+$/, '');
    const blocks = mcpChips.map((chip) => {
      const details = (chip.content ?? '').trim();
      return details
        ? `### ${chip.label}\n${details}`
        : `### ${chip.label}\n${chip.path ?? `${base}/mcp`}`;
    });
    sections.push(
      `[ATTACHED MCP CONTEXT]\nThe user attached these MCP tool/server references (local gateway: ${base}/mcp, direct HTTP call: POST ${base}/v1/tools/call):\n\n${blocks.join('\n\n')}`,
    );
  }

  const activeProject = findProjectByRootPath(getStoredWorkspaceRoot());
  if (activeProject) {
    sections.push(
      buildProjectQualitySystemPrompt({
        project: activeProject,
        docsSummary: getCachedProjectDocsSummary(activeProject.rootPath),
        isZh: detectStoredIsZh(),
      }),
    );
  }

  return sections.length > 0 ? sections.join('\n\n') : undefined;
}

export function mergeSystemPrompts(
  ...parts: Array<string | null | undefined>
): string | undefined {
  const cleaned: string[] = [];
  for (const part of parts) {
    const trimmed = part?.trim();
    if (trimmed && !cleaned.includes(trimmed)) {
      cleaned.push(trimmed);
    }
  }
  return cleaned.length > 0 ? cleaned.join('\n\n') : undefined;
}

export function buildAppPlaybookChip(
  appIds: readonly string[],
  isZh: boolean,
): AttachedContextChip | null {
  const apps = resolveScenarioApps(appIds);
  if (apps.length === 0) return null;
  const playbook = buildCombinedAppPlaybook(apps, isZh);
  const label = `${apps[0].emoji} ${playbook.title}`;
  return {
    key: `app:${apps.map((a) => a.id).sort().join('+')}`,
    type: 'skill',
    label,
    path: playbook.summary,
    content: playbook.markdown,
  };
}

function detectStoredIsZh(): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('mateone.locale');
      if (saved) return saved.toLowerCase().startsWith('zh');
    }
    if (typeof navigator !== 'undefined' && navigator.language) {
      return navigator.language.toLowerCase().startsWith('zh');
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export function consumeLaunchContextFromUrl(
  skills: readonly SkillSummary[],
  mcpServers: readonly McpServerSummary[],
  liveMcpTools: readonly LiveMcpToolSummary[],
  liveMcpBaseUrl: string,
): AttachedContextChip[] {
  if (typeof window === 'undefined') return [];
  const params = new URLSearchParams(window.location.search);
  const skillSlug = params.get('skill')?.trim();
  const mcpTarget = params.get('mcp')?.trim();
  const appsParam = params.get('apps')?.trim();
  if (!skillSlug && !mcpTarget && !appsParam) return [];

  const matched: AttachedContextChip[] = [];
  let resolvedAny = false;

  if (appsParam) {
    const appIds = appsParam
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    const appChip = buildAppPlaybookChip(appIds, detectStoredIsZh());
    if (appChip) {
      matched.push(appChip);
      params.delete('apps');
      resolvedAny = true;
    }
  }

  if (skillSlug) {
    const found = skills.find(
      (s) => s.slug.toLowerCase() === skillSlug.toLowerCase() || s.id === skillSlug,
    );
    if (found) {
      matched.push(buildSkillChip(found));
      params.delete('skill');
      resolvedAny = true;
    }
  }

  if (mcpTarget) {
    const lower = mcpTarget.toLowerCase();
    const foundTool = liveMcpTools.find((tl) => tl.name.toLowerCase() === lower);
    if (foundTool) {
      matched.push(buildMcpToolChip(foundTool, liveMcpBaseUrl));
      params.delete('mcp');
      resolvedAny = true;
    } else {
      const foundServer = mcpServers.find(
        (sv) => sv.id === mcpTarget || sv.name.toLowerCase() === lower,
      );
      if (foundServer) {
        matched.push(buildMcpServerChip(foundServer));
        params.delete('mcp');
        resolvedAny = true;
      }
    }
  }

  if (resolvedAny) {
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    window.history.replaceState(null, '', nextUrl);
  }
  return matched;
}
