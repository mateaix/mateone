import { discoverLocalModelsDualPlane, streamLocalModelChat } from '../../lib/localRuntime';
import {
  parseBotMarkdownImport,
  type BotPermissionPolicy,
} from './companionTypes';

export interface CompanionSkillOption {
  id: string;
  slug: string;
  name: string;
  summary?: string;
}

export interface CompanionCreationDraft {
  name: string;
  rolePrompt: string;
  systemInstructions: string;
  emoji: string;
  color: string;
  permissionPolicy: BotPermissionPolicy;
  skills: string[];
  starterPrompts: string[];
  source: 'ai' | 'fallback';
}

export interface MarkdownCompanionPreview {
  name: string;
  suggestedName: string;
  isDuplicate: boolean;
  rolePrompt: string;
  systemInstructions: string;
  defaultHarness: string;
  harnessExplicit: boolean;
  defaultModel: string;
  emoji: string;
  color: string;
  permissionPolicy: BotPermissionPolicy;
  linkedWorkspace: string;
  skills: string[];
}

const VALID_COLORS = new Set([
  'slate',
  'indigo',
  'emerald',
  'amber',
  'rose',
  'violet',
  'copper',
  'olive',
]);

const VALID_EMOJIS = new Set([
  '🤖',
  '🏗️',
  '🛡️',
  '🔬',
  '🎨',
  '⚡',
  '🧠',
  '🔍',
  '🛠️',
  '🧭',
  '📐',
  '🚀',
  '🪐',
  '🐱',
  '👑',
  '⭐',
]);

export function normalizeBotName(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase();
}

export function isDuplicateBotName(
  name: string,
  existingNames: readonly string[],
  ignoreName?: string | null,
): boolean {
  const clean = normalizeBotName(name);
  if (!clean) return false;
  const ignored = ignoreName ? normalizeBotName(ignoreName) : '';
  return existingNames.some((candidate) => {
    const norm = normalizeBotName(candidate);
    if (!norm) return false;
    if (ignored && norm === ignored) return false;
    return norm === clean;
  });
}

