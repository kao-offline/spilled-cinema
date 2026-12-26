<script lang="ts">
	import { fade } from 'svelte/transition';
	import type { WallTitle } from '../api/types.ts';
	import { TIMES } from '../design/theme.ts';
	import { reducedMotion } from '../glass/spring.ts';
	import { wallRows } from '../wall.ts';
	import Picture from './Picture.svelte';

	/**
	 * Rows of banners and posters, leaning over, one moving left and the next one right.
	 * Other titles take their places one after another. Only for the eye.
	 */
	let { titles }: { titles: readonly WallTitle[] } = $props();
	const ROWS = 7;
	const IN_ROW = 8;
	const rows = $derived(wallRows(titles, ROWS, IN_ROW));
	const swap = 2 * parseInt(TIMES.calm);
	const wait = (row: number, at: number) => (reducedMotion() ? 0 : (at * 70 + row * 45) % 600);
</script>

{#if rows.length}
	<div class="wall" aria-hidden="true">
		<div class="clip">
			<div class="lean">
				{#each rows as row, n (n)}
					<div class="row">
						<!-- Twice, so it goes around without an end. -->
						{#each [...row, ...row] as { url, tall }, at (at)}
							<div class={['tile', { tall }]}>
								{#key url}
									<!-- The old one stays below until the new one covers it. -->
									<span
										in:fade={{ duration: swap, delay: wait(n, at % IN_ROW) }}
										out:fade={{ duration: swap, delay: swap + wait(n, at % IN_ROW) }}
									>
										{#if tall}
											<Picture {url} role="poster" sizes="(min-width: 720px) 14vh, 83px" width={342} height={513} priority />
										{:else}
											<Picture {url} role="still" sizes="(min-width: 720px) 38vh, 221px" width={780} height={439} priority />
										{/if}
									</span>
								{/key}
							</div>
						{/each}
					</div>
				{/each}
			</div>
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
		height: calc(var(--wall-height) + env(safe-area-inset-top));
		overflow: hidden;
	}
	/* Ends above the shade, or a line of pictures shows below it on some screens. */
	.clip {
		position: absolute;
		inset: 0 0 var(--space-2xs);
		overflow: hidden;
	}
	.lean {
		position: absolute;
		top: 50%;
		left: var(--wall-middle);
		display: grid;
		width: var(--wall-width);
		gap: var(--wall-gap);
		transform: translate(-50%, -50%) rotate(var(--wall-lean));
	}
	.row {
		display: flex;
		width: max-content;
		height: var(--wall-row);
		animation: around var(--time-drift) linear infinite;
	}
	.row:nth-child(even) {
		animation-direction: reverse;
	}
	@keyframes around {
		to {
			transform: translateX(-50%);
		}
	}
	:global([data-size='tv']) .row,
	:global([data-motion='less']) .row {
		animation: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.row {
			animation: none;
		}
	}
	.tile {
		position: relative;
		flex: none;
		height: 100%;
		margin-right: var(--wall-gap);
		overflow: hidden;
		aspect-ratio: 16 / 9;
		border-radius: var(--card-radius);
		background: var(--slate);
	}
	.tall {
		aspect-ratio: 2 / 3;
	}
	span {
		position: absolute;
		z-index: 1;
		inset: 0;
	}
	/* On its way out. */
	.tile > :global([inert]) {
		z-index: 0;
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
