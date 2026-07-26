# Privacy

Guess Song stores ephemeral room state in Cloudflare Durable Objects. A room may contain nicknames, avatar seeds, submitted music URLs, votes, scores, and short-lived authorization tokens.

- The browser keeps host/player tokens in `localStorage` for reconnect recovery.
- Viewer-specific state is produced on the server; unrevealed answers are not intentionally sent to unauthorized viewers.
- Provider credentials remain Worker secrets and are never returned to the browser.
- The repository contains no production room data, account identifiers, cookies, domains, or deployment credentials.
- Deployers control Cloudflare retention, logs, custom domains, and any optional music-provider adapter.

Do not use real names when a nickname is sufficient. A public deployment should publish a retention policy appropriate to its audience and jurisdiction.
