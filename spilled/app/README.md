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
- `src/lib/player`: `PlayerEngine` does the work and knows nothing about looks. `Player.svelte` puts `Skin.svelte`, the controls, over it.
- `src/service-worker`: starts the app offline. Pages always come from the server when it answers.
- `src/lib/design`: the theme. `src/lib/ui`: the components. `src/lib/glass`: the glass material and the springs.
- `src/lib/remote`: phones as a remote, and moving around with arrow keys on a TV.
- `server`: the entry point. `fixtures`: a stand-in for `spilled/core` and `spilled/media`.

## Changing how it looks

Phone, computer and TV are the same pages and components with different sizes. One change shows everywhere.

| To change | Edit |
|---|---|
| A colour, type size, distance, radius, shadow, speed or anything about the glass | `src/lib/design/theme.ts`. Three values in a row are phone, computer, TV |
| The font | `src/lib/design/font` and the top of `src/lib/design/theme.css` |
| How a button, card, row, sheet, tab, field, the dock or the top bar is built | its file in `src/lib/ui` |
| The controls of the player | `src/lib/player/Skin.svelte`, `Timeline.svelte`, `UpNext.svelte` |
| What a page shows, and in which order | its `+page.svelte` in `src/routes` |
| The places in the dock and which pages have it | `src/lib/ui/navigation.ts` |
| What cards say | `src/lib/ui/cards.ts` |
| An icon | `src/lib/ui/icons.ts` |

Every value in `theme.ts` is a CSS variable of the same name: `card-radius` is `var(--card-radius)`, the type style `head` is the class `type-head`. Pages and components have no values of their own: `npm test` fails when one does, and when `theme.ts` has a value that nothing uses.

`/lab/ui` shows every component in every state, at all three sizes beside each other. Start it like the glass lab below.

To see the TV version in any browser, turn on Settings › TV mode. Arrow keys, Enter and Escape are its remote.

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
