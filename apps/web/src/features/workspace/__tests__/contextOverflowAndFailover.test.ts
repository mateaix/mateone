import { describe, expect, it } from 'vitest';
import {
  isContextOverflowErrorMessage,
  isRequestBodyTooLargeRejection,
} from '../contextCompaction';
import { isQuotaOrRateLimitError } from '../quotaFailover';

describe('contextOverflowAndFailover', () => {
  it('detects HTTP 413 and context overflow rejections in linear time (no ReDoS)', () => {
    expect(isRequestBodyTooLargeRejection('HTTP 413: Payload Too Large')).toBe(true);
    expect(isRequestBodyTooLargeRejection('413 request_too_large')).toBe(true);
    expect(isRequestBodyTooLargeRejection('Request Entity Too Large')).toBe(true);
    expect(isContextOverflowErrorMessage('error: context_length_exceeded')).toBe(true);
    expect(isContextOverflowErrorMessage('Prompt is too long for model')).toBe(true);
    expect(isContextOverflowErrorMessage('HTTP 500 internal server error')).toBe(false);

    // Pathological 50,000-char prefix must finish quickly without catastrophic backtracking
    const nasty = `HTTP 413${' :'.repeat(25_000)}not_a_match`;
    const t0 = performance.now();
    expect(isRequestBodyTooLargeRejection(nasty)).toBe(false);
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it('separates transient network and context overflow errors from genuine quota/rate-limit errors', () => {
    expect(isQuotaOrRateLimitError('HTTP 429 Too Many Requests')).toBe(true);
    expect(isQuotaOrRateLimitError('rate limit exceeded')).toBe(true);
    expect(isQuotaOrRateLimitError('quota exhausted')).toBe(true);

    // Non-failover errors
    expect(isQuotaOrRateLimitError('HTTP 413: Payload Too Large')).toBe(false);
    expect(isQuotaOrRateLimitError('context_length_exceeded')).toBe(false);
    expect(isQuotaOrRateLimitError('ECONNREFUSED 127.0.0.1:8081')).toBe(false);
    expect(isQuotaOrRateLimitError('Failed to fetch')).toBe(false);
    expect(isQuotaOrRateLimitError('[CLI_UPSTREAM_UNREACHABLE] socket hang up')).toBe(false);
    expect(isQuotaOrRateLimitError('HTTP 401 unauthorized')).toBe(false);
    expect(isQuotaOrRateLimitError('HTTP 403 permission denied')).toBe(false);
  });
});
