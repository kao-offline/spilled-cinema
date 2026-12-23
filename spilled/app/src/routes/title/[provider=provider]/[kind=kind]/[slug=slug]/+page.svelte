<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import { canPlay, titleHref, watched, watchHref } from '#lib/api/format.ts';
	import { actions, reads, tabCache, type ArtworkChoice } from '#lib/api/index.ts';
	import { notices } from '#lib/app.svelte.ts';
	import { download } from '#lib/downloads.svelte.ts';
	import Picture from '#lib/ui/Picture.svelte';
	import PreloadPicture from '#lib/ui/PreloadPicture.svelte';
	import QueryState from '#lib/ui/QueryState.svelte';
	import { later } from '#lib/ui/later.svelte.ts';
	import { nextUp } from '#lib/vault/vault.svelte.ts';

	let { data } = $props();
	const title = $derived(data.title.data ?? data.saved);
	const meta = $derived(title?.meta ?? undefined);
	const id = $derived({ ...data.ref, tmdbId: meta?.tmdbId });
	const saved = $derived(data.vault.find(id));
	const next = $derived(title && nextUp(title, (code) => data.vault.progressFor(id, code)));

	// Shows the season someone is in, until they pick another one.
	const ownSeason = $derived(
		title?.seasons.find((s) => s.episodes.some((e) => e.code === next?.code))?.number ??
			title?.seasons[0]?.number
	);
	let picked = $state<{ slug: string; season: number }>();
	const season = $derived(picked?.slug === data.ref.slug ? picked.season : ownSeason);
	const rest = later();
	/** More than fits under the title on any screen. */
	const FIRST = 3;
	const episodes = $derived(
		(title?.seasons.find((s) => s.number === season)?.episodes ?? []).slice(0, rest.now ? undefined : FIRST)
	);

	/** Saved once, but the source it came from is gone or no longer has it. */
	const gone = $derived(
		!data.title.data &&
			(data.title.error?.status === 404 ||
				data.providers?.data?.some((p) => p.id === data.ref.provider) === false)
	);

	let live = $state(false);
	onMount(() => void (live = true));
	const languages = $derived(
		live && data.ref.kind === 'series' && season !== undefined && title
			? reads().languages(data.ref, season)
			: undefined
	);
	let choosing = $state(false);
	const art = $derived(live && choosing ? reads().artwork(data.ref) : undefined);

	// Opening a title from a feed, search or suggestion saves the whole show. Playing is
	// always a separate choice. Going back or following a shared link saves nothing.
	let opened = $state(false);
	afterNavigate(({ type, from }) => {
		const route = from?.route.id ?? '';
		opened = route.startsWith('/tmdb') || (type === 'link' && !/^\/(watch|title)/.test(route));
	});
	$effect(() => {
		const fresh = data.title.data;
		if (!fresh || !data.vault.loaded) return;
		untrack(() => {
			if (saved) data.vault.enrich(fresh);
			else if (opened) {
				data.vault.add(fresh);
				notices.show(`${fresh.title} added to your vault`);
			}
			opened = false;
		});
	});

	async function choose(choice: ArtworkChoice) {
		try {
			await actions.chooseArtwork(data.ref, choice);
			await tabCache().refresh(data.title, { persist: true });
			choosing = false;
		} catch (cause) {
			notices.show((cause as Error).message);
		}
	}
</script>

<svelte:head><title>{title ? `${title.title} · ` : ''}Spilled Cinema</title></svelte:head>
<PreloadPicture url={meta?.backdrop ?? title?.poster} role="hero" sizes="100vw" />

