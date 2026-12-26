<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { canPlay, fold, placesToWatch } from '#lib/api/format.ts';
	import { getPref, setPref } from '#lib/prefs.ts';
	import { Here } from '#lib/here.svelte.ts';
	import { hitStill, itemAbout, itemStill, suggestionCard, suggestionStill } from '#lib/ui/cards.ts';
	import Field from '#lib/ui/Field.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import NoSources from '#lib/ui/NoSources.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Row from '#lib/ui/Row.svelte';
	import { suggestions } from '#lib/watchable.ts';

	let { data } = $props();
	/** What is being typed. The vault answers from it at once, the sources follow. */
	let typed = $derived(data.q);
	const saved = $derived(
		typed.trim() ? data.vault.playable.filter((i) => fold(i.title).includes(fold(typed))).slice(0, 6) : []
	);
	const found = $derived(data.results?.data);
	const hits = $derived(found?.filter((hit) => canPlay(hit) && data.vault.canWatch(hit) !== false));
	const here = new Here();
	const rails = $derived(suggestions(here.list, data.discover.data) ?? []);

	let timer: ReturnType<typeof setTimeout>;
	const address = (q: string) => (q ? `/search?q=${encodeURIComponent(q)}` : '/search');
	const go = (q: string) => void goto(address(q), { replace: true, reset: false });
	function search(value: string) {
		typed = value;
		clearTimeout(timer);
		timer = setTimeout(() => go(value.trim()), 250);
	}

	const KEEP = 6;
	let recent = $state.raw<string[]>([]);
	let input = $state<HTMLInputElement>();
	onMount(() => {
		try {
			recent = JSON.parse(getPref('spilled-searches') ?? '[]');
		} catch {
			// Not ours.
		}
		if (!data.q && matchMedia('(hover: hover)').matches) input?.focus({ preventScroll: true });
	});
	function remember(list: string[]) {
		recent = list;
		setPref('spilled-searches', list.length ? JSON.stringify(list) : null);
	}
	// Worth keeping once it led somewhere.
	beforeNavigate(({ to }) => {
		const q = data.q;
		if (q.length < 2 || !/^\/(title|tmdb|person)/.test(to?.route.id ?? '')) return;
		remember([q, ...recent.filter((old) => fold(old) !== fold(q))].slice(0, KEEP));
	});
</script>

<Page title="Search" quiet art={rails[0]?.items.find((item) => item.backdrop)?.backdrop}>
	<form
		action="/search"
		role="search"
		onsubmit={(event) => {
			event.preventDefault();
			clearTimeout(timer);
			go(typed.trim());
			input?.blur();
		}}
	>
		<Field
			label="Search films and series"
			icon="search"
			size="search"
			type="search"
			name="q"
			value={typed}
			bind:input
			oninput={(e) => search(e.currentTarget.value)}
			enterkeyhint="search"
			autocomplete="off"
			autocapitalize="none"
			spellcheck="false"
		/>
	</form>

	{#if saved.length}
		<Row title="In your vault" kind="still" all cards={saved.map((item) => ({ ...itemStill(item), about: itemAbout(item).filter(Boolean).join(' · ') }))} eager={3} />
	{/if}
	{#if data.results}
		<NoSources providers={data.providers} />
		{#if !data.providers?.data || placesToWatch(data.providers.data).length}
			<Problem query={data.results} title="The search didn't work" />
			{#if hits?.length === 0}
				{#if found?.length}
					<PageState
						title={`“${data.q}” isn't on this server`}
						text="Only films and series that can be played here show up."
						state="empty"
						action={{ label: 'See what is here', icon: 'compass', href: '/explore' }}
					/>
				{:else}
					<PageState
						title={`Nothing matches “${data.q}”`}
						text="Try the original name, or fewer words."
						state="empty"
					/>
				{/if}
			{:else if hits || !data.results.error}
				<Row title="Results" kind="still" all cards={hits?.map((hit) => ({ ...hitStill(hit), about: hitStill(hit).note ?? undefined }))} eager={6} />
			{/if}
		{/if}
	{:else}
		{#if recent.length}
			<Panel title="Recent searches" more={{ label: 'Clear', onclick: () => remember([]) }}>
				{#each recent as q (q)}<ListItem icon="history" label={q} href={address(q)} />{/each}
			</Panel>
		{/if}
		{#each rails.slice(0, 2) as rail, n (rail.id)}
			<Row
				title={rail.title}
				kind={n ? 'poster' : 'still'}
				cards={rail.items.map(n ? suggestionCard : suggestionStill)}
			/>
		{/each}
	{/if}
</Page>
