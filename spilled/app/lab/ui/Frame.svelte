<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import type { LibraryItem } from '#lib/api/types.ts';
	import type { PlayerEngine, PlayerState } from '#lib/player/engine.ts';
	import Skin from '#lib/player/Skin.svelte';
	import UpNext from '#lib/player/UpNext.svelte';
	import Actions from '#lib/ui/Actions.svelte';
	import Backdrop from '#lib/ui/Backdrop.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Buttons from '#lib/ui/Buttons.svelte';
	import Choice from '#lib/ui/Choice.svelte';
	import Code from '#lib/ui/Code.svelte';
	import Dock from '#lib/ui/Dock.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Form from '#lib/ui/Form.svelte';
	import Hero from '#lib/ui/Hero.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import List from '#lib/ui/List.svelte';
	import ListItem from '#lib/ui/ListItem.svelte';
	import MediaItem from '#lib/ui/MediaItem.svelte';
	import Meter from '#lib/ui/Meter.svelte';
	import { DOCK } from '#lib/ui/navigation.ts';
	import Notice from '#lib/ui/Notice.svelte';
	import Options from '#lib/ui/Options.svelte';
	import Pad from '#lib/ui/Pad.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Panel from '#lib/ui/Panel.svelte';
	import Person from '#lib/ui/Person.svelte';
	import PictureChoice from '#lib/ui/PictureChoice.svelte';
	import Row from '#lib/ui/Row.svelte';
	import Section from '#lib/ui/Section.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Shelf from '#lib/ui/Shelf.svelte';
	import Tabs, { type Tab } from '#lib/ui/Tabs.svelte';
	import TopBar from '#lib/ui/TopBar.svelte';
	import poster from './poster.svg?no-inline';
	import still from './still.svg?no-inline';

	let { size }: { size: string } = $props();
	onMount(() => {
		// After the layout has set the size of this browser.
		queueMicrotask(() => {
			if (size === 'tv') document.documentElement.dataset.size = 'tv';
			else delete document.documentElement.dataset.size;
		});
	});

	const none = () => {};
	let tab = $state('all');
	let source = $state('/');
	let on = $state(true);
	let off = $state(false);
	let place = $state('/');
	let audio = $state('en');
	let picture = $state('1');
	let heart = $state(true);
	let typed = $state('Silent');

	const TABS: Tab[] = [
		{ id: 'all', label: 'All' },
		{ id: 'movie', label: 'Films' },
		{ id: 'series', label: 'Series' }
	];
	const SOURCES: Tab[] = [
		{ id: '/', label: 'Home', icon: 'sign' },
		{ id: 'files', label: 'My files', icon: 'hard-drive' },
		{ id: 'other', label: 'Archive', icon: 'layers' }
	];
	const LANGUAGES = [
		{ id: 'en', label: 'English' },
		{ id: 'cs', label: 'Czech', note: 'Dubbing' }
	];
	const cards = (image: string, count = 8) =>
		Array.from({ length: count }, (_, n) => ({
			id: `${n}`,
			href: '#',
			title: n === 1 ? 'A title too long for the width of one card' : 'Silent Harbour',
			note: 'Series · 2025',
			image: n === 2 ? null : image,
			progress: 0.2 + n / 10
		}));
	const saved = [1, 2, 3].map(
		(n) => ({ provider: 'files', kind: n % 2 ? 'series' : 'movie', slug: `${n}`, title: `Harbour ${n}`, poster, years: '2025' }) as LibraryItem
	);

	const engine = new Proxy({}, { get: () => none, set: () => true }) as unknown as PlayerEngine;
	const playing = {
		phase: 'ready',
		message: '',
		paused: true,
		ended: false,
		buffering: false,
		time: 1448,
		duration: 3369,
		buffered: 1900,
		volume: 1,
		muted: false,
		rate: 1,
		tapForSound: false,
		auto: true,
		current: null,
		players: [],
		failed: [],
		languages: LANGUAGES,
		language: 'en',
		switching: false,
		audioTracks: [],
		audioTrack: 0,
		subtitles: [{ id: 'cs', label: 'Czech' }],
		subtitle: 'cs',
		subtitleError: '',
		cues: ['Two lines of subtitles\nthat someone says'],
		segments: [],
		skip: undefined,
		hasNext: true
	} as unknown as PlayerState;
	const player = (some: object) => ({
		engine,
		state: { ...playing, ...some } as PlayerState,
		screen: { mode: 'off', turned: false, landscape: false } as const,
		filled: false,
		toggleFullscreen: none,
		toggleFill: none,
		back: none,
		title: 'Silent Harbour',
		line: 'S1 E3 · In Perpetuity'
	});
