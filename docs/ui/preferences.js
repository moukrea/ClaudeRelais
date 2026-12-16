/* Resolve the system language and theme before the first paint. Explicit
   language links can be shared without changing a reader's saved preference. */
(() => {
  const root = document.documentElement;
  // The guide is one streamed document. Avoid painting unrelated chapters
  // before the router has selected the requested one. Always leave the
  // static guide available if a later script fails.
  root.dataset.loading = '';
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      delete root.dataset.loading;
    },
    { once: true },
  );
  const read = (key) => {
    try {
      return localStorage.getItem('claude-relais-guide-' + key);
    } catch {
      return null;
    }
  };
  const stored = read('language');
  const user = ['en', 'fr'].includes(stored) ? stored : 'system';
  const automatic =
    root.hasAttribute('data-auto') || new URLSearchParams(location.search).get('lang') === 'system';
  const language = automatic ? user : root.lang;
  const detect = () => (/^fr(?:[-_]|$)/i.test(navigator.language || '') ? 'fr' : 'en');
  function resolve() {
    const wanted = language === 'system' ? detect() : language;
    if (wanted !== root.lang)
      location.replace(
        root.dataset.base + wanted + '/' + (language === 'system' ? '?lang=system' : '') + location.hash,
      );
  }
  root.dataset.language = language;
  resolve();
  window.addEventListener('languagechange', resolve);
  const raw = read('theme');
  root.dataset.scheme = ['dark', 'light'].includes(raw) ? raw : 'system';
  const light = window.matchMedia?.('(prefers-color-scheme: light)');
  function theme() {
    root.dataset.theme =
      root.dataset.scheme === 'system' ? (light?.matches ? 'light' : 'dark') : root.dataset.scheme;
  }
  theme();
  light?.addEventListener?.('change', theme);
  document.addEventListener('change', (event) => {
    const target = event.target;
    if (target.id !== 'theme' && target.id !== 'language') return;
    try {
      localStorage.setItem('claude-relais-guide-' + target.id, target.value);
    } catch {
      /* A private browser can still switch themes and languages. */
    }
    if (target.id === 'theme') {
      root.dataset.scheme = target.value;
      theme();
    } else {
      const path = target.value === 'system' ? '' : target.value + '/';
      location.assign(root.dataset.base + path + location.hash);
    }
  });
})();
