import { browser } from '$app/env';
import { reads } from '#lib/api/index.ts';
import { titleFromItem } from '#lib/api/format.ts';
import { settle } from '#lib/api/load.ts';
import { vault } from '#lib/app.svelte.ts';
import { samePage } from '#lib/vault/ops.ts';
import { warmPlay } from '#lib/player/item.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const { provider, kind, slug, code } = params;
	const ref = { provider, kind, slug } as const;
	const api = reads(fetch);
	const title = api.title(ref);
	if (browser) {
		// This also runs when a play button is hovered, focused or touched, so by the
		// time it is pressed a source has often been found.
		warmPlay(ref, code);
		api.players(ref, code);
		api.skips(ref, code);
	}
	await settle([title]);
	const saved = browser ? vault().find(ref) : undefined;
	return { ref, code, title, saved: saved && samePage(saved, ref) ? titleFromItem(saved) : undefined };
};
