import { readFileSync } from 'node:fs';
import { icon } from './kit.mjs';

// The same little machines appear in the walkthrough and the question routes.
// Reuse the app's original ticket on the relay, down to its cut-outs.
const mark = readFileSync(new URL('../../assets/logo.svg', import.meta.url), 'utf8').replace(
  /^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g,
  '',
);
const shell = readFileSync(new URL('../../assets/squircle.svg', import.meta.url), 'utf8').match(
  /\bd="([^"]+)"/,
)[1];
const ramp = (id, colors, diagonal = false) =>
  `<linearGradient id="art-${id}" x2="${diagonal ? 1 : 0}" y2="1">${colors
    .split(' ')
    .map((color, i, stops) => `<stop offset="${i / (stops.length - 1)}" stop-color="#${color}"/>`)
    .join('')}</linearGradient>`;
const dot = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const symbol = (name, shape) =>
  `<symbol id="art-${name}" viewBox="0 0 120 112" overflow="visible">${shape}</symbol>`;

const display = `<rect x="14" y="12" width="92" height="72" rx="14" fill="url(#art-edge)"/>
  <rect x="14" y="9" width="92" height="70" rx="14" fill="url(#art-ivory)" stroke="#fff"/>
  <rect x="20" y="15" width="80" height="58" rx="9" fill="#141418"/>
  <rect x="22" y="17" width="76" height="53" rx="7" fill="url(#art-screen)"/>
  <path d="M22 29H98" stroke="#FFFFFF" stroke-opacity=".16"/>
  ${['ff815a', 'fcd577', '76dcac'].map((col, i) => dot(29 + i * 6, 23, 1.8, '#' + col)).join('')}
  <path d="M56 23H78" stroke="#ffffff" stroke-width="2" opacity=".23" stroke-linecap="round"/>
  <path d="M15 80H105L116 95Q117 102 110 102H10Q3 102 4 95Z" fill="url(#art-edge)"/>
  <path d="M16 79H104L115 93Q117 96 112 96H8Q3 96 5 93Z" fill="url(#art-ivory)" stroke="#fff"/>
  <path d="M20 84H100M16 89H104" stroke="#6b6969" stroke-dasharray="4.25 2.45" stroke-width="2.6"/>
  <path d="M50 95h20" stroke="#aca9a4" stroke-width="3" stroke-linecap="round"/>`;

