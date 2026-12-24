<script lang="ts">
	import Button from './Button.svelte';
	import Buttons from './Buttons.svelte';

	/** The end of a list that goes on by itself when someone comes near it. */
	interface Props {
		/** Asks for what comes next. */
		onmore: () => void;
		loading: boolean;
		/** Waits for a click instead: something went wrong, or it brought nothing for a while. */
		waits: string | undefined;
	}
	let { onmore, loading, waits }: Props = $props();
	let near = $state(false);

	/** Early enough that a page is there before its place is. */
	const watch = (end: HTMLElement) => {
		const observer = new IntersectionObserver(([entry]) => (near = entry!.isIntersecting), { rootMargin: '150% 0px' });
		observer.observe(end);
		return () => observer.disconnect();
	};
	$effect(() => {
		if (near && !loading && !waits) onmore();
	});
</script>

<div {@attach watch} aria-busy={loading || undefined}>
	{#if waits || loading}
		<Buttons><Button flat busy={loading} onclick={onmore}>{waits ?? 'Loading more'}</Button></Buttons>
	{/if}
</div>

<style>
	div {
		min-height: var(--list-row);
	}
</style>
