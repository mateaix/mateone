import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { transformBreakHtmlNodes, type MdastNodeLike } from '../components/markdownTableBreaks';
import {
  estimateCellTextWidthPx,
  extractTableGridFromChildren,
} from '../components/markdownTableLayout';
import { resolveVoiceComposerKeyAction } from '../features/workspace/useVoiceDictation';
import { buildDiffRepoOptions } from '../features/workspace/diffRepoSwitcher';
import { resolveInspectorCloseStep } from '../features/workspace/useWorkspaceShortcuts';
import { resolveSshTabCloseOnModW } from '../features/ssh/sshTabShortcuts';

describe('markdown table <br> handling', () => {
  it('converts <br>, <br/>, <br />, and repeated tags into mdast break nodes while staying XSS-safe', () => {
    const tree: MdastNodeLike = {
      type: 'root',
      children: [
        {
          type: 'table',
          children: [
            {
              type: 'tableRow',
              children: [
                {
                  type: 'tableCell',
                  children: [
                    { type: 'text', value: 'Line A' },
                    { type: 'html', value: '<br/>' },
                    { type: 'text', value: 'Line B' },
                    { type: 'html', value: '<BR /><br>' },
                    { type: 'inlineCode', value: '<br>' },
                    { type: 'html', value: '<script>alert(1)</script>' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    transformBreakHtmlNodes(tree);
    const cellChildren = tree.children?.[0]?.children?.[0]?.children?.[0]?.children ?? [];
    expect(cellChildren.map((n) => n.type)).toEqual([
      'text',
      'break',
      'text',
      'break',
      'break',
      'inlineCode',
      'html',
    ]);
    expect(cellChildren[5]?.value).toBe('<br>');
    expect(cellChildren[6]?.value).toBe('<script>alert(1)</script>');
  });

  it('sizes multi-line <br> table cells by the widest line instead of concatenating all lines', () => {
    const node = createElement(
      'tbody',
      null,
      createElement(
        'tr',
        null,
        createElement('td', null, 'short', createElement('br'), 'mid-length', createElement('br'), 'tiny'),
      ),
    );
    const grid = extractTableGridFromChildren(node);
    expect(grid.rows[0]?.[0]?.text).toBe('short\nmid-length\ntiny');

    const multilineWidth = estimateCellTextWidthPx('short\nmid-length\ntiny');
    const widestSingleLine = estimateCellTextWidthPx('mid-length');
    const concatenatedWidth = estimateCellTextWidthPx('shortmid-lengthtiny');

    expect(multilineWidth).toBe(widestSingleLine);
    expect(multilineWidth).toBeLessThan(concatenatedWidth);
  });
});

describe('resolveVoiceComposerKeyAction', () => {
  it('supports Enter finalize-send and Escape cancel while recording, honoring sendKeyMode and IME', () => {
    expect(
      resolveVoiceComposerKeyAction({ key: 'Enter' }, { recording: true, sendKeyMode: 'enter' }),
    ).toBe('finalize-send');
    expect(
      resolveVoiceComposerKeyAction(
        { key: 'Enter', shiftKey: true },
        { recording: true, sendKeyMode: 'enter' },
      ),
    ).toBe('none');
    expect(
      resolveVoiceComposerKeyAction(
        { key: 'Enter' },
        { recording: true, sendKeyMode: 'mod-enter' },
      ),
    ).toBe('none');
    expect(
      resolveVoiceComposerKeyAction(
        { key: 'Enter', metaKey: true },
        { recording: true, sendKeyMode: 'mod-enter' },
      ),
    ).toBe('finalize-send');
    expect(
      resolveVoiceComposerKeyAction({ key: 'Escape' }, { recording: true, sendKeyMode: 'enter' }),
    ).toBe('cancel-dictation');
    expect(
      resolveVoiceComposerKeyAction(
        { key: 'Enter', isComposing: true },
        { recording: true, sendKeyMode: 'enter' },
      ),
    ).toBe('none');
    expect(
      resolveVoiceComposerKeyAction({ key: 'Enter' }, { recording: false, sendKeyMode: 'enter' }),
    ).toBe('none');
  });
});

describe('buildDiffRepoOptions', () => {
  it('puts workspaceRoot first, includes nested/sibling managed repos and extra dirs, and dedupes', () => {
    const opts = buildDiffRepoOptions({
      workspaceRoot: '/Users/dev/repos/core/',
      extraDirs: ['/Users/dev/repos/core', '/tmp/shared-docs/'],
      managedProjects: [
        { rootPath: '/Users/dev/repos/core', name: 'Core' },
        { rootPath: '/Users/dev/repos/core/packages/sub', name: 'SubPkg' },
        { rootPath: '/Users/dev/repos/web', name: 'Web' },
        { rootPath: '/opt/other/unrelated', name: 'Other' },
      ],
    });
    expect(opts).toEqual([
      { path: '/Users/dev/repos/core', label: 'Core', kind: 'root' },
      { path: '/Users/dev/repos/core/packages/sub', label: 'SubPkg', kind: 'subrepo' },
      { path: '/Users/dev/repos/web', label: 'Web', kind: 'subrepo' },
      { path: '/tmp/shared-docs', label: 'shared-docs', kind: 'extra-dir' },
    ]);
  });
});

describe('staged Cmd+W close helpers', () => {
  it('closes active file or inspected changeset before closing the right inspector drawer', () => {
    expect(
      resolveInspectorCloseStep({
        inspectorTab: 'files',
        hasSelectedFile: true,
        hasInspectedChangeSet: false,
      }),
    ).toBe('close-file');
    expect(
      resolveInspectorCloseStep({
        inspectorTab: 'files',
        hasSelectedFile: false,
        hasInspectedChangeSet: false,
      }),
    ).toBe('close-inspector');
    expect(
      resolveInspectorCloseStep({
        inspectorTab: 'diff',
        hasSelectedFile: true,
        hasInspectedChangeSet: true,
      }),
    ).toBe('clear-changeset');
    expect(
      resolveInspectorCloseStep({
        inspectorTab: 'terminal',
        hasSelectedFile: true,
        hasInspectedChangeSet: true,
      }),
    ).toBe('close-inspector');
  });

  it('closes the focused SSH split pane tab before falling back to the primary tab', () => {
    expect(
      resolveSshTabCloseOnModW({
        activeTermTabId: 't1',
        secondaryTermTabId: 't2',
        focusedPane: 'secondary',
      }),
    ).toBe('t2');
    expect(
      resolveSshTabCloseOnModW({
        activeTermTabId: 't1',
        secondaryTermTabId: 't2',
        focusedPane: 'primary',
      }),
    ).toBe('t1');
    expect(
      resolveSshTabCloseOnModW({
        activeTermTabId: 't1',
        secondaryTermTabId: null,
        focusedPane: 'secondary',
      }),
    ).toBe('t1');
  });
});
