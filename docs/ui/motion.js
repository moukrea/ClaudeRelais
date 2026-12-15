/* One clock per story. The same content is an ordered, static transcript
   for assistive technology, printing, reduced motion and devices without JS. */
(() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // Reveal complete words at their final positions. Wrapping must never
  // move the next message, even on a narrow phone or across a line break.
  function prepareSpeech(scene) {
    for (const speech of scene.querySelectorAll('.speech:not(.movie-answer) > span:not(.prepared)')) {
      const words = speech.textContent.split(' ');
      const parts = words.map((word, i) => {
        const part = document.createElement('span');
        part.style.animationDelay = Math.min(110, 1800 / words.length) * i + 'ms';
        part.textContent = (i ? ' ' : '') + word;
        return part;
      });
      speech.replaceChildren(...parts);
      speech.classList.add('prepared');
    }
  }
  // Keep the text copyable and reserve exactly the space it will occupy.
  // The caret and the send receipt use the story clock, including on resume.
  function writer(field) {
    const text = field.textContent;
    const answer = field.closest('.movie-answer');
    const sent = Number(answer?.dataset.at);
    const [start, end] = answer
      ? [sent - Math.max(850, text.length * 72), sent - 250]
      : field.dataset.type.split(',').map(Number);
    const written = document.createTextNode(text);
    const remaining = document.createElement('span');
    remaining.className = 'untyped';
    field.replaceChildren(written, remaining);
    let last = text.length;
    return (at) => {
      const progress = Math.max(0, Math.min(1, (at - start) / (end - start)));
      const count = Math.floor(text.length * progress);
      if (last !== count) {
        written.data = text.slice(0, count);
        remaining.textContent = text.slice(count);
        last = count;
      }
      field.classList.toggle('writing', progress < 1);
      answer?.classList.toggle('drafting', at >= start && at < sent);
    };
  }
  function illustration(el) {
    const scenes = [...el.querySelectorAll('[data-beat]')],
      hubs = [...el.querySelectorAll('[data-node]')];
    const bar = el.querySelector('.playline'),
      thread = el.querySelector('.route-thread');
    const timings = scenes.map((s) => Number(s.dataset.ms));
    const duration = timings.reduce((a, b) => a + b, 0);
    const cues = scenes.map((s) =>
      [...s.querySelectorAll('[data-at]')].map((e) => [e, Number(e.dataset.at)]),
    );
    const inputs = scenes.map((scene) =>
      [...scene.querySelectorAll('[data-type],[data-utterance="reply"]')].map(writer),
    );
    const prompt = el.querySelector('.assignment [data-type]');
    const writePrompt = prompt ? writer(prompt) : null;
    const timer = el.querySelector('[data-minutes]');
    let inside = false,
      frame = 0,
      last = null,
      time = 0,
      phase = -1,
      cycle = 0,
      positions = [];
    function layout() {
      positions = hubs.map((hub) => hub.offsetLeft + hub.offsetWidth / 2);
      thread.style.left = positions[0] + 'px';
      thread.style.width = positions.at(-1) - positions[0] + 'px';
    }
    function draw() {
      let t = time,
        i = 0;
      while (i + 1 < timings.length && t >= timings[i]) t -= timings[i++];
      if (i !== phase) {
        phase = i;
        if (!reduce.matches) prepareSpeech(scenes[i]);
        el.dataset.phase = scenes[i].dataset.beat;
        el.dataset.cycle = String(cycle);
        scenes.forEach((s, n) => {
          s.classList.toggle('shown', n === i);
          hubs[n].classList.toggle('now', n === i);
          hubs[n].classList.toggle('passed', n < i);
          if (n !== i) for (const [e] of cues[n]) e.classList.remove('arrived');
        });
      }
      const current = reduce.matches ? Infinity : t;
      writePrompt?.(i === 0 ? current : Infinity);
      for (const write of inputs[i]) write(current);
      if (timer && scenes[i].dataset.beat === 'pause') {
        const seconds = Math.round(Math.min(1, current / 7500) * Number(timer.dataset.minutes) * 60);
        const display = [Math.floor(seconds / 60), seconds % 60]
          .map((n) => String(n).padStart(2, '0'))
          .join(':');
        if (timer.textContent !== display) timer.textContent = display;
      }
      hubs[i].style.setProperty('--progress', t / timings[i]);
      for (const [e, at] of cues[i]) e.classList.toggle('arrived', t >= at);
      const outgoing = Math.min(1, Math.max(0, 1 - (timings[i] - t) / 1250));
      const delta = (positions[i + 1] ?? positions[i]) - positions[i];
      const x = positions[i] - positions[0] + delta * outgoing * outgoing * (3 - 2 * outgoing);
      const fraction = x / (positions.at(-1) - positions[0] || 1);
      thread.style.setProperty('--along', fraction);
      thread.style.setProperty('--lit', Math.min(1, 3 * Math.sin(outgoing * Math.PI)));
      bar.style.transform = `scaleX(${time / duration})`;
    }
    function tick(now) {
      if (last !== null) time += Math.max(0, now - last);
      last = now;
      if (time >= duration) {
        cycle += Math.floor(time / duration);
        time %= duration;
      }
      draw();
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      const play = inside && !document.hidden && !reduce.matches && !el.closest('[hidden]');
      el.classList.toggle('animating', !reduce.matches);
      el.classList.toggle('in-view', play);
      if (!play) {
        cancelAnimationFrame(frame);
        frame = 0;
        last = null;
        return;
      }
      if (!frame) {
        layout();
        draw();
        frame = requestAnimationFrame(tick);
      }
    }
    function reset() {
      if (el.closest('[hidden]')) return;
      phase = -1;
      cycle = 0;
      last = null;
      time = 0;
      if (location.hash === '#demo-question' && el.dataset.reel === 'team') {
        time = timings
          .slice(
            0,
            hubs.findIndex((node) => node.dataset.node === 'ask'),
          )
          .reduce((a, b) => a + b, 0);
      }
      sync();
      layout();
      draw();
    }
    new ResizeObserver(layout).observe(el.querySelector('.atlas'));
    new IntersectionObserver(
      ([entry]) => {
        const visible = Math.min(
          entry.boundingClientRect.height,
          entry.rootBounds?.height || innerHeight,
        );
        // A glimpse of the next story should not consume its opening scene.
        inside = entry.isIntersecting && entry.intersectionRect.height >= visible * 0.78;
        sync();
      },
      { rootMargin: '-58px 0px 0px', threshold: Array.from({ length: 21 }, (_, n) => n / 20) },
    ).observe(el);
    document.addEventListener('visibilitychange', sync);
    document.addEventListener('relais:navigate', reset);
    reduce.addEventListener('change', reset);
    el.classList.toggle('animating', !reduce.matches);
    reset();
  }
  for (const el of document.querySelectorAll('[data-reel]')) illustration(el);
  // A direct link can be laid out before the transcript folds into one caption.
  const hash = location.hash;
  const target = document.getElementById(hash.slice(1));
  if (target?.hasAttribute('data-guide-anchor')) {
    const restore = () =>
      requestAnimationFrame(() => {
        if (location.hash !== hash) return;
        // This link selects a scene inside the top film. Native anchor
        // restoration would move the chapter title behind the fixed header.
        if (target.id === 'demo-question') window.scrollTo(0, 0);
        else target.scrollIntoView({ block: 'start' });
      });
    restore();
    window.addEventListener('pageshow', restore, { once: true });
  }
})();
