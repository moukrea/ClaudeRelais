(() => {
  'use strict';
  const one = (s, root = document) => root.querySelector(s);
  const all = (s, root = document) => [...root.querySelectorAll(s)];
  const root = document.documentElement;
  const label = (fr, en) => (root.lang === 'en' ? en : fr);
  const articles = all('article');
  const language = one('#language');
  const menu = one('#menu');
  const rail = one('#chapters');
  const media = (query) => window.matchMedia?.(query) ?? { matches: false, addEventListener() {} };
  const compact = media('(max-width: 880px)');
  const motion = media('(prefers-reduced-motion: reduce)');
  const dismiss = one('#dismiss');
  const dialog = one('#searchBox');
  const query = one('#query');
  const results = one('#results');
  const filter = one('#filterCommands');
  const player = one('[data-tour]');
  const play = one('[data-play]');
  const toast = one('#toast');
  language.value = root.dataset.language || root.lang;
  one('#theme').value = root.dataset.scheme || 'system';
  function expand(on) {
    menu.setAttribute('aria-expanded', String(on));
    root.classList.toggle('expanded', on);
    if (on) (one('[aria-current]', rail) || one('a', rail)).focus();
  }
  menu.addEventListener('click', () => expand(!root.classList.contains('expanded')));
  compact.addEventListener('change', () => expand(false));
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#menu,#chapters')) expand(false);
  });
  document.addEventListener('focusin', (e) => {
    if (root.classList.contains('expanded') && !e.target.closest('#menu,#chapters')) expand(false);
  });

  // Each visual also has a complete, readable version when scripting is disabled.
  const controls = (group) =>
    all('[data-index]', group).filter((el) => el.closest('[data-switch]') === group);
  function select(group, i) {
    controls(group).forEach((el, j) => {
      el.setAttribute('aria-pressed', String(i === j));
      if (group === player) el.classList.toggle('past', j < i);
    });
    all('[data-view]', group)
      .filter((el) => el.closest('[data-switch]') === group)
      .forEach((el) => {
        el.hidden = Number(el.dataset.view) !== i;
      });
    if (group === player) {
      one('[data-prev]').disabled = i === 0;
      one('[data-next]').firstChild.textContent =
        i === controls(group).length - 1 ? label('Revoir', 'Replay') : label('Suite', 'Next');
    }
  }
  let timer;
  const stage = () => Number(one('[aria-pressed="true"]', player).dataset.index);
  const last = () => controls(player).length - 1;
  function playing(active) {
    clearInterval(timer);
    timer = undefined;
    play.replaceChildren(one(active ? '#pause' : '#play').content.cloneNode(true));
    if (!active) return;
    if (stage() === last()) select(player, 0);
    timer = setInterval(() => {
      select(player, stage() + 1);
      if (stage() === last()) playing(false);
    }, 7200);
  }
  play.addEventListener('click', () => playing(!timer));
  one('[data-prev]').addEventListener('click', () => {
    playing(false);
    select(player, Math.max(0, stage() - 1));
  });
  one('[data-next]').addEventListener('click', () => {
    playing(false);
    select(player, (stage() + 1) % (last() + 1));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) playing(false);
  });
  motion.addEventListener('change', () => playing(false));
  for (const group of all('[data-switch]')) {
    const buttons = controls(group);
    buttons.forEach((button, i) => {
      button.addEventListener('click', () => {
        if (group === player) playing(false);
        select(group, i);
      });
      button.addEventListener('keydown', (event) => {
        const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const el = buttons[(i + step + buttons.length) % buttons.length];
        el.focus();
        el.click();
      });
    });
    select(group, 0);
  }

  let toastId;
  for (const button of all('[data-copy]'))
    button.addEventListener('click', async () => {
      const value = one('code,[data-value]', button.closest('.snippet,.term,.say,.commandRow'));
      try {
        await navigator.clipboard.writeText(value.textContent.trim());
        toast.textContent = label('Copié', 'Copied');
        button.classList.add('copied');
        setTimeout(() => button.classList.remove('copied'), 1700);
      } catch {
        const range = document.createRange();
        range.selectNodeContents(value);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        toast.textContent = label(
          'Texte sélectionné. Copie-le avec ton clavier.',
          'Text selected. Copy it using your keyboard.',
        );
      }
      clearTimeout(toastId);
      toastId = setTimeout(() => {
        toast.textContent = '';
      }, 2600);
    });

  const clean = (s) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/’/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  const match = (s, words) => words.every((w) => s.includes(w));
  const words = (s) => clean(s).split(' ').filter(Boolean);
  function filterCommands() {
    const terms = words(filter.value);
    let count = 0;
    for (const section of all('#catalog section')) {
      let any = false;
      for (const row of all('.commandRow', section)) {
        row.hidden = !match(
          clean(one('strong', row).textContent + ' ' + one('code', row).textContent),
          terms,
        );
        if (!row.hidden) {
          any = true;
          count++;
        }
      }
      section.hidden = !any;
    }
    one('#noCommand').hidden = count > 0;
  }
  filter.addEventListener('input', filterCommands);

  // Keep only chapter IDs in the URL. Search queries, including pasted ticket text, stay local.
  const index = articles.map((article) => {
    const title = article.dataset.title;
    const targets = all('h1,h2,h3,p,pre,summary,dt,dd,.commandRow,[data-index]', article).map((el) => {
      const text = el.textContent.replace(/\s+/g, ' ').trim();
      return { el, text, search: clean(text) };
    });
    return {
      article,
      title,
      targets,
      search: clean(title + ' ' + targets.map((t) => t.text).join(' ')),
    };
  });
  let focusTarget;
  function reveal(el) {
    for (let p = el; p && p.tagName !== 'ARTICLE'; p = p.parentElement) {
      if (p.tagName === 'DETAILS') p.open = true;
      if (p.hasAttribute('data-view')) select(p.closest('[data-switch]'), Number(p.dataset.view));
    }
    if (el.hasAttribute('data-index')) select(el.closest('[data-switch]'), Number(el.dataset.index));
    const target = el.closest('.snippet,.notice,.say,details,.commandRow') || el;
    target.tabIndex = target.matches('button') ? 0 : -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center' });
  }
  function updateResults() {
    results.replaceChildren();
    const terms = words(query.value);
    const options = index
      .filter((i) => match(i.search, terms))
      .map((i) => {
        const best = i.targets.find((t) => match(t.search, terms));
        const titleMatch = match(clean(i.title), terms);
        const exact = best && best.search.includes(clean(query.value));
        return { ...i, best, rank: titleMatch ? 0 : exact ? 1 : best ? 2 : 3 };
      })
      .sort((a, b) => a.rank - b.rank);
    for (const { article, title, best, rank } of options) {
      const link = document.createElement('a');
      link.href = '#' + article.id;
      const heading = document.createElement('strong');
      heading.textContent = title;
      const snippet = document.createElement('span');
      const context =
        rank === 0 ? one('.intro', article).textContent : best?.text || one('h1', article).textContent;
      const pos = terms.length ? Math.max(0, clean(context).indexOf(terms[0]) - 40) : 0;
      snippet.textContent = (pos ? '…' : '') + context.slice(pos, pos + 140);
      link.append(heading, snippet);
      link.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        focusTarget = rank > 0 ? best?.el : undefined;
        filter.value = '';
        filterCommands();
        dialog.close();
      });
      results.append(link);
    }
    one('#resultCount').textContent = String(options.length) + label(' résultat(s)', ' result(s)');
    if (!options.length)
      results.textContent = label(
        'Aucun résultat. Essaie « projet » ou « accès ».',
        'No results. Try “project” or “access”.',
      );
    results.scrollTop = 0;
  }
  function search() {
    expand(false);
    query.value = '';
    updateResults();
    dialog.showModal();
    query.focus();
  }
  for (const button of all('[data-search]')) button.addEventListener('click', search);
  dismiss.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    const rect = dialog.getBoundingClientRect();
    if (
      e.target === dialog &&
      (e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom)
    )
      dialog.close();
  });
  query.addEventListener('input', updateResults);
  document.addEventListener('keydown', (event) => {
    if (dialog.open) {
      if (event.key === 'Escape') {
        event.preventDefault();
        dialog.close();
        return;
      }
      const links = all('a', results);
      if (event.key === 'Enter' && event.target === query) {
        event.preventDefault();
        links[0]?.click();
      }
      if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        const i = links.indexOf(document.activeElement);
        const next = links[i + (event.key === 'ArrowDown' ? 1 : -1)];
        (next || query).focus();
      }
      return;
    }
    if (event.key === 'Escape' && root.classList.contains('expanded')) {
      expand(false);
      menu.focus();
    }
    if (
      (event.key === '/' && !event.target.matches('input,textarea')) ||
      ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')
    ) {
      event.preventDefault();
      search();
    }
  });

  let seenDemo = false;
  function navigate(focus = true) {
    const current = articles.find((el) => '#' + el.id === location.hash) || articles[0];
    expand(false);
    for (const el of articles) el.hidden = el !== current;
    const section = ['commands', 'demo'].includes(current.id) ? current.id : 'start';
    for (const link of all('#chapters a,#modes a')) {
      const selected = link.hash === '#' + (link.closest('#modes') ? section : current.id);
      if (selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    document.title = current.dataset.title + ' · Claude Relais';
    one('#switchLanguage').hash = current.id;
    playing(false);
    if (current.id === 'demo' && !seenDemo) {
      if (!motion.matches && !focusTarget && !document.hidden) playing(true);
      seenDemo = true;
    }
    if (focus) current.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    if (focusTarget && current.contains(focusTarget)) reveal(focusTarget);
    focusTarget = undefined;
  }
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (
      !link ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      !articles.some((a) => link.hash === '#' + a.id)
    )
      return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    navigate();
  });
  window.addEventListener('hashchange', () => navigate());
  root.dataset.enhanced = 'true';
  navigate(false);
})();
