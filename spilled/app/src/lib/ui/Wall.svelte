<script lang="ts">
	import Picture from './Picture.svelte';

	/** Pictures of films and series beside each other, leaning over and slowly moving. Only for the eye. */
	let { pictures }: { pictures: readonly string[] } = $props();
	const COLUMNS = 3;
	const columns = $derived(
		Array.from({ length: COLUMNS }, (_, n) => pictures.filter((_, at) => at % COLUMNS === n))
	);
</script>

{#if pictures.length >= COLUMNS}
	<div class="wall" aria-hidden="true">
		<div class="lean">
			{#each columns as column, n (n)}
				<div class="column">
					{#each column as url, at (url)}
						<span><Picture {url} role="still" sizes="(min-width: 720px) 32vw, 60vw" width={780} height={439} priority={at < 2} /></span>
					{/each}
				</div>
			{/each}
		</div>
		<div class="shade"></div>
	</div>
{/if}

<style>
	.wall {
		position: absolute;
		z-index: -1;
		top: 0;
		left: 0;
		width: 100%;
		height: var(--wall-height);
		overflow: hidden;
	}
	.lean {
		position: absolute;
		top: 50%;
		left: 0;
		display: grid;
		width: var(--wall-width);
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--wall-gap);
		transform: translate(var(--wall-left), -50%) rotate(var(--wall-lean));
	}
	.column {
		display: grid;
		gap: var(--wall-gap);
		align-content: start;
		animation: drift var(--time-drift) ease-in-out infinite alternate;
		--by: 5%;
	}
	.column:nth-child(2) {
		--by: -5%;
	}
	@keyframes drift {
		from {
			transform: translateY(calc(-1 * var(--by)));
		}
		to {
			transform: translateY(var(--by));
		}
	}
	:global([data-size='tv']) .column {
		animation: none;
	}
	span {
		display: block;
		overflow: hidden;
		aspect-ratio: 16 / 9;
		border-radius: var(--card-radius);
		background: var(--slate);
	}
	span :global(img) {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.shade {
		position: absolute;
		inset: 0;
		background: var(--wall-fade);
	}
</style>
