# @spilled/core

Accounts, sessions, passkeys, profiles, watch progress, the network between servers and the phone remote for Spilled Cinema. It answers the same paths with the same JSON and status codes as the Rust server, and keeps everything in one SQLite file, `core.db`.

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
import type { AddressInfo } from "node:net";
import { createCore, createPipeline, loadEnvFiles, optionsFromEnv, toNodeListener } from "@spilled/core";

loadEnvFiles();
const core = await createCore({ ...optionsFromEnv(), relink: media.relink });
const handle = createPipeline({
  core,
  services: [media],
  pages: (request, ctx) => renderPage(request, ctx),
});
const server = createServer(toNodeListener(handle));
server.listen(3030, () => core.listening(server.address() as AddressInfo));
```

`createPipeline` first settles whether a request belongs to another server in the network, then runs the access guard, then core's and the other packages' handlers, then the pages. **Pages that load data while rendering must send those requests through `handle` too**, with the visitor's cookie. Calling a package's `handle` directly skips the guard.

Compress pages in the server entry if you like, but leave answers alone that already have a `content-encoding`, and never compress `text/event-stream`.

`core.guestsSeeLibrary()` says whether visitors without an account may see the library right now. Pass it to media as `guestsSeeLibrary: () => core.guestsSeeLibrary()`.

`relink(items)` finds the sites that carry each saved title and returns `{ linked, updates: [{ item, patch }] }`. Core calls it 20 seconds after start, then daily, and on `POST /api/library/link`. Without it that route answers 503.

## Settings

| Variable | Purpose |
|---|---|
| `SPILLED_DATA_PATH` | Folder for `core.db`. Default `data`. |
| `SPILLED_NODE_NAME`, `SPILLED_NODE_MODE`, `SPILLED_PUBLIC_URL`, `SPILLED_NETWORK_NAME` | Used once, for a new folder. Afterwards the owner's Settings page counts. |
| `SPILLED_PASSWORD` | Creates an owner called `admin` when there is no account yet. |
| `SPILLED_VERIFY_LOGIN`, `SPILLED_VERIFY_PASSWORD` | Keeps a member account for the service that checks this server. |
| `SPILLED_TRUSTED_PROXIES` | Addresses or ranges of your reverse proxy or tunnel, comma separated. Only these may say who the visitor is. Without it, everyone behind the proxy shares one login limit. |
| `SPILLED_HUB` | The server that leads the network, for example `https://cinema.example`. **Nothing is built in**, unlike the Rust server: without it this server stays out of the network. Leave it empty on the hub itself. |
| `SPILLED_TUNNEL=cloudflared`, `SPILLED_CLOUDFLARED` | Opens a free Cloudflare tunnel, for a server without an address of its own; the second is the path to the program. |
| `SPILLED_DNS=system` | Looks names up with the system's DNS only. Otherwise other servers' names are asked over HTTPS first. |
| `SPILLED_ALLOW_PRIVATE_PROXY=1` | Lets other servers have private addresses and plain http. Only for trying the network out on one computer. |
| `SPILLED_REMOTE_RECEIVER_URL` / `_PORT` | Health address of the infrared receiver. Default `http://127.0.0.1:8765/health`. |
| `SPILLED_ENV_FILE` | File with `KEY=value` lines. Default: `.env.local` and `.env` in the working directory. |

Running it in a container, switching over from the Rust server and switching back: [DEPLOY.md](DEPLOY.md).

## Bringing data over from an older server

```sh
SPILLED_DATA_PATH=/data npx spilled-data import /old/data --dry-run   # only counts
SPILLED_DATA_PATH=/data npx spilled-data import /old/data
```

The folder is the Rust server's data folder (`accounts.json`…) or the first version's (`node.db`…). It is only read. Accounts, passwords, sessions, passkeys, profiles, progress, saved titles, favourites and artwork choices come along, and nobody has to sign in again.

- **It can run again**, also while either server is running, to fetch what happened there since. Progress keeps the newest entry of both. For everything else, a change made only there arrives, a change made here stays, and what was deleted here doesn't come back. An account removed there is disabled here.
- **It is all or nothing.** A damaged file, or two separate accounts with the same login, stops it before anything is written.
- `artwork.json` and `links.json` are placed next to `core.db` in the format they always had, for the media package. Downloaded videos and their `downloads.json` are in the vault folder, which this command doesn't touch.

`npx spilled-data export /new/folder` writes everything back in the Rust server's format, including sessions made here. To move forward again after that, import into a new, empty folder.

## Added on top of the Rust routes

| Route | Why |
|---|---|
| `PATCH /api/profiles/{id}/list` with `{ "set": [title…], "remove": [title…] }` | Changes only the named titles. `PUT` replaces the whole list, so two devices saving at once lose one of the changes. |
| `GET /api/passkey/credentials`, `DELETE /api/passkey/credentials/{id}` | Removing the passkey of a lost phone. |
| `GET /api/remote/watch?token=` | Server-sent `state` events, so the phone shows what is playing without asking every two seconds. |
| `ETag` on `GET /api/profiles/{id}/state` | A visit without news costs a 304. |

## The network between servers

A server with `SPILLED_HUB` and a public address announces itself to the hub every five minutes. On the hub's site:

- Signing in as `username.servername` signs in on that server. The hub keeps that server's session and passes the requests on; the browser only gets a random id.
- A signed-out visitor of a private hub browses through a public server, as far as that server lets guests. One visitor stays with one server, and moves on when it stops answering.

Browsers only ever talk to the site they opened. The other servers belong to strangers, so:

- Private addresses are refused when connecting, on the address actually used. Redirects are refused.
- Cookies, unknown headers, pages and scripts from another server never reach the browser. What does get through is sandboxed.
- A visitor's cookies, address and referrer are not passed on.
- A login that exists here always means the account here, also with a dot in it, so its password never goes elsewhere.
- Announcements are signed. A server's name stays its own for 90 days after it was last seen, and sessions only follow a server to a new address when it holds the same key. Rust servers don't sign: they can join, but their names are free again after 15 minutes offline, and their sessions stay with the first address.

`npm test` also runs against the real Rust server, both ways round, when `SPILLED_RUST_SERVER` holds the path of its binary.

## The phone remote

A signed-in TV posts to `/api/remote/session` and gets `{ token, url, lan }`. It shows `/api/remote/qr.svg?token=` and listens on `/api/remote/events?token=` for `command` and `phone` events. It reports what is playing with `POST /api/remote/state?token=` when something changes: play, pause, seek, a new title. The phone page is `/remote`.

Two things differ from the Rust server. Each account has its own pairing, so one person's phone can't steer another's TV. And the code points at the address the TV itself uses, because inside a container the machine's own address is one no phone can reach.

## Stricter than the Rust server

- Requests that change something are refused when another site caused them (`Sec-Fetch-Site`, else `Origin`).
- Failed logins are counted before the password check, so guesses sent at once can't get around the limit. Changing a password is limited too.
- Unknown logins take as long as wrong passwords.
- Progress stamped in the future is stored as "now", so a device with a fast clock can't block the others.
- Only a few password checks run at once, because each needs 64 MiB.
