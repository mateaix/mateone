import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buildProjectQualitySystemPrompt,
  clearProjectDocsCache,
  getCachedProjectDocsSummary,
  seedProjectDocsCacheForTest,
} from '../features/projects/projectQualityLoop';
import { setActiveProjectRoot, upsertManagedProject } from '../features/projects/projectsStore';
import { buildSkillAndMcpSystemPrompt } from '../features/workspace/skillMcpContext';

const memoryStorage = new Map<string, string>();
const localStorageShim = {
  getItem: (k: string) => memoryStorage.get(k) ?? null,
  setItem: (k: string, v: string) => {
    memoryStorage.set(k, String(v));
  },
  removeItem: (k: string) => {
    memoryStorage.delete(k);
  },
  clear: () => {
    memoryStorage.clear();
  },
};

beforeAll(() => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: localStorageShim,
      dispatchEvent: () => true,
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStorageShim,
  });
});

describe('Batch 3: Workspace project fusion & quality loop', () => {
  beforeEach(() => {
    localStorageShim.clear();
    clearProjectDocsCache();
  });

  it('builds code quality loop vs non-code delivery loop prompts', () => {
    const codeProject = upsertManagedProject({
      id: 'prj_code',
      name: '核心支付服务',
      rootPath: '/tmp/pay-service',
      kind: 'code',
      summary: '高可靠支付网关',
      appIds: ['full-stack-dev', 'qa-testing'],
      companionIds: [],
      tasks: [],
    });
    const codePrompt = buildProjectQualitySystemPrompt({
      project: codeProject,
      docsSummary: '### 开发规范\n禁止硬编码密钥。',
      isZh: true,
    });
    expect(codePrompt).toContain('PROJECT ENGINEERING QUALITY LOOP');
    expect(codePrompt).toContain('核心支付服务');
    expect(codePrompt).toContain('禁止硬编码密钥');

    const contentProject = upsertManagedProject({
      id: 'prj_content',
      name: '秋季发布会方案',
      rootPath: '/tmp/launch-deck',
      kind: 'content',
      summary: '对外路演 PPT',
      appIds: ['ppt-studio'],
      companionIds: [],
      tasks: [],
    });
    const contentPrompt = buildProjectQualitySystemPrompt({
      project: contentProject,
      isZh: true,
    });
    expect(contentPrompt).toContain('PROJECT DELIVERY LOOP');
    expect(contentPrompt).toContain('deliverables/');
  });

  it('injects active project quality loop via buildSkillAndMcpSystemPrompt', () => {
    const proj = upsertManagedProject({
      id: 'prj_active',
      name: '订单中心',
      rootPath: '/tmp/order-center',
      kind: 'code',
      summary: '重构订单状态机',
      appIds: ['full-stack-dev'],
      companionIds: [],
      tasks: [],
    });
    setActiveProjectRoot(proj.rootPath);
    seedProjectDocsCacheForTest(proj.rootPath, '### REQUIREMENTS\n订单状态必须幂等。');
    expect(getCachedProjectDocsSummary(proj.rootPath)).toContain('幂等');

    const sys = buildSkillAndMcpSystemPrompt([], 'http://127.0.0.1:8084');
    expect(sys).toBeDefined();
    expect(sys).toContain('订单中心');
    expect(sys).toContain('幂等');
  });

  it('stays clean when no managed project is active', () => {
    const sys = buildSkillAndMcpSystemPrompt([], 'http://127.0.0.1:8084');
    expect(sys).toBeUndefined();
  });
});
