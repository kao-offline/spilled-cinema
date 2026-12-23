<script lang="ts">
	import type { Session } from '#lib/api/types.ts';
	import type { IconName } from './icons.ts';
	import type { MenuItem } from './menu.svelte.ts';
	import Menu from './Menu.svelte';
	import type { Tab } from './Tabs.svelte';

	/** Behind "…": what this page can do, then the places the dock doesn't have. */
	interface Props {
		items: MenuItem[];
		sources: Tab[];
		session: Session | undefined;
		onclose: () => void;
	}
	let { items, sources, session, onclose }: Props = $props();
	const places = $derived<MenuItem[]>([
		...sources.map(({ label, href, icon }) => ({ label, href, icon: icon as IconName })),
		{ icon: 'search', label: 'Search', href: '/search' },
		{ icon: 'download', label: 'Downloads', href: '/downloads' },
		...(session?.account ? [{ icon: 'smartphone' as const, label: 'Phone remote', href: '/connect' }] : []),
		session?.account
			? { icon: 'user', label: 'Account', href: '/account' }
			: { icon: 'log-in', label: 'Sign in', href: '/login' },
		{ icon: 'settings', label: 'Settings', href: '/settings' }
	]);
</script>

<Menu title="More" groups={[items, places]} {onclose} />
