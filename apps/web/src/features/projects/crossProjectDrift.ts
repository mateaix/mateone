import type { ProjectKind } from '../apps/appsCatalog';
import { PROJECT_KIND_DEFAULT_APPS, type ManagedProject } from './projectsStore';

export interface CrossProjectDriftSuggestion {
  reason: 'existing-project' | 'new-project';
  targetProject?: ManagedProject;
  suggestedTitle: string;
  suggestedKind: ProjectKind;
  suggestedAppIds: string[];
  explanation: string;
}

const DOMAIN_SIGNALS: ReadonlyArray<{
  kind: ProjectKind;
  strongKeywords: string[];
  keywords: string[];
}> = [
  {
    kind: 'code',
    strongKeywords: ['小程序源码', '写个后端接口', '开发一个网站', 'react 组件', 'rust 模块', 'build an app', 'new web app'],
    keywords: ['代码', '接口', 'api', '数据库', '前端', '后端', 'bug', '重构', '单元测试', 'react', 'typescript', 'rust', 'java', 'python', 'sql'],
  },
  {
    kind: 'content',
    strongKeywords: ['短视频脚本', '口播稿', 'ppt 大纲', '发布会 ppt', '演讲稿', 'short video script', 'slide deck', 'pitch deck'],
    keywords: ['短视频', '分镜', '抖音', '小红书', '视频号', '口播', 'ppt', '演示文稿', '幻灯片', '路演', '文案', '公众号', '文章'],
  },
  {
    kind: 'product',
    strongKeywords: ['需求文档', '产品原型', '写一份 prd', 'product spec', 'draft a prd'],
    keywords: ['prd', '需求', '原型', '用户故事', '里程碑', '排期', '项目计划', '验收标准', '产品规划', '会议纪要'],
  },
  {
    kind: 'business',
    strongKeywords: ['开发信', '客户报价方案', '销售话术', 'cold outreach', 'sales proposal'],
    keywords: ['销售', '客户', '异议', '报价', '成交', '破冰', '续费', '渠道', '商务', '增长'],
  },
  {
    kind: 'data',
    strongKeywords: ['excel 公式', '财务报表', '现金流预测', '盈亏平衡', 'financial forecast', 'spreadsheet formula'],
    keywords: ['excel', '表格', '公式', '财务', '预算', '盈亏', '现金流', '成本', '毛利', '透视表', 'csv', 'kpi'],
  },
];

const NEW_PROJECT_PHRASES = [
  '新项目',
  '另一个项目',
  '新建一个',
  '单独建个',
  '另起一个',
  '帮我做一个',
  'start a new project',
  'separate project',
  'build a new',
];

function inferSuggestedTitle(prompt: string, kind: ProjectKind, isZh: boolean): string {
  const cleaned = prompt
    .replace(/\s+/g, ' ')
    .replace(/^(帮我|请帮我|我要|我想|麻烦|please|can you)\s*/i, '')
    .replace(/[。！!？?].*$/, '')
    .trim();
  if (cleaned.length >= 4) {
    return cleaned.slice(0, 22);
  }
  const defaults: Record<ProjectKind, { zh: string; en: string }> = {
    code: { zh: '新代码项目', en: 'New Code Project' },
    content: { zh: '新内容项目', en: 'New Content Project' },
    product: { zh: '新产品项目', en: 'New Product Project' },
    business: { zh: '新业务项目', en: 'New Business Project' },
    data: { zh: '新分析项目', en: 'New Data Project' },
  };
  return isZh ? defaults[kind].zh : defaults[kind].en;
}

export function detectCrossProjectDrift(params: {
  prompt: string;
  activeProject: ManagedProject | null;
  allProjects: readonly ManagedProject[];
  isZh?: boolean;
}): CrossProjectDriftSuggestion | null {
  const { prompt, activeProject, allProjects, isZh = true } = params;
  const trimmed = prompt.trim();
  if (trimmed.length < 10 || !activeProject) return null;

  const lower = trimmed.toLowerCase();

  // Staying explicitly inside the active project
  if (
    activeProject.name.trim().length >= 2 &&
    lower.includes(activeProject.name.trim().toLowerCase())
  ) {
    return null;
  }

  // 1. Check explicit mention of another managed project
  for (const other of allProjects) {
    if (other.id === activeProject.id) continue;
    const otherName = other.name.trim();
    if (otherName.length >= 2 && lower.includes(otherName.toLowerCase())) {
      return {
        reason: 'existing-project',
        targetProject: other,
        suggestedTitle: other.name,
        suggestedKind: other.kind,
        suggestedAppIds: other.appIds.length > 0 ? other.appIds : PROJECT_KIND_DEFAULT_APPS[other.kind],
        explanation: isZh
          ? `这条需求提到了项目「${other.name}」，建议切换过去处理，避免与「${activeProject.name}」的文件和记录混在一起。`
          : `This request mentions "${other.name}". Switch to that project to keep files and history isolated from "${activeProject.name}".`,
      };
    }
  }

  // 2. Score domain keyword signals
  const hitsByKind = new Map<ProjectKind, { strong: number; normal: number }>();
  for (const sig of DOMAIN_SIGNALS) {
    let strong = 0;
    let normal = 0;
    for (const kw of sig.strongKeywords) {
      if (lower.includes(kw.toLowerCase())) strong += 1;
    }
    for (const kw of sig.keywords) {
      if (lower.includes(kw.toLowerCase())) normal += 1;
    }
    hitsByKind.set(sig.kind, { strong, normal });
  }

  const activeScore = hitsByKind.get(activeProject.kind) ?? { strong: 0, normal: 0 };
  const hasExplicitNewPhrase = NEW_PROJECT_PHRASES.some((p) => lower.includes(p.toLowerCase()));

  let bestKind: ProjectKind | null = null;
  let bestWeight = 0;
  for (const [kind, score] of hitsByKind.entries()) {
    if (kind === activeProject.kind) continue;
    const weight = score.strong * 3 + score.normal;
    if (weight > bestWeight) {
      bestWeight = weight;
      bestKind = kind;
    }
  }

  const activeWeight = activeScore.strong * 3 + activeScore.normal;
  const strongConflict =
    bestKind !== null &&
    activeWeight === 0 &&
    ((hitsByKind.get(bestKind)?.strong ?? 0) >= 1 || bestWeight >= 2);

  if (hasExplicitNewPhrase && bestKind) {
    return {
      reason: 'new-project',
      suggestedTitle: inferSuggestedTitle(trimmed, bestKind, isZh),
      suggestedKind: bestKind,
      suggestedAppIds: PROJECT_KIND_DEFAULT_APPS[bestKind],
      explanation: isZh
        ? `看起来这是一个新的独立需求，建议新建专属项目目录，避免和当前项目「${activeProject.name}」混淆。`
        : `This sounds like a separate initiative. Create a dedicated project so outputs stay cleanly separated from "${activeProject.name}".`,
    };
  }

  if (strongConflict && bestKind) {
    return {
      reason: 'new-project',
      suggestedTitle: inferSuggestedTitle(trimmed, bestKind, isZh),
      suggestedKind: bestKind,
      suggestedAppIds: PROJECT_KIND_DEFAULT_APPS[bestKind],
      explanation: isZh
        ? `这条需求更像是独立的新方向，与当前项目「${activeProject.name}」类型不同。要为它单独建个项目吗？`
        : `This looks unrelated to the active project "${activeProject.name}". Want to spin up a dedicated project for it?`,
    };
  }

  return null;
}
