# 二维码·条形码活码生成器（飞书多维表格字段捷径）

将多维表格字段内容自动生成**二维码 / Code128 条形码 / EAN-13 商品条码**图片，写入附件字段。字段值变更时自动重新生成（活码）。无需任何授权或额外配置。

## 功能

| 码型 | 说明 | 输入要求 |
|---|---|---|
| QR 二维码 | 方形二维码，手机相机可扫 | 任意文本 ≤1000 字符（链接/文本/SN 码，支持中文） |
| Code128 条形码 | 一维条码，扫码枪可读 | 可打印 ASCII ≤80 字符 |
| EAN-13 商品条码 | 含校验位的标准商品条码（支持 69 码） | 12 位数字（自动补校验位）或 13 位（校验位验证） |

特性：

- **活码**：依赖「自动更新」机制，源字段值变化后附件自动更新
- **真图片附件**：生成 PNG 直接写入附件字段，单元格缩略图预览（非 SVG 文本/字符画）
- **零配置**：无授权、无账号、无额外步骤，选字段和码型即用（v4 起）
- **中文支持**：QR 可编码任意 UTF-8 文本
- **三语**：中文 / English / 日本語

## 架构（v4 render-url，2026-10-15）

官方 faas.md「返回附件字段」标准姿势：`attachment/url` 的 content 给「公共资源直链」，**飞书平台服务端拉取后转存为持久附件**。因此沙箱不生成、不上传图片：

```
字段值变更 → execute 校验入参 → 拼 https://qr.snapdiff.app/api/code?type=…&data=… → 返回 attachment/url
          → 飞书平台 GET 渲染服务 → PNG 转存为附件（此后不再依赖该 URL）
```

- 渲染服务：[qr-render-api](../qr-render-api/)（Vercel Node 函数，qrcode + bwip-js），校验规则与本包 validation.ts 逐条对齐
- 沙箱零凭据：无 authorizations、无上传闭环（v3 凭据注入架构已废弃——它使配置面板出现「关联账号 + 粘贴表格链接」两步，且个人开发者模式下授权关联失败）
- 隐私：字段内容仅用于本次即时渲染，渲染服务不存储、不落盘

## 开发

```bash
npm install
npm start        # 本地调试服务 :8080（配合「字段捷径开发助手」插件）
npm test         # vitest 单元测试（47 例）
npm run pack     # 打包 output/output_*.zip（上架提交物）
```

> 首次 `npm install` 后若 `npm run pack` 报 `Cannot find module '@bdeefe/feishu-devtools-core/...'`：CLI 的幽灵依赖（未声明却 require），从兄弟项目（如 `feishu_qr_scan_shortcut/node_modules/@lark-opdev/cli/node_modules/@bdeefe/`）复制同名目录即可，仅影响本机打包，不进产物。

## 目录

```
src/
  index.ts          # addField 注册：formItems(4 项) / execute / resultType(Attachment)
  render-url.ts     # 渲染服务 URL 拼接（v4 核心）
  validation.ts     # 输入校验（EAN-13 校验位 / Code128 ASCII / 长度 / 字段值归一化）
  i18n-messages.ts  # 三语文案（17 key）
test/               # 官方 dev 测试钩子
tests/              # vitest 单元测试
```

## 隐私与安全

- 字段内容仅用于即时渲染（URL 查询串携带、内存出图），渲染服务**不存储、不落盘**
- 无账号体系、无追踪埋点、无需用户授权
- 代码开源，可审查：github.com/chenjunjiang/feishu-qr-shortcut
