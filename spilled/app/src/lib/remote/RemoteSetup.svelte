<script lang="ts">
	import { onMount } from 'svelte';
	import { notices } from '../app.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Icon from '../ui/Icon.svelte';
	import type { IconName } from '../ui/icons.ts';
	import { fade } from '../ui/motion.ts';
	import { remoteTarget } from './receiver.ts';
	import { RemoteSetup } from './setup.svelte.ts';

	/** Asks for the buttons of a remote, one after another. */
	let { onclose }: { onclose: () => void } = $props();

	const setup = new RemoteSetup((saved) => {
		if (saved) notices.show('Your remote is ready', { icon: 'check' });
		onclose();
	});
	const DRAWN: Record<string, IconName> = {
		up: 'chevron-up',
		down: 'chevron-down',
		left: 'chevron-left',
		right: 'chevron-right',
		back: 'arrow-left',
		home: 'house',
		menu: 'ellipsis',
		play: 'play',
		volumeUp: 'plus',
		volumeDown: 'minus'
	};
	const pad = $derived(setup.buttons.slice(0, 5));
	const others = $derived(setup.buttons.slice(5));

	const title = $derived(
		setup.phase === 'failed' ? "That didn't work" : setup.phase === 'saving' ? 'One moment' : `Press ${setup.button.label}`
	);
	const hint = $derived.by(() => {
		if (setup.phase === 'failed') return 'The receiver stopped answering. Your remote works as it did before.';
		if (setup.phase === 'saving') return 'Keeping your buttons.';
		if (setup.taken) return `That button is already ${setup.taken}. Press another one.`;
		if (setup.quiet) {
			return setup.source === 'keys'
				? 'Nothing came. This TV may not pass on that button.'
				: 'Nothing came. Point the remote at the receiver and check its batteries.';
		}
		if (setup.button.optional) return `No such button? Right skips it, OK finishes.`;
		return 'On the remote you want to use';
	});

	let dialog = $state<HTMLElement>();
	onMount(() => {
		const before = document.activeElement as HTMLElement | null;
		dialog?.focus({ preventScroll: true });
		const stop = setup.start();
		// A phone can help out.
		const stopRemote = remoteTarget((action) => {
			if (action === 'back') onclose();
			else if (action === 'right') setup.skip();
			else if (action === 'confirm' && setup.button.optional) void setup.finish();
			return true;
		});
		return () => {
			stop();
			stopRemote();
			before?.focus({ preventScroll: true });
		};
	});
</script>

{#snippet drawn({ id, label }: { id: string; label: string })}
	<span class={['button', id, { now: setup.phase === 'learning' && id === setup.button.id, done: setup.has(id) }]}>
		{#if DRAWN[id]}<Icon name={DRAWN[id]} />{:else}<span class="type-head">{label}</span>{/if}
	</span>
{/snippet}

<div class="setup" role="dialog" aria-modal="true" aria-label="Set up a remote" tabindex="-1" bind:this={dialog} out:fade>
	<div class="remote" aria-hidden="true">
		<div class="pad">{#each pad as button (button.id)}{@render drawn(button)}{/each}</div>
		<div class="others">{#each others as button (button.id)}{@render drawn(button)}{/each}</div>
	</div>
	<div class="words">
		<p class="type-small text-soft">{setup.step} of {setup.buttons.length}</p>
		<h2 class="type-title" aria-live="assertive">{title}</h2>
		<p class="type-body text-muted hint" role="status">{hint}</p>
		<div class="actions">
			<Button flat onclick={onclose}>{setup.phase === 'failed' ? 'Close' : 'Cancel'}</Button>
			{#if setup.phase === 'learning' && setup.button.optional}
				<Button flat onclick={() => setup.skip()}>Skip</Button>
				<Button kind="primary" onclick={() => setup.finish()}>Finish</Button>
			{/if}
		</div>
	</div>
</div>

<style>
	.setup {
		position: fixed;
		z-index: 60;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: calc(3 * var(--space-2xl));
		overflow-y: auto;
		padding: var(--page-margin);
		background: var(--page);
		outline: none;
		animation: show var(--time-quick);
	}
	@keyframes show {
		from {
			opacity: 0;
		}
	}
	.remote,
	.words {
		display: grid;
		flex: none;
	}
	.remote {
		justify-items: center;
		gap: var(--space-2xl);
	}
	.pad {
		display: grid;
		width: var(--pad-size);
		height: var(--pad-size);
		--icon: var(--pad-icon);
		grid-template: '. up .' 1fr 'left ok right' var(--pad-ok) '. down .' 1fr / minmax(0, 1fr) var(--pad-ok) minmax(0, 1fr);
		border-radius: var(--pill);
		background: var(--selected);
	}
	.others {
		display: grid;
		grid-template-columns: repeat(3, auto);
		gap: var(--space-m) var(--space-2xl);
	}
	.button {
		display: grid;
		height: 80%;
		aspect-ratio: 1;
		place-items: center;
		place-self: center;
		border-radius: var(--pill);
		opacity: 0.5;
		transition:
			opacity var(--time-quick),
			background-color var(--time-quick),
			color var(--time-quick);
	}
	.others .button {
		width: var(--round-size);
		height: var(--round-size);
		background: var(--selected);
	}
	.up {
		grid-area: up;
	}
	.left {
		grid-area: left;
	}
	.right {
		grid-area: right;
	}
	.down {
		grid-area: down;
	}
	.ok {
		grid-area: ok;
	}
	.done,
	.now {
		opacity: 1;
	}
	.now,
	.others .now {
		background: var(--primary);
		color: var(--ink);
	}
	.words {
		width: min(var(--sheet-width), 100%);
		gap: var(--space-s);
	}
	/* Two lines, so nothing moves when the words change. */
	.hint {
		min-height: 2lh;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-m);
		min-height: var(--button-height);
		margin-top: var(--space-l);
	}
	@media (max-width: 719px) {
		.setup {
			flex-direction: column;
			gap: var(--space-2xl);
		}
	}
</style>
