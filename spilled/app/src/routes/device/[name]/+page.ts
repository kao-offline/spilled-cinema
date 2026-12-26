import type { PageLoad } from './$types';

/** The file is on this device, so there is nothing for the server to render. */
export const ssr = false;
export const load: PageLoad = ({ params }) => ({ name: params.name });
