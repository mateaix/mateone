import { describe, expect, it } from 'vitest';
import { ENTERPRISE_ROLE_PACKS } from '../lib/enterpriseP2';
import { parseSectionFromPath, sectionToPath } from '../lib/router';
import { deriveNextStepSuggestions } from '../features/workspace/nextStepSuggestions';

describe('Round 6 closed-loop UX helpers', () => {
  it('derives focused HTML prototype follow-ups in zh and en', () => {
    const htmlAnswer =
      'Here is your interactive prototype:\n\n```html\n<!doctype html><html><body><main>Dashboard preview</main></body></html>\n```';
    const zh = deriveNextStepSuggestions({ content: htmlAnswer, isZh: true });
    expect(zh.map((s) => s.id)).toEqual(['html-dark-states', 'html-to-react', 'html-critique']);
    const en = deriveNextStepSuggestions({ content: htmlAnswer, isZh: false });
    expect(en).toHaveLength(3);
    expect(en[0].label).toContain('dark mode');
  });

  it('derives code/changeSet follow-ups when code block or changeSet is present', () => {
    const codeAnswer = 'Updated helper:\n```ts\nexport function sum(a: number, b: number) { return a + b; }\n```';
    expect(deriveNextStepSuggestions({ content: codeAnswer, isZh: true }).map((s) => s.id)).toEqual([
      'code-tests',
      'code-review',
      'code-pr-summary',
    ]);
    expect(deriveNextStepSuggestions({ content: 'Done.', hasChangeSet: true, isZh: false })).toHaveLength(3);
  });

  it('derives architecture/PRD follow-ups for mermaid diagrams and multi-heading specs', () => {
    const spec = '## Architecture\nSplit API and worker.\n\n## Rollout\nShip behind flag.\n\n```mermaid\nflowchart LR\nA-->B\n```';
    expect(deriveNextStepSuggestions({ content: spec, isZh: true }).map((s) => s.id)).toEqual([
      'plan-tasks',
      'plan-stress-test',
      'plan-exec-brief',
    ]);
  });

  it('returns analysis follow-ups for long plain text and empty for short/error responses', () => {
    const longText = 'A'.repeat(240);
    expect(deriveNextStepSuggestions({ content: longText, isZh: true }).map((s) => s.id)).toEqual([
      'analysis-example',
      'analysis-blindspots',
    ]);
    expect(deriveNextStepSuggestions({ content: 'OK, done.', isZh: true })).toEqual([]);
    expect(deriveNextStepSuggestions({ content: 'Error: ' + 'x'.repeat(200), isZh: false })).toEqual([]);
    expect(deriveNextStepSuggestions({ content: '<think>' + 't'.repeat(300) + '</think>Short.', isZh: false })).toEqual([]);
  });

  it('maps teams route cleanly while staying backward compatible with /orca', () => {
    expect(sectionToPath('orca')).toBe('/teams');
    expect(parseSectionFromPath('/teams')).toBe('orca');
    expect(parseSectionFromPath('/orca')).toBe('orca');
    expect(sectionToPath('chat', 'abc')).toBe('/chat?session=abc');
  });

  it('ensures every role pack has complete skills, tools, memory focus, and zh copy', () => {
    expect(ENTERPRISE_ROLE_PACKS).toHaveLength(8);
    for (const pack of ENTERPRISE_ROLE_PACKS) {
      expect(pack.recommendedSkills?.length ?? 0).toBeGreaterThan(0);
      expect(pack.recommendedTools?.length ?? 0).toBeGreaterThan(0);
      expect(pack.remembers?.length ?? 0).toBeGreaterThan(0);
      expect(pack.systemInstructionsZh?.trim()).toBeTruthy();
      expect(pack.starterPromptsZh?.length ?? 0).toBeGreaterThan(0);
      expect(pack.remembersZh?.length ?? 0).toBeGreaterThan(0);
    }
  });
});
