<script lang="ts">
	import Glass from '../glass/Glass.svelte';

	/** Whoever is signed in: a letter, a name, and a link. */
	let { name, link }: { name: string; link: { label: string; href: string } } = $props();
</script>

<div class="person">
	<Glass><span class="letter type-code" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span></Glass>
	<div>
		<p class="type-head">{name}</p>
		<a class="type-meta" href={link.href}>{link.label}</a>
	</div>
</div>

<style>
	.person {
		display: flex;
		align-items: center;
		gap: var(--space-xl);
	}
	.letter {
		display: grid;
		width: var(--avatar);
		height: var(--avatar);
		place-items: center;
	}
	a {
		border-radius: var(--space-2xs);
	}
	@media (hover: hover) {
		a:hover {
			text-decoration: underline;
			text-underline-offset: 0.18em;
		}
	}
</style>
