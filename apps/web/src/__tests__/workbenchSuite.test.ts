import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NAV_ORDER,
  DEFAULT_PINNED_NAV_IDS,
  normalizeSidebarNavPrefs,
} from '../components/sidebarNavPrefs';
import apiRunnerSrc from '../features/workbench/ApiRequestRunnerPanel.tsx?raw';
import apiViewSrc from '../features/workbench/ApiTestWorkbenchView.tsx?raw';
import devToolkitSrc from '../features/workbench/DevToolkitModal.tsx?raw';
import opsContainersSrc from '../features/workbench/OpsContainersPanel.tsx?raw';
import opsLogsSrc from '../features/workbench/OpsLogsCenterPanel.tsx?raw';
import qaPanelSrc from '../features/workbench/QaAcceptancePanel.tsx?raw';
import dbErSrc from '../features/database/DbErDiagramPanel.tsx?raw';
import dbDrawerSrc from '../features/database/DatabaseConnectorDrawer.tsx?raw';
import appTsxSrc from '../App.tsx?raw';
import {
  decodeJwtToken,
  describeCronAndNextRuns,
  diffJsonObjects,
  extractPrdAcceptanceCriteria,
  parseHarCapture,
  parseOpenApiSpecToRequests,
} from '../features/workbench/workbenchApi';
import { parseSectionFromPath, sectionToPath } from '../lib/router';

describe('dev/ops/qa workbench suite', () => {
  it('routes /api-studio and /api and places api-studio after database inside More menu', () => {
    expect(parseSectionFromPath('/api-studio')).toBe('api-studio');
    expect(parseSectionFromPath('/api')).toBe('api-studio');
    expect(sectionToPath('api-studio')).toBe('/api-studio');

    const gitIdx = DEFAULT_NAV_ORDER.indexOf('git');
    const dbIdx = DEFAULT_NAV_ORDER.indexOf('database');
    const apiIdx = DEFAULT_NAV_ORDER.indexOf('api-studio');
    expect(dbIdx).toBe(gitIdx + 1);
    expect(apiIdx).toBe(dbIdx + 1);
    expect(DEFAULT_PINNED_NAV_IDS).not.toContain('api-studio');

    const migrated = normalizeSidebarNavPrefs({
      order: ['apps', 'projects', 'git', 'artifacts', 'scheduler', 'ssh', 'skills', 'inbox', 'prs'],
      pinnedIds: ['apps', 'scheduler'],
      hiddenIds: [],
    });
    expect(migrated.order.indexOf('database')).toBe(migrated.order.indexOf('git') + 1);
    expect(migrated.order.indexOf('api-studio')).toBe(migrated.order.indexOf('database') + 1);
  });

  it('parses OpenAPI specs and HAR captures cleanly', () => {
    const openapi = JSON.stringify({
      servers: [{ url: 'https://api.test.local' }],
      paths: {
        '/users': {
          get: { summary: 'List users' },
          post: { summary: 'Create user' },
        },
      },
    });
    const reqs = parseOpenApiSpecToRequests(openapi);
    expect(reqs).toHaveLength(2);
    expect(reqs[0].url).toBe('https://api.test.local/users');
    expect(reqs[1].method).toBe('POST');

    const har = JSON.stringify({
      log: {
        entries: [
          {
            time: 128.4,
            request: {
              method: 'POST',
              url: 'https://api.test.local/login',
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              postData: { text: '{"u":"alice"}' },
            },
            response: { status: 200, content: { size: 512 } },
          },
        ],
      },
    });
    const calls = parseHarCapture(har);
    expect(calls).toHaveLength(1);
    expect(calls[0].timeMs).toBe(128);
    expect(calls[0].reqHeaders['Content-Type']).toBe('application/json');
  });

  it('extracts categorized PRD acceptance criteria', () => {
    const prd = `
# 登录需求
- 用户登录支持密码校验与越权拦截
- 列表查询 P95 延迟不超过 500ms
- 空结果集与网络超时需要展示兜底提示
- 支持导出 CSV 文件
`;
    const ac = extractPrdAcceptanceCriteria(prd);
    expect(ac.some((i) => i.category === 'security')).toBe(true);
    expect(ac.some((i) => i.category === 'performance')).toBe(true);
    expect(ac.some((i) => i.category === 'edge')).toBe(true);
    expect(ac.some((i) => i.category === 'functional')).toBe(true);
  });

  it('decodes JWT, previews Cron schedules, and diffs JSON structurally', () => {
    const toB64Url = (obj: unknown) =>
      btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const token = `${toB64Url({ alg: 'HS256', typ: 'JWT' })}.${toB64Url({ sub: 'u1', exp: 4102444800 })}.sig`;
    const decoded = decodeJwtToken(`Bearer ${token}`);
    expect(decoded.header.alg).toBe('HS256');
    expect(decoded.payload.sub).toBe('u1');
    expect(decoded.expired).toBe(false);

    const cron = describeCronAndNextRuns('0 9 * * *', new Date('2026-12-29T00:00:00Z'), 3);
    expect(cron.valid).toBe(true);
    expect(cron.nextRuns).toHaveLength(3);

    const diff = diffJsonObjects({ a: 1, b: 2 }, { a: 1, b: 3, c: true });
    expect(diff).toEqual([
      { path: '$.b', kind: 'changed', before: 2, after: 3 },
      { path: '$.c', kind: 'added', after: true },
    ]);
  });

  it('never references invalid --mo-bg-app token across workbench & database panels', () => {
    for (const src of [
      apiRunnerSrc,
      apiViewSrc,
      devToolkitSrc,
      opsContainersSrc,
      opsLogsSrc,
      qaPanelSrc,
      dbErSrc,
      dbDrawerSrc,
    ]) {
      expect(src).not.toContain('--mo-bg-app');
    }
  });

  it('aligns ApiTestWorkbenchView header and full-bleed runner layout with Git/DB/SSH workbenches', () => {
    expect(appTsxSrc).toContain("section === 'api-studio'");
    expect(apiViewSrc).toContain('api-workbench-header');
    expect(apiViewSrc).toContain('getMainHeaderLeftPaddingClass');
    expect(apiViewSrc).toContain('ThemeLanguageControls');
    expect(apiViewSrc).toContain('DesktopWindowControls');
    expect(apiViewSrc).toContain('api-nl-ask-bar');
    expect(apiViewSrc).toContain('api-toggle-sidebar-btn');
    expect(apiRunnerSrc).toContain('fullHeight');
    expect(apiRunnerSrc).toContain('sidebarOpen');
    expect(apiRunnerSrc).toContain('api-response-selection-ai');
  });
});
