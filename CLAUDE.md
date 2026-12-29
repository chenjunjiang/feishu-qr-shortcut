# feishu-qr-shortcut · 二维码·条形码活码捷径 + 渲染服务

产品形态: B端
项目阶段: 存量（已上架；商店材料在 store-assets/）

## 概述

飞书多维表格 FaaS 字段捷径：二维码·条形码活码生成器（本仓根，`@lark-opdev/block-basekit-server-api`，Node.js+TS，跑飞书沙箱）+ 配对渲染服务 `qr-render-api/`（qrcode+bwip-js，Vercel 托管 `qr.snapdiff.app`）。架构=「渲染 URL 直链」（官方 faas.md「返回附件字段」标准姿势）：捷径 execute 校验后拼渲染直链返回 `attachment/url`，飞书平台服务端拉取转存为真附件；沙箱零凭据零上传，内容瞬时处理不落盘。识别类需求在独立仓 feishu-qr-scan-shortcut（tmp_url 直拉，架构不同）。

## 快速命令

```bash
npm install && npm test          # 捷径 vitest 单测（47 例）
npm run typecheck && npm start   # 本地调试（配「字段捷径开发助手」）/ npm run dev / npm run pack
cd qr-render-api && npm install && npm test   # 渲染服务单测（11 例）
```

## 关键约定

- **渲染 URL 直链架构，勿加回 authorizations/上传闭环**（v3 凭据注入架构 2026-10-15 废弃：配置面板被迫两步、feishu_user 授权在个人开发者模式关联失败）
- 大陆可达性：`*.vercel.app` 被 DNS 污染——对外链接统一 `qr.snapdiff.app`，绑定后照抄 Vercel 面板**项目专属 CNAME**，发链接前断代理直连验证
- FieldSelect 文本字段传值 = 富文本段数组 `[{type:'text',text:'…'}]`；supportType 运行时白名单 8 种（无 AutoNumber）
- i18n 中/英/日三语（`src/i18n-messages.ts` 单文件）
- 校验/档位规则与渲染服务逐条对齐，**改任一侧双端同步跑测试**

## 流程

B端存量流程（需求澄清 → /opsx:propose → 门控 → writing-plans → executing-plans → 门控2 → 门控3 → 独立 Review → 授权 archive，见全局 CLAUDE.md 第四节）。本仓 git 即产品真源（2026-12-29 自 feishu_table 家族仓迁出，历史完整）；更早背景见工作区 `feishu_pro/docs/`（CONTEXT.md 系调研资料，过渡期指针）。
