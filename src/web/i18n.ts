import {
  proofLabels,
  stateLabelsFr,
  roleLabelsFr,
  proofLabelsFr,
  reasonLabelsFr,
  stateLabels,
  roleLabels,
  reasonLabels,
  type Proof,
  type State,
  type Role,
  type Reason,
} from '../core/types.js';

export const accents = [
  'coral',
  'amber',
  'rose',
  'violet',
  'blue',
  'teal',
  'emerald',
  'graphite',
] as const;
const themes = ['system', 'light', 'dark'] as const;
const languages = ['system', 'en', 'fr'] as const;

function preference<T extends string>(key: string, choices: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem('relais.' + key);
    return choices.find((v) => v === value) ?? fallback;
  } catch {
    return fallback;
  }
}
export const prefs = {
  lang: preference('lang', languages, 'system'),
  theme: preference('theme', themes, 'system'),
  accent: preference('accent', accents, 'coral'),
};
// CLI overrides apply to this tab only. The login fragment is removed on startup.
const requestedLanguage = new URLSearchParams(location.hash.slice(1)).get('lang');
if (requestedLanguage === 'fr' || requestedLanguage === 'en' || requestedLanguage === 'system')
  prefs.lang = requestedLanguage;
export const language = () =>
  prefs.lang !== 'system' ? prefs.lang : /^fr(?:$|[-_])/i.test(navigator.language ?? '') ? 'fr' : 'en';
// An unsupported query never matches. Only an explicit light preference opts out of dark.
const light = window.matchMedia?.('(prefers-color-scheme: light)');
function apply() {
  const root = document.documentElement;
  root.lang = language();
  const night = prefs.theme === 'dark' || (prefs.theme === 'system' && !light?.matches);
  root.dataset.theme = night ? 'dark' : 'light';
  root.dataset.accent = prefs.accent;
  document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content = night
    ? '#0f0f10'
    : '#f1f1ef';
}
apply();
light?.addEventListener?.('change', apply);
window.addEventListener('languagechange', apply);
export function choose(key: string, value: string) {
  function valid<T extends string>(v: string, list: readonly T[]): v is T {
    return list.some((x) => x === v);
  }
  if (key === 'lang' && valid(value, languages)) prefs.lang = value;
  else if (key === 'theme' && valid(value, themes)) prefs.theme = value;
  else if (key === 'accent' && valid(value, accents)) prefs.accent = value;
  else return;
  // Only UI choices belong in local storage, never credentials or ticket data.
  try {
    localStorage.setItem('relais.' + key, value);
  } catch {
    /* Private window. */
  }
  apply();
}

export const tr = (fr: string, en: string) => (language() === 'fr' ? fr : en);
const locale = () => tr('fr-FR', 'en-US');
export const num = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 2 });
export const money = (usd: number) =>
  usd > 0 && usd < 0.0001
    ? tr('&lt; 0,0001 $', '&lt; $0.0001')
    : usd.toLocaleString(locale(), {
        style: 'currency',
        currency: 'USD',
        currencyDisplay: 'narrowSymbol',
        maximumFractionDigits: 4,
      });
export const date = (n: number) =>
  new Date(n).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
export function ago(n: number) {
  const elapsed = Math.max(0, Date.now() - n) / 60000;
  if (elapsed < 1) return tr('À l’instant', 'Just now');
  if (elapsed < 1440) {
    const part = Math.floor(elapsed < 60 ? elapsed : elapsed / 60);
    return elapsed < 60
      ? tr('Il y a ' + part + ' min', part + ' min ago')
      : tr('Il y a ' + part + ' h', part + ' h ago');
  }
  return new Date(n).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
}
export function qty(n: number, fr: string, en = fr, englishPlural = en + 's') {
  return num(n) + ' ' + tr(fr + (n > 1 ? 's' : ''), n === 1 ? en : englishPlural);
}

export const stateName = (s: State) => tr(stateLabelsFr[s], stateLabels[s]);
export const roleName = (r: Role) => tr(roleLabelsFr[r], roleLabels[r]);
export const proofName = (p: Proof) => tr(proofLabelsFr[p], proofLabels[p]);
export const reasonName = (r: Reason) => tr(reasonLabelsFr[r], reasonLabels[r]);
export const routeName = (route: string) =>
  route === 'express' ? 'Express' : tr('Confié', 'Delegated');
export const messages = {
  loading: () => tr('Chargement…', 'Loading…'),
  expired: () => tr('Connexion expirée. Générez un nouveau code.', 'Session expired. Get a new code.'),
  denied: () => tr('Code invalide ou expiré.', 'Invalid or expired code.'),
  missing: () => tr('Ticket introuvable ou inaccessible.', 'Ticket not found or unavailable.'),
  offline: () => tr('Impossible de contacter le serveur.', 'Cannot reach the server.'),
  close: () => tr('Fermer', 'Close'),
  settings: () => tr('Réglages', 'Settings'),
  projects: () => tr('Projets', 'Projects'),
  inbox: () => tr('À traiter', 'Inbox'),
  usage: () => tr('Consommation', 'Usage'),
  spaces: () => tr('Tous les espaces', 'All spaces'),
  readOnly: () => tr('Lecture seule', 'Read only'),
};
