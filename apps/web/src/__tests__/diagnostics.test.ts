import { describe, expect, it } from 'vitest';
import {
  formatDiagnosticSummaryText,
  redactClientSideText,
} from '../features/settings/SettingsDiagnosticsSection';

describe('SettingsDiagnosticsSection redaction', () => {
  it('redacts API keys, Bearer tokens, and JWTs cleanly on the client side', () => {
    const sk = `sk-ant-${'secretToken123456'}`;
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig987654321';
    const raw = `Authorization: Bearer superSecretValue99 with ${sk} and ${jwt}`;
    const clean = redactClientSideText(raw);
    expect(clean).not.toContain(sk);
    expect(clean).not.toContain(jwt);
    expect(clean).not.toContain('superSecretValue99');
    expect(clean).toContain('[redacted-secret]');
    expect(clean).toContain('[redacted-token]');
    expect(clean).toContain('[redacted-jwt]');
  });

  it('formats a structured redacted diagnostic summary string', () => {
    const out = formatDiagnosticSummaryText({
      generatedAtMs: Date.UTC(2026, 11, 18, 3, 0, 0),
      appVersion: '0.1.0',
      os: 'macos',
      arch: 'aarch64',
      daemonPid: 4242,
      daemonMemoryMb: 48.5,
      inFlightTurns: 1,
      idleAcpProcesses: 2,
      idleCodexProcesses: 1,
      localSessionsCount: 12,
      localCliSummary: [
        { kind: 'codex', displayName: 'Codex', installed: true, version: '0.99.0', loggedIn: true },
      ],
      recentDaemonLogLines: ['INFO startup ready'],
    });
    expect(out).toContain('App: v0.1.0 | OS: macos/aarch64');
    expect(out).toContain('codex(0.99.0, auth)');
    expect(out).toContain('INFO startup ready');
  });
});
