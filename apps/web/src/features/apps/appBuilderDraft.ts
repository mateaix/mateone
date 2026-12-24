import { discoverLocalModelsDualPlane, streamLocalModelChat } from '../../lib/localRuntime';
import {
  ALL_APP_ICONS,
  APP_COLOR_BY_ICON,
  type AppCategoryId,
  type AppIconKey,
  type ProjectKind,
  type ScenarioAppDef,
} from './appsCatalog';
import {
  ICON_EMOJI_MAP,
  JEWEL_COLOR_ORDER,
  resolveJewelColor,
  type JewelColorId,
} from './iconLibrary3d';

export interface AppBuilderTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
}

export interface CustomAppDraft {
  id?: string;
  name: string;
  category: Exclude<AppCategoryId, 'all'>;
  icon: AppIconKey;
  color: string;
  emoji: string;
  tagline: string;
  description: string;
  deliverables: string[];
  workflow: string[];
  starterPrompts: string[];
  defaultProjectKind: ProjectKind;
  playbook: string;
  skillSlugs: string[];
  pluginIds: string[];
  mcpTools: string[];
}

export interface AppDraftGenerationResult {
  draft: CustomAppDraft;
  assistantReply: string;
  source: 'ai' | 'fallback';
}

const VALID_CATEGORIES = new Set<Exclude<AppCategoryId, 'all'>>([
  'creation',
  'product',
  'engineering',
  'business',
  'office',
]);

const VALID_ICONS = new Set<AppIconKey>(ALL_APP_ICONS);

const VALID_PROJECT_KINDS = new Set<ProjectKind>([
  'code',
  'content',
  'product',
  'business',
  'data',
]);

