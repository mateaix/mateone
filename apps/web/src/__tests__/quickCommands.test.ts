import { describe, expect, it } from 'vitest';
import {
  addCustomQuickCommand,
  mergeAndOrderQuickCommands,
  removeCustomQuickCommand,
  togglePinQuickCommand,
  type WorkspaceQuickCommandsState,
} from '../features/workspace/quickCommandsStore';

describe('quickCommandsStore', () => {
  it('adds custom commands, toggles pins, and prioritizes pinned/custom items', () => {
    const base: WorkspaceQuickCommandsState = {
      pinnedIds: [],
      customCommands: [],
      autoRunDiscovered: false,
    };

    const withCustom = addCustomQuickCommand(base, {
      label: 'Check',
      command: 'cargo check',
      appendEnter: true,
    });
    expect(withCustom.customCommands).toHaveLength(1);

    const pinned = togglePinQuickCommand(withCustom, 'pkg:test');
    expect(pinned.pinnedIds).toContain('pkg:test');

    const discovered = [
      { id: 'pkg:dev', label: 'dev', command: 'npm run dev', source: 'package.json', category: 'dev' },
      { id: 'pkg:test', label: 'test', command: 'npm test', source: 'package.json', category: 'test' },
    ];

    const merged = mergeAndOrderQuickCommands(discovered, pinned);
    expect(merged.map((m) => m.id)).toEqual([
      pinned.customCommands[0].id,
      'pkg:test',
      'pkg:dev',
    ]);
    expect(merged[0].appendEnter).toBe(true);
    expect(merged[1].appendEnter).toBe(false);

    const removed = removeCustomQuickCommand(pinned, withCustom.customCommands[0].id);
    expect(removed.customCommands).toHaveLength(0);
  });
});
