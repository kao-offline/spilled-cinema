# @spilled/media

Your own video files, and TMDB's details and artwork for them. It is a service in the shape every Spilled package uses: `handle(request, ctx)` answers a web-standard `Request`, or returns null when the address belongs to someone else.

```ts
import { createMedia, optionsFromEnv } from "@spilled/media";

const media = createMedia({
  ...optionsFromEnv(),
  // Let guests find your files only when the owner shares the library.
  guestsSeeLibrary: () => false,
});
const response = await media.handle(request, { viewer, clientIp });
```

Access control is the job of the guard in `spilled/core`, which must run first. `/media/*` and `/api/library` rely on it. On top of that, a visitor without an account (`viewer: null`) does not see your titles in search, rows or title pages unless `guestsSeeLibrary` says so.

## Where titles come from

| Provider | What it is | Plays |
|---|---|---|
| `library` | Your files, grouped into films and series | yes |
| `tmdb` | Anything on TMDB; the slug is its TMDB id | when the same title is in your files |

`/api/providers` lists only the ones that are set up. Titles, search results, discovery items and episodes have an extra `playable` field.

When nothing on the server can answer, the answer is a 404 with `{ "error": "…", "code": "not_available" }`. That includes `/api/stream`, `/api/subtitles`, new downloads, and playing a title you have no file for. When TMDB cannot be reached, it is a 502.

An address saved by an earlier version (`other-provider/series/some-show`) opens the TMDB title that `links.json` names for it.

## Your files

MP4, M4V, MOV and WebM files in `SPILLED_MEDIA_ROOT` and `SPILLED_VAULT_PATH`. The folders are read again every minute.

Feed items include a numeric `tmdbId` when the filename or TMDB identifies the title. Items without a known ID omit the field.

Requests that need the library wait up to 1.5 seconds for a scan in progress. HTTP 503 with `Retry-After` and `code: "library_indexing"` means the first scan is still running. The same status with `code: "library_unreadable"` means a folder could not be read. An absent default `downloads` folder is allowed on a fresh install. An explicitly configured folder must be readable.

- Films: `Heat (1995).mp4`, also inside a folder of that name.
- Series: `The Office/Season 02/The Office - S02E03.mp4`, `Dark.S01E01.1080p.mp4`, `Show 1x05.mp4`.
- Several files of one film or episode become separate players, best first.
- `{tmdb-603}` in a file or folder name settles which title it is.
- Subtitles: `Heat (1995).vtt` or `.srt`, and `Heat (1995).czech.srt` for more languages.

File ids are the same as the Rust server's, so saved progress keeps working. Add `?download` to a `/media/{id}` address to save the file.

## Settings

| Variable | Default | |
|---|---|---|
| `SPILLED_MEDIA_ROOT` | none | Folder of your own videos |
| `SPILLED_VAULT_PATH` | `downloads` | Videos saved by earlier versions |
| `SPILLED_DATA_PATH` | `data` | `media-cache.db`, `artwork.json`, `links.json` |
| `TMDB_API_READ_TOKEN` or `TMDB_API_KEY` | none | Details, artwork, search and discovery. If TMDB refuses the token, the key is used. |
| `FANART_API_KEY` | none | Better logos and banners |
| `SPILLED_INDEX_INTERVAL_SECS` | `60` | How often the folders are read |
| `SPILLED_MEDIA_CACHE_MB` | `256` | Size limit of the cache. It can be deleted at any time. |
| `SPILLED_IMAGE_HOSTS` | none | More hosts for `/api/image`, separated by commas. TMDB and Fanart.tv always work. |
| `SPILLED_DNS` | DNS-over-HTTPS | `system` uses the system's DNS |

## How it stays fast

- TMDB answers and pictures are kept in SQLite. A stale answer is sent at once and refreshed behind it.
- The same request made twice at once goes out once, and stops when the last visitor waiting for it leaves.
- Your titles are looked up on TMDB as soon as they are found, not when somebody opens them. A page about your own file waits at most 1.5 s per lookup.
- Videos are read in 256 KB pieces, only as fast as the browser takes them.

JSON is not compressed here; the final server does that.

## Work on it

```sh
npm install
npm test        # offline
npm run check
npm run build
```
