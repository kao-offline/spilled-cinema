# Running it beside the Rust server, switching over, switching back

The two servers never share files. The new one gets a copy of the old one's data, and the old one stays as it is until you decide otherwise.

**Not ready to switch yet.** The media package (search, streaming, downloads) doesn't exist, so for now the new server can only be tried out: signing in, profiles, saved titles, the network and the phone remote.

Names used below; replace them with yours:

| | |
|---|---|
| `old-server`, `old-data` | The Rust server's container and its volume. Its data folder is `state` inside the volume. |
| `new-server`, `new-data` | The new ones. |
| `proxy-net` | The Docker network the tunnel or reverse proxy is in. |

## 1. Build

From the `spilled/` folder of this repository:

```sh
docker build -f core/Dockerfile -t spilled-cinema:1 .
```

## 2. Try it beside the old server

See what would come along. This changes nothing:

```sh
docker run --rm -v old-data:/old:ro -v new-data:/data spilled-cinema:1 spilled-data import /old/state --dry-run
```

Compare the "found" column with what you know: accounts, profiles, saved titles. A note that a file is not in the folder is normal for things nobody used yet, such as passkeys. Then import, and start it on another port:

```sh
docker run --rm -v old-data:/old:ro -v new-data:/data spilled-cinema:1 spilled-data import /old/state
docker run -d --name new-server --restart unless-stopped --env-file new.env -v new-data:/data -p 3031:3030 spilled-cinema:1
```

`new.env` holds the settings from the README, one `NAME=value` per line, without quotes. For the trial, leave out `SPILLED_HUB` and `SPILLED_TUNNEL`: the trial server would announce itself in the network in the old one's place.

Open port 3031 and check:

- [ ] Signing in works with an old password.
- [ ] Your profiles, "continue watching" and saved titles are there.
- [ ] Settings show the right server name.
- [ ] `docker logs new-server` shows no errors.

People have to sign in again on this port, because their browsers only send the cookie to the real address. Passkeys only work on the real address, too.

What you do during the trial is kept: the next import merges, and the newer watch progress wins. To start clean instead, remove `new-server` and `new-data` and repeat this step.

## 3. Switch over

Takes about a minute.

1. Back the old data up:
   ```sh
   docker run --rm -v old-data:/old:ro -v "$PWD":/backup alpine tar czf /backup/spilled-before-switch.tar.gz -C /old state
   ```
2. In `new.env`, set `SPILLED_TRUSTED_PROXIES` to the subnet of `proxy-net`, and start the new server in that network. Without this, everyone behind the proxy shares one login limit.
   ```sh
   docker network inspect proxy-net --format '{{(index .IPAM.Config 0).Subnet}}'
   docker rm -f new-server
   ```
3. Stop the old server, so nothing changes any more, and import the last changes:
   ```sh
   docker stop old-server
   docker run --rm -v old-data:/old:ro -v new-data:/data spilled-cinema:1 spilled-data import /old/state
   docker run -d --name new-server --restart unless-stopped --network proxy-net --env-file new.env -v new-data:/data -p 3031:3030 spilled-cinema:1
   ```
4. Point the tunnel or proxy at `http://new-server:3030`.
5. Open the real address in a browser that was signed in. It should still be signed in. Then try a passkey and a phone.

If the old server restarts by itself (`docker update --restart=no old-server` prevents it), nothing breaks: nobody is sent there.

A server that other servers use as their hub needs no `SPILLED_HUB` of its own. Any other server needs it set, since the new version has no address built in.

## 4. Switch back

Nothing happened yet that you want to keep? Point the tunnel at the old server and `docker start old-server`. Done.

Otherwise take the new data along:

1. Stop the new server and write its data in the old format, next to the old folder:
   ```sh
   docker stop new-server
   docker run --rm --user root -v new-data:/data -v old-data:/old spilled-cinema:1 spilled-data export /old/state.new
   ```
2. Keep a copy of the old folder, then put the exported files in it:
   ```sh
   docker run --rm -v old-data:/old alpine sh -c 'cp -a /old/state /old/state.before-return && cp /old/state.new/* /old/state/'
   docker start old-server
   ```
3. Point the tunnel at the old server.

Everyone stays signed in, including people who signed in on the new server. One thing doesn't go back: the key that proves this server's name in the network. The Rust server doesn't use one.

To move forward again later, start at step 2 with a new, empty volume.
