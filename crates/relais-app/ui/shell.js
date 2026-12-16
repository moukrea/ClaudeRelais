// Claude Relais draws its own window, like Claude Bascule and Claude
// Passerelle. This script adds the window buttons, the update button and the
// About block to the dashboard the window shows, whatever version served it,
// and draws the app's own pages. It runs in a script world of its own: the
// page's scripts cannot reach the window through it.
(() => {
  const bridge = window.webkit?.messageHandlers?.relaisApp;
  if (!bridge || window.top !== window) return;
  const send = (message) => bridge.postMessage(message);
  const own = location.protocol === 'relais-app:';
  const html = document.documentElement;
  html.classList.add('relais-app');

  let host = { update: null, checks: 0, hourly: true, focused: true, screen: 'opening', profiles: [] };
  let drawn = false;
  // A check asked from the update dialog or from Settings, until its answer.
  let waiting = '';
  let asked = 0;
  // What the update dialog shows: checking, none, error, offer or installing.
  let stage = '';
  // The install was asked and the app has not said yet that it started.
  let starting = false;
  let box;
  let signIn = false;
  let reported = '';

  const t = (en, fr) => (html.lang === 'fr' ? fr : en);
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === false || value == null) continue;
      if (key === 'text') node.textContent = value;
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.flat().filter((child) => child != null && child !== false));
    return node;
  }
  function icon(path, size = 17, grid = 24, width = 1.8) {
    const holder = document.createElement('template');
    holder.innerHTML = `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 ${grid} ${grid}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
    return holder.content.firstChild;
  }
  const glyphs = {
    download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    refresh: 'M20 5v6h-6m6 0a8 8 0 1 0-1.6 6',
    close: 'M5 5l14 14m0-14L5 19',
    check: 'M5 12l5 5L20 6',
    point: 'M21 11a9 8 0 0 1-9 8H5l-3 2 1.5-6A9 8 0 1 1 21 11ZM12 7v4m0 3v.1',
    layers: 'M12 3 2 8l10 5 10-5-10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  };
  const brand = () =>
    el(
      'div',
      { class: 'brand' },
      el('span', { class: 'mark' }, el('span')),
      el('span', { text: 'Claude Relais' }),
    );
  const where = (profile) => (profile.local ? t('On this device', 'Sur ce poste') : profile.where);
  const mark = () => el('span', { class: 'mark big', 'aria-hidden': 'true' }, el('span'));
  const action = (kind, label, look, glyph) =>
    el(
      'button',
      { type: 'button', class: look, 'data-relais': kind },
      glyph && icon(glyphs[glyph], 16),
      label,
    );

  // ---------- the window ----------
  function controls(extra = '') {
    const button = (look, kind, label, path) =>
      el(
        'button',
        { class: look, type: 'button', 'aria-label': label, 'data-tip': label, 'data-relais': kind },
        icon(path, 10, 12, 1.7),
      );
    return el(
      'div',
      { class: 'wc ' + extra },
      button('n', 'min', t('Minimize', 'Réduire'), 'M3.2 6h5.6'),
      button('x', 'max', t('Maximize', 'Agrandir'), 'M6 3.2v5.6M3.2 6h5.6'),
      button('c', 'close', t('Close', 'Fermer'), 'M3.6 3.6l4.8 4.8M8.4 3.6 3.6 8.4'),
    );
  }
  function edge(x, y) {
    const near = (value, max, size) => (value < size ? -1 : value >= max - size ? 1 : 0);
    const cornerX = near(x, innerWidth, 12),
      cornerY = near(y, innerHeight, 12);
    if (cornerX && cornerY) return (cornerY < 0 ? 'North' : 'South') + (cornerX < 0 ? 'West' : 'East');
    const sideY = near(y, innerHeight, 5),
      sideX = near(x, innerWidth, 5);
    return sideY ? (sideY < 0 ? 'North' : 'South') : sideX ? (sideX < 0 ? 'West' : 'East') : '';
  }
  document.addEventListener(
    'mousedown',
    (e) => {
      if (e.button !== 0) return;
      const side = host.maximized ? '' : edge(e.clientX, e.clientY);
      if (side) {
        e.preventDefault();
        e.stopPropagation();
        return send('resize:' + side);
      }
      const target = e.target instanceof Element ? e.target : null;
      const bar = target?.closest('#root > header.bar, .relais-float');
      if (!bar || target.closest('button, a, input, select, label, nav, [data-picker]')) return;
      e.preventDefault();
      send(e.detail === 2 ? 'max' : 'drag');
    },
    true,
  );

  // ---------- updates ----------
  const update = () => host.update || {};
  function pill() {
    const slot = document.getElementById('relais-upd');
    if (!slot) return;
    const up = update();
    slot.hidden = !up.available;
    slot.replaceChildren(
      ...(up.available
        ? [
            el(
              'button',
              {
                class: 'upd-pill',
                type: 'button',
                'data-relais': 'update',
                'data-tip': t(
                  `Version ${up.latest} is available`,
                  `La version ${up.latest} est disponible`,
                ),
              },
              icon(glyphs.download, 15, 24, 2.2),
              el('span', { text: t('Update', 'Mise à jour') }),
            ),
          ]
        : []),
    );
  }
  function notes(markdown) {
    const view = el('div', { class: 'notes' });
    const sections = {
      New: t('New', 'Ajouts'),
      Fixes: t('Fixes', 'Corrections'),
      Faster: t('Faster', 'Plus rapide'),
      'Breaking changes': t('Breaking changes', 'Changements incompatibles'),
      'Other changes': t('Other changes', 'Autres changements'),
    };
    let list = null;
    for (const raw of String(markdown || '').split(/\r?\n/)) {
      const line = raw
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim();
      if (!line || /^Install or update/.test(line)) {
        if (!line) list = null;
        continue;
      }
      if (/^#\s/.test(line)) {
        list = null;
        view.append(el('div', { class: 'notes-ver', text: line.replace(/^#\s*/, '') }));
      } else if (/^#{2,6}\s/.test(line)) {
        list = null;
        const title = line.replace(/^#+\s*/, '');
        view.append(el('h5', { text: sections[title] ?? title }));
      } else if (/^[-*]\s/.test(line)) {
        if (!list) view.append((list = el('ul')));
        list.append(el('li', { text: line.slice(2) }));
      } else {
        list = null;
        view.append(el('p', { text: line }));
      }
    }
    return view;
  }
  const hero = (title, text) =>
    el(
      'div',
      { class: 'upd-hero' },
      mark(),
      el(
        'div',
        { class: 'upd-hero-t' },
        el('div', { class: 'upd-v', text: title }),
        el('div', { class: 'muted', text }),
      ),
    );
  function dialog() {
    if (!stage) return box?.open && box.close();
    if (!box) {
      box = el('dialog', { id: 'relais-dialog', 'aria-labelledby': 'relais-dialog-title' });
      document.body.append(box);
      box.addEventListener('cancel', (e) => stage === 'installing' && e.preventDefault());
      box.addEventListener('close', () => (stage = stage === 'installing' ? stage : ''));
      box.addEventListener('click', (e) => {
        const { left, right, top, bottom } = box.getBoundingClientRect();
        const outside = e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom;
        if (e.target === box && outside && stage !== 'installing') box.close();
      });
    }
    const up = update();
    const close = [action('later', t('Close', 'Fermer'), 'primary')];
    const offer = [
      action('later', t('Later', 'Plus tard'), 'secondary'),
      action('install', t('Update and restart', 'Mettre à jour et redémarrer'), 'primary', 'download'),
    ];
    const available = t('Update available', 'Mise à jour disponible');
    const [title, body, actions] = {
      checking: () => [
        available,
        [
          el(
            'div',
            { class: 'relais-wait' },
            el('span', { class: 'relais-spinner' }),
            t('Looking for the latest version…', 'Recherche de la dernière version…'),
          ),
        ],
        [],
      ],
      none: () => [
        t('Up to date', 'À jour'),
        [
          el('p', {
            text: t(
              `You already have the latest version (${up.current}).`,
              `Vous avez déjà la dernière version (${up.current}).`,
            ),
          }),
        ],
        close,
      ],
      error: () => [
        t('Updates', 'Mises à jour'),
        [el('p', { text: t(`Could not check: ${up.error}`, `Vérification impossible : ${up.error}`) })],
        close,
      ],
      offer: () => [
        available,
        [
          hero(
            `Claude Relais ${up.latest}`,
            host.failed
              ? t(
                  'The update did not finish. Try again, or run the install command.',
                  "La mise à jour n'a pas abouti. Réessayez, ou relancez la commande d'installation.",
                )
              : t(
                  `You have version ${up.current}. The update installs in the background and Claude Relais restarts on its own.`,
                  `Vous avez la version ${up.current}. La mise à jour s'installe en arrière-plan et Claude Relais redémarre tout seul.`,
                ),
          ),
          host.failed
            ? el('p', { class: 'relais-small', text: host.failed })
            : up.notes &&
              el(
                'div',
                { class: 'upd-notes' },
                el('div', { class: 'upd-h', text: t("What's new", 'Nouveautés') }),
                notes(up.notes),
              ),
        ],
        offer,
      ],
      installing: () => [
        t('Updating', 'Mise à jour en cours'),
        [
          hero(
            t(`Installing Claude Relais ${up.latest}…`, `Installation de Claude Relais ${up.latest}…`),
            t(
              'The window closes and opens again on its own.',
              'La fenêtre va se fermer puis se rouvrir toute seule.',
            ),
          ),
          el(
            'div',
            {
              class: 'relais-progress',
              role: 'progressbar',
              'aria-label': t('Updating', 'Mise à jour en cours'),
            },
            el('span'),
          ),
        ],
        [],
      ],
    }[stage]();
    box.replaceChildren(
      el(
        'header',
        { class: 'dialogbar' },
        el('h2', { id: 'relais-dialog-title', text: title }),
        stage !== 'installing' &&
          el(
            'button',
            {
              type: 'button',
              class: 'icon',
              'aria-label': t('Close', 'Fermer'),
              'data-relais': 'later',
            },
            icon(glyphs.close, 18),
          ),
      ),
      el('div', { class: 'relais-body' }, body),
      el('div', { class: 'relais-foot' }, actions),
    );
    if (!box.open) box.showModal();
  }
  // What the app knew may be an hour old: look again before offering.
  function look(from) {
    waiting = from;
    asked = host.checks;
    if (from === 'dialog') {
      stage = 'checking';
      dialog();
    } else about();
    send('check');
  }

  // ---------- About, at the end of Settings ----------
  function about() {
    const body = document.querySelector('#settings .settings-body');
    if (!body) return;
    const up = update();
    const time = up.checkedAt
      ? new Date(up.checkedAt).toLocaleTimeString(t('en-US', 'fr-FR'), {
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    const status = up.available
      ? t(`Version ${up.latest} available`, `Version ${up.latest} disponible`)
      : up.error
        ? t(`Could not check: ${up.error}`, `Vérification impossible : ${up.error}`)
        : time && t('Up to date', 'À jour');
    const check = action('check', t('Check now', 'Vérifier maintenant'), 'secondary', 'refresh');
    check.disabled = waiting === 'about';
    const block = el(
      'section',
      { id: 'relais-about' },
      el(
        'div',
        { class: 'about' },
        mark(),
        el(
          'div',
          {},
          el('div', { class: 'about-name', text: 'Claude Relais' }),
          el('div', { class: 'muted', text: 'Version ' + (host.version || '?') }),
          !host.demo &&
            el('div', {
              class: 'about-st' + (up.available ? ' fresh' : up.error ? ' failed' : ''),
              text: [status, time && t(`Checked at ${time}`, `Vérifié à ${time}`)]
                .filter(Boolean)
                .join(' · '),
            }),
        ),
        !host.demo &&
          el(
            'div',
            { class: 'about-act' },
            up.available
              ? action(
                  'update',
                  t('Update and restart', 'Mettre à jour et redémarrer'),
                  'primary',
                  'download',
                )
              : check,
          ),
      ),
      !host.demo &&
        el(
          'div',
          { class: 'relais-setting' },
          el(
            'div',
            {},
            el('strong', { text: t('Look for updates', 'Rechercher les mises à jour') }),
            el('small', {
              text: t(
                'Checks GitHub for a new version every hour, and when the window opens.',
                "Vérifie sur GitHub toutes les heures, et à l'ouverture de la fenêtre, si une nouvelle version existe.",
              ),
            }),
          ),
          el(
            'label',
            { class: 'relais-toggle' },
            el('input', {
              type: 'checkbox',
              'data-relais': 'hourly',
              checked: !!host.hourly,
              'aria-label': t('Look for updates', 'Rechercher les mises à jour'),
            }),
            el('span'),
          ),
        ),
      host.profile &&
        el(
          'div',
          { class: 'relais-setting' },
          el(
            'div',
            {},
            el('strong', { text: t('Profile', 'Profil') }),
            el('small', { text: host.profile + ' · ' + where(host) }),
          ),
          host.switchable && action('profiles', t('Change', 'Changer'), 'secondary'),
        ),
      el(
        'p',
        { class: 'relais-small' },
        el('a', {
          href: 'https://github.com/moukrea/ClaudeRelais',
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t('Source code', 'Code source'),
        }),
        !host.demo && ' · ',
        !host.demo &&
          el('button', {
            type: 'button',
            class: 'relais-link',
            'data-relais': 'browser',
            text: t('Open in the browser', 'Ouvrir dans le navigateur'),
          }),
      ),
    );
    const old = document.getElementById('relais-about');
    if (old) old.replaceWith(block);
    else body.append(block);
  }

  // ---------- the app's own pages ----------
  function dress() {
    const chosen = { ...Object.fromEntries(new URLSearchParams(location.hash.slice(1))), ...host.prefs };
    const light = window.matchMedia?.('(prefers-color-scheme: light)').matches;
    html.dataset.theme =
      chosen.theme === 'dark' || (chosen.theme !== 'light' && !light) ? 'dark' : 'light';
    html.dataset.accent = chosen.accent || 'coral';
    html.lang = ['fr', 'en'].includes(chosen.lang)
      ? chosen.lang
      : /^fr(?:$|[-_])/i.test(navigator.language ?? '')
        ? 'fr'
        : 'en';
  }
  function standby(root) {
    const tile = (glyph) => el('span', { class: 'tile-icon' }, icon(glyphs[glyph], 24));
    const screens = {
      opening: () =>
        el(
          'div',
          { class: 'relais-boot', role: 'status' },
          el('span', { class: 'relais-spinner' }),
          t('Opening the dashboard…', 'Ouverture du tableau…'),
        ),
      error: () =>
        el(
          'div',
          { class: 'card' },
          tile('point'),
          el('h1', { text: t('The dashboard did not open', "Le tableau ne s'est pas ouvert") }),
          el('p', { text: host.reason || '' }),
          el(
            'div',
            { class: 'relais-foot' },
            action('retry', t('Try again', 'Réessayer'), 'primary', 'refresh'),
            host.switchable && action('profiles', t('Change profile', 'Changer de profil'), 'secondary'),
          ),
        ),
      profiles: () =>
        el(
          'div',
          { class: 'card' },
          tile('layers'),
          el('h1', { text: t('Choose a profile', 'Choisir un profil') }),
          el('p', {
            text: t(
              'A profile is a local store on this device or a team server.',
              'Un profil est un stockage local sur ce poste ou un serveur d’équipe.',
            ),
          }),
          el(
            'div',
            { class: 'relais-profiles' },
            (host.profiles || []).map((profile) =>
              el(
                'button',
                {
                  type: 'button',
                  'data-relais': 'profile',
                  'data-name': profile.name,
                  'aria-current': profile.current && 'true',
                },
                el('strong', { text: profile.name }),
                el('small', { text: where(profile) }),
                profile.current && icon(glyphs.check, 18),
              ),
            ),
          ),
          host.back &&
            el('div', { class: 'relais-foot' }, action('back', t('Back', 'Retour'), 'secondary')),
        ),
    };
    document.title = 'Claude Relais';
    root.replaceChildren(
      el(
        'header',
        { class: 'bar relais-bar' },
        brand(),
        el('div', { class: 'bar-end' }, el('span', { id: 'relais-upd', hidden: true })),
        controls(),
      ),
      el('main', { class: 'relais-standby' }, (screens[host.screen] ?? screens.opening)()),
    );
    root.setAttribute('aria-busy', String(host.screen === 'opening'));
    pill();
  }

  // ---------- the dashboard ----------
  // Its top bar becomes the title bar, each time the page redraws it.
  function place() {
    const root = document.getElementById('root');
    if (!root || own) return;
    let bar = root.querySelector(':scope > header.bar');
    if (!bar) {
      bar = el('header', { class: 'bar relais-bar' }, brand(), el('div', { class: 'bar-end' }));
      root.prepend(bar);
    }
    if (!bar.querySelector('.wc')) bar.append(controls());
    if (!bar.querySelector('#relais-upd')) {
      const slot = el('span', { id: 'relais-upd', hidden: true });
      const end = bar.querySelector('.bar-end');
      if (end) end.prepend(slot);
      else bar.insertBefore(slot, bar.querySelector(':scope > .icon, .wc'));
    }
    pill();
    // The page shows its sign-in form when the session ends: the app signs in again.
    const form = !!document.getElementById('login');
    if (form && !signIn) send('sign-in');
    signIn = form;
    keep();
  }
  // Only the area under the bar scrolls here, and the page replaces it on
  // every refresh: put it back where the reader was, as a browser tab would.
  let scrollTop = 0,
    scrollKey = '',
    hold = 0;
  document.addEventListener(
    'scroll',
    (e) => {
      if (e.target instanceof Element && e.target.matches('#root > main') && performance.now() > hold)
        scrollTop = e.target.scrollTop;
    },
    true,
  );
  function keep() {
    const area = document.querySelector('#root > main');
    if (!area) return;
    const params = new URLSearchParams(location.search);
    params.delete('ticket');
    const key = location.pathname + '?' + params;
    if (key !== scrollKey) scrollTop = 0;
    scrollKey = key;
    hold = performance.now() + 300;
    if (area.scrollTop !== scrollTop) area.scrollTop = scrollTop;
  }
  function report() {
    if (own) return;
    const read = (key, fallback) => {
      try {
        return localStorage.getItem('relais.' + key) || fallback;
      } catch {
        return fallback;
      }
    };
    const next = JSON.stringify({
      theme: read('theme', 'system'),
      accent: read('accent', 'coral'),
      lang: read('lang', 'system'),
    });
    if (next !== reported) send('prefs:' + (reported = next));
  }

  function draw() {
    html.classList.toggle('relais-square', !!host.square);
    html.classList.toggle('relais-fixed', !!host.maximized);
    html.classList.toggle('relais-unfocused', !host.focused);
    if (!drawn) return;
    const root = document.getElementById('root');
    if (own) {
      dress();
      if (root) standby(root);
    } else place();
    about();
    if (stage) dialog();
  }
  // The app pushes what it knows: the window, the profile and the last check.
  window.relaisHost = (next) => {
    host = next;
    if (waiting && host.checks > asked) {
      const from = waiting;
      waiting = '';
      if (from === 'dialog' && stage === 'checking')
        stage = update().available ? 'offer' : update().error ? 'error' : 'none';
    }
    if (host.installing) {
      stage = 'installing';
      starting = false;
    } else if (stage === 'installing' && !starting)
      stage = host.failed && update().available ? 'offer' : '';
    draw();
    if (!stage) dialog();
  };

  document.addEventListener('click', (e) => {
    const button = e.target instanceof Element ? e.target.closest('[data-relais]') : null;
    if (!button || button.matches('input')) return;
    const kind = button.dataset.relais;
    if (['min', 'max', 'close', 'profiles', 'browser', 'retry', 'back'].includes(kind)) send(kind);
    else if (kind === 'profile') send('profile:' + button.dataset.name);
    else if (kind === 'update') look('dialog');
    else if (kind === 'check') look('about');
    else if (kind === 'later') box?.close();
    else if (kind === 'install') {
      stage = 'installing';
      starting = true;
      dialog();
      send('install');
    }
  });
  document.addEventListener('change', (e) => {
    const input = e.target;
    if (input instanceof HTMLInputElement && input.dataset.relais === 'hourly')
      send('hourly:' + (input.checked ? 1 : 0));
    else setTimeout(report);
  });

  function boot() {
    const root = document.getElementById('root');
    if (!root && !own) {
      // Not a dashboard: leave the page as it is, with the window buttons on it.
      html.classList.replace('relais-app', 'relais-plain');
      document.body.append(controls('relais-float'));
    }
    document.body.append(
      el(
        'div',
        { class: 'relais-rz', 'aria-hidden': 'true' },
        ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].map((side) => el('span', { class: side })),
      ),
    );
    drawn = true;
    if (root && !own) {
      new MutationObserver(place).observe(root, { childList: true });
      // A list that has just loaded gives the page its full height back.
      new MutationObserver(keep).observe(root, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-busy'],
      });
      const settings = document.getElementById('settings');
      if (settings) new MutationObserver(about).observe(settings, { childList: true });
      report();
    }
    draw();
    send('ready');
  }
  if (own) dress();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
