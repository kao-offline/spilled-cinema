<script lang="ts" module>
	/** Drawn, because Windows has no flags among its letters. 24 by 16. */
	const FLAGS: Record<string, string> = {
		cs: '<path fill="#fff" d="M0 0h24v8H0z"/><path fill="#d7141a" d="M0 8h24v8H0z"/><path fill="#11457e" d="m0 0 12 8-12 8z"/>',
		sk: '<path fill="#fff" d="M0 0h24v5.4H0z"/><path fill="#0b4ea2" d="M0 5.3h24v5.4H0z"/><path fill="#ee1c25" d="M0 10.6h24V16H0z"/><path fill="#ee1c25" stroke="#fff" stroke-width=".7" d="M4 4h6.4v4.4c0 2-1.4 3.300-3.200 4.200C5.400 11.700 4 10.400 4 8.400z"/><path stroke="#fff" stroke-width=".9" d="M7.200 5.200v5M5.700 6.500h3M5.300 8.100h3.800"/>',
		en: '<path fill="#012169" d="M0 0h24v16H0z"/><path stroke="#fff" stroke-width="3.200" d="m0 0 24 16M24 0 0 16"/><path stroke="#c8102e" stroke-width="1.300" d="m0 0 24 16M24 0 0 16"/><path stroke="#fff" stroke-width="5.200" d="M12 0v16M0 8h24"/><path stroke="#c8102e" stroke-width="3" d="M12 0v16M0 8h24"/>',
		ja: '<path fill="#fff" d="M0 0h24v16H0z"/><circle cx="12" cy="8" r="4.600" fill="#bc002d"/>',
		ko: '<path fill="#fff" d="M0 0h24v16H0z"/><path fill="#cd2e3a" d="M8 8a4 4 0 0 1 8 0z"/><path fill="#0047a0" d="M8 8a4 4 0 0 0 8 0z"/>',
		de: '<path fill="#000" d="M0 0h24v5.400H0z"/><path fill="#d00" d="M0 5.300h24v5.400H0z"/><path fill="#ffce00" d="M0 10.600h24V16H0z"/>',
		fr: '<path fill="#002395" d="M0 0h8v16H0z"/><path fill="#fff" d="M8 0h8v16H8z"/><path fill="#ed2939" d="M16 0h8v16h-8z"/>',
		es: '<path fill="#aa151b" d="M0 0h24v16H0z"/><path fill="#f1bf00" d="M0 4h24v8H0z"/>',
		it: '<path fill="#009246" d="M0 0h8v16H0z"/><path fill="#fff" d="M8 0h8v16H8z"/><path fill="#ce2b37" d="M16 0h8v16h-8z"/>',
		pl: '<path fill="#fff" d="M0 0h24v8H0z"/><path fill="#dc143c" d="M0 8h24v8H0z"/>'
	};
</script>

<script lang="ts">
	import Icon from './Icon.svelte';

	/** The flag of a language. Without one, a sign keeps the names in line. */
	let { id }: { id: string | undefined } = $props();
	const flag = $derived(id ? FLAGS[id] : undefined);
</script>

<span aria-hidden="true">
	{#if flag}
		<!-- From our own list of flags. -->
		<svg viewBox="0 0 24 16">{@html flag}</svg>
	{:else}<Icon name="languages" small />{/if}
</span>

<style>
	span {
		display: grid;
		flex: none;
		width: var(--flag-width);
		place-items: center;
	}
	span > svg {
		display: block;
		width: var(--flag-width);
		height: calc(var(--flag-width) * 2 / 3);
		border-radius: var(--flag-radius);
		fill: none;
	}
</style>
