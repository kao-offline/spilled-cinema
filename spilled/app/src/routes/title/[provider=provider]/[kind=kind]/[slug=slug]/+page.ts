import { browser } from '$app/env';
import { reads } from '#lib/api/index.ts';
import { titleFromItem } from '#lib/api/format.ts';
import { settle } from '#lib/api/load.ts';
import { vault } from '#lib/app.svelte.ts';
import { artwork } from '#lib/images.ts';
import { samePage } from '#lib/vault/ops.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const { provider, kind, slug } = params;
	const ref = { provider, kind, slug } as const;
	const title = reads(fetch).title(ref);
	if (browser) {
		// The big picture is the slowest part of the page. Start it with the data.
		void title.ready.then(() => {
			const art = artwork(title.data?.meta?.backdrop, 'hero');
			if (art) Object.assign(new Image(), { sizes: '100vw', srcset: art.srcset ?? '', src: art.src });
		});
	}
	await settle([title]);
	const saved = browser ? vault().find(ref) : undefined;
	return { ref, title, saved: saved && samePage(saved, ref) ? titleFromItem(saved, vault().canWatch(ref)) : undefined };
};
