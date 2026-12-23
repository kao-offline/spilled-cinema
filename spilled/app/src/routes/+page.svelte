<script lang="ts">
	import { titleFromItem, itemHref, tmdbHref, watched, watchHref } from '#lib/api/format.ts';
	import type { LibraryItem } from '#lib/api/index.ts';
	import { notices } from '#lib/app.svelte.ts';
	import { download } from '#lib/downloads.svelte.ts';
	import Actions, { type Action } from '#lib/ui/Actions.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { feedCard, itemAbout, itemCard, itemStill, progressCard, tmdbCard } from '#lib/ui/cards.ts';
	import Hero from '#lib/ui/Hero.svelte';
	import { later } from '#lib/ui/later.svelte.ts';
	import { addToMenu } from '#lib/ui/menu.svelte.ts';
	import NoSources from '#lib/ui/NoSources.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Row from '#lib/ui/Row.svelte';
	import { nextUp } from '#lib/vault/vault.svelte.ts';

	let { data } = $props();
	const vault = $derived(data.vault);
	const rest = later();

	/** The newest saved title with a picture, or something popular for a new visitor. */
	const saved = $derived(vault.list.find((item) => item.provider && item.backdrop));
	const popular = $derived(
		saved ? undefined : data.discover.data?.rails.flatMap((rail) => rail.items).find((item) => item.backdrop)
	);
	const play = $derived.by(() => {
		if (popular) return { label: 'Details', href: tmdbHref(popular) };
		const title = saved && titleFromItem(saved);
		const next = title && nextUp(title, (code) => vault.progressFor(saved, code));
		if (!next) return saved && { label: 'Details', href: itemHref(saved) };
		return { label: next.resume ? 'Resume' : 'Play', href: watchHref(title, next.code), icon: 'play' as const };
	});
	const heart = (item: LibraryItem): Action => ({
		icon: 'heart',
		label: item.favorite ? 'Remove from favorites' : 'Add to favorites',
		pressed: item.favorite ?? false,
		onclick: () => vault.toggleFavorite(item)
	});
	const heroActions = $derived.by((): Action[] => {
		if (!saved) return [];
		const { provider, slug, kind, title } = saved;
		return [
			heart(saved),
			kind === 'movie' && provider && slug
				? { icon: 'download', label: 'Download', onclick: () => void download({ provider, kind, slug }, 'movie', title) }
				: { icon: 'info', label: 'Episodes', href: itemHref(saved) }
		];
	});

	const known = $derived(vault.loaded || vault.list.length > 0);
	const started = (item: LibraryItem) =>
		Object.values(vault.progress).some((p) => p.provider === item.provider && p.slug === item.slug && !watched(p));
	/** One row of the newest, and what else is waiting to be watched. */
	const FIRST = 8;
	const recent = $derived(vault.list.slice(0, FIRST));
	const waiting = $derived(vault.list.slice(FIRST).filter((item) => !started(item)).slice(0, 24));

	let refreshing = $state(false);
	async function refresh() {
		refreshing = true;
		await vault.refresh();
		refreshing = false;
		if (vault.failed && vault.loaded) notices.show("Couldn't update Up Next. Saved titles are still in your library.");
	}
	addToMenu(() => [
		...(saved ? heroActions.map(({ icon, label, href, onclick }) => ({ icon, label, href, onselect: onclick as () => void })) : []),
		{ icon: 'refresh-cw', label: 'Refresh library', onselect: refresh }
	]);
</script>

{#snippet buttons()}
	{#if play}<Button href={play.href} icon={play.icon} data-first>{play.label}</Button>{/if}
	{#if heroActions.length}<Actions actions={heroActions} />{/if}
{/snippet}

<Page title="Spilled Cinema" tab="" kind="home" art={saved?.backdrop ?? popular?.backdrop}>
	{#snippet hero()}
		<h1 class="unseen">Spilled Cinema</h1>
		{#if saved}
			<Hero kind="home" title={saved.title} logo={saved.logo} meta={itemAbout(saved)} text={saved.description}>
				{@render buttons()}
			</Hero>
		{:else}
			<Hero
				kind="home"
				title={popular?.title ?? ''}
				rating={popular?.rating}
				meta={popular ? [popular.year, popular.kind === 'movie' ? 'Film' : 'Series'] : []}
				text={popular?.overview}
			>
				{@render buttons()}
			</Hero>
		{/if}
	{/snippet}

	<div data-up-next>
		<Row
			title="Up Next"
			kind="up-next"
			cards={vault.loaded || vault.upNext.length ? vault.upNext.map(progressCard) : vault.failed ? [] : undefined}
			eager={4}
			refresh={data.session.data?.account ? { onclick: refresh, busy: refreshing } : undefined}
		>
			{#snippet empty()}
				{#if vault.failed && !vault.loaded}
					<PageState
						alert
						title="Couldn't update Up Next"
						text="Saved titles are still in your library."
						state="error"
						action={{ label: 'Retry', icon: 'refresh-cw', onclick: refresh, busy: refreshing }}
					/>
				{:else}
					<PageState
						title="Nothing in Up Next yet"
						text="Start a film or series to continue it here."
						state="empty"
						action={play && { label: 'Play', icon: 'play', href: play.href }}
					/>
				{/if}
			{/snippet}
		</Row>
	</div>

	{#if recent.length || !known}
		<Row
			title="From your library"
			kind="still"
			cards={known ? recent.map(itemStill) : undefined}
			more={{ label: 'View all', href: '/library' }}
		/>
	{/if}
	{#if rest.now}
		{#if waiting.length}<Row title="Saved for later" cards={waiting.map(itemCard)} />{/if}

		<NoSources providers={data.providers} />
		<Problem query={data.feeds} title="New titles didn't load" />
		{#each data.feeds.data ?? [] as feed (feed.id)}
			<Row title={feed.title} kind={feed.wide ? 'still' : 'poster'} cards={feed.items.map(feedCard)} />
		{:else}
			{#if data.feeds.data === undefined && !data.feeds.error}<Row title="New" cards={undefined} />{/if}
		{/each}
		{#each data.discover.data?.rails ?? [] as rail (rail.id)}
			<Row title={rail.title} cards={rail.items.map(tmdbCard)} />
		{/each}
	{/if}
</Page>
