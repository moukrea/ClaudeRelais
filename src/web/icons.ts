const paths = {
  settings:
    'M10 2h4l.6 2.7 1.8.8 2.4-1.6 2.9 2.9-1.6 2.4.8 1.8 2.1.5v3L20.9 15l-.8 1.8 1.6 2.4-2.9 2.9-2.4-1.6-1.8.8L14 24h-4l-.6-2.7-1.8-.8-2.4 1.6-2.9-2.9 1.6-2.4L3.1 15 1 14.5v-3l2.1-.5.8-1.8-1.6-2.4 2.9-2.9 2.4 1.6 1.8-.8zM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  copy: 'M8 8h12v13H8zM4 16V3h12',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0',
  moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
  monitor: 'M2 4h20v13H2zM8 21h8m-4-4v4',
  terminal: 'm4 6 6 6-6 6m8 0h8',
  search: 'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM15.5 15.5 21 21',
  tickets:
    'M4 5h16a1 1 0 0 1 1 1v4a2 2 0 0 0 0 4v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4a2 2 0 0 0 0-4V6a1 1 0 0 1 1-1Zm11 0v2m0 4v2m0 4v2',
  box: 'm12 3 9 5-9 5-9-5 9-5Zm-9 5v9l9 5 9-5V8m-9 5v9',
  layers: 'M12 3 2 8l10 5 10-5-10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5',
  inbox: 'M3 13 6 5h12l3 8v6H3v-6Zm0 0h5l1 3h6l1-3h5',
  logout: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  pause: 'M9 5v14m6-14v14',
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  left: 'm15 6-6 6 6 6',
  arrow: 'M3 12h17m-7-7 7 7-7 7',
  close: 'M5 5l14 14m0-14L5 19',
  check: 'M5 12l5 5L20 6',
  refresh: 'M20 5v6h-6m6 0a8 8 0 1 0-1.6 6',
  filter:
    'M3 6h8m4 0h6M3 12h2m4 0h12M3 18h11m4 0h3M15 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M9 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  link: 'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
  clip: 'm20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L14.5 7.5',
  lock: 'M6 10h12v10H6zm2 0V7a4 4 0 0 1 8 0v3m-4 4v2',
  point: 'M21 11a9 8 0 0 1-9 8H5l-3 2 1.5-6A9 8 0 1 1 21 11ZM12 7v4m0 3v.1',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  sort: 'M8 4v16m-4-4 4 4 4-4m4-12v16m-4-12 4-4 4 4',
};
export function icon(name: keyof typeof paths, size = 17) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
