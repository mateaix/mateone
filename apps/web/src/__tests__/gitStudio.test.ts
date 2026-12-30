import { describe, expect, it, vi } from 'vitest';
import { parseSectionFromPath, sectionToPath } from '../lib/router';
import { DEFAULT_NAV_ORDER, DEFAULT_PINNED_NAV_IDS } from '../components/sidebarNavPrefs';
import {
  changeKindShort,
  fetchCodeFile,
  fetchGitBranches,
  fetchGitStatus,
  fetchProjectFileIndex,
  inferCodeBlockFilePath,
  invalidateGitStatusCache,
  parsePrUrlClient,
  prefetchGitStatus,
  searchProjectCode,
  statusBadgeColor,
  suggestCommitMessage,
  type GitStatusResponse,
  type GitStudioTab,
} from '../features/git-studio/gitStudioApi';
import { extractCodeSymbols, findMatchesInLines } from '../features/git-studio/codeOutline';
import { escapeHtml, highlightCodeLine, inferLanguageFromPath } from '../features/git-studio/syntaxHighlight';
import { computeGraphSvgWidth, graphColor, laneX } from '../features/git-studio/GitLogGraphSvg';
import { buildGitProjectPickerSections } from '../features/git-studio/GitProjectPicker';
import {
  appendGitignoreEntry,
  applyTabCloseAction,
  buildCodeSelectionChatPrompt,
  clampSelectionPopoverPosition,
  computeCodeContentMinWidthPx,
  computeGitStatusSignature,
  computeSafeCodeFence,
  computeVisualLineColumns,
  evictInactiveTabPayloads,
  extractPathBasename,
  extractSingleLineSearchQuery,
  formatPathWithLine,
  joinWorkspacePath,
} from '../features/git-studio/gitStudioContextHelpers';
import gitCodeReaderRaw from '../features/git-studio/GitCodeReaderPanel.tsx?raw';
import gitCommitPanelRaw from '../features/git-studio/GitCommitPanel.tsx?raw';
import gitDiffViewerRaw from '../features/git-studio/GitDiffViewer.tsx?raw';
import gitLogPanelRaw from '../features/git-studio/GitLogPanel.tsx?raw';
import gitStudioViewRaw from '../features/git-studio/GitStudioView.tsx?raw';
import globalSearchModalRaw from '../features/git-studio/CodeGlobalSearchModal.tsx?raw';
import selectionPopoverRaw from '../features/git-studio/CodeSelectionPopover.tsx?raw';
import gitStashPopoverRaw from '../features/git-studio/GitStashPopover.tsx?raw';
import inspectorDrawerRaw from '../features/workspace/WorkspaceInspectorDrawer.tsx?raw';
import interactiveDiffRaw from '../features/workspace/InteractiveDiffReviewer.tsx?raw';
import turnChangeSetCardRaw from '../features/workspace/TurnChangeSetCard.tsx?raw';
import {
  boostFilesByFrecency,
  groupMatchesByFile,
  splitByIndices,
  splitMatchSpan,
} from '../features/git-studio/CodeGlobalSearchModal';
import type { ManagedProject } from '../features/projects/projectsStore';

