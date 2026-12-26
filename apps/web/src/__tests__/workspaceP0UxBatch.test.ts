import { describe, expect, it } from 'vitest';
import {
  normalizeWorkspaceRelativePath,
  parseLocalFileReference,
  resolveAbsolutePath,
} from '../lib/localPathLinks';
import { detectPastedPathOrSessionLink } from '../features/workspace/composerPathPaste';
import {
  pushPromptHistory,
  stepPromptHistory,
} from '../features/workspace/useComposerPromptHistory';
import {
  classifyToolCategory,
  formatToolPayloadForDisplay,
  summarizeToolWorkGroups,
} from '../features/workspace/workGroupSummary';
import {
  appendThinkingChunk,
  clearSessionInterrupted,
  isSessionInterrupted,
  markSessionInterrupted,
} from '../features/workspace/useStreamBuffer';
import { formatThinkingDisplayText } from '../components/RichAnswerCard';

describe('localPathLinks', () => {
  it('parses relative, absolute, file://, and line/col references', () => {
    expect(parseLocalFileReference('src/app.ts:42')).toEqual({
      raw: 'src/app.ts:42',
      path: 'src/app.ts',
      line: 42,
      col: undefined,
      displayLabel: 'src/app.ts:42',
    });
    expect(parseLocalFileReference('file:///Users/dev/repo/lib.rs#L12')).toEqual({
      raw: 'file:///Users/dev/repo/lib.rs#L12',
      path: '/Users/dev/repo/lib.rs',
      line: 12,
      col: undefined,
      displayLabel: '/Users/dev/repo/lib.rs:12',
    });
    expect(parseLocalFileReference('Cargo.toml:23:4')?.line).toBe(23);
    expect(parseLocalFileReference('Dockerfile')?.path).toBe('Dockerfile');
    expect(
      parseLocalFileReference('/Users/mate/MateOneProjects/Yuanmingyuan3D/renders/01_aerial_overview.png')?.path,
    ).toBe('/Users/mate/MateOneProjects/Yuanmingyuan3D/renders/01_aerial_overview.png');
    expect(parseLocalFileReference('exports/yuanmingyuan.glb')?.path).toBe('exports/yuanmingyuan.glb');
    expect(parseLocalFileReference('scene/yuanmingyuan.blend')?.path).toBe('scene/yuanmingyuan.blend');
    expect(parseLocalFileReference('docs/spec.pdf')?.path).toBe('docs/spec.pdf');
  });

  it('normalizes glued bold headings inside thinking output', () => {
    expect(appendThinkingChunk('**Step A**', '**Step B**')).toBe('**Step A**\n\n**Step B**');
    expect(formatThinkingDisplayText('**Adding backdrop****Fixing post overlaps**')).toBe(
      '• Adding backdrop\n\n• Fixing post overlaps',
    );
  });

  it('rejects URLs, IPs, semver, flags, and plain identifiers', () => {
    expect(parseLocalFileReference('https://example.com/a.ts')).toBeNull();
    expect(parseLocalFileReference('127.0.0.1:8082')).toBeNull();
    expect(parseLocalFileReference('localhost:5173')).toBeNull();
    expect(parseLocalFileReference('0.2.0')).toBeNull();
    expect(parseLocalFileReference('--flag.ts')).toBeNull();
    expect(parseLocalFileReference('useState')).toBeNull();
    expect(parseLocalFileReference('foo bar.ts')).toBeNull();
  });

  it('normalizes relative and absolute paths against workspaceRoot', () => {
    expect(normalizeWorkspaceRelativePath('/repo/apps/web/a.ts', '/repo')).toBe('apps/web/a.ts');
    expect(normalizeWorkspaceRelativePath('./apps/web/a.ts', '/repo')).toBe('apps/web/a.ts');
    expect(resolveAbsolutePath('apps/web/a.ts', '/repo')).toBe('/repo/apps/web/a.ts');
    expect(resolveAbsolutePath('/other/b.ts', '/repo')).toBe('/other/b.ts');
  });
});

