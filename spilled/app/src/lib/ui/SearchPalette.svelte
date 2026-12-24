<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { canPlay, fold, itemHref, titleHref } from '#lib/api/format.ts';
	import { reads, tabCache, type Query, type SearchHit } from '#lib/api/index.ts';
	import type { Vault } from '#lib/vault/vault.svelte.ts';
	import { getPref, setPref } from '#lib/prefs.ts';
	import { sameTitle } from '#lib/vault/ops.ts';
	import Icon from './Icon.svelte';
	import Picture from './Picture.svelte';
	import Sheet from './Sheet.svelte';

	type Option = {
		id: string;
		href: string;
		title: string;
		note: string;
		group: string;
		icon: 'library' | 'play';
		image: string | null | undefined;
		/** It is a poster, not a wide picture. */
		tall: boolean;
	};

	interface Props {
		vault: Vault;
		onclose: () => void;
	}

	let { vault, onclose }: Props = $props();
	const id = $props.id();
	let value = $state('');
	let active = $state(0);
	let query = $state.raw<Query<SearchHit[]> | undefined>();
	let input = $state<HTMLInputElement>();
	let recent = $state.raw<string[]>([]);
	const term = $derived(value.trim());
	const kept = $derived.by(() => {
		const folded = fold(term);
		return folded ? vault.playable.filter((item) => fold(item.title).includes(folded)).slice(0, 5) : [];
	});
	const saved = $derived(
		kept.map(
				(item): Option => ({
					id: `${item.provider ?? ''}:${item.kind}:${item.slug ?? item.tmdbId ?? item.title}`,
					href: itemHref(item),
					title: item.title,
					note: [item.years, item.kind === 'movie' ? 'Film' : 'Series', 'In your library']
						.filter(Boolean)
						.join(' · '),
					group: 'Your library',
					icon: 'library',
					image: item.bannerLogo ?? item.backdrop ?? item.poster,
					tall: !item.bannerLogo && !item.backdrop
				})
		)
	);
	const matches = $derived.by(() =>
		(query?.data ?? [])
			.filter((hit) => canPlay(hit) && vault.canWatch(hit) !== false)
			.filter((hit) => !kept.some((item) => sameTitle(item, hit)))
			.slice(0, 12)
			.map(
				(hit): Option => ({
					id: `${hit.provider}:${hit.kind}:${hit.slug}`,
					href: titleHref(hit),
					title: hit.title,
					note: [hit.years, hit.kind === 'movie' ? 'Film' : 'Series']
						.filter(Boolean)
						.join(' · '),
					group: 'Playable matches',
					icon: 'play',
					image: hit.banner ?? hit.backdrop ?? hit.poster,
					tall: !hit.banner && !hit.backdrop
				})
			)
	);
	const options = $derived([...saved, ...matches]);

	$effect(() => {
		const search = term;
		query = undefined;
		active = 0;
		if (search.length < 2) return;
		const timer = setTimeout(() => {
			query = reads().search(search);
		}, 160);
		return () => clearTimeout(timer);
	});

	onMount(() => {
		try {
			const stored: unknown = JSON.parse(getPref('spilled-searches') ?? '[]');
			recent = Array.isArray(stored)
				? stored.filter((item): item is string => typeof item === 'string').slice(0, 6)
				: [];
		} catch {
			recent = [];
		}
	});

	function remember(): void {
		if (!term) return;
		recent = [term, ...recent.filter((item) => fold(item) !== fold(term))].slice(0, 6);
		setPref('spilled-searches', JSON.stringify(recent));
	}

	function open(option: Option): void {
		remember();
		onclose();
		void goto(option.href);
	}

	function key(event: KeyboardEvent): void {
		if (!options.length) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			active = (active + 1) % options.length;
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			active = (active + options.length - 1) % options.length;
		} else if (event.key === 'Enter') {
			event.preventDefault();
			open(options[active]!);
		}
	}

	function chooseRecent(search: string): void {
		value = search;
		input?.focus({ preventScroll: true });
	}

	function retry(): void {
		if (query) void tabCache().refresh(query);
	}
</script>

