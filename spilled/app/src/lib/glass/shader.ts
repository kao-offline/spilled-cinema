import {
	MAX_STOPS,
	covered,
	isMedia,
	isOpening,
	isReady,
	mediaSize,
	placedBackdrops,
	shows,
	watchLayers,
	whenOpen,
	type Media,
	type Shade
} from './backdrop.ts';
import { pictureAt } from './brightness.ts';
import type { Lens } from './lens.ts';
import { optics } from './material.ts';
import { animate } from './spring.ts';

/**
 * For browsers that can't bend the page itself (Safari and Firefox). Draws the bent band
 * along the edge from the registered pictures and videos, and leaves the middle open so the
 * live page shows through. Text is only missing in that narrow band.
 */
const VERTEX = `#version 300 es
void main() {
	vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
	gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform vec2 size;
uniform float top, pixels, radius, bevel, bend, spread, saturation, brightness, mediaRadius;
uniform float frost;
uniform int pass;
uniform vec4 box, part;
uniform vec2 shade[${MAX_STOPS}];
out vec4 color;

float outside(vec2 p, vec2 middle, float r, out vec2 away) {
	vec2 q = abs(p) - middle + r;
	vec2 past = max(q, 0.0);
	away = sign(p) * (q.x > 0.0 && q.y > 0.0 ? normalize(past) : q.x > q.y ? vec2(1, 0) : vec2(0, 1));
	return length(past) + min(max(q.x, q.y), 0.0) - r;
}
// How much of this spot the picture covers, with edges as soft as the frost makes them.
float covers(vec2 p, float grown) {
	vec2 unused;
	float edge = outside(p - box.xy - box.zw / 2.0, box.zw / 2.0, mediaRadius, unused);
	return clamp(0.5 + grown - edge / max(1.0 / pixels, frost * 2.0), 0.0, 1.0);
}
vec4 at(vec2 p) {
	vec2 place = (p - box.xy) / box.zw;
	float dark = shade[0].y;
	for (int n = 1; n < ${MAX_STOPS}; n++) {
		dark = mix(dark, shade[n].y, clamp((place.y - shade[n - 1].x) / max(shade[n].x - shade[n - 1].x, 0.0001), 0.0, 1.0));
	}
	// Smaller copies of the picture stand in for blurring it.
	float texels = float(textureSize(picture, 0).x) * part.z / box.z;
	vec3 seen = textureLod(picture, part.xy + place * part.zw, log2(max(1.0, frost * texels * 1.5))).rgb;
	return vec4(mix(seen, vec3(0.027, 0.031, 0.047), dark), covers(p, 0.0));
}
void main() {
	vec2 p = vec2(gl_FragCoord.x, top - gl_FragCoord.y) / pixels;
	vec2 away;
	float depth = -outside(p - size / 2.0, size / 2.0, radius, away) / bevel;
	if (depth >= 1.0) discard;
	// First the page behind each picture, for where the rim looks past its edge.
	if (pass == 0) {
		float shown = covers(p, 1.0);
		color = vec4(vec3(0.027, 0.031, 0.047) * brightness * shown, shown);
		return;
	}
	// Last the band fades into the live page.
	if (pass == 2) {
		color = vec4(1.0 - smoothstep(0.55, 1.0, depth));
		return;
	}
	vec2 pull = -away * bend * pow(1.0 - max(depth, 0.0), 2.0);
	vec4 green = at(p + pull);
	vec3 seen = vec3(at(p + pull * (1.0 + spread)).r, green.g, at(p + pull * (1.0 - spread)).b);
	seen = mix(vec3(dot(seen, vec3(0.2126, 0.7152, 0.0722))), seen, saturation) * brightness;
	color = vec4(clamp(seen, 0.0, 1.0) * green.a, green.a);
}`;

const UNIFORMS = [
	...['size', 'top', 'pixels', 'radius', 'bevel', 'bend', 'spread', 'saturation', 'brightness'],
	...['mediaRadius', 'box', 'part', 'frost', 'shade', 'pass']
] as const;
type Uniform = (typeof UNIFORMS)[number];

/** Sharper than this costs a phone more than anyone sees in a moving picture. */
const MAX_PIXELS = 2;
const MAX_TEXTURE = 1280;
/**
 * A new canvas size stops everything while the graphics chip makes room. So a piece that is
 * growing gets room in steps of this many pixels, and one that fits once it stands still.
 */
const STEP = 256;
/** Safari has it since version 17. */
const OFFSCREEN = typeof OffscreenCanvas === 'function';

interface Piece {
	surface: HTMLElement;
	canvas: HTMLCanvasElement;
	show(picture: OffscreenCanvas | HTMLCanvasElement): void;
	width: number;
	height: number;
	radius: number;
	frost: number;
	drawn: string;
	/** Its picture has spare room at the right and the bottom. */
	loose: boolean;
}
interface Texture {
	texture: WebGLTexture;
	from: string;
	ready: boolean;
}

