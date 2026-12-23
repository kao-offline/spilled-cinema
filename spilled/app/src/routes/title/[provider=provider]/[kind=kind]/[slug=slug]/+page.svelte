<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import { canPlay, count, day, runtime, titleHref, tmdbHref, watched, watchHref } from '#lib/api/format.ts';
	import { reads, type Episode } from '#lib/api/index.ts';
	import { notices } from '#lib/app.svelte.ts';
	import { download } from '#lib/downloads.svelte.ts';
	import { subtitleChoices } from '#lib/player/subtitles.ts';
	import { getPref, setPref } from '#lib/prefs.ts';
	import Actions, { type Action } from '#lib/ui/Actions.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { left, tmdbCard } from '#lib/ui/cards.ts';
	import Choice from '#lib/ui/Choice.svelte';
	import Hero from '#lib/ui/Hero.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { later } from '#lib/ui/later.svelte.ts';
	import ListItem from '#lib/ui/ListItem.svelte';
	import List from '#lib/ui/List.svelte';
	import MediaItem from '#lib/ui/MediaItem.svelte';
	import { addToMenu, type MenuItem } from '#lib/ui/menu.svelte.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import People from '#lib/ui/People.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Row from '#lib/ui/Row.svelte';
	import Section from '#lib/ui/Section.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';
	import { nextUp } from '#lib/vault/vault.svelte.ts';

	let { data } = $props();
	const vault = $derived(data.vault);
	const title = $derived(data.title.data ?? data.saved);
	const meta = $derived(title?.meta ?? undefined);
	const id = $derived({ ...data.ref, tmdbId: meta?.tmdbId });
	const saved = $derived(vault.find(id));
	const next = $derived(title && nextUp(title, (code) => vault.progressFor(id, code)));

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
	const allEpisodes = $derived(title?.seasons.find((s) => s.number === season)?.episodes ?? []);
	const episodes = $derived(allEpisodes.slice(0, rest.now ? undefined : FIRST));

	/** Saved once, but the source it came from is gone or no longer has it. */
	const gone = $derived(
		!data.title.data &&
			(data.title.error?.status === 404 ||
				data.providers?.data?.some((p) => p.id === data.ref.provider) === false)
	);

	let live = $state(false);
	onMount(() => void (live = true));
	// An answer asked for inside a `$derived` is only followed by the next one, so each of
	// these takes two steps.
	const languagesRead = $derived(
		live && data.ref.kind === 'series' && season !== undefined && title
			? reads().languages(data.ref, season)
			: undefined
	);
	const languages = $derived(languagesRead?.data?.episodes);
	const spoken = (episode: Episode) => (languages?.[episode.code] ?? []).map((l) => l.label).join(', ');

	const name = (episode: Episode) => `${episode.number}. ${episode.title ?? `Episode ${episode.number}`}`;
	function about(episode: Episode) {
		const progress = vault.progressFor(id, episode.code);
		const state = watched(progress) ? 'Watched' : progress && progress.t > 0 ? left(progress) : undefined;
		return [day(episode.airDate), state].filter(Boolean).join(' · ');
	}
	const fetchEpisode = (episode: Episode) =>
		void download(data.ref, episode.code, `${title!.title} S${season} E${episode.number}`);

	// ---------------------------------------------------------------- a film's choices

	const film = $derived(title?.kind === 'movie' && canPlay(title));
	const playersRead = $derived(live && film ? reads().players(data.ref, 'movie') : undefined);
	const players = $derived(playersRead?.data?.players);
	const spokenHere = $derived(
		[...new Map((players ?? []).map((p) => [p.language.id, p.language])).values()].filter((l) => l.id)
	);
	const SUBTITLES: Record<string, string> = { cs: 'Czech', en: 'English', sk: 'Slovak' };
	const written = $derived([...new Set(subtitleChoices(players ?? []).map((s) => s.lang))]);
	let audio = $state('');
	let subtitles = $state('');
	let source = $state('');
	onMount(() => {
		audio = getPref('spilled-lang') ?? '';
		subtitles = getPref('spilled-subs') === 'off' ? 'off' : (getPref('spilled-subs-lang') ?? '');
	});
	const chooseAudio = (lang: string) => {
		audio = lang;
		setPref('spilled-lang', lang || null);
	};
	const chooseSubtitles = (lang: string) => {
		subtitles = lang;
		setPref('spilled-subs', lang === 'off' ? 'off' : 'on');
		if (lang !== 'off') setPref('spilled-subs-lang', lang || null);
	};
	const playHref = $derived(
		next && watchHref(data.ref, next.code) + (source ? `?source=${encodeURIComponent(source)}` : '')
	);

	// --------------------------------------------------------------------- what to do

	let sheet = $state<'download' | 'watched' | 'languages'>();
	const actions = $derived.by((): Action[] => {
		if (!title) return [];
		const heart: Action = {
			icon: 'heart',
			label: 'Favorite',
			pressed: saved?.favorite ?? false,
			onclick: () => vault.toggleFavorite(title)
		};
		if (gone || !canPlay(title)) return [heart];
		return [
			heart,
			film
				? { icon: 'download', label: 'Download', onclick: () => void download(data.ref, 'movie', title.title) }
				: { icon: 'download', label: 'Download episodes', onclick: () => (sheet = 'download') }
		];
	});
	addToMenu((): MenuItem[] => {
		if (!title) return [];
		return [
			saved
				? { icon: 'trash-2', label: 'Remove from vault', onselect: () => vault.remove(id) }
				: { icon: 'plus', label: 'Add to vault', onselect: () => vault.add(title) },
			...(title.kind === 'series'
				? [{ icon: 'eye' as const, label: 'Watched episodes', onselect: () => (sheet = 'watched') }]
				: []),
			...(data.session.data?.account && !gone
				? [{ icon: 'image' as const, label: 'Choose artwork', href: `${titleHref(data.ref)}/artwork` }]
				: [])
		];
	});

	const discover = $derived(live && rest.now ? reads().discover() : undefined);
	const similar = $derived.by(() => {
		if (!title) return [];
		const all = discover?.data?.rails.flatMap((rail) => rail.items) ?? [];
		const others = all.filter((item) => item.kind === title.kind && item.tmdbId !== meta?.tmdbId);
		return [...new Map(others.map((item) => [item.tmdbId, item])).values()].slice(0, 12);
	});

	// Opening a title from a feed, search or suggestion saves the whole show. Playing is
	// always a separate choice. Going back or following a shared link saves nothing.
	let opened = $state(false);
	afterNavigate(({ type, from }) => {
		const route = from?.route.id ?? '';
		opened = route.startsWith('/tmdb') || (type === 'link' && !/^\/(watch|title)/.test(route));
	});
	$effect(() => {
		const fresh = data.title.data;
		if (!fresh || !vault.loaded) return;
		untrack(() => {
			if (saved) vault.enrich(fresh);
			else if (opened) {
				vault.add(fresh);
				notices.show(`${fresh.title} added to your vault`);
			}
			opened = false;
		});
	});
