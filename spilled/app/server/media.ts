import { existsSync } from 'node:fs';

/** Who is asking, as `spilled/core` found out. The same shape every package uses. */
export type Context = { viewer: { accountId: string; role: 'owner' | 'member' } | null; clientIp: string };
export type Service = {
	handle(request: Request, ctx: Context): Promise<Response | null>;
	close(): Promise<void>;
};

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

/**
 * Media, with the owner's choice about guests from core: they only learn what is in the
 * library when its `library` capability is on. Read again for every guest, so switching
 * it off counts at once.
 */
export function connectMedia({ createMedia, optionsFromEnv }: MediaModule, core: Service): Service {
	let shared = false;
	const media = createMedia({ ...optionsFromEnv(), guestsSeeLibrary: () => shared });
	return {
		async handle(request, ctx) {
			if (!ctx.viewer) shared = await sharesLibrary(core);
			return media.handle(request, ctx);
		},
		close: () => media.close()
	};
}

/** Core has no getter for its settings. What it tells a guest about the session has them. */
async function sharesLibrary(core: Service): Promise<boolean> {
	try {
		const answer = await core.handle(new Request('http://localhost/api/session'), {
			viewer: null,
			clientIp: ''
		});
		const session = (await answer?.json()) as
			| { guest?: boolean; capabilities?: { library?: boolean } }
			| undefined;
		return session?.guest === true && session.capabilities?.library === true;
	} catch {
		return false;
	}
}
