<script lang="ts">
	import { onMount } from 'svelte';
	import { bytes, fold } from '#lib/api/format.ts';
	import type { DownloadJob, VaultFile } from '#lib/api/index.ts';
	import { notices } from '#lib/app.svelte.ts';
	import { followDownloads, isActive, removeDownload } from '#lib/downloads.svelte.ts';
	import { deviceFiles, DeviceFiles, type DeviceFile, type SaveJob } from '#lib/offline/files.svelte.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import List from '#lib/ui/List.svelte';
	import MediaItem from '#lib/ui/MediaItem.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import type { MenuItem } from '#lib/ui/menu.svelte.ts';
	import Meter from '#lib/ui/Meter.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageState from '#lib/ui/PageState.svelte';
	import Problem from '#lib/ui/Problem.svelte';
	import Section from '#lib/ui/Section.svelte';

	let { data } = $props();
	let canSave = $state(false);
	let quota = $state<number>();
	let menu = $state.raw<{ title: string; items: MenuItem[] }>();
	const percent = (part: number) => `${Math.round(part * 100)}%`;

	onMount(() => {
		canSave = DeviceFiles.supported;
		void deviceFiles.open();
		void navigator.storage?.estimate?.().then((space) => (quota = space.quota), () => {});
		return data.jobs ? followDownloads() : undefined;
	});
	async function save(job: SaveJob) {
		try {
			await deviceFiles.save(job);
		} catch (cause) {
			notices.show((cause as Error).message);
		}
	}

	const here = $derived(deviceFiles.list.filter((file) => file.state === 'done'));
	const coming = $derived(deviceFiles.list.filter((file) => file.state !== 'done'));
	/** Finished ones are among the files. */
	const jobs = $derived((data.jobs?.data?.jobs ?? []).filter((job) => job.state !== 'done'));
	const files = $derived((data.files?.data ?? []).filter((file) => !here.some((h) => h.fileId === file.id)));
	const used = $derived(deviceFiles.list.reduce((sum, file) => sum + file.received, 0));
	const waiting = $derived(Boolean(data.files) && data.files?.data === undefined && !data.files?.error);
	const none = $derived(!here.length && !files.length);

	/** A file only knows its name. The vault may know the picture that goes with it. */
	const picture = (name: string) =>
		data.vault.list
			.filter((item) => fold(name).startsWith(fold(item.title)))
			.sort((a, b) => b.title.length - a.title.length)[0]?.backdrop;
	const about = (file: DeviceFile) =>
		file.error ??
		(file.state !== 'saving'
			? 'Waiting for the connection'
			: file.total
				? `${percent(file.received / file.total)} · ${bytes(file.total)}`
				: 'Starting');
	function jobAbout(job: DownloadJob) {
		if (job.error) return job.error;
		if (job.state === 'queued') return 'Waiting · On the server';
		if (isActive(job)) return `${percent(job.progress ?? 0)} · On the server`;
		return job.state === 'canceled' ? 'Canceled' : "Didn't work";
	}

	const fileMenu = (file: VaultFile) => {
		const items: MenuItem[] = [{ icon: 'play', label: 'Play', href: `/file/${encodeURIComponent(file.id)}` }];
		const job = { fileId: file.id, title: file.title, captions: file.captions };
		if (canSave && !deviceFiles.find(file.id)) {
			items.push({ icon: 'download', label: 'Save to this device', onselect: () => void save(job) });
		}
		menu = { title: file.title, items };
	};
	const deviceMenu = (file: DeviceFile) =>
		(menu = {
			title: file.title,
			items: [
				{ icon: 'play', label: 'Play', href: `/device/${encodeURIComponent(file.name)}` },
				{ icon: 'trash-2', label: 'Remove from this device', onselect: () => void deviceFiles.remove(file.name) }
			]
		});
</script>

<Page title="Downloads">
	<Meter
		label="On this device"
		value={quota ? `${bytes(used)} of ${bytes(quota)}` : bytes(used)}
		part={quota && used / quota}
	/>

	{#if coming.length || jobs.length}
		<Section title="In progress">
			<List>
				{#each coming as file (file.name)}
					<MediaItem
						size="file"
						title={file.title}
						image={picture(file.title)}
						note={about(file)}
						progress={file.total ? file.received / file.total : 0}
					>
						{#snippet actions()}
							{#if file.state !== 'saving' && file.fileId}
								<IconButton
									flat
									icon="refresh-cw"
									label={`Continue ${file.title}`}
									onclick={() => save({ fileId: file.fileId!, title: file.title })}
								/>
							{/if}
							<IconButton flat icon="x" label={`Cancel ${file.title}`} onclick={() => deviceFiles.remove(file.name)} />
						{/snippet}
					</MediaItem>
				{/each}
				{#each jobs as job (job.id)}
					<MediaItem
						size="file"
						title={job.name}
						image={picture(job.name)}
						note={jobAbout(job)}
						progress={isActive(job) ? (job.progress ?? 0) : undefined}
					>
						{#snippet actions()}
							<IconButton
								flat
								icon={isActive(job) ? 'x' : 'trash-2'}
								label={`${isActive(job) ? 'Cancel' : 'Remove'} ${job.name}`}
								onclick={() => removeDownload(job.id)}
							/>
						{/snippet}
					</MediaItem>
				{/each}
			</List>
		</Section>
	{/if}

	<Problem query={data.files} title="The server's files didn't load" />
	{#if !none || waiting}
		<Section title="Ready to watch">
			<List waiting={none}>
				{#each here as file (file.name)}
					<MediaItem
						size="file"
						title={file.title}
						image={picture(file.title)}
						href={`/device/${encodeURIComponent(file.name)}`}
						note={`On this device · ${bytes(file.total)}`}
					>
						{#snippet actions()}
							<IconButton flat icon="ellipsis" label={`More about ${file.title}`} onclick={() => deviceMenu(file)} />
						{/snippet}
					</MediaItem>
				{/each}
				{#each files as file (file.id)}
					<MediaItem
						size="file"
						title={file.title}
						image={picture(file.title)}
						href={`/file/${encodeURIComponent(file.id)}`}
						note="On the server"
					>
						{#snippet actions()}
							<IconButton flat icon="ellipsis" label={`More about ${file.title}`} onclick={() => fileMenu(file)} />
						{/snippet}
					</MediaItem>
				{/each}
			</List>
		</Section>
	{:else if !data.files?.error && !coming.length && !jobs.length}
		<PageState
			title="No downloads yet"
			text={data.jobs?.data?.ffmpeg === false
				? "This server has no ffmpeg, so it can only give you files it already has."
				: 'Press the download button of a film or episode to keep it.'}
			state="empty"
		/>
	{/if}
</Page>

{#if menu}<Menu title={menu.title} groups={[menu.items]} onclose={() => (menu = undefined)} />{/if}
