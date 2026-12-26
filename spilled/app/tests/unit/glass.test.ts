import { describe, expect, test } from 'vitest';
import { FrameJudge } from '../../src/lib/glass/frames.ts';
import { LOOK, SPRINGS } from '../../src/lib/design/theme.ts';
import { contrastOn, curve, optics, tintFor } from '../../src/lib/glass/material.ts';
import { Spring } from '../../src/lib/glass/spring.ts';

const play = (spring: Spring, seconds: number, frame: number) => {
	for (let time = 0; time < seconds - 1e-9; time += frame) spring.step(frame);
	return spring.value;
};

describe('spring', () => {
	test.each(Object.entries(SPRINGS))('%s arrives and stops', (_, feel) => {
		const spring = new Spring(0, feel);
		spring.target = 1;
		let steps = 0;
		while (spring.step(1 / 60)) expect(++steps).toBeLessThan(150);
		expect(spring.value).toBe(1);
		expect(spring.velocity).toBe(0);
	});

	test('moves the same at any frame rate', () => {
		const at = (frame: number) => {
			const spring = new Spring(0, SPRINGS.release);
			spring.target = 100;
			return play(spring, 0.2, frame);
		};
		expect(at(1 / 120)).toBeCloseTo(at(1 / 20), 6);
	});

	test('keeps its speed when it is sent back half way', () => {
		const spring = new Spring(0, SPRINGS.press);
		spring.target = 1;
		play(spring, 0.05, 1 / 60);
		const { value, velocity } = spring;
		spring.target = 0;
		spring.step(1 / 1000);
		expect(velocity).toBeGreaterThan(5);
		expect(spring.velocity).toBeCloseTo(velocity, -1);
		expect(spring.value).toBeGreaterThan(value);
		play(spring, 2, 1 / 60);
		expect(spring.value).toBe(0);
	});
});

describe('quality', () => {
	const frames = (judge: FrameJudge, gap: number, count = 60) => {
		let level;
		for (let n = 0; n < count; n++) level = judge.frame(gap) ?? level;
		return level;
	};

	test('stays while frames arrive in time', () => {
		expect(frames(new FrameJudge('full'), 16.7, 600)).toBeUndefined();
	});

	test('drops one level at a time while frames are missed', () => {
		const judge = new FrameJudge('full');
		expect(frames(judge, 50)).toBe('simple');
		// Better, but still too slow.
		for (let n = 0; n < 60; n++) judge.frame(n % 2 ? 40 : 16);
		expect(judge.level).toBe('solid');
	});

	test('takes the better level back when dropping it did not help', () => {
		const judge = new FrameJudge('full');
		expect(frames(judge, 33)).toBe('simple');
		expect(frames(judge, 33)).toBe('full');
		expect(frames(judge, 33, 600)).toBeUndefined();
	});

	test('ignores a tab that was hidden', () => {
		expect(frames(new FrameJudge('full'), 4000, 200)).toBeUndefined();
	});
});

describe('material', () => {
	test('bends most at the rim and not at all inside', () => {
		expect(curve(0)).toBe(1);
		expect(curve(0.5)).toBeLessThan(0.5);
		expect(curve(1)).toBe(0);
		expect(optics(8).bend).toBeLessThan(optics(31).bend);
	});

	test('keeps white text readable over anything', () => {
		for (let level = 0; level <= 1; level += 0.05) {
			for (const highlight of [0, LOOK.highlight]) {
				const tint = tintFor(level, highlight);
				const glass = level * LOOK.dimmed * (1 - tint) + (LOOK.tint[1] / 255) * tint;
				const seen = glass * (1 - highlight) + highlight;
				expect(contrastOn(seen)).toBeGreaterThan(LOOK.contrast - 0.01);
			}
		}
	});
});
