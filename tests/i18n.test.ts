// i18n 三语完整性单测：22 key × 3 语，key 集合一致且无空值
import { describe, it, expect } from 'vitest';
import { messages } from '../src/i18n-messages';

const EXPECTED_KEYS = [
  'source', 'mode', 'size', 'ecLevel', 'qr', 'code128', 'ean13',
  'small', 'medium', 'large',
  'errorEmpty', 'errorTooLong', 'errorEanInvalid', 'errorEanCheck',
  'errorCode128Ascii', 'errorFieldValueFormat', 'uploadFailed', 'sizeInvalid',
  'authLabel', 'baseLink', 'baseLinkPlaceholder', 'baseLinkInvalid',
];

describe('i18n 三语完整性', () => {
  it('三语 key 集合完全一致且等于 SPEC 锁定的 22 key', () => {
    for (const lang of ['zh-CN', 'en-US', 'ja-JP'] as const) {
      const keys = Object.keys(messages[lang]).sort();
      expect(keys).toEqual([...EXPECTED_KEYS].sort());
    }
  });

  it('全部文案非空', () => {
    for (const lang of ['zh-CN', 'en-US', 'ja-JP'] as const) {
      for (const [k, v] of Object.entries(messages[lang])) {
        expect(v.length, `${lang}.${k} 不能为空`).toBeGreaterThan(0);
      }
    }
  });

  it('errorEanCheck 三语均含 {{expected}} 插值占位', () => {
    for (const lang of ['zh-CN', 'en-US', 'ja-JP'] as const) {
      expect(messages[lang].errorEanCheck).toContain('{{expected}}');
    }
  });
});
