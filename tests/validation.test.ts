// validation 纯函数单测（TDD 先红后绿：先写用例矩阵，跑红后实现 src/validation.ts）
import { describe, it, expect } from 'vitest';
import {
  normalizeSourceValue,
  validateQr,
  validateCode128,
  validateEan13,
  ean13CheckDigit,
  normalizeSelectValue,
  sanitizeFileName,
  extractAppToken,
} from '../src/validation';

describe('ean13CheckDigit（EAN-13 校验位：奇位×1 偶位×3 求和补 10 倍数）', () => {
  it('公开向量 400638133393 -> 1', () => {
    expect(ean13CheckDigit('400638133393')).toBe('1');
  });
  it('全零 12 位 -> 0', () => {
    expect(ean13CheckDigit('000000000000')).toBe('0');
  });
  it('公开向量 690123456789 -> 2（中国商品码示例）', () => {
    expect(ean13CheckDigit('690123456789')).toBe('2');
  });
});

describe('validateEan13', () => {
  it('12 位数字：ok 且返回校验位，normalized 剥校验位后为 12 位', () => {
    const r = validateEan13('400638133393');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.checkDigit).toBe('1');
      expect(r.normalized).toBe('400638133393');
    }
  });
  it('13 位全码：ok，normalized 剥末位为 12 位', () => {
    const r = validateEan13('4006381333931');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.normalized).toBe('400638133393');
  });
  it('13 位错误校验位：fail 且 params 含期望校验位', () => {
    const r = validateEan13('4006381333932');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.i18nKey).toBe('errorEanCheck');
      expect(r.params?.expected).toBe('1');
    }
  });
  it('非数字：fail errorEanInvalid', () => {
    const r = validateEan13('40063abc3393');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorEanInvalid');
  });
  it('14 位超长：fail errorEanInvalid', () => {
    const r = validateEan13('40063813339331');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorEanInvalid');
  });
  it('11 位过短：fail errorEanInvalid', () => {
    const r = validateEan13('40063813339');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorEanInvalid');
  });
});

describe('validateQr', () => {
  it('1000 字符：ok', () => {
    expect(validateQr('a'.repeat(1000)).ok).toBe(true);
  });
  it('1001 字符：fail errorTooLong', () => {
    const r = validateQr('a'.repeat(1001));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorTooLong');
  });
  it('纯空白：fail errorEmpty', () => {
    const r = validateQr('   ');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorEmpty');
  });
});

describe('validateCode128', () => {
  it('字母数字合法：ok', () => {
    expect(validateCode128('ABC-1234567890').ok).toBe(true);
  });
  it('含中文：fail errorCode128Ascii', () => {
    const r = validateCode128('物料A001');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorCode128Ascii');
  });
  it('81 字符超长：fail errorTooLong', () => {
    const r = validateCode128('a'.repeat(81));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorTooLong');
  });
  it('全部可打印 ASCII（含空格与符号）：ok', () => {
    // 0x20-0x7E 区间采样（含边界空格 0x20 与 ~ 0x7E，总量 ≤80 避免触发长度限制）
    const printable = Array.from({ length: 80 }, (_, i) => String.fromCharCode(0x20 + i)).join('');
    expect(validateCode128(printable).ok).toBe(true);
    expect(validateCode128(String.fromCharCode(0x7e)).ok).toBe(true); // 上边界
    expect(validateCode128(String.fromCharCode(0x1f)).ok).toBe(false); // 下越界控制字符
  });
});

