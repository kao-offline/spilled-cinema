import { defineParams } from '@sveltejs/kit/params';

const pattern = (re: RegExp) => (value: string) => (re.test(value) ? value : undefined);

export const params = defineParams({
	kind: (value) => (value === 'series' || value === 'movie' ? value : undefined),
	provider: pattern(/^[a-z][a-z0-9-]{1,31}$/),
	slug: pattern(/^[A-Za-z0-9_-]{1,200}$/),
	number: pattern(/^\d{1,12}$/)
});
