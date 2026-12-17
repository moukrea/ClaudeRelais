(() => {
  'use strict';
  // How long a step stays while a walkthrough plays by itself.
  const STAY = 6500;
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? { matches: false };
  for (const walk of document.querySelectorAll('.walk')) {
    const all = (s) => [...walk.querySelectorAll(s)];
    const steps = all('.walk-steps > li');
    const stations = all('.walk-track li');
    const dots = all('.walk-dots button');
    const [prev, play, next] = ['prev', 'play', 'next'].map((n) => walk.querySelector('.walk-' + n));
    const status = walk.querySelector('.walk-status');
    const last = steps.length - 1;
    // Stations a story begins after are already behind the reader.
    const before = stations.flatMap((li, n) => (li.hasAttribute('data-before') ? [n] : []));
    let at = 0,
      state = 'paused',
      held = false,
      touched = false,
      gentle = false,
      timer,
      due = 0,
      left = STAY;

    function show(i, announce = false) {
      at = Math.min(last, Math.max(0, i));
      const path = steps.slice(0, at + 1).map((s) => Number(s.dataset.at));
      const station = path[at];
      const seen = [...before, ...path];
      const from = Math.min(...seen),
        reach = Math.max(...seen);
      walk.style.setProperty('--at', station);
      walk.style.setProperty('--from', from);
      walk.style.setProperty('--reach', reach - from);
      // Every station the line has crossed is behind, except one the story skips.
      stations.forEach((li, n) => {
        li.classList.toggle('on', n === station);
        li.classList.toggle(
          'done',
          n !== station && n >= from && n <= reach && !li.classList.contains('skipped'),
        );
      });
      steps.forEach((li, n) => li.classList.toggle('on', n === at));
      dots.forEach((dot, n) => {
        dot.classList.toggle('on', n === at);
        dot.classList.toggle('seen', n < at);
        if (n === at) dot.setAttribute('aria-current', 'step');
        else dot.removeAttribute('aria-current');
      });
      prev.disabled = at === 0;
      next.disabled = at === last;
      if (announce)
        status.textContent = `${at + 1} / ${steps.length} · ${steps[at].querySelector('h3').textContent}`;
    }
    function label(next) {
      state = next;
      const playing = state === 'playing';
      walk.toggleAttribute('data-playing', playing);
      play.dataset.state = state;
      const text = play.dataset[{ playing: 'pause', paused: 'play', ended: 'again' }[state]];
      play.querySelector('span').textContent = text;
      play.setAttribute('aria-label', text);
    }
    function arm(ms = STAY) {
      clearTimeout(timer);
      left = ms;
      due = performance.now() + ms;
      timer = setTimeout(() => {
        if (at === last) return label('ended');
        show(at + 1);
        arm();
      }, ms);
    }
    function start() {
      gentle = false;
      if (at === last) show(0);
      label('playing');
      if (held) left = STAY;
      else arm();
    }
    function stop() {
      clearTimeout(timer);
      label('paused');
    }
    // Reading comes first: a walkthrough that started by itself waits while
    // the pointer rests on it. Any walkthrough waits while it is off screen.
    function hold(on) {
      if (held === on) return;
      held = on;
      walk.toggleAttribute('data-held', on);
      if (state !== 'playing') return;
      if (on) {
        clearTimeout(timer);
        left = Math.max(400, due - performance.now());
      } else arm(left);
    }
    function go(i) {
      touched = true;
      stop();
      show(i, true);
    }

    prev.addEventListener('click', () => go(at - 1));
    next.addEventListener('click', () => go(at + 1));
    dots.forEach((dot, n) => {
      dot.tabIndex = -1;
      dot.addEventListener('click', () => go(n));
    });
    play.addEventListener('click', () => {
      touched = true;
      if (state === 'playing') stop();
      else start();
      settle();
    });
    walk.addEventListener('keydown', (event) => {
      const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!move || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      go(at + move);
    });
    // The guide search opens the step that holds the match.
    walk.addEventListener('relais:show', (event) => {
      const n = steps.indexOf(event.target.closest('.walk-steps > li'));
      if (n >= 0) go(n);
    });
    let hovered = false,
      visible = false;
    const settle = () => hold((gentle && hovered) || !visible || document.hidden);
    walk.addEventListener('pointerenter', (e) => {
      hovered = e.pointerType === 'mouse';
      settle();
    });
    walk.addEventListener('pointerleave', () => {
      hovered = false;
      settle();
    });
    document.addEventListener('visibilitychange', settle);

    walk.querySelector('.walk-nav').hidden = false;
    walk.dataset.ready = 'true';
    show(0);
    label('paused');
    held = true;
    // Play once, the first time the reader really sees it.
    if ('IntersectionObserver' in window)
      new IntersectionObserver(
        (entries) => {
          const entry = entries.at(-1);
          // Most of it shows, or it fills most of a screen too short to hold it.
          // In a chapter that is not displayed yet, every size is zero.
          const room = entry.rootBounds?.height || window.innerHeight;
          visible =
            entry.isIntersecting &&
            (entry.intersectionRatio >= 0.6 || entry.intersectionRect.height >= 0.6 * room);
          if (visible && !touched && state === 'paused' && !still.matches) {
            touched = true;
            gentle = true;
            label('playing');
            left = STAY;
          }
          settle();
        },
        // In small steps: on a short screen, a tall walkthrough never shows much of itself.
        { threshold: Array.from({ length: 21 }, (_, n) => n / 20) },
      ).observe(walk);
    else visible = true;
  }
})();
