// List prices in USD per million tokens. A model missing here is not priced:
// the reader refuses it instead of guessing.
export const PRICES = {
  'claude-opus-5-5': { input: 4, write5: 5, write60: 8, read: 0.2, output: 20 },
};

// A dated or suffixed id ("claude-opus-5-5-20261101", "claude-opus-5-5[1m]")
// is priced as the model it names.
export function priceOf(model, prices = PRICES) {
  const id = String(model ?? '');
  const known = Object.keys(prices)
    .filter((name) => id === name || id.startsWith(name + '-') || id.startsWith(name + '['))
    .sort((a, b) => b.length - a.length)[0];
  if (!known) throw new Error(`No list price for model "${id}": add it to bench/lib/prices.mjs`);
  return prices[known];
}

export function usd(request, prices = PRICES) {
  const p = priceOf(request.model, prices);
  return (
    (request.input * p.input +
      request.write5 * p.write5 +
      request.write60 * p.write60 +
      request.read * p.read +
      request.output * p.output) /
    1e6
  );
}
