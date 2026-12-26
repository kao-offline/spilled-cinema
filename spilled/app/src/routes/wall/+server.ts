import { getBackend } from '../../../server/backend.ts';
import type { RequestHandler } from './$types';

/** Pictures for the page where people sign in. They are of what is popular anywhere, not of what is here. */
export const GET: RequestHandler = async () => {
	const pictures = (await getBackend()?.wall?.().catch(() => undefined)) ?? [];
	return Response.json(pictures, {
		headers: { 'cache-control': pictures.length ? 'public, max-age=3600' : 'no-store' }
	});
};
