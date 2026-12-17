import { describe, expect, it } from 'vitest';
import en from '../i18n/locales/en.json';
import es from '../i18n/locales/es.json';
import ja from '../i18n/locales/ja.json';
import ko from '../i18n/locales/ko.json';
import zhCn from '../i18n/locales/zh-CN.json';

const BUNDLES: ReadonlyArray<[string, Record<string, string>]> = [
  ['en', en],
  ['zh-CN', zhCn],
  ['ja', ja],
  ['es', es],
  ['ko', ko],
];

describe('i18n locale bundles parity', () => {
  it('keeps identical key sets and non-empty strings across all 5 locales', () => {
    const baseKeys = Object.keys(en).sort();
    expect(baseKeys.length).toBeGreaterThan(2000);

    for (const [code, bundle] of BUNDLES) {
      const keys = Object.keys(bundle).sort();
      expect(keys, `key mismatch for locale ${code}`).toEqual(baseKeys);
      for (const k of keys) {
        expect(bundle[k]?.trim().length, `empty translation ${code}.${k}`).toBeGreaterThan(0);
      }
    }
  });
});
