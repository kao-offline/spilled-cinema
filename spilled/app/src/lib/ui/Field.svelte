<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Glass from '../glass/Glass.svelte';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	/** Something to type in. Its name shows inside until there is text, and is always there for screen readers. */
	interface Props extends Omit<HTMLInputAttributes, 'class' | 'style' | 'placeholder' | 'size'> {
		label: string;
		icon?: IconName;
		hint?: string;
		value?: string;
		flat?: boolean;
		/** `search` is the one a whole page is about. */
		size?: 'normal' | 'search';
		input?: HTMLInputElement;
	}
	let { label, icon, hint, value = $bindable(), flat = false, size = 'normal', input = $bindable(), ...rest }: Props = $props();
	const id = $props.id();
</script>

<div class={size}>
	<Glass radius={size === 'search' ? 'var(--search-radius)' : 'var(--field-radius)'} {flat} wide>
		<label>
			{#if icon}<Icon name={icon} />{/if}
			<span class="unseen">{label}</span>
			<input
				class="type-field"
				placeholder={label}
				bind:value
				bind:this={input}
				aria-describedby={hint ? id : undefined}
				{...rest}
			/>
		</label>
	</Glass>
	{#if hint}<p class="type-small text-soft" {id}>{hint}</p>{/if}
</div>

<style>
	label {
		display: flex;
		height: var(--field-height);
		align-items: center;
		gap: var(--list-icon-gap);
		padding-inline: var(--field-pad);
		cursor: text;
	}
	.search label {
		height: var(--search-height);
	}
	input {
		flex: 1;
		min-width: 0;
		height: 100%;
		appearance: none;
	}
	/* The ring goes around the whole field. */
	:global(:root) input:focus {
		outline: none;
	}
	input::-webkit-search-cancel-button {
		display: none;
	}
	input::placeholder {
		color: var(--text-soft);
		opacity: 1;
	}
	div:has(input:focus-visible) > :global(.glass),
	:global([data-size='tv']) div:has(input:focus) > :global(.glass) {
		outline: var(--focus-width) solid var(--focus);
		outline-offset: var(--focus-gap);
	}
	p {
		margin-top: var(--space-s);
		padding-inline: var(--field-pad);
	}
</style>
