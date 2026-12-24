# Web release connected to an existing API

This package contains the SvelteKit production UI and its HTTP proxy. It includes
the search popup, source filters, episode stills and performance fixes. Source
discovery and the library come from the API configured at startup.

The API must implement the app's typed contract, including `/api/session`,
`/api/providers`, `/api/feeds`, `/api/titles/*` and `/api/profiles/*`. The retained
Node dashboard API has a different contract and cannot be substituted directly.
The development bridge and Windows installer changes are not in this release.

## Prepare from source

Use a clean checkout of the web branch, with Node 22.21 or newer and `tar` on PATH:

```sh
npm ci --workspaces=false
npm run check
npm test
npm run build
npm run test:browser
npm run package:release
```

Run these commands in `spilled/app`; installation uses this app's lockfile.
The archive, extracted package and SHA-256
checksum appear under `release/`. No environment files, credentials, fixtures,
local media or node_modules are copied into it. This command prepares files only.
It rebuilds first so an old local build cannot be labelled with a newer commit.

## Run the extracted package

Install Node 22.21 or newer on the target. An npm install is unnecessary.
Put configuration outside the release folder, for example in `web.env`:

```dotenv
SPILLED_API_ORIGIN=http://127.0.0.1:3030
HOST=127.0.0.1
PORT=3000
```

The API address and port above are examples. Use the existing deployment's API
and an available port. Start from the extracted directory:

```sh
node --env-file=/path/to/web.env start.mjs
```

For a trusted reverse proxy, set `ORIGIN` to the external HTTPS site URL. Keep
the backend's allowed origin and passkey relying-party configuration consistent
with that URL. Browsers send API and media requests to the web site's origin;
the web server forwards them to `SPILLED_API_ORIGIN`.

Before enabling traffic, check `/health/live` and `/health/ready`, sign-in,
provider discovery, vault save/reload and Range playback using your own media.
Use a staging URL first so the existing site stays available. Record the runtime
and release path in the target machine's deployment registry, and retain its
previous release and configuration for rollback.

This archive does not replace the legacy dashboard deployment, publish an
installer, update a database, or change any live service by itself.
