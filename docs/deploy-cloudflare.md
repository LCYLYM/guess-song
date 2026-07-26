# 部署到 Cloudflare

[中文](deploy-cloudflare.md) | [English](deploy-cloudflare.en.md)

Guess Song 使用一个 Cloudflare Worker 承载静态前端、HTTP API 和 WebSocket。每个房间对应一个 SQLite-backed `RoomDO`，全局房间索引由 `AdminDO` 管理。

## 1. 准备

- 一个启用了 Workers 的 Cloudflare 账户
- Node.js 20+ 与 pnpm 10+
- 已克隆的本仓库

```bash
pnpm install
npx wrangler login
npx wrangler whoami
```

`whoami` 必须显示你准备部署到的账户。CI 中请使用最小权限的 `CLOUDFLARE_API_TOKEN`，不要提交 token。

## 2. 使用唯一 Worker 名称

编辑 `wrangler.toml`：

```toml
name = "your-unique-guess-song"
```

仓库已经声明：

- `ROOM` -> `RoomDO`
- `ADMIN` -> `AdminDO`
- 两个 class 都使用 SQLite storage
- `dist/web` 作为 Workers Static Assets
- 未匹配路径回退到 SPA

首次部署会创建 Durable Object namespace。不要随意改 class 名；删除或迁移 Durable Object 可能影响已有房间数据。

## 3. 本地检查

```bash
pnpm check
pnpm deploy:dry-run
```

本地运行：

```bash
pnpm build:web
pnpm dev
```

打开 `http://127.0.0.1:8787`，至少创建一个房间并用另一个浏览器上下文加入。

## 4. 首次部署

```bash
pnpm deploy
```

Wrangler 会构建 Worker、上传 `dist/web` 并协调 Durable Object 声明。记录命令返回的 `workers.dev` 地址并检查：

```bash
curl https://your-worker.workers.dev/api/health
```

## 5. 设置 secrets

Admin token 是唯一建议立即配置的 secret：

```bash
npx wrangler secret put ADMIN_TOKEN
```

可选 provider 配置也建议作为 secret 写入，避免把私人服务地址和凭据提交进 Git：

```bash
npx wrangler secret put NCM_API
npx wrangler secret put NCM_PROXY_TOKEN
npx wrangler secret put BILI_API_PROXY
npx wrangler secret put BILI_PROXY_TOKEN
npx wrangler secret put ITUNES_PROXY
npx wrangler secret put SPOTIFY_CLIENT_ID
npx wrangler secret put SPOTIFY_CLIENT_SECRET
```

不配置这些可选项时，部分音乐来源可能只有元信息或不可播放。不要使用不受信任的公开反代承载账号 cookie。

## 6. 自定义域名

先确认 `workers.dev` 版本可用，再在 Cloudflare Dashboard 的 Worker `Settings > Domains & Routes` 中添加 Custom Domain。仓库不包含任何作者域名、zone id 或 account id。

## 7. 线上验收

```bash
SITE=https://your-worker.workers.dev pnpm test:e2e
```

该脚本会使用真实浏览器、创建房间并访问第三方音乐来源。线上运行前确认测试内容符合上游条款。至少手工检查：

1. 三个隔离浏览器能加入同一房间。
2. B 模式未揭晓前，房主响应里也没有真实歌名和提交者。
3. 刷新后能恢复当前播放和投票状态。
4. 揭晓后可生成并下载分享卡。

## 官方资料

- [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Durable Object class exports](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)
- [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
