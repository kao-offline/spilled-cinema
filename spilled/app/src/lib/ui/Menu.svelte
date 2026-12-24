<script lang="ts">
	import Icon from './Icon.svelte';
	import type { MenuItem } from './menu.svelte.ts';
	import Sheet from './Sheet.svelte';

	/** Things to do in a sheet, in groups with a line between them. */
	let { title, groups, onclose }: { title: string; groups: MenuItem[][]; onclose: () => void } = $props();
</script>

<Sheet {title} {onclose}>
	{#each groups as group, n (n)}
		{#if group.length}
			<ul>
				{#each group as { icon, label, href, onselect } (label)}
					<li>
						<svelte:element
							this={href ? 'a' : 'button'}
							{href}
							type={href ? undefined : 'button'}
							role={href ? undefined : 'button'}
							class="type-label"
							onclick={() => {
								onclose();
								onselect?.();
							}}
						>
							<Icon name={icon} />{label}
						</svelte:element>
					</li>
				{/each}
			</ul>
		{/if}
	{/each}
</Sheet>

<style>
	ul + ul {
		margin-top: var(--space-s);
		padding-top: var(--space-s);
		border-top: 1px solid var(--divider);
	}
	a,
	button {
		display: flex;
		width: 100%;
		min-height: var(--menu-row);
		align-items: center;
		gap: var(--list-icon-gap);
		padding-inline: var(--space-m);
		border-radius: var(--option-radius);
		text-align: left;
	}
	:focus-visible {
		outline-offset: calc(-1 * var(--focus-width));
	}
	@media (hover: hover) {
		a:hover,
		button:hover {
			background: var(--hover);
		}
	}
</style>
