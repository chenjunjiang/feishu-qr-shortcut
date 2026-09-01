// codes 码型分发单测：真库真渲染（非 mock），断言 PNG 结构与尺寸锚点
import { describe, it, expect } from 'vitest';
import { generateCode } from '../src/codes';

// PNG magic number：89 50 4E 47 0D 0A 1A 0A
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPng(buf: Buffer): boolean {
  return PNG_MAGIC.every((b, i) => buf[i] === b);
}

describe('generateCode（真库渲染）', () => {
  it('qr：400px 出 400x400 PNG', async () => {
    const r = await generateCode('qr', 'https://example.com/product/12345', { size: '400', errorCorrection: 'M' });
    expect(isPng(r.buffer)).toBe(true);
    expect(r.width).toBe(400);
    expect(r.height).toBe(400);
  });

  it('code128：出 PNG 且尺寸为正（已知锚点 scale3/h10 = 435x86，容差 ±2px）', async () => {
    const r = await generateCode('code128', 'ABC-1234567890', { size: '300', errorCorrection: 'M' });
    expect(isPng(r.buffer)).toBe(true);
    expect(Math.abs(r.width - 435)).toBeLessThanOrEqual(2);
    expect(Math.abs(r.height - 86)).toBeLessThanOrEqual(2);
  });

  it('ean13：fullCode 含校验位 4006381333931，includetext 出图', async () => {
    const r = await generateCode('ean13', '400638133393', { size: '400', errorCorrection: 'M' });
    expect(isPng(r.buffer)).toBe(true);
    expect(r.fullCode).toBe('4006381333931');
    expect(r.width).toBeGreaterThan(0);
    expect(r.height).toBeGreaterThan(0);
  });

  it('ean13 已知尺寸回归：默认 190x145，includetext 后 190x161（容差 ±2px）', async () => {
    const r = await generateCode('ean13', '400638133393', { size: '400', errorCorrection: 'M' });
    expect(Math.abs(r.width - 190)).toBeLessThanOrEqual(2);
    // includetext 使高度从 145 增至 161（SPEC 实测锚点）
    expect(Math.abs(r.height - 161)).toBeLessThanOrEqual(2);
  });

  it('size 三档影响 QR 尺寸：300/500', async () => {
    const r300 = await generateCode('qr', 'A001', { size: '300', errorCorrection: 'M' });
    const r500 = await generateCode('qr', 'A001', { size: '500', errorCorrection: 'M' });
    expect(r300.width).toBe(300);
    expect(r500.width).toBe(500);
  });

  it('非法输入由上层校验兜底：库层抛错向上传递', async () => {
    // EAN 13 位错误校验位直接传库会抛 bwipp 异常（本用例验证异常不被吞）
    await expect(
      generateCode('ean13', '4006381333932', { size: '400', errorCorrection: 'M' }),
    ).rejects.toThrow();
  });
});
