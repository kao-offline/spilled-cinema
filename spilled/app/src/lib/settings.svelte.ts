import { browser } from '$app/env';
import { TV_COOKIE, wantsTv } from './design/size.ts';
import { LEVELS, type Level } from './glass/frames.ts';
import { quality } from './glass/quality.svelte.ts';
import { PLAIN_CUES, readCues, writeCues, type CuePart, type CueStyle } from './player/cue-style.ts';
import { FITS, type FitChoice } from './player/fit.ts';
import { getPref, setPref } from './prefs.ts';

export type GlassChoice = 'auto' | Level;

/** What someone chose for this device. */
class Settings {
	/** The next episode starts by itself. */
	autoplay = $state(true);
	/** How the picture fits the screen. */
	fit = $state<FitChoice>('auto');
	cues = $state.raw<CueStyle>(PLAIN_CUES);
	glass = $state<GlassChoice>('auto');
	/** No picture shows through, at any level. */
	opaque = $state(false);
	still = $state(false);
	tv = $state(false);

	/** Reads what was kept. Call once the page is alive, so it matches what the server sent before. */
	open(): void {
		if (!browser) return;
		this.autoplay = getPref('spilled-autoplay') !== 'off';
		this.fit = FITS.find(({ id }) => id === getPref('spilled-fit'))?.id ?? 'auto';
		this.cues = readCues(getPref('spilled-cues'));
		const [level, solid] = (getPref('spilled-look') ?? '').split(' ');
		this.glass = LEVELS.find((known) => known === level) ?? 'auto';
		this.opaque = solid === 'opaque';
		this.still = getPref('spilled-motion') === 'less';
		this.tv = wantsTv(document.cookie, navigator.userAgent);
		this.#show();
	}

	#show(): void {
		const { dataset } = document.documentElement;
		if (this.tv) dataset.size = 'tv';
		else delete dataset.size;
		if (this.still) dataset.motion = 'less';
		else delete dataset.motion;
	}

	setAutoplay(on: boolean): void {
		this.autoplay = on;
		setPref('spilled-autoplay', on ? null : 'off');
	}

	setFit(fit: FitChoice): void {
		this.fit = fit;
		setPref('spilled-fit', fit === 'auto' ? null : fit);
	}
	setCue(part: CuePart, choice: string): void {
		this.cues = readCues(writeCues({ ...this.cues, [part]: choice }));
		setPref('spilled-cues', writeCues(this.cues));
	}
	resetCues(): void {
		this.cues = PLAIN_CUES;
		setPref('spilled-cues', null);
	}

	#look(): void {
		const chosen = this.opaque ? 'solid' : this.glass === 'auto' ? undefined : this.glass;
		quality.force(chosen);
		const kept = `${this.glass}${this.opaque ? ' opaque' : ''}`;
		setPref('spilled-look', kept === 'auto' ? null : kept);
	}
	setGlass(glass: GlassChoice): void {
		this.glass = glass;
		this.#look();
	}
	setOpaque(on: boolean): void {
		this.opaque = on;
		this.#look();
	}
	/** Glass starts out with what was chosen. */
	get level(): Level | undefined {
		return this.opaque ? 'solid' : this.glass === 'auto' ? undefined : this.glass;
	}

	setStill(on: boolean): void {
		this.still = on;
		setPref('spilled-motion', on ? 'less' : null);
		this.#show();
	}

	setTv(on: boolean): void {
		this.tv = on;
		document.cookie = `${TV_COOKIE}=${on ? 'on' : 'off'}; path=/; max-age=31536000; samesite=lax`;
		this.#show();
	}
}

export const settings = new Settings();
