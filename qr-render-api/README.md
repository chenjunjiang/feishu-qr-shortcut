# qr-render-api

二维码/条形码即时渲染服务。飞书字段捷径「二维码·条形码活码生成器」（feishu_qr_shortcut）的图片数据源。

## 架构定位（2026-10-15 v4）

官方 faas.md「返回附件字段」规范：attachment/url 的 content 必须是「可通过 http.Get 直接下载的公共资源 URL」，**飞书平台服务端会拉取该 URL 并转存为持久附件**。因此捷径沙箱不需要（也不应该）在沙箱内生成+上传图片——直接返回本服务的渲染 URL 即可：

```
字段值变更 -> 捷径 execute 拼本服务 URL -> 返回 attachment/url
          -> 飞书平台 GET 本服务 -> PNG 转存为附件（此后不再依赖本 URL）
```

- 无凭据、无授权、无上传（对比旧 v3 架构：删掉了关联账号 + 粘贴表格链接两步配置）
- URL 确定性：同参数恒同图，可缓存（Cache-Control immutable）
- 隐私口径：字段内容仅用于即时渲染（URL 查询串携带、内存中出图），**不落盘、不存储、不入库**

## 接口

`GET /api/code?type=qr|code128|ean13&data=<内容>&size=300|400|500&ec=L|M|Q|H`

| 参数 | 必填 | 说明 |
|---|---|---|
| type | 否（默认 qr） | 码型 |
| data | 是 | 码内容；qr 支持 UTF-8（中文/换行）；code128 仅可打印 ASCII ≤80 字符；ean13 为 12/13 位数字（校验位自动验算/补齐） |
| size | 否（默认 400） | qr：像素宽（正方形）；code128：模块 scale（3/4/5）；ean13 忽略（固定比例） |
| ec | 否（默认 M） | qr 容错率 L/M/Q/H |

成功：`200 image/png`；失败：4xx JSON `{error}`。

## 本地验证

```bash
npm install
npm test        # vitest：真库渲染三码型 + 校验规则
npm run dev     # 起 http://localhost:3001
curl -s -o /tmp/qr.png "http://localhost:3001/api/code?type=qr&data=hello" && file /tmp/qr.png
curl -s -o /tmp/ean.png "http://localhost:3001/api/code?type=ean13&data=400638133393" && file /tmp/ean.png
curl -s "http://localhost:3001/api/code?type=code128&data=%E4%B8%AD%E6%96%87"   # 422 ASCII 拦截
```

## 部署（Vercel）+ 域名

1. `vercel --prod`（首次会询问项目名，建议 `qr-render`）
2. Vercel 后台 → 项目 Settings → Domains → 绑定 `qr.snapdiff.app`，照面板显示的**项目专属 CNAME** 去域名服务商加解析（非 cname.vercel-dns.com，大陆可达性经验见项目 CLAUDE.md）
3. 绑定后**断代理直连验证**：`curl -s -o /dev/null -w "%{http_code}" "https://qr.snapdiff.app/api/code?type=qr&data=ping"` 应 200

## 与捷径的版本对应

| 本服务 | 捷径版本 | 说明 |
|---|---|---|
| 渲染规则 v1 | feishu_qr_shortcut v4（render-url 架构） | 校验规则与捷径 validation.ts 逐条对齐，改任一侧必须双端同步跑测试 |
