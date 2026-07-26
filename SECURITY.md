# Security

Please report security issues privately through GitHub Security Advisories instead of opening a public issue.

## Important boundaries

- Treat `ADMIN_TOKEN`, host tokens, player tokens, provider credentials, and proxy tokens as secrets.
- Use HTTPS in production. WebSocket connections automatically follow the page protocol.
- Never place provider credentials or private proxy URLs in `wrangler.toml`, source code, screenshots, or issue logs.
- A custom music proxy expands the trust boundary. Authenticate it, restrict upstreams, and avoid logging account cookies or signed media URLs.
- Durable Object responses and broadcasts must stay viewer-specific. Changes to `room-do.ts` should be reviewed for answer leakage before release.

Supported security fixes target the latest `main` branch.
