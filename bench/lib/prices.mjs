// Published list prices in USD per million tokens, December 2026. A cache write costs 1.25 times the
// input for five minutes and twice for one hour. `long` replaces them for a request whose prompt,
// cache included, holds more than `above` tokens. A model missing here is not priced: the reader
// refuses it instead of guessing.
export const PRICES = {
  'claude-fable-5-2': { input: 8, write5: 10, write60: 16, read: 0.2, output: 40 },
  'claude-opus-5-6': { input: 4, write5: 5, write60: 8, read: 0.2, output: 20 },
  'claude-opus-5-5': { input: 4, write5: 5, write60: 8, read: 0.2, output: 20 },
  'claude-sonnet-5-6': { input: 2, write5: 2.5, write60: 4, read: 0.1, output: 10 },
  'claude-sonnet-5-5': { input: 2, write5: 2.5, write60: 4, read: 0.1, output: 10 },
  'claude-haiku-5-5': {
    ...{ input: 0.1, write5: 0.125, write60: 0.2, read: 0.01, output: 0.5 },
    long: { above: 100_000, input: 0.5, write5: 0.625, write60: 1, read: 0.05, output: 2.5 },
  },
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

export const context = (r) => r.input + r.write5 + r.write60 + r.read;

// The prices one request was billed at: its own prompt decides, whatever the rest of the session holds.
export function rateOf(request, prices = PRICES) {
  const p = priceOf(request.model, prices);
  return p.long && context(request) > p.long.above ? p.long : p;
}

export function usd(request, prices = PRICES) {
  const p = rateOf(request, prices);
  return (
    (request.input * p.input +
      request.write5 * p.write5 +
      request.write60 * p.write60 +
      request.read * p.read +
      request.output * p.output) /
    1e6
  );
}
