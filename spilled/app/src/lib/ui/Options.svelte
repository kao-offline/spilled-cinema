<script lang="ts" generics="T extends string">
	import Flag from './Flag.svelte';
	import Icon from './Icon.svelte';

	/** Choices under each other in a sheet, one of them chosen. */
	interface Props {
		label: string;
		options: { id: T; label: string; note?: string | undefined; flag?: string | undefined }[];
		selected: T | undefined;
		onselect: (id: T) => void;
		/** The sheet's title already says what they are. */
		quiet?: boolean;
	}
	let { label, options, selected, onselect, quiet = false }: Props = $props();
	const id = $props.id();
	/** Once one has a flag, all names start at the same place. */
	const flags = $derived(options.some((option) => option.flag));

	/** Up and down go through them, as in any list of choices. */
	function key(event: KeyboardEvent) {
		const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
		const next = step && (event.currentTarget as HTMLElement).querySelectorAll('button');
		if (!next) return;
		const at = [...next].indexOf(document.activeElement as HTMLButtonElement);
		const to = next[at + step];
		if (!to) return;
		event.preventDefault();
		event.stopPropagation();
		to.focus();
	}
</script>

<div role="radiogroup" aria-labelledby={id} tabindex="-1" onkeydown={key}>
	<h3 class={['type-meta', 'text-soft', { unseen: quiet }]} {id}>{label}</h3>
	{#each options as option (option.id)}
		<button type="button" role="radio" aria-checked={option.id === selected} onclick={() => onselect(option.id)}>
			{#if flags}<Flag id={option.flag} />{/if}
			<span class="type-label name">{option.label}</span>
			{#if option.note}<span class="type-small text-soft note">{option.note}</span>{/if}
			{#if option.id === selected}<span class="check"><Icon name="check" small /></span>{/if}
		</button>
	{/each}
</div>

<style>
	div + :global(div[role='radiogroup']) {
		margin-top: var(--space-l);
	}
	h3:not(.unseen) {
		padding: var(--space-s) var(--space-m);
	}
	button {
		display: flex;
		width: 100%;
		min-height: var(--sheet-row);
		align-items: center;
		gap: var(--space-m);
		margin-bottom: var(--sheet-row-gap);
		padding: var(--space-xs) var(--space-m);
		border-radius: var(--option-radius);
		text-align: left;
	}
	button:focus-visible {
		outline-offset: calc(-1 * var(--focus-width));
	}
	button[aria-checked='true'] {
		background: var(--selected);
	}
	@media (hover: hover) {
		button[aria-checked='false']:hover {
			background: var(--hover);
		}
	}
	.name,
	.note {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.name {
		flex: none;
		max-width: 70%;
	}
	.note {
		min-width: 0;
	}
	.check {
		flex: none;
		margin-left: auto;
	}
</style>
