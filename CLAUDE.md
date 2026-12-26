# CLAUDE.md

**Read `AGENTS.md` first** for the current architecture, app roles, and invariants.

The main rebuilt UI is `spilled/app`. Root `npm run dev`, `check`, `test`, and
`build` target it. `apps/dashboard` is the retained legacy dashboard; use
`npm run dev:dashboard` or `npm run dev:legacy` when a task explicitly targets
the old UI. Keep its deployment configuration intact unless a deployment
migration is requested.

When working on Convex code, also read
`convex/_generated/ai/guidelines.md` for Convex-specific rules.

| What | Command |
|------|---------|
| Main UI development | `npm run dev` |
| Main UI check / test / build | `npm run check`, `npm test`, `npm run build` |
| Legacy dashboard development | `npm run dev:dashboard` |
| Legacy dashboard and extractor | `npm run dev:legacy` |
| Server build | `npm run build -w @spilledcinema/server` |
| Server installer | `npm run dist:windows -w @spilledcinema/server-windows` |
| Gateway deployment | Only with explicit approval; see `AGENTS.md` |
| Control plane deployment | Only with explicit approval; see `AGENTS.md` |
