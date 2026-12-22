<script lang="ts">
	import { artwork, type ImageRole } from '#lib/images.ts';

	let { url, role, sizes }: { url: string | null | undefined; role: ImageRole; sizes: string } =
		$props();
	const art = $derived(artwork(url, role));
</script>

<!-- In the head of the server-rendered page, so the picture starts before any script. -->
<svelte:head>
	{#if art}
		<link
			rel="preload"
			as="image"
			href={art.src}
			imagesrcset={art.srcset}
			imagesizes={art.srcset && sizes}
			fetchpriority="high"
		/>
	{/if}
</svelte:head>
