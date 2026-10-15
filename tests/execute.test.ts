// execute 单测（v4 render-url 架构）：无网络层 mock（execute 不再 fetch），
// 断言返回的渲染 URL 参数、文件名与错误码；声明层断言无授权、无 baseLink 配置项
import { describe, it, expect, vi } from 'vitest';

// vi.hoisted：工厂提升后仍可安全引用的共享句柄
const h = vi.hoisted(() => {
  const state: { capturedCfg?: any } = { capturedCfg: undefined };
  return state;
});

vi.mock('@lark-opdev/block-basekit-server-api', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@lark-opdev/block-basekit-server-api')>();
  // basekit 是 class 实例（方法在原型上不可枚举），用 Object.create 保留原型链再覆写 addField
  const basekitMock = Object.create(orig.basekit);
  basekitMock.addField = (cfg: any) => {
    h.capturedCfg = cfg;
  };
  return {
    ...orig,
    basekit: basekitMock,
  };
});

import '../src/index';

const capturedExecute = () => h.capturedCfg!.execute;
const testContext = { logID: 'test-log-id' };

/** 从返回的渲染 URL 中取查询参数（searchParams 自动解码 + 号与百分号编码） */
function queryOf(content: string): URLSearchParams {
  return new URL(content).searchParams;
}

describe('声明层（v4：无授权、无表格链接配置项）', () => {
  it('不声明 authorizations（关联账号步骤已废除）', () => {
    expect(h.capturedCfg!.authorizations).toBeUndefined();
  });

  it('formItems 仅 4 项且不含 baseLink（粘贴链接步骤已废除）', () => {
    const keys = h.capturedCfg!.formItems.map((f: any) => f.itemId ?? f.key);
    expect(keys).toEqual(['sourceField', 'mode', 'size', 'errorCorrection']);
  });
});

describe('execute 渲染 URL 拼接', () => {
  it('ean13：code 0 + type=ean13 + data 12 位 + 文件名含完整 13 位码', async () => {
    const r = await capturedExecute()(
      { sourceField: '400638133393', mode: 'ean13' },
      testContext,
    );
    expect(r.code).toBe(0);
    expect(r.data).toHaveLength(1);
    const d = r.data[0];
    expect(d.contentType).toBe('attachment/url');
    expect(d.content).toMatch(/^https:\/\/qr\.snapdiff\.app\/api\/code\?/);
    const q = queryOf(d.content);
    expect(q.get('type')).toBe('ean13');
    expect(q.get('data')).toBe('400638133393');
    expect(q.get('size')).toBeNull(); // ean13 尺寸固定比例，无参数
    expect(d.name).toBe('4006381333931-label.png'); // 含校验位 1
  });

  it('qr：type/data/size/ec 四参数齐全，中文与 & 特殊字符编码无损', async () => {
    const r = await capturedExecute()(
      { sourceField: 'https://ex.com/p?a=1&b=订单 001', mode: 'qr', size: '300', errorCorrection: 'H' },
      testContext,
    );
    expect(r.code).toBe(0);
    const d = r.data[0];
    const q = queryOf(d.content);
    expect(q.get('type')).toBe('qr');
    expect(q.get('data')).toBe('https://ex.com/p?a=1&b=订单 001');
    expect(q.get('size')).toBe('300');
    expect(q.get('ec')).toBe('H');
  });

  it('code128：type/data/size 三参数，无 ec', async () => {
    const r = await capturedExecute()(
      { sourceField: 'ABC-1234567890', mode: 'code128', size: '500' },
      testContext,
    );
    expect(r.code).toBe(0);
    const q = queryOf(r.data[0].content);
    expect(q.get('type')).toBe('code128');
    expect(q.get('data')).toBe('ABC-1234567890');
    expect(q.get('size')).toBe('500');
    expect(q.get('ec')).toBeNull();
  });

  it('size/errorCorrection 缺省：URL 用默认 400/M', async () => {
    const r = await capturedExecute()({ sourceField: 'hello', mode: 'qr' }, testContext);
    const q = queryOf(r.data[0].content);
    expect(q.get('size')).toBe('400');
    expect(q.get('ec')).toBe('M');
  });

  it('富文本段数组形态（FieldSelect Text 运行时结构）：拼接出码', async () => {
    const r = await capturedExecute()(
      { sourceField: [{ type: 'text', text: 'A-100' }, { type: 'text', text: '/华东' }], mode: 'qr' },
      testContext,
    );
    const q = queryOf(r.data[0].content);
    expect(q.get('data')).toBe('A-100/华东');
  });

  it('SingleSelect 表单值对象形态：归一化后正常出码', async () => {
    const r = await capturedExecute()(
      { sourceField: '400638133393', mode: { value: 'ean13', label: 'EAN-13 商品条码' } },
      testContext,
    );
    expect(r.code).toBe(0);
    expect(queryOf(r.data[0].content).get('type')).toBe('ean13');
  });
});

describe('execute 空值与校验失败', () => {
  it('空值：code 0 + data []（不报错不生成，对齐公式字段行为）', async () => {
    const r = await capturedExecute()({ sourceField: '', mode: 'qr' }, testContext);
    expect(r.code).toBe(0);
    expect(r.data).toEqual([]);
  });

  it('EAN 错误校验位：InvalidArgument 1254406', async () => {
    const r = await capturedExecute()({ sourceField: '4006381333932', mode: 'ean13' }, testContext);
    expect(r.code).toBe(1254406);
  });

  it('code128 含中文：InvalidArgument 1254406', async () => {
    const r = await capturedExecute()({ sourceField: '订单ABC', mode: 'code128' }, testContext);
    expect(r.code).toBe(1254406);
  });

  it('未知对象结构字段值：InvalidArgument 1254406（禁止 [object Object]）', async () => {
    const r = await capturedExecute()({ sourceField: { foo: 1 }, mode: 'qr' }, testContext);
    expect(r.code).toBe(1254406);
  });
});
