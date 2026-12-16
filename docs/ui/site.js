(() => {
  'use strict';
  const syncControls = () => document.dispatchEvent(new Event('relais:paint'));
  const one = (s, root = document) => root.querySelector(s);
  const all = (s, root = document) => [...root.querySelectorAll(s)];
  const root = document.documentElement;
  const label = (fr, en) => (root.lang === 'en' ? en : fr);
  const articles = all('article');
  const language = one('#language');
  const menu = one('#menu');
  const rail = one('#chapters');
  const media = (query) => window.matchMedia?.(query) ?? { matches: false, addEventListener() {} };
  const compact = media('(max-width: 880px), screen and (max-width: 1100px) and (max-height:600px)');
  const dismiss = one('#dismiss');
  const dialog = one('#searchBox');
  const query = one('#query');
  const results = one('#results');
  const filter = one('#filterCommands');
  const toast = one('#toast');
  language.value = root.dataset.language || root.lang;
  one('#theme').value = root.dataset.scheme || 'system';
  function expand(on) {
    menu.setAttribute('aria-expanded', String(on));
    root.classList.toggle('expanded', on);
    if (on) syncControls();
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
    });
    all('[data-view]', group)
      .filter((el) => el.closest('[data-switch]') === group)
      .forEach((el) => {
        el.hidden = Number(el.dataset.view) !== i;
      });
    if (root.dataset.enhanced) syncControls();
    if (root.dataset.enhanced) group.dispatchEvent(new CustomEvent('relais:switch', { bubbles: true }));
  }
  for (const group of all('[data-switch]')) {
    const buttons = controls(group);
    buttons.forEach((button, i) => {
      button.addEventListener('click', () => {
        select(group, i);
        const anchor = one('[data-view]:not([hidden]) [data-guide-anchor]', group);
        if (anchor) {
          history.replaceState(null, '', '#' + anchor.id);
          one('#switchLanguage').hash = anchor.id;
        }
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
      const value = one('code,[data-value]', button.closest('.snippet,.say,.commandRow'));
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

  // Only public anchors go into the URL. Queries, including pasted ticket text, stay local.
  function searchAnchor(article, el) {
    if (!el) return article.id;
    const panel = el.hasAttribute('data-index')
      ? one(`[data-view="${el.dataset.index}"]`, el.closest('[data-switch]'))
      : el.closest('[data-view]');
    if (panel) return one('[data-guide-anchor]', panel)?.id ?? article.id;
    const marker = el.closest('[data-guide-anchor]');
    if (marker) return marker.id;
    return article.id;
  }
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
    if (el.closest('.reel')) el = el.closest('.reel');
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
      link.href = '#' + searchAnchor(article, rank > 0 ? best?.el : undefined);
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

  const destinations = new Map(all('article,[data-guide-anchor]').map((el) => ['#' + el.id, el]));
  // Both entry points show the same film, beginning at different chapters.
  // Move the existing player so there is only one clock and one focus order.
  const feature = one('.feature');
  const stepLinks = new Map(
    all('[data-feature-target]').map((marker) => [marker.dataset.featureTarget, marker]),
  );
  function showArticle(target, continuing = false) {
    const current = target.closest('article');
    current.toggleAttribute('data-continuing', continuing);
    expand(false);
    for (const el of articles) el.hidden = el !== current;
    const cinema = one('[data-cinema]', current);
    if (cinema) {
      feature.dataset.opening = target.dataset.featureTarget || cinema.dataset.cinema;
      if (feature.parentNode !== cinema) cinema.append(feature);
    }
    const panel = target.closest('[data-view]');
    if (panel) select(panel.closest('[data-switch]'), Number(panel.dataset.view));
    const section =
      current.id === 'solo' ? 'demo' : ['commands', 'demo'].includes(current.id) ? current.id : 'start';
    for (const link of all('#chapters a,#modes a')) {
      const selected = link.hash === '#' + (link.closest('#modes') ? section : current.id);
      if (selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    document.title = current.dataset.title + ' · Claude Relais';
    one('#switchLanguage').hash = target.id;
    return current;
  }
  // An intentional step is a shareable position, including after a language
  // switch. Replace the fragment without scrolling or restarting the player.
  // Never write history just because the animation has run or stopped.
  let pendingStep;
  feature.addEventListener('relais:step', () => {
    const target = stepLinks.get(feature.dataset.phase);
    if (!target) return;
    if (target.closest('article') !== feature.closest('article')) {
      const focused = document.activeElement;
      const keepFocus = feature.contains(focused);
      showArticle(target, true);
      if (keepFocus && !focused.disabled) focused.focus({ preventScroll: true });
      syncControls();
    } else {
      one('#switchLanguage').hash = target.id;
    }
    cancelAnimationFrame(pendingStep);
    pendingStep = requestAnimationFrame(() => {
      if (location.hash !== '#' + target.id) history.replaceState(null, '', '#' + target.id);
    });
  });
  function navigate(focus = true) {
    cancelAnimationFrame(pendingStep);
    const target = destinations.get(location.hash) || articles[0];
    const current = showArticle(target);
    if (focus) current.focus({ preventScroll: true });
    if (
      target.matches('[data-guide-anchor]') &&
      target.id !== 'demo-question' &&
      !target.dataset.featureTarget
    )
      target.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
    if (focusTarget && current.contains(focusTarget)) reveal(focusTarget);
    focusTarget = undefined;
    syncControls();
    document.dispatchEvent(new Event('relais:navigate'));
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
      !destinations.has(link.hash)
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
