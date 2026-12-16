export type Scalar = string | number | null;
export type Stmt = [string, ...Scalar[]];
export type Row = Record<string, Scalar>;
export interface Store {
  all<T = Row>(query: string, ...args: Scalar[]): Promise<T[]>;
  batch(statements: Stmt[]): Promise<number[]>;
}
export async function one<T = Row>(db: Store, query: string, ...args: Scalar[]): Promise<T | undefined> {
  return (await db.all<T>(query, ...args))[0];
}
export class Fault extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function ensure(ok: unknown, status = 400, message = 'Invalid request'): asserts ok {
  if (!ok) throw new Fault(status, message);
}
export function obj(value: unknown): Record<string, unknown> {
  ensure(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}
export function str(value: unknown, max = 180, min = 1): string {
  ensure(
    typeof value === 'string' && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value),
    400,
    'Expected text',
  );
  const s = value.trim();
  ensure(
    s.length >= min && s.length <= max,
    400,
    'Expected between ' + min + ' and ' + max + ' characters',
  );
  return s;
}
/** A text kept exactly as it was written: nothing is trimmed. */
export function verbatim(value: unknown, max: number): string {
  ensure(
    typeof value === 'string' && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value),
    400,
    'Expected text',
  );
  ensure(value.length <= max, 400, 'Expected between 0 and ' + max + ' characters');
  return value;
}
export function slug(value: unknown) {
  const s = str(value, 48);
  ensure(/^[a-z0-9][a-z0-9._-]*$/.test(s), 400, 'Use a lowercase ID without spaces');
  return s;
}
export function ticketId(value: unknown) {
  const id = str(value).toUpperCase();
  ensure(/^R-[0-9A-F]{10}$/.test(id), 400, 'Invalid ticket ID');
  return id;
}
export function list(v: unknown, n = 24, size = 220) {
  ensure(Array.isArray(v) && v.length <= n, 400, 'Invalid or excessively long list');
  return [...new Set(v.map((x) => str(x, size)))];
}
export function pick<T extends string>(v: unknown, choices: readonly T[]): T {
  ensure(choices.includes(v as T), 400, 'Choose a value from ' + choices.join(', '));
  return v as T;
}
export function number(v: unknown, min: number, max: number) {
  ensure(
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max,
    400,
    'Number out of range',
  );
  return v;
}
export function codes(bytes = 32) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export async function digest(value: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
export const noAccess = () => new Fault(403, 'Insufficient permissions');
export function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}
export function pathSpec(v: unknown) {
  const path = str(v, 300);
  ensure(
    !/^(?:\/|\.|-)[/\\]/.test(path) &&
      !path.startsWith('/') &&
      !/[\\\n\r*?]/.test(path) &&
      !path.split('/').some((s) => s === '..' || s === '.' || s === '.git') &&
      !/:/.test(path.replace(/:\d+(-\d+)?$/, '')),
    400,
    'Expected a relative path (or file:line-end)',
  );
  return path;
}

/** The largest request an import may send: a long history weighs more than a ticket. */
export const IMPORT_BYTES = 4194304;
/** The largest image or sound a question may show. */
export const MEDIA_BYTES = 1048576;
const ascii = (b: Uint8Array, at: number, s: string) =>
  [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
/** The type of an attachment, read from its first bytes. A declared type is never trusted. */
export function sniff(b: Uint8Array): string | undefined {
  if (b[0] === 0x89 && ascii(b, 1, 'PNG\r\n\x1a\n')) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return 'image/gif';
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'image/webp';
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE')) return 'audio/wav';
  if (ascii(b, 0, 'OggS')) return 'audio/ogg';
  if (ascii(b, 0, 'ID3') || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0)) return 'audio/mpeg';
  return undefined;
}
