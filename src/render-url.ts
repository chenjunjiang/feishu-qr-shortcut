// 渲染服务 URL 拼接（v4 render-url 架构核心）
// 官方 faas.md「返回附件字段」：attachment/url 的 content 必须是「可通过 http.Get
// 直接下载的公共资源 URL」，飞书平台服务端拉取后转存为持久附件。
// 沙箱不再生成/上传图片，因此无需任何授权与表格链接（对比 v3 凭据注入架构）
import type { CodeMode } from './validation';

/** 渲染服务地址（qr-render-api，Vercel；域名绑定与大陆直连验证见 qr-render-api/README.md） */
export const RENDER_BASE = 'https://qr.snapdiff.app/api/code';

export interface RenderUrlOptions {
  /** 尺寸档位：'300' | '400' | '500'（ean13 忽略） */
  size: string;
  /** QR 容错率：'L' | 'M' | 'Q' | 'H'（仅 qr 传递） */
  errorCorrection: string;
}

/** 拼渲染 URL。URLSearchParams 自动百分号编码（中文/换行/& 等特殊字符安全） */
export function buildRenderUrl(mode: CodeMode, data: string, opts: RenderUrlOptions): string {
  const params = new URLSearchParams();
  params.set('type', mode);
  params.set('data', data);
  if (mode === 'qr') {
    params.set('size', opts.size || '400');
    params.set('ec', opts.errorCorrection || 'M');
  } else if (mode === 'code128') {
    params.set('size', opts.size || '400');
  }
  // ean13 尺寸固定比例，无参数（与旧 codes.ts 行为一致）
  return `${RENDER_BASE}?${params.toString()}`;
}
