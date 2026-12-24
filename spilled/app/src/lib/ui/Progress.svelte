<script lang="ts">
	/** A line that is partly filled. Without a value it says that something goes on. */
	let { value, label }: { value?: number | undefined; label: string } = $props();
</script>

<span
	role="progressbar"
	aria-label={label}
	aria-valuemin="0"
	aria-valuemax="100"
	aria-valuenow={value === undefined ? undefined : Math.round(value * 100)}
	class={{ waiting: value === undefined }}
	style:--part={value}
></span>

<style>
	span {
		position: relative;
		display: block;
		width: 100%;
		height: var(--line-height);
		overflow: hidden;
		border-radius: var(--pill);
		background: var(--track);
	}
	span::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: var(--fill);
		transform: translateX(calc((var(--part, 0) - 1) * 100%));
	}
	.waiting::after {
		animation: along var(--time-wait) var(--time-ease) infinite;
	}
	@keyframes along {
		from {
			transform: translateX(-100%);
		}
		to {
			transform: translateX(100%);
		}
	}
</style>
