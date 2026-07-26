# Contributing

Small, focused pull requests are welcome, especially around viewer-specific state tests, reconnect behavior, accessible room controls, and replaceable provider adapters.

Before opening a pull request:

```bash
pnpm install
pnpm typecheck
pnpm build:web
```

Use synthetic nicknames and public sample URLs in tests. Do not commit credentials, cookies, room exports, private proxy endpoints, browser profiles, or generated logs.
