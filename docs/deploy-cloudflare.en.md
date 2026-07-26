# Deploy to Cloudflare

[English](deploy-cloudflare.en.md) | [中文](deploy-cloudflare.md)

Guess Song uses one Cloudflare Worker for the static frontend, HTTP API, and WebSockets. Each room maps to a SQLite-backed `RoomDO`; `AdminDO` owns the active-room index.

## 1. Prerequisites

- A Cloudflare account with Workers enabled
- Node.js 20+ and pnpm 10+
- A local clone of this repository

```bash
pnpm install
npx wrangler login
npx wrangler whoami
```

`whoami` must show the intended account. Use a least-privilege `CLOUDFLARE_API_TOKEN` in CI and never commit it.

## 2. Choose a unique Worker name

Edit `wrangler.toml`:

```toml
name = "your-unique-guess-song"
```

The checked-in configuration binds `ROOM` to `RoomDO`, binds `ADMIN` to `AdminDO`, declares SQLite storage for both classes, publishes `dist/web` as static assets, and enables SPA fallback.

The first deployment provisions the Durable Object namespaces. Renaming or deleting a class later can affect stored room data.

## 3. Validate locally

```bash
pnpm check
pnpm deploy:dry-run
pnpm build:web
pnpm dev
```

Open `http://127.0.0.1:8787`, create a room, and join it from a second browser context.

## 4. First deployment

```bash
pnpm deploy
```

Wrangler uploads the Worker and `dist/web`, then reconciles the Durable Object declarations. Verify the returned URL:

```bash
curl https://your-worker.workers.dev/api/health
```

## 5. Add secrets

Configure an admin token immediately:

```bash
npx wrangler secret put ADMIN_TOKEN
```

Optional provider settings should also be secrets so private endpoints and credentials never enter Git:

```bash
npx wrangler secret put NCM_API
npx wrangler secret put NCM_PROXY_TOKEN
npx wrangler secret put BILI_API_PROXY
npx wrangler secret put BILI_PROXY_TOKEN
npx wrangler secret put ITUNES_PROXY
npx wrangler secret put SPOTIFY_CLIENT_ID
npx wrangler secret put SPOTIFY_CLIENT_SECRET
```

Without those optional adapters, some providers may return metadata only or no playable audio. Do not send account cookies through an untrusted public proxy.

## 6. Custom domain

Validate the `workers.dev` deployment first. Then add a Custom Domain from the Worker's `Settings > Domains & Routes` page. This repository intentionally contains no author domain, zone id, or account id.

## 7. Production check

```bash
SITE=https://your-worker.workers.dev pnpm test:e2e
```

The script creates a real room in real browsers and reaches a third-party music source. Confirm that this use complies with provider terms before running it. Manually verify viewer-specific secrecy, reconnect recovery, voting, reveal, auto-advance, and share-card export.

## Official references

- [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Durable Object class exports](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)
- [Workers secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
