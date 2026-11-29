// Bundles the TypeScript tests with esbuild, then runs them with Node's test runner.
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

const files = readdirSync('tests').filter(name => name.endsWith('.test.ts'));
rmSync('dist-test', { recursive: true, force: true });
await build({
  entryPoints: files.map(name => 'tests/' + name), outdir: 'dist-test', outExtension: { '.js': '.mjs' },
  bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'warning'
});
const run = spawnSync(process.execPath, ['--test', ...files.map(name => 'dist-test/' + name.replace(/\.ts$/, '.mjs'))], { stdio: 'inherit' });
process.exit(run.status ?? 1);