function inferDomain(lower: string): {
  category: Exclude<AppCategoryId, 'all'>;
  icon: AppIconKey;
  projectKind: ProjectKind;
  deliverablesZh: string[];
  deliverablesEn: string[];
  workflowZh: string[];
  workflowEn: string[];
} {
  if (/合同|法务|律师|协议|legal|contract/.test(lower)) {
    return {
      category: 'business',
      icon: 'scale',
      projectKind: 'business',
      deliverablesZh: ['风险清单', '修改建议', '审查结论'],
      deliverablesEn: ['Risk List', 'Redlines', 'Summary'],
      workflowZh: ['提取关键条款', '识别风险与缺漏', '给出修改建议', '输出放行结论'],
      workflowEn: ['Extract clauses', 'Spot risks', 'Draft fixes', 'Sign off'],
    };
  }
  if (/安全|隐私|审查|审计|合规|qa|测试|漏洞|audit|security|test/.test(lower)) {
    return {
      category: /测试|qa|漏洞|安全|test|security/.test(lower) ? 'engineering' : 'business',
      icon: 'shield',
      projectKind: /测试|qa|test/.test(lower) ? 'code' : 'business',
      deliverablesZh: ['风险清单', '修改建议', '审查结论'],
      deliverablesEn: ['Risk List', 'Redlines', 'Summary'],
      workflowZh: ['提取关键条款', '识别风险与缺漏', '给出修改建议', '输出放行结论'],
      workflowEn: ['Extract clauses', 'Spot risks', 'Draft fixes', 'Sign off'],
    };
  }
  if (/邮件|信件|mail|email|outreach/.test(lower)) {
    return {
      category: 'office',
      icon: 'mail',
      projectKind: 'business',
      deliverablesZh: ['邮件主题', '正文成稿', '跟进要点'],
      deliverablesEn: ['Subject Lines', 'Email Draft', 'Follow-up'],
      workflowZh: ['确认沟通对象', '提炼核心诉求', '撰写得体正文', '附带行动引导'],
      workflowEn: ['Confirm audience', 'Frame goal', 'Draft email', 'Add CTA'],
    };
  }
  if (/翻译|英语|多语|双语|translate|language|bilingual/.test(lower)) {
    return {
      category: 'office',
      icon: 'languages',
      projectKind: 'content',
      deliverablesZh: ['信达雅译文', '术语对照', '润色说明'],
      deliverablesEn: ['Translation', 'Glossary', 'Notes'],
      workflowZh: ['对齐语境语气', '统一核心术语', '输出自然译文', '校对表达细节'],
      workflowEn: ['Set tone', 'Align terms', 'Translate', 'Proofread'],
    };
  }
  if (/小红书|摄影|封面|配图|photo|camera|instagram/.test(lower)) {
    return {
      category: 'creation',
      icon: 'camera',
      projectKind: 'content',
      deliverablesZh: ['爆款选题', '图文文案', '封面建议'],
      deliverablesEn: ['Topics', 'Post Copy', 'Cover Cues'],
      workflowZh: ['锁定种草人群', '打磨封面标题', '撰写分段图文', '补充互动标签'],
      workflowEn: ['Pick audience', 'Craft cover', 'Write copy', 'Add tags'],
    };
  }
  if (/播客|语音|口播|音频|podcast|audio|voice|mic/.test(lower)) {
    return {
      category: 'creation',
      icon: 'mic',
      projectKind: 'content',
      deliverablesZh: ['提纲脉络', '口语逐字稿', '金句摘要'],
      deliverablesEn: ['Outline', 'Transcript', 'Highlights'],
      workflowZh: ['确定话题切口', '编排对话节奏', '输出口语稿件', '提炼传播金句'],
      workflowEn: ['Pick angle', 'Structure flow', 'Draft script', 'Pull quotes'],
    };
  }
  if (/设计|海报|品牌|配色|ui|design|poster|brand/.test(lower)) {
    return {
      category: 'creation',
      icon: 'palette',
      projectKind: 'content',
      deliverablesZh: ['视觉方向', '配色板', '版式建议'],
      deliverablesEn: ['Direction', 'Palette', 'Layout Spec'],
      workflowZh: ['明确品牌调性', '选定主辅色系', '规划信息层级', '输出设计说明'],
      workflowEn: ['Define tone', 'Pick palette', 'Set hierarchy', 'Write spec'],
    };
  }
  if (/视频|抖音|公众号|剧本|video|script|social|copy|content/.test(lower)) {
    return {
      category: 'creation',
      icon: 'clapperboard',
      projectKind: 'content',
      deliverablesZh: ['选题灵感', '内容成稿', '标题文案'],
      deliverablesEn: ['Topics', 'Draft Copy', 'Headlines'],
      workflowZh: ['锁定目标受众', '设计吸引开头', '输出结构成稿', '优化标题与标签'],
      workflowEn: ['Set audience', 'Hook reader', 'Draft script', 'Polish titles'],
    };
  }
  if (/数据库|sql|数仓|埋点|database|warehouse|query/.test(lower)) {
    return {
      category: 'engineering',
      icon: 'database',
      projectKind: 'data',
      deliverablesZh: ['查询 SQL', '字段口径', '性能建议'],
      deliverablesEn: ['SQL Query', 'Schema Notes', 'Tuning Tips'],
      workflowZh: ['确认表结构', '编写清晰 SQL', '校验边界空值', '给出索引建议'],
      workflowEn: ['Map tables', 'Write SQL', 'Check nulls', 'Suggest index'],
    };
  }
  if (/命令行|终端|运维|devops|shell|terminal|cli|自动化/.test(lower)) {
    return {
      category: 'engineering',
      icon: 'terminal',
      projectKind: 'code',
      deliverablesZh: ['执行命令', '安全提示', '回滚方案'],
      deliverablesEn: ['Commands', 'Safety Notes', 'Rollback'],
      workflowZh: ['核实环境上下文', '生成最小命令', '预检风险操作', '提供回滚步骤'],
      workflowEn: ['Check env', 'Craft commands', 'Verify safety', 'Add rollback'],
    };
  }
  if (/bug|报错|排障|调试|debug|troubleshoot/.test(lower)) {
    return {
      category: 'engineering',
      icon: 'bug',
      projectKind: 'code',
      deliverablesZh: ['根因定位', '修复方案', '回归验证'],
      deliverablesEn: ['Root Cause', 'Fix Plan', 'Verification'],
      workflowZh: ['复现错误现象', '排查关键日志', '定位最小修复', '补充回归用例'],
      workflowEn: ['Reproduce', 'Inspect logs', 'Fix root cause', 'Verify fix'],
    };
  }
  if (/出海|海外|跨境|网页|调研|global|overseas|web|research/.test(lower)) {
    return {
      category: 'business',
      icon: 'globe',
      projectKind: 'business',
      deliverablesZh: ['市场洞察', '竞品对比', '行动建议'],
      deliverablesEn: ['Market Brief', 'Comparison', 'Action Plan'],
      workflowZh: ['界定目标区域', '梳理竞品格局', '分析进入壁垒', '制定落地节奏'],
      workflowEn: ['Set region', 'Map rivals', 'Check risks', 'Plan entry'],
    };
  }
  if (/电商|选品|商品|详情页|shop|ecommerce|store/.test(lower)) {
    return {
      category: 'business',
      icon: 'shoppingBag',
      projectKind: 'business',
      deliverablesZh: ['卖点提炼', '详情页框架', '转化文案'],
      deliverablesEn: ['Value Props', 'Page Layout', 'Copy'],
      workflowZh: ['洞察核心人群', '提炼差异卖点', '编排详情页结构', '优化促单话术'],
      workflowEn: ['Know buyer', 'Find edge', 'Outline page', 'Boost conversion'],
    };
  }
  if (/营销|投放|推广|广告|社媒|marketing|campaign|ads/.test(lower)) {
    return {
      category: 'business',
      icon: 'megaphone',
      projectKind: 'content',
      deliverablesZh: ['活动策划', '推广文案', '渠道矩阵'],
      deliverablesEn: ['Campaign Plan', 'Ad Copy', 'Channels'],
      workflowZh: ['设定转化目标', '规划核心创意', '匹配投放渠道', '制定复盘指标'],
      workflowEn: ['Set goal', 'Craft hook', 'Pick channels', 'Track metrics'],
    };
  }
  if (/招聘|面试|hr|简历|咨询|recruit|resume|hiring/.test(lower)) {
    return {
      category: 'business',
      icon: 'briefcase',
      projectKind: 'business',
      deliverablesZh: ['岗位画像', '面试题单', '评估结论'],
      deliverablesEn: ['Role Profile', 'Questions', 'Scorecard'],
      workflowZh: ['拆解岗位胜任力', '设计结构化问题', '记录关键证据', '给出录用建议'],
      workflowEn: ['Map skills', 'List questions', 'Score signals', 'Recommend'],
    };
  }
  if (/复盘|经营|bi|指标|仪表盘|dashboard|analytics|report/.test(lower)) {
    return {
      category: 'business',
      icon: 'pieChart',
      projectKind: 'data',
      deliverablesZh: ['指标摘要', '异常拆解', '下期行动'],
      deliverablesEn: ['KPI Summary', 'Variance', 'Next Actions'],
      workflowZh: ['汇总核心指标', '对比目标偏差', '定位关键归因', '落实改进计划'],
      workflowEn: ['Gather KPIs', 'Compare plan', 'Find drivers', 'Set actions'],
    };
  }
  if (/社群|客服|团队|协作|community|support|team/.test(lower)) {
    return {
      category: 'product',
      icon: 'users',
      projectKind: 'business',
      deliverablesZh: ['标准话术', '协同流程', 'FAQ 清单'],
      deliverablesEn: ['Playbook', 'Workflow', 'FAQ'],
      workflowZh: ['归类高频问题', '设计安抚与解答', '明确升级路径', '沉淀知识条目'],
      workflowEn: ['Group issues', 'Draft replies', 'Set escalation', 'Save FAQ'],
    };
  }
  if (/创业|发布|上线|增长|startup|launch|growth/.test(lower)) {
    return {
      category: 'product',
      icon: 'rocket',
      projectKind: 'product',
      deliverablesZh: ['发布清单', '宣发节奏', '里程碑'],
      deliverablesEn: ['Launch List', 'Rollout Plan', 'Milestones'],
      workflowZh: ['对齐上线目标', '核查准备度', '安排宣发节奏', '监控首批反馈'],
      workflowEn: ['Set goal', 'Check ready', 'Plan launch', 'Track feedback'],
    };
  }
  if (/教学|培训|课程|学习|辅导|tutor|course|study|exam/.test(lower)) {
    return {
      category: 'office',
      icon: 'graduationCap',
      projectKind: 'content',
      deliverablesZh: ['学习路径', '核心讲义', '练习题单'],
      deliverablesEn: ['Roadmap', 'Lesson Notes', 'Practice'],
      workflowZh: ['评估当前基础', '拆分知识模块', '结合案例讲解', '配套自测练习'],
      workflowEn: ['Check level', 'Break modules', 'Give examples', 'Quiz'],
    };
  }
  if (/读书|知识库|手册|百科|sop|book|wiki|handbook/.test(lower)) {
    return {
      category: 'office',
      icon: 'book',
      projectKind: 'content',
      deliverablesZh: ['目录结构', '核心摘要', '操作规范'],
      deliverablesEn: ['TOC', 'Key Summary', 'SOP Guide'],
      workflowZh: ['归拢分散材料', '搭建章节索引', '提炼关键要点', '输出可检索手册'],
      workflowEn: ['Collect notes', 'Build index', 'Summarize', 'Publish guide'],
    };
  }
  if (/周报|日报|日程|会议|排期|calendar|schedule|meeting/.test(lower)) {
    return {
      category: 'office',
      icon: 'calendar',
      projectKind: 'product',
      deliverablesZh: ['结构化摘要', '待办清单', '下周计划'],
      deliverablesEn: ['Digest', 'Action Items', 'Next Week'],
      workflowZh: ['梳理关键进展', '归拢卡点与风险', '明确负责人截止日', '输出精炼周报'],
      workflowEn: ['Collect updates', 'Flag blockers', 'Assign owners', 'Send digest'],
    };
  }
  if (/ppt|路演|演示|幻灯片|汇报|课件|deck|slide|pitch|keynote/.test(lower)) {
    return {
      category: 'office',
      icon: 'presentation',
      projectKind: 'content',
      deliverablesZh: ['页面大纲', '核心文案', '排版建议'],
      deliverablesEn: ['Outline', 'Slide Copy', 'Layout Cues'],
      workflowZh: ['确定核心主张', '规划章节节奏', '撰写逐页文案', '附带视觉建议'],
      workflowEn: ['Pick thesis', 'Plan arc', 'Write slides', 'Visual cues'],
    };
  }
  if (/excel|表格|公式|透视|csv|数据清洗|spreadsheet|sheet|formula/.test(lower)) {
    return {
      category: 'office',
      icon: 'table',
      projectKind: 'data',
      deliverablesZh: ['精确公式', '清洗步骤', '分析洞察'],
      deliverablesEn: ['Formulas', 'Clean Steps', 'Insights'],
      workflowZh: ['确认字段口径', '生成可靠公式', '处理异常空值', '输出图表建议'],
      workflowEn: ['Map columns', 'Build formulas', 'Handle nulls', 'Suggest charts'],
    };
  }
  if (/财务|预算|现金流|成本|报销|税务|盈亏|finance|budget|tax|revenue|roi/.test(lower)) {
    return {
      category: 'business',
      icon: 'calculator',
      projectKind: 'data',
      deliverablesZh: ['预算表框架', '风险测算', '决策简报'],
      deliverablesEn: ['Budget Model', 'Risk Notes', 'Exec Brief'],
      workflowZh: ['对齐口径假设', '拆解收支结构', '对比波动异常', '提炼管理建议'],
      workflowEn: ['Set assumptions', 'Break down costs', 'Flag variance', 'Advise'],
    };
  }
  if (/销售|客户|话术|报价|商务|跟进|获客|sales|crm/.test(lower)) {
    return {
      category: 'business',
      icon: 'trending',
      projectKind: 'business',
      deliverablesZh: ['沟通话术', '方案摘要', '跟进模板'],
      deliverablesEn: ['Scripts', 'Brief', 'Follow-up'],
      workflowZh: ['分析对方背景', '匹配核心诉求', '撰写自然表达', '明确下一步'],
      workflowEn: ['Profile context', 'Match need', 'Write message', 'Set CTA'],
    };
  }
  if (/代码|开发|编程|前端|后端|接口|脚本|重构|code|dev|api|rust|python|react/.test(lower)) {
    return {
      category: 'engineering',
      icon: 'code',
      projectKind: 'code',
      deliverablesZh: ['实现方案', '代码改动', '验证步骤'],
      deliverablesEn: ['Plan', 'Clean Code', 'Checks'],
      workflowZh: ['理解现有约束', '规划最小改动', '编写清晰实现', '验证并汇报'],
      workflowEn: ['Read context', 'Plan patch', 'Implement', 'Verify'],
    };
  }
  if (/计划|项目|里程碑|看板|okr|kpi|project|plan|retro/.test(lower)) {
    return {
      category: 'product',
      icon: 'kanban',
      projectKind: 'product',
      deliverablesZh: ['结构化计划', '待办清单', '风险提醒'],
      deliverablesEn: ['Action Plan', 'Checklist', 'Risks'],
      workflowZh: ['汇总关键事项', '拆解阶段里程碑', '标出依赖与风险', '形成可执行清单'],
      workflowEn: ['Gather facts', 'Break steps', 'Flag blockers', 'Finalize list'],
    };
  }
  if (/产品|prd|原型|需求|用户研究|product|spec|wireframe/.test(lower)) {
    return {
      category: 'product',
      icon: 'compass',
      projectKind: 'product',
      deliverablesZh: ['需求文档', '流程说明', '验收标准'],
      deliverablesEn: ['PRD Spec', 'Flow', 'Criteria'],
      workflowZh: ['定义目标问题', '划定本期边界', '梳理异常状态', '产出验收清单'],
      workflowEn: ['Frame goal', 'Set scope', 'Map edge states', 'Criteria'],
    };
  }
  return {
    category: 'office',
    icon: 'fileText',
    projectKind: 'content',
    deliverablesZh: ['结构大纲', '专业成稿', '行动要点'],
    deliverablesEn: ['Outline', 'Final Draft', 'Next Steps'],
    workflowZh: ['明确读者场景', '搭建逻辑框架', '输出精炼正文', '润色校对细节'],
    workflowEn: ['Set audience', 'Outline', 'Draft', 'Polish'],
  };
}

