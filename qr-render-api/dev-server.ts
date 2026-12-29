// 本地验证服务：npx vite-node dev-server.ts 后 curl 出图
// 与 api/code.ts 共用同一渲染核心（lib/render），参数语义完全一致，用于部署前自测
import http from 'node:http';
import { renderCode, RenderError } from './lib/render';

const PORT = Number(process.env.PORT || 3001);

http
  .createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', `http://localhost:${PORT}`);
    // 与 api/code.ts 对齐：仅允许 GET（平台服务端拉取行为）
    if (req.method !== 'GET' && u.pathname === '/api/code') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'method not allowed' }));
      return;
    }
    if (u.pathname !== '/api/code') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    try {
      const png = await renderCode({
        type: u.searchParams.get('type') ?? 'qr',
        data: u.searchParams.get('data') ?? '',
        size: u.searchParams.get('size') ?? '400',
        ec: u.searchParams.get('ec') ?? 'M',
      });
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=86400, immutable',
      });
      res.end(png);
    } catch (e) {
      const status = e instanceof RenderError ? e.status : 500;
      const message = e instanceof RenderError ? e.message : 'render failed';
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: message }));
    }
  })
  .listen(PORT, () => {
    console.log(`qr-render dev server: http://localhost:${PORT}/api/code?type=qr&data=hello`);
    console.log(`ean13 example:       http://localhost:${PORT}/api/code?type=ean13&data=400638133393`);
  });
