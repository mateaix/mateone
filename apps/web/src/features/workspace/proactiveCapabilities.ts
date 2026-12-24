import type { UiSelectOption } from '../../components/ui';
import type { SkillSummary } from './composerPalette';

export interface BuiltinProactiveSkillDef {
  id: string;
  slug: string;
  labelZh: string;
  labelEn: string;
  summaryZh: string;
  summaryEn: string;
  keywords: string[];
  contentMarkdown: string;
}

export const ALWAYS_ON_SKILLS_KEY = 'mateone.alwaysOnSkills.v1';
export const ALWAYS_ON_SKILLS_EVENT = 'mateone:always-on-skills';

export const BUILTIN_PROACTIVE_SKILLS: ReadonlyArray<BuiltinProactiveSkillDef> = [
  {
    id: 'builtin:code-review',
    slug: 'code-review',
    labelZh: '代码审查',
    labelEn: 'Code Review',
    summaryZh: '聚焦正确性、边界条件、安全隐患与最小修复方案',
    summaryEn: 'Focus on correctness, edge cases, security, and minimal fixes',
    keywords: [
      '代码审查',
      '审查',
      'review',
      'code review',
      'cr',
      '检查代码',
      '排查',
      '隐患',
      '安全漏洞',
      '审计',
    ],
    contentMarkdown: [
      'Review the code or diff with senior-engineer rigor:',
      '1. Prioritize real correctness bugs, edge cases, race conditions, and security issues over style nitpicks.',
      '2. Cite exact file paths/lines when available.',
      '3. Propose the smallest safe fix for each issue and summarize overall risk clearly.',
    ].join('\n'),
  },
  {
    id: 'builtin:product-prd',
    slug: 'product-prd',
    labelZh: '产品 PRD',
    labelEn: 'Product PRD',
    summaryZh: '输出结构化需求文档：目标、用户流程、验收标准与非目标',
    summaryEn: 'Draft structured specs with goals, flows, acceptance criteria, and non-goals',
    keywords: [
      'prd',
      '需求文档',
      '产品方案',
      '功能规格',
      '产品设计',
      '用户故事',
      '验收标准',
      'product spec',
      'spec',
    ],
    contentMarkdown: [
      'Produce a crisp, ready-to-deliver product specification (PRD) in Markdown with:',
      '1. Problem statement & user value.',
      '2. Scope and explicit Non-Goals.',
      '3. Core user flows & edge states.',
      '4. Clear acceptance criteria and success metrics.',
    ].join('\n'),
  },
  {
    id: 'builtin:arch-rfc',
    slug: 'arch-rfc',
    labelZh: '架构方案',
    labelEn: 'Architecture RFC',
    summaryZh: '输出含边界、Mermaid 流程图、风险与落地的技术方案',
    summaryEn: 'Draft technical RFCs with boundaries, Mermaid diagrams, risks, and rollout',
    keywords: [
      '架构方案',
      '技术方案',
      '系统设计',
      '架构设计',
      'rfc',
      'design doc',
      'architecture',
      '高可用',
      '限流方案',
      '拆分方案',
    ],
    contentMarkdown: [
      'Write a concise, actionable technical RFC in Markdown:',
      '1. Background & constraints.',
      '2. Core architecture & component boundaries (include a simple Mermaid flowchart with quoted labels for parentheses).',
      '3. Key trade-offs, failure modes, and mitigations.',
      '4. Step-by-step rollout & verification plan.',
    ].join('\n'),
  },
  {
    id: 'builtin:ui-prototype',
    slug: 'ui-prototype',
    labelZh: '交互原型',
    labelEn: 'UI Prototype',
    summaryZh: '生成单文件可交互 HTML/CSS/JS 原型，支持实时预览',
    summaryEn: 'Generate a clean self-contained HTML/CSS/JS interactive prototype',
    keywords: [
      '交互原型',
      '原型页面',
      'html 原型',
      '页面原型',
      '界面原型',
      'ui 原型',
      'mockup',
      'wireframe',
      'prototype',
      '可视化页面',
    ],
    contentMarkdown: [
      'Build a polished, minimal single-file HTML prototype in one ```html fenced block:',
      '- Include complete `<!doctype html>`, clean responsive CSS (system font stack, generous whitespace, high contrast), and real working JS interactions.',
      '- Keep it concise, self-contained, and zero external CDN dependencies.',
    ].join('\n'),
  },
];

const BUILTIN_SLUG_SET = new Set(BUILTIN_PROACTIVE_SKILLS.map((s) => s.slug.toLowerCase()));

export function isBuiltinSkillSlug(slug: string): boolean {
  return BUILTIN_SLUG_SET.has(slug.trim().toLowerCase());
}

