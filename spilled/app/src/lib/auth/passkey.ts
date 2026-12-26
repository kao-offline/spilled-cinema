import { request } from '../api/request.ts';
import type { Account } from '../api/types.ts';

type LoginOptions = { challenge: string; rpId: string; allow?: string[] };
type RegisterOptions = {
	challenge: string;
	rpId: string;
	rpName: string;
	userId: string;
	userName: string;
	displayName: string;
	exclude?: string[];
};

export function toBase64Url(data: ArrayBuffer): string {
	let binary = '';
	for (const byte of new Uint8Array(data)) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
	const base64 = text.replaceAll('-', '+').replaceAll('_', '/');
	const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
	return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

const post = <T>(path: string, body: unknown = {}) =>
	request<T>((...args) => globalThis.fetch(...args), path, { method: 'POST', body });

const descriptors = (ids: string[] | undefined) =>
	(ids ?? []).map((id) => ({ type: 'public-key' as const, id: fromBase64Url(id) }));

/** Passkeys need HTTPS, or localhost. */
export const passkeysSupported = () =>
	typeof window !== 'undefined' && window.isSecureContext && 'PublicKeyCredential' in window;

/** Turns what browsers throw into something a person can act on. */
export function passkeyMessage(cause: unknown): string {
	if (cause instanceof DOMException) {
		if (cause.name === 'NotAllowedError' || cause.name === 'AbortError') {
			return 'Passkey sign-in was cancelled.';
		}
		if (cause.name === 'InvalidStateError') return 'This device already has a passkey here.';
		if (cause.name === 'SecurityError') return "Passkeys don't work on this address.";
	}
	return cause instanceof Error ? cause.message : 'The passkey did not work. Try again.';
}

/** The server keeps a challenge for five minutes. Leave time to answer it. */
const FRESH = 3 * 60_000;

/**
 * Signs in with a passkey.
 *
 * iPhone browsers only show the passkey sheet as the direct result of a tap. Asking
 * the server for a challenge in between can lose that tap, so `prepare` fetches it
 * ahead of time and `signIn` opens the sheet at once.
 */
export class PasskeySignIn {
	#prepared: { options: Promise<LoginOptions>; at: number } | undefined;
	#options: LoginOptions | undefined;

	prepare(): void {
		if (!passkeysSupported()) return;
		if (this.#prepared && Date.now() - this.#prepared.at < FRESH) return;
		this.#options = undefined;
		const options = post<LoginOptions>('/api/passkey/login/options');
		this.#prepared = { options, at: Date.now() };
		options.then(
			(value) => (this.#options = value),
			() => (this.#prepared = undefined)
		);
	}

	async signIn(): Promise<Account> {
		if (!passkeysSupported()) throw new Error("This browser can't use passkeys here.");
		if (!this.#prepared || Date.now() - this.#prepared.at >= FRESH) this.prepare();
		const options = this.#options ?? (await this.#prepared!.options);
		// A challenge works once, also when the sheet is dismissed.
		this.#prepared = undefined;
		this.#options = undefined;
		try {
			const credential = (await navigator.credentials.get({
				publicKey: {
					challenge: fromBase64Url(options.challenge),
					rpId: options.rpId,
					timeout: 60_000,
					userVerification: 'preferred',
					allowCredentials: descriptors(options.allow)
				}
			})) as PublicKeyCredential | null;
			if (!credential) throw new DOMException('', 'NotAllowedError');
			const answer = credential.response as AuthenticatorAssertionResponse;
			return await post<Account>('/api/passkey/login/verify', {
				id: credential.id,
				clientDataJSON: toBase64Url(answer.clientDataJSON),
				authenticatorData: toBase64Url(answer.authenticatorData),
				signature: toBase64Url(answer.signature)
			});
		} catch (cause) {
			this.prepare();
			throw cause;
		}
	}
}

/** Adds a passkey for the signed-in account. */
export async function addPasskey(label: string): Promise<void> {
	if (!passkeysSupported()) throw new Error("This browser can't use passkeys here.");
	const options = await post<RegisterOptions>('/api/passkey/register/options');
	const credential = (await navigator.credentials.create({
		publicKey: {
			challenge: fromBase64Url(options.challenge),
			rp: { id: options.rpId, name: options.rpName },
			user: {
				id: fromBase64Url(options.userId),
				name: options.userName,
				displayName: options.displayName
			},
			// ES256, the one algorithm the server checks.
			pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
			authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
			excludeCredentials: descriptors(options.exclude),
			attestation: 'none',
			timeout: 60_000
		}
	})) as PublicKeyCredential | null;
	if (!credential) throw new DOMException('', 'NotAllowedError');
	const answer = credential.response as AuthenticatorAttestationResponse;
	await post('/api/passkey/register/verify', {
		label,
		id: credential.id,
		clientDataJSON: toBase64Url(answer.clientDataJSON),
		attestationObject: toBase64Url(answer.attestationObject)
	});
}

/** A name people recognise in a list of passkeys: "iPhone", "Windows". */
export function deviceLabel(userAgent = navigator.userAgent): string {
	if (/iPhone/.test(userAgent)) return 'iPhone';
	if (/iPad/.test(userAgent)) return 'iPad';
	if (/Android/.test(userAgent)) return 'Android';
	if (/Windows/.test(userAgent)) return 'Windows';
	if (/Mac OS X/.test(userAgent)) return 'Mac';
	if (/Linux/.test(userAgent)) return 'Linux';
	return 'Passkey';
}