class Renderer {
	readonly pieces = new Set<Piece>();
	private canvas = OFFSCREEN ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
	private gl: WebGL2RenderingContext;
	readonly ready: Promise<void>;
	private program: WebGLProgram;
	private uniforms = {} as Record<Uniform, WebGLUniformLocation | null>;
	private textures = new WeakMap<Element, Texture>();
	private quietSince = 0;
	private unwatch: () => void;

	constructor() {
		const gl = this.canvas.getContext('webgl2', {
			premultipliedAlpha: true,
			antialias: false
		}) as WebGL2RenderingContext | null;
		if (!gl) throw new Error('No WebGL 2');
		this.gl = gl;
		const program = (this.program = gl.createProgram());
		for (const [kind, source] of [
			[gl.VERTEX_SHADER, VERTEX],
			[gl.FRAGMENT_SHADER, FRAGMENT]
		] as const) {
			const shader = gl.createShader(kind)!;
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			gl.attachShader(program, shader);
		}
		gl.linkProgram(program);
		this.ready = this.prepare();
		addEventListener('scroll', this.wake, { capture: true, passive: true });
		addEventListener('resize', this.wake);
		document.addEventListener('play', this.wake, true);
		document.addEventListener('load', this.wake, true);
		this.unwatch = watchLayers(this.wake);
	}

	/** Asking too early stops the page until the graphics driver is done, up to a second. */
	private async prepare() {
		const { gl, program } = this;
		const { COMPLETION_STATUS_KHR: done } = gl.getExtension('KHR_parallel_shader_compile') ?? {};
		while (done && !gl.getProgramParameter(program, done) && !gl.isContextLost()) {
			await new Promise((next) => setTimeout(next, 30));
		}
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			throw new Error(gl.getProgramInfoLog(program) ?? 'The glass shader did not link');
		}
		gl.useProgram(program);
		gl.enable(gl.BLEND);
		this.uniforms = Object.fromEntries(
			UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)])
		) as typeof this.uniforms;
	}

	destroy() {
		this.unwatch();
		removeEventListener('scroll', this.wake, true);
		removeEventListener('resize', this.wake);
		document.removeEventListener('play', this.wake, true);
		document.removeEventListener('load', this.wake, true);
		this.gl.getExtension('WEBGL_lose_context')?.loseContext();
	}

	wake = () => {
		this.quietSince = 0;
		animate(this.step, { follows: true });
	};

	/** Keeps looking for a moment after the last change, then sleeps. */
	private step = (_: number, now: number) => {
		if (!this.pieces.size) return false;
		// The simple look is enough while a layer flies past, and leaves the time to the layer.
		const resting = isOpening();
		for (const { canvas } of this.pieces) canvas.style.opacity = resting ? '0' : '';
		if (resting) return false;
		if (this.draw() || !this.quietSince) this.quietSince = now;
		if (now - this.quietSince < 300) return true;
		if ([...this.pieces].some(({ loose }) => loose)) this.draw(true);
		return false;
	};

	private draw(fit = false): boolean {
		const media = placedBackdrops();
		let changed = false;
		for (const piece of this.pieces) {
			// Not laid out yet. Safari throws over an empty canvas.
			if (!piece.width || !piece.height) continue;
			const at = piece.surface.getBoundingClientRect();
			const under = media.filter(
				({ media, box }) =>
					box.left < at.right && box.right > at.left && box.top < at.bottom && box.bottom > at.top
			).filter(({ layer }) => shows(layer));
			const top = Math.max(...under.map(({ layer }) => layer));
			const seen = under.flatMap(({ media, box, layer, shade }) =>
				layer === top && isMedia(media) && isReady(media) ? [{ media, box, shade }] : []
			);
			const state = [piece.width, piece.height, piece.radius, piece.frost, at.x, at.y, at.width]
				.concat(seen.flatMap(({ media, box }) => [box.x, box.y, box.width, box.height, time(media)]))
				.concat(seen.map(({ media }) => Number(this.upload(media))))
				.concat(seen.flatMap(({ shade }) => shade?.flat() ?? []))
				.join();
			if (state === piece.drawn && !(fit && piece.loose)) continue;
			piece.drawn = state;
			changed = true;
			this.paint(piece, at, seen, fit);
		}
		return changed;
	}

	private paint(piece: Piece, at: DOMRect, under: { media: Media; box: DOMRect; shade?: Shade }[], fit: boolean) {
		const { gl, uniforms, canvas } = this;
		const pixels = Math.min(devicePixelRatio, MAX_PIXELS);
		const width = Math.ceil(piece.width * pixels);
		const height = Math.ceil(piece.height * pixels);
		if (fit) {
			canvas.width = width;
			canvas.height = height;
		} else if (canvas.width < width || canvas.height < height) {
			canvas.width = Math.max(canvas.width, Math.ceil(width / STEP) * STEP);
			canvas.height = Math.max(canvas.height, Math.ceil(height / STEP) * STEP);
		}
		piece.loose = canvas.width !== width || canvas.height !== height;
		// The surface cuts off the spare room.
		piece.canvas.style.width = `${canvas.width / pixels}px`;
		piece.canvas.style.height = `${canvas.height / pixels}px`;
		gl.viewport(0, canvas.height - height, width, height);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		const { bevel, bend, spread, saturation, brightness, frost } = optics(piece.radius);
		gl.uniform1f(uniforms.frost, Math.max(frost, piece.frost));
		gl.uniform2f(uniforms.size, piece.width, piece.height);
		gl.uniform1f(uniforms.top, canvas.height);
		gl.uniform1f(uniforms.pixels, pixels);
		gl.uniform1f(uniforms.radius, piece.radius);
		gl.uniform1f(uniforms.bevel, bevel);
		gl.uniform1f(uniforms.bend, bend);
		gl.uniform1f(uniforms.spread, spread);
		gl.uniform1f(uniforms.saturation, saturation);
		gl.uniform1f(uniforms.brightness, brightness);
		// A pressed piece is scaled, and everything under it moves the other way.
		const scale = at.width / piece.width || 1;
		const ready = under.filter(({ media }) => this.textures.get(media)?.ready);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		for (const pass of [0, 1]) {
			gl.uniform1i(uniforms.pass, pass);
			for (const { media, box, shade = [] } of ready) {
				gl.bindTexture(gl.TEXTURE_2D, this.textures.get(media)!.texture);
				const part = covered(mediaSize(media), box);
				const place = [box.x - at.x, box.y - at.y, box.width, box.height].map((value) => value / scale);
				gl.uniform4fv(uniforms.box, place);
				gl.uniform4f(uniforms.part, part.x, part.y, part.w, part.h);
				const stops = Array.from({ length: MAX_STOPS }, (_, n) => shade[n] ?? shade.at(-1) ?? [0, 0]);
				gl.uniform2fv(uniforms.shade, stops.flat());
				gl.uniform1f(uniforms.mediaRadius, parseFloat(getComputedStyle(media).borderTopLeftRadius) || 0);
				gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			}
		}
		gl.uniform1i(uniforms.pass, 2);
		gl.blendFunc(gl.ZERO, gl.SRC_ALPHA);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		piece.show(canvas);
	}

	/** Returns whether the picture can be drawn. A video gets its newest frame. */
	private upload(media: Media): boolean {
		const { gl } = this;
		const video = media instanceof HTMLVideoElement;
		const from = video ? `${media.currentSrc} ${media.currentTime}` : media.currentSrc;
		let entry = this.textures.get(media);
		if (entry?.from === from) return entry.ready;
		if (!entry) {
			entry = { texture: gl.createTexture(), from, ready: false };
			this.textures.set(media, entry);
		}
		entry.from = from;
		const { texture } = entry;
		const send = (source: TexImageSource) => {
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
			gl.generateMipmap(gl.TEXTURE_2D);
		};
		if (video) {
			try {
				send(media);
				entry.ready = true;
			} catch {
				entry.ready = false;
			}
			return entry.ready;
		}
		const width = Math.min(media.naturalWidth, MAX_TEXTURE);
		pictureAt(from, { resizeWidth: width, resizeQuality: 'medium' })
			.then(async (bitmap) => {
				await whenOpen();
				send(bitmap);
				bitmap.close();
				entry.ready = true;
				this.wake();
			})
			.catch(() => undefined);
		return entry.ready;
	}
}

