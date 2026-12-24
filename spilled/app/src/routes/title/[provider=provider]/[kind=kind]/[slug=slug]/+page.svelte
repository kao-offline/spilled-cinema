<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import { canPlay, count, day, runtime, titleHref, watched, watchHref, itemHref } from '#lib/api/format.ts';
	import { reads, type Episode, type LibraryItem, type SourcePlayer } from '#lib/api/index.ts';
	import { favor, keep } from '#lib/app.svelte.ts';
	import { download } from '#lib/downloads.svelte.ts';
	import { Here } from '#lib/here.svelte.ts';
	import { audioLine, audioOption, spokenIn } from '#lib/languages.ts';
	import { subtitleChoices } from '#lib/player/subtitles.ts';
	import { getPref, setPref } from '#lib/prefs.ts';
	import Actions, { type Action } from '#lib/ui/Actions.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { left, suggestionCard } from '#lib/ui/cards.ts';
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
	import Swap from '#lib/ui/Swap.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';
	import { nextUp } from '#lib/vault/vault.svelte.ts';
	import { suggestions } from '#lib/watchable.ts';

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
	/** Nothing on this server plays it. */
	const missing = $derived(Boolean(title) && (gone || !canPlay(title)));
	/** It is here after all, from another source. */
	const elsewhere = $derived(missing ? vault.elsewhere(id) : undefined);
	$effect(() => {
		if (elsewhere) void goto(itemHref(elsewhere as LibraryItem), { replace: true });
	});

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
	const spoken = (episode: Episode) => [...new Set((languages?.[episode.code] ?? []).map(audioLine))].join(', ');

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
	const withAds = ({ language, page }: SourcePlayer) => {
		const option = audioOption(language);
		return page === 'ads' ? { ...option, note: [option.note, 'Has ads'].filter(Boolean).join(' · ') } : option;
	};
	onMount(() => {
		audio = getPref('spilled-lang') ?? '';
		subtitles = getPref('spilled-subs') === 'off' ? 'off' : (getPref('spilled-subs-lang') ?? '');
	});
	/** The choice, also when it was made for a title whose source words it differently. */
	const heard = $derived.by(() => {
		const lang = spokenIn(audio);
		return spokenHere.find((l) => l.id === audio) ?? (lang ? spokenHere.find((l) => spokenIn(l.label) === lang) : undefined);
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
			onclick: () => favor(title)
		};
		const inVault: Action = {
			icon: saved ? 'check' : 'plus',
			label: saved ? 'Remove from vault' : 'Add to vault',
			onclick: () => keep(title, saved)
		};
		// What can't be played isn't worth keeping, but may be kept already.
		if (missing) return saved ? [inVault, heart] : [];
		return [
			inVault,
			heart,
			film
				? { icon: 'download', label: 'Download', onclick: () => void download(data.ref, 'movie', title.title) }
				: { icon: 'download', label: 'Download episodes', onclick: () => (sheet = 'download') }
		];
	});
	addToMenu((): MenuItem[] => {
		if (!title) return [];
		return [
			...(title.kind === 'series'
				? [{ icon: 'eye' as const, label: 'Watched episodes', onselect: () => (sheet = 'watched') }]
				: []),
			...(data.session.data?.account && !gone
				? [{ icon: 'image' as const, label: 'Choose artwork', href: `${titleHref(data.ref)}/artwork` }]
				: [])
		];
	});

	const here = new Here();
	const discover = $derived(live && rest.now ? reads().discover() : undefined);
	const similar = $derived.by(() => {
		if (!title) return [];
		const all = suggestions(here.list, discover?.data, title.kind)?.flatMap((rail) => rail.items) ?? [];
		const others = all.filter((item) => item.href !== titleHref(data.ref) && (!item.tmdbId || item.tmdbId !== meta?.tmdbId));
		return [...new Map(others.map((item) => [item.tmdbId ?? item.href, item])).values()].slice(0, 12);
	});

	// Looking at a title saves nothing. What is saved picks up new episodes and pictures.
	$effect(() => {
		const fresh = data.title.data;
		if (fresh && vault.loaded) untrack(() => saved && vault.enrich(fresh));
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
				{#if !missing && next && playHref}
					<Button kind="primary" size="main" href={playHref} data-first>
						{[next.resume ? 'Resume' : 'Play', next.label].filter(Boolean).join(' ')}
					</Button>
				{/if}
				{#if actions.length}<Actions {actions} />{/if}
			</Hero>
		{/snippet}

		{#if missing}
			<PageState
				title="Not on this server"
				text="There is nothing to play for this title here right now."
				state="not-playable"
				action={{ label: 'See what is here', icon: 'compass', href: '/explore' }}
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
				<Swap of={season}><List waiting={!title}>
					{#each episodes as episode (episode.code)}
						{const progress = $derived(vault.progressFor(id, episode.code))}
						{const playable = $derived(!gone && canPlay(episode))}
						<MediaItem
							title={name(episode)}
							image={episode.still ?? meta?.backdrop}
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
				</List></Swap>
			</Section>
		{:else if film}
			<Panel title="Playback">
				<Choice
					icon="languages"
					label="Audio"
					options={[{ id: '', label: 'Original' }, ...spokenHere.map(audioOption)]}
					selected={heard?.id ?? ''}
					onselect={chooseAudio}
				/>
				<Choice
					icon="captions"
					label="Subtitles"
					options={[
						{ id: '', label: 'Auto' },
						{ id: 'off', label: 'Off' },
						...written.map((lang) => ({ id: lang, label: SUBTITLES[lang] ?? lang, flag: lang }))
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
						...(players ?? []).map((p) => ({ ...withAds(p), id: p.id, label: p.hostLabel }))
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
			{#if similar.length}<Row title="You might also like" cards={similar.map(suggestionCard)} />{/if}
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
