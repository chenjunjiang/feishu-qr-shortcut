// execute 闭环单测：mock context 网络层（单测层允许 mock；沙箱层禁，见 docs/qa 计划）
// 真生成（codes 真渲染）+ 假上传/假临时 URL
import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.hoisted：工厂提升后仍可安全引用的共享句柄
const h = vi.hoisted(() => {
  const state: { capturedExecute?: (p: Record<string, unknown>, ctx: Record<string, any>) => Promise<any> } = {
    capturedExecute: undefined,
  };
  return state;
});

vi.mock('@lark-opdev/block-basekit-server-api', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@lark-opdev/block-basekit-server-api')>();
  // basekit 是 class 实例（方法在原型上不可枚举），用 Object.create 保留原型链再覆写 addField
  const basekitMock = Object.create(orig.basekit);
  basekitMock.addField = (cfg: any) => {
    h.capturedExecute = cfg.execute;
  };
  return {
    ...orig,
    basekit: basekitMock,
  };
});

import '../src/index';

const capturedExecute = () => h.capturedExecute!;

function makeContext(tmpUrl?: string) {
  return {
    logID: 'test-log-id',
    token: 'test-token',
    baseToken: 'mock_base_token',
    baseID: 'mock_base_id',
    fetch: async (url: string, init?: any) => {
      // 模拟 upload_all 上传响应
      if (url.includes('/drive/v1/medias/upload_all')) {
        return { status: 200, json: async () => ({ code: 0, data: { file_token: 'mock_file_token' } }) };
      }
      // 模拟 batch_get_tmp_download_url 响应
      if (url.includes('batch_get_tmp_download_url')) {
        return {
          status: 200,
          json: async () => ({
            data: { tmp_download_urls: [{ file_token: 'mock_file_token', tmp_download_url: tmpUrl ?? 'https://open.feishu.cn/tmp/mock-url' }] },
          }),
        };
      }
      return { status: 404, json: async () => ({}) };
    },
  };
}

describe('execute 附件闭环', () => {
  it('ean13：code 0 + attachment/url + 文件名含完整 13 位码', async () => {
    const r = await capturedExecute()({ sourceField: [{ type: 'text', text: '400638133393' }], mode: 'ean13', size: '400', errorCorrection: 'M' }, makeContext());
    expect(r.code).toBe(0);
    expect(r.data).toHaveLength(1);
    expect(r.data[0].contentType).toBe('attachment/url');
    expect(r.data[0].content).toMatch(/^https?:\/\//);
    expect(r.data[0].name).toContain('4006381333931');
    expect(r.data[0].name.endsWith('.png')).toBe(true);
    expect(r.data[0].width).toBeGreaterThan(0);
  });

  it('qr：code 0 + attachment/url', async () => {
    const r = await capturedExecute()({ sourceField: 'https://example.com/p/1', mode: 'qr', size: '400', errorCorrection: 'M' }, makeContext());
    expect(r.code).toBe(0);
    expect(r.data[0].contentType).toBe('attachment/url');
  });

  it('code128：code 0 + attachment/url', async () => {
    const r = await capturedExecute()({ sourceField: 'ABC-1234567890', mode: 'code128', size: '300', errorCorrection: 'M' }, makeContext());
    expect(r.code).toBe(0);
    expect(r.data[0].contentType).toBe('attachment/url');
  });

  it('空值：code 0 + data []（不报错不生成）', async () => {
    const r = await capturedExecute()({ sourceField: null, mode: 'qr', size: '400', errorCorrection: 'M' }, makeContext());
    expect(r.code).toBe(0);
    expect(r.data).toHaveLength(0);
  });

  it('EAN 错误校验位：InvalidArgument 1254406', async () => {
    const r = await capturedExecute()({ sourceField: [{ type: 'text', text: '4006381333932' }], mode: 'ean13', size: '400', errorCorrection: 'M' }, makeContext());
    expect(r.code).toBe(1254406);
    expect(r.data).toHaveLength(0);
  });

  it('code128 含中文：InvalidArgument 1254406', async () => {
    const r = await capturedExecute()({ sourceField: '物料A001', mode: 'code128', size: '400', errorCorrection: 'M' }, makeContext());
    expect(r.code).toBe(1254406);
  });

  it('上传 500（upload_all 无 file_token）：FieldCode.Error 1254500', async () => {
    const ctx = {
      ...makeContext(),
      fetch: async (url: string) => {
        if (url.includes('upload_all')) return { status: 500, json: async () => ({ code: 500, msg: 'server error' }) };
        return { status: 404, json: async () => ({}) };
      },
    };
    const r = await capturedExecute()({ sourceField: 'ABC-1234567890', mode: 'code128', size: '400', errorCorrection: 'M' }, ctx);
    expect(r.code).toBe(1254500);
  });

  it('无凭据（token 缺失，调试模式）：FieldCode.Error 1254500', async () => {
    const ctx = { ...makeContext(), token: undefined };
    const r = await capturedExecute()({ sourceField: 'ABC-1234567890', mode: 'code128', size: '400', errorCorrection: 'M' }, ctx);
    expect(r.code).toBe(1254500);
  });

  it('tmp_download_url 拿不到（fetch 返回异常结构）：FieldCode.Error 1254500', async () => {
    const ctx = {
      ...makeContext(),
      fetch: async () => ({ status: 403, json: async () => ({ code: 403, msg: 'forbidden' }) }),
    };
    const r = await capturedExecute()({ sourceField: 'ABC-1234567890', mode: 'code128', size: '400', errorCorrection: 'M' }, ctx);
    expect(r.code).toBe(1254500);
  });

  it('SingleSelect 表单值对象形态：归一化后正常出码', async () => {
    const r = await capturedExecute()(
      { sourceField: 'ABC-1234567890', mode: { value: 'code128', label: 'Code128' }, size: { value: '300', label: '小' }, errorCorrection: { value: 'M', label: 'M' } },
      makeContext(),
    );
    expect(r.code).toBe(0);
    expect(r.data[0].contentType).toBe('attachment/url');
  });
});
