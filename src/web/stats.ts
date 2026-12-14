import type { CostRow, Usage } from '../core/types.js';
import { icon } from './icons.js';
const number = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const money = (n: number) =>
  n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) + ' $';
const count = (u: Usage) => u.input + u.read + u.write5 + u.write60 + u.output;
const sum = (values: CostRow[], fn: (v: CostRow) => number) => values.reduce((n, x) => n + fn(x), 0);
const routeName = (s: CostRow['route']) => (s === 'express' ? 'Express' : 'Confié');
function stat(title: string, total: string, description: string) {
  return `<article><span>${title}</span><strong>${total}</strong><small>${description}</small></article>`;
}
export function measures(rows: CostRow[], tag: (project: string) => string) {
  const tokens = sum(rows, (x) => count(x.usage)),
    usd = sum(rows, (x) => x.usage.usd),
    reqs = sum(rows, (x) => x.usage.requests),
    measured = sum(rows, (x) => x.measured);
  const peak = Math.max(0, ...rows.map((x) => x.usage.peak));
  const read = sum(rows, (x) => x.usage.read),
    written = sum(rows, (x) => x.usage.write5 + x.usage.write60),
    output = sum(rows, (x) => x.usage.output);
  const bars = [
    { label: 'Entrée sans cache', n: tokens - read - written - output },
    { label: 'Cache relu', n: read },
    { label: 'Cache écrit', n: written },
    { label: 'Sortie', n: output },
  ];
  let from = 0;
  const graph = bars
    .map(({ label, n }, k) => {
      const start = from;
      from += n;
      return `<rect x="${start}" y="0" width="${n}" height="10" class="tone${k}"><title>${label} · ${number(n)}</title></rect>`;
    })
    .join('');
  if (!rows.length || !measured)
    return `<div class="empty">${icon('pulse', 30)}<h2>Aucune consommation mesurée</h2><p>Les sessions liées à un ticket apparaîtront ici après leur première mesure.</p></div>`;
  return `<div class="figures">
    ${stat('Équivalent API', money(usd), 'Cumul des exécutions')}
    ${stat('Tokens', number(tokens), number(reqs) + ' requêtes')}
    ${stat('Tickets mesurés', number(measured) + ' / ' + number(sum(rows, (x) => x.total)), sum(rows, (x) => x.delivered) === 1 ? '1 livré ou assemblé' : number(sum(rows, (x) => x.delivered)) + ' livrés ou assemblés')}
    ${stat('Pic de contexte', peak ? number(peak) : '—', 'Sur une requête')}
  </div>
  <section class="volumes" aria-label="Répartition des tokens"><h2>Répartition des tokens</h2>
  ${tokens ? `<svg viewBox="0 0 ${tokens} 10" preserveAspectRatio="none" aria-hidden="true">${graph}</svg>` : ''}
  <ul>${bars.map(({ label, n }, k) => `<li><b class="tone${k}"></b>${label} <strong>${number(n)}</strong></li>`).join('')}</ul>
  <p>Les lectures du cache comptent dans le volume. Leur part en tokens diffère de leur part dans le coût.</p></section>
  <h2>Par projet et parcours</h2>
  <section class="measures">
    <div class="costRow th"><span>Projet</span><span>Parcours</span><span>Mesurés</span><span>Requêtes</span><span>Tokens</span><span>Équiv. API</span></div>
    ${rows
      .map(
        (x) => `<button class="costRow" data-cost="${x.project}" data-route="${x.route}">
      <span>${tag(x.project)}</span><span>${routeName(x.route)}</span><span data-label="Mesurés">${number(x.measured)} / ${number(x.total)}</span>
      <span data-label="Requêtes">${number(x.usage.requests)}</span><span data-label="Tokens">${number(count(x.usage))}</span>
      <strong>${money(x.usage.usd)}</strong></button>`,
      )
      .join('')}
  </section>
  <p class="fineprint">Choisissez une ligne pour retrouver les tickets du parcours. Les montants indiqués par Claude Code excluent les conversations libres et les consultations. Les exécutions interrompues peuvent rester incomplètes. Le quota d’abonnement peut être calculé différemment.</p>`;
}
