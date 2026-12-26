import { describe, expect, it } from 'vitest';
import {
  shouldAutoRefreshDiffOnStreamingChange,
  shouldAutoRefreshOpenDiff,
} from '../features/workspace/useWorkspaceEngineering';

describe('shouldAutoRefreshDiffOnStreamingChange', () => {
  it('returns true on streaming falling edge when diff inspector is open', () => {
    expect(
      shouldAutoRefreshDiffOnStreamingChange({
        wasStreaming: true,
        isStreaming: false,
        inspectorOpen: true,
        inspectorTab: 'diff',
      }),
    ).toBe(true);
  });

  it('returns false when inspector is closed', () => {
    expect(
      shouldAutoRefreshDiffOnStreamingChange({
        wasStreaming: true,
        isStreaming: false,
        inspectorOpen: false,
        inspectorTab: 'diff',
      }),
    ).toBe(false);
  });

  it('returns true on streaming falling edge for files tab and false for terminal/monitor', () => {
    expect(
      shouldAutoRefreshDiffOnStreamingChange({
        wasStreaming: true,
        isStreaming: false,
        inspectorOpen: true,
        inspectorTab: 'files',
      }),
    ).toBe(true);
    for (const inspectorTab of ['terminal', 'monitor'] as const) {
      expect(
        shouldAutoRefreshDiffOnStreamingChange({
          wasStreaming: true,
          isStreaming: false,
          inspectorOpen: true,
          inspectorTab,
        }),
      ).toBe(false);
    }
  });

  it('returns false on rising edge and steady states', () => {
    expect(
      shouldAutoRefreshDiffOnStreamingChange({
        wasStreaming: false,
        isStreaming: true,
        inspectorOpen: true,
        inspectorTab: 'diff',
      }),
    ).toBe(false);
    expect(
      shouldAutoRefreshDiffOnStreamingChange({
        wasStreaming: false,
        isStreaming: false,
        inspectorOpen: true,
        inspectorTab: 'diff',
      }),
    ).toBe(false);
    expect(
      shouldAutoRefreshDiffOnStreamingChange({
        wasStreaming: true,
        isStreaming: true,
        inspectorOpen: true,
        inspectorTab: 'diff',
      }),
    ).toBe(false);
  });
});

describe('shouldAutoRefreshOpenDiff', () => {
  it('returns true when diff inspector is open and cooldown elapsed', () => {
    expect(
      shouldAutoRefreshOpenDiff({
        inspectorOpen: true,
        inspectorTab: 'diff',
        nowMs: 1400,
        lastRefreshAtMs: 1000,
      }),
    ).toBe(true);
  });

  it('returns false within the default 400ms dedup window', () => {
    expect(
      shouldAutoRefreshOpenDiff({
        inspectorOpen: true,
        inspectorTab: 'diff',
        nowMs: 1399,
        lastRefreshAtMs: 1000,
      }),
    ).toBe(false);
  });

  it('returns true for open files tab and false when closed or on terminal/monitor', () => {
    expect(
      shouldAutoRefreshOpenDiff({
        inspectorOpen: false,
        inspectorTab: 'diff',
        nowMs: 2000,
        lastRefreshAtMs: 0,
      }),
    ).toBe(false);
    expect(
      shouldAutoRefreshOpenDiff({
        inspectorOpen: true,
        inspectorTab: 'files',
        nowMs: 2000,
        lastRefreshAtMs: 0,
      }),
    ).toBe(true);
    expect(
      shouldAutoRefreshOpenDiff({
        inspectorOpen: true,
        inspectorTab: 'terminal',
        nowMs: 2000,
        lastRefreshAtMs: 0,
      }),
    ).toBe(false);
  });
});