<Sheet title="Search" popup class="command" {onclose}>
	<div class="palette">
		<div class="entry">
			<Icon name="search" />
			<label class="unseen" for={`${id}-input`}>Search playable films and series</label>
			<input
				data-first
				id={`${id}-input`}
				bind:this={input}
				bind:value
				type="search"
				placeholder="Search films and series"
				role="combobox"
				aria-autocomplete="list"
				aria-expanded={options.length > 0}
				aria-controls={`${id}-results`}
				aria-activedescendant={options[active] ? `${id}-option-${active}` : undefined}
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				onkeydown={key}
			/>
			<kbd>ESC</kbd>
			<button type="button" aria-label="Close search" onclick={onclose}><Icon name="x" small /></button>
		</div>

		<div class="results" id={`${id}-results`} role="listbox" aria-label="Search results">
			{#if options.length}
				{#each options as option, index (option.id)}
					{#if index === 0 || options[index - 1]?.group !== option.group}
						<p class="group type-small text-soft">{option.group}</p>
					{/if}
					<button
						id={`${id}-option-${index}`}
						type="button"
						role="option"
						aria-selected={active === index}
						class={{ active: active === index }}
						onpointermove={() => (active = index)}
						onclick={() => open(option)}
					>
						<span class={['mark', { tall: option.tall }]}>
							{#if option.image}
								<Picture url={option.image} role="still" sizes="128px" width={128} height={72} />
							{:else}<Icon name={option.icon} small />{/if}
						</span>
						<span class="words">
							<span class="type-label line">{option.title}</span>
							<span class="type-small text-soft line">{option.note}</span>
						</span>
						<Icon name="chevron-right" small />
					</button>
				{/each}
			{:else if query?.error && !query.data}
				<div class="empty" role="alert">
					<p class="type-label">Search couldn't load</p>
					<p class="type-small text-soft">{query.error.message}</p>
					<button class="retry type-small" type="button" onclick={retry}>Try again</button>
				</div>
			{:else if term.length >= 2 && (!query || query.loading)}
				<p class="empty type-small text-soft" aria-live="polite">Searching playable titles…</p>
			{:else if term.length >= 2}
				<p class="empty type-small text-soft">No playable matches for “{term}”.</p>
			{:else if term}
				<p class="empty type-small text-soft">Type one more character to search.</p>
			{:else if recent.length}
				<p class="group type-small text-soft">Recent searches</p>
				{#each recent as search (search)}
					<button class="recent" type="button" onclick={() => chooseRecent(search)}>
						<Icon name="history" small />
						<span class="type-body line">{search}</span>
						<Icon name="chevron-right" small />
					</button>
				{/each}
			{:else}
				<p class="empty type-small text-soft">Search titles you can play on this server.</p>
			{/if}
		</div>

		<div class="footer type-small text-soft">
			<span>↑ ↓ move <b>·</b> Enter open</span>
			<span>Ctrl K / ⌘ K</span>
		</div>
	</div>
</Sheet>

<style>
	.palette {
		display: flex;
		height: 100%;
		min-height: 0;
		flex-direction: column;
	}
	.entry {
		display: flex;
		flex: none;
		align-items: center;
		gap: var(--space-m);
		min-height: var(--search-height);
		padding-inline: var(--space-l);
		border-bottom: 1px solid var(--divider);
	}
	input {
		flex: 1;
		min-width: 0;
		height: var(--search-height);
		appearance: none;
		font: inherit;
	}
	input:focus {
		outline: none;
	}
	input::placeholder {
		color: var(--text-soft);
		opacity: 1;
	}
	input::-webkit-search-cancel-button {
		display: none;
	}
	kbd {
		flex: none;
		padding: var(--space-2xs) var(--space-s);
		border: 1px solid var(--divider);
		border-radius: var(--option-radius);
		color: var(--text-soft);
		font: inherit;
		font-size: var(--type-small);
	}
	.entry button {
		display: grid;
		width: var(--small-round-size);
		height: var(--small-round-size);
		flex: none;
		place-items: center;
		border-radius: var(--pill);
	}
	.results {
		min-height: 0;
		flex: 1;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: var(--space-s);
		scrollbar-width: thin;
	}
	.group {
		padding: var(--space-s) var(--space-m);
	}
	.results > button {
		display: flex;
		width: 100%;
		min-height: var(--list-row);
		align-items: center;
		gap: var(--space-m);
		padding: var(--space-s) var(--space-m);
		border-radius: var(--option-radius);
		text-align: left;
	}
	.results > button.active,
	.results > button:focus-visible {
		background: var(--selected);
		outline: none;
	}
	.mark {
		display: grid;
		width: var(--search-art);
		flex: none;
		place-items: center;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border-radius: var(--option-radius);
		background: var(--panel);
	}
	.mark :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.tall :global(img) {
		object-position: 50% 22%;
	}
	.words {
		display: grid;
		min-width: 0;
		flex: 1;
		gap: var(--space-2xs);
	}
	.line {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.empty {
		display: grid;
		gap: var(--space-s);
		padding: var(--space-xl) var(--space-m);
		text-align: center;
	}
	.retry {
		justify-self: center;
		padding: var(--space-s) var(--space-m);
		border-radius: var(--option-radius);
		background: var(--hover);
	}
	.recent {
		display: flex;
		width: 100%;
		align-items: center;
		gap: var(--space-m);
		padding: var(--space-m);
		border-radius: var(--option-radius);
		text-align: left;
	}
	.recent span {
		flex: 1;
	}
	.footer {
		display: flex;
		flex: none;
		justify-content: space-between;
		padding: var(--space-m) var(--space-l);
		border-top: 1px solid var(--divider);
	}
	@media (hover: hover) {
		.entry button:hover,
		.recent:hover,
		.retry:hover {
			background: var(--hover);
		}
	}
</style>
