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
export function ensure(ok: unknown, status = 400, message = 'Requête incorrecte'): asserts ok {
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
    'Texte attendu',
  );
  const s = value.trim();
  ensure(
    s.length >= min && s.length <= max,
    400,
    'Texte attendu entre ' + min + ' et ' + max + ' caractères',
  );
  return s;
}
export function slug(value: unknown) {
  const s = str(value, 48);
  ensure(/^[a-z0-9][a-z0-9._-]*$/.test(s), 400, 'Identifiant attendu en minuscules sans espace');
  return s;
}
export function ticketId(value: unknown) {
  const id = str(value).toUpperCase();
  ensure(/^R-[0-9A-F]{10}$/.test(id), 400, 'Numéro de ticket invalide');
  return id;
}
export function list(v: unknown, n = 24, size = 220) {
  ensure(Array.isArray(v) && v.length <= n, 400, 'Liste invalide ou trop longue');
  return [...new Set(v.map((x) => str(x, size)))];
}
export function pick<T extends string>(v: unknown, choices: readonly T[]): T {
  ensure(choices.includes(v as T), 400, 'Valeur attendue parmi ' + choices.join(', '));
  return v as T;
}
export function number(v: unknown, min: number, max: number) {
  ensure(
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max,
    400,
    'Nombre hors limites',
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
export const noAccess = () => new Fault(403, 'Droits insuffisants');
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
    'Chemin relatif attendu (ou fichier:ligne-fin)',
  );
  return path;
}
