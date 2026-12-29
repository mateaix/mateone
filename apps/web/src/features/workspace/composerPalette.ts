export type ComposerTrigger =
  | { kind: 'none' }
  | { kind: 'slash'; query: string; from: number; to: number }
  | { kind: 'at'; query: string; from: number; to: number };

export interface SlashCommandItem {
  id: string;
  name: string;
  description: string;
  descriptionZh: string;
  descKey?: string;
  category: 'builtin' | 'skill';
  actionKind: 'action' | 'template';
  template?: string;
  templateKey?: string;
  skill?: SkillSummary;
}

export interface SkillSummary {
  id: string;
  slug: string;
  name: string;
  summary: string;
  contentMarkdown: string;
}

export interface BotSummary {
  id: string;
  name: string;
  rolePrompt: string | null;
  systemInstructions?: string | null;
  systemPrompt?: string | null;
  defaultHarness: string;
  defaultModel?: string | null;
  avatarEmoji?: string | null;
  avatarJson?: string | null;
  skillsJson?: string | null;
  toolsJson?: string | null;
  updatedAt?: number;
}

export interface MemorySummary {
  id: string;
  title: string;
  scope: string;
  content: string;
}

export interface AtResourceItem {
  key: string;
  type: 'file' | 'git-diff' | 'bot' | 'memory' | 'skill' | 'mcp' | 'db';
  name: string;
  relPath: string;
  subtitle?: string;
  content?: string;
  avatarEmoji?: string | null;
  avatarColor?: string;
  connectionId?: string;
  engine?: string;
  environment?: string;
  readOnly?: boolean;
}

export interface AttachedContextChip {
  key: string;
  type: 'file' | 'git-diff' | 'bot' | 'memory' | 'skill' | 'mcp' | 'db' | 'local-file' | 'image' | 'pasted-text';
  label: string;
  path?: string;
  content?: string;
  mimeType?: string;
  dataUrl?: string;
  sizeBytes?: number;
  lineCount?: number;
  connectionId?: string;
  engine?: string;
  environment?: string;
  readOnly?: boolean;
}

export const BUILTIN_SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'builtin-new',
    name: 'new',
    description: 'Start a fresh conversation',
    descriptionZh: '开启一个新对话',
    descKey: 'palette.cmd.new.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-connect',
    name: 'connect',
    description: 'Configure IM bots, model providers, or servers via conversation',
    descriptionZh: '用对话一键接入 IM 机器人、模型 API、远程后端或扫描本机引擎',
    descKey: 'palette.cmd.connect.desc',
    category: 'builtin',
    actionKind: 'template',
    template: '/connect ',
  },
  {
    id: 'builtin-hire',
    name: 'hire',
    description: 'Create an AI Companion / Digital Employee via conversation',
    descriptionZh: '用一句话创建智能体伙伴 / 数字员工并绑定引擎',
    descKey: 'palette.cmd.hire.desc',
    category: 'builtin',
    actionKind: 'template',
    template: '/hire ',
  },
  {
    id: 'builtin-app',
    name: 'app',
    description: 'Create or customize a 3D scenario app in this chat',
    descriptionZh: '在真实对话中创建自定义场景应用（搭配 32 款 3D 图标）',
    descKey: 'palette.cmd.app.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-task',
    name: 'task',
    description: 'Create a tracked Task, Goal, or Schedule via conversation',
    descriptionZh: '用一句话新建任务、长期目标或定时巡检',
    descKey: 'palette.cmd.task.desc',
    category: 'builtin',
    actionKind: 'template',
    template: '/task ',
  },
  {
    id: 'builtin-goal',
    name: 'goal',
    description: 'Create or view tracked long-horizon goals with periodic checkpoints',
    descriptionZh: '新建或查看追踪中的长期目标（含定时推进检查）',
    descKey: 'palette.cmd.goal.desc',
    category: 'builtin',
    actionKind: 'template',
    template: '/goal ',
  },
  {
    id: 'builtin-files',
    name: 'files',
    description: 'Open workspace Files browser on the right',
    descriptionZh: '在右侧打开工作区文件浏览器',
    descKey: 'palette.cmd.files.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-diff',
    name: 'diff',
    description: 'Inspect current Git Diff changes',
    descriptionZh: '在右侧查看当前 Git Diff 变更',
    descKey: 'palette.cmd.diff.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-terminal',
    name: 'terminal',
    description: 'Open guarded workspace Terminal',
    descriptionZh: '在右侧打开受控工作区终端',
    descKey: 'palette.cmd.terminal.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-workflow',
    name: 'workflow',
    description: 'Run or create deterministic dev workflows (.mateone/workflows)',
    descriptionZh: '运行或创建确定性开发工作流（支持 .mateone/workflows 与 MCP）',
    descKey: 'palette.cmd.workflow.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-db',
    name: 'db',
    description: 'Open multi-database connector, auto-discover, SQL & inspection',
    descriptionZh: '打开多数据库连接器（自动探测、SSH 隧道、AST 安全 SQL 与巡检）',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-review',
    name: 'review',
    description: 'Attach @git-diff and run a code review',
    descriptionZh: '自动附带当前 Git Diff 并发起代码审查',
    descKey: 'palette.cmd.review.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-handoff',
    name: 'handoff',
    description: 'Cycle Agent Harness (Claude Code / Codex / Pi / ACP / AgentScope)',
    descriptionZh: '切换当前会话的 Agent Harness 引擎',
    descKey: 'palette.cmd.handoff.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-compact',
    name: 'compact',
    description: 'Compact conversation context into a summary checkpoint',
    descriptionZh: '将当前对话上下文压缩为结构化摘要检查点',
    descKey: 'palette.cmd.compact.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-clear',
    name: 'clear',
    description: 'Clear composer draft, quotes, and attached files',
    descriptionZh: '清空输入框草稿、引用和已附加文件',
    descKey: 'palette.cmd.clear.desc',
    category: 'builtin',
    actionKind: 'action',
  },
  {
    id: 'builtin-plan',
    name: 'plan',
    description: 'Draft a step-by-step implementation & verification plan',
    descriptionZh: '插入分步实施与验证规划提示词',
    descKey: 'palette.cmd.plan.desc',
    category: 'builtin',
    actionKind: 'template',
    templateKey: 'palette.cmd.plan.tpl',
    template: '请先调研并制定一份分步骤的实施与验证计划（含风险点与关键文件路径）：',
  },
  {
    id: 'builtin-explain',
    name: 'explain',
    description: 'Explain architecture, data flow, and key symbols',
    descriptionZh: '插入源码架构与数据流解析提示词',
    descKey: 'palette.cmd.explain.desc',
    category: 'builtin',
    actionKind: 'template',
    templateKey: 'palette.cmd.explain.tpl',
    template: '请结合代码结构详细解析关键模块职责、数据流转和边界条件：',
  },
  {
    id: 'builtin-test',
    name: 'test',
    description: 'Design unit/integration tests and verification commands',
    descriptionZh: '插入单测/集成测试设计与验证命令提示词',
    descKey: 'palette.cmd.test.desc',
    category: 'builtin',
    actionKind: 'template',
    templateKey: 'palette.cmd.test.tpl',
    template: '请为当前改动补充覆盖边界条件的单元测试与回归验证命令：',
  },
];

