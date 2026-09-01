// 码型分发：按 mode 调 qrcode 或 bwip-js 生成 PNG Buffer，尺寸从 IHDR 读取
import * as QRCode from 'qrcode';
import * as bwip from 'bwip-js';
import { ean13CheckDigit } from './validation';

export type CodeMode = 'qr' | 'code128' | 'ean13';

export interface GenOptions {
  /** 尺寸档位：'300' | '400' | '500' */
  size: string;
  /** QR 容错率：'L' | 'M' | 'Q' | 'H'（仅 qr 模式读取） */
  errorCorrection: string;
}

export interface GenResult {
  buffer: Buffer;
  /** PNG 实际宽（IHDR 读取，非预计算） */
  width: number;
  /** PNG 实际高 */
  height: number;
  /** 完整码值（EAN-13 时含校验位 13 位；其余等于入参文本） */
  fullCode: string;
}

/** size 档位 -> bwip scale（1 模块 = scale 像素）映射 */
const SCALE_MAP: Record<string, number> = { '300': 3, '400': 4, '500': 5 };

/** 从 PNG Buffer 的 IHDR 段读取宽高（固定偏移：宽 16-19，高 20-23） */
function readPngSize(buf: Buffer): { width: number; height: number } {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** 码型分发主入口。库层异常原样上抛，由 execute 层统一 catch 转 FieldCode.Error */
export async function generateCode(mode: CodeMode, text: string, opts: GenOptions): Promise<GenResult> {
  if (mode === 'qr') {
    // text 已经过 validation.normalizeSourceValue + validateQr 归一化
    const buffer = await QRCode.toBuffer(text, {
      width: Number(opts.size) || 400,
      margin: 1,
      errorCorrectionLevel: opts.errorCorrection as QRCode.QRCodeErrorCorrectionLevel,
      color: { dark: '#000000', light: '#ffffff' },
    });
    const { width, height } = readPngSize(buffer);
    return { buffer, width, height, fullCode: text };
  }

  if (mode === 'code128') {
    const scale = SCALE_MAP[opts.size] ?? 4;
    const buffer = await bwip.toBuffer({
      bcid: 'code128',
      text,
      scale,
      height: 10, // 模块行数（非像素），实际像素高 = height × scale
      includetext: false,
    });
    const { width, height } = readPngSize(buffer);
    return { buffer, width, height, fullCode: text };
  }

  // ean13：入参为 12 位（validation 已归一化剥校验位），bwip 自动补校验位出图
  const buffer = await bwip.toBuffer({
    bcid: 'ean13',
    text,
    includetext: true, // 图下方显示 13 位数字便于人核对
    textxalign: 'center',
  });
  const { width, height } = readPngSize(buffer);
  return { buffer, width, height, fullCode: text + ean13CheckDigit(text) };
}
