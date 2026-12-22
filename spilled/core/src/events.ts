/** Server-sent events: the server writes the moment something happens. */

const HEARTBEAT_MS = 15_000;
/** A reader this many events behind is gone or stuck. */
const MAX_BEHIND = 64;

const encoder = new TextEncoder();

/** Everyone listening to one thing. */
export class Channel {
  #listeners = new Set<ReadableStreamDefaultController<Uint8Array>>();
  #max: number;
  #heartbeat: NodeJS.Timeout | undefined;

  constructor(max = 16) {
    this.#max = max;
  }

  get size(): number {
    return this.#listeners.size;
  }

  /** `first` is sent straight away. */
  open(first?: { name: string; data: unknown }): Response {
    let mine: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>(
      {
        start: (controller) => {
          mine = controller;
          if (this.#listeners.size >= this.#max) this.#drop(this.#listeners.values().next().value!);
          this.#listeners.add(controller);
          // Something has to arrive before browsers call the stream open.
          controller.enqueue(encoder.encode("retry: 1000\n\n"));
          if (first) controller.enqueue(frame(first.name, first.data));
          this.#beat();
        },
        cancel: () => {
          this.#listeners.delete(mine);
          this.#beat();
        },
      },
      { highWaterMark: MAX_BEHIND },
    );
    return new Response(body, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        // Asks reverse proxies not to hold events back.
        "x-accel-buffering": "no",
      },
    });
  }

  /** Returns how many listeners it reached. */
  send(name: string, data: unknown): number {
    this.#write(frame(name, data));
    return this.#listeners.size;
  }

  close() {
    for (const controller of [...this.#listeners]) this.#drop(controller);
  }

  #write(bytes: Uint8Array) {
    for (const controller of [...this.#listeners]) {
      if ((controller.desiredSize ?? 0) <= 0) this.#drop(controller);
      else controller.enqueue(bytes);
    }
  }

  #drop(controller: ReadableStreamDefaultController<Uint8Array>) {
    this.#listeners.delete(controller);
    controller.close();
    this.#beat();
  }

  /** Keeps connections open through proxies, only while someone listens. */
  #beat() {
    if (this.#listeners.size === 0) {
      clearInterval(this.#heartbeat);
      this.#heartbeat = undefined;
    } else if (!this.#heartbeat) {
      this.#heartbeat = setInterval(() => this.#write(encoder.encode(":\n\n")), HEARTBEAT_MS);
      this.#heartbeat.unref();
    }
  }
}

function frame(name: string, data: unknown): Uint8Array {
  // JSON never contains a raw line break, so one data line is enough.
  return encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
}