export function readAlwaysOnSkillSlugs(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ALWAYS_ON_SKILLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const slug = item.trim().toLowerCase();
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      out.push(slug);
    }
    return out;
  } catch {
    return [];
  }
}

export function toggleAlwaysOnSkill(slug: string): string[] {
  const clean = slug.trim().toLowerCase();
  if (!clean) return readAlwaysOnSkillSlugs();
  const current = readAlwaysOnSkillSlugs();
  const next = current.includes(clean)
    ? current.filter((s) => s !== clean)
    : [clean, ...current];
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ALWAYS_ON_SKILLS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ALWAYS_ON_SKILLS_EVENT));
  }
  return next;
}

export function mergeCatalogWithBuiltinSkills(
  userSkills: readonly SkillSummary[],
  isZh = false,
): SkillSummary[] {
  const seen = new Set<string>();
  const merged: SkillSummary[] = [];

  for (const s of userSkills) {
    const slug = (s.slug || s.name).trim().toLowerCase();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    merged.push(s);
  }

  for (const def of BUILTIN_PROACTIVE_SKILLS) {
    if (seen.has(def.slug)) continue;
    seen.add(def.slug);
    merged.push({
      id: def.id,
      slug: def.slug,
      name: isZh ? def.labelZh : def.labelEn,
      summary: isZh ? def.summaryZh : def.summaryEn,
      contentMarkdown: def.contentMarkdown,
    });
  }

  return merged;
}

export function matchProactiveSkills(params: {
  draft: string;
  skills: readonly SkillSummary[];
  attachedKeys: ReadonlySet<string>;
  alwaysOnSlugs: ReadonlySet<string>;
  isZh?: boolean;
}): SkillSummary[] {
  const { draft, skills, attachedKeys, alwaysOnSlugs, isZh = false } = params;
  const trimmed = draft.trim();
  if (trimmed.length < 4 || trimmed.startsWith('/')) return [];

  const lowerDraft = trimmed.toLowerCase();
  const catalog = mergeCatalogWithBuiltinSkills(skills, isZh);
  const builtinKeywords = new Map(
    BUILTIN_PROACTIVE_SKILLS.map((def) => [def.slug.toLowerCase(), def.keywords]),
  );

  const scored: Array<{ skill: SkillSummary; score: number }> = [];
  for (const skill of catalog) {
    const slug = (skill.slug || skill.name).trim().toLowerCase();
    if (!slug) continue;
    if (attachedKeys.has(`skill:${slug}`) || alwaysOnSlugs.has(slug)) continue;

    let score = 0;
    const kwList = builtinKeywords.get(slug) ?? [];
    for (const kw of kwList) {
      if (lowerDraft.includes(kw.toLowerCase())) {
        score += kw.length >= 4 ? 3 : 2;
      }
    }
    if (slug.length >= 3 && lowerDraft.includes(slug)) {
      score += 3;
    }
    const nameLower = skill.name.trim().toLowerCase();
    if (nameLower.length >= 2 && lowerDraft.includes(nameLower)) {
      score += 3;
    }
    if (score > 0) {
      scored.push({ skill, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((entry) => entry.skill);
}

const ENGINEERING_INTENT_RE =
  /修改代码|改代码|重构|写测试|写个测试|跑测试|运行测试|排查仓库|排查.*测试|读源码|分析项目|修\s*bug|修复.*bug|新建文件|查看\s*diff|git\s+diff|\brefactor\b|\bfix\s+(?:the\s+)?bug\b|\brun\s+tests?\b|\bedit\s+files?\b|\binspect\s+repo\b|\bcargo\s+test\b|\bnpm\s+test\b/i;

export function detectCliTakeoverSuggestion(params: {
  draft: string;
  modelSelection: string;
  compareMode: boolean;
  modelSourceOptions: readonly UiSelectOption[];
}): { cliValue: string; cliLabel: string } | null {
  const { draft, modelSelection, compareMode, modelSourceOptions } = params;
  if (compareMode || modelSelection.startsWith('cli::')) return null;
  const trimmed = draft.trim();
  if (trimmed.length < 5 || trimmed.startsWith('/')) return null;
  if (!ENGINEERING_INTENT_RE.test(trimmed)) return null;

  const readyClis = modelSourceOptions.filter((opt) => {
    if (!opt.value.startsWith('cli::')) return false;
    const desc = (opt.description ?? '').toLowerCase();
    if (desc.includes('需认证') || desc.includes('login required') || desc.includes('未安装')) {
      return false;
    }
    return true;
  });

  if (readyClis.length === 0) return null;
  const preferred = readyClis.find((opt) => opt.value === 'cli::codex') ?? readyClis[0];
  return { cliValue: preferred.value, cliLabel: preferred.label };
}
