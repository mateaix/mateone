import { describe, expect, it } from 'vitest';
import { detectPreferredLocale } from '../components/AuthView';

describe('detectPreferredLocale', () => {
  it('respects valid saved locale preferences first', () => {
    expect(detectPreferredLocale('ja', 'en-US')).toBe('ja');
    expect(detectPreferredLocale('ko', 'zh-CN')).toBe('ko');
  });

  it('maps browser languages and falls back to English for unsupported locales', () => {
    expect(detectPreferredLocale(null, 'zh-CN')).toBe('zh-CN');
    expect(detectPreferredLocale(undefined, 'zh-TW')).toBe('zh-CN');
    expect(detectPreferredLocale('', 'ja-JP')).toBe('ja');
    expect(detectPreferredLocale(null, 'es-ES')).toBe('es');
    expect(detectPreferredLocale(null, 'ko-KR')).toBe('ko');
    expect(detectPreferredLocale(null, 'en-US')).toBe('en');
    expect(detectPreferredLocale('invalid', 'fr-FR')).toBe('en');
  });
});
