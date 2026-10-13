// 本地 OAuth 用户授权：换取 user_access_token 并写入 config.local.json
// 用法：npm run oauth → 浏览器打开打印的授权链接 → 同意后自动写入并退出
import { createServer } from 'http';
import { readFileSync, writeFileSync, chmodSync } from 'fs';
import { join } from 'path';

const cfgPath = join(__dirname, '..', 'config.local.json');
const cfg = JSON.parse(readFileSync(cfgPath, 'utf-8'));
const REDIRECT = 'http://localhost:9876/callback';

if (!cfg.appId || !cfg.appSecret) {
  console.error('请先在 config.local.json 填入 appId 与 appSecret');
  process.exit(1);
}

// scope：drive:drive（附件上传/下载）+ base 细粒度三件套（test:real A 组造/读记录、读字段元数据）
// + contact 三件套（工号转人员验证：contact.base 拿 ID、user.base 拿姓名、user.employee_id 拿工号）
// 注意：三个 base scope 需先在开发者后台「权限管理 > 用户身份权限」勾选（本应用后台已无旧版 bitable:app）
const authUrl =
  `https://open.feishu.cn/open-apis/authen/v1/authorize?app_id=${cfg.appId}` +
  `&redirect_uri=${encodeURIComponent(REDIRECT)}&scope=${encodeURIComponent('drive:drive base:table:read base:field:read base:record:retrieve base:record:create base:record:delete docx:document contact:contact.base:readonly contact:user.base:readonly contact:user.employee_id:readonly')}&state=qr-test`;

console.log('\n请在浏览器打开以下链接并同意授权：\n');
console.log(authUrl, '\n');

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '', 'http://localhost:9000');
  if (url.pathname !== '/callback') {
    res.writeHead(404).end('not found');
    return;
  }
  const code = url.searchParams.get('code');
  if (!code) {
    res.writeHead(400).end('missing code');
    return;
  }
  // 用授权码换 user_access_token
  const tokenRes = await fetch('https://open.feishu.cn/open-apis/authen/v2/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      client_id: cfg.appId,
      client_secret: cfg.appSecret,
      code,
      redirect_uri: REDIRECT,
    }),
  });
  const tokenJson = (await tokenRes.json()) as Record<string, any>;
  const userToken = tokenJson.access_token;
  if (!userToken) {
    res.writeHead(500).end('token exchange failed');
    console.error('换取 user_access_token 失败:', tokenJson);
    process.exit(1);
  }
  // 写入本地凭据文件（0600）
  cfg.userAccessToken = userToken;
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  chmodSync(cfgPath, 0o600);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<h2>授权成功，可以关闭此页面，回到终端继续。</h2>');
  console.log('user_access_token 已写入 config.local.json（长度', userToken.length, '）');
  server.close();
  process.exit(0);
});

server.listen(9876, () => console.log('本地回调服务已启动（:9876），等待授权...'));