</script>

{#if !title && data.title.error}
	<Page title="Title" quiet>
		{#if data.title.error.retryable}
			<Problem query={data.title} title="This title didn't load" />
		{:else}
			<PageState
				alert
				title="This title isn't here"
				text={data.title.error.message}
				state="error"
				action={{ label: 'Search for it', icon: 'search', href: '/search' }}
			/>
		{/if}
	</Page>
{:else}
	<Page title={title?.title ?? 'Loading'} tab={title?.title ?? ''} kind="title" art={meta?.backdrop ?? title?.poster}>
		{#snippet hero()}
			<Hero
				title={title?.title ?? ''}
				logo={meta?.logo}
				rating={meta?.rating}
				meta={title
					? [
							title.years ?? meta?.year,
							title.kind === 'movie' ? runtime(meta?.runtime) : title.seasons.length && count(title.seasons.length, 'season'),
							meta?.genres.slice(0, 2).join(', ')
						]
					: []}
				text={title ? (title.description ?? meta?.overview ?? '') : ''}
			>
				{#if !gone && next && playHref}
					<Button kind="primary" size="main" href={playHref} data-first>
						{[next.resume ? 'Resume' : 'Play', next.label].filter(Boolean).join(' ')}
					</Button>
				{/if}
				{#if actions.length}<Actions {actions} />{/if}
			</Hero>
		{/snippet}

		{#if title && gone}
			<PageState
				title="No source has this right now"
				text="None of this server's sources has this title right now."
				state="no-source"
				action={meta?.tmdbId
					? { label: 'Look for it again', icon: 'refresh-cw', href: tmdbHref({ kind: data.ref.kind, tmdbId: meta.tmdbId }) }
					: undefined}
			/>
		{:else if title && !canPlay(title)}
			<PageState
				title="Nothing to play here"
				text="There is nothing to play for this title on this server."
				state="not-playable"
			/>
		{/if}

		{#if data.ref.kind === 'series'}
			<Section
				title="Episodes"
				more={languages && episodes.some(spoken) ? { label: 'Languages', onclick: () => (sheet = 'languages') } : undefined}
			>
				{#if title && title.seasons.length > 1}
					<Tabs
						label="Seasons"
						tabs={title.seasons.map((s) => ({ id: `${s.number}`, label: `Season ${s.number}` }))}
						selected={`${season}`}
						onselect={(number) => (picked = { slug: data.ref.slug, season: Number(number) })}
					/>
				{/if}
				<List waiting={!title}>
					{#each episodes as episode (episode.code)}
						{const progress = $derived(vault.progressFor(id, episode.code))}
						{const playable = $derived(!gone && canPlay(episode))}
						<MediaItem
							title={name(episode)}
							image={episode.still}
							href={playable ? watchHref(data.ref, episode.code) : undefined}
							note={about(episode)}
							more={spoken(episode) && `Audio  ${spoken(episode)}`}
							watched={progress?.d ? progress.t / progress.d : undefined}
						>
							{#snippet actions()}
								{#if playable}
									<IconButton flat icon="download" label={`Download ${name(episode)}`} onclick={() => fetchEpisode(episode)} />
								{/if}
							{/snippet}
						</MediaItem>
					{/each}
				</List>
			</Section>
		{:else if film}
			<Panel title="Playback">
				<Choice
					icon="languages"
					label="Audio"
					options={[{ id: '', label: 'Original' }, ...spokenHere]}
					selected={audio}
					value={audio && !spokenHere.some((l) => l.id === audio) ? 'Original' : undefined}
					onselect={chooseAudio}
				/>
				<Choice
					icon="captions"
					label="Subtitles"
					options={[
						{ id: '', label: 'Auto' },
						{ id: 'off', label: 'Off' },
						...written.map((lang) => ({ id: lang, label: SUBTITLES[lang] ?? lang }))
					]}
					selected={subtitles}
					value={SUBTITLES[subtitles]}
					onselect={chooseSubtitles}
				/>
				<Choice
					icon="layers"
					label="Source"
					options={[
						{ id: '', label: 'Auto' },
						...(players ?? []).map((p) => ({ id: p.id, label: p.hostLabel, note: p.language.label }))
					]}
					selected={source}
					onselect={(chosen) => (source = chosen)}
				/>
			</Panel>
		{/if}

		{#if rest.now && title}
			{#if title.alternatives.length}
				<Panel title="Other sources">
					{#each title.alternatives as other (other.provider + other.slug)}
						<ListItem icon="layers" label={other.providerLabel} href={titleHref(other)} />
					{/each}
				</Panel>
			{/if}
			{#if meta && (meta.cast.length || meta.directors.length)}
				<Section title="About"><People {meta} /></Section>
			{/if}
			{#if similar.length}<Row title="You might also like" cards={similar.map(tmdbCard)} />{/if}
		{/if}
	</Page>
{/if}

{#if sheet && title}
	<Sheet
		title={{ download: 'Download', watched: 'Watched episodes', languages: 'Languages' }[sheet]}
		onclose={() => (sheet = undefined)}
	>
		<ul>
			{#each allEpisodes as episode (episode.code)}
				{#if sheet === 'watched'}
					<ListItem
						label={name(episode)}
						checked={watched(vault.progressFor(id, episode.code))}
						onchange={(on) => vault.setWatched(title, episode.code, on)}
					/>
				{:else if sheet === 'languages'}
					<ListItem label={name(episode)} note={spoken(episode) || 'Not known'} />
				{:else if canPlay(episode)}
					<ListItem icon="download" label={name(episode)} onclick={() => fetchEpisode(episode)} />
				{/if}
			{/each}
		</ul>
	</Sheet>
{/if}
