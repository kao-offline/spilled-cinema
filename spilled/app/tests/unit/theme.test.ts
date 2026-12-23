import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { css } from '../../src/lib/design/css.ts';
import { TYPE } from '../../src/lib/design/theme.ts';

/**
 * How Spilled looks is in `src/lib/design/theme.ts` alone. This fails when a page or component
 * has a colour, size, radius, shadow or speed of its own.
 */
const SRC = join(import.meta.dirname, '../../src');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.svelte'));

const COLOR_NAMES =
	/\b(white|black|red|blue|green|gr[ae]y|silver|orange|yellow|purple|pink|navy|teal|brown|gold|ivory|beige)\b/i;
const KEEP = /^(inherit|initial|unset|none|normal|0|auto|100%|50%|currentcolor|transparent)$/i;

/** Without the variables, what a value still has of its own. */
function bare(value: string): string {
	let now = value;
	let before;
	do {
		before = now;
		now = now.replace(/var\(--[\w-]+(?:,\s*[^()]*)?\)/g, 'V');
	} while (now !== before);
	return now;
}

/** What is wrong with one line of CSS, if anything. */
export function hardCoded(property: string, value: string): string | undefined {
	const own = bare(value);
	if (/#[0-9a-f]{3,8}\b|\b(rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\((?!V)/i.test(own) || COLOR_NAMES.test(own)) {
		// A mask only knows what stays and what goes.
		if (!/^(-webkit-)?mask/.test(property)) return 'a colour';
	}
	if (/^(font|line-height|letter-spacing)/.test(property) && !/^font-variant/.test(property) && !KEEP.test(own) && own !== 'V') {
		return 'a type size';
	}
	if (/radius$/.test(property) && /\d/.test(own) && !KEEP.test(own)) return 'a radius';
	if (/shadow$/.test(property) && /[1-9]/.test(own) && !KEEP.test(own)) return 'a shadow';
	if (/filter$/.test(property) && /blur\((?!V)/.test(own)) return 'a glass value';
	if (/^(transition|animation)/.test(property) && /[1-9]\d*m?s\b/.test(own)) return 'a speed';
	// A line can be one pixel thin. Everything else has a name and a size for each screen.
	if (/(?<![\w.])(?!1px\b)\d*\.?\d+(px|rem|pt)\b/.test(own)) return 'a distance';
	return undefined;
}

function problems(source: string): string[] {
	const found: string[] = [];
	const look = (property: string, value: string) => {
		const what = hardCoded(property.trim(), value.trim().replace(/\s+/g, ' '));
		if (what) found.push(`${what}: ${property.trim()}: ${value.trim()}`);
	};
	for (const [, style = ''] of source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
		const rules = style.replace(/\/\*[\s\S]*?\*\//g, '');
		for (const [, property = '', value = ''] of rules.matchAll(/(?:^|[;{])\s*(--?[\w-]+|[a-z][\w-]*)\s*:\s*([^;{}]+)(?=[;}])/g)) {
			look(property, value);
		}
	}
	const markup = source.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<!--[\s\S]*?-->/g, '');
	for (const [, style = ''] of markup.matchAll(/\sstyle="([^"]*)"/g)) {
		for (const one of style.split(';')) {
			const at = one.indexOf(':');
			if (at > 0) look(one.slice(0, at), one.slice(at + 1).replace(/\{[^}]*\}/g, 'V'));
		}
	}
	for (const [, property = '', value = ''] of markup.matchAll(/\sstyle:([\w-]+)="([^"{}]*)"/g)) look(property, value);
	return found;
}

describe('the theme is the only place with values', () => {
	it('finds what it should', () => {
		const wrong = [
			['color', '#fff'],
			['background', 'rgb(0 0 0 / 0.5)'],
			['border', '1px solid white'],
			['font-size', '14px'],
			['font-weight', '600'],
			['border-radius', '12px'],
			['border-radius', '1em'],
			['box-shadow', '0 1px 3px var(--page)'],
			['backdrop-filter', 'blur(8px)'],
			['transition', 'opacity 200ms'],
			['padding', '12px var(--space-m)'],
			['margin', 'calc(var(--space-m) + 3px)']
		];
		for (const [property, value] of wrong) expect(hardCoded(property!, value!), `${property}: ${value}`).toBeTruthy();
		const right = [
			['color', 'var(--text)'],
			['border', '1px solid var(--divider)'],
			['font', 'var(--type-card)'],
			['border-radius', 'inherit'],
			['border-radius', '50%'],
			['mask', 'linear-gradient(#000, transparent)'],
			['transition', 'opacity var(--time-quick) var(--time-ease)'],
			['padding', 'calc(-1 * var(--space-m)) 0'],
			['width', 'min(var(--sheet-width), 100%)']
		];
		for (const [property, value] of right) expect(hardCoded(property!, value!), `${property}: ${value}`).toBeUndefined();
	});

	it.each(files)('%s', (file) => {
		expect(problems(readFileSync(join(SRC, file), 'utf8'))).toEqual([]);
	});

	it('knows every variable and type style that is used', () => {
		const known = css();
		const code = files.map((file) => readFileSync(join(SRC, file), 'utf8')).join('\n');
		const theme = readFileSync(join(SRC, 'lib/design/theme.css'), 'utf8');
		const all = code + theme;
		const missing = [...all.matchAll(/var\((--[\w-]+)\)/g)]
			.map(([, name]) => name!)
			.filter((name) => !known.includes(`${name}:`) && !new RegExp(`(style:|[\\s'"])${name}\\b['"]?\\s*[:=,]`).test(all));
		expect([...new Set(missing)]).toEqual([]);
		const styles = [...code.matchAll(/\btype-([a-z][\w-]*)/g)].map(([, name]) => name!);
		expect([...new Set(styles)].filter((name) => !(name in TYPE))).toEqual([]);
	});

	it('has no value that nothing uses', () => {
		const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
			.filter((file) => /\.(svelte|ts|css)$/.test(file) && !/design[\\/]theme\.ts$/.test(file))
			.map((file) => readFileSync(join(SRC, file), 'utf8'))
			.join('\n');
		const values = readFileSync(join(SRC, 'lib/design/theme.ts'), 'utf8');
		const names = [...new Set([...css().matchAll(/--([\w-]+):/g)].map(([, name]) => name!))];
		const unused = names.filter(
			(name) =>
				!/^(line-|type-|shade-|font$)/.test(name) &&
				!new RegExp(`--${name}\\b(?!-)|px\\('${name}'\\)`).test(sources) &&
				!values.includes(`var(--${name})`)
		);
		expect(unused).toEqual([]);
	});
});