export function detectComposerTrigger(text: string, caret: number): ComposerTrigger {
  const safeCaret = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, safeCaret);

  for (let i = before.length - 1; i >= 0; i -= 1) {
    const ch = before[i];
    if (/\s/.test(ch)) {
      break;
    }
    if (ch === '/' || ch === '@') {
      const prev = i === 0 ? '' : before[i - 1];
      if (i === 0 || /\s/.test(prev)) {
        const query = before.slice(i + 1);
        return ch === '/'
          ? { kind: 'slash', query, from: i, to: safeCaret }
          : { kind: 'at', query, from: i, to: safeCaret };
      }
      break;
    }
  }
  return { kind: 'none' };
}

export function replaceTriggerRange(
  text: string,
  trigger: Exclude<ComposerTrigger, { kind: 'none' }>,
  replacement: string,
): { nextText: string; nextCaret: number } {
  const head = text.slice(0, trigger.from);
  const tail = text.slice(trigger.to);
  const nextText = `${head}${replacement}${tail}`;
  return {
    nextText,
    nextCaret: head.length + replacement.length,
  };
}

export function mergeAndFilterSlashCommands(
  skills: readonly SkillSummary[],
  query: string,
): SlashCommandItem[] {
  const skillItems: SlashCommandItem[] = skills.map((s) => ({
    id: `skill-${s.id}`,
    name: (s.slug || s.name).replace(/^\/+/, ''),
    description: s.summary || s.name,
    descriptionZh: s.summary || s.name,
    category: 'skill',
    actionKind: 'action',
    skill: s,
  }));

  const merged = [...BUILTIN_SLASH_COMMANDS, ...skillItems];
  const q = query.trim().toLowerCase();
  if (!q) return merged.slice(0, 24);

  return merged
    .filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.descriptionZh.toLowerCase().includes(q),
    )
    .slice(0, 24);
}

function scoreAtItem(item: AtResourceItem, q: string): number {
  if (!q) {
    if (item.type === 'git-diff') return 120;
    if (item.type === 'bot') return 90;
    if (item.type === 'skill') return 85;
    if (item.type === 'mcp') return 82;
    if (item.type === 'memory') return 80;
    return 70;
  }
  const name = item.name.toLowerCase();
  const path = item.relPath.toLowerCase();
  if (name === q) return 200;
  if (name.startsWith(q)) return 160;
  if (name.includes(q)) return 120;
  if (path.includes(q)) return 80;
  return -1;
}

export function filterAtResources(
  items: readonly AtResourceItem[],
  query: string,
  limit = 12,
): AtResourceItem[] {
  const q = query.trim().toLowerCase();
  const scored: Array<{ item: AtResourceItem; score: number }> = [];
  for (const item of items) {
    const score = scoreAtItem(item, q);
    if (score >= 0) {
      scored.push({ item, score });
    }
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.item.name.localeCompare(b.item.name) ||
      a.item.relPath.localeCompare(b.item.relPath),
  );
  return scored.slice(0, Math.max(1, limit)).map((entry) => entry.item);
}
