/* All time is local. One animation clock drives the drawing, text, controls and
   packet positions. A hidden tab or an off-screen stage never advances it. */
(() => {
  'use strict';
  const one = (selector, root = document) => root.querySelector(selector);
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const root = document.documentElement;
  const l = (fr, en) => (root.lang === 'fr' ? fr : en);
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const clamp = (n) => Math.max(0, Math.min(n, 1));
  const ease = (n) => n * n * (3 - 2 * n);
  const visible = new Set();
  const observers = new Map();
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
      observers.get(entry.target)();
    }
  });
  const watch = (el, fn) => {
    observers.set(el, fn);
    observer.observe(el);
  };
  const update = () => observers.forEach((fn) => fn());
  const search = one('#searchBox');
  new MutationObserver(update).observe(search, { attributes: true, attributeFilter: ['open'] });
  document.addEventListener('visibilitychange', update);
  document.addEventListener('relais:navigate', update);
  const inView = (el) => !document.hidden && !search.open && visible.has(el) && !el.closest('[hidden]');

  // Top cables travel left to right. Replies take the return cables.
  function journey(stage) {
    const stations = all('.station', stage);
    const paths = all('.pulse', stage);
    const pack = one('.parcel', stage);
    const home = [0, 1, 1, 2],
      destination = [1, 2, 0, 1];
    let last = -1;
    return (command) => {
      const legs = command.split(' ').map((item) => {
        const [index, glyph, at, span] = item.split(':');
        const i = Number(index);
        return {
          i,
          glyph,
          start: +at,
          duration: +span,
          path: paths[i],
          length: paths[i].getTotalLength(),
        };
      });
      paths.forEach((p) => (p.style.opacity = 0));
      pack.hidden = true;
      return (time) => {
        let focus = home[legs[0].i];
        let moving = false;
        for (const { i, glyph, start, duration, path, length } of legs) {
          if (time < start) break;
          const progress = clamp((time - start) / duration);
          const fraction = ease(progress);
          const reverse = i > 1;
          path.style.opacity = 1 - 0.6 * fraction;
          path.style.strokeDashoffset = (reverse ? -1 : 1) * (1 - fraction);
          focus = fraction < 0.6 ? home[i] : destination[i];
          if (progress >= 1) continue;
          const point = path.getPointAtLength(length * (reverse ? 1 - fraction : fraction));
          pack.style.left = point.x / 6 + '%';
          pack.style.top = point.y + '%';
          const scale = clamp(Math.sin(progress * Math.PI) * 1.5);
          pack.style.transform = `translate(-50%,-50%) scale(${scale}) rotate(${(reverse ? 1 : -1) * 10 * scale}deg)`;
          if (pack.dataset.kind !== glyph) {
            pack.dataset.kind = glyph;
            all('[data-parcel]', pack).forEach((el) => (el.hidden = el.dataset.parcel !== glyph));
          }
          moving = true;
        }
        pack.hidden = !moving;
        if (last !== focus) {
          stations.forEach((s, i) => s.classList.toggle('is-lit', i === focus));
          last = focus;
        }
      };
    };
  }

  // Text keeps its final line breaks while it is being typed. Separate the
  // visual caret from the accessible text to avoid announcing one letter at a time.
  function typewriter(el) {
    const text = el.textContent;
    const [start, duration] = el.dataset.type.split(':').map(Number);
    const ink = document.createElement('span');
    const paper = document.createElement('span');
    paper.className = 'untyped';
    el.replaceChildren(ink, paper);
    let shown = -1;
    return (time) => {
      const n = Math.floor(clamp((time - start) / duration) * text.length);
      if (shown === n) return;
      ink.textContent = text.slice(0, n);
      paper.textContent = text.slice(n);
      ink.classList.toggle('typing', n < text.length && time >= start);
      shown = n;
    };
  }
  function prepareScene(el) {
    const lines = all('[data-type]', el).map(typewriter);
    const cues = all('[data-at]', el).map((node) => {
      const start = +node.dataset.at;
      const print = node.hasAttribute('data-print');
      const duration = print ? 790 : 400;
      let previous;
      return (time) => {
        const u = clamp((time - start) / duration);
        if (u === previous) return;
        previous = u;
        const show = 1 - (1 - u) ** 3;
        node.style.opacity = clamp(u * 2);
        // Keep keyboard focus off choices until they can be seen.
        if (node.matches('button,.approval-row')) node.inert = u < 0.3;
        if (node instanceof SVGElement) return;
        node.style.transform = print
          ? `translateY(${(show - 1) * 110}%) rotate(${(1 - show) * -4}deg)`
          : `translateY(${(1 - show) * 12}px) scale(${0.98 + 0.02 * show})`;
      };
    });
    const fork = one('.fork', el);
    return (time) => {
      for (const draw of lines) draw(time);
      for (const draw of cues) draw(time);
      if (fork) fork.style.strokeDashoffset = 1 - ease(clamp((time - 450) / 1160));
    };
  }
  const film = one('[data-film]');
  const routes = all('.story', film).map((el) => ({
    el,
    scenes: all('.act', el).map((act) => ({
      el: act,
      draw: prepareScene(act),
      ms: +act.dataset.time,
      gate: act.hasAttribute('data-gate'),
    })),
    steps: all('[data-scene]', el),
  }));
  const drawJourney = journey(film);
  const play = one('[data-play]', film);
  const back = one('[data-prev]', film);
  const forward = one('[data-next]', film);
  const speed = one('[data-speed]', film);
  const modes = all('button[data-mode]', film);
  const counter = one('.position', film);
  const caption = one('[data-caption]', film);
  let route = routes[0],
    scene,
    index,
    transport;
  let time = 0,
    rate = 1,
    raf,
    last,
    playing = false;
  let answered = false,
    approved = false;
  function paint() {
    // A reduced-motion user can still explicitly play the timed sequence,
    // with an immediately readable still for each beat.
    const ms = reduce?.matches ? scene.ms : time;
    scene.draw(ms);
    transport(ms);
    one('.meter i', route.steps[index]).style.transform = 'scaleX(' + clamp(ms / scene.ms) + ')';
    film.classList.toggle('waiting', scene.el.dataset.act === 'question' && ms >= 600);
  }
  function tick(now) {
    time = Math.min(scene.ms, time + Math.max(0, now - last) * rate);
    last = now;
    paint();
    if (time < scene.ms) raf = requestAnimationFrame(tick);
    else if (scene.gate || index === route.scenes.length - 1) setPlaying(false);
    else show(index + 1, true);
  }
  function schedule() {
    cancelAnimationFrame(raf);
    const on = playing && inView(film);
    film.classList.toggle('running', on && !reduce?.matches);
    if (on) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  }
  function setPlaying(on) {
    playing = on;
    const replay = time === scene.ms && (scene.gate || index === route.scenes.length - 1);
    play.replaceChildren(one(on ? '#pause' : replay ? '#replay' : '#play').content.cloneNode(true));
    play.dataset.tip = on
      ? 'Pause'
      : replay
        ? l('Revoir cette étape', 'Replay this step')
        : l('Lire', 'Play');
    if (replay && !scene.gate) play.dataset.tip = l('Revoir le parcours', 'Replay story');
    schedule();
  }
  function unlocked() {
    return route.scenes.findIndex(
      (s) => s.gate && (s.el.dataset.act === 'question' ? !answered : !approved),
    );
  }
  function setStoryLink(hash) {
    history.replaceState(null, '', hash);
    one('#switchLanguage').hash = hash;
  }
  function show(n, run) {
    const gate = unlocked();
    if (gate >= 0 && n > gate) n = gate;
    index = Math.max(0, Math.min(n, route.scenes.length - 1));
    if (
      scene?.el.dataset.act === 'question' &&
      index !== route.scenes.indexOf(scene) &&
      location.hash === '#demo-question'
    )
      setStoryLink('#demo');
    scene = route.scenes[index];
    const hadFocus = film.contains(document.activeElement);
    const name = scene.el.dataset.act;
    film.dataset.step = name;
    route.scenes.forEach((s, i) => (s.el.hidden = i !== index));
    route.steps.forEach((button, i) => {
      const locked = gate >= 0 && i > gate;
      button.setAttribute('aria-pressed', String(i === index));
      button.classList.toggle('locked', locked);
      if (locked)
        button.dataset.tipSub =
          route.scenes[gate].el.dataset.act === 'question'
            ? l('Réponds d’abord à la question', 'Answer the question first')
            : l('Relis et valide le commit', 'Review and approve the commit');
      else delete button.dataset.tipSub;
      one('.meter i', button).style.transform = i < index ? 'scaleX(1)' : 'scaleX(0)';
    });
    counter.textContent = `0${index + 1} / 0${route.scenes.length}`;
    const narration = one('.narration', scene.el);
    caption.textContent =
      counter.textContent +
      ' · ' +
      one('h2', narration).textContent +
      '. ' +
      one('p', narration).textContent;
    if (name === 'question') caption.textContent += ' ' + one('.decision strong', scene.el).textContent;
    back.disabled = index === 0;
    forward.disabled = index === gate || index === route.scenes.length - 1;
    time = run ? 0 : scene.ms;
    transport = drawJourney(scene.el.dataset.path);
    paint();
    setPlaying(run);
    if (
      hadFocus &&
      (document.activeElement === document.body ||
        !document.activeElement.offsetWidth ||
        document.activeElement.disabled)
    )
      play.focus({ preventScroll: true });
  }
  function restart(i = routes.indexOf(route), run = !reduce?.matches) {
    route = routes[i];
    answered = approved = false;
    film.dataset.mode = route.el.dataset.route;
    routes.forEach((r, j) => {
      r.el.hidden = i !== j;
      modes[j].setAttribute('aria-pressed', String(i === j));
    });
    document.dispatchEvent(new Event('relais:paint'));
    show(0, run);
  }
  const syncMode = () => {
    if (!one('#demo').hidden) {
      const i = location.hash === '#express' ? 1 : 0;
      if (route !== routes[i]) restart(i);
      if (location.hash === '#demo-question')
        show(
          route.scenes.findIndex((s) => s.el.dataset.act === 'question'),
          false,
        );
    }
  };
  document.addEventListener('relais:navigate', syncMode);
  modes.forEach((button, i) =>
    button.addEventListener('click', () => {
      if (routes[i] === route) return;
      setStoryLink(i ? '#express' : '#demo');
      restart(i);
    }),
  );
  for (const r of routes) {
    for (const [i, button] of r.steps.entries()) {
      button.addEventListener('click', () => show(i, false));
      button.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        show(index + (e.key === 'ArrowLeft' ? -1 : 1), false);
        route.steps[index].focus({ preventScroll: true });
      });
    }
  }
  back.addEventListener('click', () => show(index - 1, false));
  forward.addEventListener('click', () => show(index + 1, false));
  one('[data-reset]', film).addEventListener('click', () => restart());
  play.addEventListener('click', () => {
    if (playing) return setPlaying(false);
    if (time < scene.ms) return setPlaying(true);
    if (index === route.scenes.length - 1) return restart(undefined, true);
    show(index, true);
  });
  speed.addEventListener('click', () => {
    rate = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    speed.textContent = rate.toLocaleString(root.lang) + '×';
    speed.dataset.tipSub = speed.textContent;
    speed.setAttribute('aria-label', speed.dataset.tip + ' ' + speed.textContent);
  });
  for (const button of all('[data-answer]', film))
    button.addEventListener('click', () => {
      answered = true;
      approved = false;
      all('[data-result]', route.el).forEach((el) => (el.textContent = button.dataset.value));
      all('[data-sha]', route.el).forEach(
        (el) => (el.textContent = button.dataset.answer === '0' ? '0e1ad45' : 'a9c280b'),
      );
      show(index + 1, !reduce?.matches);
    });
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || event.altKey || event.metaKey || event.ctrlKey) return;
    if (
      !['1', '2'].includes(event.key) ||
      !inView(film) ||
      (event.target !== document.body && !event.target.closest('#demo')) ||
      film.dataset.step !== 'question'
    )
      return;
    const button = one('[data-answer="' + (Number(event.key) - 1) + '"]', film);
    if (!button.inert) {
      event.preventDefault();
      button.click();
    }
  });
  for (const button of all('[data-approve]', film))
    button.addEventListener('click', () => {
      approved = true;
      show(index + 1, !reduce?.matches);
    });
  watch(film, schedule);
  restart(location.hash === '#express' ? 1 : 0);
  syncMode();

  // A second, finite journey for each place a question can surface. In the
  // background and dashboard examples the second leg waits for a real tap.
  const channels = one('.channels');
  const records = all('[data-channel]', channels).map((el) => {
    const route = journey(el);
    const again = one('[data-again]', el),
      action = one('[data-try]', el);
    const state = one('.channel-status b span', el);
    const original = state.textContent;
    let draw, frame, time, last;
    const waiting = () => el.dataset.channel !== '0' || !el.classList.contains('acted');
    function tick(now) {
      time += now - last;
      last = now;
      draw(time);
      el.classList.toggle('waiting', (time > 610 || el.classList.contains('acted')) && waiting());
      if (time < 2350) frame = requestAnimationFrame(tick);
      else el.classList.remove('running');
    }
    function run() {
      cancelAnimationFrame(frame);
      const moving = !reduce?.matches && inView(el) && time < 2350;
      el.classList.toggle('running', moving);
      if (moving) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      } else if (reduce?.matches) {
        time = 2350;
        draw(time);
        el.classList.toggle('waiting', waiting());
      }
    }
    function reset(acted = false, focus = false) {
      time = 0;
      el.classList.toggle('acted', acted);
      el.classList.toggle('waiting', acted && waiting());
      const mode = el.dataset.channel;
      state.textContent =
        !acted || mode === '1' || mode === '2'
          ? original
          : mode === '0'
            ? l('En cours', 'In progress')
            : l('Réponse transmise', 'Reply sent');
      draw = route(acted ? el.dataset.after : el.dataset.before);
      draw(0);
      run();
      if (focus) (acted ? again : action).focus({ preventScroll: true });
    }
    action.addEventListener('click', () => reset(true, true));
    again.addEventListener('click', () => reset(false, true));
    reset();
    watch(el, run);
    return { el, reset };
  });
  channels.addEventListener('relais:switch', () => {
    for (const { el, reset } of records) if (!el.closest('[hidden]')) reset();
  });
  reduce?.addEventListener?.('change', () => {
    if (reduce.matches) {
      time = scene.ms;
      paint();
      setPlaying(false);
    }
    update();
  });

  // Both tracks share a timeline. The clock stops at the human decision and
  // whenever this article leaves the screen. No background playback.
  const cross = one('[data-cross]');
  if (cross) {
    const stages = all('[data-cross-text]', cross),
      samples = all('.x-sample', cross);
    const paths = all('.trace', cross),
      dots = all('.x-packet', cross),
      bars = all('.x-progress i', cross);
    const back = one('[data-x-prev]', cross),
      next = one('[data-x-next]', cross),
      play = one('[data-x-play]', cross);
    const choice = one('.x-reply', cross),
      outcome = one('.x-outcome', cross),
      swap = one('[data-toggle-fail]', cross);
    const duration = [3650, 3400, 1100, 2800, 1850, 1850];
    let step = 0,
      elapsed = 0,
      last = 0,
      raf = 0,
      auto = !reduce?.matches;
    const clampStep = () => Math.min(step, 4);
    function projection() {
      const fraction = clamp(elapsed / duration[step]);
      const positions = [
        step === 0 ? clamp(fraction * 1.35) : 1,
        step < 1 ? 0 : step === 1 ? clamp(fraction * 1.35) : 1,
        step < 2 ? 0 : step === 2 ? clamp(fraction) : 1,
        step === 3 ? clamp(fraction * 1.1) : step > 3 ? 1 : 0,
        step === 3 ? clamp((fraction - 0.11) * 1.3) : step > 3 ? 1 : 0,
      ];
      dots.forEach((d) => (d.hidden = true));
      for (const [i, p] of paths.entries()) {
        const f = ease(positions[i]);
        p.style.opacity = f === 0 ? '0' : '1';
        p.style.strokeDashoffset = String(1 - f);
        if (f === 0 || f === 1) continue;
        const pos = p.getPointAtLength(f * p.getTotalLength());
        const dot = dots[+(i === 4)];
        dot.style.left = pos.x / 6 + '%';
        dot.style.top = pos.y / 1.64 + '%';
        dot.style.transform =
          'translate(-50%,-50%) scale(' +
          clamp(Math.sin(positions[i] * Math.PI) * 3.2) +
          ') rotate(' +
          Math.sin(positions[i] * Math.PI) * -10 +
          'deg)';
        dot.hidden = false;
      }
      cross.classList.toggle('api-done', positions[0] === 1);
      cross.classList.toggle('shop-done', step > 3 || (step === 3 && elapsed > 900));
      cross.classList.toggle('x-arrived', step === 2 && elapsed > 660);
      bars.forEach(
        (bar, i) =>
          (bar.style.transform =
            'scaleX(' + (i < clampStep() ? 1 : i === clampStep() ? fraction : 0) + ')'),
      );
    }
    function controls() {
      const replay = step >= 4;
      const label = replay ? l('Rejouer', 'Replay') : auto ? 'Pause' : l('Lire', 'Play');
      play.dataset.tip = label;
      play.setAttribute('aria-label', label);
      play.innerHTML = one(replay ? '#replay' : auto ? '#pause' : '#play').content.querySelector(
        'svg',
      ).outerHTML;
      play.disabled = step === 2;
      back.disabled = step === 0;
      next.disabled = step === 2 || step >= 4;
    }
    function tick(now) {
      elapsed += Math.max(0, now - last);
      last = now;
      projection();
      if (elapsed < duration[step]) raf = requestAnimationFrame(tick);
      else if (step !== 2 && step < 4 && auto) move(step + 1);
    }
    function schedule() {
      cancelAnimationFrame(raf);
      if (reduce?.matches || (!auto && step !== 2 && step < 4)) {
        elapsed = duration[step];
        projection();
        if (reduce?.matches) {
          auto = false;
          controls();
        }
        return;
      }
      if (inView(cross) && elapsed < duration[step]) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    }
    function move(i, focus = false) {
      step = i;
      elapsed = 0;
      if (step === 2 || step >= 4) auto = false;
      cross.dataset.step = String(i);
      stages.forEach((el, n) => {
        el.hidden = n !== step;
        samples[n].hidden = el.hidden;
      });
      choice.hidden = step !== 2;
      outcome.hidden = step < 4;
      one('span', swap).textContent =
        step === 5
          ? l('Revenir au correctif testé', 'Return to the tested fix')
          : l('Voir le cas incompatible', 'Try an incompatible build');
      one('[data-x-count]', cross).textContent = String(clampStep() + 1);
      controls();
      projection();
      schedule();
      if (focus || (cross.contains(document.activeElement) && document.activeElement?.disabled))
        (step === 2 ? one('button', choice) : step >= 4 ? swap : play).focus({ preventScroll: true });
    }
    next.onclick = () => {
      auto = false;
      move(step + 1, true);
    };
    back.onclick = () => {
      auto = false;
      move(clampStep() - 1, true);
    };
    play.onclick = () => {
      if (step >= 4) {
        auto = !reduce?.matches;
        move(0, true);
        return;
      }
      if (reduce?.matches) {
        move(step + 1, true);
        return;
      }
      auto = !auto;
      if (auto && elapsed >= duration[step]) elapsed = 0;
      controls();
      if (auto) schedule();
      else cancelAnimationFrame(raf);
    };
    swap.onclick = () => move(step === 4 ? 5 : 4, true);
    for (const button of all('[data-cross-choice]', cross))
      button.onclick = () => {
        if (step !== 2) return;
        for (const target of all('[data-picked]', cross))
          target.textContent = button.dataset.crossChoice === '1' ? l('Sur demande', 'On request') : '—';
        auto = !reduce?.matches;
        move(3, true);
      };
    move(0);
    watch(cross, schedule);
  }

  root.dataset.scenes = 'ready';
})();