export const artwork = `<svg aria-hidden="true" focusable="false" width="0" height="0" class="art-defs"><defs>
  ${ramp('ivory', 'ffffff f4f2eb c7c5c4', true)}
  ${ramp('edge', 'c0bdb4 716e6c 484752')}
  ${ramp('face', '444449 14141b', true)}
  ${ramp('screen', '45454d 24242a 1c1c23', true)}
  ${ramp('coral', 'ff9663 f26235 db4218', true)}
  ${ramp('red', 'db4b1f 8a270c')}
  ${symbol(
    'database',
    `<g stroke="#fff9" stroke-width="1">
    ${[68, 45, 22]
      .map(
        (
          y,
          i,
        ) => `<path d="M19 ${y}v17a41 13 0 0 0 82 0v-17Z" fill="url(#art-${i === 2 ? 'coral' : 'ivory'})"/>
    <ellipse cx="60" cy="${y}" rx="41" ry="13" fill="${i === 2 ? '#ffab80' : '#908e8d'}"/>
    ${dot(34, y + 19, 2.4, i === 2 ? '#fff' : '#626266')}${dot(43, y + 21, 2.4, i === 2 ? '#fff' : '#626266')}`,
      )
      .join('')}
    </g>`,
  )}
  ${symbol(
    'terminal',
    display +
      `<path d="m33 40 9 9-9 9" fill="none" stroke="#ff9067" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="49" y="55" width="18" height="3.5" rx="1.75" fill="#fffdf3"/>`,
  )}
  ${symbol(
    'board',
    display +
      `<path d="M30 37h15v25H30z" fill="#ff8c63" opacity=".92"/>
  <g stroke-width="3.5" stroke-linecap="round"><path d="M53 39h35M53 48h25M53 57h31" stroke="#eee"/>
  <path d="M53 48h14" stroke="#ffac84"/></g>`,
  )}
  ${symbol(
    'relais',
    `<g transform="translate(16 8) scale(.88)">
    <path d="${shell}" transform="translate(0 8)" fill="url(#art-red)"/>
    <path d="${shell}" fill="url(#art-coral)" stroke="#ffae85" stroke-width="1.5"/>
    <g color="white">${mark}</g>
  </g>`,
  )}
  ${symbol(
    'agent',
    `<g stroke-linecap="round">
    <g fill="url(#art-edge)">
      <path d="M42 79H78V94H42Z"/>
      <rect x="35" y="88" width="50" height="14" rx="7"/>
    </g>
    <rect x="30" y="86" width="60" height="12" rx="6" fill="url(#art-ivory)"/>
    <path d="M60 26V9" stroke="#a9a69d" stroke-width="4"/>
    ${dot(60, 8, 6, 'url(#art-coral)')}${dot(58, 6, 1.7, '#ffc397')}
    <rect x="6" y="39" width="108" height="32" rx="9" fill="url(#art-red)"/>
    <rect x="6" y="36" width="108" height="29" rx="9" fill="url(#art-coral)" stroke="#ffad86"/>
    <rect x="15" y="22" width="90" height="65" rx="24" fill="url(#art-edge)"/>
    <rect x="15" y="19" width="90" height="62" rx="24" fill="url(#art-ivory)" stroke="#fff"/>
    <rect x="23" y="30" width="74" height="42" rx="16" fill="#aaa8a1"/>
    <rect x="23" y="28" width="74" height="42" rx="16" fill="#131317"/>
    <rect x="25" y="30" width="70" height="37" rx="14" fill="url(#art-face)"/>
    <path d="M33 36q2-2 7-2h10" stroke="#fff" opacity=".22" stroke-width="2.5"/>
  </g>`,
  )}
  ${symbol(
    'checks',
    `<g transform="translate(4 7)">
    <rect x="14" y="12" width="84" height="85" rx="19" fill="url(#art-edge)"/>
    <rect x="14" y="7" width="84" height="84" rx="19" fill="url(#art-ivory)" stroke="#fff"/>
    <rect x="36" y="1" width="40" height="16" rx="6" fill="url(#art-coral)" stroke="#ffb394"/>
    <path d="M49 10h14" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>
    ${[31, 51, 71]
      .map(
        (
          y,
        ) => `<path d="M31 ${y}l4 4 8-9" fill="none" stroke="#20835a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M54 ${y}h26" stroke="#51515b" stroke-width="5" stroke-linecap="round"/>`,
      )
      .join('')}</g>`,
  )}
  ${symbol(
    'inbox',
    `<path d="M7 68 19 29Q20 24 26 24H94Q100 24 101 29L113 68Z" fill="#96928f"/>
    <path d="M14 68 25 31H95L106 68Z" fill="#343437"/>
    <g transform="rotate(-12 60 51)"><rect x="30" y="12" width="68" height="58" rx="7" fill="url(#art-ivory)"/>
      <path d="M44 27h39m-39 10h27" stroke="#726f6e" stroke-width="4" stroke-linecap="round"/></g>
    <path d="M8 61H41Q45 61 46 66C49 79 71 79 74 66Q75 61 79 61H112V88Q112 99 100 99H20Q8 99 8 88Z" fill="url(#art-edge)"/>
    <path d="M8 58H41Q45 58 46 63C49 76 71 76 74 63Q75 58 79 58H112V82Q112 93 100 93H20Q8 93 8 82Z" fill="url(#art-ivory)" stroke="white"/>
    ${dot(91, 26, 15, 'url(#art-coral)')}<path d="M91 18v9m0 6v.2" stroke="white" stroke-width="4" stroke-linecap="round"/>`,
  )}
  ${symbol(
    'cloud',
    `<path transform="translate(0 7)" d="M31 84a24 24 0 1 1-3-48A33 33 0 0 1 92 42a21 21 0 1 1 0 42Z" fill="#857e77"/>
    <path d="M31 84a24 24 0 1 1-3-48A33 33 0 0 1 92 42a21 21 0 1 1 0 42Z" fill="url(#art-ivory)" stroke="white"/>
    <path d="m46 53 14-8 14 8-14 8Zm0 10 14 8 14-8" stroke="#de5229" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
  )}
</defs></svg>`;
export function machine(kind) {
  return `<svg class="machine machine-${kind}" viewBox="0 0 120 112" aria-hidden="true">
    <use href="#art-${kind}"/>
    ${
      kind === 'agent'
        ? `<g class="eyes" stroke="#a1ffdc" stroke-width="7" stroke-linecap="round">
      <path d="M46 45v9M74 45v9"/></g><path class="sleepy" d="M41 51q5 5 10 0M69 51q5 5 10 0" fill="none" stroke="#a1ffdc" stroke-width="3" stroke-linecap="round"/>`
        : ''
    }
    ${kind === 'terminal' ? '<path class="cursor" d="M72 40v18" stroke="#ffccaf" stroke-width="3"/>' : ''}
  </svg>`;
}
const cable = (x, direction) => {
  const d = `M${x} 50h53c25 0 23 ${direction} 47 ${direction}s22 ${-direction} 47 ${-direction}h53`;
  return `<path class="cable" d="${d}"/><path class="pulse" pathLength="1" d="${d}"/>`;
};
export function journey(nodes) {
  return `<div class="journey" aria-hidden="true">
    <div class="pathway">
      <svg viewBox="0 0 600 100" preserveAspectRatio="none" class="wiring">
        ${cable(100, -19)}${cable(300, -19)}${cable(100, 19)}${cable(300, 19)}
      </svg>
      <span class="parcel">${['chat', 'tickets', 'help', 'check', 'branch', 'bolt'].map((name) => `<span data-parcel="${name}">${icon(name, 18)}</span>`).join('')}</span>
      ${nodes
        .map(
          ([kind, name, alternate]) => `<div class="station">
        <span class="aura"></span>
        <div class="device">${machine(kind)}${alternate ? machine(alternate) : ''}</div>
        <span class="station-name">${name}</span></div>`,
        )
        .join('')}
    </div>
  </div>`;
}
