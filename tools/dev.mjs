// npm run dev: starts the FastAPI app (python -m backend --reload) with the project's virtual environment if present.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const venv = [join(root, '.venv', 'Scripts', 'python.exe'), join(root, '.venv', 'bin', 'python')].find(existsSync);
const python = venv || (process.platform === 'win32' ? 'python' : 'python3');
if (!venv) console.log('Not: .venv bulunamadı, sistemdeki Python kullanılıyor. Kurulum için README > Kurulum.');

const child = spawn(python, ['-m', 'backend', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
child.on('error', error => { console.error(`Python başlatılamadı (${python}): ${error.message}`); process.exit(1); });
child.on('exit', code => process.exit(code ?? 1));
