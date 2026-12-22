<script lang="ts">
	import { page } from '$app/state';
</script>

<main>
	<h1>{page.status === 404 ? 'This page does not exist' : 'Something went wrong'}</h1>
	<p>{page.error?.message}</p>
	<p><a href="/">Go home</a></p>
</main>
