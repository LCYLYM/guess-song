# Guess Song

[中文](README.md) | [English](README.en.md)

把歌单藏进盲盒，让朋友用耳朵认人。Guess Song 是一个运行在 Cloudflare Workers 上的实时多人猜歌游戏：房主创建房间，大家匿名投歌、同步试听、投票猜歌单主人，揭晓后生成可下载的活动战报。

![Guess Song 首页](docs/images/home.png)

## 它不只是一个页面

最初我只是想做一个群友团建小游戏，但真正有意思的问题很快变成了：当每个人看到的真相不同，实时状态应该由谁裁剪？

- **A 模式 / 房主当 MC**：房主能组织播放顺序，不参与猜测。
- **B 模式 / 房主也玩**：连房主也看不到未揭晓的提交者和歌曲信息。
- **服务端保密**：Durable Object 按当前 viewer 生成状态，不把答案发给浏览器再靠 CSS 隐藏。
- **软同步播放**：服务端广播时间戳，重连客户端恢复到当前播放位置。
- **自动流程**：投歌、盲盒队列、投票、揭晓、下一首和 24 小时房间生命周期都由房间状态机管理。

![真实本地房间操作界面](docs/images/room.png)

## 分享卡

房间结束后可以从真实游戏状态生成 1080 x 1350 PNG 战报，不依赖截图拼接。

![活动分享卡](docs/images/share-card.png)

## 架构

```mermaid
flowchart LR
  A["React / Vite"] <-->|"HTTP + WebSocket"| B["Cloudflare Worker"]
  B --> C["RoomDO / 每个房间"]
  B --> D["AdminDO / 房间索引"]
  B --> E["可替换的音乐解析器"]
  C --> F["按 viewer 裁剪的状态"]
```

| 目录 | 职责 |
| --- | --- |
| `web/` | React 单页应用、房间交互、同步播放器与 Canvas 分享卡 |
| `worker/src/room-do.ts` | 房间状态机、权限裁剪、WebSocket 广播与持久化 |
| `worker/src/admin-do.ts` | 活跃房间索引和管理面 |
| `worker/src/parse/` | B站、网易云和 Spotify 的可选解析路径 |
| `worker/tests/live-game.mjs` | 三人真实浏览器流程与刷新恢复验证 |

## 本地运行

需要 Node.js 20+ 与 pnpm 10+。

```bash
pnpm install
pnpm build:web
pnpm dev
```

打开 `http://127.0.0.1:8787`。本地 Admin 功能可在未跟踪的 `.dev.vars` 中配置：

```dotenv
ADMIN_TOKEN=replace-with-a-long-random-value
```

开发前端时也可以分别运行 Worker 和 Vite：

```bash
pnpm dev:worker
pnpm dev:web
```

## 部署到 Cloudflare

项目使用一个 Worker 同时承载 API、WebSocket、两个 SQLite-backed Durable Objects 和 Vite 静态资源。完整去敏教程见 [Cloudflare 部署指南](docs/deploy-cloudflare.md)。最短路径如下：

```bash
pnpm install
npx wrangler whoami
pnpm check
pnpm deploy:dry-run
pnpm deploy
npx wrangler secret put ADMIN_TOKEN
```

部署前请把 `wrangler.toml` 中的 `name` 改为你账户下的唯一名称。`ADMIN_TOKEN` 和所有可选 provider 凭据必须通过 Wrangler secret 设置，不要写进仓库。

## 音乐来源与边界

- B站、网易云和 Spotify 的公开接口、页面结构、地区策略及防滥用规则可能变化。
- 默认部署不保证每个来源都能返回可播放音频；不可播放时仍可只返回元信息。
- `NCM_API`、`BILI_API_PROXY`、`ITUNES_PROXY` 等是可选的自有适配服务，不随仓库提供。
- 部署者必须自行确认音乐播放、公开表演、缓存和第三方 API 使用是否符合所在地法律与平台条款。

这不是音乐下载器，也不会把第三方凭据提交到客户端。更多说明见 [Privacy](PRIVACY.md) 与 [Security](SECURITY.md)。

## 验证

```bash
pnpm typecheck
pnpm build:web
SITE=http://127.0.0.1:8787 pnpm test:e2e
```

E2E 会创建真实房间并驱动三个隔离浏览器上下文。可用 `SONG_URL` 指定当前可访问的公开样例，受限网络下可用 `PLAYWRIGHT_PROXY` 指定浏览器代理。音乐解析依赖第三方网络，因此它不是离线单元测试。

## License

[MIT](LICENSE)
