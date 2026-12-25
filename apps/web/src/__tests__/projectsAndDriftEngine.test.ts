import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_NAV_ORDER,
  DEFAULT_PINNED_NAV_IDS,
  normalizeSidebarNavPrefs,
} from '../components/sidebarNavPrefs';
import { detectCrossProjectDrift } from '../features/projects/crossProjectDrift';
import {
  addProjectTask,
  deleteManagedProject,
  deleteProjectTask,
  extractProjectWorktreeInfo,
  findProjectByRootPath,
  friendlyIsolatedCopyName,
  readManagedProjects,
  setActiveProjectRoot,
  toggleProjectTask,
  upsertManagedProject,
} from '../features/projects/projectsStore';
import { deriveNextStepSuggestions } from '../features/workspace/nextStepSuggestions';
import { isWorkspaceTrusted } from '../features/workspace/workspaceTrust';
import { WORKSPACE_ROOT_STORAGE_KEY } from '../features/workspace/workspaceTypes';
import { parseSectionFromPath, sectionToPath } from '../lib/router';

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

describe('Batch 2: Projects channel & cross-project drift detector', () => {
  beforeEach(() => {
    localStorageShim.clear();
  });

  it('persists managed projects, tasks, and active workspace root', () => {
    const project = upsertManagedProject({
      id: 'prj_demo',
      name: '电商官网重构',
      rootPath: '/tmp/MateOneProjects/shop-v2',
      kind: 'code',
      summary: '升级首页与结算流程',
      appIds: ['full-stack-dev', 'qa-testing'],
      companionIds: [],
      tasks: [],
    });
    expect(readManagedProjects()).toHaveLength(1);
    expect(findProjectByRootPath('/tmp/MateOneProjects/shop-v2/')?.id).toBe(project.id);

    addProjectTask(project.id, '完成首页重构');
    const withTask = readManagedProjects()[0];
    expect(withTask.tasks).toHaveLength(1);
    expect(withTask.tasks[0].done).toBe(false);

    toggleProjectTask(project.id, withTask.tasks[0].id);
    expect(readManagedProjects()[0].tasks[0].done).toBe(true);

    deleteProjectTask(project.id, withTask.tasks[0].id);
    expect(readManagedProjects()[0].tasks).toHaveLength(0);

    setActiveProjectRoot(project.rootPath);
    expect(localStorageShim.getItem(WORKSPACE_ROOT_STORAGE_KEY)).toBe(project.rootPath);

    deleteManagedProject(project.id);
    expect(readManagedProjects()).toHaveLength(0);
    expect(localStorageShim.getItem(WORKSPACE_ROOT_STORAGE_KEY)).toBe('.');
    expect(localStorageShim.getItem('mateone.workspace.pureChat')).toBe('1');
  });

  it('detects cross-project drift without false positives on short or on-topic prompts', () => {
    const shop = upsertManagedProject({
      id: 'prj_shop',
      name: '电商官网',
      rootPath: '/tmp/shop',
      kind: 'code',
      summary: '官网开发',
      appIds: ['full-stack-dev'],
      companionIds: [],
      tasks: [],
    });
    const video = upsertManagedProject({
      id: 'prj_video',
      name: '春季短视频',
      rootPath: '/tmp/video',
      kind: 'content',
      summary: '抖音种草',
      appIds: ['short-video'],
      companionIds: [],
      tasks: [],
    });
    const all = [shop, video];

    // Short follow-up should never trigger
    expect(
      detectCrossProjectDrift({ prompt: '继续优化', activeProject: shop, allProjects: all, isZh: true }),
    ).toBeNull();

    // Same-domain coding prompt should never trigger
    expect(
      detectCrossProjectDrift({
        prompt: '帮我修复结账接口里的并发 bug 并补充单元测试',
        activeProject: shop,
        allProjects: all,
        isZh: true,
      }),
    ).toBeNull();

    // Explicit mention of another managed project -> suggest switching
    const switchHint = detectCrossProjectDrift({
      prompt: '顺便把春季短视频的第一条分镜脚本改一下节奏',
      activeProject: shop,
      allProjects: all,
      isZh: true,
    });
    expect(switchHint?.reason).toBe('existing-project');
    expect(switchHint?.targetProject?.id).toBe(video.id);

    // Strong domain conflict -> suggest creating a new dedicated project
    const newHint = detectCrossProjectDrift({
      prompt: '帮我写一份季度财务报表分析并搭建现金流预测模板',
      activeProject: shop,
      allProjects: all,
      isZh: true,
    });
    expect(newHint?.reason).toBe('new-project');
    expect(newHint?.suggestedKind).toBe('data');
    expect(newHint?.suggestedAppIds).toContain('excel-studio');
  });

  it('wires /projects into router and default sidebar navigation', () => {
    expect(sectionToPath('projects')).toBe('/projects');
    expect(parseSectionFromPath('/projects')).toBe('projects');
    expect(DEFAULT_NAV_ORDER).toContain('projects');
    expect(DEFAULT_PINNED_NAV_IDS).toContain('projects');
    expect(normalizeSidebarNavPrefs({ order: ['apps'] }).order).toContain('projects');
  });

  it('keeps project lookup, trust, and deletion intact inside isolated worktrees', () => {
    const project = upsertManagedProject({
      id: 'prj_wt',
      name: 'Worktree Project',
      rootPath: '/tmp/MateOneProjects/wt-proj',
      kind: 'code',
      summary: 'Test worktree continuity',
      appIds: ['full-stack-dev'],
      companionIds: [],
      tasks: [],
    });

    expect(extractProjectWorktreeInfo(project.rootPath)).toBeNull();
    const wtRoot = `${project.rootPath}/.mateone-worktrees/demo-ab12`;
    expect(extractProjectWorktreeInfo(wtRoot)).toEqual({
      projectRoot: project.rootPath,
      worktreeSlug: 'demo-ab12',
    });
    expect(extractProjectWorktreeInfo(`${wtRoot}/src/nested`)).toEqual({
      projectRoot: project.rootPath,
      worktreeSlug: 'demo-ab12',
    });
    expect(findProjectByRootPath(wtRoot)?.id).toBe(project.id);

    setActiveProjectRoot(project.rootPath);
    expect(isWorkspaceTrusted(project.rootPath)).toBe(true);
    expect(isWorkspaceTrusted(wtRoot)).toBe(true);

    localStorageShim.setItem(WORKSPACE_ROOT_STORAGE_KEY, wtRoot);
    deleteManagedProject(project.id);
    expect(localStorageShim.getItem(WORKSPACE_ROOT_STORAGE_KEY)).toBe('.');
  });

  it('formats friendly isolated copy names and keeps next-step labels jargon-free', () => {
    expect(friendlyIsolatedCopyName('refs/heads/mateone/homepage-v2-ab12')).toBe('homepage-v2-ab12');
    expect(friendlyIsolatedCopyName('mateone/copy-1225-0130')).toBe('copy-1225-0130');
    expect(friendlyIsolatedCopyName('', '/tmp/proj/.mateone-worktrees/fallback-slug')).toBe('fallback-slug');

    const zhSuggestions = deriveNextStepSuggestions({ content: '已修改 index.html', isZh: true, hasChangeSet: true });
    expect(zhSuggestions.some((s) => /commit|pr/i.test(s.label))).toBe(false);
    expect(zhSuggestions.some((s) => s.label.includes('总结本轮改动'))).toBe(true);

    const enSuggestions = deriveNextStepSuggestions({ content: 'Updated index.html', isZh: false, hasChangeSet: true });
    expect(enSuggestions.some((s) => /commit|pr/i.test(s.label))).toBe(false);
    expect(enSuggestions.some((s) => s.label.includes('Summarize changes'))).toBe(true);
  });
});
