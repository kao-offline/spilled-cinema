<script lang="ts">
	import { onMount } from 'svelte';
	import { notices } from '#lib/app.svelte.ts';
	import { followDownloads, isActive, removeDownload } from '#lib/downloads.svelte.ts';
	import { deviceFiles, DeviceFiles, type SaveJob } from '#lib/offline/files.svelte.ts';
	import QueryState from '#lib/ui/QueryState.svelte';

	let { data } = $props();
	let canSave = $state(false);
	const percent = (part: number) => `${Math.round(part * 100)} %`;

	onMount(() => {
		canSave = DeviceFiles.supported;
		void deviceFiles.open();
		return data.jobs ? followDownloads() : undefined;
	});
	async function save(job: SaveJob) {
		try {
			await deviceFiles.save(job);
		} catch (cause) {
			notices.show((cause as Error).message);
		}
	}
</script>

<svelte:head><title>Downloads · Spilled Cinema</title></svelte:head>
<main>
	<h1>Downloads</h1>
	{#if deviceFiles.list.length}
		<section aria-label="On this device">
			<h2>On this device</h2>
			<ul>
				{#each deviceFiles.list as file (file.name)}
					<li>
						{#if file.state === 'done'}
							<a href={`/device/${encodeURIComponent(file.name)}`}>{file.title}</a>
						{:else}
							{file.title}
							<progress value={file.total ? file.received / file.total : undefined}></progress>
							{#if file.error}<small>{file.error}</small>{/if}
							{#if file.state !== 'saving' && file.fileId}
								<button type="button" onclick={() => save({ fileId: file.fileId!, title: file.title })}>
									Continue
								</button>
							{/if}
						{/if}
						<button type="button" onclick={() => deviceFiles.remove(file.name)}>Remove</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<!-- A server that only has its own files never downloads anything. -->
	{#if data.jobs && (!data.jobs.data || data.jobs.data.ffmpeg || data.jobs.data.jobs.length)}
		<section aria-label="Server downloads">
			<h2>On the server</h2>
			<QueryState query={data.jobs} />
			{#if data.jobs.data && !data.jobs.data.ffmpeg}
				<p>This server has no ffmpeg, so it can't download.</p>
			{/if}
			<ul>
				{#each data.jobs.data?.jobs ?? [] as job (job.id)}
					<li>
						{job.name}
						{#if isActive(job)}
							<small>{job.state === 'queued' ? 'Waiting' : percent(job.progress ?? 0)}</small>
						{:else}
							<small>{job.error ?? job.state}</small>
						{/if}
						<button type="button" onclick={() => removeDownload(job.id)}>
							{isActive(job) ? 'Cancel' : 'Remove'}
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.files}
		<section aria-label="Ready to watch">
			<h2>Ready to watch</h2>
			<QueryState query={data.files} />
			<ul>
				{#each data.files.data ?? [] as file (file.id)}
					<li>
						<a href={`/file/${encodeURIComponent(file.id)}`}>{file.title}</a>
						{#if canSave && !deviceFiles.find(file.id)}
							<button
								type="button"
								onclick={() => save({ fileId: file.id, title: file.title, captions: file.captions })}
								>Save to this device</button
							>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</main>
