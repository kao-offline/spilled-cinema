<script lang="ts">
	import { titleFromItem, itemHref, watched, watchHref } from '#lib/api/format.ts';
	import type { LibraryItem, Progress } from '#lib/api/index.ts';
	import { favor, notices } from '#lib/app.svelte.ts';
	import { Here } from '#lib/here.svelte.ts';
	import Actions, { type Action } from '#lib/ui/Actions.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { feedCard, feedStill, itemAbout, itemCard, itemStill, progressCard, suggestionCard } from '#lib/ui/cards.ts';
	import Hero from '#lib/ui/Hero.svelte';
	import { later } from '#lib/ui/later.svelte.ts';
	import { addToMenu } from '#lib/ui/menu.svelte.ts';
	import NoSources from '#lib/ui/NoSources.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Row from '#lib/ui/Row.svelte';
	import { nextUp, topTitle } from '#lib/vault/vault.svelte.ts';
	import { stills } from '#lib/stills.svelte.ts';
	import { fillIn } from '#lib/vault/fill-in.ts';
	import { suggestions } from '#lib/watchable.ts';

	let { data } = $props();
	const vault = $derived(data.vault);
	const rest = later();

	const here = new Here();
	const rails = $derived(suggestions(here.list, data.discover.data) ?? []);
	const feeds = $derived(
		data.feeds.data
			?.map((feed) => ({ ...feed, items: feed.items.filter((item) => vault.canWatch(item) !== false) }))
			.filter((feed) => feed.items.length)
	);

	/** The newest saved title with a picture, or something to start with for a new visitor. */
	const saved = $derived(topTitle(vault.playable));
	const start = $derived.by(() => {
		if (saved || !vault.known) return undefined;
		const suggested = rails.flatMap((rail) => rail.items).find((item) => item.backdrop);
		if (suggested) return { ...suggested, logo: undefined, meta: [suggested.year, suggested.kind === 'movie' ? 'Film' : 'Series'] };
		const added = (feeds ?? []).flatMap((feed) => feed.items).filter((item) => item.backdrop && item.logo);
		const item = added.find((one) => one.kind === 'movie') ?? added[0];
		return item && { ...item, href: feedCard(item).href, play: undefined, rating: undefined, overview: undefined, meta: [item.kind === 'movie' ? 'Film' : 'Series'] };
	});
	const play = $derived.by(() => {
		if (start?.play) return { label: 'Play', href: start.play, icon: 'play' as const };
		if (start) return { label: 'Details', href: start.href };
		const title = saved && titleFromItem(saved);
		const next = title && nextUp(title, (code) => vault.progressFor(saved, code));
		if (!next) return saved && { label: 'Details', href: itemHref(saved) };
		return { label: next.resume ? 'Resume' : 'Play', href: watchHref(title, next.code), icon: 'play' as const };
	});
	const heart = (item: LibraryItem): Action => ({
		icon: 'heart',
		label: item.favorite ? 'Remove from favorites' : 'Add to favorites',
		pressed: item.favorite ?? false,
		onclick: () => favor(item)
	});
	const download = async (item: { provider: string; kind: 'movie'; slug: string }, title: string) =>
		(await import('#lib/downloads.svelte.ts')).download(item, 'movie', title);
	const heroActions = $derived.by((): Action[] => {
		if (!saved) return [];
		const { provider, slug, kind, title } = saved;
		return [
			heart(saved),
			kind === 'movie' && provider && slug
				? { icon: 'download', label: 'Download', onclick: () => void download({ provider, kind, slug }, title) }
				: { icon: 'info', label: 'Episodes', href: itemHref(saved) }
		];
	});

	const started = (item: LibraryItem) =>
		Object.values(vault.progress).some((p) => p.provider === item.provider && p.slug === item.slug && !watched(p));
	/** One row of the newest, and what else is waiting to be watched. */
	const FIRST = 8;
	const recent = $derived(vault.playable.slice(0, FIRST));
	const waiting = $derived(vault.playable.slice(FIRST).filter((item) => !started(item)).slice(0, 24));

	$effect(() => stills.want(vault.upNext));
	/** What was saved before pictures were known gets them now. */
	$effect(() => {
		if (vault.loaded && rest.now) fillIn(vault, [...vault.upNext, ...recent]);
	});
	const wideOf = (p: Progress) => {
		const item = vault.find({ ...p, kind: p.kind });
		return stills.of(p) ?? item?.backdrop;
	};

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

<Page title="Spilled Cinema" tab="" kind="home" art={saved?.backdrop ?? start?.backdrop}>
	{#snippet hero()}
		<h1 class="unseen">Spilled Cinema</h1>
		{#if saved}
			<Hero kind="home" title={saved.title} logo={saved.logo} meta={itemAbout(saved)} text={saved.description}>
				{@render buttons()}
			</Hero>
		{:else}
			<Hero
				kind="home"
				title={start?.title ?? ''}
				rating={start?.rating}
				logo={start?.logo}
				meta={start?.meta ?? []}
				text={start?.overview}
			>
				{@render buttons()}
			</Hero>
		{/if}
	{/snippet}

	<div data-up-next>
		<Row
			title="Up Next"
			kind="up-next"
			cards={vault.known ? vault.upNext.map((p) => progressCard(p, wideOf(p))) : vault.failed ? [] : undefined}
			eager={4}
			refresh={data.session.data?.account ? { onclick: refresh, busy: refreshing } : undefined}
		>
			{#snippet empty()}
				{#if vault.failed && !vault.known}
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

	{#if recent.length || !vault.known}
		<Row
			title="From your library"
			kind="still"
			cards={vault.known ? recent.map(itemStill) : undefined}
			more={{ label: 'View all', href: '/library' }}
		/>
	{/if}
	{#if rest.now}
		{#if waiting.length}<Row title="Saved for later" cards={waiting.map(itemCard)} />{/if}

		<NoSources providers={data.providers} />
		<Problem query={data.feeds} title="New titles didn't load" />
		{#each feeds ?? [] as feed (feed.id)}
			<Row title={feed.title} kind={feed.wide ? 'still' : 'poster'} cards={feed.items.map(feed.wide ? feedStill : feedCard)} />
		{:else}
			{#if data.feeds.data === undefined && !data.feeds.error}<Row title="New" cards={undefined} />{/if}
		{/each}
		<!-- The newest are in the rows above. -->
		{#each rails.filter((rail) => rail.id !== 'recent' || !feeds?.length) as rail (rail.id)}
			<Row title={rail.title} cards={rail.items.map(suggestionCard)} />
		{/each}
	{/if}
</Page>
