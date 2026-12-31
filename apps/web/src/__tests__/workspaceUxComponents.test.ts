import { describe, expect, it } from 'vitest';
import {
  buildPastedTextChip,
  countPasteLines,
  isLongPasteText,
  LONG_PASTE_CHAR_THRESHOLD,
  LONG_PASTE_LINE_THRESHOLD,
  LONG_PASTE_MAX_CHARS,
  serializePastedTextTag,
} from '../features/workspace/composerLongPaste';
import { resolveAttachedContextPure } from '../features/workspace/workspaceRouting';
import { parseUserDisplayParts } from '../features/workspace/workspaceTypes';
import {
  estimateVisualLines,
  shouldCollapseUserMessage,
  USER_MESSAGE_COLLAPSE_LINE_THRESHOLD,
} from '../features/workspace/CollapsibleUserMessage';
import { findTextOffsetsInString } from '../features/workspace/chatFindInPage';
import {
  filterShortcutDefinitions,
  SHORTCUT_DEFINITIONS,
} from '../components/ShortcutCheatSheetModal';

describe('composerLongPaste', () => {
  it('counts lines accurately', () => {
    expect(countPasteLines('')).toBe(0);
    expect(countPasteLines('single line')).toBe(1);
    expect(countPasteLines('a\nb\nc')).toBe(3);
  });

  it('detects long paste thresholds cleanly', () => {
    const shortText = Array.from({ length: LONG_PASTE_LINE_THRESHOLD - 1 }, (_, i) => `line ${i}`).join('\n');
    expect(isLongPasteText(shortText)).toBe(false);

    const exactLineThreshold = Array.from({ length: LONG_PASTE_LINE_THRESHOLD }, (_, i) => `line ${i}`).join('\n');
    expect(isLongPasteText(exactLineThreshold)).toBe(true);

    expect(isLongPasteText('x'.repeat(LONG_PASTE_CHAR_THRESHOLD))).toBe(true);
    expect(isLongPasteText('x'.repeat(LONG_PASTE_CHAR_THRESHOLD - 1))).toBe(false);
    expect(isLongPasteText('x'.repeat(LONG_PASTE_MAX_CHARS + 1))).toBe(false);
  });

  it('builds and serializes pasted-text chips', async () => {
    const text = 'line1\nline2\nline3';
    const chip = buildPastedTextChip(text, 1);
    expect(chip.type).toBe('pasted-text');
    expect(chip.label).toBe('Pasted text #2');
    expect(chip.lineCount).toBe(3);
    expect(chip.sizeBytes).toBe(text.length);

    const tag = serializePastedTextTag({ ...chip, label: 'Log "A"' });
    expect(tag).toContain('label="Log &quot;A&quot;"');
    expect(tag).toContain('lines="3"');

    const resolved = await resolveAttachedContextPure('/tmp/repo', [chip]);
    expect(resolved).toContain('<pasted-text label="Pasted text #2" lines="3">');
    expect(resolved).toContain(text);
  });
});

