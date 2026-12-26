import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { parentPort, workerData } from 'node:worker_threads';

/**
 * A slow mobile connection in front of local ports, in its own thread so it keeps time.
 * Everything shares one download and one upload pipe. New connections pay for their
 * handshake and start slowly, as TCP does. Chrome's own throttling does neither.
 */
export type LinkOptions = {
	/** Round trip in milliseconds. */
	rtt: number;
	/** Megabits per second. */
	down: number;
	up: number;
	targets: number[];
};

/** Ten packets, what a server may send before it hears back. */
const FIRST_WINDOW = 14_600;
const PIECE = 1460 * 4;
/** How many times what fits on the way may wait in front of the slowest part. */
const QUEUE = 3;

type Job = { at: number; run: () => void };
const jobs: Job[] = [];
let spinning = false;

/** Timers on Windows are up to 16 ms late. This spins through the last stretch instead. */
function later(at: number, run: () => void): void {
	let i = jobs.length;
	while (i > 0 && jobs[i - 1]!.at > at) i--;
	jobs.splice(i, 0, { at, run });
	if (!spinning) {
		spinning = true;
		setImmediate(spin);
	}
}
function spin(): void {
	const now = performance.now();
	while (jobs[0] && jobs[0].at <= now) jobs.shift()!.run();
	if (jobs.length) setImmediate(spin);
	else spinning = false;
}

class Pipe {
	readonly #perMs: number;
	#free = 0;
	constructor(megabits: number) {
		this.#perMs = (megabits * 1e6) / 8 / 1000;
	}
	carries(ms: number): number {
		return ms * this.#perMs;
	}
	/** When the last byte is through. */
	send(bytes: number): number {
		this.#free = Math.max(this.#free, performance.now()) + bytes / this.#perMs;
		return this.#free;
	}
}

/** One direction of one connection. */
function carry(from: Socket, to: Socket, pipe: Pipe, rtt: number, openAt: number): void {
	const most = Math.max(FIRST_WINDOW, pipe.carries(rtt) * QUEUE);
	const queue: Buffer[] = [];
	let window = FIRST_WINDOW;
	let inFlight = 0;
	let queued = 0;
	let ended = false;
	const pump = () => {
		while (queue.length && inFlight < window) {
			const head = queue[0]!;
			const piece = head.subarray(0, PIECE);
			if (piece.length === head.length) queue.shift();
			else queue[0] = head.subarray(PIECE);
			queued -= piece.length;
			inFlight += piece.length;
			const through = pipe.send(piece.length);
			later(through + rtt / 2, () => to.writable && to.write(piece));
			later(through + rtt, () => {
				inFlight -= piece.length;
				window = Math.min(most, window + piece.length);
				pump();
			});
		}
		if (queued < 1 << 20 && from.isPaused()) from.resume();
		if (ended && !queue.length) later(performance.now() + rtt, () => to.end());
	};
	from.on('data', (chunk: Buffer) => {
		queue.push(chunk);
		queued += chunk.length;
		if (queued > 1 << 21) from.pause();
		if (performance.now() >= openAt) pump();
		else later(openAt, pump);
	});
	from.on('end', () => {
		ended = true;
		pump();
	});
	from.on('error', () => to.destroy());
	from.on('close', () => later(performance.now() + rtt, () => to.destroy()));
}

if (parentPort) {
	const { rtt, down, up, targets } = workerData as LinkOptions;
	const download = new Pipe(down);
	const upload = new Pipe(up);
	const ports = await Promise.all(
		targets.map(async (target) => {
			const server = createServer({ allowHalfOpen: true, noDelay: true }, (client) => {
				const origin = connect({ port: target, host: '127.0.0.1', noDelay: true, allowHalfOpen: true });
				// The handshake: nothing leaves before one round trip.
				const openAt = performance.now() + rtt;
				carry(client, origin, upload, rtt, openAt);
				carry(origin, client, download, rtt, openAt);
			});
			await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
			return (server.address() as AddressInfo).port;
		})
	);
	parentPort.postMessage(ports);
}
