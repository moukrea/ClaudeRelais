// Money is counted in whole cents everywhere in the service. People read
// amounts with two decimals: 1250 cents is written "12.50".

export function formatCents(cents) {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}
