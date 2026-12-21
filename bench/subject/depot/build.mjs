import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const report = execFileSync(process.execPath, ['src/stock.mjs', 'example.json']);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/example.json', report);
