import { describe, expect, it } from 'vitest';
import {
  detectComposerTrigger,
  filterAtResources,
  mergeAndFilterSlashCommands,
  replaceTriggerRange,
  type AtResourceItem,
} from '../features/workspace/composerPalette';

describe('composerPalette triggers and filtering', () => {
  it('detects leading /slash and @mention triggers while ignoring mid-word slashes', () => {
    expect(detectComposerTrigger('/task', 5)).toEqual({
      kind: 'slash',
      query: 'task',
      from: 0,
      to: 5,
    });
    expect(detectComposerTrigger('Check @PrTracker', 16)).toEqual({
      kind: 'at',
      query: 'PrTracker',
      from: 6,
      to: 16,
    });
    expect(detectComposerTrigger('https://example.com/api', 23)).toEqual({
      kind: 'none',
    });
  });

  it('replaces detected trigger range cleanly and keeps cursor position', () => {
    const trigger = detectComposerTrigger('Inspect @PrTr now', 13);
    expect(trigger.kind).toBe('at');
    if (trigger.kind !== 'none') {
      const replaced = replaceTriggerRange('Inspect @PrTr now', trigger, '@PrTrackerView.tsx ');
      expect(replaced).toEqual({
        nextText: 'Inspect @PrTrackerView.tsx  now',
        nextCaret: 27,
      });
    }
  });

  it('merges builtin slash commands with custom skills and prioritizes exact @ matches', () => {
    const list = mergeAndFilterSlashCommands(
      [
        {
          id: 'sk1',
          slug: '/audit',
          name: 'Security Audit',
          summary: 'Run security checklist',
          contentMarkdown: 'Run audit',
        },
      ],
      'audit',
    );
    expect(list.some((item) => item.name === 'audit' && item.category === 'skill')).toBe(true);

    const resources: AtResourceItem[] = [
      { key: '1', type: 'file', name: 'View.tsx', relPath: 'src/View.tsx' },
      { key: '2', type: 'file', name: 'PrTrackerView.tsx', relPath: 'src/features/pr/PrTrackerView.tsx' },
    ];
    const ranked = filterAtResources(resources, 'PrTrackerView.tsx');
    expect(ranked[0]?.relPath).toBe('src/features/pr/PrTrackerView.tsx');
  });
});
