// 飞书多维表格字段捷径：字段内容活码生成二维码/条形码图片附件
//
// 架构（2026-10-15 v4 render-url，官方 faas.md「返回附件字段」标准姿势）：
//  - attachment/url 的 content 要求「可通过 http.Get 直接下载的公共资源 URL」，
//    飞书平台服务端拉取后转存为持久附件（URL 后续不可达不影响已转存附件）
//  - 沙箱不再生成/上传图片：execute 校验入参后拼渲染服务 URL 直接返回，
//    因此无凭据、无授权、无需粘贴表格链接（对比 v3 凭据注入架构）
//  - 渲染服务：qr-render-api（Vercel，qr.snapdiff.app），校验规则与本包 validation.ts 对齐
import {
  basekit,
  FieldType,
  field,
  FieldComponent,
  FieldCode,
} from '@lark-opdev/block-basekit-server-api';
import { messages } from './i18n-messages';
import {
  normalizeSourceValue,
  validateQr,
  validateCode128,
  validateEan13,
  normalizeSelectValue,
  sanitizeFileName,
  CodeMode,
  ValidateResult,
} from './validation';
import { buildRenderUrl } from './render-url';

const { t } = field;

/** 校验失败 -> InvalidArgument（错误码 1254406，单元格显示配置错误） */
function invalid(r: Extract<ValidateResult, { ok: false }>) {
  return { code: FieldCode.InvalidArgument, data: [] };
}

basekit.addField({
  // 三语文案（17 key 全集，i18n-messages.ts）
  i18n: { messages },
  // 配置表单（v4：仅 4 项，无授权、无表格链接）
  formItems: [
    {
      key: 'sourceField',
      label: t('source'),
      component: FieldComponent.FieldSelect,
      props: {
        // CLI 运行时白名单仅允许 Text/Number/SingleSelect/MultiSelect/DateTime/Checkbox/Url/Attachment（AutoNumber 不在列，实测 dn() 校验）
        supportType: [FieldType.Text, FieldType.Url, FieldType.Number, FieldType.SingleSelect],
      },
      validator: { required: true },
    },
    {
      key: 'mode',
      label: t('mode'),
      component: FieldComponent.SingleSelect,
      props: {
        options: [
          { label: 'QR 二维码', value: 'qr' },
          { label: 'Code128 条形码', value: 'code128' },
          { label: 'EAN-13 商品条码', value: 'ean13' },
        ],
      },
      validator: { required: true },
    },
    {
      key: 'size',
      label: t('size'),
      component: FieldComponent.SingleSelect,
      props: {
        options: [
          { label: '小（300px）', value: '300' },
          { label: '中（400px）', value: '400' },
          { label: '大（500px）', value: '500' },
        ],
        defaultValue: '400',
      },
      validator: { required: false },
    },
    {
      key: 'errorCorrection',
      label: t('ecLevel'),
      component: FieldComponent.SingleSelect,
      props: {
        options: [
          { label: 'L 7%（内容长时用）', value: 'L' },
          { label: 'M 15%（推荐）', value: 'M' },
          { label: 'Q 25%（耐磨损）', value: 'Q' },
          { label: 'H 30%（最高）', value: 'H' },
        ],
        defaultValue: 'M',
      },
      validator: { required: false },
    },
  ],
  // 返回附件字段（单元格直接缩略图预览）
  resultType: { type: FieldType.Attachment },
  // execute 主流程：字段值 -> 校验 -> 拼渲染 URL -> 返回附件
  execute: async (
    formItemParams: Record<string, unknown>,
    context: Record<string, any>,
  ): Promise<{
    code: number;
    data: { name: string; content: string; contentType: string; width?: number; height?: number }[];
  }> => {
    // 官方 debugLog 口径：带 logID 的结构化日志（msg 字段不会展示给用户）
    const debugLog = (arg: unknown) => console.log(JSON.stringify({ arg, logID: context.logID }));

    try {
      // 入口日志：带 logID 便于线上排查（版本号随改动递增）
      debugLog({ step: 'start', v: 'v4-render-url' });
      // 1. 字段值归一化（空值返回空数据：空行不报错不生成，对齐公式字段行为）
      const src = normalizeSourceValue(formItemParams.sourceField);
      if (!src.ok) {
        // 空值与其他归一化失败区分：空值静默（Success + []），格式错误显式报
        if (src.i18nKey === 'errorEmpty') {
          return { code: FieldCode.Success, data: [] };
        }
        return invalid(src);
      }

      // 2. 表单参数归一化（SingleSelect 两形态：{value,label} 或 string）
      const mode = normalizeSelectValue(formItemParams.mode) as CodeMode;
      const size = normalizeSelectValue(formItemParams.size) || '400';
      const errorCorrection = normalizeSelectValue(formItemParams.errorCorrection) || 'M';

      // 3. 按码型校验（EAN-13 normalized 为 12 位）
      const validated =
        mode === 'qr'
          ? validateQr(src.normalized)
          : mode === 'code128'
            ? validateCode128(src.normalized)
            : validateEan13(src.normalized);
      if (!validated.ok) return invalid(validated);

      // 4. 完整码值与文件名（EAN-13 补校验位成 13 位，与图中数字一致便于人核对）
      const fullCode = validated.checkDigit
        ? validated.normalized + validated.checkDigit
        : validated.normalized;
      const fileName = `${sanitizeFileName(fullCode)}-label.png`;

      // 5. 拼渲染 URL 返回（官方规范：平台服务端拉取该公共 URL 转存为附件）
      const renderUrl = buildRenderUrl(mode, validated.normalized, { size, errorCorrection });
      debugLog({ step: 'render_url', mode });

      return {
        code: FieldCode.Success,
        data: [{ name: fileName, content: renderUrl, contentType: 'attachment/url' }],
      };
    } catch (e) {
      debugLog({ step: 'exception', error: String(e) });
      return { code: FieldCode.Error, data: [] };
    }
  },
});

export default basekit;
