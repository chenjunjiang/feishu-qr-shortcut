// Vercel Node 函数：GET /api/code -> 码图 PNG
// 飞书字段捷径 attachment/url 的数据源（官方规范：content 必须是公共资源直链，
// 平台服务端 GET 本接口后转存为持久附件）。无鉴权、无状态、确定性输出
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { renderCode, RenderError } from '../lib/render';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // 平台侧只会 GET；其他方法直接拒绝
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }
  try {
    const png = await renderCode({
      type: String(req.query.type ?? 'qr'),
      data: String(req.query.data ?? ''),
      size: String(req.query.size ?? '400'),
      ec: String(req.query.ec ?? 'M'),
    });
    res.status(200);
    res.setHeader('Content-Type', 'image/png');
    // URL 确定性（同参数恒同图）可放心缓存；平台转存后即不再依赖本 URL
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.send(png);
  } catch (e) {
    if (e instanceof RenderError) {
      res.status(e.status).json({ error: e.message });
    } else {
      res.status(500).json({ error: 'render failed' });
    }
  }
}
