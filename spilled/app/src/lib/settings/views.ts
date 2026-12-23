import { reads } from '../api/index.ts';
import type { Session } from '../api/types.ts';
import type { IconName } from '../ui/icons.ts';

/** The parts of the settings. Each has its address, `/settings/playback`. */
export type View = { id: string; label: string; icon: IconName; for?: 'account' | 'owner' };

export const VIEWS: readonly View[] = [
	{ id: 'playback', label: 'Playback', icon: 'play' },
	{ id: 'appearance', label: 'Appearance', icon: 'layers' },
	{ id: 'devices', label: 'Devices', icon: 'tv' },
	{ id: 'security', label: 'Security', icon: 'lock', for: 'account' },
	{ id: 'accounts', label: 'People', icon: 'users', for: 'owner' },
	{ id: 'server', label: 'Spilled Server', icon: 'hard-drive', for: 'owner' },
	{ id: 'help', label: 'Help', icon: 'circle-question-mark' }
];

const allowed = (view: View, session: Session | undefined) =>
	!view.for || (view.for === 'owner' ? session?.account?.role === 'owner' : Boolean(session?.account));

export const viewsFor = (session: Session | undefined) => VIEWS.filter((view) => allowed(view, session));

/** What a part shows that comes from the server. */
export function viewReads(id: string | undefined, session: Session | undefined, api = reads()) {
	const open = viewsFor(session).find((view) => view.id === id)?.id;
	return {
		status: open === 'devices' || open === 'help' ? api.status() : undefined,
		passkeys: open === 'security' ? api.passkeys() : undefined,
		accounts: open === 'accounts' ? api.accounts() : undefined,
		settings: open === 'server' ? api.adminSettings() : undefined
	};
}
export type ViewReads = ReturnType<typeof viewReads>;
