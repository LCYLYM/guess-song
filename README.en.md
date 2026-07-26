# Guess Song

[English](README.en.md) | [中文](README.md)

Hide a playlist in a blind box and let your friends identify each other by ear. Guess Song is a real-time multiplayer game on Cloudflare Workers: create a room, submit tracks anonymously, listen in sync, vote for the owner, reveal the answer, and export a shareable room report.

![Guess Song home screen](docs/images/home.png)

## More than a party screen

The interesting engineering question is not the form. It is who gets to see which truth while the room is live.

- **Mode A / host as MC:** the host controls the queue and does not guess.
- **Mode B / host also plays:** even the host cannot see an unrevealed submitter or track.
- **Server-side secrecy:** the Durable Object builds a viewer-specific state instead of shipping answers to the browser and hiding them with CSS.
- **Soft-synchronized audio:** clients align to a server timestamp and recover the current position after reconnecting.
- **Room state machine:** submission, blind queue slots, voting, reveal, auto-advance, and the 24-hour lifecycle live in one room-owned state machine.

![Local room workflow](docs/images/room.png)

## Share card

The app renders a 1080 x 1350 PNG report from real room state, without stitching together UI screenshots.

![Room share card](docs/images/share-card.png)

## Architecture

```mermaid
flowchart LR
  A["React / Vite"] <-->|"HTTP + WebSocket"| B["Cloudflare Worker"]
  B --> C["RoomDO / one per room"]
  B --> D["AdminDO / room index"]
  B --> E["Replaceable music parsers"]
  C --> F["Viewer-specific state"]
```

| Path | Responsibility |
| --- | --- |
| `web/` | React SPA, room interactions, synchronized audio, and Canvas share cards |
| `worker/src/room-do.ts` | Room state machine, authorization views, WebSocket broadcast, and storage |
| `worker/src/admin-do.ts` | Active-room index and administration |
| `worker/src/parse/` | Optional Bilibili, NetEase Cloud Music, and Spotify paths |
| `worker/tests/live-game.mjs` | Three-browser workflow and reconnect recovery |

## Run locally

Requires Node.js 20+ and pnpm 10+.

```bash
pnpm install
pnpm build:web
pnpm dev
```

Open `http://127.0.0.1:8787`. Configure local admin access in an untracked `.dev.vars` file:

```dotenv
ADMIN_TOKEN=replace-with-a-long-random-value
```

For split frontend development, run `pnpm dev:worker` and `pnpm dev:web` in separate terminals.

## Deploy to Cloudflare

One Worker serves the API, WebSockets, two SQLite-backed Durable Objects, and the Vite assets. See the [Cloudflare deployment guide](docs/deploy-cloudflare.en.md) for the sanitized walkthrough.

```bash
pnpm install
npx wrangler whoami
pnpm check
pnpm deploy:dry-run
pnpm deploy
npx wrangler secret put ADMIN_TOKEN
```

Set a unique Worker `name` in `wrangler.toml`. Store every credential and optional provider endpoint with Wrangler secrets, never in the repository.

## Music-provider boundaries

- Public endpoints, page formats, regional policies, and anti-abuse controls can change.
- A default deployment cannot guarantee playable audio for every provider; metadata-only results are valid fallbacks.
- Optional adapters such as `NCM_API`, `BILI_API_PROXY`, and `ITUNES_PROXY` are not bundled.
- Deployers are responsible for complying with local law and provider terms for playback, public performance, caching, and API use.

This is not a music downloader, and provider credentials are never sent to the browser. See [Privacy](PRIVACY.md) and [Security](SECURITY.md).

## Verification

```bash
pnpm typecheck
pnpm build:web
SITE=http://127.0.0.1:8787 pnpm test:e2e
```

The E2E test drives three isolated browser contexts through a real room. Use `SONG_URL` to select a currently reachable public sample and `PLAYWRIGHT_PROXY` for browser traffic on restricted networks. Music parsing depends on third-party network behavior and is not an offline unit test.

## License

[MIT](LICENSE)
