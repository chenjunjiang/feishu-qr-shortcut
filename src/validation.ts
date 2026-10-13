// 三码型输入校验与字段值归一化（纯函数，无副作用，全部可单测）
// 错误文案不进这层：返回 i18nKey，execute 层查表翻译

/** 校验结果：成功带归一化文本（EAN 时附校验位），失败带 i18n key 与插值参数 */
export type ValidateResult =
  | { ok: true; normalized: string; checkDigit?: string }
  | { ok: false; i18nKey: string; params?: Record<string, string> };

/** EAN-13 校验位：前 12 位奇位×1 偶位×3 求和，补到 10 的倍数（GS1 标准） */
export function ean13CheckDigit(d12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(d12[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return String((10 - (sum % 10)) % 10);
}

/** 字段值归一化：string/number 直转；富文本段数组 [{type:'text',text:'...'}] 拼接；对象按 value/link/text 取；未知结构拒绝（防 [object Object]） */
export function normalizeSourceValue(v: unknown): ValidateResult {
  if (v === null || v === undefined) {
    return { ok: false, i18nKey: 'errorEmpty' };
  }
  if (typeof v === 'string') {
    return { ok: true, normalized: v };
  }
  if (typeof v === 'number') {
    return { ok: true, normalized: String(v) };
  }
  // 飞书文本/Url 字段的 FieldSelect 运行时形态：富文本段数组
  if (Array.isArray(v)) {
    if (v.length === 0) {
      return { ok: false, i18nKey: 'errorEmpty' };
    }
    const parts: string[] = [];
    for (const seg of v) {
      if (typeof seg === 'string') {
        parts.push(seg);
      } else if (seg && typeof seg === 'object' && typeof (seg as Record<string, unknown>).text === 'string') {
        parts.push((seg as Record<string, unknown>).text as string);
      } else {
        return { ok: false, i18nKey: 'errorFieldValueFormat' };
      }
    }
    return { ok: true, normalized: parts.join('') };
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.value === 'string') return { ok: true, normalized: o.value };
    if (typeof o.value === 'number') return { ok: true, normalized: String(o.value) };
    if (typeof o.link === 'string') return { ok: true, normalized: o.link };
    if (typeof o.text === 'string') return { ok: true, normalized: o.text };
    return { ok: false, i18nKey: 'errorFieldValueFormat' };
  }
  return { ok: false, i18nKey: 'errorFieldValueFormat' };
}

/** QR 校验：trim 后非空且 ≤1000 字符 */
export function validateQr(text: string): ValidateResult {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, i18nKey: 'errorEmpty' };
  if (trimmed.length > 1000) return { ok: false, i18nKey: 'errorTooLong' };
  return { ok: true, normalized: trimmed };
}

/** Code128 校验：≤80 字符且仅可打印 ASCII（0x20-0x7E），中文等非 ASCII 拒绝 */
export function validateCode128(text: string): ValidateResult {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, i18nKey: 'errorEmpty' };
  if (trimmed.length > 80) return { ok: false, i18nKey: 'errorTooLong' };
  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) {
      return { ok: false, i18nKey: 'errorCode128Ascii' };
    }
  }
  return { ok: true, normalized: trimmed };
}

/** EAN-13 校验：12 位纯数字（补校验位）或 13 位（验校验位后剥末位）；其余拒绝 */
export function validateEan13(text: string): ValidateResult {
  const trimmed = text.trim();
  if (!/^\d{12,13}$/.test(trimmed)) {
    return { ok: false, i18nKey: 'errorEanInvalid' };
  }
  const d12 = trimmed.length === 13 ? trimmed.slice(0, 12) : trimmed;
  const expected = ean13CheckDigit(d12);
  if (trimmed.length === 13 && trimmed[12] !== expected) {
    return { ok: false, i18nKey: 'errorEanCheck', params: { expected } };
  }
  // normalized 恒为 12 位（传给 bwip 由其补校验位出图）
  return { ok: true, normalized: d12, checkDigit: expected };
}

/** 提取多维表格 app_token：支持完整链接（.../base/TOKEN?table=...）或裸 token。
 *  生产 context 只有 baseID（数字，官方明示无法定位具体表格），upload_all 的 parent_node
 *  必须是 app_token（官方素材概述文档），只能由用户在配置表单粘贴表格链接获得 */
export function extractAppToken(input: string): string | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;
  const linkMatch = trimmed.match(/\/base\/([A-Za-z0-9]+)/);
  if (linkMatch) return linkMatch[1];
  // 裸 token：字母开头的字母数字串（app_token 形如 Pc9OpwAV4nLdU7lTy71t6Kabcef），排除纯数字 baseID；
  // 显式拒绝飞书其他 id 约定前缀（tbl 表 / vew 视图 / rec 记录 / fld 字段），防用户误填
  if (/^(tbl|vew|rec|fld)[A-Za-z0-9]*$/.test(trimmed)) return null;
  if (/^[A-Za-z][A-Za-z0-9]{14,}$/.test(trimmed)) return trimmed;
  return null;
}

/** SingleSelect 表单值归一化：{value,label} 对象或字符串两形态（竞品 wwushi 踩坑点） */
export function normalizeSelectValue(v: unknown): string {
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    if (o.value !== undefined) return String(o.value);
    if (o.label !== undefined) return String(o.label);
    return '';
  }
  return v === null || v === undefined ? '' : String(v);
}

/** 附件文件名 sanitize：URL 剥协议头、去路径/换行/Windows 保留字符，截断 40 字符（防附件名注入） */
export function sanitizeFileName(text: string): string {
  const cleaned = text
    .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '') // URL 协议头（https:// 等），避免文件名变成一坨字符
    .replace(/[/\\]/g, '-') // 路径分隔转为连字符，保留可读性
    .replace(/[\r\n]+/g, ' ') // 换行折叠为空格
    .replace(/[?*:<>|"]/g, '') // Windows 保留字符
    .replace(/\s+/g, ' ') // 连续空白折叠
    .trim();
  return Array.from(cleaned).slice(0, 40).join('');
}