const time = (media: Media) => (media instanceof HTMLVideoElement ? media.currentTime : 0);

/** Handed over where that is possible: Chromium copies through main memory. */
function display(canvas: HTMLCanvasElement): Piece['show'] {
	if (OFFSCREEN) {
		const context = canvas.getContext('bitmaprenderer');
		return (picture) => context?.transferFromImageBitmap((picture as OffscreenCanvas).transferToImageBitmap());
	}
	const context = canvas.getContext('2d');
	return (picture) => {
		// Setting a size also clears it.
		canvas.width = picture.width;
		canvas.height = picture.height;
		context?.drawImage(picture, 0, 0);
	};
}

let renderer: Renderer | undefined;

/** One WebGL context draws every piece: Safari allows few of them. */
export async function shaderLens(surface: HTMLElement): Promise<Lens> {
	const shared = (renderer ??= new Renderer());
	await shared.ready;
	// The last piece may have gone meanwhile, and the renderer with it.
	if (renderer !== shared) return shaderLens(surface);
	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'position:absolute;top:0;left:0;transition:opacity 0.15s';
	const piece: Piece = {
		surface,
		canvas,
		show: display(canvas),
		width: 0,
		height: 0,
		radius: 0,
		frost: 0,
		drawn: '',
		loose: false
	};
	surface.append(canvas);
	shared.pieces.add(piece);
	return {
		resize(width, height, radius, frost) {
			Object.assign(piece, { width, height, radius, frost });
			shared.wake();
		},
		destroy() {
			shared.pieces.delete(piece);
			canvas.remove();
			if (shared.pieces.size) return;
			shared.destroy();
			renderer = undefined;
		}
	};
}
