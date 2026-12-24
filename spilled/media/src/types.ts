/** Who a request comes from. The same shape every Spilled package uses. */
export type Viewer = { accountId: string; role: "owner" | "member" } | null;
export type RequestContext = { viewer: Viewer; clientIp: string };
export type Service = {
  /** Answers the request, or null when the path belongs to someone else. */
  handle(request: Request, ctx: RequestContext): Promise<Response | null>;
  close(): Promise<void>;
};

export type Kind = "series" | "movie";
/** `library`: your own files. `tmdb`: details only, playable when you have the file. */
export type Provider = "library" | "tmdb";
export type Language = { id: string; label: string };

export type SearchResult = {
  provider: Provider;
  kind: Kind;
  slug: string;
  title: string;
  altTitle?: string | undefined;
  years?: string | undefined;
  poster?: string | undefined;
  /** There is a file to play. */
  playable: boolean;
};

export type Episode = {
  code: string;
  number: number | null;
  title?: string | undefined;
  overview?: string | undefined;
  still?: string | undefined;
  airDate?: string | undefined;
  playable: boolean;
};
export type Season = { number: number; episodes: Episode[] };
export type Alternative = { provider: Provider; providerLabel: string; kind: Kind; slug: string };

export type Title = {
  provider: Provider;
  providerLabel: string;
  kind: Kind;
  slug: string;
  title: string;
  altTitle?: string | undefined;
  description?: string | undefined;
  years?: string | undefined;
  poster?: string | undefined;
  seasons: Season[];
  meta?: Meta | undefined;
  alternatives: Alternative[];
  playable: boolean;
};

export type Person = { id?: number | undefined; name: string; role?: string | undefined; photo?: string | undefined };
export type Meta = {
  tmdbId: number;
  imdbId?: string | undefined;
  title: string;
  overview?: string | undefined;
  poster?: string | undefined;
  backdrop?: string | undefined;
  logo?: string | undefined;
  /** A wide image with the title on it. */
  banner?: string | undefined;
  year?: string | undefined;
  rating?: number | undefined;
  runtime?: number | undefined;
  genres: string[];
  cast: Person[];
  directors: string[];
};

export type TmdbItem = {
  tmdbId: number;
  kind: Kind;
  title: string;
  year?: string | undefined;
  poster?: string | undefined;
  backdrop?: string | undefined;
  overview?: string | undefined;
  rating?: number | undefined;
};

export type Subtitle = { label: string; url: string; default: boolean };
export type Player = {
  id: string;
  provider: Provider;
  providerLabel: string;
  host: string;
  hostLabel: string;
  language: Language;
  subtitles: Subtitle[];
};
export type Playback = {
  id: string;
  stream: string;
  kind: "file";
  host: string;
  hostLabel: string;
  language: Language;
  languages: Language[];
  subtitles: Subtitle[];
};

export type FeedItem = {
  provider: Provider;
  kind: Kind;
  slug: string;
  title: string;
  tmdbId?: number | undefined;
  image?: string | undefined;
  code?: string | undefined;
  note?: string | undefined;
};
