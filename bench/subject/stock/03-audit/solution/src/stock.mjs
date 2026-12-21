import { readFileSync } from 'node:fs';

const [file, ...args] = process.argv.slice(2);
function invalid() {
  console.error('Invalid options');
  process.exit(2);
}
if (!file || file.startsWith('--')) invalid();
let audit = false;
let through;
while (args.length) {
  const name = args.shift();
  if (name === '--audit' && !audit) audit = true;
  else if (name === '--through' && through === undefined && /^\d+$/.test(args[0])) {
    through = Number(args.shift());
    if (!Number.isSafeInteger(through)) invalid();
  } else invalid();
}
const journal = JSON.parse(readFileSync(file, 'utf8'));
const bins = new Map();
const totals = new Map();

function post(sku, bin, delta) {
  const key = JSON.stringify([sku, bin]);
  const quantity = (bins.get(key)?.quantity ?? 0) + delta;
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw Error();
  if (quantity) bins.set(key, { sku, bin, quantity });
  else bins.delete(key);
}

for (const [index, item] of journal.slice(0, through).entries()) {
  try {
    const { sku, bin, delta, from, to, quantity } = item;
    const valid = (value) => typeof value === 'string' && value.length > 0;
    if (!valid(sku)) throw Error();
    const row = totals.get(sku) ?? { sku, received: 0, issued: 0, moved: 0, onHand: 0 };
    totals.set(sku, row);
    if ('from' in item || 'to' in item || 'quantity' in item) {
      if ('bin' in item || 'delta' in item || !valid(from) || !valid(to) || from === to) throw Error();
      if (!Number.isSafeInteger(quantity) || quantity <= 0) throw Error();
      post(sku, from, -quantity);
      post(sku, to, quantity);
      row.moved += quantity;
    } else {
      if (!valid(bin) || !Number.isSafeInteger(delta) || !delta) throw Error();
      post(sku, bin, delta);
      if (delta > 0) row.received += delta;
      else row.issued -= delta;
      row.onHand += delta;
    }
  } catch {
    console.error('Invalid movement ' + (index + 1));
    process.exit(1);
  }
}
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const rows = [...bins.values()].sort((a, b) => compare(a.sku, b.sku) || compare(a.bin, b.bin));
console.log(JSON.stringify(audit ? [...totals.values()].sort((a, b) => compare(a.sku, b.sku)) : rows));
