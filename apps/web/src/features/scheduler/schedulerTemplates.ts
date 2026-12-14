export interface AutomationTemplate {
  id: string;
  category: 'dev' | 'briefing' | 'ops';
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  cronExpr: string;
  agentKind: string;
  executionMode: 'agent' | 'script';
  prompt: string;
}

export interface FrequencyPreset {
  id: string;
  cronExpr: string | null;
  labelZh: string;
  labelEn: string;
}

export const FREQUENCY_PRESETS: FrequencyPreset[] = [
  { id: '15m', cronExpr: '*/15 * * * *', labelZh: '每 15 分钟', labelEn: 'Every 15 min' },
  { id: 'hourly', cronExpr: '0 * * * *', labelZh: '每小时', labelEn: 'Hourly' },
  { id: 'daily9', cronExpr: '0 9 * * *', labelZh: '每天 09:00', labelEn: 'Daily 09:00' },
  { id: 'workday9', cronExpr: '0 9 * * 1-5', labelZh: '工作日 09:00', labelEn: 'Weekdays 09:00' },
  { id: 'monday10', cronExpr: '0 10 * * 1', labelZh: '每周一 10:00', labelEn: 'Mondays 10:00' },
  { id: 'custom', cronExpr: null, labelZh: '自定义 Cron', labelEn: 'Custom Cron' },
];

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    id: 'nightly-pr-audit',
    category: 'dev',
    titleZh: '夜间 PR 与代码改动巡检',
    titleEn: 'Nightly PR & Diff Audit',
    descZh: '自动梳理近 24 小时提交与未合并分支，输出风险点与建议。',
    descEn: 'Review recent commits and open branches for risks and regressions.',
    cronExpr: '0 2 * * 1-5',
    agentKind: 'claude-code',
    executionMode: 'agent',
    prompt: 'Inspect git log over the last 24h and open PR status, then summarize blockers and test gaps.',
  },
  {
    id: 'arch-health-check',
    category: 'dev',
    titleZh: '依赖安全与四层架构体检',
    titleEn: 'Weekly Architecture & Dependency Audit',
    descZh: '每周检查 Rust / Java / Web 架构隔离与过时依赖漏洞。',
    descEn: 'Check module boundaries and vulnerable dependencies every Monday.',
    cronExpr: '0 10 * * 1',
    agentKind: 'claude-code',
    executionMode: 'agent',
    prompt: 'Run architecture boundary checks and inspect outdated dependencies; draft a prioritized cleanup list.',
  },
  {
    id: 'daily-repo-digest',
    category: 'briefing',
    titleZh: '每日早间仓库与待办简报',
    titleEn: 'Daily Morning Repo Briefing',
    descZh: '每个工作日早上 9 点汇总昨日进展与今日优先任务清单。',
    descEn: 'Every weekday morning, summarize recent activity and top priorities.',
    cronExpr: '0 9 * * 1-5',
    agentKind: 'codex',
    executionMode: 'agent',
    prompt: 'Summarize open goals, active sessions, and recent commits into a concise morning action briefing.',
  },
  {
    id: 'weekly-changelog',
    category: 'briefing',
    titleZh: '每周版本变更周报生成',
    titleEn: 'Weekly Release Notes Draft',
    descZh: '每周五下午整理本周完成功能与修复，生成可直接发布的周报。',
    descEn: 'Compile features and fixes merged this week into release notes every Friday.',
    cronExpr: '0 17 * * 5',
    agentKind: 'agentscope',
    executionMode: 'agent',
    prompt: 'Collect merged commits from this week and format a clean user-facing changelog.',
  },
  {
    id: 'hourly-service-probe',
    category: 'ops',
    titleZh: '每小时核心服务健康探活',
    titleEn: 'Hourly Health & Bridge Probe',
    descZh: '定时执行轻量化健康检测脚本，当出现异常时立即记录告警。',
    descEn: 'Run a lightweight script check every hour and flag anomalies immediately.',
    cronExpr: '0 * * * *',
    agentKind: 'codex',
    executionMode: 'script',
    prompt: 'curl -fsS http://127.0.0.1:8081/health || echo "bridge unhealthy"',
  },
  {
    id: 'daily-tech-radar',
    category: 'ops',
    titleZh: '每日技术动态与 Issue 追踪',
    titleEn: 'Daily Issue & Tech Radar',
    descZh: '每天早 8 点汇总重要问题单与依赖生态更新摘要。',
    descEn: 'Track priority issues and upstream ecosystem updates daily at 8:00.',
    cronExpr: '0 8 * * *',
    agentKind: 'pi',
    executionMode: 'agent',
    prompt: 'Check tracked PRs and repository issues for overnight comments or CI failures.',
  },
];

export function describeCron(cronExpr: string, isZh: boolean): string {
  const expr = cronExpr.trim();
  if (expr === '*/15 * * * *') return isZh ? '每 15 分钟' : 'Every 15m';
  if (expr === '*/5 * * * *') return isZh ? '每 5 分钟' : 'Every 5m';
  if (expr === '0 * * * *') return isZh ? '每小时' : 'Hourly';
  if (expr === '0 9 * * *') return isZh ? '每天 09:00' : 'Daily 09:00';
  if (expr === '0 8 * * *') return isZh ? '每天 08:00' : 'Daily 08:00';
  if (expr === '0 9 * * 1-5') return isZh ? '工作日 09:00' : 'Weekdays 09:00';
  if (expr === '0 2 * * 1-5') return isZh ? '工作日 02:00' : 'Weekdays 02:00';
  if (expr === '0 10 * * 1') return isZh ? '每周一 10:00' : 'Mon 10:00';
  if (expr === '0 17 * * 5') return isZh ? '每周五 17:00' : 'Fri 17:00';
  return expr;
}
