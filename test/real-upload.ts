// 真实凭据全链路验证（不走调试助手）：用自建应用的 tenant_access_token 对真实测试表
// 跑 execute 的完整附件闭环：生成 -> upload_all -> tmp_download_url -> attachment/url
// 凭据从 config.local.json 读取（已 gitignore，禁止提交）
import { readFileSync } from 'fs';
import { join } from 'path';

interface LocalConfig {
  appId: string;
  appSecret: string;
  /** 测试多维表格的 app_token（从表格 URL /base/<app_token> 复制） */
  baseAppToken: string;
  tableId: string;
  /** 用户身份 token（npm run oauth 后自动写入） */
  userAccessToken?: string;
}

// 从 src/index.ts 提取 execute（addField 拦截，同单测手法）
let capturedExecute: ((p: Record<string, unknown>, ctx: Record<string, any>) => Promise<any>) | undefined;
const { basekit } = require('@lark-opdev/block-basekit-server-api');
const origAddField = basekit.addField.bind(basekit);
basekit.addField = (cfg: any) => {
  capturedExecute = cfg.execute;
  origAddField(cfg);
};
require('../src/index');

async function main() {
  const cfg: LocalConfig = JSON.parse(readFileSync(join(__dirname, '..', 'config.local.json'), 'utf-8'));

  // 1. 取凭据：优先用户身份 token（个人版租户无法加应用协作者，用户即表所有者）
  //    无用户 token 时回退 tenant_access_token（企业版可用）
  let accessToken: string;
  if (cfg.userAccessToken) {
    accessToken = cfg.userAccessToken;
    console.log('使用 user_access_token（长度', accessToken.length, '）');
  } else {
    const tokenRes = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: cfg.appId, app_secret: cfg.appSecret }),
    });
    const tokenJson = (await tokenRes.json()) as Record<string, any>;
    if (!tokenJson.tenant_access_token) {
      console.error('获取 tenant_access_token 失败:', tokenJson);
      process.exit(1);
    }
    accessToken = tokenJson.tenant_access_token;
    console.log('使用 tenant_access_token（长度', accessToken.length, '）');
  }

  // 2. 构造生产形态 context（对齐 2026-10-13 凭据架构修复后的生产事实）：
  //    - 无 token/baseToken（生产 context 不携带，凭据由平台托管）
  //    - baseID 用假数字内部 id，确保 execute 不会偷用它当 parent_node
  //    - fetch 模拟平台授权注入层：第三参 authId 命中声明授权时自动带 Bearer（生产由平台代理注入）
  const context = {
    logID: 'local-real-test',
    baseID: '7395539782238404612',
    tableID: cfg.tableId,
    fetch: async (url: string, init?: any, authId?: string) => {
      let finalInit = init;
      if (authId) {
        if (authId !== 'feishu_user_auth') throw new Error(`未声明的授权 id: ${authId}`);
        finalInit = { ...init, headers: { ...(init?.headers || {}), Authorization: `Bearer ${accessToken}` } };
      }
      return fetch(url, finalInit);
    },
  };

  // 3. 三码型各跑一次完整闭环（baseLink = 生产表单粘贴的表格链接，这里用裸 token 形态）
  const cases: Array<[string, string, string]> = [
    ['ean13', '400638133393', 'EAN-13'],
    ['code128', 'ABC-1234567890', 'Code128'],
    ['qr', 'https://example.com/product/12345', 'QR'],
  ];

  for (const [mode, text, label] of cases) {
    console.log(`\n=== ${label} (${mode}: ${text}) ===`);
    const result = await capturedExecute!(
      { sourceField: [{ type: 'text', text }], baseLink: cfg.baseAppToken, mode, size: '400', errorCorrection: 'M' },
      context,
    );
    console.log('返回 code:', result.code);
    if (result.code === 0 && result.data.length > 0) {
      console.log('文件名:', result.data[0].name);
      console.log('contentType:', result.data[0].contentType);
      console.log('尺寸:', result.data[0].width, 'x', result.data[0].height);
      console.log('临时 URL:', result.data[0].content.slice(0, 120) + '...');
      // 4. 验证临时 URL 可直接 GET 下载（飞书转存要求）
      const dl = await fetch(result.data[0].content);
      const buf = Buffer.from(await dl.arrayBuffer());
      const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
      console.log('URL 可下载:', dl.status, isPng ? `PNG ${buf.length} bytes` : '非 PNG！');
      // 5. 顺便验证附件已在表格附件体系中（list records 看 file_token 存在）——此步留人工看表格
    } else {
      console.log('失败 data:', JSON.stringify(result.data));
    }
  }
}

main().catch((e) => {
  console.error('执行异常:', e);
  process.exit(1);
});
