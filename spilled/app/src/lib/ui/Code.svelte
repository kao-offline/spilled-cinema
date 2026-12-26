<script lang="ts">
	import Glass from '../glass/Glass.svelte';

	/** A code to scan, and the address in it. Its place is there before it is. */
	let { image, url }: { image: string | undefined; url: string | undefined } = $props();
</script>

<Glass radius="var(--panel-radius)" wide>
	<div>
		<span class="code">{#if image}<img src={image} alt="Code to scan" width="240" height="240" />{/if}</span>
		<p class="type-small text-muted">{url ?? ' '}</p>
	</div>
</Glass>

<style>
	div {
		display: grid;
		justify-items: center;
		gap: var(--space-l);
		padding: var(--space-xl);
	}
	.code {
		width: var(--qr-size);
		aspect-ratio: 1;
		overflow: hidden;
		border-radius: var(--option-radius);
		background: var(--primary);
	}
	img {
		width: 100%;
		height: 100%;
	}
	p {
		overflow-wrap: anywhere;
		text-align: center;
	}
</style>
