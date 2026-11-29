// Syntax-checks every interface and tool script with `node --check`. The backend is Python (pytest).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const walk = dir => readdirSync(dir, { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : /\.m?js$/.test(e.name) ? [join(dir, e.name)] : []);
const files = [...walk('src'), ...walk('tools'), ...walk('db/tests').filter(f => f.endsWith('.mjs'))];
let failed = 0;
for (const file of files) {
  const { status, stderr } = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (status !== 0) { failed++; process.stderr.write(stderr); }
}
console.log(`${files.length} dosya kontrol edildi${failed ? `, ${failed} hatalı` : ''}.`);
process.exitCode = failed ? 1 : 0;
