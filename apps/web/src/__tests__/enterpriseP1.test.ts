import { describe, expect, it } from 'vitest';
import { OFFLINE_PIPELINE_TEMPLATES } from '../lib/enterpriseAutomation';
import { buildStartupMemoryContextBlock } from '../lib/localMemoryStore';

describe('Enterprise P1 helpers', () => {
  it('exposes all three headless enterprise pipeline templates', () => {
    const ids = OFFLINE_PIPELINE_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual([
      'pr-auto-review',
      'incident-auto-triage',
      'nightly-cost-quality-digest',
    ]);
    expect(OFFLINE_PIPELINE_TEMPLATES.find((t) => t.id === 'pr-auto-review')?.requiresApproval).toBe(true);
    expect(OFFLINE_PIPELINE_TEMPLATES.find((t) => t.id === 'nightly-cost-quality-digest')?.requiresApproval).toBe(false);
  });

  it('includes organization scope memories in startup context injection block', () => {
    const block = buildStartupMemoryContextBlock([
      {
        scope: 'organization',
        title: 'DLP Security Baseline',
        content: 'Never send raw keys to public cloud APIs.',
        pinned: true,
        importance: 10,
      },
      {
        scope: 'session',
        title: 'Temporary scratch note',
        content: 'Should not be included in startup index.',
      },
    ]);
    expect(block).toContain('[organization]');
    expect(block).toContain('DLP Security Baseline');
    expect(block).not.toContain('Temporary scratch note');
  });
});