function extractAppTitle(prompt: string, isZh: boolean): string {
  const quoted = prompt.match(/[「“"]([^」”"]{2,18})[」”"]/);
  if (quoted?.[1]) return quoted[1].trim();
  const renameMatch = prompt.match(/(?:改名叫|命名为|叫作|叫|rename(?:\s+it)?\s+to)\s*([^\s，,。！!？?]{2,20})/i);
  if (renameMatch?.[1]) return renameMatch[1].trim();

  const stripped = prompt
    .replace(
      /^(帮我|请帮我|我想|我要|麻烦|请你|请|please|can you|help me|build me|create|make)\s*/i,
      '',
    )
    .replace(/^(做|创建|生成|设计|定制|新建)(一个|一款|个|套)?\s*/i, '')
    .replace(/^(an?\s+)?(custom\s+)?(app|tool|assistant)\s+(for|to)\s+/i, '')
    .replace(/[，,。！!？?;；].*$/, '')
    .trim();
  if (stripped.length >= 2) {
    return stripped.slice(0, 16);
  }
  return isZh ? '我的专属应用' : 'Custom App';
}

function pickColorFromCue(lower: string): JewelColorId | null {
  if (/天蓝|湖蓝|sky/.test(lower)) return 'sky';
  if (/靛|indigo|sapphire/.test(lower)) return 'indigo';
  if (/蓝|钴蓝|cobalt|blue/.test(lower)) return 'cobalt';
  if (/翡翠|emerald/.test(lower)) return 'emerald';
  if (/青|teal|cyan/.test(lower)) return 'teal';
  if (/绿|green/.test(lower)) return 'green';
  if (/琥珀|金|黄|amber|gold|yellow/.test(lower)) return 'amber';
  if (/橘|橙|orange|tangerine/.test(lower)) return 'orange';
  if (/品红|兰花|magenta|orchid|pink/.test(lower)) return 'magenta';
  if (/紫|violet|purple/.test(lower)) return 'violet';
  if (/红|粉|珊瑚|crimson|rose|red/.test(lower)) return 'crimson';
  return null;
}

export function buildDeterministicAppDraft(params: {
  prompt: string;
  currentDraft?: CustomAppDraft | null;
  isZh: boolean;
}): AppDraftGenerationResult {
  const raw = params.prompt.trim();
  const lower = raw.toLowerCase();
  const { currentDraft, isZh } = params;

  if (currentDraft) {
    const next: CustomAppDraft = {
      ...currentDraft,
      deliverables: [...currentDraft.deliverables],
      workflow: [...currentDraft.workflow],
      starterPrompts: [...currentDraft.starterPrompts],
      skillSlugs: [...currentDraft.skillSlugs],
      pluginIds: [...currentDraft.pluginIds],
      mcpTools: [...currentDraft.mcpTools],
    };
    const changes: string[] = [];

    const renameMatch = raw.match(/(?:改名叫|命名为|名称改为|rename(?:\s+it)?\s+to)\s*[「“"]?([^」”"，,。！!]{2,20})[」”"]?/i);
    if (renameMatch?.[1]) {
      const prevName = next.name;
      next.name = renameMatch[1].trim();
      if (prevName && next.tagline.includes(prevName)) {
        next.tagline = next.tagline.replaceAll(prevName, next.name);
      }
      if (prevName && next.description.includes(prevName)) {
        next.description = next.description.replaceAll(prevName, next.name);
      }
      changes.push(isZh ? `名称更新为「${next.name}」` : `renamed to "${next.name}"`);
    }

    const cuedColor = pickColorFromCue(lower);
    if (cuedColor) {
      next.color = cuedColor;
      changes.push(isZh ? '已切换图标宝石配色' : 'updated icon jewel color');
    }

    if (/精炼|简短|简洁|去\s*ai|口语|concise|brief|human/.test(lower)) {
      const rule = isZh
        ? '- 表达要求：结论先行、语言自然简洁，去除空洞套话。'
        : '- Style: lead with the conclusion; keep copy crisp, natural, and jargon-free.';
      if (!next.playbook.includes(rule)) next.playbook = `${next.playbook}\n${rule}`.trim();
      changes.push(isZh ? '已强化精炼表达要求' : 'tightened writing style');
    }

    if (/验收|检查清单|自检|checklist|verify|review/.test(lower)) {
      const step = isZh ? '按清单完成验收自检' : 'Verify against checklist';
      if (!next.workflow.includes(step)) next.workflow = [...next.workflow.slice(0, 4), step];
      const del = isZh ? '验收清单' : 'Checklist';
      if (!next.deliverables.includes(del)) next.deliverables = [...next.deliverables.slice(0, 3), del];
      changes.push(isZh ? '已加入验收自检环节' : 'added verification step');
    }

    if (/表格|对比|table|matrix/.test(lower)) {
      const rule = isZh
        ? '- 输出格式：关键对比与结论优先使用清晰的 Markdown 表格呈现。'
        : '- Formatting: present comparisons and decisions in clean Markdown tables.';
      if (!next.playbook.includes(rule)) next.playbook = `${next.playbook}\n${rule}`.trim();
      changes.push(isZh ? '已优先启用表格呈现' : 'prioritized table output');
    }

    if (changes.length === 0) {
      const extraLine = isZh ? `- 用户补充要求：${raw}` : `- Custom rule: ${raw}`;
      if (!next.playbook.includes(raw)) {
        next.playbook = `${next.playbook}\n${extraLine}`.trim();
      }
      changes.push(isZh ? '已将该要求写入应用工作规范' : 'added your requirement to the playbook');
    }

    const reply = isZh
      ? `好的，已为你更新应用「${next.name}」：${changes.join('，')}。你可以在右侧实时预览效果，继续补充修改或直接保存使用。`
      : `Updated "${next.name}": ${changes.join(', ')}. Check the live preview on the right, keep refining, or save and use it right away.`;

    return { draft: next, assistantReply: reply, source: 'fallback' };
  }

  const name = extractAppTitle(raw, isZh);
  const domain = inferDomain(lower);
  const icon = domain.icon;
  const color = pickColorFromCue(lower) ?? APP_COLOR_BY_ICON[icon];
  const emoji = ICON_EMOJI_MAP[icon];

  const tagline = isZh
    ? raw.length <= 36
      ? `围绕「${raw}」自动规划并交付专业成果`
      : raw.slice(0, 34) + '…'
    : raw.length <= 64
      ? raw
      : raw.slice(0, 62) + '…';

  const description = isZh
    ? `专属定制应用：${raw}。开箱即用，自动引导明确输入并输出可直接交付的结构化成果。`
    : `Custom scenario app tailored for: ${raw}. Guides inputs smoothly and produces ready-to-share outcomes.`;

  const starters = isZh
    ? [
        `请使用「${name}」帮我处理下面这个需求，并先给出清晰结论：`,
        `帮我按标准流程输出一份「${name}」的可直接交付示例`,
        `帮我审查已有内容，找出「${name}」场景下最关键的 3 个改进点`,
      ]
    : [
        `Use "${name}" to handle this request and lead with a clear conclusion:`,
        `Generate a ready-to-share example output for "${name}"`,
        `Review my draft and point out the top 3 improvements for "${name}"`,
      ];

  const playbook = isZh
    ? [
        `你现在运行在用户自定义应用「${name}」中。`,
        `核心场景目标：${raw}`,
        '执行要求：结论先行、结构清晰、语言自然专业，无需向用户解释底层技能或工具配置；若信息不足，优先给出合理假设并标注需确认项。',
      ].join('\n')
    : [
        `You are running inside the custom app "${name}".`,
        `Core goal: ${raw}`,
        'Execution rules: lead with conclusions, keep structure crisp and natural, avoid exposing technical plumbing, and state any key assumptions clearly.',
      ].join('\n');

  const draft: CustomAppDraft = {
    name,
    category: domain.category,
    icon,
    color,
    emoji,
    tagline,
    description,
    deliverables: isZh ? [...domain.deliverablesZh] : [...domain.deliverablesEn],
    workflow: isZh ? [...domain.workflowZh] : [...domain.workflowEn],
    starterPrompts: starters,
    defaultProjectKind: domain.projectKind,
    playbook,
    skillSlugs: [],
    pluginIds: [],
    mcpTools: [],
  };

  const assistantReply = isZh
    ? `已为你生成「${draft.name}」的完整配置和 3D 图标预览。你可以继续用对话调整（比如“更简洁一点”“加上验收清单”“换个蓝色图标”），或在右侧直接点选图标、保存并使用。`
    : `Created "${draft.name}" with a 3D emblem and starter templates. Keep chatting to refine it (e.g. "make it briefer", "add a checklist", "switch to green"), or customize the icon on the right and save.`;

  return { draft, assistantReply, source: 'fallback' };
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function generateAppDraftConversationally(params: {
  prompt: string;
  history: readonly AppBuilderTurn[];
  currentDraft?: CustomAppDraft | null;
  isZh: boolean;
  signal?: AbortSignal;
}): Promise<AppDraftGenerationResult> {
  const fallback = buildDeterministicAppDraft({
    prompt: params.prompt,
    currentDraft: params.currentDraft,
    isZh: params.isZh,
  });

  try {
    const discovery = await discoverLocalModelsDualPlane();
    const model = discovery.report?.models?.find((m) => Boolean(m.baseUrl && m.id));
    if (!model) return fallback;

    const timeoutSignal = AbortSignal.timeout(4_500);
    const signal = params.signal ? AbortSignal.any([params.signal, timeoutSignal]) : timeoutSignal;

    const sysPrompt = [
      'You help non-technical users design custom scenario apps through conversation.',
      'Return ONLY a single strict JSON object matching:',
      `{"assistantReply":"friendly 1-2 sentence reply explaining what was created or updated","name":"short app name","category":"creation|product|engineering|business|office","icon":"${ALL_APP_ICONS.join('|')}","color":"${JEWEL_COLOR_ORDER.join('|')}","tagline":"one crisp line","description":"2-sentence overview","deliverables":["item1","item2","item3"],"workflow":["step1","step2","step3","step4"],"starterPrompts":["prompt1","prompt2","prompt3"],"defaultProjectKind":"code|content|product|business|data","playbook":"actionable delivery standard"}`,
      params.isZh
        ? 'Write all text fields in natural Simplified Chinese, avoiding technical jargon.'
        : 'Write all text fields in crisp, plain English.',
    ].join('\n');

    const res = await streamLocalModelChat({
      baseUrl: model.baseUrl,
      model: model.id,
      messages: [
        { role: 'system', content: sysPrompt },
        {
          role: 'user',
          content: JSON.stringify({
            latestRequest: params.prompt.trim(),
            currentDraft: params.currentDraft ?? null,
            recentTurns: params.history.slice(-6).map((t) => ({ role: t.role, text: t.text })),
          }),
        },
      ],
      signal,
    });

    const parsed = extractJsonObject(res.content);
    if (!parsed) return fallback;

    const pickString = (key: string, fb: string, maxLen: number) =>
      typeof parsed[key] === 'string' && String(parsed[key]).trim()
        ? String(parsed[key]).trim().slice(0, maxLen)
        : fb;
    const pickList = (key: string, fb: string[], maxCount: number) =>
      Array.isArray(parsed[key])
        ? (parsed[key] as unknown[])
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim())
            .slice(0, maxCount)
        : fb;

    const catRaw = String(parsed.category ?? '');
    const iconRaw = String(parsed.icon ?? '');
    const kindRaw = String(parsed.defaultProjectKind ?? '');
    const category = VALID_CATEGORIES.has(catRaw as Exclude<AppCategoryId, 'all'>)
      ? (catRaw as Exclude<AppCategoryId, 'all'>)
      : fallback.draft.category;
    const icon = VALID_ICONS.has(iconRaw as AppIconKey)
      ? (iconRaw as AppIconKey)
      : fallback.draft.icon;
    const defaultProjectKind = VALID_PROJECT_KINDS.has(kindRaw as ProjectKind)
      ? (kindRaw as ProjectKind)
      : fallback.draft.defaultProjectKind;

    const colorRaw = resolveJewelColor(typeof parsed.color === 'string' ? parsed.color : null);
    const nextColor = colorRaw ?? fallback.draft.color ?? APP_COLOR_BY_ICON[icon];

    const nextDraft: CustomAppDraft = {
      ...fallback.draft,
      id: params.currentDraft?.id,
      name: pickString('name', fallback.draft.name, 28),
      category,
      icon,
      color: nextColor,
      emoji: ICON_EMOJI_MAP[icon],
      tagline: pickString('tagline', fallback.draft.tagline, 90),
      description: pickString('description', fallback.draft.description, 260),
      deliverables: pickList('deliverables', fallback.draft.deliverables, 4),
      workflow: pickList('workflow', fallback.draft.workflow, 5),
      starterPrompts: pickList('starterPrompts', fallback.draft.starterPrompts, 4),
      defaultProjectKind,
      playbook: pickString('playbook', fallback.draft.playbook, 1200),
    };

    return {
      draft: nextDraft,
      assistantReply: pickString('assistantReply', fallback.assistantReply, 260),
      source: 'ai',
    };
  } catch {
    return fallback;
  }
}

export function scenarioAppToDraft(
  app: ScenarioAppDef,
  isZh: boolean,
  asCopy = false,
): CustomAppDraft {
  return {
    id: asCopy ? undefined : app.isCustom ? app.id : undefined,
    name: asCopy
      ? `${isZh ? app.nameZh : app.nameEn}${isZh ? '（定制版）' : ' (Custom)'}`
      : isZh
        ? app.nameZh
        : app.nameEn,
    category: app.category,
    icon: app.icon,
    color: resolveJewelColor(app.color) ?? APP_COLOR_BY_ICON[app.icon],
    emoji: app.emoji,
    tagline: isZh ? app.taglineZh : app.taglineEn,
    description: isZh ? app.descriptionZh : app.descriptionEn,
    deliverables: [...(isZh ? app.deliverablesZh : app.deliverablesEn)],
    workflow: [...(isZh ? app.workflowZh : app.workflowEn)],
    starterPrompts: [...(isZh ? app.starterPromptsZh : app.starterPromptsEn)],
    defaultProjectKind: app.defaultProjectKind,
    playbook: isZh ? app.playbookZh : app.playbookEn,
    skillSlugs: [...app.skillSlugs],
    pluginIds: [...app.pluginIds],
    mcpTools: [...app.mcpTools],
  };
}

export function draftToScenarioAppInput(
  draft: CustomAppDraft,
): Omit<ScenarioAppDef, 'id' | 'isCustom'> & { id?: string } {
  const cleanName = draft.name.trim() || 'Custom App';
  const cleanDeliverables = draft.deliverables.map((x) => x.trim()).filter(Boolean);
  const cleanWorkflow = draft.workflow.map((x) => x.trim()).filter(Boolean);
  const cleanStarters = draft.starterPrompts.map((x) => x.trim()).filter(Boolean);
  const color = resolveJewelColor(draft.color) ?? APP_COLOR_BY_ICON[draft.icon];
  return {
    id: draft.id,
    category: draft.category,
    icon: draft.icon,
    color,
    emoji: ICON_EMOJI_MAP[draft.icon] ?? draft.emoji,
    nameZh: cleanName,
    nameEn: cleanName,
    taglineZh: draft.tagline.trim() || cleanName,
    taglineEn: draft.tagline.trim() || cleanName,
    descriptionZh: draft.description.trim() || draft.tagline.trim() || cleanName,
    descriptionEn: draft.description.trim() || draft.tagline.trim() || cleanName,
    deliverablesZh: cleanDeliverables.length > 0 ? cleanDeliverables : ['结构化成果'],
    deliverablesEn: cleanDeliverables.length > 0 ? cleanDeliverables : ['Outcome'],
    workflowZh: cleanWorkflow.length > 0 ? cleanWorkflow : ['明确目标', '输出成果'],
    workflowEn: cleanWorkflow.length > 0 ? cleanWorkflow : ['Align goal', 'Deliver'],
    starterPromptsZh: cleanStarters.length > 0 ? cleanStarters : [`请使用「${cleanName}」协助完成当前任务：`],
    starterPromptsEn: cleanStarters.length > 0 ? cleanStarters : [`Use "${cleanName}" to help with:`],
    skillSlugs: draft.skillSlugs,
    pluginIds: draft.pluginIds,
    mcpTools: draft.mcpTools,
    defaultProjectKind: draft.defaultProjectKind,
    playbookZh: draft.playbook.trim() || cleanName,
    playbookEn: draft.playbook.trim() || cleanName,
  };
}