<main>
	{#if title}
		<Picture url={meta?.backdrop ?? title.poster} role="hero" sizes="100vw" width={1280} height={720} priority />
		<h1>{title.title}</h1>
		{#if title.altTitle}<p>{title.altTitle}</p>{/if}
		<p>
			{[title.years ?? meta?.year, meta?.genres.join(', '), meta?.rating && `★ ${meta.rating.toFixed(1)}`]
				.filter(Boolean)
				.join(' · ')}
		</p>
		<p>{title.description ?? meta?.overview ?? ''}</p>

		{#if gone}
			<p data-state="no-source">None of this server's sources has this title right now.</p>
			{#if meta?.tmdbId}<a href={`/tmdb/${data.ref.kind}/${meta.tmdbId}`}>Look for it again</a>{/if}
		{:else if !canPlay(title)}
			<p data-state="not-playable">There is nothing to play for this title on this server.</p>
		{:else if next}
			<a href={watchHref(data.ref, next.code)}>{next.resume ? 'Resume' : 'Play'} {next.label ?? ''}</a>
		{/if}
		{#if saved}
			<button type="button" onclick={() => data.vault.remove(id)}>Remove from vault</button>
		{:else}
			<button type="button" onclick={() => data.vault.add(title)}>Add to vault</button>
		{/if}
		<button type="button" aria-pressed={saved?.favorite ?? false} onclick={() => data.vault.toggleFavorite(title)}>
			Favorite
		</button>
		{#if title.kind === 'movie' && canPlay(title)}
			<button type="button" onclick={() => download(data.ref, 'movie', title.title)}>Download</button>
		{/if}
		{#if data.session.data?.account}
			<button type="button" aria-expanded={choosing} onclick={() => (choosing = !choosing)}>Artwork</button>
		{/if}
		{#if art}
			<section aria-label="Artwork">
				<QueryState query={art} />
				{#if art.data}
					<button type="button" onclick={() => choose({ reset: true })}>Back to the usual artwork</button>
					{#each [['poster', art.data.posters], ['backdrop', art.data.backdrops], ['logo', art.data.logos]] as const as [field, options] (field)}
						<h2>{field}</h2>
						{#each options as option (option.url)}
							<button type="button" onclick={() => choose({ [field]: option.url })}>
								<Picture url={option.thumb} role="face" sizes="150px" width={150} height={field === 'poster' ? 225 : 84} alt={`Use this ${field}`} />
							</button>
						{/each}
					{/each}
				{/if}
			</section>
		{/if}

		{#if title.alternatives.length}
			<nav aria-label="Other sources">
				{#each title.alternatives as other (other.provider + other.slug)}
					<a href={titleHref(other)}>{other.providerLabel}</a>
				{/each}
			</nav>
		{/if}

		{#if title.kind === 'series'}
			{#if title.seasons.length > 1}
				<label>
					Season
					<select
						value={season}
						onchange={(e) => (picked = { slug: data.ref.slug, season: Number(e.currentTarget.value) })}
					>
						{#each title.seasons as s (s.number)}<option value={s.number}>{s.number}</option>{/each}
					</select>
				</label>
			{/if}
			<ol>
				{#each episodes as episode (episode.code)}
					{const progress = $derived(data.vault.progressFor(id, episode.code))}
					<li>
						{#snippet name()}
							<Picture url={episode.still} role="still" sizes="300px" width={300} height={169} />
							{episode.number}. {episode.title ?? `Episode ${episode.number}`}
						{/snippet}
						{#if canPlay(episode)}<a href={watchHref(data.ref, episode.code)}>{@render name()}</a>
						{:else}{@render name()}{/if}
						<!-- They come later. The empty line keeps their place. -->
						<div>
							<small>{(languages?.data?.episodes[episode.code] ?? []).map((l) => l.label).join(', ') || '\u00a0'}</small>
						</div>
						{#if progress?.d && !watched(progress)}<progress value={progress.t / progress.d}></progress>{/if}
						<button
							type="button"
							aria-pressed={watched(progress)}
							onclick={() => data.vault.setWatched(title, episode.code, !watched(progress))}>Watched</button
						>
						{#if canPlay(episode)}
							<button
								type="button"
								onclick={() => download(data.ref, episode.code, `${title.title} S${season} E${episode.number}`)}
								>Download</button
							>
						{/if}
					</li>
				{/each}
			</ol>
		{/if}

		{#if rest.now && meta?.cast.length}
			<h2>Cast</h2>
			<ul>
				{#each meta.cast as person, i (i)}
					<li>
						<Picture url={person.photo} role="face" sizes="92px" width={92} height={138} />
						{#if person.id}<a href={`/person/${person.id}`}>{person.name}</a>{:else}{person.name}{/if}
						{#if person.role}<small>{person.role}</small>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{:else}
		<QueryState query={data.title} onretry={() => tabCache().refresh(data.title)} />
		<button type="button" onclick={() => goto('/')}>Home</button>
	{/if}
</main>
