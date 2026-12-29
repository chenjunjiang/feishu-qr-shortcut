// 渲染核心单测：真库真渲染（非 mock），断言 PNG 结构/尺寸锚点/校验规则
import { describe, it, expect } from 'vitest';
import { renderCode, normalizeQuery, RenderError } from './render';

// PNG magic number：89 50 4E 47 0D 0A 1A 0A
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function isPng(buf: Buffer): boolean {
  return PNG_MAGIC.every((b, i) => buf[i] === b);
}

/** 从 PNG IHDR 段读宽高（固定偏移：宽 16-19，高 20-23） */
function pngSize(buf: Buffer): { width: number; height: number } {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const Q = (over: Partial<{ type: string; data: string; size: string; ec: string }> = {}) => ({
  type: 'qr',
  data: 'https://example.com/product/12345',
  size: '400',
  ec: 'M',
  ...over,
});

describe('normalizeQuery 入参校验（与捷径 validation.ts 同规则）', () => {
  it('未知码型 -> 400', () => {
    expect(() => normalizeQuery(Q({ type: 'pdf417' }))).toThrow(RenderError);
    try {
      normalizeQuery(Q({ type: 'pdf417' }));
    } catch (e) {
      expect((e as RenderError).status).toBe(400);
    }
  });

  it('空数据 -> 422；纯空白 -> 422', () => {
    expect(() => normalizeQuery(Q({ data: '' }))).toThrowError(/empty/);
    expect(() => normalizeQuery(Q({ data: '   ' }))).toThrowError(/empty/);
  });

  it('qr 中文/换行支持（URL 解码后的业务数据不做字符集限制）', () => {
    const q = normalizeQuery(Q({ data: '订单号 A-100\n仓库：华东' }));
    expect(q.mode).toBe('qr');
    expect(q.text).toBe('订单号 A-100\n仓库：华东');
  });

  it('qr 超 1000 字符 -> 422；size 档位外回退 400，ec 档位外回退 M', () => {
    expect(() => normalizeQuery(Q({ data: 'a'.repeat(1001) }))).toThrowError(/too long/);
    expect(normalizeQuery(Q({ size: '999' })).width).toBe(400);
    expect(normalizeQuery(Q({ ec: 'X' })).ec).toBe('M');
  });

  it('code128：中文/非 ASCII -> 422；size 300 -> scale 3', () => {
    expect(() => normalizeQuery(Q({ type: 'code128', data: '订单ABC' }))).toThrowError(/ASCII/);
    expect(() => normalizeQuery(Q({ type: 'code128', data: 'ABé' }))).toThrowError(/ASCII/);
    expect(normalizeQuery(Q({ type: 'code128', data: 'ABC-123', size: '300' })).scale).toBe(3);
  });

  it('ean13：12 位归一化保留；13 位校验位错误 -> 422；非数字 -> 422', () => {
    expect(normalizeQuery(Q({ type: 'ean13', data: '400638133393' })).text).toBe('400638133393');
    // 4006381333931 为合法 13 位（校验位 1）；末位 2 为错校验位
    expect(() => normalizeQuery(Q({ type: 'ean13', data: '4006381333932' }))).toThrowError(/check digit/);
    expect(() => normalizeQuery(Q({ type: 'ean13', data: '40063ab33393' }))).toThrowError(/digits/);
  });
});

describe('renderCode 真库渲染（PNG 结构与尺寸锚点）', () => {
  it('qr：400px 出 400x400 PNG', async () => {
    const buf = await renderCode(Q());
    expect(isPng(buf)).toBe(true);
    expect(pngSize(buf)).toEqual({ width: 400, height: 400 });
  });

  it('qr：中文内容可出图（UTF-8）', async () => {
    const buf = await renderCode(Q({ data: '仓库：华东-001' }));
    expect(isPng(buf)).toBe(true);
  });

  it('code128：出 PNG 且尺寸为正（已知锚点 scale3/h10 = 435x86，容差 ±2px）', async () => {
    const buf = await renderCode(Q({ type: 'code128', data: 'ABC-1234567890', size: '300' }));
    expect(isPng(buf)).toBe(true);
    const { width, height } = pngSize(buf);
    expect(Math.abs(width - 435)).toBeLessThanOrEqual(2);
    expect(Math.abs(height - 86)).toBeLessThanOrEqual(2);
  });

  it('ean13：includetext 出图，入参 12 位由 bwip 补校验位', async () => {
    const buf = await renderCode(Q({ type: 'ean13', data: '400638133393' }));
    expect(isPng(buf)).toBe(true);
    expect(pngSize(buf).width).toBeGreaterThan(0);
  });

  it('qr 内容超容量（640 个汉字 = 1280 UTF-8 字节 > H 级容量 1273）-> 422 业务错', async () => {
    // H 级 byte 模式容量约 1273 字节，汉字每字 3 字节；字符数 ≤1000 但字节数超容量
    await expect(renderCode(Q({ data: '仓'.repeat(640), ec: 'H' }))).rejects.toThrow(RenderError);
  });
});
