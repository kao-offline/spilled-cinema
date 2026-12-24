# SpilledCinema

Read this guide before changing architecture, runtime, or deployment behavior.

## Application layout

- `spilled/app` is the main rebuilt SvelteKit UI. It is a standalone package, not a root npm workspace. The root `dev`, `build`, `check`, and `test` scripts target it.
- `spilled/app/src/hooks.server.ts` uses fixture data in Vite development by default. Set `SPILLED_API_ORIGIN` to proxy API requests to a compatible backend. Do not assume the legacy server API is compatible without checking the app's typed API client.
- `spilled/app/server` contains the standalone app server. Its production runtime can use packaged `spilled/core` and `spilled/media` builds; see `spilled/app/README.md`.
- `apps/dashboard` is the retained React/Vite legacy dashboard and existing deployment. Keep its deployment and compatibility paths intact unless a task explicitly requests a migration.
- `apps/server` is the local Node runtime on port 8787. `apps/gateway` brokers encrypted RPC, and `convex` is the control plane.
- `apps/extractor` contains the provider extraction UI and capture workflow; it is not the main library UI.
- Shared protocol, storage, security, and client packages live in `packages/`.

## Common commands

Run from the repository root:

| Task | Command |
|---|---|
| Install the main UI dependencies | `npm run install:web` |
| Start the main UI | `npm run dev` |
| Check the main UI | `npm run check` |
| Test the main UI | `npm test` |
| Build the main UI | `npm run build` |
| Start the legacy dashboard | `npm run dev:dashboard` |
| Start the old dashboard and extractor together | `npm run dev:legacy` |
| Run the local server | `npm run dev:server` |
| Build the Windows server installer | `npm run release:server-windows` |

The rebuilt UI's local Vite server uses fixtures unless `SPILLED_API_ORIGIN` is set. The README in each app is the source for package-specific commands.

## Network and playback invariants

- In `apps/server`, standard routes use `applyCors`; `/api/download-full/browser-file` uses `applyPermissiveCors`. Preserve the browser-file route's Range, Content-Length, Content-Range, Accept-Ranges, Content-Disposition, Content-Type, and Private-Network headers when changing either CORS path.
- Browser-file playback rewrites HLS playlist URLs through the proxy. Keep segment and variant requests on the same node origin and preserve Range behavior.
- Use the existing localhost probe cooldown in the legacy dashboard rather than adding uncached probes.
- Keep vault diagnostics behind `recordVaultInfo` and its development gate; do not add production `console.info` calls for vault operations.
- The node-direct phone-remote path is the preferred, unmetered flow; hosted Convex sessions are fallback. TV polling must go directly to Convex, not through the control-plane edge worker. Keep the remote routes' own CORS handling.
- Dockerized servers cannot use container loopback to reach the host IR receiver. Preserve the `SPILLED_REMOTE_RECEIVER_URL` configuration (`docker-compose.node.yml` uses `host.docker.internal`).

## Control plane and deployment

- Read `convex/_generated/ai/guidelines.md` before changing Convex code.
- Gateway heartbeats currently run every 30 seconds with a 90-second expiry (clamped to 30–300 seconds). Check the code before changing either side; keep the gateway interval and control-plane TTL aligned.
- Never deploy Convex, Workers, Vercel, or release installers without explicit user approval. Production Convex is `cheerful-lynx-4`; do not change deployment targets.
- Gateway and control-plane credentials are runtime secrets. Never commit them.
- Keep the current legacy dashboard deployment configuration until a separate, verified UI deployment migration is requested.

## Pointers

- Main UI: `spilled/app/README.md`
- Legacy dashboard: `apps/dashboard/README.md`
- Node setup and gateway: `docs/node-v2-setup.md`
- Capability verification: `docs/verification-system.md`
- Server routes and CORS: `apps/server/src/standalone.ts`, `apps/server/src/http-handlers.ts`
- Gateway link: `apps/gateway/src/index.ts`
- Control plane: `convex/http.ts`, `convex/controlPlane.ts`, `convex/schema.ts`
