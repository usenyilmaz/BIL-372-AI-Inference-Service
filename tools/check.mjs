// Syntax-checks every script of the app and the server with `node --check`.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const walk = dir => readdirSync(dir, { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : /\.m?js$/.test(e.name) ? [join(dir, e.name)] : []);
const files = ['serve.mjs', ...walk('src'), ...walk('server'), ...walk('tools')];
let failed = 0;
for (const file of files) {
  const { status, stderr } = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (status !== 0) { failed++; process.stderr.write(stderr); }
}
console.log(`${files.length} dosya kontrol edildi${failed ? `, ${failed} hatalı` : ''}.`);
process.exitCode = failed ? 1 : 0;
