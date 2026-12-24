import { describe, expect, it } from 'vitest';
import {
  availableBotName,
  buildBotModelOptions,
  buildDeterministicCompanionDraft,
  formatProbeErrorMessage,
  isDuplicateBotName,
  normalizeBotName,
  parseMarkdownCompanionPreview,
  sortAndFoldCapabilities,
} from '../features/bots/botCreationDraft';
import { COMPANION_TEMPLATES } from '../features/bots/companionTypes';

describe('botCreationDraft', () => {
  it('normalizes names with NFKC and detects collisions accurately', () => {
    expect(normalizeBotName('  ＡＩ 架构师 ')).toBe('ai 架构师');
    expect(isDuplicateBotName('ＡＩ 架构师', ['AI 架构师'])).toBe(true);
    expect(isDuplicateBotName('AI 架构师', ['AI 架构师'], 'ai 架构师')).toBe(false);
    expect(availableBotName('架构师', ['架构师', '架构师 2'])).toBe('架构师 3');
    expect(availableBotName('新助手', ['架构师'])).toBe('新助手');
  });

  it('builds deterministic companion drafts with matched skills and plan policy for review roles', () => {
    const skills = [
      { id: '1', slug: 'code-review', name: 'Code Review' },
      { id: '2', slug: 'arch-rfc', name: 'Architecture RFC' },
      { id: '3', slug: 'ui-prototype', name: 'UI Prototype' },
    ];
    const rustDraft = buildDeterministicCompanionDraft('专注 Rust 异步并发和内存安全的架构审查专家', {
      existingNames: ['Rust 架构师'],
      availableSkills: skills,
      isZh: true,
    });
    expect(rustDraft.name).toBe('Rust 架构师 2');
    expect(rustDraft.permissionPolicy).toBe('plan');
    expect(rustDraft.skills).toContain('arch-rfc');
    expect(rustDraft.starterPrompts.length).toBeGreaterThanOrEqual(2);
    expect(rustDraft.source).toBe('fallback');

    const uiDraft = buildDeterministicCompanionDraft('Design interactive HTML prototypes with great UX', {
      existingNames: [],
      availableSkills: skills,
      isZh: false,
    });
    expect(uiDraft.permissionPolicy).toBe('default');
    expect(uiDraft.skills).toContain('ui-prototype');
    expect(uiDraft.name).toContain('UI');
  });

  it('parses markdown preview with ready-engine fallback and duplicate resolution', () => {
    const mdNoHarness = `---\nname: 架构师\nrole: Systems reviewer\npermission: plan\nskills: arch-rfc, code-review\n---\nInspect boundaries before editing.`;
    const preview = parseMarkdownCompanionPreview(mdNoHarness, {
      existingNames: ['架构师'],
      fallbackHarness: 'codex',
    });
    expect(preview.harnessExplicit).toBe(false);
    expect(preview.defaultHarness).toBe('codex');
    expect(preview.isDuplicate).toBe(true);
    expect(preview.suggestedName).toBe('架构师 2');
    expect(preview.permissionPolicy).toBe('plan');
    expect(preview.skills).toEqual(['arch-rfc', 'code-review']);

    const mdExplicit = `---\nname: Custom Agent\nharness: opencode\n---\nDo the work.`;
    const explicit = parseMarkdownCompanionPreview(mdExplicit, {
      existingNames: [],
      fallbackHarness: 'codex',
    });
    expect(explicit.harnessExplicit).toBe(true);
    expect(explicit.defaultHarness).toBe('opencode');
    expect(explicit.isDuplicate).toBe(false);
  });

  it('defaults companion templates away from hardcoded claude-code', () => {
    expect(COMPANION_TEMPLATES.some((t) => t.harness === 'claude-code')).toBe(false);
  });

  it('builds deduplicated local-first companion model options', () => {
    const opts = buildBotModelOptions({
      localModels: [
        { id: 'gemma4:e4b', displayName: 'Gemma 4' },
        { id: 'gemma4:e4b', displayName: 'Duplicate Gemma' },
      ],
      knownModels: ['gemma4:e4b', 'provider/model-a', '  '],
      labels: { followDefault: 'Auto', localTag: 'Local', customOption: 'Custom...' },
    });
    expect(opts).toEqual([
      { value: '', label: 'Auto' },
      { value: 'gemma4:e4b', label: 'Gemma 4 · Local', isLocal: true },
      { value: 'provider/model-a', label: 'provider/model-a' },
      { value: '__custom__', label: 'Custom...' },
    ]);
  });

  it('sorts checked capabilities first and folds beyond threshold unless searching or expanded', () => {
    const items = Array.from({ length: 9 }, (_, i) => ({
      id: `item-${i}`,
      label: `Skill ${i}`,
      checked: i === 7 || i === 8,
    }));

    const folded = sortAndFoldCapabilities(items, { foldLimit: 6 });
    expect(folded.shown.slice(0, 2).map((x) => x.id)).toEqual(['item-7', 'item-8']);
    expect(folded.shown).toHaveLength(6);
    expect(folded.hiddenCount).toBe(3);

    const expanded = sortAndFoldCapabilities(items, { expanded: true, foldLimit: 6 });
    expect(expanded.shown).toHaveLength(9);
    expect(expanded.hiddenCount).toBe(0);

    const searched = sortAndFoldCapabilities(items, { query: 'skill 3', foldLimit: 6 });
    expect(searched.shown.map((x) => x.id)).toEqual(['item-3']);
    expect(searched.hiddenCount).toBe(0);

    const small = sortAndFoldCapabilities(items.slice(0, 7), { foldLimit: 6 });
    expect(small.shown).toHaveLength(7);
    expect(small.hiddenCount).toBe(0);
  });

  it('normalizes abort and timeout probe errors cleanly', () => {
    expect(formatProbeErrorMessage(new DOMException('aborted', 'AbortError'), 'Timed out')).toBe(
      'Timed out',
    );
    expect(formatProbeErrorMessage(new Error('BodyStreamBuffer was aborted'), 'Timed out')).toBe(
      'Timed out',
    );
    expect(formatProbeErrorMessage(new Error('HTTP 502 Bad Gateway'), 'Timed out')).toBe(
      'HTTP 502 Bad Gateway',
    );
  });
});
