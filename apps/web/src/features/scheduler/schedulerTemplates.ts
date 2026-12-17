export interface AutomationTemplate {
  id: string;
  category: 'dev' | 'briefing' | 'ops';
  cronExpr: string;
  agentKind: string;
  executionMode: 'agent' | 'script';
  prompt: string;
}

export interface FrequencyPreset {
  id: string;
  cronExpr: string | null;
}

export const FREQUENCY_PRESETS: FrequencyPreset[] = [
  { id: '15m', cronExpr: '*/15 * * * *' },
  { id: 'hourly', cronExpr: '0 * * * *' },
  { id: 'daily9', cronExpr: '0 9 * * *' },
  { id: 'workday9', cronExpr: '0 9 * * 1-5' },
  { id: 'monday10', cronExpr: '0 10 * * 1' },
  { id: 'custom', cronExpr: null },
];

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    id: 'nightly-pr-audit',
    category: 'dev',
    cronExpr: '0 2 * * 1-5',
    agentKind: 'claude-code',
    executionMode: 'agent',
    prompt: 'Inspect git log over the last 24h and open PR status, then summarize blockers and test gaps.',
  },
  {
    id: 'arch-health-check',
    category: 'dev',
    cronExpr: '0 10 * * 1',
    agentKind: 'claude-code',
    executionMode: 'agent',
    prompt: 'Run architecture boundary checks and inspect outdated dependencies; draft a prioritized cleanup list.',
  },
  {
    id: 'daily-repo-digest',
    category: 'briefing',
    cronExpr: '0 9 * * 1-5',
    agentKind: 'codex',
    executionMode: 'agent',
    prompt: 'Summarize open goals, active sessions, and recent commits into a concise morning action briefing.',
  },
  {
    id: 'weekly-changelog',
    category: 'briefing',
    cronExpr: '0 17 * * 5',
    agentKind: 'agentscope',
    executionMode: 'agent',
    prompt: 'Collect merged commits from this week and format a clean user-facing changelog.',
  },
  {
    id: 'hourly-service-probe',
    category: 'ops',
    cronExpr: '0 * * * *',
    agentKind: 'codex',
    executionMode: 'script',
    prompt: 'curl -fsS http://127.0.0.1:8081/health || echo "bridge unhealthy"',
  },
  {
    id: 'daily-tech-radar',
    category: 'ops',
    cronExpr: '0 8 * * *',
    agentKind: 'pi',
    executionMode: 'agent',
    prompt: 'Check tracked PRs and repository issues for overnight comments or CI failures.',
  },
];

import { translate, type I18nParams } from '../../i18n';

export type SchedulerTranslate = (key: string, params?: I18nParams) => string;

export function describeCron(
  cronExpr: string,
  localeOrIsZh: string | boolean = 'en',
  t?: SchedulerTranslate,
): string {
  const tr: SchedulerTranslate =
    t ??
    ((key, params) => {
      const loc =
        typeof localeOrIsZh === 'boolean' ? (localeOrIsZh ? 'zh-CN' : 'en') : localeOrIsZh;
      return translate(loc, key, params);
    });
  const expr = cronExpr.trim();
  if (expr === '*/15 * * * *') return tr('scheduler.cron.15m');
  if (expr === '*/5 * * * *') return tr('scheduler.cron.5m');
  if (expr === '0 * * * *') return tr('scheduler.cron.hourly');
  if (expr === '0 9 * * *') return tr('scheduler.cron.daily9');
  if (expr === '0 8 * * *') return tr('scheduler.cron.daily8');
  if (expr === '0 9 * * 1-5') return tr('scheduler.cron.workday9');
  if (expr === '0 2 * * 1-5') return tr('scheduler.cron.workday2');
  if (expr === '0 10 * * 1') return tr('scheduler.cron.monday10');
  if (expr === '0 17 * * 5') return tr('scheduler.cron.fri17');
  return expr;
}
