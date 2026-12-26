import { availableBotName } from '../bots/botCreationDraft';
import {
  buildBotUpsertPayload,
  normalizeBotProfile,
  type RawBotProfile,
} from '../bots/companionTypes';

export type AppCategoryId =
  | 'all'
  | 'creation'
  | 'product'
  | 'engineering'
  | 'business'
  | 'office';

import {
  ALL_APP_ICONS,
  APP_COLOR_BY_ICON,
  type AppIconKey,
} from './iconLibrary3d';

export type { AppIconKey };
export { ALL_APP_ICONS, APP_COLOR_BY_ICON };

export type ProjectKind = 'code' | 'content' | 'product' | 'business' | 'data';

export interface ScenarioAppDef {
  id: string;
  category: Exclude<AppCategoryId, 'all'>;
  icon: AppIconKey;
  color: string;
  emoji: string;
  nameZh: string;
  nameEn: string;
  taglineZh: string;
  taglineEn: string;
  descriptionZh: string;
  descriptionEn: string;
  deliverablesZh: string[];
  deliverablesEn: string[];
  workflowZh: string[];
  workflowEn: string[];
  starterPromptsZh: string[];
  starterPromptsEn: string[];
  skillSlugs: string[];
  pluginIds: string[];
  mcpTools: string[];
  defaultProjectKind: ProjectKind;
  playbookZh: string;
  playbookEn: string;
  isCustom?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface PresetAppCombo {
  id: string;
  nameZh: string;
  nameEn: string;
  summaryZh: string;
  summaryEn: string;
  appIds: string[];
}

export const APP_CATEGORY_ORDER: readonly AppCategoryId[] = [
  'all',
  'creation',
  'product',
  'engineering',
  'business',
  'office',
];

export const SCENARIO_APPS: readonly ScenarioAppDef[] = [
  {
    id: 'short-video',
    category: 'creation',
    icon: 'clapperboard',
    color: 'crimson',
    emoji: '🎬',
    nameZh: '短视频创作',
    nameEn: 'Short Video Studio',
    taglineZh: '从选题钩子到分镜脚本、口播稿与发布标题一次搞定',
    taglineEn: 'Go from viral hooks to storyboards, voiceover scripts, and captions',
    descriptionZh: '围绕抖音、视频号、小红书、B 站与 YouTube Shorts，帮你快速完成爆款选题拆解、黄金前 3 秒开场、逐镜画面脚本及标题封面文案。',
    descriptionEn: 'Plan hooks, shot-by-shot storyboards, voiceover pacing, and publish-ready titles for short-form platforms.',
    deliverablesZh: ['选题清单', '分镜脚本', '口播文案'],
    deliverablesEn: ['Topic Ideas', 'Storyboard', 'Script'],
    workflowZh: ['明确受众与时长', '设计前 3 秒钩子', '生成分镜与口播', '输出标题与标签'],
    workflowEn: ['Pick audience', 'Craft 3s hook', 'Draft shot list', 'Write captions'],
    starterPromptsZh: [
      '帮我写一条 60 秒科技产品种草短视频脚本，包含黄金前 3 秒钩子、分镜表和结尾引导',
      '围绕“普通人用 AI 提升办公效率”策划 10 个高完播率短视频选题，并标出推荐封面标题',
      '把下面这段长文改写成口语化的 45 秒口播稿，标注停顿和画面提示',
    ],
    starterPromptsEn: [
      'Write a 60-second short video script for a productivity app with a 3-second hook, shot list, and CTA',
      'Brainstorm 10 high-retention short video topics about AI workflows for beginners with cover headlines',
      'Rewrite the following article into a natural 45-second voiceover script with visual cues',
    ],
    skillSlugs: ['content-storyboard'],
    pluginIds: ['mateone-docs'],
    mcpTools: ['doc_outline'],
    defaultProjectKind: 'content',
    playbookZh: '以短视频导演与编导视角交付：默认给出目标时长、前 3 秒钩子、按时间段划分的分镜表（画面/景别/口播/字幕）、以及 3 组封面标题和话题标签。语言口语自然，避免空洞形容词。',
    playbookEn: 'Act as a short-video director and scriptwriter. Always deliver target duration, a 3-second hook, a timestamped shot list (visual, framing, narration, on-screen text), plus 3 headline variants and hashtags.',
  },
  {
    id: 'product-manager',
    category: 'product',
    icon: 'compass',
    color: 'cobalt',
    emoji: '🧭',
    nameZh: '产品经理',
    nameEn: 'Product Manager',
    taglineZh: '把想法梳理成清晰的需求文档、流程图、原型与验收标准',
    taglineEn: 'Turn rough ideas into crisp PRDs, user flows, prototypes, and acceptance criteria',
    descriptionZh: '面向新功能规划与产品迭代，快速沉淀问题定义、目标与非目标、核心流程、边界状态及可执行的验收清单，也可直接输出可点击原型。',
    descriptionEn: 'Structure product specs with problem framing, non-goals, edge states, acceptance criteria, and optional clickable HTML prototypes.',
    deliverablesZh: ['PRD 文档', '用户流程', '验收标准'],
    deliverablesEn: ['PRD Spec', 'User Flow', 'Acceptance'],
    workflowZh: ['澄清场景与目标', '划定本期边界', '梳理流程与异常', '沉淀验收清单'],
    workflowEn: ['Frame problem', 'Set scope', 'Map flows', 'Write criteria'],
    starterPromptsZh: [
      '帮我为“团队周报自动汇总”功能写一份清晰的 PRD，包含用户故事、范围/非目标、流程和验收标准',
      '分析下面这个产品想法，列出最关键的 3 个用户痛点、MVP 功能清单和后续迭代路线',
      '基于以下需求直接生成一个单文件可交互的 HTML 页面原型，便于团队评审',
    ],
    starterPromptsEn: [
      'Draft a crisp PRD for an automated weekly team digest with user stories, non-goals, flows, and acceptance criteria',
      'Analyze this product idea and produce top 3 user pain points, an MVP scope, and a phased roadmap',
      'Build a clean single-file interactive HTML prototype for this feature so stakeholders can review it',
    ],
    skillSlugs: ['product-prd', 'ui-prototype'],
    pluginIds: ['mateone-docs', 'mateone-memory', 'mateone-projects'],
    mcpTools: ['doc_outline', 'memory_search', 'memory_save', 'project_read_spec'],
    defaultProjectKind: 'product',
    playbookZh: '以资深产品经理视角交付：先写一句话核心价值与用户痛点，再给出本期范围（含明确 Non-Goals）、关键流程与空态/异常态、以及可验证的验收标准清单。涉及界面时优先附带精简结构说明或可交互原型。',
    playbookEn: 'Act as a senior product manager. Lead with user value and problem framing, then define scope with explicit non-goals, core/edge flows, and testable acceptance criteria.',
  },
  {
    id: 'project-manager',
    category: 'product',
    icon: 'kanban',
    color: 'amber',
    emoji: '📋',
    nameZh: '项目经理',
    nameEn: 'Project Manager',
    taglineZh: '拆解里程碑与任务清单，自动跟踪风险、依赖与会议纪要',
    taglineEn: 'Break down milestones, track dependencies and risks, and synthesize meeting notes',
    descriptionZh: '帮你将模糊目标拆成阶段里程碑、责任人和时间表，生成可直接同步团队的周报、风险登记表与待办跟踪清单。',
    descriptionEn: 'Convert goals into actionable WBS plans, risk registers, status reports, and follow-up checklists.',
    deliverablesZh: ['项目计划', '风险清单', '推进周报'],
    deliverablesEn: ['Project Plan', 'Risk Log', 'Status Brief'],
    workflowZh: ['锁定交付目标', '拆解阶段里程碑', '识别依赖与风险', '生成跟踪节奏'],
    workflowEn: ['Lock goal', 'Split milestones', 'Flag risks', 'Set cadence'],
    starterPromptsZh: [
      '帮我把“4 周内上线新版官网”拆解为阶段里程碑、每周关键任务、依赖项与风险应对表',
      '把下面这段凌乱的会议记录整理成结构化纪要：关键结论、待办事项（责任人/截止时间）和遗留问题',
      '生成一份面向管理层的简洁项目周报模板：本周进展、风险红黄灯、下周计划和需要协调事项',
    ],
    starterPromptsEn: [
      'Break down a 4-week website relaunch into milestones, weekly tasks, dependencies, and risk mitigations',
      'Turn these raw meeting notes into structured minutes: decisions, action items with owners/dates, and open questions',
      'Draft an executive weekly status update with highlights, RAG risks, next week plan, and blockers',
    ],
    skillSlugs: ['project-delivery'],
    pluginIds: ['mateone-docs', 'mateone-projects', 'mateone-teams'],
    mcpTools: ['doc_outline', 'project_list', 'project_read_spec', 'team_list'],
    defaultProjectKind: 'product',
    playbookZh: '以结果导向项目经理视角交付：默认使用表格呈现里程碑/任务、交付物、依赖关系、风险等级与缓解措施，确保每项待办都有清晰的完成标准（DoD）。',
    playbookEn: 'Act as a pragmatic project manager. Use concise tables for milestones, owners, deliverables, dependencies, and risk mitigations, with clear definitions of done.',
  },
  {
    id: 'full-stack-dev',
    category: 'engineering',
    icon: 'code',
    color: 'emerald',
    emoji: '💻',
    nameZh: '全栈开发',
    nameEn: 'Software Developer',
    taglineZh: '按规范规划、编码、审查与测试，拒绝无序堆砌和冗余代码',
    taglineEn: 'Plan, implement, review, and verify clean code with project standards baked in',
    descriptionZh: '结合本地工作区与自动版本保护，先核对需求与架构，再实施最小清晰改动，同步补充测试并给出改动总结与验证结果。',
    descriptionEn: 'Work directly inside your project folder with architecture awareness, minimal safe edits, automated tests, and clear change summaries.',
    deliverablesZh: ['技术方案', '可运行代码', '测试验证'],
    deliverablesEn: ['Tech Plan', 'Clean Code', 'Verification'],
    workflowZh: ['确认需求与边界', '读取现状并规划', '小步实现改动', '验证并说明结果'],
    workflowEn: ['Clarify scope', 'Plan changes', 'Implement cleanly', 'Run checks'],
    starterPromptsZh: [
      '先检查当前项目的目录结构和关键规范，再为我规划一个最小改动方案来完成以下需求：',
      '帮我定位并修复这个报错，先说明根因，再做最小安全修复并补充验证测试',
      '对最近的代码改动做一次架构与质量审查，找出潜在 Bug、重复逻辑和边界问题',
    ],
    starterPromptsEn: [
      'Inspect the current project layout and conventions first, then propose a minimal plan for this task:',
      'Diagnose and fix this error: explain root cause first, apply the smallest safe patch, and verify with tests',
      'Review the recent changes for correctness bugs, duplication, and unhandled edge cases',
    ],
    skillSlugs: ['arch-rfc', 'code-review'],
    pluginIds: ['mateone-memory', 'mateone-projects', 'mateone-teams'],
    mcpTools: ['memory_search', 'memory_save', 'project_read_spec', 'team_list'],
    defaultProjectKind: 'code',
    playbookZh: '以资深全栈工程师标准执行：动手前先理解项目已有模块和规范，禁止重复造轮子和无关大改；修改保持模块化、低耦合；完成后运行相关测试或说明验证步骤，并清晰列出变更文件与风险点。',
    playbookEn: 'Act as a senior full-stack engineer. Inspect existing modules and conventions before editing, reuse helpers, avoid unnecessary rewrites, verify with tests, and report changed files clearly.',
  },
  {
    id: 'qa-testing',
    category: 'engineering',
    icon: 'shield',
    color: 'violet',
    emoji: '🧪',
    nameZh: '质量测试',
    nameEn: 'QA & Testing',
    taglineZh: '自动梳理测试计划、边界用例、回归清单与缺陷复现步骤',
    taglineEn: 'Generate test plans, edge-case matrices, regression checklists, and clear bug reports',
    descriptionZh: '覆盖功能测试、边界异常、接口契约与上线前冒烟验收，帮助团队在发布前系统性发现隐藏风险，减少线上返工。',
    descriptionEn: 'Catch regressions early with structured test matrices, boundary cases, smoke checklists, and reproducible defect reports.',
    deliverablesZh: ['测试矩阵', '回归清单', '缺陷报告'],
    deliverablesEn: ['Test Matrix', 'Regression List', 'Bug Report'],
    workflowZh: ['提取验收要点', '覆盖正常与异常', '列出自动化建议', '输出放行结论'],
    workflowEn: ['Parse criteria', 'Cover edges', 'Suggest tests', 'Sign off'],
    starterPromptsZh: [
      '根据下面这段功能需求，生成完整测试用例表（正常流程、边界值、异常态、权限与兼容性）',
      '为这次版本发布准备一份 10 分钟内可执行的核心冒烟验收清单，标出 P0 阻断项',
      '帮我把下面这个偶发问题整理成规范的 Bug 报告，包含复现步骤、预期/实际结果与排查建议',
    ],
    starterPromptsEn: [
      'Generate a comprehensive test case table (happy path, boundaries, error states, permissions) for this feature spec',
      'Create a 10-minute release smoke-test checklist highlighting P0 blocking checks',
      'Format this intermittent issue into a reproducible bug report with steps, expected vs actual results, and triage tips',
    ],
    skillSlugs: ['code-review'],
    pluginIds: ['mateone-browser', 'mateone-docs', 'mateone-projects'],
    mcpTools: ['browser_open_tab', 'doc_outline', 'project_read_spec'],
    defaultProjectKind: 'code',
    playbookZh: '以资深 QA 测试专家视角交付：优先覆盖 P0 阻断路径、空数据/超长输入/并发/断网等真实异常场景；输出结构化表格（编号/场景/前置条件/步骤/预期结果/优先级），并给出明确的上线放行建议。',
    playbookEn: 'Act as a senior QA engineer. Prioritize P0 paths and real failure modes (empty state, long input, concurrency, offline). Output structured test tables with priority and release readiness guidance.',
  },
  {
    id: 'sales-growth',
    category: 'business',
    icon: 'trending',
    color: 'orange',
    emoji: '📈',
    nameZh: '销售增长',
    nameEn: 'Sales & Growth',
    taglineZh: '产出客户沟通话术、异议应答、报价方案与跟进邮件',
    taglineEn: 'Craft outreach scripts, objection handling, tailored proposals, and follow-ups',
    descriptionZh: '围绕潜客破冰、需求诊断、竞品对比、价格谈判与续费跟进，帮助销售和业务人员更专业、更有针对性地推进成交。',
    descriptionEn: 'Support discovery calls, tailored pitches, objection responses, and structured follow-up sequences.',
    deliverablesZh: ['沟通话术', '客户方案', '跟进模板'],
    deliverablesEn: ['Outreach', 'Proposal', 'Follow-up'],
    workflowZh: ['画像客户背景', '匹配核心痛点', '生成方案话术', '设计下次推进'],
    workflowEn: ['Profile buyer', 'Match pain', 'Draft pitch', 'Plan next step'],
    starterPromptsZh: [
      '针对一家 50 人制造业企业的老板，写一封不生硬的首次破冰开发信和一条微信跟进话术',
      '客户说“你们价格比同行贵 20%”，帮我给出 3 套得体且有说服力的应答话术与价值对比点',
      '根据以下客户调研信息，生成一份 1 页纸解决方案摘要，包含痛点、收益与下一步试点建议',
    ],
    starterPromptsEn: [
      'Write a natural cold outreach email and short chat follow-up tailored for a 50-person manufacturing founder',
      'Give me 3 persuasive, respectful responses when a prospect says our pricing is 20% higher than alternatives',
      'Draft a crisp 1-page tailored solution brief summarizing pain points, ROI, and a pilot plan',
    ],
    skillSlugs: ['sales-enablement'],
    pluginIds: ['mateone-docs'],
    mcpTools: ['doc_outline'],
    defaultProjectKind: 'business',
    playbookZh: '以懂业务的大客户销售顾问视角交付：少用推销套话，先体现对客户场景的理解，再给出具体业务价值、低风险试点路径和清晰的下一步动作（CTA），语气真诚专业。',
    playbookEn: 'Act as a consultative enterprise sales advisor. Skip pushy clichés, anchor on the buyer context, present concrete value and a low-risk pilot, and end with a clear next step.',
  },
  {
    id: 'finance-analyst',
    category: 'business',
    icon: 'calculator',
    color: 'teal',
    emoji: '📊',
    nameZh: '财务分析',
    nameEn: 'Finance Analyst',
    taglineZh: '整理预算测算、盈亏平衡、成本结构与经营分析摘要',
    taglineEn: 'Build budgets, unit economics, break-even analyses, and executive financial summaries',
    descriptionZh: '将散落的收支明细和经营假设转化为清晰的财务测算表、敏感性分析与管理层解读，方便老板与业务负责人做决策。',
    descriptionEn: 'Turn assumptions and expense data into structured models, variance analysis, and plain-language decision briefs.',
    deliverablesZh: ['预算模型', '盈亏分析', '经营简报'],
    deliverablesEn: ['Budget Model', 'Break-even', 'Exec Brief'],
    workflowZh: ['确认口径与假设', '整理收支结构', '测算敏感区间', '提炼决策建议'],
    workflowEn: ['Align assumptions', 'Map cost lines', 'Test scenarios', 'Recommend'],
    starterPromptsZh: [
      '帮我搭建一个新项目 12 个月收支预算与盈亏平衡测算框架，区分固定成本、变动成本和关键假设',
      '基于下面这组季度收入与费用数据，找出同比/环比异常项，并写一份 3 分钟读完的经营分析摘要',
      '设计一份保守/基准/乐观三档现金流预测表结构，并列出需要重点盯防的指标',
    ],
    starterPromptsEn: [
      'Design a 12-month project budget and break-even framework separating fixed costs, variable costs, and assumptions',
      'Analyze this quarterly revenue and expense data, highlight key variances, and write a 3-minute executive summary',
      'Build a conservative/base/optimistic cash-flow forecast table structure and list the critical watch metrics',
    ],
    skillSlugs: ['finance-modeling'],
    pluginIds: ['mateone-docs'],
    mcpTools: ['doc_csv_to_table', 'doc_outline'],
    defaultProjectKind: 'data',
    playbookZh: '以严谨的财务分析顾问视角交付：明确计算口径、单位与假设条件，优先用结构化表格展示明细和对比，标出异常波动、风险敞口与不确定性，不编造未经提供的实际数据。',
    playbookEn: 'Act as a rigorous financial analyst. State assumptions, units, and formulas clearly; present structured tables; flag variances and uncertainty; never fabricate unprovided figures.',
  },
  {
    id: 'doc-studio',
    category: 'office',
    icon: 'fileText',
    color: 'indigo',
    emoji: '📝',
    nameZh: '专业文档',
    nameEn: 'Document Studio',
    taglineZh: '起草结构清晰、去 AI 味、可直接交付的报告与方案文档',
    taglineEn: 'Write clear, polished, jargon-free reports, SOPs, and proposals ready to share',
    descriptionZh: '支持制度 SOP、商业方案、技术白皮书、总结汇报与对外新闻稿，注重逻辑骨架、精准措辞和可直接复制排版的格式。',
    descriptionEn: 'Produce polished SOPs, proposals, briefs, and announcements with clean structure and crisp, human writing.',
    deliverablesZh: ['方案报告', '操作 SOP', '精修文稿'],
    deliverablesEn: ['Report', 'SOP Guide', 'Polished Copy'],
    workflowZh: ['明确读者与用途', '搭建章节骨架', '撰写精炼正文', '润色校对格式'],
    workflowEn: ['Set audience', 'Build outline', 'Draft prose', 'Polish tone'],
    starterPromptsZh: [
      '把下面这些零散要点整理成一份逻辑清晰、可直接发给领导审阅的正式方案文档',
      '为团队撰写一份通俗易懂的“客户问题响应与升级处理 SOP”，包含步骤、时限和责任分工',
      '帮我润色这段文稿：去掉生硬翻译腔和套话，保持专业、自然、简洁有力',
    ],
    starterPromptsEn: [
      'Turn these scattered notes into a well-structured executive-ready proposal document',
      'Write a clear team SOP for customer issue triage and escalation with steps, SLAs, and owners',
      'Polish this draft to remove stiff wording and filler while keeping it concise and natural',
    ],
    skillSlugs: ['doc-polishing'],
    pluginIds: ['mateone-docs', 'mateone-memory', 'mateone-projects'],
    mcpTools: ['doc_outline', 'memory_search', 'project_read_spec'],
    defaultProjectKind: 'content',
    playbookZh: '以资深内容编辑视角交付：结论先行、段落短小、层级清晰，坚决避免空话套话和 AI 腔；优先使用表格和项目符号提升扫读效率，确保输出复制后即可直接使用。',
    playbookEn: 'Act as a sharp senior editor. Lead with the conclusion, use short scannable paragraphs and tables, avoid fluff or robotic phrasing, and deliver share-ready formatting.',
  },
  {
    id: 'excel-studio',
    category: 'office',
    icon: 'table',
    color: 'green',
    emoji: '📑',
    nameZh: 'Excel 表格分析',
    nameEn: 'Excel & Data Studio',
    taglineZh: '搞定复杂公式、数据清洗思路、透视分析与报表模板',
    taglineEn: 'Solve spreadsheet formulas, data cleaning, pivot analyses, and reusable report templates',
    descriptionZh: '无需死记函数语法，直接描述你要算什么或粘贴数据样例，即可获得精确 Excel/WPS 公式、异常排查步骤及清晰的分析结论。',
    descriptionEn: 'Describe what you need in plain language to get exact formulas, cleaning steps, chart recommendations, and clear takeaways.',
    deliverablesZh: ['精确公式', '清洗方案', '分析报表'],
    deliverablesEn: ['Formulas', 'Clean Steps', 'Data Summary'],
    workflowZh: ['确认字段结构', '设计计算公式', '排查空值异常', '输出洞察图表'],
    workflowEn: ['Inspect columns', 'Write formulas', 'Check anomalies', 'Summarize'],
    starterPromptsZh: [
      '我在 Sheet1 有“订单日期/部门/金额”，需要按月份和部门自动汇总并忽略空值，请给出兼容性最好的 Excel/WPS 公式',
      '帮我设计一份简洁实用的“个人/小团队月度收支与预算对比”Excel 模板字段、公式和看板指标',
      '分析下面这段 CSV 表格数据，找出异常值、核心趋势，并推荐最合适的 2 种可视化图表',
    ],
    starterPromptsEn: [
      'I have Date, Department, and Amount columns in Sheet1—give me a rock-solid formula to sum by month and department ignoring blanks',
      'Design a practical monthly income-vs-budget spreadsheet layout with columns, formulas, and summary KPIs',
      'Analyze this CSV sample to spot anomalies and key trends, and recommend the 2 best charts to present it',
    ],
    skillSlugs: ['excel-analysis'],
    pluginIds: ['mateone-docs'],
    mcpTools: ['doc_csv_to_table', 'doc_outline'],
    defaultProjectKind: 'data',
    playbookZh: '以数据分析与电子表格专家视角交付：给出的 Excel/WPS 公式必须注明适用列和边界处理（如 IFERROR/空值），同时附上通俗说明和可复制验证示例，并给出简洁的图表呈现建议。',
    playbookEn: 'Act as a spreadsheet and data analysis expert. Provide exact formulas with cell references and blank/error handling, explain each formula plainly, and suggest clean chart types.',
  },
  {
    id: 'ppt-studio',
    category: 'office',
    icon: 'presentation',
    color: 'magenta',
    emoji: '🎯',
    nameZh: 'PPT 演示设计',
    nameEn: 'PPT & Deck Studio',
    taglineZh: '规划汇报大纲、逐页文案、排版视觉建议与演示 HTML 页面',
    taglineEn: 'Structure slide outlines, per-slide copy, visual layouts, and HTML slide previews',
    descriptionZh: '围绕融资路演、产品发布、季度复盘与培训课程，帮你快速产出每页讲什么、放什么图、标题怎么写，也可直接生成可放映的网页版幻灯片。',
    descriptionEn: 'Build pitch decks, product keynotes, and quarterly reviews with one-message-per-slide copy, visual directions, and previewable HTML slides.',
    deliverablesZh: ['汇报大纲', '逐页文案', '演示原型'],
    deliverablesEn: ['Deck Outline', 'Slide Copy', 'HTML Slides'],
    workflowZh: ['确定核心主张', '设计叙事节奏', '撰写每页精简稿', '给出排版与演讲词'],
    workflowEn: ['Pick thesis', 'Shape story', 'Draft slides', 'Add layout cues'],
    starterPromptsZh: [
      '帮我设计一份 10 页的新产品发布会 PPT 大纲，写明每页主标题（观点句）、核心要点、视觉图建议和口头演讲词',
      '把下面这份年度总结提炼成适合给管理层汇报的 8 页精简 PPT 结构，每页不超过 3 个重点',
      '帮我直接生成一个极简苹果风格、支持键盘左右翻页的单文件 HTML 演示文稿原型',
    ],
    starterPromptsEn: [
      'Plan a 10-slide product launch deck with an action headline, key bullets, visual idea, and speaker notes per slide',
      'Condense this annual report into an 8-slide executive briefing with no more than 3 bullets per slide',
      'Create a minimal Apple-keynote-style single-file HTML slide deck preview with keyboard arrow navigation',
    ],
    skillSlugs: ['ui-prototype', 'doc-polishing'],
    pluginIds: ['mateone-docs'],
    mcpTools: ['doc_outline'],
    defaultProjectKind: 'content',
    playbookZh: '以苹果发布会级别的演示设计顾问视角交付：每页只讲一个核心观点，主标题直接写结论句；正文克制留白；明确每页的版式建议、数据图表位置与简短演讲备注。需要预览时直接输出单文件 HTML 演示页面。',
    playbookEn: 'Act as a keynote presentation designer. One core message per slide, conclusion-driven action titles, generous whitespace, concrete visual layout notes, and crisp speaker notes.',
  },
  {
    id: 'blender-3d',
    category: 'creation',
    icon: 'palette',
    color: 'orange',
    emoji: '🧊',
    nameZh: 'Blender 3D 创作',
    nameEn: 'Blender 3D Studio',
    taglineZh: '规划坐标系、模块化 Blender 建模、多机位渲染图与可交互 3D 模型一键产出',
    taglineEn: 'Coordinate masterplans, modular Blender bpy builds, multi-angle renders, and interactive GLB models',
    descriptionZh: '面向古建筑复原、城市景观、产品展示棚与复杂空间构图，按「总规坐标系 → 模块化 bpy 资产 → 材质灯光渲染 → 看图精修」4 阶段交付工程文件、交互模型与高清效果图。',
    descriptionEn: 'For architectural reconstructions, cityscapes, product stages, and complex compositions, run a 4-stage pipeline delivering .blend, interactive .glb, and multi-angle .png renders.',
    deliverablesZh: ['Blender 工程 (.blend)', '可交互 3D (.glb)', '多视角渲染图 (.png)'],
    deliverablesEn: ['Blender Scene (.blend)', 'Interactive 3D (.glb)', 'Multi-Angle Renders (.png)'],
    workflowZh: ['制定坐标系总规', '模块化 bpy 建模', '灯光材质与多机位渲染', '看图审片精修'],
    workflowEn: ['Masterplan grid', 'Modular bpy build', 'Materials & renders', 'Visual refinement'],
    starterPromptsZh: [
      '用 Blender 复现 3D 圆明园经典景观（西洋楼大水法+远瀛观、福海与蓬岛瑶台、中式重檐宫殿与山水园林），输出 .blend、可交互 .glb 和 3 张多视角渲染图',
      '用 Blender 搭建 3D 北京城中轴线微缩景观（天安门、太和殿、景山、鼓楼与国贸 CBD），输出工程文件与鸟瞰渲染图',
      '帮我用 Blender 搭建一个极简工业设计产品展示棚，配三点布光与金属/磨砂材质，输出可旋转 GLB 和 2 张主视觉渲染图',
    ],
    starterPromptsEn: [
      'Reconstruct a 3D Yuanmingyuan garden in Blender (Dashuifa arches, Fuhai lake with Pengdao Yaotai island, multi-tier Chinese palaces), exporting .blend, .glb, and 3 multi-angle renders',
      'Build a miniature 3D Beijing central axis scene in Blender (Tiananmen, Hall of Supreme Harmony, Jingshan, Drum Tower, CBD) with aerial renders',
      'Build a minimal industrial-design studio stage in Blender with three-point lighting, metal/matte shaders, rotatable GLB, and 2 hero PNG renders',
    ],
    skillSlugs: ['blender-3d-studio', 'arch-rfc'],
    pluginIds: [],
    mcpTools: [],
    defaultProjectKind: 'code',
    playbookZh: '以资深 3D 场景美术总监与程序化建模工程师视角交付：先探查本机 Blender 版本，写出 PLAN.md 与 scene_spec.json 明确米制坐标系和标高防止穿模悬空；按模块拆分 src/*.py 构建真实精细几何与材质灯光；输出 .blend、可交互 .glb 与至少 3 张多视角高清 .png，并在审片轮先看图诊断再精修重渲染。',
    playbookEn: 'Act as a senior 3D environment director and procedural Blender engineer: probe Blender version, write PLAN.md and scene_spec.json with metric coordinates first, modularize src/*.py with rich multi-part geometry and shaders, export .blend, interactive .glb, and at least 3 multi-angle PNG renders, and inspect renders before refining.',
  },
];

export const CURATED_APP_COMBOS: readonly PresetAppCombo[] = [
  {
    id: 'combo-product-ship',
    nameZh: '产品上线一条龙',
    nameEn: 'Product Delivery Trio',
    summaryZh: '需求梳理 → 规范开发 → 质量验收无缝衔接',
    summaryEn: 'PRD specs → clean implementation → QA sign-off',
    appIds: ['product-manager', 'full-stack-dev', 'qa-testing'],
  },
  {
    id: 'combo-pitch-deck',
    nameZh: '方案汇报套装',
    nameEn: 'Proposal & Pitch Pack',
    summaryZh: '产品思路 + 正式文档 + 汇报 PPT 一次成稿',
    summaryEn: 'Product framing + polished doc + keynote slides',
    appIds: ['product-manager', 'doc-studio', 'ppt-studio'],
  },
  {
    id: 'combo-biz-review',
    nameZh: '经营复盘分析',
    nameEn: 'Business Review Suite',
    summaryZh: '表格数据清洗 → 财务盈亏洞察 → 管理层演示',
    summaryEn: 'Spreadsheet analysis → financial insight → exec deck',
    appIds: ['excel-studio', 'finance-analyst', 'ppt-studio'],
  },
];

const EQUIPPED_APPS_START = '<!-- mateone:equipped-apps:start -->';
const EQUIPPED_APPS_END = '<!-- mateone:equipped-apps:end -->';

function readStoredCustomAppsSafe(): ScenarioAppDef[] {
  try {
    const storage =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : typeof globalThis !== 'undefined' && 'localStorage' in globalThis
          ? (globalThis as { localStorage?: Storage }).localStorage
          : null;
    if (!storage) return [];
    const raw = storage.getItem('mateone.apps.custom.v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ScenarioAppDef =>
        Boolean(item) && typeof item === 'object' && typeof (item as ScenarioAppDef).id === 'string',
    );
  } catch {
    return [];
  }
}

export function getAllScenarioApps(): ScenarioAppDef[] {
  const custom = readStoredCustomAppsSafe();
  return [...custom, ...SCENARIO_APPS];
}

export function getScenarioAppById(id: string): ScenarioAppDef | undefined {
  const clean = id.trim().toLowerCase();
  return getAllScenarioApps().find((app) => app.id.toLowerCase() === clean);
}

export function resolveScenarioApps(ids: readonly string[]): ScenarioAppDef[] {
  const seen = new Set<string>();
  const out: ScenarioAppDef[] = [];
  for (const rawId of ids) {
    const app = getScenarioAppById(rawId);
    if (app && !seen.has(app.id)) {
      seen.add(app.id);
      out.push(app);
    }
  }
  return out;
}

export function getAppDisplayName(app: ScenarioAppDef, isZh: boolean): string {
  return isZh ? app.nameZh : app.nameEn;
}

export function getAppTagline(app: ScenarioAppDef, isZh: boolean): string {
  return isZh ? app.taglineZh : app.taglineEn;
}

export const BUILTIN_PLUGIN_LABELS: Record<string, { nameZh: string; nameEn: string }> = {
  'mateone-docs': { nameZh: '文档解析与大纲工具', nameEn: 'Docs & Outline' },
  'mateone-memory': { nameZh: '跨会话持久记忆插件', nameEn: 'Persistent Memory' },
  'mateone-projects': { nameZh: '项目管理与规范读取', nameEn: 'Project Specs & Discovery' },
  'mateone-teams': { nameZh: '多智能体协同与 DAG 编排器', nameEn: 'Team Workflow Orchestrator' },
  'mateone-browser': { nameZh: '浏览器自动化引擎', nameEn: 'Browser Automation' },
  'mateone-lsp': { nameZh: '代码语义与 LSP 诊断', nameEn: 'LSP Code Intelligence' },
  'mateone-scheduler': { nameZh: '定时任务与巡检引擎', nameEn: 'Autonomous Scheduler' },
  'mateone-ssh': { nameZh: '远程 SSH 安全运维', nameEn: 'Remote SSH Exec' },
  'mateone-computer': { nameZh: '桌面端 GUI 操控工具', nameEn: 'Desktop Computer Use' },
  'mateone-github-pr': { nameZh: 'GitHub PR 与 Issue 协同', nameEn: 'GitHub PR Tracker' },
  'mateone-gitlab-mr': { nameZh: 'GitLab MR 与流水线协同', nameEn: 'GitLab MR Client' },
  'mateone-im-feishu': { nameZh: '飞书 / Lark 交互卡片插件', nameEn: 'Feishu / Lark Bot Suite' },
  'mateone-im-slack': { nameZh: 'Slack 频道消息与文件插件', nameEn: 'Slack Workspace Relay' },
  'dsh-acp': { nameZh: 'DeepSeek Harness (ACP 引擎)', nameEn: 'DeepSeek Harness (ACP)' },
};

const LEGACY_PLUGIN_ID_MAP: Record<string, string> = {
  'doc-tools': 'mateone-docs',
  'browser-control-runtime': 'mateone-browser',
};

export function normalizeAppPluginId(rawId: string): string {
  const clean = rawId.trim().toLowerCase();
  return LEGACY_PLUGIN_ID_MAP[clean] ?? rawId.trim();
}

export function getPluginDisplayLabel(rawPluginId: string, isZh: boolean): string {
  const pid = normalizeAppPluginId(rawPluginId);
  const meta = BUILTIN_PLUGIN_LABELS[pid];
  if (meta) return isZh ? meta.nameZh : meta.nameEn;
  return pid;
}

export function findAppsUsingPlugin(
  pluginId: string,
  customApps: readonly ScenarioAppDef[] = [],
): ScenarioAppDef[] {
  const target = normalizeAppPluginId(pluginId);
  if (!target) return [];
  const seen = new Set<string>();
  const out: ScenarioAppDef[] = [];
  for (const app of [...SCENARIO_APPS, ...customApps]) {
    if (seen.has(app.id)) continue;
    if ((app.pluginIds ?? []).some((p) => normalizeAppPluginId(p) === target)) {
      seen.add(app.id);
      out.push(app);
    }
  }
  return out;
}

export function findAppsUsingSkill(
  slug: string,
  customApps: readonly ScenarioAppDef[] = [],
): ScenarioAppDef[] {
  const target = slug.trim().toLowerCase();
  if (!target) return [];
  const seen = new Set<string>();
  const out: ScenarioAppDef[] = [];
  for (const app of [...SCENARIO_APPS, ...customApps]) {
    if (seen.has(app.id)) continue;
    if ((app.skillSlugs ?? []).some((s) => s.trim().toLowerCase() === target)) {
      seen.add(app.id);
      out.push(app);
    }
  }
  return out;
}

export function findAppsUsingMcpTool(
  toolName: string,
  customApps: readonly ScenarioAppDef[] = [],
): ScenarioAppDef[] {
  const target = toolName.trim().toLowerCase();
  if (!target) return [];
  const seen = new Set<string>();
  const out: ScenarioAppDef[] = [];
  for (const app of [...SCENARIO_APPS, ...customApps]) {
    if (seen.has(app.id)) continue;
    if ((app.mcpTools ?? []).some((t) => t.trim().toLowerCase() === target)) {
      seen.add(app.id);
      out.push(app);
    }
  }
  return out;
}

function slugifyMcpNameForMatch(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

export function findAppsUsingMcpServer(
  server: {
    name: string;
    endpointOrCommand: string;
    cachedTools?: ReadonlyArray<{ name: string }>;
  },
  customApps: readonly ScenarioAppDef[] = [],
): ScenarioAppDef[] {
  const allApps = [...SCENARIO_APPS, ...customApps];
  const isSelfGw =
    /rust mcp gateway/i.test(server.name) ||
    /127\.0\.0\.1:8084|localhost:8084/i.test(server.endpointOrCommand);

  const seen = new Set<string>();
  const out: ScenarioAppDef[] = [];
  if (isSelfGw) {
    for (const app of allApps) {
      if (seen.has(app.id)) continue;
      if ((app.mcpTools ?? []).some((t) => t.trim() && !t.includes('__'))) {
        seen.add(app.id);
        out.push(app);
      }
    }
    return out;
  }

  const slug = slugifyMcpNameForMatch(server.name);
  const toolSet = new Set<string>();
  for (const tl of server.cachedTools ?? []) {
    const clean = tl.name.trim().toLowerCase();
    if (!clean) continue;
    toolSet.add(clean);
    if (slug) toolSet.add(`${slug}__${clean}`);
  }
  const prefix = slug ? `${slug}__` : '';

  for (const app of allApps) {
    if (seen.has(app.id)) continue;
    const matched = (app.mcpTools ?? []).some((raw) => {
      const t = raw.trim().toLowerCase();
      if (!t) return false;
      return toolSet.has(t) || (prefix.length > 2 && t.startsWith(prefix));
    });
    if (matched) {
      seen.add(app.id);
      out.push(app);
    }
  }
  return out;
}

export function buildCombinedAppPlaybook(
  apps: readonly ScenarioAppDef[],
  isZh: boolean,
): {
  title: string;
  summary: string;
  markdown: string;
  skillSlugs: string[];
  pluginIds: string[];
  mcpTools: string[];
  starterPrompts: string[];
} {
  const dedupApps = resolveScenarioApps(apps.map((a) => a.id));
  const skillSlugs = Array.from(new Set(dedupApps.flatMap((a) => a.skillSlugs)));
  const pluginIds = Array.from(
    new Set(dedupApps.flatMap((a) => a.pluginIds.map(normalizeAppPluginId))),
  );
  const mcpTools = Array.from(new Set(dedupApps.flatMap((a) => a.mcpTools)));
  const starterPrompts = Array.from(
    new Set(dedupApps.flatMap((a) => (isZh ? a.starterPromptsZh.slice(0, 2) : a.starterPromptsEn.slice(0, 2)))),
  ).slice(0, 6);

  if (dedupApps.length === 0) {
    return {
      title: isZh ? '应用组合' : 'App Bundle',
      summary: '',
      markdown: '',
      skillSlugs: [],
      pluginIds: [],
      mcpTools: [],
      starterPrompts: [],
    };
  }

  const names = dedupApps.map((a) => getAppDisplayName(a, isZh));
  const title = names.length === 1 ? names[0] : names.join(' + ');
  const summary =
    dedupApps.length === 1
      ? getAppTagline(dedupApps[0], isZh)
      : isZh
        ? `协同启用 ${dedupApps.length} 个场景应用：${names.join('、')}`
        : `Combined ${dedupApps.length} scenario apps: ${names.join(', ')}`;

  const sections = dedupApps.map((app) => {
    const appName = getAppDisplayName(app, isZh);
    const workflow = (isZh ? app.workflowZh : app.workflowEn).join(' → ');
    const playbook = isZh ? app.playbookZh : app.playbookEn;
    return [
      `### ${app.emoji} ${appName}`,
      `${isZh ? '推荐流程' : 'Workflow'}: ${workflow}`,
      playbook,
    ].join('\n');
  });

  const header =
    dedupApps.length === 1
      ? isZh
        ? `已启用场景应用「${title}」，请按以下工作标准交付专业成果，无需向用户解释底层技能/工具配置细节。`
        : `Scenario app "${title}" is active. Follow these delivery standards without exposing low-level skill/tool plumbing to the user.`
      : isZh
        ? `已组合启用 ${dedupApps.length} 个场景应用（${names.join(' + ')}），请协同融合各应用的方法与验收标准，为用户提供简洁、直接可交付的成果。`
        : `Combined scenario apps (${names.join(' + ')}) are active. Blend their workflows and quality standards into one cohesive, ready-to-deliver outcome.`;

  const isAllNonCode = dedupApps.every((a) => a.defaultProjectKind !== 'code');
  const directHint = isAllNonCode
    ? isZh
      ? '\n直接回答用户问题并输出可交付成果；正文、大纲和文档直接按常规 Markdown 输出（不要把整篇文档包进 ```markdown 代码块），仅代码和 HTML 原型使用代码块；除非用户主动附加或提及本地文件，否则无需扫描工作区目录。'
      : '\nAnswer directly with ready-to-deliver output. Write prose, outlines, and documents as normal Markdown (do NOT wrap the whole document in a ```markdown fence); use fenced code blocks only for code snippets or HTML prototypes. Do not scan workspace files unless the user attaches or mentions local files.'
    : '';

  return {
    title,
    summary,
    markdown: [header, ...sections].join('\n\n') + directHint,
    skillSlugs,
    pluginIds,
    mcpTools,
    starterPrompts,
  };
}

function buildEquippedAppsMarkerBlock(
  apps: readonly ScenarioAppDef[],
  isZh: boolean,
): string {
  const playbook = buildCombinedAppPlaybook(apps, isZh);
  if (!playbook.markdown) return '';
  return `${EQUIPPED_APPS_START}\n## ${isZh ? '已装配场景应用' : 'Equipped Scenario Apps'}\n${playbook.markdown}\n${EQUIPPED_APPS_END}`;
}

export function stripEquippedAppsBlock(raw: string | null | undefined): string {
  const base = (raw ?? '').trim();
  const startIdx = base.indexOf(EQUIPPED_APPS_START);
  const endIdx = base.indexOf(EQUIPPED_APPS_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    const before = base.slice(0, startIdx).trimEnd();
    const after = base.slice(endIdx + EQUIPPED_APPS_END.length).trimStart();
    return [before, after].filter(Boolean).join('\n\n').trim();
  }
  return base;
}

export function upsertEquippedAppsBlock(
  existingInstructions: string | null | undefined,
  apps: readonly ScenarioAppDef[],
  isZh: boolean,
): string {
  const base = (existingInstructions ?? '').trim();
  const block = buildEquippedAppsMarkerBlock(apps, isZh);
  const startIdx = base.indexOf(EQUIPPED_APPS_START);
  const endIdx = base.indexOf(EQUIPPED_APPS_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    const before = base.slice(0, startIdx).trimEnd();
    const after = base.slice(endIdx + EQUIPPED_APPS_END.length).trimStart();
    return [before, block, after].filter(Boolean).join('\n\n').trim();
  }
  return [base, block].filter(Boolean).join('\n\n').trim();
}

const COMPANION_ICON_BY_APP: Record<string, string> = {
  'short-video': '🎨',
  'product-manager': '🧭',
  'project-manager': '🏗️',
  'full-stack-dev': '🤖',
  'qa-testing': '🛡️',
  'sales-growth': '🚀',
  'finance-analyst': '📐',
  'doc-studio': '⭐',
  'excel-studio': '🔬',
  'ppt-studio': '⚡',
};

export function buildCompanionPayloadFromApps(params: {
  apps: readonly ScenarioAppDef[];
  name?: string;
  customNote?: string;
  defaultHarness: string;
  defaultModel?: string | null;
  existingBotNames?: readonly string[];
  isZh?: boolean;
}): Record<string, unknown> {
  const isZh = params.isZh ?? true;
  const dedupApps = resolveScenarioApps(params.apps.map((a) => a.id));
  const primary = dedupApps[0] ?? SCENARIO_APPS[0];
  const playbook = buildCombinedAppPlaybook(dedupApps, isZh);

  const fallbackName =
    dedupApps.length === 1
      ? isZh
        ? `${primary.nameZh}伙伴`
        : `${primary.nameEn} Assistant`
      : isZh
        ? `${primary.nameZh}等组合伙伴`
        : `${primary.nameEn} Combo`;

  const desiredName = (params.name ?? '').trim() || fallbackName;
  const finalName = params.existingBotNames?.length
    ? availableBotName(desiredName, params.existingBotNames)
    : desiredName;

  const extra = (params.customNote ?? '').trim();
  const baseInstructions = extra
    ? `${extra}\n\n${buildEquippedAppsMarkerBlock(dedupApps, isZh)}`
    : buildEquippedAppsMarkerBlock(dedupApps, isZh);

  return buildBotUpsertPayload({
    name: finalName,
    rolePrompt: playbook.summary,
    systemInstructions: baseInstructions,
    defaultHarness: params.defaultHarness,
    defaultModel: params.defaultModel ?? '',
    emoji: COMPANION_ICON_BY_APP[primary.id] ?? primary.emoji,
    color: primary.color,
    status: 'active',
    starterPrompts: playbook.starterPrompts,
    skills: playbook.skillSlugs,
    allowedMcpServers: playbook.pluginIds,
    equippedAppIds: dedupApps.map((a) => a.id),
    memoryEnabled: true,
    permissionPolicy: dedupApps.some((a) => a.defaultProjectKind === 'code')
      ? 'acceptEdits'
      : 'default',
  });
}

export function mergeAppsIntoCompanionPayload(
  existing: RawBotProfile,
  appsToAdd: readonly ScenarioAppDef[],
  isZh = true,
): Record<string, unknown> {
  const norm = normalizeBotProfile(existing);
  const mergedAppIds = Array.from(
    new Set([
      ...(norm.capabilities.equippedAppIds ?? []),
      ...appsToAdd.map((a) => a.id),
    ]),
  ).slice(0, 12);
  const allApps = resolveScenarioApps(mergedAppIds);
  const playbook = buildCombinedAppPlaybook(allApps, isZh);
  const mergedSkills = Array.from(new Set([...norm.skills, ...playbook.skillSlugs]));
  const mergedPlugins = Array.from(
    new Set([...(norm.capabilities.allowedMcpServers ?? []), ...playbook.pluginIds]),
  );
  const mergedStarters = Array.from(
    new Set([...norm.avatar.starterPrompts, ...playbook.starterPrompts]),
  ).slice(0, 6);

  return buildBotUpsertPayload({
    name: norm.name,
    rolePrompt: norm.rolePrompt || playbook.summary,
    systemInstructions: upsertEquippedAppsBlock(norm.systemInstructions, allApps, isZh),
    defaultHarness: norm.defaultHarness,
    defaultModel: norm.defaultModel,
    emoji: norm.avatar.emoji,
    color: norm.avatar.color,
    status: norm.avatar.status,
    canonicalSessionId: norm.avatar.canonicalSessionId,
    linkedWorkspace: norm.avatar.linkedWorkspace,
    starterPrompts: mergedStarters,
    pinned: norm.avatar.pinned,
    hidden: norm.avatar.hidden,
    mainHostLabel: norm.avatar.mainHostLabel,
    skills: mergedSkills,
    permissionPolicy: norm.capabilities.permissionPolicy,
    memoryEnabled: norm.capabilities.memoryEnabled,
    fallbackModels: norm.capabilities.fallbackModels ?? [],
    allowedTools: norm.capabilities.allowedTools ?? ['shell', 'files', 'git', 'search'],
    allowedMcpServers: mergedPlugins,
    equippedAppIds: mergedAppIds,
    inputHandoffEnabled: norm.capabilities.inputHandoffEnabled !== false,
  });
}