describe('Git Studio navigation and helpers', () => {
  it('routes /git, /code, and /git-studio to git section', () => {
    expect(parseSectionFromPath('/git')).toBe('git');
    expect(parseSectionFromPath('/code')).toBe('git');
    expect(parseSectionFromPath('/git-studio')).toBe('git');
    expect(sectionToPath('git')).toBe('/git');
  });

  it('places git right after projects inside More menu by default', () => {
    const pIdx = DEFAULT_NAV_ORDER.indexOf('projects');
    const gIdx = DEFAULT_NAV_ORDER.indexOf('git');
    expect(pIdx).toBeGreaterThanOrEqual(0);
    expect(gIdx).toBe(pIdx + 1);
    expect(DEFAULT_PINNED_NAV_IDS).not.toContain('git');
    expect(DEFAULT_PINNED_NAV_IDS).not.toContain('projects');
    expect(DEFAULT_PINNED_NAV_IDS).not.toContain('artifacts');
  });

  it('maps change kinds and status colors consistently', () => {
    expect(changeKindShort('modified')).toBe('M');
    expect(changeKindShort('added')).toBe('A');
    expect(changeKindShort('deleted')).toBe('D');
    expect(changeKindShort('renamed')).toBe('R');
    expect(changeKindShort('untracked')).toBe('?');
    expect(statusBadgeColor('A')).toBe('#10b981');
    expect(statusBadgeColor('D')).toBe('#ef4444');
  });

  it('infers languages and escapes unsafe HTML when highlighting', () => {
    expect(inferLanguageFromPath('rust/crates/git-studio/src/lib.rs')).toBe('rust');
    expect(inferLanguageFromPath('apps/web/src/App.tsx')).toBe('typescript');
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    const html = highlightCodeLine('const x = "<img onerror=1>";', 'typescript');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('computes graph lane positions and SVG widths cleanly', () => {
    expect(laneX(0)).toBe(10);
    expect(laneX(2)).toBe(38);
    expect(computeGraphSvgWidth(1)).toBeGreaterThanOrEqual(20);
    expect(computeGraphSvgWidth(4)).toBeGreaterThan(computeGraphSvgWidth(1));
    expect(graphColor(0)).not.toBe(graphColor(1));
    expect(graphColor(8)).toBe(graphColor(0));
  });

  it('sends true/false boolean query strings for file blame and search', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    try {
      await fetchCodeFile('/repo', 'a.rs', true);
      expect(String(fetchSpy.mock.calls[0][0])).toContain('blame=true');
      await fetchCodeFile('/repo', 'a.rs', false);
      expect(String(fetchSpy.mock.calls[1][0])).toContain('blame=false');
      await searchProjectCode('/repo', 'foo', true, 10);
      expect(String(fetchSpy.mock.calls[2][0])).toContain('caseSensitive=true');
      await searchProjectCode('/repo', 'foo', false, 10);
      expect(String(fetchSpy.mock.calls[3][0])).toContain('caseSensitive=false');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('deduplicates and filters GitProjectPicker sections cleanly', () => {
    const mkProj = (id: string, name: string, rootPath: string): ManagedProject => ({
      id,
      name,
      summary: `${name} summary`,
      rootPath,
      kind: 'code',
      appIds: [],
      companionIds: [],
      tasks: [],
      createdAt: 1,
      updatedAt: 1,
      lastActiveAt: 1,
    });
    const res = buildGitProjectPickerSections({
      favorites: [{ path: '/work/mateone', name: 'mateone', pinnedAt: 1 }],
      projects: [
        mkProj('1', 'MateOne', '/work/mateone'),
        mkProj('2', 'Docs Hub', '/work/docs-hub'),
      ],
      recents: [
        { path: '/work/docs-hub', name: 'docs-hub', usedAt: 2 },
        { path: '/tmp/scratch-repo', name: 'scratch-repo', usedAt: 3 },
      ],
    });
    expect(res.pinned.map((x) => x.name)).toEqual(['MateOne']);
    expect(res.projects.map((x) => x.name)).toEqual(['Docs Hub']);
    expect(res.recent.map((x) => x.name)).toEqual(['scratch-repo']);
    expect(res.flat).toHaveLength(3);

    const filtered = buildGitProjectPickerSections({
      favorites: [{ path: '/work/mateone', name: 'mateone', pinnedAt: 1 }],
      projects: [mkProj('2', 'Docs Hub', '/work/docs-hub')],
      recents: [{ path: '/tmp/scratch-repo', name: 'scratch-repo', usedAt: 3 }],
      query: 'SCRATCH',
    });
    expect(filtered.flat.map((x) => x.name)).toEqual(['scratch-repo']);
  });

  it('extracts symbols accurately across Rust, TypeScript, and Markdown', () => {
    const rustSrc = [
      '// fn commented_out()',
      'pub struct StashEntry {',
      '    pub index: usize,',
      '}',
      'pub async fn list_stashes(root: &str) -> Result<()> {',
      '    Ok(())',
      '}',
      'impl StashEntry {}',
    ].join('\n');
    const rs = extractCodeSymbols(rustSrc, 'rust');
    expect(rs.map((s) => `${s.kind}:${s.name}:${s.line}`)).toEqual([
      'struct:StashEntry:2',
      'fn:list_stashes:5',
      'impl:StashEntry:8',
    ]);

    const tsSrc = [
      'import {',
      '  type IgnoredImportedType,',
      '} from "./types";',
      'export type RealAlias = string;',
      'export interface FooProps { a: number }',
      'export const helper = (x: number) => x + 1;',
      'export function renderPanel() {}',
    ].join('\n');
    const ts = extractCodeSymbols(tsSrc, 'typescript');
    expect(ts.map((s) => `${s.kind}:${s.name}:${s.line}`)).toEqual([
      'type:RealAlias:4',
      'interface:FooProps:5',
      'fn:helper:6',
      'fn:renderPanel:7',
    ]);

    const md = extractCodeSymbols('# Title\nbody\n## Section A\n### Sub B', 'markdown');
    expect(md.map((s) => `${s.name}:${s.line}`)).toEqual(['Title:1', 'Section A:3', 'Sub B:4']);
  });

  it('finds in-file matches with optional case sensitivity', () => {
    const lines = ['Foo bar foo', 'baz FOO', 'clean'];
    const ci = findMatchesInLines(lines, 'foo', false);
    expect(ci).toEqual([
      { line: 1, column: 0, length: 3 },
      { line: 1, column: 8, length: 3 },
      { line: 2, column: 4, length: 3 },
    ]);
    const cs = findMatchesInLines(lines, 'FOO', true);
    expect(cs).toEqual([{ line: 2, column: 4, length: 3 }]);
  });

  it('drafts concise conventional commit messages from status', () => {
    const base: GitStatusResponse = {
      rootPath: '/repo',
      isGitRepo: true,
      detached: false,
      ahead: 0,
      behind: 0,
      staged: [],
      unstaged: [],
      untracked: [],
      conflicted: [],
      totalChanges: 0,
    };
    expect(suggestCommitMessage(base)).toBe('');

    const docsStatus: GitStatusResponse = {
      ...base,
      staged: [
        {
          path: 'docs/guide.md',
          kind: 'modified',
          indexStatus: 'M',
          worktreeStatus: ' ',
          staged: true,
          unstaged: false,
          conflicted: false,
          untracked: false,
        },
      ],
      totalChanges: 1,
    };
    expect(suggestCommitMessage(docsStatus)).toBe('docs(docs): update guide.md');

    const multiStatus: GitStatusResponse = {
      ...base,
      unstaged: [
        {
          path: 'apps/web/src/a.tsx',
          kind: 'modified',
          indexStatus: ' ',
          worktreeStatus: 'M',
          staged: false,
          unstaged: true,
          conflicted: false,
          untracked: false,
        },
        {
          path: 'apps/web/src/b.tsx',
          kind: 'modified',
          indexStatus: ' ',
          worktreeStatus: 'M',
          staged: false,
          unstaged: true,
          conflicted: false,
          untracked: false,
        },
        {
          path: 'apps/web/src/c.tsx',
          kind: 'added',
          indexStatus: ' ',
          worktreeStatus: 'A',
          staged: false,
          unstaged: true,
          conflicted: false,
          untracked: false,
        },
      ],
      totalChanges: 3,
    };
    expect(suggestCommitMessage(multiStatus)).toBe('feat(web): update a.tsx, b.tsx (+1 files)');
  });

  it('parses GitHub, GitLab, and Gitee PR URLs and rejects invalid URLs', () => {
    const prTab: GitStudioTab = 'pr';
    expect(prTab).toBe('pr');

    expect(parsePrUrlClient('https://github.com/mateaix/mateone/pull/108')).toEqual({
      provider: 'github',
      host: 'github.com',
      owner: 'mateaix',
      repo: 'mateone',
      number: 108,
      url: 'https://github.com/mateaix/mateone/pull/108',
    });
    expect(parsePrUrlClient('https://gitlab.example.com/team/sub/app/-/merge_requests/15?tab=diffs')).toEqual({
      provider: 'gitlab',
      host: 'gitlab.example.com',
      owner: 'team/sub',
      repo: 'app',
      number: 15,
      url: 'https://gitlab.example.com/team/sub/app/-/merge_requests/15?tab=diffs',
    });
    expect(parsePrUrlClient('https://gitee.com/mateos/mateone/pulls/9')).toEqual({
      provider: 'gitee',
      host: 'gitee.com',
      owner: 'mateos',
      repo: 'mateone',
      number: 9,
      url: 'https://gitee.com/mateos/mateone/pulls/9',
    });
    expect(parsePrUrlClient('https://github.com/mateaix/mateone/issues/12')).toBeNull();
    expect(parsePrUrlClient('https://github.com/../evil/pull/1')).toBeNull();
    expect(parsePrUrlClient('not-a-url')).toBeNull();
  });

  it('infers file paths from fenced code block info strings and leading comments', () => {
    expect(inferCodeBlockFilePath('tsx:apps/web/src/App.tsx', 'export const x = 1;')).toBe(
      'apps/web/src/App.tsx',
    );
    expect(inferCodeBlockFilePath('ts title="src/utils.ts"', 'export function ok() {}')).toBe(
      'src/utils.ts',
    );
    expect(inferCodeBlockFilePath('rust', '// rust/crates/git-studio/src/pr.rs\npub fn hi() {}')).toBe(
      'rust/crates/git-studio/src/pr.rs',
    );
    expect(inferCodeBlockFilePath('python', '# scripts/sync.py\nprint("ok")')).toBe(
      'scripts/sync.py',
    );
    expect(inferCodeBlockFilePath('css', '/* styles/theme.css */\nbody {}')).toBe('styles/theme.css');
    expect(inferCodeBlockFilePath('ts', '// plain comment\nconst a = 1;')).toBeNull();
    expect(inferCodeBlockFilePath('ts', '// ../escape.ts\nconst a = 1;')).toBeNull();
  });

  it('sends bounded query params for branches and files-index APIs', async () => {
    const urls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ localBranches: [], remoteBranches: [], tags: [], files: [], truncated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', mockFetch);
    try {
      await fetchGitBranches('/repo/orca', { localOnly: true });
      await fetchGitBranches('/repo/orca', { limit: 40 });
      await fetchProjectFileIndex('/repo/orca', { q: 'App', limit: 60 });

      expect(urls[0]).toContain('/v1/git-studio/branches?');
      expect(urls[0]).toContain('localOnly=true');
      expect(urls[1]).toContain('limit=40');
      expect(urls[2]).toContain('/v1/git-studio/files-index?');
      expect(urls[2]).toContain('q=App');
      expect(urls[2]).toContain('limit=60');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('skips symbol outline extraction for non-code data and lock formats', () => {
    expect(extractCodeSymbols('packages:\n  foo:\n    version: 1.0.0\n', 'yaml')).toEqual([]);
    expect(extractCodeSymbols('{"name":"demo","version":"1.0.0"}', 'json')).toEqual([]);
    expect(extractCodeSymbols('function hello() {}', 'typescript').length).toBeGreaterThan(0);
  });

  it('handles all multi-tab close modes and active-tab fallback cleanly', () => {
    const tabs = [{ path: 'a.ts' }, { path: 'b.ts' }, { path: 'c.ts' }, { path: 'd.ts' }];

    // Close active tab -> falls back to neighbor
    expect(applyTabCloseAction(tabs, 'b.ts', 'b.ts', 'close')).toEqual({
      tabs: [{ path: 'a.ts' }, { path: 'c.ts' }, { path: 'd.ts' }],
      activePath: 'c.ts',
    });
    // Close last active tab -> falls back to previous
    expect(applyTabCloseAction(tabs, 'd.ts', 'd.ts', 'close')).toEqual({
      tabs: [{ path: 'a.ts' }, { path: 'b.ts' }, { path: 'c.ts' }],
      activePath: 'c.ts',
    });
    // Close inactive tab -> keeps current active tab
    expect(applyTabCloseAction(tabs, 'a.ts', 'c.ts', 'close')).toEqual({
      tabs: [{ path: 'a.ts' }, { path: 'b.ts' }, { path: 'd.ts' }],
      activePath: 'a.ts',
    });
    // Close others
    expect(applyTabCloseAction(tabs, 'a.ts', 'b.ts', 'others')).toEqual({
      tabs: [{ path: 'b.ts' }],
      activePath: 'b.ts',
    });
    // Close left (active was on the left -> switches to target)
    expect(applyTabCloseAction(tabs, 'a.ts', 'c.ts', 'left')).toEqual({
      tabs: [{ path: 'c.ts' }, { path: 'd.ts' }],
      activePath: 'c.ts',
    });
    // Close left (active remains visible -> keeps active)
    expect(applyTabCloseAction(tabs, 'd.ts', 'b.ts', 'left')).toEqual({
      tabs: [{ path: 'b.ts' }, { path: 'c.ts' }, { path: 'd.ts' }],
      activePath: 'd.ts',
    });
    // Close right (active was on the right -> switches to target)
    expect(applyTabCloseAction(tabs, 'd.ts', 'b.ts', 'right')).toEqual({
      tabs: [{ path: 'a.ts' }, { path: 'b.ts' }],
      activePath: 'b.ts',
    });
    // Close all
    expect(applyTabCloseAction(tabs, 'b.ts', 'b.ts', 'all')).toEqual({
      tabs: [],
      activePath: null,
    });
    // Missing target -> no-op
    expect(applyTabCloseAction(tabs, 'a.ts', 'missing.ts', 'others')).toEqual({
      tabs,
      activePath: 'a.ts',
    });
  });

  it('joins workspace paths cleanly across POSIX and Windows roots', () => {
    expect(joinWorkspacePath('/Users/demo/repo/', 'src/main.rs')).toBe('/Users/demo/repo/src/main.rs');
    expect(joinWorkspacePath('/Users/demo/repo', '/docs/a.md')).toBe('/Users/demo/repo/docs/a.md');
    expect(joinWorkspacePath('C:\\work\\repo\\', 'src/index.ts')).toBe('C:\\work\\repo\\src\\index.ts');
  });

  it('appends .gitignore entries with deduplication and line-ending preservation', () => {
    expect(appendGitignoreEntry('', './tmp/debug.log')).toEqual({
      content: 'tmp/debug.log\n',
      added: true,
      entry: 'tmp/debug.log',
    });
    expect(appendGitignoreEntry('node_modules\ndist', 'build/out.js')).toEqual({
      content: 'node_modules\ndist\nbuild/out.js\n',
      added: true,
      entry: 'build/out.js',
    });
    expect(appendGitignoreEntry('node_modules\n/tmp/a.log\n', 'tmp/a.log')).toEqual({
      content: 'node_modules\n/tmp/a.log\n',
      added: false,
      entry: 'tmp/a.log',
    });
    expect(appendGitignoreEntry('node_modules\r\ndist\r\n', 'out\\a.txt')).toEqual({
      content: 'node_modules\r\ndist\r\nout/a.txt\r\n',
      added: true,
      entry: 'out/a.txt',
    });
  });

  it('wires UiContextMenu and confirmation modal into code reader tabs and pending commit rows', () => {
    expect(gitCodeReaderRaw).toContain('UiContextMenu');
    expect(gitCodeReaderRaw).toContain('code-tab-context-menu');
    expect(gitCodeReaderRaw).toContain('select-none');
    expect(gitCodeReaderRaw).toContain('onAuxClick');

    expect(gitCommitPanelRaw).toContain('UiContextMenu');
    expect(gitCommitPanelRaw).toContain('commit-row-context-menu');
    expect(gitCommitPanelRaw).toContain('commit-confirm-action-btn');
    expect(gitCommitPanelRaw).toContain('handleAddToGitignore');
    expect(gitCommitPanelRaw).toContain('Trash2');
  });

  it('evicts oldest inactive code tab payloads while preserving active, dirty, and virtual tabs', () => {
    const tabs = [
      { path: 'a.ts', data: { c: 'a' }, blame: [{ line: 1 }], dirty: false, lastAccessedAt: 1 },
      { path: 'b.ts', data: { c: 'b' }, blame: [{ line: 1 }], dirty: false, lastAccessedAt: 2 },
      { path: 'c.ts', data: { c: 'c' }, blame: null, dirty: true, lastAccessedAt: 0 },
      { path: 'v.ts', data: { c: 'v' }, blame: null, dirty: false, isVirtual: true, lastAccessedAt: 0 },
      { path: 'd.ts', data: { c: 'd' }, blame: [{ line: 1 }], dirty: false, lastAccessedAt: 3 },
      { path: 'e.ts', data: { c: 'e' }, blame: [{ line: 1 }], dirty: false, lastAccessedAt: 4 },
    ];
    const evicted = evictInactiveTabPayloads(tabs, 'e.ts', 3);
    const byPath = Object.fromEntries(evicted.map((t) => [t.path, t]));
    // Active (e.ts), dirty (c.ts), virtual (v.ts), and 2 most recent inactive (d.ts, b.ts) kept
    expect(byPath['e.ts'].data).not.toBeNull();
    expect(byPath['c.ts'].data).not.toBeNull();
    expect(byPath['v.ts'].data).not.toBeNull();
    expect(byPath['d.ts'].data).not.toBeNull();
    expect(byPath['b.ts'].data).not.toBeNull();
    // Oldest inactive (a.ts) evicted
    expect(byPath['a.ts'].data).toBeNull();
    expect(byPath['a.ts'].blame).toBeNull();
  });

  it('computes deterministic git status signatures and wires auto-refresh across panels', () => {
    const base: GitStatusResponse = {
      rootPath: '/repo',
      isGitRepo: true,
      repoRoot: '/repo',
      branch: 'main',
      headOid: 'abc12345',
      detached: false,
      ahead: 0,
      behind: 0,
      staged: [],
      unstaged: [{ path: 'a.ts', kind: 'modified', indexStatus: ' ', worktreeStatus: 'M', staged: false, unstaged: true, conflicted: false, untracked: false }],
      untracked: [],
      conflicted: [],
      totalChanges: 1,
    };
    const sig1 = computeGitStatusSignature(base);
    expect(computeGitStatusSignature(null)).toBe('');
    expect(computeGitStatusSignature({ ...base })).toBe(sig1);
    expect(computeGitStatusSignature({ ...base, headOid: 'def67890' })).not.toBe(sig1);
    expect(computeGitStatusSignature({ ...base, branch: 'feat/x' })).not.toBe(sig1);
    expect(computeGitStatusSignature({ ...base, ahead: 1 })).not.toBe(sig1);
    expect(computeGitStatusSignature({ ...base, unstaged: [], totalChanges: 0 })).not.toBe(sig1);

    expect(gitStudioViewRaw).toContain('refreshRevision');
    expect(gitStudioViewRaw).toContain('visibilitychange');
    expect(gitStudioViewRaw).toContain('mateone:git-studio-refresh');
    expect(gitStudioViewRaw).toContain('onRepoMutated={forceRefreshAll}');
    expect(gitLogPanelRaw).toContain('lastSyncedRevRef');
    expect(gitCodeReaderRaw).toContain('onRepoMutated');
  });

  it('extracts path basenames and formats path:line references accurately', () => {
    expect(extractPathBasename('src/features/App.tsx')).toBe('App.tsx');
    expect(extractPathBasename('apps/web/src/')).toBe('src');
    expect(extractPathBasename('C:\\work\\repo\\main.rs')).toBe('main.rs');
    expect(extractPathBasename('README.md')).toBe('README.md');
    expect(extractPathBasename('   ')).toBe('');

    expect(formatPathWithLine('src/main.rs', 42)).toBe('src/main.rs:42');
    expect(formatPathWithLine('src/main.rs', 10, 25)).toBe('src/main.rs:10-25');
    expect(formatPathWithLine('src/main.rs', 10, 10)).toBe('src/main.rs:10');
    expect(formatPathWithLine('src/main.rs', 0)).toBe('src/main.rs');
    expect(formatPathWithLine('src/main.rs', null)).toBe('src/main.rs');
    expect(formatPathWithLine('C:\\work\\repo\\main.rs', 7, 9)).toBe('C:\\work\\repo\\main.rs:7-9');
  });

  it('wires context menus across code reader tree, tabs, and code body without --mo-bg-app', () => {
    expect(gitCodeReaderRaw).toContain('code-tree-context-menu');
    expect(gitCodeReaderRaw).toContain('code-body-context-menu');
    expect(gitCodeReaderRaw).toContain('code-tree-ctx-copy-rel');
    expect(gitCodeReaderRaw).toContain('code-tree-ctx-copy-abs');
    expect(gitCodeReaderRaw).toContain('code-body-ctx-copy-rel-line');
    expect(gitCodeReaderRaw).toContain('openPathInEditor');
    expect(gitCodeReaderRaw).toContain('revealPathInFileManager');
    expect(gitCodeReaderRaw).not.toContain('--mo-bg-app');
  });

  it('supports IDEA-grade global search helpers, grouping, highlighting, and frecency boosting', () => {
    expect(splitByIndices('GitCodeReader', [0, 3, 7])).toEqual([
      { text: 'G', match: true },
      { text: 'it', match: false },
      { text: 'C', match: true },
      { text: 'ode', match: false },
      { text: 'R', match: true },
      { text: 'eader', match: false },
    ]);

    expect(splitMatchSpan('const foo = 1;', 7, 3)).toEqual([
      { text: 'const ', match: false },
      { text: 'foo', match: true },
      { text: ' = 1;', match: false },
    ]);

    const grouped = groupMatchesByFile([
      { path: 'a.ts', line: 1, column: 1, preview: 'x' },
      { path: 'b.ts', line: 5, column: 2, preview: 'y' },
      { path: 'a.ts', line: 9, column: 3, preview: 'z' },
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].path).toBe('a.ts');
    expect(grouped[0].items).toHaveLength(2);

    const boosted = boostFilesByFrecency(
      [
        { path: 'old.ts', score: 100 },
        { path: 'recent.ts', score: 50 },
      ],
      ['recent.ts'],
    );
    expect(boosted[0].path).toBe('recent.ts');

    expect(gitCodeReaderRaw).toContain('CodeGlobalSearchModal');
    expect(gitCodeReaderRaw).toContain('lastShiftTapRef');
    expect(gitCodeReaderRaw).toContain('reader-open-global-search-btn');
    expect(globalSearchModalRaw).toContain('code-global-search-modal');
    expect(globalSearchModalRaw).toContain('global-search-preview');
    expect(globalSearchModalRaw).not.toContain('--mo-bg-app');
    expect(gitCodeReaderRaw).not.toContain('--mo-bg-app');
  });

  it('computes visual line widths and enables horizontal scrolling in diff viewer and code reader', () => {
    expect(computeVisualLineColumns('')).toBe(0);
    expect(computeVisualLineColumns('abc')).toBe(3);
    expect(computeVisualLineColumns('\tab')).toBe(6);
    expect(computeVisualLineColumns('a\tb')).toBe(5);
    expect(computeVisualLineColumns('中文ab')).toBe(6);

    expect(
      computeCodeContentMinWidthPx([], {
        charWidthPx: 7.2,
        gutterWidthPx: 100,
        paddingPx: 48,
      }),
    ).toBe(148);

    expect(
      computeCodeContentMinWidthPx(['short', 'x'.repeat(100), '中文测试'], {
        charWidthPx: 7.2,
        gutterWidthPx: 100,
        paddingPx: 56,
      }),
    ).toBe(Math.ceil(100 * 7.2 + 100 + 56));

    expect(
      computeCodeContentMinWidthPx(['a'.repeat(10000)], {
        charWidthPx: 7.4,
        gutterWidthPx: 48,
        paddingPx: 56,
        maxWidthPx: 24000,
      }),
    ).toBe(24000);

    expect(
      computeCodeContentMinWidthPx(['中文长行'], {
        charWidthPx: 7.2,
        gutterWidthPx: 0,
        paddingPx: 40,
      }),
    ).toBe(Math.ceil(8 * 7.2 + 40));

    expect(gitDiffViewerRaw).not.toMatch(/overflow-x-hidden[^\n]*whitespace-pre/);
    expect(gitDiffViewerRaw).not.toMatch(/whitespace-pre[^\n]*overflow-x-hidden/);
    expect(gitDiffViewerRaw).toContain('diff-split-hscroll-bar');
    expect(gitDiffViewerRaw).toContain('diff-split-hscroll-left');
    expect(gitDiffViewerRaw).toContain('diff-split-hscroll-right');
    expect(gitDiffViewerRaw).toContain('mo-code-hscroll');
    expect(gitDiffViewerRaw).not.toContain('--mo-bg-app');

    expect(gitCodeReaderRaw).toContain('codeContentMinWidthPx');
    expect(gitCodeReaderRaw).toContain('mo-code-hscroll');
    expect(gitCodeReaderRaw).toContain('wrap="off"');
  });

  it('builds safe code-selection AI prompts, search queries, and popover geometry', () => {
    expect(computeSafeCodeFence('const x = 1;')).toBe('```');
    expect(computeSafeCodeFence('example ```nested``` block')).toBe('````');

    expect(extractSingleLineSearchQuery('  handleRunSql  ')).toBe('handleRunSql');
    expect(extractSingleLineSearchQuery('line1\nline2')).toBeNull();
    expect(extractSingleLineSearchQuery('a'.repeat(81))).toBeNull();
    expect(extractSingleLineSearchQuery('   ')).toBeNull();

    const above = clampSelectionPopoverPosition({
      selTop: 220,
      selBottom: 244,
      selCenterX: 300,
      paneWidth: 800,
      paneHeight: 600,
      popoverWidth: 360,
      popoverHeight: 36,
    });
    expect(above.placement).toBe('above');
    expect(above.top).toBe(174);
    expect(above.left).toBe(120);

    const below = clampSelectionPopoverPosition({
      selTop: 60,
      selBottom: 84,
      selCenterX: 790,
      paneWidth: 800,
      paneHeight: 600,
      popoverWidth: 360,
      popoverHeight: 36,
    });
    expect(below.placement).toBe('below');
    expect(below.top).toBe(94);
    expect(below.left).toBe(428);

    const zhPrompt = buildCodeSelectionChatPrompt({
      relPath: 'apps/web/src/App.tsx',
      absPath: '/repo/apps/web/src/App.tsx',
      startLine: 12,
      endLine: 20,
      snippet: 'const md = "```ts\\nx\\n```";',
      language: 'tsx',
      action: 'review',
      locale: 'zh',
    });
    expect(zhPrompt).toContain('apps/web/src/App.tsx:12-20');
    expect(zhPrompt).toContain('/repo/apps/web/src/App.tsx');
    expect(zhPrompt).toContain('````tsx');
    expect(zhPrompt).toContain('Bug');

    const customEnPrompt = buildCodeSelectionChatPrompt({
      relPath: 'src/lib.rs',
      startLine: 5,
      endLine: 5,
      snippet: 'fn f() {}',
      language: 'rust',
      action: 'custom',
      customQuestion: 'Is this lock-free?',
      locale: 'en',
    });
    expect(customEnPrompt).toContain('Is this lock-free?');
    expect(customEnPrompt).toContain('src/lib.rs:5');

    expect(gitCodeReaderRaw).toContain('CodeSelectionPopover');
    expect(gitCodeReaderRaw).toContain('data-code-line={ln}');
    expect(gitCodeReaderRaw).toContain('handleCodeTextSelection');
    expect(selectionPopoverRaw).toContain('code-selection-popover');
    expect(selectionPopoverRaw).toContain('selection-action-explain');
    expect(selectionPopoverRaw).toContain('selection-action-review');
    expect(selectionPopoverRaw).toContain('selection-action-optimize');
    expect(selectionPopoverRaw).toContain('selection-action-custom');
    expect(selectionPopoverRaw).toContain('selection-action-search');
    expect(selectionPopoverRaw).toContain('code-selection-ask-form');
    expect(selectionPopoverRaw).not.toContain('--mo-bg-app');
  });

  it('keeps change-set diff drawer compact and deduplicates Git Studio status prefetches', async () => {
    expect(inspectorDrawerRaw).toContain('worktrees-expand-toggle');
    expect(inspectorDrawerRaw).toContain('worktrees.length > 4');
    expect(inspectorDrawerRaw).toContain('worktrees.length > 8');

    expect(interactiveDiffRaw).toContain('INITIAL_VISIBLE_LINES');
    expect(interactiveDiffRaw).toContain('diff-show-more-lines');
    expect(interactiveDiffRaw).toContain('splitRowsByFile');

    expect(gitCommitPanelRaw).toContain('preferredFilePath');
    expect(gitCommitPanelRaw).toContain('appliedPreferredFileRef');
    expect(gitStudioViewRaw).toContain('preferredFilePath={focusFilePath}');

    expect(turnChangeSetCardRaw).toContain('prefetchGitStatus');
    expect(turnChangeSetCardRaw).toContain("import('../git-studio/GitStudioView')");
    expect(gitStashPopoverRaw).toContain('1500');

    invalidateGitStatusCache();
    const origFetch = globalThis.fetch;
    let calls = 0;
    let resolveFetch!: (res: Response) => void;
    globalThis.fetch = vi.fn(() => {
      calls += 1;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    }) as typeof fetch;

    try {
      const p1 = fetchGitStatus('/tmp/perf-dedup-repo');
      prefetchGitStatus('/tmp/perf-dedup-repo');
      const p2 = fetchGitStatus('/tmp/perf-dedup-repo');
      expect(calls).toBe(1);
      resolveFetch(
        new Response(
          JSON.stringify({
            rootPath: '/tmp/perf-dedup-repo',
            isGitRepo: true,
            branch: 'main',
            detached: false,
            ahead: 0,
            behind: 0,
            staged: [],
            unstaged: [],
            untracked: [],
            conflicted: [],
            totalChanges: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1.branch).toBe('main');
      expect(r2.branch).toBe('main');
      // Subsequent call within TTL hits cache without refetching
      const r3 = await fetchGitStatus('/tmp/perf-dedup-repo');
      expect(r3.branch).toBe('main');
      expect(calls).toBe(1);
    } finally {
      invalidateGitStatusCache();
      globalThis.fetch = origFetch;
    }
  });
});
