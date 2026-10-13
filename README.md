# 二维码·条形码活码生成器（飞书多维表格字段捷径）

将多维表格字段内容自动生成**二维码 / Code128 条形码 / EAN-13 商品条码**图片，写入附件字段。字段值变更时自动重新生成（活码），纯飞书平台内闭环，无任何第三方服务与数据外发。

## 功能

| 码型 | 说明 | 输入要求 |
|---|---|---|
| QR 二维码 | 方形二维码，手机相机可扫 | 任意文本 ≤1000 字符（链接/文本/SN 码） |
| Code128 条形码 | 一维条码，扫码枪可读 | 可打印 ASCII ≤80 字符 |
| EAN-13 商品条码 | 含校验位的标准商品条码（支持 69 码） | 12 位数字（自动补校验位）或 13 位（校验位验证） |

特性：

- **活码**：依赖「自动更新」机制，源字段值变化后附件自动更新
- **真图片附件**：生成 PNG 直接写入附件字段，单元格缩略图预览（非 SVG 文本/字符画）
- **纯前端闭环**：码生成 + 附件上传全部在飞书 FaaS 沙箱与飞书 OpenAPI 内完成，无外部服务器、无数据外发
- **三语**：中文 / English / 日本語

## 技术栈

- `@lark-opdev/block-basekit-server-api`（FaaS 字段捷径，Node.js + TypeScript）
- `qrcode`（QR 生成）/ `bwip-js`（Code128 / EAN-13 生成）
- 附件闭环：`drive/v1/medias/upload_all` 上传 → `batch_get_tmp_download_url` 换临时下载链接 → `attachment/url` 返回
- 凭据架构：`addField` 声明 `authorizations`（feishu_user OAuth2），`context.fetch` 第三参由平台注入 user_access_token；上传 `parent_node` 的 app_token 由用户在配置表单粘贴表格链接提取（生产 context 无 token/baseToken，`baseID` 是无法定位表格的内部数字 id）

## 开发

```bash
npm install
npm start        # 本地调试服务（配合「字段捷径开发助手」插件）
npm test         # vitest 单元测试（61 例）
npm run pack     # 打包 output/output.zip（上架提交物）
```

## 目录

```
src/
  index.ts          # addField 注册：formItems / execute / resultType(Attachment)
  codes.ts          # 码型分发与 PNG 生成
  validation.ts     # 输入校验（EAN-13 校验位 / Code128 ASCII / 长度）
  i18n-messages.ts  # 三语文案
test/               # 官方 dev 钩子 + 真实凭据全链路验证脚本
tests/              # vitest 单元测试
```

## 隐私与安全

- 不采集、不上传任何用户数据到第三方；网络请求仅指向飞书官方域名（open.feishu.cn）
- 无账号体系、无追踪埋点
