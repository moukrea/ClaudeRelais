/* A single interaction layer for both local and hosted surfaces. Native selects
   supply the labels, values and change events even when the menus are enhanced. */
(() => {
  'use strict';
  const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const clamp = (x, max) => Math.max(8, Math.min(x, max - 8));
  const rect = (el) => el.getBoundingClientRect();
  const active = '[aria-pressed=true],[aria-current],label:has(input:checked)';
  const element = (tag, cls, role) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (role) node.setAttribute('role', role);
    return node;
  };
  // The dashboard replaces the navigation along with its data. Remember its
  // position within the track so the labels never slide or stretch with it.
  const positions = new Map();
  function align(track, smooth) {
    const target = track.querySelector(active);
    let pill = track.querySelector(':scope > .rail-indicator');
    if (!target || !target.offsetWidth) {
      if (pill) pill.hidden = true;
      return;
    }
    const key = track.dataset.rail || track;
    const before = positions.get(key);
    if (!pill) {
      pill = element('span', 'rail-indicator');
      pill.setAttribute('aria-hidden', 'true');
      track.append(pill);
      track.classList.add('has-rail');
    }
    pill.hidden = false;
    const name =
      target.dataset.action ??
      target.dataset.state ??
      target.getAttribute('href') ??
      target.querySelector('input')?.value ??
      target;
    const after = {
      transform: `translate(${target.offsetLeft}px, ${target.offsetTop}px)`,
      width: target.offsetWidth + 'px',
      height: target.offsetHeight + 'px',
    };
    if (
      before &&
      before.pill === pill &&
      before.name === name &&
      Object.keys(after).every((k) => after[k] === before.style[k])
    )
      return;
    const ongoing = before?.pill.isConnected && before.pill.getAnimations()[0];
    const moving = Boolean(ongoing);
    const start = moving ? getComputedStyle(before.pill) : before?.style;
    const from = start && { transform: start.transform, width: start.width, height: start.height };
    // Counts arrive after the row of filters has been painted. Retarget an
    // in-flight marker when the labels resize, without a second full bounce.
    const duration =
      smooth && before?.name !== name
        ? 380
        : moving
          ? Math.max(0, ongoing.effect.getTiming().duration - (ongoing.currentTime ?? 0))
          : 0;
    pill.getAnimations().forEach((a) => a.cancel());
    Object.assign(pill.style, after);
    // WebKit can deliver a cached query's change event one frame late.
    // Read the current preference before starting a new animation.
    if (duration && from && !reducedMotion()?.matches) {
      pill.animate([from, after], { duration, easing: 'cubic-bezier(.3,1.25,.5,1)' });
    }
    positions.set(key, { name, style: after, pill });
  }
  const resize = new ResizeObserver((entries) => {
    const tracks = new Set(entries.map(({ target }) => target.closest('[data-rail]')));
    for (const track of tracks) if (track?.isConnected) align(track, false);
  });
  let tip, anchor, timer, menu;
  function hideTip() {
    clearTimeout(timer);
    tip?.remove();
    tip = anchor = null;
  }
  function showTip(el, delay) {
    if (!el?.dataset.tip || el.disabled || menu || anchor === el) return;
    hideTip();
    anchor = el;
    timer = setTimeout(() => {
      if (!el.isConnected || !el.offsetWidth || el.disabled || menu) return hideTip();
      tip = element('div', 'control-tip', 'tooltip');
      tip.textContent = el.dataset.tip;
      if (el.dataset.tipSub) {
        const small = element('small');
        small.textContent = el.dataset.tipSub;
        tip.append(small);
      }
      (el.closest('dialog[open]') || document.body).append(tip);
      const r = rect(el);
      const top = r.top - tip.offsetHeight - 8;
      tip.style.left =
        clamp(r.left + (r.width - tip.offsetWidth) / 2, innerWidth - tip.offsetWidth) + 'px';
      tip.style.top = clamp(top >= 8 ? top : r.bottom + 8, innerHeight - tip.offsetHeight) + 'px';
    }, delay);
  }
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'touch') showTip(e.target.closest('[data-tip]'), 280);
  });
  document.addEventListener('pointerout', (e) => {
    if (anchor && !anchor.contains(e.relatedTarget)) hideTip();
  });
  document.addEventListener('focusin', (e) => {
    if (e.target.matches(':focus-visible')) showTip(e.target.closest('[data-tip]'), 0);
  });
  document.addEventListener('focusout', (e) => {
    hideTip();
    if (menu?.trigger === e.target) closeMenu();
  });
  function closeMenu() {
    if (!menu) return;
    menu.trigger.setAttribute('aria-expanded', 'false');
    menu.trigger.removeAttribute('aria-activedescendant');
    menu.trigger.removeAttribute('aria-controls');
    menu.list.remove();
    menu = null;
  }
  function highlight(index, keyboard) {
    const { list, trigger } = menu;
    list.children[menu.index]?.classList.remove('highlight');
    const item = list.children[index];
    if (!item) return;
    item.classList.toggle('highlight', keyboard);
    trigger.setAttribute('aria-activedescendant', item.id);
    menu.index = index;
    const bottom = item.offsetTop + item.offsetHeight + 6;
    if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    if (item.offsetTop < list.scrollTop + 6) list.scrollTop = item.offsetTop - 6;
  }
  function commit(index) {
    const { select, trigger } = menu;
    if (!select.options[index] || select.options[index].disabled) return;
    closeMenu();
    trigger.focus({ preventScroll: true });
    if (select.selectedIndex === index) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function openMenu(select, trigger, keyboard) {
    closeMenu();
    hideTip();
    trigger.focus({ preventScroll: true });
    const list = element('div', 'control-menu', 'listbox');
    list.id = select.id + '-menu';
    list.setAttribute('aria-label', trigger.getAttribute('aria-label'));
    for (const [i, opt] of [...select.options].entries()) {
      const row = element('div', '', 'option');
      row.id = list.id + '-' + i;
      const label = element('b');
      label.textContent = opt.label;
      row.append(label);
      if (opt.lang) row.lang = opt.lang;
      row.setAttribute('aria-selected', String(opt.selected));
      if (opt.disabled) row.setAttribute('aria-disabled', 'true');
      row.addEventListener('click', () => commit(i));
      list.append(row);
    }
    // Focus stays on the combobox throughout, including touch taps.
    list.addEventListener('mousedown', (event) => event.preventDefault());
    list.addEventListener('pointermove', () =>
      list.querySelector('.highlight')?.classList.remove('highlight'),
    );
    menu = { list, trigger, select, index: select.selectedIndex, typed: '', time: 0 };
    // Keep the list in its landmark. The top layer lets it escape a
    // transforming page, enclosing scroll area or narrow toolbar.
    if (list.showPopover) {
      list.popover = 'manual';
      (trigger.closest('dialog[open], main, header') || document.body).append(list);
      list.showPopover();
    } else (trigger.closest('dialog[open]') || document.body).append(list);
    positionMenu();
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', list.id);
    highlight(select.selectedIndex, keyboard);
  }
  function positionMenu() {
    hideTip();
    if (!menu) return;
    const { trigger, list } = menu;
    const r = rect(trigger);
    if (!r.width || r.bottom <= 0 || r.top >= innerHeight) return closeMenu();
    list.style.minWidth = Math.min(innerWidth - 16, Math.max(128, r.width)) + 'px';
    const below = innerHeight - r.bottom - 12,
      above = r.top - 12;
    const flip = Math.min(360, list.scrollHeight) > below && above > below;
    list.style.maxHeight = Math.min(360, Math.max(48, flip ? above : below)) + 'px';
    list.style.left = clamp(r.left, innerWidth - list.offsetWidth) + 'px';
    list.style.top =
      clamp(flip ? r.top - 4 - list.offsetHeight : r.bottom + 4, innerHeight - list.offsetHeight) + 'px';
  }
  function pickerKeys(e, select, trigger) {
    const { key } = e;
    if (e.ctrlKey || e.metaKey || e.isComposing || key === 'Tab') {
      closeMenu();
      return;
    }
    const arrow = key === 'ArrowDown' || key === 'ArrowUp';
    const accept = key === ' ' || key === 'Enter';
    const printable = key.length === 1 && !e.altKey;
    if (!arrow && !accept && !printable && !['Home', 'End'].includes(key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!menu) {
      openMenu(select, trigger, true);
      if (accept || arrow) return;
    }
    if (accept) return commit(menu.index);
    const options = [...select.options];
    const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
    if (!enabled.length) return;
    if (printable) {
      const now = performance.now();
      const c = key.toLocaleLowerCase();
      menu.typed = now - menu.time < 700 && menu.typed !== c ? menu.typed + c : c;
      menu.time = now;
      const i = enabled.indexOf(menu.index) + (menu.typed.length === 1 ? 1 : 0);
      const found = [...enabled.slice(i), ...enabled.slice(0, i)].find((j) =>
        options[j].label.toLocaleLowerCase().startsWith(menu.typed),
      );
      if (found !== undefined) highlight(found, true);
      return;
    }
    const next = enabled.indexOf(menu.index) + (key === 'ArrowDown' ? 1 : -1);
    highlight(
      key === 'Home'
        ? enabled[0]
        : key === 'End'
          ? enabled.at(-1)
          : enabled[Math.max(0, Math.min(next, enabled.length - 1))],
      true,
    );
  }
  function enhance(select) {
    const wrapper = select.parentElement;
    let trigger = wrapper.querySelector('.picker-trigger');
    if (!trigger) {
      trigger = element('button', 'picker-trigger', 'combobox');
      trigger.type = 'button';
      trigger.id = select.id + '-trigger';
      trigger.setAttribute('aria-label', select.getAttribute('aria-label'));
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.append(element('span'));
      select.setAttribute('aria-hidden', 'true');
      select.tabIndex = -1;
      select.removeAttribute('aria-label');
      wrapper.append(trigger);
      trigger.addEventListener('click', () =>
        menu?.trigger === trigger ? closeMenu() : openMenu(select, trigger, false),
      );
      trigger.addEventListener('keydown', (e) => pickerKeys(e, select, trigger));
      select.addEventListener('change', () => enhance(select));
    }
    trigger.disabled = select.disabled;
    const label = select.selectedOptions[0]?.label || '';
    trigger.firstChild.textContent = label;
    wrapper.dataset.tip = trigger.getAttribute('aria-label');
    wrapper.dataset.tipSub = label;
  }
  document.addEventListener(
    'keydown',
    (event) => {
      hideTip();
      if (event.key === 'Escape' && menu) {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
      }
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      hideTip();
      if (menu && !menu.trigger.contains(event.target) && !menu.list.contains(event.target)) closeMenu();
    },
    true,
  );
  function dismiss() {
    hideTip();
    closeMenu();
  }
  document.addEventListener(
    'scroll',
    (event) => {
      if (!menu || event.target !== menu.list) positionMenu();
    },
    true,
  );
  window.addEventListener('blur', dismiss);
  window.addEventListener('resize', positionMenu);
  document.addEventListener('close', dismiss, true);

  function sync() {
    if (anchor && (!anchor.isConnected || !anchor.offsetWidth)) hideTip();
    if (menu && (!menu.trigger.isConnected || !menu.trigger.offsetWidth)) closeMenu();
    document.querySelectorAll('[data-picker] select').forEach(enhance);
    resize.disconnect();
    for (const track of document.querySelectorAll('[data-rail]')) {
      align(track, true);
      resize.observe(track);
      track.querySelectorAll('button,a,label').forEach((t) => resize.observe(t));
    }
    for (const [key, pos] of positions) if (!pos.pill.isConnected) positions.delete(key);
  }
  document.addEventListener('relais:paint', sync);
  document.addEventListener('DOMContentLoaded', sync);
  document.addEventListener('change', (event) => {
    const track = event.target.closest('[data-rail]');
    if (track) align(track, true);
  });
  reducedMotion()?.addEventListener?.('change', (event) => {
    if (event.matches)
      for (const { pill } of positions.values()) pill.getAnimations().forEach((a) => a.cancel());
  });
})();
