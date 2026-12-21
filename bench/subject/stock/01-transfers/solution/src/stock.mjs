import { readFileSync } from 'node:fs';

const [file, ...args] = process.argv.slice(2);
if (!file || args.length) {
  console.error('Invalid options');
  process.exit(2);
}
const journal = JSON.parse(readFileSync(file, 'utf8'));
const bins = new Map();

function post(sku, bin, delta) {
  const key = JSON.stringify([sku, bin]);
  const quantity = (bins.get(key)?.quantity ?? 0) + delta;
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw Error();
  if (quantity) bins.set(key, { sku, bin, quantity });
  else bins.delete(key);
}

for (const [index, item] of journal.entries()) {
  try {
    const { sku, bin, delta, from, to, quantity } = item;
    const valid = (value) => typeof value === 'string' && value.length > 0;
    if (!valid(sku)) throw Error();
    if ('from' in item || 'to' in item || 'quantity' in item) {
      if ('bin' in item || 'delta' in item || !valid(from) || !valid(to) || from === to) throw Error();
      if (!Number.isSafeInteger(quantity) || quantity <= 0) throw Error();
      post(sku, from, -quantity);
      post(sku, to, quantity);
    } else {
      if (!valid(bin) || !Number.isSafeInteger(delta) || !delta) throw Error();
      post(sku, bin, delta);
    }
  } catch {
    console.error('Invalid movement ' + (index + 1));
    process.exit(1);
  }
}
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const rows = [...bins.values()].sort((a, b) => compare(a.sku, b.sku) || compare(a.bin, b.bin));
console.log(JSON.stringify(rows));
