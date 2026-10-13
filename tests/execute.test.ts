// execute 闭环单测：mock context 网络层（单测层允许 mock；沙箱层禁，见 docs/qa 计划）
// 真生成（codes 真渲染）+ 假上传/假临时 URL
// 凭据架构（2026-10-13）：生产走 authorizations 授权注入（fetch 第三参），parent_node 来自表单 baseLink 提取
import { describe, it, expect, vi } from 'vitest';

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

// 生产模式 context：无 token/baseToken/disableCredential（对齐官方 context 字段表）
function makeContext(tmpUrl?: string) {
  const fetchCalls: { url: string; init?: any; authId?: string }[] = [];
  const ctx = {
    logID: 'test-log-id',
    baseID: '7395539782238404612', // 生产是数字内部 id，非 app_token
    fetch: async (url: string, init?: any, authId?: string) => {
      fetchCalls.push({ url, init, authId });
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
  return { ctx, fetchCalls };
}

// 生产表单标准参数：baseLink 粘贴表格链接（新必填配置项）
const baseParams = {
  sourceField: 'ABC-1234567890',
  baseLink: 'https://xxx.larkoffice.com/base/Pc9OpwAV4nLdU7lTy71tabc?table=tblG8WiF7PBVncAj&view=vew1',
  mode: 'code128',
  size: '400',
  errorCorrection: 'M',
};

describe('execute 附件闭环', () => {
  it('ean13：code 0 + attachment/url + 文件名含完整 13 位码', async () => {
    const { ctx } = makeContext();
    const r = await capturedExecute()(
      { ...baseParams, sourceField: [{ type: 'text', text: '400638133393' }], mode: 'ean13' },
      ctx,
    );
    expect(r.code).toBe(0);
    expect(r.data).toHaveLength(1);
    expect(r.data[0].contentType).toBe('attachment/url');
    expect(r.data[0].content).toMatch(/^https?:\/\//);
    expect(r.data[0].name).toContain('4006381333931');
    expect(r.data[0].name.endsWith('.png')).toBe(true);
    expect(r.data[0].width).toBeGreaterThan(0);
  });

  it('qr：code 0 + attachment/url（baseLink 传裸 token 形态）', async () => {
    const { ctx } = makeContext();
    const r = await capturedExecute()(
      { ...baseParams, sourceField: 'https://example.com/p/1', mode: 'qr', baseLink: 'Pc9OpwAV4nLdU7lTy71tabc' },
      ctx,
    );
    expect(r.code).toBe(0);
    expect(r.data[0].contentType).toBe('attachment/url');
  });

  it('code128：code 0 + attachment/url', async () => {
    const { ctx } = makeContext();
    const r = await capturedExecute()(baseParams, ctx);
    expect(r.code).toBe(0);
    expect(r.data[0].contentType).toBe('attachment/url');
  });

  it('生产凭据：fetch 第三参带授权 id，upload headers 无裸 Authorization，parent_node=链接提取的 app_token', async () => {
    const { ctx, fetchCalls } = makeContext();
    const r = await capturedExecute()(baseParams, ctx);
    expect(r.code).toBe(0);
    expect(fetchCalls.length).toBe(2);
    // 授权注入：第三参 = addField 声明的授权 id
    expect(fetchCalls[0].authId).toBe('feishu_user_auth');
    expect(fetchCalls[1].authId).toBe('feishu_user_auth');
    // 凭证平台托管，代码不得携带裸 token 头
    expect(fetchCalls[0].init.headers.Authorization).toBeUndefined();
    // multipart body 里 parent_node 必须是 app_token（非数字 baseID）
    const bodyStr = fetchCalls[0].init.body.toString();
    expect(bodyStr).toContain('Pc9OpwAV4nLdU7lTy71tabc');
    expect(bodyStr).not.toContain('7395539782238404612');
  });

  it('调试模式（disableCredential）且本机无 config.local.json：自动回退生产授权逻辑，正常出码', async () => {
    // vitest 下 require('../../../config.local.json') 指向 feishu_table/ 无此文件 -> catch 回退，
    // 对齐云端沙箱行为：授权注入 id 保持不变
    const { ctx, fetchCalls } = makeContext();
    const r = await capturedExecute()({ ...baseParams, ...{ disableCredential: true } } as any, { ...ctx, disableCredential: true });
    expect(r.code).toBe(0);
    expect(fetchCalls[0].authId).toBe('feishu_user_auth');
  });

  it('空值：code 0 + data []（不报错不生成）', async () => {
    const { ctx } = makeContext();
    const r = await capturedExecute()({ ...baseParams, sourceField: null }, ctx);
    expect(r.code).toBe(0);
    expect(r.data).toHaveLength(0);
  });

  it('EAN 错误校验位：InvalidArgument 1254406', async () => {
    const { ctx } = makeContext();
    const r = await capturedExecute()({ ...baseParams, sourceField: [{ type: 'text', text: '4006381333932' }], mode: 'ean13' }, ctx);
    expect(r.code).toBe(1254406);
    expect(r.data).toHaveLength(0);
  });

  it('code128 含中文：InvalidArgument 1254406', async () => {
    const { ctx } = makeContext();
    const r = await capturedExecute()({ ...baseParams, sourceField: '物料A001' }, ctx);
    expect(r.code).toBe(1254406);
  });

  it('baseLink 缺失：InvalidArgument 1254406（表单问题非运行错误）', async () => {
    const { ctx } = makeContext();
    const { baseLink: _omit, ...noLink } = baseParams;
    const r = await capturedExecute()(noLink as any, ctx);
    expect(r.code).toBe(1254406);
  });

  it('baseLink 是纯数字 baseID（常见误填）：InvalidArgument 1254406', async () => {
    const { ctx } = makeContext();
    const r = await capturedExecute()({ ...baseParams, baseLink: '7395539782238404612' }, ctx);
    expect(r.code).toBe(1254406);
  });

  it('上传 500（upload_all 无 file_token）：FieldCode.Error 1254500', async () => {
    const { ctx } = makeContext();
    const badCtx = {
      ...ctx,
      fetch: async (url: string) => {
        if (url.includes('upload_all')) return { status: 500, json: async () => ({ code: 500, msg: 'server error' }) };
        return { status: 404, json: async () => ({}) };
      },
    };
    const r = await capturedExecute()(baseParams, badCtx);
    expect(r.code).toBe(1254500);
  });

  it('tmp_download_url 拿不到（fetch 返回异常结构）：FieldCode.Error 1254500', async () => {
    const { ctx } = makeContext();
    const badCtx = {
      ...ctx,
      fetch: async () => ({ status: 403, json: async () => ({ code: 403, msg: 'forbidden' }) }),
    };
    const r = await capturedExecute()(baseParams, badCtx);
    expect(r.code).toBe(1254500);
  });

  it('SingleSelect 表单值对象形态：归一化后正常出码', async () => {
    const { ctx } = makeContext();
    const r = await capturedExecute()(
      { ...baseParams, mode: { value: 'code128', label: 'Code128' }, size: { value: '300', label: '小' }, errorCorrection: { value: 'M', label: 'M' } },
      ctx,
    );
    expect(r.code).toBe(0);
    expect(r.data[0].contentType).toBe('attachment/url');
  });
});
