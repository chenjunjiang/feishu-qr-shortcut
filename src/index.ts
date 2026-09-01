// 飞书多维表格字段捷径：字段内容活码生成二维码/条形码图片附件
// 附件闭环：生成 Buffer -> uploadAttachments 得 file_token
//        -> batch_get_tmp_download_url 换 24h 临时 URL -> attachment/url 返回
import {
  basekit,
  FieldType,
  field,
  FieldComponent,
  FieldCode,
} from '@lark-opdev/block-basekit-server-api';
import { messages } from './i18n-messages';
import { generateCode, CodeMode, GenOptions } from './codes';
import {
  normalizeSourceValue,
  validateQr,
  validateCode128,
  validateEan13,
  normalizeSelectValue,
  sanitizeFileName,
  ValidateResult,
} from './validation';

const { t } = field;

// 域名白名单：附件上传（open.feishu.cn）与临时下载链接均走飞书官方域名
basekit.addDomainList(['feishu.cn', 'feishucdn.com', 'open.feishu.cn']);

/** 校验失败 -> InvalidArgument（错误码 1254406，单元格显示配置错误） */
function invalid(r: Extract<ValidateResult, { ok: false }>) {
  return { code: FieldCode.InvalidArgument, data: [] };
}

basekit.addField({
  // 三语文案（18 key 全集，i18n-messages.ts）
  i18n: { messages },
  // 配置表单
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
  // execute 主流程：字段值 -> 校验 -> 生成 -> 上传 -> 换临时 URL -> 返回附件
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
      debugLog({ step: 'start', v: 'v2' });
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

      // 4. 生成 PNG
      const gen = await generateCode(mode, validated.normalized, { size, errorCorrection } as GenOptions);

      // 5. 上传得 file_token：FieldContext 无 app.token/tenantAccessToken，SDK uploadAttachments 不可用（action 场景专用）。
      //    改用手动调 upload_all（Bearer context.token；parent_node 按 baseToken -> baseURL 解析 -> baseID 兜底）
      const fileName = `${sanitizeFileName(gen.fullCode)}-label.png`;
      let token = context.token as string | undefined;
      // 本地调试回退：调试助手 context 无凭据（disableCredential），从 config.local.json 读真实 token。
      // 该文件仅存在于开发者本机（gitignore 且不打入 output.zip），云端沙箱 require 失败自动走原逻辑，凭据不外泄。
      if (!token) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          const localCfg = require('../../../config.local.json');
          token = localCfg.userAccessToken || localCfg.tenantAccessToken;
          if (token) debugLog({ step: 'dev_credential_fallback' });
        } catch {
          /* 云端无此文件，忽略 */
        }
      }
      const baseUrlMatch = typeof context.baseURL === 'string'
        ? (context.baseURL as string).match(/\/base\/([A-Za-z0-9]+)/)?.[1]
        : undefined;
      let parentNode = (context.baseToken as string) || baseUrlMatch || (context.baseID as string);
      // 本地调试回退：调试 context 的 baseID 是内部 id 非 app_token，上传会失败，用 config.local.json 的 baseAppToken
      if (token && (context.disableCredential || !context.baseToken)) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          const localCfg = require('../../../config.local.json');
          if (localCfg.baseAppToken) parentNode = localCfg.baseAppToken;
        } catch {
          /* 云端无此文件，忽略 */
        }
      }
      if (!token || !parentNode) {
        debugLog({ step: 'no_credential', hasToken: !!token, hasParent: !!parentNode });
        return { code: FieldCode.Error, data: [] };
      }
      const boundary = '----qrshort' + Math.random().toString(36).slice(2);
      const CRLF = '\r\n';
      const head = Buffer.from(
        `--${boundary}${CRLF}Content-Disposition: form-data; name="file_name"${CRLF}${CRLF}${fileName}${CRLF}` +
        `--${boundary}${CRLF}Content-Disposition: form-data; name="parent_type"${CRLF}${CRLF}bitable_file${CRLF}` +
        `--${boundary}${CRLF}Content-Disposition: form-data; name="parent_node"${CRLF}${CRLF}${parentNode}${CRLF}` +
        `--${boundary}${CRLF}Content-Disposition: form-data; name="size"${CRLF}${CRLF}${gen.buffer.length}${CRLF}` +
        `--${boundary}${CRLF}Content-Disposition: form-data; name="file"; filename="${fileName}"${CRLF}Content-Type: image/png${CRLF}${CRLF}`,
      );
      const tail = Buffer.from(`${CRLF}--${boundary}--${CRLF}`);
      const body = Buffer.concat([head, gen.buffer, tail]);
      const upRes = await context.fetch('https://open.feishu.cn/open-apis/drive/v1/medias/upload_all', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body,
      });
      const upJson = await upRes.json();
      const fileToken = upJson?.data?.file_token;
      if (!fileToken) {
        debugLog({ step: 'upload_failed', status: upRes.status, body: JSON.stringify(upJson).slice(0, 500) });
        return { code: FieldCode.Error, data: [] };
      }

      // 6. file_token -> 24h 临时下载 URL（飞书拉取后转存为持久附件，URL 过期不影响已存附件）
      const urlRes = await context.fetch(
        `https://open.feishu.cn/open-apis/drive/v1/medias/batch_get_tmp_download_url?file_tokens=${fileToken}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const urlJson = await urlRes.json();
      const tmpUrl = urlJson?.data?.tmp_download_urls?.[0]?.tmp_download_url;
      if (!tmpUrl) {
        debugLog({ step: 'tmp_url_failed', status: urlRes.status, body: JSON.stringify(urlJson).slice(0, 500) });
        return { code: FieldCode.Error, data: [] };
      }

      // 7. attachment/url 返回（content 必须是可直接 GET 的 URL，不支持 base64）
      return {
        code: FieldCode.Success,
        data: [{ name: fileName, content: tmpUrl, contentType: 'attachment/url', width: gen.width, height: gen.height }],
      };
    } catch (e) {
      debugLog({ step: 'exception', error: String(e) });
      return { code: FieldCode.Error, data: [] };
    }
  },
});

export default basekit;
