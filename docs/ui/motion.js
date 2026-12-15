/* The guide is a self-running illustration. Its ordered list is also the
   transcript for print, reduced motion and devices without JavaScript. */
(() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const svg = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
  };
  const clamp = (n) => Math.min(1, Math.max(0, n));
  function illustration(el) {
    const map = el.querySelector('.atlas'),
      drawing = el.querySelector('.routes'),
      dot = el.querySelector('.signal'),
      hubs = [...map.querySelectorAll('.hub')],
      caption = [...el.querySelectorAll('[data-beat]')],
      bar = el.querySelector('.playline');
    const timings = caption.map((li) => Number(li.dataset.ms)),
      duration = timings.reduce((a, b) => a + b, 0);
    const paths = hubs.slice(1).map(() => {
      const track = svg('path', { class: 'track' }),
        glow = svg('path', { class: 'glow', pathLength: 1 }),
        arrow = svg('path', { class: 'chevron', d: 'M-3 -3L0 0L-3 3' });
      drawing.append(track, glow, arrow);
      return { track, glow, arrow, length: 0 };
    });
    function layout() {
      if (!map.clientWidth) return;
      const cols = Number(getComputedStyle(map).getPropertyValue('--cols'));
      hubs.forEach((hub, i) => {
        const row = Math.floor(i / cols);
        hub.style.gridRow = row + 1;
        hub.style.gridColumn = row % 2 ? cols - (i % cols) : (i % cols) + 1;
      });
      const centers = hubs.map((hub) => {
        const art = hub.querySelector('.model');
        return {
          x: hub.offsetLeft + art.offsetLeft + art.offsetWidth / 2,
          y: hub.offsetTop + art.offsetTop + art.offsetHeight / 2,
          r: art.offsetWidth / 2,
        };
      });
      paths.forEach((path, i) => {
        const a = centers[i],
          b = centers[i + 1],
          dir = Math.sign(b.x - a.x);
        let d;
        if (cols === 1) {
          d = `M${a.x} ${a.y + a.r} L${b.x} ${b.y - b.r}`;
        } else if (Math.abs(b.y - a.y) > 5) {
          const side = a.x < map.clientWidth / 2 ? -1 : 1;
          const x = a.x + side * (a.r - 2),
            far = a.x + side * (map.clientWidth / (2 * cols) + map.clientWidth * 0.025);
          d = `M${x} ${a.y} C${far} ${a.y} ${far} ${b.y} ${x} ${b.y}`;
        } else {
          const x = a.x + dir * (a.r + 3),
            to = b.x - dir * (a.r + 3),
            bend = (to - x) * 0.45;
          d = `M${x} ${a.y} C${x + bend} ${a.y - 15} ${to - bend} ${b.y + 15} ${to} ${b.y}`;
        }
        path.track.setAttribute('d', d);
        path.glow.setAttribute('d', d);
        path.length = path.track.getTotalLength();
        const point = path.track.getPointAtLength(path.length * 0.56);
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        path.arrow.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${angle})`);
      });
    }
    const artwork = caption.map((li) => ({
      changes: [...li.querySelectorAll('[data-roll]')].map((node) => [node, Number(node.dataset.roll)]),
      layers: [...li.querySelectorAll('[data-enter]')].map((node) => [node, Number(node.dataset.enter)]),
      phrases: [...li.querySelectorAll('[data-type]')].map((node) => {
        const words = node.dataset.type;
        const text = document.createElement('span');
        text.textContent = words;
        node.replaceChildren(text);
        const start = Number(node.closest('[data-enter]').dataset.enter);
        return { node, text, start, words, duration: Math.min(1640, words.length * 47 + 250), size: -1 };
      }),
    }));
    let inside = false,
      frame = 0,
      last = null,
      time = 0,
      phase = -1,
      cycle = 0;
    function draw() {
      let t = time,
        i = 0;
      while (i + 1 < timings.length && t >= timings[i]) t -= timings[i++];
      if (phase !== i) {
        phase = i;
        el.dataset.phase = hubs[i].dataset.node;
        el.dataset.cycle = String(cycle);
        hubs.forEach((hub, n) => {
          hub.classList.toggle('now', n === i);
          hub.classList.toggle('passed', n < i);
          caption[n].classList.toggle('shown', n === i);
          if (n !== i) {
            for (const [layer] of artwork[n].layers) layer.classList.remove('arrived');
            for (const [node] of artwork[n].changes) node.classList.remove('updated');
          }
        });
        paths.forEach(({ glow, arrow }, n) => {
          glow.style.strokeDashoffset = n < i ? 0 : 1;
          glow.classList.toggle('sent', n < i);
          arrow.classList.toggle('sent', n < i);
        });
      }
      for (const [layer, at] of artwork[i].layers) layer.classList.toggle('arrived', t >= at);
      for (const [node, at] of artwork[i].changes) node.classList.toggle('updated', t >= at);
      for (const phrase of artwork[i].phrases) {
        const size = Math.ceil(clamp((t - phrase.start - 140) / phrase.duration) * phrase.words.length);
        if (phrase.size === size) continue;
        phrase.size = size;
        phrase.node.classList.toggle('typing', size < phrase.words.length);
        phrase.text.textContent = phrase.words.slice(0, size);
      }
      const path = paths[i],
        run = clamp(1 - (timings[i] - t) / 1020);
      dot.hidden = !path || !run;
      if (path && run) {
        const portion = run * run * (3 - 2 * run);
        const p = path.track.getPointAtLength(path.length * portion);
        path.glow.style.strokeDashoffset = 1 - portion;
        const size = Math.min(1, Math.sin(run * Math.PI) * 2.1);
        dot.style.transform = `translate3d(${p.x}px,${p.y}px,0) translate(-50%,-50%) scale(${size})`;
      }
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
      layout();
      draw();
      sync();
    }
    new ResizeObserver(layout).observe(map);
    new IntersectionObserver(([entry]) => {
      inside = entry.isIntersecting;
      sync();
    }).observe(el);
    document.addEventListener('visibilitychange', sync);
    document.addEventListener('relais:navigate', reset);
    reduce.addEventListener('change', reset);
    reset();
  }
  for (const el of document.querySelectorAll('[data-reel]')) illustration(el);
  // A direct link can be laid out before the transcript folds into one caption.
  const hash = location.hash;
  const target = document.getElementById(hash.slice(1));
  if (target?.hasAttribute('data-guide-anchor') && target.id !== 'demo-question') {
    const restore = () =>
      requestAnimationFrame(() => {
        if (location.hash === hash) target.scrollIntoView({ block: 'start' });
      });
    restore();
    window.addEventListener('pageshow', restore, { once: true });
  }
})();
