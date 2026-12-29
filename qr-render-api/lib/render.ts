// 核心渲染：三码型入参校验 + PNG Buffer 生成
// 从捷径 feishu_qr_shortcut 平移而来，校验规则与捷径 validation.ts 逐条对齐（双端防御）：
// 捷径侧拦截并给用户看 i18n 文案，本服务侧兜底拒绝非法入参（不信任查询串）
// 官方依据：faas.md「返回附件字段」content 必须是「可通过 http.Get 直接下载的公共资源 URL」，
// 飞书平台服务端会拉取本服务响应并转存为持久附件，因此 URL 必须确定性（同参数恒同图）
import * as QRCode from 'qrcode';
import * as bwip from 'bwip-js';

export type CodeMode = 'qr' | 'code128' | 'ean13';

export interface RenderQuery {
  type: string;
  data: string;
  size: string;
  ec: string;
}

/** 带状态码的渲染错误（api/dev-server 层直接转 HTTP 响应） */
export class RenderError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** size 档位 -> bwip scale（1 模块 = scale 像素）映射，与捷径原 codes.ts 一致 */
const SCALE_MAP: Record<string, number> = { '300': 3, '400': 4, '500': 5 };
const SIZE_SET = new Set(['300', '400', '500']);
const EC_SET = new Set(['L', 'M', 'Q', 'H']);

/** EAN-13 校验位：前 12 位奇位×1 偶位×3 求和，补到 10 的倍数（GS1 标准，与捷径同算法） */
function ean13CheckDigit(d12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(d12[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return String((10 - (sum % 10)) % 10);
}

export interface NormalizedQuery {
  mode: CodeMode;
  /** qr/code128: trim 后文本；ean13: 恒 12 位（bwip 出图时自动补校验位） */
  text: string;
  /** qr: 像素宽（正方形） */
  width: number;
  /** code128: 模块像素 scale */
  scale: number;
  /** qr 容错率 */
  ec: 'L' | 'M' | 'Q' | 'H';
}

/** 查询串校验与归一化。非法入参抛 RenderError（422 业务错 / 400 协议错） */
export function normalizeQuery(raw: RenderQuery): NormalizedQuery {
  const mode = raw.type as CodeMode;
  if (mode !== 'qr' && mode !== 'code128' && mode !== 'ean13') {
    throw new RenderError(400, 'unknown type, expect qr | code128 | ean13');
  }
  const trimmed = (raw.data ?? '').trim();
  if (!trimmed) {
    throw new RenderError(422, 'empty data');
  }
  const size = SIZE_SET.has(raw.size) ? raw.size : '400';
  const ec = (EC_SET.has(raw.ec) ? raw.ec : 'M') as NormalizedQuery['ec'];

  if (mode === 'qr') {
    // QR 支持 UTF-8（中文/换行均可），只限长度（qrcode 库容量上限内再留余量）
    if (trimmed.length > 1000) {
      throw new RenderError(422, 'data too long (max 1000 chars)');
    }
    return { mode, text: trimmed, width: Number(size), scale: 0, ec };
  }
  if (mode === 'code128') {
    // Code128 仅可打印 ASCII（与捷径 validateCode128 同规则）
    if (trimmed.length > 80) {
      throw new RenderError(422, 'data too long (max 80 chars)');
    }
    for (let i = 0; i < trimmed.length; i++) {
      const c = trimmed.charCodeAt(i);
      if (c < 0x20 || c > 0x7e) {
        throw new RenderError(422, 'code128 supports printable ASCII only');
      }
    }
    return { mode, text: trimmed, width: 0, scale: SCALE_MAP[size], ec };
  }
  // ean13：12 位（补校验位）或 13 位（验校验位后剥末位），与捷径 validateEan13 同规则
  if (!/^\d{12,13}$/.test(trimmed)) {
    throw new RenderError(422, 'ean13 requires 12 or 13 digits');
  }
  const d12 = trimmed.length === 13 ? trimmed.slice(0, 12) : trimmed;
  if (trimmed.length === 13 && trimmed[12] !== ean13CheckDigit(d12)) {
    throw new RenderError(422, 'invalid ean13 check digit');
  }
  return { mode, text: d12, width: 0, scale: 0, ec };
}

/** 渲染主入口：校验 + 出图。库层异常（如 QR 内容超容量）统一转 422 */
export async function renderCode(raw: RenderQuery): Promise<Buffer> {
  let q: NormalizedQuery;
  try {
    q = normalizeQuery(raw);
  } catch (e) {
    if (e instanceof RenderError) throw e;
    throw new RenderError(422, 'invalid data for this code type');
  }
  try {
    if (q.mode === 'qr') {
      return await QRCode.toBuffer(q.text, {
        width: q.width,
        margin: 1,
        errorCorrectionLevel: q.ec,
        color: { dark: '#000000', light: '#ffffff' },
      });
    }
    if (q.mode === 'code128') {
      return await bwip.toBuffer({
        bcid: 'code128',
        text: q.text,
        scale: q.scale,
        height: 10, // 模块行数（非像素），实际像素高 = height × scale
        includetext: false,
      });
    }
    return await bwip.toBuffer({
      bcid: 'ean13',
      text: q.text,
      includetext: true, // 图下方显示 13 位数字便于人核对
      textxalign: 'center',
    });
  } catch {
    // 库层渲染失败（典型：QR 内容超出所选容错率容量）按业务错返回
    throw new RenderError(422, 'data exceeds capacity for this code type / error correction');
  }
}
