<script lang="ts">
	import Icon from './Icon.svelte';
</script>

<span><Icon name="loader-circle" /></span>

<style>
	span {
		display: block;
		animation: turn var(--time-turn) linear infinite;
	}
	@keyframes turn {
		to {
			rotate: 1turn;
		}
	}
</style>
