import {
  stateLabels,
  reasonLabels,
  intermediate,
  type Ticket,
  type Detail,
  type List,
} from '../core/types.js';
import { type Options } from './options.js';
const clean = (text: string) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
export const line = (t: Ticket) =>
  [
    t.id,
    t.project,
    t.ready
      ? 'Prêt'
      : t.blocked && t.state === 'open'
        ? 'Bloqué'
        : intermediate(t) && t.state === 'delivered'
          ? 'Assemblé'
          : stateLabels[t.state],
    t.bundle ? 'Chantier ' + t.bundle + ' (' + t.step + '/' + t.steps + ')' : '',
    t.title,
    t.stale ? 'Poste sans signal depuis plus de 2 min' : '',
    t.claim ? t.claim.account + ' sur ' + t.claim.label : '',
  ]
    .filter(Boolean)
    .join(' · ');
export function print(o: Options, data: unknown) {
  if (o.has('json')) {
    console.log(JSON.stringify(data));
    return;
  }
  if (data === undefined || data === null) return;
  if (typeof data === 'string') {
    console.log(clean(data));
    return;
  }
  if (typeof data !== 'object') {
    console.log(data);
    return;
  }
  if (Array.isArray(data)) {
    if (data.length === 0) console.log('Aucun résultat.');
    else if (data.every((x) => typeof x === 'string')) console.log(clean(data.join('\n')));
    else console.table(data);
    return;
  }
  if ('tickets' in data && Array.isArray(data.tickets)) {
    const list = data as List;
    if (!list.total) console.log('Aucun ticket.');
    const groups = Map.groupBy(list.tickets, (t) => t.topic);
    for (const [name, ts] of groups) {
      console.log('\n' + clean(name));
      for (const t of ts) {
        console.log(clean('  ' + line(t)));
        if (o.has('findings'))
          for (const [k, item] of (t.findings ?? []).entries())
            console.log(clean('    ' + (k + 1) + ' · ' + item));
        if (t.point)
          console.log(clean('    ' + reasonLabels[t.point.kind] + ' · ' + t.point.text.slice(0, 320)));
      }
    }
    if (list.total > list.tickets.length)
      console.log(
        'Affichés ' +
          list.tickets.length +
          ' sur ' +
          list.total +
          ' · --offset ' +
          (list.offset + list.tickets.length),
      );
    return;
  }
  if (('ticket' in data && typeof data.ticket === 'object') || 'criteria' in data) {
    const t = ('ticket' in data ? data.ticket : data) as Ticket;
    console.log(clean(line(t)));
    if (t.point) {
      console.log(clean(reasonLabels[t.point.kind] + ' · ' + t.point.text));
      for (const [k, x] of t.point.choices.entries()) console.log(k + 1, clean(x));
      if (t.point.recommendation) console.log(clean('Recommandation · ' + t.point.recommendation));
    }
    if ('ticket' in data) {
      const details = data as Detail;
      console.log(
        clean(
          [
            'Périmètre · ' + t.scope.join(', '),
            'Critères · ' + t.criteria,
            'Preuve · ' + t.proof + ' · ' + t.risk,
            t.plan ? 'Plan · ' + t.plan : '',
            ...(t.findings ?? []).map(
              (s, k) =>
                'Découverte ' +
                (k + 1) +
                ' · ' +
                s +
                (details.followups?.[k + 1] ? ' → ' + details.followups[k + 1] : ''),
            ),
            t.evidence ? 'Résultat · ' + t.evidence.summary : '',
            t.evidence ? 'Commit · ' + t.evidence.sha : '',
            t.evidence?.assumptions.length ? 'Hypothèses · ' + t.evidence.assumptions.join('\n') : '',
            t.depends.length ? 'Dépendances · ' + t.depends.join(' ') : '',
            t.hidden ? t.hidden + ' dépendance(s) masquée(s)' : '',
            t.link,
            t.delivery,
            t.usage.requests
              ? 'Mesure · ' +
                t.usage.requests +
                ' requêtes · ' +
                t.usage.usd.toFixed(4) +
                ' $ équivalent API'
              : '',
            t.calls?.patch
              ? t.calls.worker
                ? 'Express · reprise avec outils'
                : 'Express · correction directe tentée'
              : '',
            t.calls?.partial
              ? 'Mesure incomplète · une session a été interrompue sans coût confirmé.'
              : '',
            ...details.events
              .filter((e) => e.action !== 'usage')
              .slice(0, 20)
              .map(
                (e) =>
                  '#' +
                  e.rev +
                  ' ' +
                  e.actor +
                  ' / ' +
                  e.device +
                  ' · ' +
                  (e.action === 'migrate' ? 'Historique importé' : e.action + ' · ' + e.detail),
              ),
          ]
            .filter(Boolean)
            .join('\n'),
        ),
      );
    }
    if (t.state === 'approval' && t.point?.kind === 'delivery')
      console.log(
        'Lire avec claude-relais diff ' +
          t.id +
          ' puis claude-relais approve ' +
          t.id +
          ' --commit ' +
          t.evidence?.sha,
      );
    if (t.state === 'waiting' && t.point?.kind === 'plan')
      console.log('Valider avec claude-relais approve ' + t.id);
    if (t.state === 'open') console.log('Lancer avec claude-relais go ' + t.id);
    if (t.state === 'landing') console.log('Livrer avec claude-relais land ' + t.id);
    if (t.state === 'delivered' && t.findings?.length && !('ticket' in data))
      console.log('Découvertes à consulter avec claude-relais show ' + t.id);
    if (t.state === 'review')
      console.log(
        t.point?.kind === 'return'
          ? 'Après lecture du diff · claude-relais review ' +
              t.id +
              ' --manual --commit ' +
              t.evidence?.sha +
              ' --summary "Avis détaillé"'
          : 'Relecture indépendante avec claude-relais review ' + t.id,
      );
    if (t.state === 'paused' && t.point?.kind === 'machine' && t.evidence)
      console.log('Rejouer les preuves avec claude-relais recheck ' + t.id);
    if (t.state === 'approval' && t.point?.kind === 'forge')
      console.log('Vérifier la fusion avec claude-relais sync ' + t.id);
    return;
  }
  for (const [key, value] of Object.entries(data))
    console.log(
      clean(key + ' · ' + (typeof value === 'object' ? JSON.stringify(value) : String(value))),
    );
}
