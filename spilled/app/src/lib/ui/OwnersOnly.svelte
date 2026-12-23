<script lang="ts">
	import PageState from './PageState.svelte';
</script>

<PageState
	title="Only for the owner"
	text="Only the owner of this server can change this."
	action={{ label: 'Settings', icon: 'settings', href: '/settings' }}
/>
