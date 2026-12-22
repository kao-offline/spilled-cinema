# @spilled/core

Accounts, sessions, passkeys, profiles and watch progress for Spilled Cinema. It answers the same paths with the same JSON and status codes as the Rust server, and keeps everything in one SQLite file, `core.db`.

```sh
npm install
npm run build
npm test
npm run bench
```

Needs Node 22.21 or newer.

## Wiring it into a server

```ts
import { createServer } from "node:http";
import { createCore, createPipeline, loadEnvFiles, optionsFromEnv, toNodeListener } from "@spilled/core";

loadEnvFiles();
const core = await createCore({ ...optionsFromEnv(), relink: media.relink });
const handle = createPipeline({
  core,
  services: [media],
  pages: (request, ctx) => renderPage(request, ctx),
});
createServer(toNodeListener(handle)).listen(3030, () => core.listening());
```

`createPipeline` runs the access guard, then core's and the other packages' handlers, then the pages. **Pages that load data while rendering must send those requests through `handle` too**, with the visitor's cookie. Calling a package's `handle` directly skips the guard.

Compress pages in the server entry if you like, but leave answers alone that already have a `content-encoding`, and never compress `text/event-stream`.

`relink(items)` finds the sites that carry each saved title and returns `{ linked, updates: [{ item, patch }] }`. Core calls it 20 seconds after start, then daily, and on `POST /api/library/link`. Without it that route answers 503.

## Settings

| Variable | Purpose |
|---|---|
| `SPILLED_DATA_PATH` | Folder for `core.db`. Default `data`. |
| `SPILLED_NODE_NAME`, `SPILLED_NODE_MODE`, `SPILLED_PUBLIC_URL`, `SPILLED_NETWORK_NAME` | Used once, for a new folder. Afterwards the owner's Settings page counts. |
| `SPILLED_PASSWORD` | Creates an owner called `admin` when there is no account yet. |
| `SPILLED_VERIFY_LOGIN`, `SPILLED_VERIFY_PASSWORD` | Keeps a member account for the service that checks this server. |
| `SPILLED_TRUSTED_PROXIES` | Addresses or ranges of your reverse proxy or tunnel, comma separated. Only these may say who the visitor is. Without it, everyone behind the proxy shares one login limit. |
| `SPILLED_ENV_FILE` | File with `KEY=value` lines. Default: `.env.local` and `.env` in the working directory. |

## Added on top of the Rust routes

| Route | Why |
|---|---|
| `PATCH /api/profiles/{id}/list` with `{ "set": [title…], "remove": [title…] }` | Changes only the named titles. `PUT` replaces the whole list, so two devices saving at once lose one of the changes. |
| `GET /api/passkey/credentials`, `DELETE /api/passkey/credentials/{id}` | Removing the passkey of a lost phone. |
| `ETag` on `GET /api/profiles/{id}/state` | A visit without news costs a 304. |

## Stricter than the Rust server

- Requests that change something are refused when another site caused them (`Sec-Fetch-Site`, else `Origin`).
- Failed logins are counted before the password check, so guesses sent at once can't get around the limit. Changing a password is limited too.
- Unknown logins take as long as wrong passwords.
- Progress stamped in the future is stored as "now", so a device with a fast clock can't block the others.
- Only a few password checks run at once, because each needs 64 MiB.