describe('parseUserDisplayParts with pasted-text', () => {
  it('extracts pasted-text attachments without leaking raw tags into bodyText', () => {
    const raw = `<pasted-text label="Pasted text #1" lines="25">\n${'row\n'.repeat(24)}row\n</pasted-text>\n\nPlease summarize this.`;
    const parsed = parseUserDisplayParts(raw);
    expect(parsed.bodyText).toBe('Please summarize this.');
    expect(parsed.attachments).toHaveLength(1);
    expect(parsed.attachments[0].kind).toBe('pasted-text');
    expect(parsed.attachments[0].label).toBe('Pasted text #1');
    expect(parsed.attachments[0].lineCount).toBe(25);
    expect(parsed.attachments[0].content).toContain('row');
  });

  it('keeps bodyText empty when only a pasted-text chip was sent', () => {
    const raw = `<pasted-text label="Stack &quot;1&quot;" lines="2">\nerr1\nerr2\n</pasted-text>`;
    const parsed = parseUserDisplayParts(raw);
    expect(parsed.bodyText).toBe('');
    expect(parsed.attachments[0].label).toBe('Stack "1"');
    expect(parsed.attachments[0].content).toBe('err1\nerr2');
  });

  it('extracts attached-file name, path, content and handles attachment-only messages', () => {
    const raw = `<attached-file name="对抗性-Review-结论.md" path="/Users/mate/Desktop/对抗性-Review-结论.md">\n# 结论\n</attached-file>\n\n这个是啥`;
    const parsed = parseUserDisplayParts(raw);
    expect(parsed.bodyText).toBe('这个是啥');
    expect(parsed.attachments).toHaveLength(1);
    expect(parsed.attachments[0]).toEqual({
      kind: 'attached-file',
      label: '对抗性-Review-结论.md',
      path: '/Users/mate/Desktop/对抗性-Review-结论.md',
      content: '# 结论',
      lineCount: undefined,
    });

    const onlyAtt = parseUserDisplayParts(
      `<attached-file name="对抗性-Review-结论.md">\n# 结论\n</attached-file>`,
    );
    expect(onlyAtt.bodyText).toBe('');
    expect(onlyAtt.attachments[0].kind).toBe('attached-file');
    expect(onlyAtt.attachments[0].path).toBeUndefined();
  });
});

describe('CollapsibleUserMessage helpers', () => {
  it('estimates CJK wide lines and enforces threshold', () => {
    expect(estimateVisualLines('')).toBe(0);
    expect(estimateVisualLines('hello')).toBe(1);
    const shortMsg = Array.from({ length: USER_MESSAGE_COLLAPSE_LINE_THRESHOLD }, () => 'ok').join('\n');
    expect(shouldCollapseUserMessage(shortMsg)).toBe(false);
    const longMsg = Array.from({ length: USER_MESSAGE_COLLAPSE_LINE_THRESHOLD + 1 }, () => 'ok').join('\n');
    expect(shouldCollapseUserMessage(longMsg)).toBe(true);
    // 30 CJK chars = 60 width units -> 2 visual lines at default 56 width
    expect(estimateVisualLines('中'.repeat(30))).toBe(2);
  });
});

describe('chatFindInPage helpers', () => {
  it('finds non-overlapping case-insensitive matches', () => {
    expect(findTextOffsetsInString('Hello world', '')).toEqual([]);
    expect(findTextOffsetsInString('Alpha beta ALPHA gamma alpha', 'alpha')).toEqual([
      [0, 5],
      [11, 16],
      [23, 28],
    ]);
    expect(findTextOffsetsInString('aaaa', 'aa')).toEqual([
      [0, 2],
      [2, 4],
    ]);
  });
});

describe('ShortcutCheatSheetModal helpers', () => {
  it('filters shortcuts by label and keycaps', () => {
    const labels: Record<string, string> = {
      'shortcuts.item.commandPalette': 'Open Command Palette',
      'shortcuts.item.findInChat': 'Find in Conversation',
      'shortcuts.item.toggleInspector': 'Toggle Inspector Drawer',
    };
    const all = filterShortcutDefinitions('', SHORTCUT_DEFINITIONS, (d) => labels[d.labelKey] ?? d.id, true);
    expect(all.length).toBe(SHORTCUT_DEFINITIONS.length);

    const byLabel = filterShortcutDefinitions('inspector', SHORTCUT_DEFINITIONS, (d) => labels[d.labelKey] ?? d.id, true);
    expect(byLabel.map((d) => d.id)).toEqual(['toggle-inspector']);

    const byKey = filterShortcutDefinitions('⌘', SHORTCUT_DEFINITIONS, (d) => labels[d.labelKey] ?? d.id, true);
    expect(byKey.some((d) => d.id === 'cmd-palette')).toBe(true);
    expect(byKey.some((d) => d.id === 'find-in-chat')).toBe(true);
  });
});
