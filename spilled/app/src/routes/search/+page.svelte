<script lang="ts">
	import { goto } from '$app/navigation';
	import { fold } from '#lib/api/format.ts';
	import Cards from '#lib/ui/Cards.svelte';
	import { hitCard, itemCard } from '#lib/ui/cards.ts';
	import NoSources from '#lib/ui/NoSources.svelte';
	import QueryState from '#lib/ui/QueryState.svelte';

	let { data } = $props();
	/** What is being typed. The vault answers from it at once, the sources follow. */
	let typed = $derived(data.q);
	const saved = $derived(
		typed.trim() ? data.vault.list.filter((i) => fold(i.title).includes(fold(typed))) : []
	);

	let timer: ReturnType<typeof setTimeout>;
	function search(value: string) {
		typed = value;
		clearTimeout(timer);
		timer = setTimeout(() => {
			const q = value.trim();
			void goto(q ? `/search?q=${encodeURIComponent(q)}` : '/search', { replace: true, reset: false });
		}, 250);
	}
</script>

<svelte:head><title>Search · Spilled Cinema</title></svelte:head>
<main>
	<h1>Search</h1>
	<form action="/search" role="search">
		<label>
			Title
			<input
				type="search"
				name="q"
				value={typed}
				oninput={(e) => search(e.currentTarget.value)}
				enterkeyhint="search"
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
			/>
		</label>
		<button>Search</button>
	</form>
	{#if saved.length}
		<section>
			<h2>In your vault</h2>
			<Cards cards={saved.map(itemCard)} />
		</section>
	{/if}
	<NoSources providers={data.providers} />
	{#if data.results && data.providers?.data?.length !== 0}
		<QueryState query={data.results} />
		{#if data.results.data?.length === 0}<p>Nothing matches “{data.q}”.</p>{/if}
		<Cards cards={(data.results.data ?? []).map((hit) => hitCard(hit, data.providers?.data))} eager={6} />
	{/if}
</main>