describe('composerPathPaste', () => {
  it('detects workspace files (including quoted) and session links', () => {
    expect(detectPastedPathOrSessionLink('"/repo/src/main.rs"', '/repo')).toEqual({
      kind: 'file',
      relPath: 'src/main.rs',
      absPath: '/repo/src/main.rs',
      label: 'src/main.rs',
    });
    expect(detectPastedPathOrSessionLink('/outside/secret.env', '/repo')).toBeNull();
    expect(detectPastedPathOrSessionLink('src/a.ts\nsrc/b.ts', '/repo')).toBeNull();
    expect(
      detectPastedPathOrSessionLink('http://localhost:5173/chat?session=abc-123', '/repo'),
    ).toEqual({
      kind: 'session-link',
      sessionId: 'abc-123',
      url: 'http://localhost:5173/chat?session=abc-123',
    });
    expect(detectPastedPathOrSessionLink('mateone://session/xyz_9', '/repo')).toEqual({
      kind: 'session-link',
      sessionId: 'xyz_9',
      url: 'mateone://session/xyz_9',
    });
  });
});

describe('useComposerPromptHistory pure helpers', () => {
  it('deduplicates consecutive pushes and caps max length', () => {
    let entries: string[] = [];
    entries = pushPromptHistory(entries, '  ');
    entries = pushPromptHistory(entries, 'first', 3);
    entries = pushPromptHistory(entries, 'first', 3);
    entries = pushPromptHistory(entries, 'second', 3);
    entries = pushPromptHistory(entries, 'third', 3);
    entries = pushPromptHistory(entries, 'fourth', 3);
    expect(entries).toEqual(['second', 'third', 'fourth']);
  });

  it('steps up/down and restores saved draft', () => {
    const entries = ['one', 'two'];
    const s1 = stepPromptHistory({ entries, index: -1, savedDraft: '' }, 'up', 'wip');
    expect(s1).toEqual({ nextIndex: 1, nextDraft: 'two', nextSavedDraft: 'wip', changed: true });

    const s2 = stepPromptHistory(
      { entries, index: s1.nextIndex, savedDraft: s1.nextSavedDraft },
      'up',
      s1.nextDraft,
    );
    expect(s2).toEqual({ nextIndex: 0, nextDraft: 'one', nextSavedDraft: 'wip', changed: true });

    const s3 = stepPromptHistory(
      { entries, index: s2.nextIndex, savedDraft: s2.nextSavedDraft },
      'down',
      s2.nextDraft,
    );
    expect(s3.nextDraft).toBe('two');

    const s4 = stepPromptHistory(
      { entries, index: s3.nextIndex, savedDraft: s3.nextSavedDraft },
      'down',
      s3.nextDraft,
    );
    expect(s4).toEqual({ nextIndex: -1, nextDraft: 'wip', nextSavedDraft: '', changed: true });
  });
});

describe('workGroupSummary', () => {
  it('classifies tools and builds phase breakdown', () => {
    expect(classifyToolCategory('read_file')).toBe('explore');
    expect(classifyToolCategory('grep_search')).toBe('search');
    expect(classifyToolCategory('edit_file')).toBe('edit');
    expect(classifyToolCategory('run_command')).toBe('command');
    expect(classifyToolCategory('custom_mcp')).toBe('other');

    const summary = summarizeToolWorkGroups([
      { name: 'read_file', status: 'done' },
      { name: 'read_file', status: 'done' },
      { name: 'run_command', status: 'error' },
    ]);
    expect(summary.total).toBe(3);
    expect(summary.failed).toBe(1);
    expect(summary.breakdown).toEqual([
      { category: 'explore', count: 2 },
      { category: 'command', count: 1 },
    ]);
  });

  it('pretty-prints JSON payloads and preserves plain text', () => {
    const jsonOut = formatToolPayloadForDisplay('{"a":1,"b":2}');
    expect(jsonOut.isJson).toBe(true);
    expect(jsonOut.text).toContain('\n  "a": 1');
    const plain = formatToolPayloadForDisplay('hello stdout');
    expect(plain.isJson).toBe(false);
    expect(plain.text).toBe('hello stdout');
  });
});

describe('useStreamBuffer interrupted state', () => {
  it('marks, queries, and clears interrupted sessions', () => {
    expect(isSessionInterrupted('sess-p0-test')).toBe(false);
    markSessionInterrupted('sess-p0-test');
    expect(isSessionInterrupted('sess-p0-test')).toBe(true);
    clearSessionInterrupted('sess-p0-test');
    expect(isSessionInterrupted('sess-p0-test')).toBe(false);
  });
});
