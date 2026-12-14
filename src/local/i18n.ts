import { french } from './messages.fr.js';
export type Language = 'en' | 'fr';
export function systemLanguage(env: NodeJS.ProcessEnv = process.env): Language {
  const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG || '';
  return /^fr(?:$|[-_.@])/i.test(locale) ? 'fr' : 'en';
}
export function language(): Language {
  const override = process.env.RELAIS_LANG;
  return override === 'fr' || override === 'en' ? override : systemLanguage();
}
export const ui = (message: keyof typeof french): string =>
  language() === 'fr' ? french[message] : message;
export const dateLocale = () => (language() === 'fr' ? 'fr-FR' : 'en-US');

// A remote instance can be newer than the CLI. Keep unfamiliar errors intact.
// Match only the service's own messages. User-authored ticket text is never translated.
export function serviceMessage(message: string) {
  if (language() === 'en') return message;
  if (Object.hasOwn(french, message)) return ui(message as keyof typeof french);
  const length = message.match(/^Expected between (\d+) and (\d+) characters$/);
  if (length) return ui('Expected between ') + length[1] + ui(' and ') + length[2] + ui(' characters');
  for (const prefix of [
    'Choose a value from ',
    'Already tracked by ',
    'Invalid, used or expired code',
  ] as const) {
    if (message.startsWith(prefix)) {
      const rest = message.slice(prefix.length);
      return ui(prefix) + (rest && Object.hasOwn(french, rest) ? ui(rest as keyof typeof french) : rest);
    }
  }
  return message;
}

// Strip this global switch before passing the remaining arguments through to Claude.
export function selectLanguage(argv: string[]) {
  const stop = argv.indexOf('--');
  const i = argv.findIndex(
    (a, k) => (stop < 0 || k < stop) && (a === '--lang' || a.startsWith('--lang=')),
  );
  if (i < 0) return;
  const separate = argv[i] === '--lang';
  const value = separate ? argv[i + 1] : argv[i]!.slice(7);
  if (value !== 'en' && value !== 'fr' && value !== 'system')
    throw new Error(ui('Use --lang en, fr or system.'));
  argv.splice(i, separate ? 2 : 1);
  if (
    argv
      .slice(0, stop < 0 ? undefined : stop - (separate ? 2 : 1))
      .some((arg) => arg === '--lang' || arg.startsWith('--lang='))
  )
    throw new Error(ui('Use --lang en, fr or system.'));
  process.env.RELAIS_LANG = value;
}
