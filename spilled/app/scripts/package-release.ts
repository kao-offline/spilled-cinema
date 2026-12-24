import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

/** A portable UI release for an existing API. No dependencies or settings travel with it. */
const root = resolve(import.meta.dirname, '..');
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
if (git('status', '--porcelain', '--', '.')) {
	throw new Error('Package from a clean app checkout so the release matches its recorded commit.');
}
await access(join(root, 'build/handler.js'));
const commit = git('rev-parse', 'HEAD');
const name = `spilled-web-${new Date().toISOString().replace(/[:.]/g, '-')}-${commit.slice(0, 7)}`;
const releases = join(root, 'release');
await mkdir(releases, { recursive: true });
const output = join(releases, name);
await mkdir(output);
await cp(join(root, 'build'), join(output, 'build'), { recursive: true });
await mkdir(join(output, 'server'));
for (const file of ['index.ts', 'backend.ts', 'account-backend.ts', 'compress.ts', 'media.ts', 'proxy.ts']) {
	await cp(join(root, 'server', file), join(output, 'server', file));
}
await writeFile(join(output, 'package.json'), JSON.stringify({
	name: 'spilled-web-release', private: true, type: 'module',
	engines: { node: '>=22.21' }, scripts: { start: 'node start.mjs' }
}, null, 2) + '\n');
await writeFile(join(output, 'start.mjs'), `
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 21)) throw new Error('Node 22.21 or newer is required.');
if (!process.env.SPILLED_API_ORIGIN) throw new Error('Set SPILLED_API_ORIGIN to a compatible API server.');
const origin = new URL(process.env.SPILLED_API_ORIGIN);
if (!['http:', 'https:'].includes(origin.protocol)) throw new Error('The API origin must use HTTP or HTTPS.');
if (process.env.SPILLED_FIXTURES || process.env.SPILLED_LEGACY_API_ORIGIN) {
  throw new Error('This release requires SPILLED_API_ORIGIN without other backend modes.');
}
process.env.NODE_ENV = 'production';
const { start } = await import('./server/index.ts');
const running = await start({ host: process.env.HOST || '127.0.0.1', port: Number(process.env.PORT || 3000) });
console.log('Spilled Cinema web release is running.');
const stop = () => void running.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
`.trimStart());
await cp(join(root, 'DEPLOYMENT.md'), join(output, 'README.md'));
await writeFile(join(output, 'RELEASE.json'), JSON.stringify({
	commit, createdAt: new Date().toISOString(), backend: 'compatible-api', node: '>=22.21'
}, null, 2) + '\n');
const archive = `${output}.tar.gz`;
execFileSync('tar', ['-czf', archive, '-C', output, '.']);
const sha256 = createHash('sha256').update(await readFile(archive)).digest('hex');
await writeFile(`${archive}.sha256`, `${sha256}  ${name}.tar.gz\n`);
console.log(`Release: ${archive}\nSHA-256: ${sha256}`);
