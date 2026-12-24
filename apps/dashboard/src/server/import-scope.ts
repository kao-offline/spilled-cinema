import type { ImportScope } from "../lib/types";
import type { enrichArtwork } from "./artwork";

/** An answer to a scoped import is quick, so it doesn't look for artwork. */
export const NO_ARTWORK: Partial<Awaited<ReturnType<typeof enrichArtwork>>> = {};

export function inImportScope(
  episode: { seasonNumber: number; episodeCode?: string | null },
  scope: ImportScope | undefined,
) {
  if (!scope) return true;
  if (scope.players === false) return false;
  if (scope.seasonNumber !== undefined && scope.seasonNumber !== episode.seasonNumber) return false;
  return scope.episodeCode === undefined || scope.episodeCode === episode.episodeCode;
}

/** The seasons a scoped import has to read. */
export function seasonsInScope(seasons: number[], scope: ImportScope | undefined) {
  const wanted = scope?.seasonNumber;
  return wanted === undefined || !seasons.includes(wanted) ? seasons : [wanted];
}
