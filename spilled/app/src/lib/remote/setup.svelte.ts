import { hearPresses, keepButtons, type Press } from './infrared.ts';
import { keepKeys, keyId, takeKeys } from './keys.ts';

/** `key` is what Spilled knows it by. The volume has none: that is the TV's own business. */
type Button = { id: string; label: string; key?: string; optional?: true };

export const BUTTONS = [
	{ id: 'up', label: 'Up', key: 'ArrowUp' },
	{ id: 'down', label: 'Down', key: 'ArrowDown' },
	{ id: 'left', label: 'Left', key: 'ArrowLeft' },
	{ id: 'right', label: 'Right', key: 'ArrowRight' },
	{ id: 'ok', label: 'OK', key: 'Enter' },
	{ id: 'back', label: 'Back', key: 'Escape' },
	{ id: 'home', label: 'Home', key: 'Home', optional: true },
	{ id: 'menu', label: 'Menu', key: 'ContextMenu', optional: true },
	{ id: 'play', label: 'Play', key: 'k', optional: true },
	{ id: 'volumeUp', label: 'Volume up', optional: true },
	{ id: 'volumeDown', label: 'Volume down', optional: true }
] as const satisfies readonly Button[];
export type ButtonId = (typeof BUTTONS)[number]['id'];

const NOT_BUTTONS = /^(Shift|Control|Alt|AltGraph|Meta|CapsLock|NumLock|AudioVolume\w+)$/;
/** Without a press for this long, something is wrong. Later, nobody is there. */
const HELP_AFTER = 10_000;
const LEAVE_AFTER = 90_000;

/** Learns the buttons of a remote, one after another. */
export class RemoteSetup {
	#at = $state(0);
	#bound = $state.raw<Partial<Record<ButtonId, string>>>({});
	/** From the infrared receiver, or keys that reach this browser. Not known at first. */
	source = $state<'infrared' | 'keys'>();
	phase = $state<'learning' | 'saving' | 'failed'>('learning');
	/** The button that was pressed though it already is another one. */
	taken = $state<string>();
	/** Nothing came for a while. */
	quiet = $state(false);

	#presses = new Map<string, Press>();
	#closers: (() => void)[] = [];
	#timers: ReturnType<typeof setTimeout>[] = [];
	readonly #done: (saved: boolean) => void;

	constructor(done: (saved: boolean) => void) {
		this.#done = done;
	}

	readonly buttons: readonly Button[] = $derived(
		BUTTONS.filter((button: Button) => this.source !== 'keys' || button.key)
	);
	readonly button: Button = $derived(this.buttons[this.#at] ?? this.buttons[0]!);
	readonly step = $derived(this.#at + 1);
	has = (id: string) => this.#bound[id as ButtonId] !== undefined;

	start(): () => void {
		this.#closers = [
			takeKeys((event) => this.#key(event)),
			hearPresses({
				ready: () => (this.source = 'infrared'),
				press: (press) => {
					const id = `${press.protocol} ${press.code}`;
					this.#presses.set(id, press);
					this.press(id);
				},
				lost: () => {
					if (this.source === 'infrared') this.phase = 'failed';
					else this.source = 'keys';
				}
			})
		];
		this.#wait();
		return () => {
			this.#timers.forEach(clearTimeout);
			for (const close of this.#closers) close();
		};
	}

	#wait(): void {
		this.#timers.forEach(clearTimeout);
		this.quiet = false;
		this.#timers = [
			setTimeout(() => (this.quiet = true), HELP_AFTER),
			setTimeout(() => this.#done(false), LEAVE_AFTER)
		];
	}

	#key(event: KeyboardEvent): void {
		if (event.repeat) return;
		// The keys of a remote are quiet while the receiver has them, so this is a keyboard.
		const back = BUTTONS.findIndex(({ id }) => id === 'back');
		if (event.key === 'Escape' && (this.source !== 'keys' || this.phase === 'failed' || this.#at < back)) return this.#done(false);
		if (this.source === 'keys' && !NOT_BUTTONS.test(event.key)) this.press(keyId(event));
	}

	/** Any button, known by its code. */
	press(code: string): void {
		if (this.phase !== 'learning') return;
		this.#wait();
		this.taken = undefined;
		const known = BUTTONS.find(({ id }) => this.#bound[id] === code);
		if (!known) {
			this.#bound = { ...this.#bound, [this.button.id]: code };
			return this.#next();
		}
		// What is there already helps with the rest.
		if (this.button.optional) {
			if (known.id === 'right') return this.skip();
			if (known.id === 'ok') return void this.finish();
			if (known.id === 'left') return this.previous();
		}
		this.taken = known.label;
	}

	skip(): void {
		if (this.button.optional) this.#next();
	}
	previous(): void {
		if (this.#at === 0) return;
		this.#at--;
		const { [this.button.id as ButtonId]: _, ...rest } = this.#bound;
		this.#bound = rest;
	}
	#next(): void {
		if (this.#at + 1 < this.buttons.length) this.#at++;
		else void this.finish();
	}

	async finish(): Promise<void> {
		if (this.phase === 'saving' || BUTTONS.some((button: Button) => !button.optional && !this.has(button.id))) return;
		this.phase = 'saving';
		const bound = Object.entries(this.#bound);
		try {
			if (this.source === 'infrared') {
				await keepButtons(Object.fromEntries(bound.map(([id, code]) => [id, this.#presses.get(code)!])));
			} else {
				const key = (id: string) => (BUTTONS as readonly Button[]).find((button) => button.id === id)!.key!;
				keepKeys(Object.fromEntries(bound.map(([id, code]) => [code, key(id)])));
			}
			this.#done(true);
		} catch {
			this.phase = 'failed';
		}
	}
}
