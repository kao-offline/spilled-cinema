import { onMount } from 'svelte';
import { reads } from './api/index.ts';
import type { Query } from './api/query.svelte.ts';
import type { Watchable } from './watchable.ts';

/** What can be played here, once the page is alive. `null` when the server doesn't tell. */
export class Here {
	#live = $state(false);
	#read = $derived(this.#live ? reads().watchable() : undefined);
	readonly list = $derived(listOf(this.#read));

	constructor() {
		onMount(() => void (this.#live = true));
	}
}

/** An answer that didn't come is no reason to hide everything. */
export const listOf = (read: Query<Watchable[] | null> | undefined) =>
	read && read.data === undefined && read.error ? null : read?.data;