export function availableBotName(baseName: string, existingNames: readonly string[]): string {
  const base = baseName.trim() || 'Companion';
  const used = new Set(existingNames.map(normalizeBotName).filter(Boolean));
  if (!used.has(normalizeBotName(base))) return base;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base} ${suffix}`;
    if (!used.has(normalizeBotName(candidate))) return candidate;
  }
  return `${base} ${Date.now()}`;
}

export function hasExplicitHarnessFrontmatter(markdown: string): boolean {
  const raw = markdown.trim();
  if (!raw.startsWith('---')) return false;
  const endIdx = raw.indexOf('\n---', 3);
  if (endIdx <= 0) return false;
  const fm = raw.slice(3, endIdx);
  return fm
    .split(/\r?\n/)
    .some((line) => /^\s*(?:harness|defaultharness)\s*:\s*\S+/i.test(line));
}

export function parseMarkdownCompanionPreview(
  markdown: string,
  opts: {
    existingNames: readonly string[];
    fallbackHarness: string;
  },
): MarkdownCompanionPreview {
  const harnessExplicit = hasExplicitHarnessFrontmatter(markdown);
  const parsed = parseBotMarkdownImport(markdown, opts.fallbackHarness) as Record<string, unknown>;
  const name = String(parsed.name ?? '').trim() || 'Imported Companion';
  const isDuplicate = isDuplicateBotName(name, opts.existingNames);
  const suggestedName = availableBotName(name, opts.existingNames);

  let avatar: Record<string, unknown> = {};
  let tools: Record<string, unknown> = {};
  let skills: string[] = [];
  try {
    avatar = JSON.parse(String(parsed.avatarJson ?? '{}')) as Record<string, unknown>;
  } catch {
    avatar = {};
  }
  try {
    tools = JSON.parse(String(parsed.toolsJson ?? '{}')) as Record<string, unknown>;
  } catch {
    tools = {};
  }
  try {
    const rawSkills = JSON.parse(String(parsed.skillsJson ?? '[]'));
    if (Array.isArray(rawSkills)) {
      skills = rawSkills.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
    }
  } catch {
    skills = [];
  }

  const rawPolicy = tools.permissionPolicy;
  const permissionPolicy: BotPermissionPolicy =
    rawPolicy === 'plan' || rawPolicy === 'acceptEdits' ? rawPolicy : 'default';

  return {
    name,
    suggestedName,
    isDuplicate,
    rolePrompt: String(parsed.rolePrompt ?? '').trim(),
    systemInstructions: String(parsed.systemInstructions ?? '').trim(),
    defaultHarness: harnessExplicit
      ? String(parsed.defaultHarness ?? opts.fallbackHarness)
      : opts.fallbackHarness,
    harnessExplicit,
    defaultModel: String(parsed.defaultModel ?? '').trim(),
    emoji: String(avatar.emoji ?? '🤖').trim() || '🤖',
    color: String(avatar.color ?? 'slate').trim() || 'slate',
    permissionPolicy,
    linkedWorkspace: String(avatar.linkedWorkspace ?? '').trim(),
    skills,
  };
}

function matchRelevantSkills(
  promptLower: string,
  availableSkills: readonly CompanionSkillOption[],
): string[] {
  if (!availableSkills.length) return [];
  const matched: string[] = [];
  const isArch = /架构|arch|rfc|设计|system|边界|耦合/.test(promptLower);
  const isCode = /代码|审查|review|rust|ts|java|python|go|pr|重构|bug|并发|性能|安全/.test(promptLower);
  const isUi = /ui|ux|前端|原型|交互|页面|设计|html|css|组件|design|prototype/.test(promptLower);
  const isPrd = /prd|产品|需求|规划|路线|文档|分析|product|spec|roadmap/.test(promptLower);

  for (const sk of availableSkills) {
    const slug = sk.slug.toLowerCase();
    const hitDirect = promptLower.includes(slug) || promptLower.includes(sk.name.toLowerCase());
    const hitTopic =
      (isArch && slug.includes('arch')) ||
      (isCode && slug.includes('review')) ||
      (isUi && (slug.includes('ui') || slug.includes('prototype'))) ||
      (isPrd && slug.includes('prd'));
    if (hitDirect || hitTopic) {
      matched.push(sk.slug || sk.id);
    }
    if (matched.length >= 3) break;
  }
  return Array.from(new Set(matched));
}

function deriveShortName(prompt: string, isZh: boolean, category: string): string {
  const clean = prompt
    .replace(/[，。！？、；："'“”‘’()（）]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return isZh ? '新伙伴' : 'New Companion';

  const roleMatch = clean.match(
    /(?:作为|专注|擅长|负责|帮助我|帮我|做一个|创建(?:一个)?)\s*([^的\s]{2,10})/,
  );
  if (isZh) {
    if (category === 'security') return '安全审查专家';
    if (category === 'arch') return /rust/i.test(clean) ? 'Rust 架构师' : '系统架构顾问';
    if (category === 'ui') return '交互原型设计师';
    if (category === 'qa') return '质量测试专家';
    if (category === 'prd') return '产品需求顾问';
    if (category === 'data') return '数据分析助手';
    if (category === 'ops') return 'SRE 运维顾问';
    if (category === 'legal') return '法务合规审查';
    if (category === 'finance') return '财务分析顾问';
    if (roleMatch?.[1]) return `${roleMatch[1]}助手`.slice(0, 14);
    return clean.slice(0, 10);
  }
  if (category === 'security') return 'Security Reviewer';
  if (category === 'arch') return /rust/i.test(clean) ? 'Rust Architect' : 'Systems Architect';
  if (category === 'ui') return 'UI Prototype Designer';
  if (category === 'qa') return 'QA Automation Lead';
  if (category === 'prd') return 'Product Advisor';
  if (category === 'data') return 'Data Analyst';
  if (category === 'ops') return 'SRE Specialist';
  if (category === 'legal') return 'Compliance Reviewer';
  if (category === 'finance') return 'FinOps Analyst';
  return clean.split(' ').slice(0, 3).join(' ').slice(0, 24);
}

export function buildDeterministicCompanionDraft(
  prompt: string,
  opts: {
    existingNames: readonly string[];
    availableSkills?: readonly CompanionSkillOption[];
    isZh: boolean;
  },
): CompanionCreationDraft {
  const raw = prompt.trim();
  const lower = raw.toLowerCase();
  const isZh = opts.isZh;

  let category = 'general';
  let emoji = '🤖';
  let color = 'slate';
  let permissionPolicy: BotPermissionPolicy = 'default';

  if (/架构|并发|系统设计|rfc|arch|distributed|microservice/.test(lower)) {
    category = 'arch';
    emoji = '🏗️';
    color = 'indigo';
    permissionPolicy = 'plan';
  } else if (/安全|漏洞|权限|渗透|dlp|合规审查|security|audit|cve/.test(lower)) {
    category = 'security';
    emoji = '🛡️';
    color = 'emerald';
    permissionPolicy = 'plan';
  } else if (/ui|ux|前端|原型|交互|页面|设计|html|css|prototype|design/.test(lower)) {
    category = 'ui';
    emoji = '🎨';
    color = 'rose';
    permissionPolicy = 'default';
  } else if (/测试|qa|回归|用例|断言|e2e|pytest|vitest|test/.test(lower)) {
    category = 'qa';
    emoji = '🔬';
    color = 'emerald';
    permissionPolicy = 'default';
  } else if (/prd|产品|需求|规划|路线|用户故事|product|roadmap|spec/.test(lower)) {
    category = 'prd';
    emoji = '🧭';
    color = 'indigo';
    permissionPolicy = 'plan';
  } else if (/数据|sql|指标|报表|分析|BI|analytics|data|metric/.test(lower)) {
    category = 'data';
    emoji = '📐';
    color = 'violet';
    permissionPolicy = 'plan';
  } else if (/运维|sre|告警|k8s|docker|发布|监控|ops|incident|deploy/.test(lower)) {
    category = 'ops';
    emoji = '⚡';
    color = 'amber';
    permissionPolicy = 'plan';
  } else if (/法务|合同|隐私|gdpr|条款|legal|contract|compliance/.test(lower)) {
    category = 'legal';
    emoji = '🛡️';
    color = 'violet';
    permissionPolicy = 'plan';
  } else if (/财务|预算|成本|finops|roi|finance|budget|pricing/.test(lower)) {
    category = 'finance';
    emoji = '📊';
    color = 'copper';
    permissionPolicy = 'plan';
  }

  const baseName = deriveShortName(raw, isZh, category);
  const name = availableBotName(baseName, opts.existingNames);
  const skills = matchRelevantSkills(lower, opts.availableSkills ?? []);

  const rolePrompt = isZh
    ? raw.slice(0, 140) || `${name}，专注高质量分析与落地交付。`
    : raw.slice(0, 160) || `${name} focused on crisp analysis and reliable execution.`;

  const systemInstructions = isZh
    ? [
        `你是一名${name}。核心职责：${raw}`,
        '工作准则：先结合实际文件、上下文与事实分析，避免空泛套话；直接给出清晰结论、关键权衡与可执行的下一步建议。',
        permissionPolicy === 'plan'
          ? '默认以只读评审/规划方式输出结论与风险提示，涉及破坏性改动前先确认。'
          : '保持改动最小且可验证，完成后说明检查结果。',
      ].join('\n')
    : [
        `You are ${name}. Core mission: ${raw}`,
        'Ground answers in real files, constraints, and evidence. Be concise, surface trade-offs clearly, and propose concrete next steps.',
        permissionPolicy === 'plan'
          ? 'Default to read-only review and planning; ask before destructive changes.'
          : 'Keep changes minimal and verifiable, summarizing how you verified them.',
      ].join('\n');

  const starterPrompts = isZh
    ? [
        `围绕「${name}」职责，帮我审查当前方案的关键风险`,
        '先给出 3 点最核心结论和最小可行改进步骤',
      ]
    : [
        `Review my current approach from a ${name} perspective`,
        'Give me the top 3 conclusions and smallest actionable next steps',
      ];

  return {
    name,
    rolePrompt,
    systemInstructions,
    emoji: VALID_EMOJIS.has(emoji) ? emoji : '🤖',
    color: VALID_COLORS.has(color) ? color : 'slate',
    permissionPolicy,
    skills,
    starterPrompts,
    source: 'fallback',
  };
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function generateCompanionDraft(input: {
  prompt: string;
  existingNames: readonly string[];
  availableSkills: readonly CompanionSkillOption[];
  isZh: boolean;
  signal?: AbortSignal;
}): Promise<CompanionCreationDraft> {
  const fallback = buildDeterministicCompanionDraft(input.prompt, {
    existingNames: input.existingNames,
    availableSkills: input.availableSkills,
    isZh: input.isZh,
  });

  try {
    const discovery = await discoverLocalModelsDualPlane();
    const model = discovery.report?.models?.find((m) => Boolean(m.baseUrl && m.id));
    if (!model) return fallback;

    const timeoutSignal = AbortSignal.timeout(18_000);
    const signal = input.signal ? AbortSignal.any([input.signal, timeoutSignal]) : timeoutSignal;
    const skillCatalog = input.availableSkills.slice(0, 30).map((s) => ({
      slug: s.slug || s.id,
      name: s.name,
    }));

    const sysPrompt = [
      'Return ONLY a single strict JSON object matching this schema (no prose, no markdown):',
      '{"name":"short distinctive name","rolePrompt":"1-sentence role","systemInstructions":"actionable instructions","emoji":"one of 🤖 🏗️ 🛡️ 🔬 🎨 ⚡ 🧠 🔍 🛠️ 🧭 📐 🚀","color":"one of slate indigo emerald amber rose violet copper olive","permissionPolicy":"default|plan|acceptEdits","skillSlugs":["exact slug from catalog"],"starterPrompts":["prompt 1","prompt 2"]}',
      input.isZh ? 'Write name, rolePrompt, systemInstructions, and starterPrompts in natural Simplified Chinese.' : 'Write all text fields in crisp English.',
      'Prefer "plan" for review/architecture/audit/legal/finance roles.',
    ].join('\n');

    const res = await streamLocalModelChat({
      baseUrl: model.baseUrl,
      model: model.id,
      messages: [
        { role: 'system', content: sysPrompt },
        {
          role: 'user',
          content: JSON.stringify({
            request: input.prompt.trim(),
            existingNames: input.existingNames.slice(0, 30),
            availableSkills: skillCatalog,
          }),
        },
      ],
      signal,
    });

    const parsed = extractJsonObject(res.content);
    if (!parsed) return fallback;

    const allowedSkillSlugs = new Set(input.availableSkills.map((s) => s.slug || s.id));
    const rawName = typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 32) : fallback.name;
    const rawRole = typeof parsed.rolePrompt === 'string' && parsed.rolePrompt.trim() ? parsed.rolePrompt.trim().slice(0, 200) : fallback.rolePrompt;
    const rawInst = typeof parsed.systemInstructions === 'string' && parsed.systemInstructions.trim()
      ? parsed.systemInstructions.trim().slice(0, 2000)
      : fallback.systemInstructions;
    const rawEmoji = typeof parsed.emoji === 'string' && VALID_EMOJIS.has(parsed.emoji.trim())
      ? parsed.emoji.trim()
      : fallback.emoji;
    const rawColor = typeof parsed.color === 'string' && VALID_COLORS.has(parsed.color.trim())
      ? parsed.color.trim()
      : fallback.color;
    const rawPolicy = parsed.permissionPolicy;
    const permissionPolicy: BotPermissionPolicy =
      rawPolicy === 'plan' || rawPolicy === 'acceptEdits' || rawPolicy === 'default'
        ? rawPolicy
        : fallback.permissionPolicy;
    const skills = Array.isArray(parsed.skillSlugs)
      ? Array.from(
          new Set(
            parsed.skillSlugs.filter(
              (s): s is string => typeof s === 'string' && allowedSkillSlugs.has(s),
            ),
          ),
        ).slice(0, 4)
      : fallback.skills;
    const starters = Array.isArray(parsed.starterPrompts)
      ? parsed.starterPrompts
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 120))
          .slice(0, 3)
      : fallback.starterPrompts;

    return {
      name: availableBotName(rawName, input.existingNames),
      rolePrompt: rawRole,
      systemInstructions: rawInst,
      emoji: rawEmoji,
      color: rawColor,
      permissionPolicy,
      skills,
      starterPrompts: starters.length > 0 ? starters : fallback.starterPrompts,
      source: 'ai',
    };
  } catch {
    return fallback;
  }
}

export interface BotModelOption {
  value: string;
  label: string;
  isLocal?: boolean;
}

export function buildBotModelOptions(input: {
  localModels: ReadonlyArray<{ id: string; displayName?: string | null }>;
  knownModels: readonly string[] | null | undefined;
  labels: { followDefault: string; localTag: string; customOption: string };
}): BotModelOption[] {
  const seen = new Set<string>();
  const options: BotModelOption[] = [{ value: '', label: input.labels.followDefault }];

  for (const lm of input.localModels) {
    const id = lm.id?.trim();
    if (!id) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const display = lm.displayName?.trim() || id;
    options.push({
      value: id,
      label: `${display} · ${input.labels.localTag}`,
      isLocal: true,
    });
  }

  for (const rawId of input.knownModels ?? []) {
    const id = rawId?.trim();
    if (!id) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ value: id, label: id });
  }

  options.push({ value: '__custom__', label: input.labels.customOption });
  return options;
}

export function sortAndFoldCapabilities<
  T extends { id: string; label: string; checked: boolean },
>(
  items: readonly T[],
  opts: { query?: string; expanded?: boolean; foldLimit?: number } = {},
): { shown: T[]; hiddenCount: number } {
  const q = opts.query?.trim().toLowerCase() ?? '';
  const foldLimit = opts.foldLimit ?? 6;
  const filtered = q
    ? items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) || item.id.toLowerCase().includes(q),
      )
    : [...items];

  filtered.sort((a, b) => Number(b.checked) - Number(a.checked));

  if (opts.expanded || q || filtered.length <= foldLimit + 1) {
    return { shown: filtered, hiddenCount: 0 };
  }
  return {
    shown: filtered.slice(0, foldLimit),
    hiddenCount: filtered.length - foldLimit,
  };
}

export function formatProbeErrorMessage(err: unknown, timeoutText: string): string {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return timeoutText;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/aborted|timeout|timed out/i.test(msg)) {
    return timeoutText;
  }
  return msg || 'Probe failed';
}
