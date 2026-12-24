import { afterNavigate } from '$app/navigation';
import { onMount } from 'svelte';
import { reads } from './api/index.ts';
import type { Query } from './api/query.svelte.ts';
import type { Watchable } from './watchable.ts';

/** What can be played here, once the page is alive. `null` when the server doesn't tell. */
export class Here {
	#read = $state.raw<Query<Watchable[] | null>>();
	readonly list = $derived(listOf(this.#read));

	constructor() {
		// Reading a stale cache can start a refresh. Keep that state change out of a derived value.
		const read = () => { this.#read = reads().watchable(); };
		// Before the browser scrolls back: the page needs its full height by then.
		onMount(read);
		// Read again after navigation so a cleared account cache never leaves an old query attached.
		afterNavigate(read);
	}
}

/** An answer that didn't come is no reason to hide everything. */
export const listOf = (read: Query<Watchable[] | null> | undefined) =>
	read && read.data === undefined && read.error ? null : read?.data;
