/* One clock per story. The same content is an ordered, static transcript
   for assistive technology, printing, reduced motion and devices without JS. */
(() => {
  'use strict';
  // Read once, then use the change event. Querying the live MediaQueryList
  // on every animation frame can consume a transition before Chromium has
  // delivered it to the player. Update the shared flag before any film reacts.
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = preference.matches;
  preference.addEventListener('change', (event) => {
    reducedMotion = event.matches;
  });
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
  const clock = (ms) => {
    const value = Math.floor(ms / 1000);
    return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');
  };
  // Use one timebase for tool results, cached-token bars, event delivery,
  // sunrise and the simulated wall clock. Seeking works in either direction.
  const numbers = new Intl.NumberFormat(document.documentElement.lang);
  function tween(node) {
    const [start, end] = node.dataset.tween.split(',').map(Number);
    const minutes = node.dataset.clock?.split(',').map(Number);
    const startValue = Number(node.dataset.from || 0);
    const target = Number(node.dataset.count);
    let last = -1;
    return (at) => {
      const progress = Math.max(0, Math.min(1, (at - start) / (end - start)));
      if (progress === last) return;
      last = progress;
      node.style.setProperty('--progress', progress);
      if (minutes) {
        const now = Math.round(minutes[0] + (minutes[1] - minutes[0]) * progress);
        const display = [Math.floor(now / 60) % 24, now % 60]
          .map((n) => String(n).padStart(2, '0'))
          .join(':');
        if (node.textContent !== display) node.textContent = display;
      } else if (Number.isFinite(target)) {
        node.textContent = numbers.format(Math.round(startValue + (target - startValue) * progress));
      }
    };
  }
  // Ticket labels are a function of the timeline, never of the previous
  // frame. A manual step or a backwards seek must tell the same story.
  function statusTrack(node) {
    const states = JSON.parse(node.dataset.status);
    return (at) => {
      const [, label] = states.findLast(([ms]) => ms <= at);
      if (node.textContent !== label) node.textContent = label;
    };
  }
  function illustration(el) {
    const scenes = [...el.querySelectorAll('[data-beat]')];
    const chapters = [...el.querySelectorAll('[data-node]')];
    const parts = [...el.querySelectorAll('[data-part]')];
    const indexLinks = parts.length ? [...document.querySelectorAll('.film-index [data-chapter]')] : [];
    const tracks = scenes.map((s) => [
      ...[...s.querySelectorAll('[data-tween]')].map(tween),
      ...[...s.querySelectorAll('[data-status]')].map(statusTrack),
    ]);
    const timings = scenes.map((s) => Number(s.dataset.ms));
    const starts = [];
    let duration = 0;
    for (const ms of timings) {
      starts.push(duration);
      duration += ms;
    }
    // The two parts play consecutively. Give each its own time ruler so a
    // link to the second part starts at 0:00 and End still reaches its result.
    const segments = parts.map((part) => {
      const first = scenes.findIndex((s) => s.dataset.act === part.dataset.part);
      const end = scenes.findLastIndex((s) => s.dataset.act === part.dataset.part);
      return { first, end, start: starts[first], length: starts[end] + timings[end] - starts[first] };
    });
    let segment = { first: 0, end: scenes.length - 1, start: 0, length: duration };
    const cues = scenes.map((s) =>
      [...s.querySelectorAll('[data-at]')].map((e) => [e, Number(e.dataset.at)]),
    );
    const inputs = scenes.map((scene) =>
      [...scene.querySelectorAll('[data-type],[data-utterance="reply"]')].map(writer),
    );
    const transfers = scenes.map((scene) => {
      const parcel = scene.querySelector('.parcel');
      if (!parcel) return null;
      const sendAt = Number(scene.dataset.sendAt);
      let progress = -1;
      return (at) => {
        const next = Math.max(0, Math.min(1, (at - sendAt) / 1300));
        if (next === progress) return;
        progress = next;
        scene.classList.toggle('dispatched', progress > 0);
        scene.classList.toggle('received', progress === 1);
        parcel.style.setProperty('--along', progress);
      };
    });
    const titles = scenes.map((s) => s.querySelector('.voice').textContent);
    const prompt = el.querySelector('.assignment [data-type]');
    const writePrompt = prompt ? writer(prompt) : null;
    const timer = el.querySelector('[data-minutes]');
    const player = el.querySelector('.transport');
    const toggle = player.querySelector('.toggle');
    const [elapsed, length] = player.querySelectorAll('time');
    const slider = player.querySelector('input');
    const announce = player.querySelector('.announce');
    length.textContent = clock(duration);
    slider.max = duration / 1000;
    let inside = false,
      paused = false,
      scrubbing = false;
    let frame = 0,
      last = null,
      time = 0,
      phase = -1,
      cycle = 0,
      visibleTenth = -1;

    function draw(seeking = false) {
      const i = starts.findLastIndex((start) => time >= start);
      const scene = scenes[i];
      const at = time - starts[i];
      const transition = i !== phase;
      if (transition || seeking) {
        phase = i;
        if (!reducedMotion) prepareSpeech(scene);
        el.dataset.phase = scene.dataset.beat;
        el.dataset.cycle = String(cycle);
        for (const link of indexLinks) {
          if (!reducedMotion && link.dataset.chapter === scene.dataset.beat)
            link.setAttribute('aria-current', 'step');
          else link.removeAttribute('aria-current');
        }
        if (parts.length && el.dataset.act !== scene.dataset.act) {
          el.dataset.act = scene.dataset.act;
          segment = segments[Number(scene.dataset.act)];
          length.textContent = clock(segment.length);
          slider.max = segment.length / 1000;
          for (const part of parts) {
            part.setAttribute('aria-pressed', String(part.dataset.part === scene.dataset.act));
          }
          chapters.forEach((button, j) => {
            button.hidden = scenes[j].dataset.act !== scene.dataset.act;
          });
          document.dispatchEvent(new Event('relais:paint'));
        }
        scenes.forEach((s, n) => {
          s.classList.toggle('shown', n === i);
          s.classList.toggle('seeked', seeking && n === i);
          chapters[n].classList.toggle('now', n === i);
          chapters[n].classList.toggle('passed', n < i);
          if (n === i) chapters[n].setAttribute('aria-current', 'step');
          else chapters[n].removeAttribute('aria-current');
          if (n !== i) for (const [e] of cues[n]) e.classList.remove('arrived');
        });
        player.querySelector('.step-prev').dataset.tipSub =
          '←  ' + titles[(i + scenes.length - 1) % scenes.length];
        player.querySelector('.step-next').dataset.tipSub = titles[(i + 1) % scenes.length] + '  →';
      }
      const current = reducedMotion ? Infinity : at;
      for (const move of tracks[i]) move(current);
      writePrompt?.(i === 0 ? current : Infinity);
      for (const write of inputs[i]) write(current);
      if (timer && scene.dataset.beat === 'pause') {
        const passed = Math.round(Math.min(1, current / 7500) * Number(timer.dataset.minutes) * 60);
        const value = clock(passed * 1000).padStart(5, '0');
        if (timer.textContent !== value) timer.textContent = value;
      }
      for (const [e, ms] of cues[i]) e.classList.toggle('arrived', current >= ms);
      // A packet can only depart after its content exists. Timing the
      // handoff from the same clock makes rewind and pause deterministic.
      transfers[i]?.(current);
      const currentTenth = Math.floor(time / 100);
      if (currentTenth !== visibleTenth || transition || seeking) {
        visibleTenth = currentTenth;
        const progress = time - segment.start;
        const formatted = clock(progress);
        if (elapsed.textContent !== formatted) elapsed.textContent = formatted;
        if (!scrubbing) slider.value = progress / 1000;
        slider.style.setProperty('--complete', (progress / segment.length) * 100 + '%');
        slider.setAttribute('aria-valuetext', formatted + ' · ' + titles[i]);
      }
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
      const visible = inside && !document.hidden && !el.closest('[hidden]') && !reducedMotion;
      const run = visible && !paused && !scrubbing;
      el.classList.toggle('animating', !reducedMotion);
      el.classList.toggle('in-view', visible);
      el.classList.toggle('playing', run);
      el.classList.toggle('paused', paused);
      const label = paused ? toggle.dataset.play : toggle.dataset.pause;
      toggle.setAttribute('aria-label', label);
      toggle.dataset.tip = label;
      toggle.querySelector('span').textContent = label;
      if (!run) {
        cancelAnimationFrame(frame);
        frame = 0;
        last = null;
      } else if (!frame) {
        draw();
        frame = requestAnimationFrame(tick);
      }
    }
    function setTime(next) {
      time = Math.max(0, Math.min(next, duration));
      last = null;
      draw(true);
    }
    for (const part of parts) {
      part.addEventListener('click', () => {
        const target = scenes.findIndex((s) => s.dataset.act === part.dataset.part);
        if (paused) jump(target);
        else {
          showFrame();
          time = starts[target];
          last = null;
          phase = -1;
          draw();
        }
        announce.textContent = chapters[target].getAttribute('aria-label');
      });
    }
    // Focusing a button can centre just the controls in some browsers,
    // leaving the question off screen and the visibility observer stopped.
    // Only reposition on a deliberate action, and only if the whole film fits.
    function showFrame() {
      const box = el.getBoundingClientRect();
      const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top'));
      const room = innerHeight - header - box.height;
      if (room < 0 || (box.top >= header - 1 && box.bottom <= innerHeight + 1)) return;
      const top =
        scrollY + box.bottom <= innerHeight + 1
          ? 0
          : scrollY + box.top - header - Math.min(24, room / 2);
      window.scrollTo({ top, behavior: 'instant' });
    }
    function jump(index) {
      showFrame();
      const target = (index + scenes.length) % scenes.length;
      setTime(starts[target] + Number(scenes[target].dataset.settled));
      announce.textContent = chapters[target].getAttribute('aria-label');
    }
    function action(name) {
      if (name === 'toggle') {
        showFrame();
        paused = !paused;
        sync();
      } else jump(phase + (name === 'prev' ? -1 : 1));
    }
    player.addEventListener('click', (event) => {
      const control = event.target.closest('button');
      if (!control) return;
      if (control.dataset.node) jump(chapters.indexOf(control));
      else action(control.dataset.move);
    });

    function scrub() {
      if (!scrubbing) return;
      scrubbing = false;
      sync();
    }
    slider.addEventListener('pointerdown', () => {
      scrubbing = true;
      sync();
    });
    slider.addEventListener('input', () =>
      setTime(segment.start + Math.min(segment.length - 1, slider.valueAsNumber * 1000)),
    );
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'change'])
      slider.addEventListener(event, scrub);
    window.addEventListener('pointerup', scrub);
    // Arrow keys follow the focused film. Do not steal keys from controls
    // elsewhere on the page, from the search dialog or from a range input.
    document.addEventListener('keydown', (event) => {
      if (
        (!el.classList.contains('in-view') && !player.contains(event.target)) ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      const focused = event.target;
      const here = player.contains(focused);
      if (
        focused === slider ||
        (!here && focused !== document.body && focused !== el.closest('article'))
      )
        return;
      if (
        document.querySelector('dialog[open],.control-menu') ||
        document.documentElement.classList.contains('expanded')
      )
        return;
      const key = event.key;
      if (key === 'ArrowLeft' || key === 'ArrowRight') action(key === 'ArrowLeft' ? 'prev' : 'next');
      else if (here && key === 'Home') jump(segment.first);
      else if (here && key === 'End') jump(segment.end);
      else if (key === ' ' && !here && !event.repeat) action('toggle');
      else return;
      event.preventDefault();
    });
    function reset() {
      if (el.closest('[hidden]')) {
        sync();
        return;
      }
      phase = -1;
      cycle = 0;
      last = null;
      time = 0;
      paused = false;
      scrubbing = false;
      if (location.hash === '#demo-question' && el.dataset.reel === 'team') {
        time = starts[scenes.findIndex((s) => s.dataset.beat === 'ask')];
      } else if (parts.length) {
        time = starts[scenes.findIndex((s) => s.dataset.beat === el.dataset.opening)] ?? 0;
      }
      el.classList.toggle('animating', !reducedMotion);
      draw();
      sync();
      if (reducedMotion && parts.length) revealTranscript();
    }
    new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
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
    preference.addEventListener('change', () => {
      if (!parts.length || el.closest('[hidden]')) return reset();
      // Changing the system setting can collapse several screens of text.
      // Stay with the scene the reader was looking at, without scrolling a
      // reader who has already moved past the film back to the top.
      const top = document.querySelector('header').getBoundingClientRect().bottom;
      const visible = (box) => Math.min(innerHeight, box.bottom) - Math.max(top, box.top);
      const watching = visible(el.getBoundingClientRect()) > 40;
      if (watching && !reducedMotion && !el.classList.contains('animating')) {
        const heights = scenes.map((s) => visible(s.getBoundingClientRect()));
        // Prefer the current chapter if it is still fully readable.
        if (heights[phase] < Math.min(120, scenes[phase].offsetHeight)) {
          time = starts[heights.indexOf(Math.max(...heights))];
        }
      }
      last = null;
      phase = -1;
      el.classList.toggle('animating', !reducedMotion);
      draw();
      sync();
      if (!watching) return;
      if (reducedMotion) scenes[phase].scrollIntoView({ block: 'start', behavior: 'instant' });
      else window.scrollTo({ top: 0, behavior: 'instant' });
    });
    reset();
  }
  function revealTranscript() {
    const beat = document.getElementById(location.hash.slice(1))?.dataset.featureTarget;
    if (!beat || !reducedMotion) return false;
    const scene = document.querySelector('.feature [data-beat="' + CSS.escape(beat) + '"]');
    scene?.scrollIntoView({ block: 'start' });
    return Boolean(scene);
  }
  for (const el of document.querySelectorAll('[data-reel]')) illustration(el);
  // A direct link can be laid out before the transcript folds into one caption.
  const hash = location.hash;
  const target = document.getElementById(hash.slice(1));
  if (target?.hasAttribute('data-guide-anchor')) {
    const restore = () => {
      if (location.hash !== hash || revealTranscript()) return;
      // This link selects a scene inside the top film. Native anchor
      // restoration would move the chapter title behind the fixed header.
      if (target.id === 'demo-question' || target.dataset.featureTarget) window.scrollTo(0, 0);
      else target.scrollIntoView({ block: 'start' });
    };
    restore();
    // On reload Chromium can restore an offset from the previous chapter
    // after pageshow. Reapply the fragment on the next painted frame.
    window.addEventListener('pageshow', () => requestAnimationFrame(restore), { once: true });
  }
})();
