import type { ApiProblem } from './types.ts';

export type Fetch = typeof globalThis.fetch;

/** `status` 0 means the server was never reached. */
export class ApiError extends Error {
	readonly status: number;
	readonly setup: boolean;
	readonly login: boolean;
	/** Nothing on this server can answer that. A normal answer, not a fault. */
	readonly notAvailable: boolean;

	constructor(status: number, problem: Partial<ApiProblem>) {
		super(problem.error || fallbackMessage(status));
		this.name = 'ApiError';
		this.status = status;
		this.setup = problem.setup === true;
		this.login = problem.login === true;
		this.notAvailable = problem.code === 'not_available';
	}

	/** Trying again later can work: no connection, a busy server, or a server fault. */
	get retryable(): boolean {
		return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
	}
}

function fallbackMessage(status: number): string {
	if (status === 0) return "Can't reach the server. Check your connection.";
	if (status === 401) return 'Sign in to continue.';
	if (status === 429) return 'Slow down a little.';
	return `The server answered with an error (${status}).`;
}

export type RequestOptions = {
	method?: string;
	body?: unknown;
	signal?: AbortSignal;
	/** Lets the request outlive the page (progress saved while leaving). */
	keepalive?: boolean;
};

/** One API call. Resolves to the parsed JSON, or `undefined` for an empty answer. */
export async function request<T>(
	fetch: Fetch,
	path: string,
	{ method = 'GET', body, signal, keepalive }: RequestOptions = {}
): Promise<T> {
	// Only what is set: SvelteKit matches a server-rendered answer by the exact options.
	const init: RequestInit = {};
	if (method !== 'GET') init.method = method;
	if (body !== undefined) {
		init.body = JSON.stringify(body);
		init.headers = { 'content-type': 'application/json' };
	}
	if (signal) init.signal = signal;
	if (keepalive) init.keepalive = true;

	let response: Response;
	try {
		response = await fetch(path, init);
	} catch (cause) {
		if (signal?.aborted) throw cause;
		throw new ApiError(0, {});
	}
	const text = await response.text().catch(() => '');
	let json: unknown;
	try {
		json = text ? JSON.parse(text) : undefined;
	} catch {
		// A proxy or captive portal answered with a page of its own.
		if (response.ok) throw new ApiError(502, { error: 'The server sent something unexpected.' });
	}
	if (!response.ok) throw new ApiError(response.status, (json ?? {}) as Partial<ApiProblem>);
	return json as T;
}
