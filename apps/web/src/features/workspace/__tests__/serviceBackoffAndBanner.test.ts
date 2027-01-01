import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearServiceBackoff,
  getServiceBackoffRemainingMs,
  recordServiceFailureBackoff,
} from '../cooldownTracker';
import { shouldSuppressRedundantRejectionBanner } from '../WorkspaceErrorBanner';

describe('serviceBackoffAndBanner', () => {
  beforeEach(() => {
    clearServiceBackoff();
  });

  it('applies capped exponential backoff (2s -> 4s -> 8s -> ... -> 60s) and clears cleanly', () => {
    const t0 = 1_000_000;
    const r1 = recordServiceFailureBackoff('oauth:primary', t0);
    expect(r1.failures).toBe(1);
    expect(r1.delayMs).toBe(2_000);
    expect(getServiceBackoffRemainingMs('oauth:primary', t0 + 500)).toBe(1_500);

    const r2 = recordServiceFailureBackoff('oauth:primary', t0);
    expect(r2.delayMs).toBe(4_000);
    const r3 = recordServiceFailureBackoff('oauth:primary', t0);
    expect(r3.delayMs).toBe(8_000);
    const r4 = recordServiceFailureBackoff('oauth:primary', t0);
    expect(r4.delayMs).toBe(16_000);
    const r5 = recordServiceFailureBackoff('oauth:primary', t0);
    expect(r5.delayMs).toBe(32_000);
    const r6 = recordServiceFailureBackoff('oauth:primary', t0);
    expect(r6.delayMs).toBe(60_000);
    const r7 = recordServiceFailureBackoff('oauth:primary', t0);
    expect(r7.delayMs).toBe(60_000);

    clearServiceBackoff('oauth:primary');
    expect(getServiceBackoffRemainingMs('oauth:primary', t0)).toBe(0);
  });

  it('suppresses only redundant user-rejection messages and keeps genuine errors visible', () => {
    expect(shouldSuppressRedundantRejectionBanner('Permission rejected by user')).toBe(true);
    expect(shouldSuppressRedundantRejectionBanner('Action declined by user')).toBe(true);
    expect(shouldSuppressRedundantRejectionBanner('Tool call cancelled by user')).toBe(true);

    expect(shouldSuppressRedundantRejectionBanner('HTTP 401 unauthorized')).toBe(false);
    expect(shouldSuppressRedundantRejectionBanner('HTTP 429 rate limit exceeded')).toBe(false);
    expect(shouldSuppressRedundantRejectionBanner('ECONNREFUSED 127.0.0.1:8082')).toBe(false);
    expect(shouldSuppressRedundantRejectionBanner('HTTP 413 Payload Too Large')).toBe(false);
  });
});
