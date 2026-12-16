import type { CoordinationCost, CostRow, DeviceUsage, Project, Usage } from '../core/types.js';
import { icon as i } from './icons.js';
import { money, num, qty, routeName, tr } from './i18n.js';
import { projectTag, safe } from './ui.js';

const count = (u: Usage) => u.input + u.read + u.write5 + u.write60 + u.output;
const sum = (values: CostRow[], fn: (v: CostRow) => number) => values.reduce((n, x) => n + fn(x), 0);
function stat(title: string, total: string, description: string) {
  return `<article class="card"><span>${title}</span><strong>${total}</strong><small>${description}</small></article>`;
}
export function deviceSummary(data: DeviceUsage | undefined) {
  if (!data)
    return `<p class="fineprint">${tr('Compteurs du poste indisponibles.', 'Device totals unavailable.')}</p>`;
  if (!data.tokens && !data.partial) return '';
  const rows = [
    { label: tr('Conversations', 'Chats'), n: data.chat },
    { label: tr('Implémentation', 'Implementation'), n: data.implementation },
    { label: tr('Plans et revues', 'Planning and review'), n: data.review },
    { label: tr('Consultations', 'Consultations'), n: data.consultation },
  ];
  let start = 0;
  const segments = rows
    .map(({ label, n }, k) => {
      const x = start;
      start += n;
      return `<rect x="${x}" y="0" width="${n}" height="10" class="tone${k}"><title>${label} · ${num(n)}</title></rect>`;
    })
    .join('');
  return `<section class="card volumes device-usage">
  <div><h2>${tr('Sur ce poste', 'On this device')}</h2><span><strong>${num(data.tokens)} tokens</strong> · ${qty(data.requests, 'requête', 'request')}</span></div>
  ${data.tokens ? `<svg aria-hidden="true" viewBox="0 0 ${data.tokens} 10" preserveAspectRatio="none">${segments}</svg>` : ''}
  <ul>${rows.map(({ label, n }, k) => `<li><b class="tone${k}"></b>${label}<strong>${num(n)}</strong></li>`).join('')}</ul>
  <p>${data.live ? tr('Conversation en cours incluse.', 'Includes this chat in progress.') : tr('Sessions terminées.', 'Completed sessions.')} ${tr('Les sessions locales et les tickets peuvent se recouper. Évitez d’additionner les deux totaux.', 'Local sessions and ticket runs can overlap. Adding the totals can count the same work twice.')} ${data.partial ? tr('Mesure partielle.', 'Partial measurement.') : ''}</p>
  </section><h2>${tr('Exécution des tickets', 'Ticket runs')}</h2>`;
}
function coordination(rows: CostRow[], delivered: number) {
  if (!rows.some((row) => row.coordination)) return '';
  const total = (key: keyof CoordinationCost) => sum(rows, (x) => x.coordination?.[key] ?? 0);
  const replies = total('replyRuns'),
    steps = total('workspaceSteps'),
    requests = total('projectRequests');
  const values = [
    [tr('Questions posées', 'Questions asked'), num(total('questions'))],
    [tr('En attente', 'Waiting'), num(total('waiting'))],
    [tr('Renvois pour trop de questions', 'Stops for too many questions'), num(total('returned'))],
    [
      tr('Livrés après question', 'Delivered after a question'),
      num(total('deliveredWithQuestion')) + ' / ' + num(delivered),
    ],
  ];
  return `<section class="card volumes coordination">
    <h2>${tr('Questions et reprises', 'Questions and resumes')}</h2>
    <ul>${values.map(([label, value], k) => `<li><b class="tone${k}"></b>${label}<strong>${value}</strong></li>`).join('')}</ul>
    ${steps || requests ? `<p>${tr('Tickets de chantier d’espace', 'Workspace plan tickets')} <strong>${num(steps)}</strong> · ${tr('Demandes entre projets', 'Cross-project requests')} <strong>${num(requests)}</strong></p>` : ''}
    ${
      replies
        ? `<p class="replyStats"><strong>${i('pulse', 15)} ${qty(replies, 'reprise', 'resume')}</strong> · ${qty(total('replyRequests'), 'requête', 'request')} · ${num(total('replyTokens'))} tokens (${tr('dont', 'including')} ${num(total('replyCacheReads'))} ${tr('relus en cache', 'from cache')}) · ${money(total('replyUsd'))}${total('replyPartial') ? ' · ' + tr('relevé partiel', 'partial data') : ''}</p>
    <p>${tr('Première exécution après chaque réponse, travail effectué compris. Ces tokens figurent déjà dans le total. La veille et les alertes ne font aucun appel à Claude.', 'First run after each reply, including the work it did. These tokens are already in the total. Monitoring and alerts make no Claude calls.')}</p>`
        : `<p>${tr('Aucune reprise mesurée. La veille et les alertes ne font aucun appel à Claude.', 'No resumes measured. Monitoring and alerts make no Claude calls.')}</p>`
    }
  </section>`;
}
export function measures(rows: CostRow[], projects: Project[]) {
  const tokens = sum(rows, (x) => count(x.usage)),
    usd = sum(rows, (x) => x.usage.usd),
    reqs = sum(rows, (x) => x.usage.requests),
    measured = sum(rows, (x) => x.measured),
    delivered = sum(rows, (x) => x.delivered);
  const peak = Math.max(0, ...rows.map((x) => x.usage.peak));
  const read = sum(rows, (x) => x.usage.read),
    written = sum(rows, (x) => x.usage.write5 + x.usage.write60),
    output = sum(rows, (x) => x.usage.output);
  const bars = [
    { label: tr('Entrée sans cache', 'Uncached input'), n: tokens - read - written - output },
    { label: tr('Cache relu', 'Cache reads'), n: read },
    { label: tr('Cache écrit', 'Cache writes'), n: written },
    { label: tr('Sortie', 'Output'), n: output },
  ];
  let from = 0;
  const graph = bars
    .map(({ label, n }, k) => {
      const start = from;
      from += n;
      return `<rect x="${start}" y="0" width="${n}" height="10" class="tone${k}"><title>${label} · ${num(n)}</title></rect>`;
    })
    .join('');
  const tried = sum(rows, (x) => x.tried ?? 0),
    inline = sum(rows, (x) => x.inline ?? 0),
    fallback = sum(rows, (x) => x.fallback ?? 0),
    single = sum(rows, (x) => x.single ?? 0),
    partial = sum(rows, (x) => x.partial ?? 0);
  const activity = coordination(rows, delivered);
  if (!rows.length || (!measured && !partial && !tried && !inline && !activity))
    return `<div class="empty"><span class="tile-icon">${i('pulse', 24)}</span><h2>${tr('Aucune consommation mesurée', 'No usage measured yet')}</h2><p>${tr('Les sessions liées à un ticket apparaîtront ici après leur première mesure.', 'Sessions attached to tickets will appear here after their first measurement.')}</p></div>`;
  const labels = [
    tr('Projet', 'Project'),
    tr('Parcours', 'Route'),
    tr('Mesurés', 'Measured'),
    tr('Requêtes', 'Requests'),
    'Tokens',
    tr('Équiv. API', 'API cost'),
  ];
  return `<div class="figures">
    ${stat(tr('Équivalent API', 'API equivalent'), measured ? money(usd) : '—', partial ? tr('Coût partiel', 'Partial cost') + ' · ' + qty(partial, 'ticket') : tr('Hors conversation', 'Excludes chats'))}
    ${stat('Tokens', num(tokens), qty(reqs, 'requête', 'request'))}
    ${stat(
      tr('Tickets mesurés', 'Measured tickets'),
      num(measured) + ' / ' + num(sum(rows, (x) => x.total)),
      num(delivered) +
        tr(delivered > 1 ? ' livrés ou assemblés' : ' livré ou assemblé', ' delivered or assembled'),
    )}
    ${stat(tr('Pic de contexte', 'Peak context'), peak ? num(peak) : '—', tr('Sur une requête', 'In one request'))}
  </div>
  <section class="card volumes"><h2>${tr('Répartition des tokens', 'Token breakdown')}</h2>
  ${tokens ? `<svg viewBox="0 0 ${tokens} 10" preserveAspectRatio="none" aria-hidden="true">${graph}</svg>` : ''}
  <ul>${bars.map(({ label, n }, k) => `<li><b class="tone${k}"></b>${label} <strong>${num(n)}</strong></li>`).join('')}</ul>
  <p>${tr('Les lectures du cache comptent dans le volume. Leur part en tokens diffère de leur part dans le coût.', 'Cache reads count toward volume. Their share of tokens differs from their share of cost.')}</p>
  ${inline ? `<p class="expressStats"><strong>${i('bolt', 15)} ${tr('Depuis la conversation', 'From chat')}</strong> · ${qty(inline, 'ticket')} · ${tr('Aucun appel distinct pour coder. La conversation est comptée sur le poste.', 'No separate implementation call. Chat usage is measured on the device.')}</p>` : ''}
  ${tried ? `<p class="expressStats"><strong>${i('bolt', 15)} ${tr('Correction directe', 'Direct patch')}</strong> · ${qty(tried, 'tentative', 'attempt')} · ${qty(fallback, 'reprise', 'retry', 'retries')} ${tr('avec outils', 'with tools')} (${num((fallback / tried) * 100)} %) · ${qty(single, 'livraison', 'delivery', 'deliveries')} ${tr('en une requête', 'in one request')}</p>` : ''}
  </section>
  ${activity}
  <section class="by-project"><h2>${tr('Par projet et parcours', 'By project and route')}</h2>
  <div class="panel measures">
    <div class="costRow th">${labels.map((l) => `<span>${l}</span>`).join('')}</div>
    ${rows
      .map(
        (x) => `<button class="costRow" data-cost="${safe(x.project)}" data-route="${safe(x.route)}">
      <span class="projectCol">${projectTag(projects.find((p) => p.id === x.project))}</span><span>${routeName(x.route)}</span>
      <span data-label="${labels[2]}">${num(x.measured)} / ${num(x.total)}</span>
      <span data-label="${labels[3]}">${num(x.usage.requests)}</span><span data-label="${labels[4]}">${num(count(x.usage))}</span>
      <strong>${money(x.usage.usd)}</strong></button>`,
      )
      .join('')}
  </div></section>
  <p class="fineprint">${tr(
    'Choisissez une ligne pour retrouver les tickets du parcours. Les montants indiqués par Claude Code excluent les conversations libres et les consultations. Les exécutions interrompues peuvent rester incomplètes. Le quota d’abonnement peut être calculé différemment.',
    'Select a row to see its tickets. The amounts reported by Claude Code exclude free-form chats and consultations. Interrupted runs may have incomplete measurements. Your plan may calculate usage differently.',
  )}</p>`;
}
