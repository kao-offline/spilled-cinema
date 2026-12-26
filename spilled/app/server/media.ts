import { existsSync } from 'node:fs';

/** Who is asking, as `spilled/core` found out. The same shape every package uses. */
export type Context = { viewer: { accountId: string; role: 'owner' | 'member' } | null; clientIp: string };
export type Service = {
	handle(request: Request, ctx: Context): Promise<Response | null>;
	close(): Promise<void>;
};

/** Core also knows whether its owner lets guests see the library. It looks again every time. */
export type Core = Service & { guestsSeeLibrary(): boolean };

/** What we use of `spilled/media`. TODO: import it with its own types once it is merged. */
export type MediaModule = {
	optionsFromEnv(): object;
	createMedia(options: object & { guestsSeeLibrary(): boolean }): Service;
};

/** The person's own files and what TMDB knows about them. Undefined until it is built. */
export async function loadMedia(): Promise<MediaModule | undefined> {
	const path = new URL('../../media/dist/index.js', import.meta.url);
	return existsSync(path) ? ((await import(path.href)) as MediaModule) : undefined;
}

/** Guests only learn what is in the library when the owner shares it. */
export const connectMedia = ({ createMedia, optionsFromEnv }: MediaModule, core: Core): Service =>
	createMedia({ ...optionsFromEnv(), guestsSeeLibrary: () => core.guestsSeeLibrary() });
