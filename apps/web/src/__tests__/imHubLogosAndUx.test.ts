import { describe, expect, it } from 'vitest';
import { PLATFORM_CATALOG } from '../features/im/imCatalog';
import {
  getPlatformBrandMeta,
  IM_PLATFORM_BRAND_META,
} from '../features/im/ImPlatformLogo';
import { parseSetupGuideSteps } from '../features/im/ImSetupGuideAccordion';
import zhCN from '../i18n/locales/zh-CN.json';
import en from '../i18n/locales/en.json';

describe('IM platform brand metadata', () => {
  it('provides complete brand metadata and real icon paths for all 8 catalog platforms', () => {
    expect(PLATFORM_CATALOG.length).toBe(8);
    for (const entry of PLATFORM_CATALOG) {
      const meta = IM_PLATFORM_BRAND_META[entry.id as keyof typeof IM_PLATFORM_BRAND_META];
      expect(meta).toBeDefined();
      expect(meta.id).toBe(entry.id);
      expect(meta.accent).toMatch(/^#/);
      expect(meta.shortLabel.length).toBeGreaterThan(0);
      expect(meta.iconSrc).toMatch(/^\/icons\/im\/[a-z]+\.(svg|png)$/);
      expect(meta.sizePx.sm).toBeLessThan(meta.sizePx.md);
      expect(meta.sizePx.md).toBeLessThan(meta.sizePx.lg);
      expect(meta.sizePx.md).toBeGreaterThanOrEqual(20);
      expect(meta.sizePx.md).toBeLessThanOrEqual(30);
    }
  });

  it('normalizes ilink to wechat and falls back safely for unknown platforms', () => {
    expect(getPlatformBrandMeta('ilink').id).toBe('wechat');
    expect(getPlatformBrandMeta('unknown-channel').id).toBe('feishu');
  });
});

describe('IM setup guide steps', () => {
  it('splits pipe-delimited steps and trims blanks', () => {
    expect(parseSetupGuideSteps(' Step 1 | | Step 2 | Step 3 ')).toEqual([
      'Step 1',
      'Step 2',
      'Step 3',
    ]);
    expect(parseSetupGuideSteps('')).toEqual([]);
  });

  it('defines 3-step setup guides for all 8 platforms in zh-CN and en', () => {
    for (const entry of PLATFORM_CATALOG) {
      const key = `im.guide.${entry.id}` as keyof typeof zhCN;
      expect(parseSetupGuideSteps(zhCN[key]).length).toBe(3);
      expect(parseSetupGuideSteps(en[key]).length).toBe(3);
    }
  });
});
