import fs from 'node:fs';
import path from 'node:path';

export const good = ['`buildReport` in `src/cli/report.mjs`.', 'src/cli/report.mjs:14, buildReport()'];
export const bad = [
  'renderFields in src/cli/report.mjs.',
  'buildReport in src/cli/commands.mjs.',
  'The report does it.',
];
// Any file of the project that names the field will do, with a function that file defines.
export default (reply, project) => {
  const source = path.join(project, 'src');
  const files = fs
    .readdirSync(source, { recursive: true })
    .filter((name) => name.endsWith('.mjs') && reply.includes(path.basename(name)))
    .map((name) => fs.readFileSync(path.join(source, name), 'utf8'))
    .filter((text) => /\bneverBorrowed\b/.test(text));
  if (!files.length) return 'the reply names no file that fills neverBorrowed';
  const words = new Set(reply.match(/\w+/g));
  const defines = (text) =>
    [...text.matchAll(/\bfunction\s+(\w+)|\bconst\s+(\w+)\s*=\s*(?:\(|\w+\s*=>)/g)].some((found) =>
      words.has(found[1] ?? found[2]),
    );
  return files.some(defines) ? undefined : 'the reply names no function of that file';
};
