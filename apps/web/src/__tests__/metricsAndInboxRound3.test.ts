import { describe, expect, it } from 'vitest';
import zhCn from '../i18n/locales/zh-CN.json';
import {
  parsePresetTopology,
  serializePresetTopology,
} from '../features/orca/OrcaPresetsModal';
import { estimateSessionContextUsage } from '../features/workspace/contextCompaction';
import {
  computeSessionTelemetry,
  resolveContextLimit,
} from '../features/workspace/sessionTelemetry';
import type { SessionMessage } from '../features/workspace/workspaceTypes';

describe('Round 3: metric alignment, snooze vocabulary parity, and Orca visual presets', () => {
  it('aligns context ring and monitor tab context limit for Claude/Codex models', () => {
    const messages: SessionMessage[] = [
      {
        id: 'm1',
        sessionId: 's1',
        seq: 1,
        role: 'user',
        harnessKind: 'codex',
        senderName: null,
        contentText: 'Read Cargo.toml and print version.',
        usageJson: null,
        createdAt: 1000,
      },
      {
        id: 'm2',
        sessionId: 's1',
        seq: 2,
        role: 'assistant',
        harnessKind: 'codex',
        senderName: 'GPT-6.3-astra',
        contentText: 'The version is 0.2.1-SNAPSHOT.',
        usageJson: JSON.stringify({ inputTokens: 16500, outputTokens: 800 }),
        createdAt: 2000,
      },
    ];

    const telemetry = computeSessionTelemetry(messages);
    const ring = estimateSessionContextUsage(messages, resolveContextLimit('GPT-6.3-astra'));
    expect(ring.maxTokens).toBe(telemetry.contextLimit);
    expect(ring.maxTokens).toBe(200_000);
    // Both now compute against 200k instead of 128k vs 200k (~9% instead of 14% vs 8.7%)
    expect(Math.abs(ring.percent - telemetry.contextPct)).toBeLessThanOrEqual(0.5);
  });

  it('keeps sidebar and inbox snoozed terminology aligned in zh-CN', () => {
    expect(zhCn['sidebar.filterSnoozed']).toBe(zhCn['inbox.tab.snoozed']);
  });

  it('round-trips visual Orca preset topology cleanly', () => {
    const raw = serializePresetTopology({
      leadHarness: 'codex',
      workers: [
        { name: 'backend', role: 'implementer', harnessKind: 'codex', permissionMode: 'acceptEdits' },
        { name: 'reviewer', role: 'reviewer', harnessKind: 'opencode', permissionMode: 'plan' },
        { name: '   ', role: 'researcher', harnessKind: 'gemini-cli', permissionMode: 'default' },
      ],
    });
    const parsed = parsePresetTopology(raw, 'codex');
    expect(parsed.leadHarness).toBe('codex');
    expect(parsed.workers).toHaveLength(2);
    expect(parsed.workers[0].name).toBe('backend');
    expect(parsed.workers[1].harnessKind).toBe('opencode');

    // Gracefully handles malformed JSON
    expect(parsePresetTopology('{broken', 'codex')).toEqual({
      leadHarness: 'codex',
      workers: [],
    });
  });
});
