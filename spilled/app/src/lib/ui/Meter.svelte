<script lang="ts">
	import Progress from './Progress.svelte';

	/** How much of something is used, in a panel of its own. */
	let { label, value, part }: { label: string; value: string; part: number | undefined } = $props();
</script>

<div>
	<p><span class="type-label">{label}</span><span class="type-small">{value}</span></p>
	<Progress {label} value={part ?? 0} />
</div>

<style>
	div {
		display: grid;
		gap: var(--space-xl);
		padding: var(--space-l) var(--list-pad) var(--space-xl);
		border-radius: var(--panel-radius);
		background: var(--panel);
	}
	p {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-m);
	}
</style>