</script>

{#snippet part(name: string, about: string, content: Snippet)}
	<section class="part" id={name.toLowerCase().replaceAll(' ', '-')}>
		<header>
			<h2 class="type-head">{name}</h2>
			<p class="type-small text-soft">{about}</p>
		</header>
		{@render content()}
	</section>
{/snippet}
{#snippet stage(content: Snippet, kind = '')}
	<div class={['stage', kind]}>
		<img src={still} alt="" crossorigin="anonymous" />
		<div class="on">{@render content()}</div>
	</div>
{/snippet}

<main>
	{@render part('Button', 'primary, glass, with an icon, busy, off; main and wide', buttons)}
	{@render part('Icon button', 'every size, busy, and several in one pill', iconButtons)}
	{@render part('Tabs', 'tabs, and the sources of the bar at the top', tabs)}
	{@render part('Top bar', 'with the sources, and with the way back', bars)}
	{@render part('Dock', 'press a place to see the droplet move', dock)}
	{@render part('Hero', 'Home, and the page of a title', heroes)}
	{@render part('Row', 'up next, wide pictures, posters, waiting, empty', rows)}
	{@render part('Shelf', 'everything saved: tabs, sorting, and an empty one', shelf)}
	{@render part('List', 'episodes and files', lists)}
	{@render part('Panel', 'links, choices, switches, busy', panels)}
	{@render part('Field and form', 'empty, filled, an error, busy', forms)}
	{@render part('Sheet', 'choices, one of them chosen', sheets)}
	{@render part('Page state', 'empty, error, busy; and a notice', states)}
	{@render part('Pictures to choose', 'and places for them', choices)}
	{@render part('Account', 'a person, the storage, a code to scan, the pad of the remote', others)}
	{@render part('Player', 'paused, finding a source, stuck, and the next episode', players)}
</main>

{#snippet buttons()}
	{@render stage(allButtons)}
	{@render allButtons()}
{/snippet}
{#snippet allButtons()}
	<Buttons>
		<Button kind="primary">Play</Button>
		<Button kind="primary" busy>Play</Button>
		<Button kind="primary" disabled>Play</Button>
		<Button icon="play">Resume</Button>
		<Button busy>Resume</Button>
		<Button disabled>Resume</Button>
		<Button flat>On the page</Button>
		<Button kind="primary" size="main">Resume S1 E3</Button>
	</Buttons>
{/snippet}
{#snippet iconButtons()}
	{@render stage(allIconButtons)}
{/snippet}
{#snippet allIconButtons()}
	<Buttons>
		<IconButton icon="ellipsis" label="Round" />
		<IconButton icon="refresh-cw" label="Small" size="small" />
		<IconButton icon="search" label="Bar" size="bar" />
		<IconButton icon="rotate-ccw" label="Seek" size="seek" />
		<IconButton icon="play" label="Play" size="play" />
		<IconButton icon="refresh-cw" label="Busy" busy />
		<Actions
			actions={[
				{ icon: 'heart', label: 'Favorite', pressed: heart, onclick: () => (heart = !heart) },
				{ icon: 'download', label: 'Download' },
				{ icon: 'trash-2', label: 'Off', disabled: true }
			]}
		/>
	</Buttons>
{/snippet}
{#snippet tabs()}
	{@render stage(allTabs)}
{/snippet}
{#snippet allTabs()}
	<Tabs label="Kind" tabs={TABS} selected={tab} onselect={(id) => (tab = id)} />
	<Tabs kind="sources" label="Sources" tabs={SOURCES} selected={source} onselect={(id) => (source = id)} />
{/snippet}
{#snippet bars()}
	{@render stage(homeBar, 'bar')}
	{@render stage(backBar, 'bar')}
{/snippet}
{#snippet homeBar()}<TopBar kind="home" sources={SOURCES} {source} onmenu={none} />{/snippet}
{#snippet backBar()}<TopBar kind="back" onmenu={none} />{/snippet}
{#snippet dock()}
	{@render stage(theDock, 'dock')}
{/snippet}
{#snippet theDock()}
	<!-- Its links stay here. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div
		onclickcapture={(event) => {
			event.preventDefault();
			event.stopPropagation();
			place = (event.target as Element).closest('a')?.getAttribute('href') ?? place;
		}}
	>
		<Dock places={DOCK} current={place} open />
	</div>
{/snippet}
{#snippet heroes()}
	<div class="hero home">
		<Backdrop url={still} kind="home" />
		<Hero kind="home" title="Silent Harbour" rating={8.7} meta={[2025, '2 seasons']} text="A quiet town keeps a secret that nobody talks about.">
			<Button icon="play">Play</Button>
			<Actions actions={[{ icon: 'heart', label: 'Favorite' }, { icon: 'info', label: 'Episodes' }]} />
		</Hero>
	</div>
	<div class="hero">
		<Backdrop url={still} kind="title" />
		<Hero title="A long name of a film that needs two lines" rating={8.7} meta={[2025, '2h 49m', 'Drama']} text="A quiet town keeps a secret that nobody talks about.">
			<Button kind="primary" size="main">Play</Button>
			<Actions actions={[{ icon: 'heart', label: 'Favorite', pressed: true }, { icon: 'download', label: 'Download' }]} />
		</Hero>
	</div>
{/snippet}
{#snippet rows()}
	<Row title="Up Next" kind="up-next" cards={cards(still)} refresh={{ onclick: none, busy: false }} />
	<Row title="Wide" kind="still" cards={cards(still)} more={{ label: 'View all', href: '#' }} />
	<Row title="Posters" cards={cards(poster, 14)} />
	<Row title="Waiting" kind="up-next" cards={undefined} />
	<Row title="Waiting" cards={undefined} />
	<Row title="Empty" cards={[]}>
		{#snippet empty()}<PageState title="Nothing here yet" text="What you save shows here." />{/snippet}
	</Row>
{/snippet}
{#snippet shelf()}
	<Shelf title="All titles" items={saved} empty={{ title: '', text: '' }} />
	<Shelf title="All titles" items={[]} empty={{ title: 'Your vault is empty', text: 'Save something to find it here.' }} />
{/snippet}
{#snippet lists()}
	<List>
		<MediaItem title="1. Watched in part" note="10 Jan 2025 · 32 min left" more="Audio EN CZ" image={still} href="#" watched={0.4}>
			{#snippet actions()}<IconButton flat icon="download" label="Download" />{/snippet}
		</MediaItem>
		<MediaItem title="2. An episode" note="17 Jan 2025" image={still} href="#" />
		<MediaItem size="file" title="A file on its way" note="64%" image={still} progress={0.64}>
			{#snippet actions()}<IconButton flat icon="x" label="Cancel" />{/snippet}
		</MediaItem>
		<MediaItem size="file" title="A file without a picture" note="On the server" href="#" />
	</List>
{/snippet}
{#snippet panels()}
	<Panel title="Settings" note="A line that explains it.">
		<Choice icon="languages" label="Audio" options={LANGUAGES} selected={audio} onselect={(id) => (audio = id)} />
		<ListItem icon="download" label="A link" value="18.4 GB" href="#" />
		<ListItem icon="skip-forward" label="On" checked={on} onchange={(next) => (on = next)} />
		<ListItem icon="eye" label="Off" note="With a note" checked={off} onchange={(next) => (off = next)} />
		<ListItem icon="log-out" label="Busy" busy onclick={none} />
		<ListItem icon="info" label="Only words" value="1.0" />
	</Panel>
{/snippet}
{#snippet forms()}
	<Field label="Search films and series" icon="search" size="search" bind:value={typed} />
	<Form submit="Sign in" onsubmit={() => { throw new Error("That username and password don't match an account."); }}>
		<Field label="Username" icon="user" hint="Press the button to see an error" />
		<Field label="Password" icon="lock" type="password" value="password" />
	</Form>
	<Form kind="glass" flat submit="Takes forever" onsubmit={() => new Promise(none)}>
		<Field flat label="On the page" />
	</Form>
{/snippet}
{#snippet sheets()}
	{@render stage(sheet, 'screen')}
{/snippet}
{#snippet sheet()}
	<Sheet inside title="Audio and subtitles" onclose={none}>
		<Options label="Audio" options={LANGUAGES} selected={audio} onselect={(id) => (audio = id)} />
		<ul><ListItem label="Autoplay next episode" checked={on} onchange={(next) => (on = next)} /></ul>
	</Sheet>
{/snippet}
{#snippet states()}
	<PageState title="Nothing here yet" text="What you save shows here." action={{ label: 'Explore', icon: 'compass' }} />
	<PageState alert title="This didn't load" text="The server can't be reached." action={{ label: 'Try again', icon: 'refresh-cw' }} />
	<PageState alert title="This didn't load" text="Trying again." action={{ label: 'Try again', busy: true }} />
	{@render stage(notice, 'bar')}
{/snippet}
{#snippet notice()}<Notice notice={{ id: 1, text: "Saved to your vault" }} onclose={() => {}} />{/snippet}
{#snippet choices()}
	<PictureChoice
		label="Backdrop"
		kind="backdrop"
		options={['1', '2', '3'].map((id) => ({ id, image: still }))}
		selected={picture}
		onselect={(id) => (picture = id)}
	/>
	<PictureChoice label="Poster" kind="poster" options={undefined} selected={undefined} onselect={none} />
{/snippet}
{#snippet others()}
	<Person name="Olga" link={{ label: 'Manage profile', href: '#' }} />
	<Meter label="On this device" value="18.4 GB of 64 GB" part={0.29} />
	<Section title="Code"><Code image={undefined} url="https://spilled.example/remote" /></Section>
	<Pad onpress={none} />
{/snippet}
{#snippet players()}
	{@render stage(paused, 'screen')}
	{@render stage(finding, 'screen')}
	{@render stage(stuck, 'screen')}
	{@render stage(next, 'screen')}
{/snippet}
{#snippet paused()}<Skin {...player({ skip: { label: 'Skip intro', to: 90 } })} />{/snippet}
{#snippet finding()}<Skin {...player({ phase: 'finding', cues: [] })} />{/snippet}
{#snippet stuck()}<Skin {...player({ phase: 'stuck', message: 'None of the sources answered.', cues: [] })} />{/snippet}
{#snippet next()}
	<UpNext label="S1 E4" title="The You You Are" image={still} seconds={12} onplay={none} oncancel={none} />
{/snippet}

<style>
	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--section-gap);
		padding: var(--page-margin);
	}
	.part {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-xl);
		padding-top: var(--space-xl);
		border-top: 1px solid var(--divider);
	}
	/* Everything that is fixed to the screen stays in its stage. */
	.stage {
		position: relative;
		overflow: hidden;
		border-radius: var(--panel-radius);
		container: player / size;
		height: max(38dvh, var(--title-top));
		transform: translateZ(0);
	}
	.stage > img {
		position: absolute;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.on {
		position: relative;
		display: grid;
		height: 100%;
		align-content: center;
		justify-items: start;
		gap: var(--space-xl);
		padding: var(--page-margin);
	}
	.bar {
		height: calc(3 * var(--bar-height));
	}
	.dock {
		height: calc(2 * var(--dock-height));
	}
	.screen {
		height: 100dvh;
	}
	.screen .on {
		position: static;
	}
	.hero {
		position: relative;
		z-index: 0;
		overflow: hidden;
		min-height: var(--title-height);
		padding: var(--title-top) var(--page-margin) var(--space-xl);
	}
	.home {
		padding-top: var(--home-top);
	}
</style>
