<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';

	/** Fields under each other and the button that sends them. */
	interface Props {
		/** What it is for, above the fields. */
		title?: string;
		submit: string;
		/** Gets the values. What it throws shows below the fields. */
		onsubmit: (values: FormData, form: HTMLFormElement) => unknown;
		/** What to say about an error, when its own message won't do. */
		explain?: (cause: unknown) => string;
		/** A page has one white button at most. */
		kind?: 'primary' | 'glass';
		flat?: boolean;
		children: Snippet;
		/** Below the button. */
		more?: Snippet<[busy: boolean]>;
	}
	let { title, submit, onsubmit, explain = (cause) => (cause as Error).message, kind = 'primary', flat = false, children, more }: Props = $props();
	let busy = $state(false);
	let problem = $state('');

	async function send(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		// Read the form itself: password managers on iPhone don't always send input events.
		const form = event.currentTarget as HTMLFormElement;
		await run(() => onsubmit(new FormData(form), form));
	}
	/** Runs something else that belongs to this form, with the same signs. */
	export async function run(action: () => unknown, say = explain) {
		busy = true;
		problem = '';
		try {
			await action();
		} catch (cause) {
			problem = say(cause);
		} finally {
			busy = false;
		}
	}
</script>

<!-- Without scripts, a password must never end up in the address. -->
<form method="post" onsubmit={send}>
	{#if title}<h2 class="type-head">{title}</h2>{/if}
	<div class="fields">{@render children()}</div>
	{#if problem}<p class="type-body" role="alert">{problem}</p>{/if}
	<div class="buttons">
		<Button type="submit" {kind} {flat} size="wide" {busy}>{submit}</Button>
		{@render more?.(busy)}
	</div>
</form>

<style>
	form {
		display: grid;
		gap: var(--space-xl);
		width: 100%;
		max-width: var(--form-width);
	}
	.fields,
	.buttons {
		display: grid;
		gap: var(--space-l);
	}
	h2 {
		margin-bottom: calc(var(--head-gap) - var(--space-xl));
	}
</style>
