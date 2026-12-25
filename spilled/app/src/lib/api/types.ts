/** The server's JSON, as the Rust server defines it. Additions are fine, changes are not. */

export type Kind = 'series' | 'movie';
export type Role = 'owner' | 'member';
export type Language = { id: string; label: string };

export type ApiProblem = {
	error: string;
	setup?: boolean;
	login?: boolean;
	/** `not_available`: nothing on this server can answer. Expected, not a fault. */
	code?: string;
};

export type Account = {
	id: string;
	login: string;
	displayName: string;
	role: Role;
	disabled: boolean;
	hasPassword: boolean;
	createdAt: number;
};

export type Capabilities = { search: boolean; stream: boolean; library: boolean; relay: boolean };

export type Session = {
	setup: boolean;
	account: Account | null;
	mode: 'public' | 'private';
	guest: boolean;
	capabilities: Capabilities;
	nodeName: string;
	network?: string | null;
};

export type Status = {
	service: string;
	version: string;
	nodeName: string;
	mode: 'public' | 'private';
	publicUrl?: string | null;
	tunnelError?: string | null;
};

export type AdminSettings = {
	name: string;
	mode: 'public' | 'private';
	capabilities: Capabilities;
	publicUrl?: string | null;
	network?: string | null;
};

export type Peer = { network: string; name: string; mode: string; capabilities: Capabilities };

/** A passkey on one of the viewer's devices. `created` is in seconds. */
export type Passkey = { id: string; label: string; created: number };

export type Profile = { id: string; name: string; color: string; account?: string | null };

export type Progress = {
	provider?: string | null;
	kind: Kind | 'file';
	slug?: string | null;
	tmdbId?: number | null;
	code: string;
	title?: string | null;
	poster?: string | null;
	/** `S1 E2` */
	label?: string | null;
	/** The episode's own title. */
	episode?: string | null;
	/** Its picture. Only on what this app's own server puts into Home, see `routes/seed`. */
	still?: string | null;
	/** Seconds watched, and the length. */
	t: number;
	d: number;
	/** When it was saved, in milliseconds. The newest entry wins. */
	at: number;
};

export type SeasonStub = {
	number: number;
	episodes: { code: string; number?: number | null; title?: string | null }[];
};

export type LibraryItem = {
	provider?: string | null;
	kind: Kind;
	slug?: string | null;
	tmdbId?: number | null;
	title: string;
	poster?: string | null;
	backdrop?: string | null;
	banner?: string | null;
	logo?: string | null;
	years?: string | null;
	description?: string | null;
	/** The wide image with the title drawn on it. */
	bannerLogo?: string | null;
	favorite?: boolean;
	seasons?: SeasonStub[];
	at: number;
};

export type ProfileState = { progress: Record<string, Progress>; list: LibraryItem[] };

/** Pictures of a card, when the server knows the title. */
export type CardArt = {
	tmdbId?: number;
	/** Wide, with the title on it. */
	banner?: string | null;
	/** Wide, without words. */
	backdrop?: string | null;
	logo?: string | null;
};

/** A title on the wall behind signing in: pictures with its name on them. */
export type WallTitle = { banner?: string | null; poster?: string | null };

export type SearchHit = CardArt & {
	provider: string;
	kind: Kind;
	slug: string;
	title: string;
	altTitle?: string | null;
	years?: string | null;
	poster?: string | null;
	/** `false` when there is no file or source to play. Older servers don't say. */
	playable?: boolean;
};

export type Episode = {
	code: string;
	number?: number | null;
	title?: string | null;
	language?: string | null;
	overview?: string | null;
	still?: string | null;
	airDate?: string | null;
	/** `false` when there is no file or source to play. Older servers don't say. */
	playable?: boolean;
};

export type Season = { number: number; episodes: Episode[] };

export type CastMember = {
	id?: number | null;
	name: string;
	role?: string | null;
	photo?: string | null;
};