describe('normalizeSourceValue（FieldSelect 运行时值归一化）', () => {
  it('string 直传：ok', () => {
    const r = normalizeSourceValue('A001');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.normalized).toBe('A001');
  });
  it('number 归一为字符串：ok', () => {
    const r = normalizeSourceValue(6901234);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.normalized).toBe('6901234');
  });
  it('对象 {value}：ok 取 value', () => {
    const r = normalizeSourceValue({ value: 'x' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.normalized).toBe('x');
  });
  it('对象 {link}（Url 字段）：ok 取 link', () => {
    const r = normalizeSourceValue({ link: 'https://a.com', text: 'label' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.normalized).toBe('https://a.com');
  });
  it('对象 {text}：ok 取 text', () => {
    const r = normalizeSourceValue({ text: 'label' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.normalized).toBe('label');
  });
  it('未知对象结构：fail errorFieldValueFormat（禁止 [object Object]）', () => {
    const r = normalizeSourceValue({ foo: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorFieldValueFormat');
  });
  it('null/undefined：fail errorEmpty', () => {
    expect(normalizeSourceValue(null).ok).toBe(false);
    expect(normalizeSourceValue(undefined).ok).toBe(false);
  });
  it('飞书富文本段数组 [{type:text,text}]：拼接取 text（沙箱实测形态）', () => {
    const r = normalizeSourceValue([{ type: 'text', text: '400638133393' }]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.normalized).toBe('400638133393');
  });
  it('富文本多段：顺序拼接', () => {
    const r = normalizeSourceValue([{ type: 'text', text: '4006' }, { type: 'text', text: '38133393' }]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.normalized).toBe('400638133393');
  });
  it('空数组：fail errorEmpty', () => {
    const r = normalizeSourceValue([]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorEmpty');
  });
  it('数组含未知段结构：fail errorFieldValueFormat', () => {
    const r = normalizeSourceValue([{ type: 'image', token: 'x' }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.i18nKey).toBe('errorFieldValueFormat');
  });
});

describe('normalizeSelectValue（SingleSelect 表单值两形态）', () => {
  it('对象形态 {value,label}：取 value', () => {
    expect(normalizeSelectValue({ value: '400', label: '中' })).toBe('400');
  });
  it('字符串形态：直传', () => {
    expect(normalizeSelectValue('400')).toBe('400');
  });
});

describe('sanitizeFileName', () => {
  it('去除路径分隔/换行/特殊字符', () => {
    const out = sanitizeFileName('a/b\nc?*:<>|测试');
    expect(out).not.toMatch(/[/\n?*:<>|]/);
    expect(out).toContain('测试');
  });
  it('超长截断 40 字符', () => {
    expect(sanitizeFileName('x'.repeat(100)).length).toBeLessThanOrEqual(40);
  });
  it('URL 剥协议头保留可读性（真实沙箱暴露的问题）', () => {
    expect(sanitizeFileName('https://example.com/product/12345')).toBe('example.com-product-12345');
  });
});

describe('extractAppToken（生产 parent_node 唯一来源）', () => {
  it('完整表格链接：/base/TOKEN?table=... 提取 token', () => {
    expect(extractAppToken('https://xxx.larkoffice.com/base/Pc9OpwAV4nLdU7lTy71tabc?table=tblG8WiF7PBVncAj&view=vew1')).toBe('Pc9OpwAV4nLdU7lTy71tabc');
  });
  it('feishu.cn 域名链接同样提取', () => {
    expect(extractAppToken('https://xxx.feishu.cn/base/Abcdefgh12345678ijklmn?table=tbl1')).toBe('Abcdefgh12345678ijklmn');
  });
  it('裸 app_token（字母开头 15+ 位字母数字）直传', () => {
    expect(extractAppToken('Pc9OpwAV4nLdU7lTy71tabc')).toBe('Pc9OpwAV4nLdU7lTy71tabc');
  });
  it('纯数字 baseID 拒绝（生产 context.baseID 是内部 id 无法定位表格）', () => {
    expect(extractAppToken('7395539782238404612')).toBeNull();
  });
  it('表格 tbl 开头 id 拒绝（那是 tableID 不是 app_token）', () => {
    expect(extractAppToken('tblG8WiF7PBVncAj')).toBeNull();
  });
  it('wiki 链接（非 /base/ 路径）拒绝，避免提取到错误 token', () => {
    expect(extractAppToken('https://xxx.larkoffice.com/wiki/Xyz123Token')).toBeNull();
  });
  it('空串/null 安全返回 null', () => {
    expect(extractAppToken('')).toBeNull();
    expect(extractAppToken('   ')).toBeNull();
  });
});
