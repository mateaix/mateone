import { beforeEach, describe, expect, it } from 'vitest';
import {
  findAppsUsingMcpServer,
  findAppsUsingMcpTool,
  findAppsUsingSkill,
} from '../features/apps/appsCatalog';
import { draftToScenarioAppInput } from '../features/apps/appBuilderDraft';
import { saveCustomApp, deleteCustomApp } from '../features/apps/appsStore';
import { buildCompanionSystemPrompt } from '../features/workspace/companionExecution';
import {
  buildAppPlaybookChip,
  buildSkillAndMcpSystemPrompt,
} from '../features/workspace/skillMcpContext';

describe('companion, app, skill, and MCP runtime wiring', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, String(v)); },
        removeItem: (k: string) => { store.delete(k); },
        clear: () => { store.clear(); },
      },
    });
  });
  it('injects built-in app skills without truncation and emits MCP Capabilities for companions', () => {
    const prompt = buildCompanionSystemPrompt({
      bot: {
        id: 'bot_pm_1',
        name: 'PM Buddy',
        rolePrompt: 'Product Manager',
        defaultHarness: 'codex',
        skillsJson: JSON.stringify(['product-prd', 'ui-prototype']),
        toolsJson: JSON.stringify({
          equippedAppIds: ['product-manager'],
          allowedMcpServers: ['mateone-docs', 'lmcp_github_ext'],
          memoryEnabled: false,
        }),
      },
      workspaceRoot: '/tmp/proj',
      skills: [], // Even with zero user-published skills, built-ins must inject!
      memories: [],
      isZh: false,
    });

    expect(prompt).toContain('### Product PRD (/product-prd)');
    expect(prompt).toContain('### UI Prototype (/ui-prototype)');
    // Verify instructions past the old 400-char cap are preserved
    expect(prompt).toContain('zero external CDN dependencies');
    expect(prompt).toContain('## MCP Capabilities');
    expect(prompt).toContain('`doc_outline`');
    expect(prompt).toContain('`memory_search`');
    expect(prompt).toContain('`project_read_spec`');
    expect(prompt).toContain('`lmcp_github_ext`');
  });

  it('preserves bound built-in skills and external MCP tools on custom app save & launch', () => {
    const input = draftToScenarioAppInput({
      name: 'GitHub Spec Helper',
      category: 'engineering',
      icon: 'rocket',
      emoji: '🚀',
      color: 'indigo',
      tagline: 'Draft specs and check GitHub issues',
      description: 'Combines PRD structure with GitHub MCP lookup.',
      deliverables: ['PRD', 'Issue summary'],
      workflow: ['Read spec', 'Check issues'],
      starterPrompts: ['Summarize open PRs'],
      defaultProjectKind: 'code',
      playbook: 'Follow repository conventions.',
      skillSlugs: ['product-prd'],
      mcpTools: ['github__list_issues'],
      pluginIds: ['mateone-docs'],
    });
    const saved = saveCustomApp(input);
    try {
      const chip = buildAppPlaybookChip([saved.id], false);
      expect(chip).not.toBeNull();
      const sysPrompt = buildSkillAndMcpSystemPrompt([chip!], 'http://127.0.0.1:8084', []);
      expect(sysPrompt).toContain('/product-prd');
      expect(sysPrompt).toContain('mcp:github__list_issues');

      const skillApps = findAppsUsingSkill('product-prd', [saved]);
      expect(skillApps.map((a) => a.id)).toContain('product-manager');
      expect(skillApps.map((a) => a.id)).toContain(saved.id);

      const toolApps = findAppsUsingMcpTool('github__list_issues', [saved]);
      expect(toolApps.map((a) => a.id)).toEqual([saved.id]);

      const gwApps = findAppsUsingMcpServer(
        { name: 'MateOne Rust MCP Gateway', endpointOrCommand: 'http://127.0.0.1:8084/mcp' },
        [saved],
      );
      expect(gwApps.map((a) => a.id)).toContain('product-manager');
      expect(gwApps.map((a) => a.id)).not.toContain(saved.id);

      const ghApps = findAppsUsingMcpServer(
        {
          name: 'GitHub',
          endpointOrCommand: 'npx -y @modelcontextprotocol/server-github',
          cachedTools: [{ name: 'list_issues' }],
        },
        [saved],
      );
      expect(ghApps.map((a) => a.id)).toEqual([saved.id]);
    } finally {
      deleteCustomApp(saved.id);
    }
  });
});
