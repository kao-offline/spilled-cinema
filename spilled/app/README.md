# Spilled Cinema web app

SvelteKit 3 on Node. One process serves the pages and passes `/api`, `/media` and `/health` to the server packages.

```sh
npm install
SPILLED_FIXTURES=1 npm run dev      # made-up data, accounts owner/member, password fixture-pass
SPILLED_API_ORIGIN=http://… npm run dev   # against a server that already runs

npm run build && SPILLED_FIXTURES=1 npm start    # PORT 3000, HOST 0.0.0.0
```

| Command | Checks |
|---|---|
| `npm run check` | types |
| `npm test` | the logic, against the fixture server |
| `npm run test:browser` | the build in Chrome and iPhone-sized WebKit (`npx playwright install webkit` once) |
| `npm run speed` | the speed targets, on simulated 4G, at phone and desktop size. Needs `openssl`. Fails on a miss |

## Where things are

- `src/lib/api`: typed client. `reads()` answers from cache and refreshes behind it, `actions` change things.
- `src/lib/vault`: a profile's titles and positions. Changes show at once, wait while offline, and are undone if the server refuses.
- `src/lib/player`: `PlayerEngine` does the work and knows nothing about looks. `Player.svelte` takes the skin as a snippet.
- `src/service-worker`: starts the app offline. Pages always come from the server when it answers.
- `src/lib/glass`: the glass material and the springs. No page uses it yet.
- `server`: the entry point. `fixtures`: a stand-in for `spilled/core` and `spilled/media`.

Pages are plain HTML until their design is approved.

## Glass lab

`/lab/glass` shows the glass and its motion over real pictures and video, with switches for each quality level. Normal builds leave it out.

```sh
npm run lab:media     # once: pictures and a clip from two open films, needs ffmpeg
SPILLED_FIXTURES=1 npm run dev   # http://localhost:5173/lab/glass

SPILLED_LAB=1 npm run build
node scripts/lab-measure.ts           # time between frames with the processor slowed down 4 times
node scripts/lab-record.ts <folder>   # films of the motions, 60 pictures a second
```

- **Full** bends what is behind the glass. Chromium does it to the live page with an SVG filter (`filter.ts`). Safari and Firefox can't, so there a small shader draws the bent edge from the pictures and videos marked with `backdrop()` (`shader.ts`).
- **Simple** is frost, a rim and highlights in CSS. Everyone starts with it.
- **Solid** has no transparency: for small Linux boards and reduced transparency.

A device that keeps missing frames drops a level (`frames.ts`).