export type TitleMeta = {
	tmdbId: number;
	imdbId?: string | null;
	title: string;
	overview?: string | null;
	poster?: string | null;
	backdrop?: string | null;
	logo?: string | null;
	banner?: string | null;
	year?: string | null;
	rating?: number | null;
	runtime?: number | null;
	genres: string[];
	cast: CastMember[];
	directors: string[];
};

export type Alternative = { provider: string; providerLabel: string; kind: Kind; slug: string };

export type Title = {
	provider: string;
	providerLabel: string;
	kind: Kind;
	slug: string;
	title: string;
	altTitle?: string | null;
	description?: string | null;
	years?: string | null;
	poster?: string | null;
	seasons: Season[];
	meta?: TitleMeta | null;
	alternatives: Alternative[];
	/** `false` when there is no file or source to play. Older servers don't say. */
	playable?: boolean;
};

export type SubtitleTrack = { label: string; url: string; default: boolean };

export type SourcePlayer = {
	id: string;
	provider: string;
	providerLabel: string;
	host: string;
	hostLabel: string;
	language: Language;
	subtitles: SubtitleTrack[];
	/** The source has its own player page, which may show ads. */
	page?: 'clean' | 'ads';
};

export type Play = {
	id: string;
	/** An address of media, or of a player to show for `page`. */
	stream: string;
	kind: 'hls' | 'file' | 'page';
	/** For `page`. */
	page?: 'clean' | 'ads';
	/** For `page`: the parameter that takes the seconds to start at. */
	resume?: string;
	host: string;
	hostLabel: string;
	language: Language;
	languages: Language[];
	subtitles: SubtitleTrack[];
};

export type Segment = {
	start: number;
	end?: number | null;
	type: 'intro' | 'recap' | 'credits' | 'outro';
};

export type FeedItem = CardArt & {
	provider: string;
	kind: Kind;
	slug: string;
	title: string;
	image?: string | null;
	code?: string | null;
	note?: string | null;
	audio?: ('dubbing' | 'subtitles')[];
	anime?: boolean;
};

export type Feed = { id: string; title: string; wide: boolean; items: FeedItem[] };
export type FeedPage = { items: FeedItem[]; next: number | null };

export type TmdbItem = {
	tmdbId: number;
	kind: Kind;
	title: string;
	year?: string | null;
	poster?: string | null;
	backdrop?: string | null;
	overview?: string | null;
	rating?: number | null;
	/** `false` when there is no file or source to play. Older servers don't say. */
	playable?: boolean;
};

export type Discover = {
	enabled: boolean;
	rails: { id: string; title: string; items: TmdbItem[] }[];
};

export type TmdbMatch = { item: TmdbItem; matches: Alternative[] };

export type Person = {
	id: number;
	name: string;
	biography?: string | null;
	photo?: string | null;
	born?: string | null;
	place?: string | null;
	knownFor?: string | null;
	credits: TmdbItem[];
};

export type ArtworkOption = { thumb: string; url: string; language?: string | null };
export type ArtworkOptions = {
	posters: ArtworkOption[];
	backdrops: ArtworkOption[];
	logos: ArtworkOption[];
	/** Wide ones with the title on them. Not every server has them. */
	banners?: ArtworkOption[];
};
export type ArtworkChoice = { poster?: string; backdrop?: string; logo?: string; banner?: string; reset?: boolean };

export type DownloadJob = {
	id: string;
	name: string;
	state: 'queued' | 'running' | 'done' | 'failed' | 'canceled';
	progress?: number | null;
	error?: string | null;
	fileId?: string | null;
	file: string;
	created: number;
};
export type Downloads = { ffmpeg: boolean; jobs: DownloadJob[] };

export type VaultFile = { id: string; title: string; captions: boolean };
/** A place titles come from. `feeds` are lists it can page through, if it has any. */
export type Provider = {
	id: string;
	label: string;
	feeds?: { id: string; title: string }[];
	/** `false` when it only knows about titles, as TMDB does. */
	playable?: boolean;
};

export type RemoteSession = { token: string; url: string; lan: boolean };
