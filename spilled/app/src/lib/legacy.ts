/** Where an address of the Rune app or the old dashboard lives now. */
export function legacyHash(hash: string): string | undefined {
	if (!hash.startsWith('#/')) return undefined;
	const path = hash.slice(1).split('?')[0]!;
	const [page, ...rest] = path.split('/').filter(Boolean);
	switch (page) {
		case undefined:
			return '/';
		case 'feed':
			return rest[0] ? `/source/${rest[0]}` : '/';
		case 'title':
			return rest.length >= 3 ? `/title/${rest.slice(0, 3).join('/')}` : '/';
		case 'watch':
			if (rest.length >= 4) return `/watch/${rest.slice(0, 4).join('/')}`;
			// The first version only knew one source.
			return rest.length === 2 ? `/watch/svetserialu/series/${rest.join('/')}` : '/';
		case 'show':
			return rest[0] ? `/title/svetserialu/series/${rest[0]}` : '/library';
		case 'tmdb':
			return rest.length >= 2 ? `/tmdb/${rest.slice(0, 2).join('/')}` : '/';
		case 'person':
			return rest[0] ? `/person/${rest[0]}` : '/';
		case 'file': {
			const id = rest[0] ?? '';
			const device = decodeURIComponent(id).match(/^device:(.+)$/)?.[1];
			return device ? `/device/${encodeURIComponent(device)}` : id ? `/file/${id}` : '/downloads';
		}
		case 'library':
		case 'favorites':
		case 'explore':
		case 'downloads':
		case 'profiles':
		case 'settings':
		case 'setup':
			return `/${page}`;
		default:
			return '/';
	}
}
