import { ui, language, serviceMessage } from '../local/i18n.js';
import {
  stateLabelsFr,
  reasonLabelsFr,
  decisionText,
  eventText,
  proofLabelsFr,
  roleLabelsFr,
  stateLabels,
  reasonLabels,
  intermediate,
  type Ticket,
  type Detail,
  type List,
} from '../core/types.js';
import { type Options } from './options.js';
const clean = (text: string) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
function display(key: string, value: unknown): unknown {
  if (key === 'notice') return serviceMessage(String(value));
  if (language() !== 'fr') return value;
  if (typeof value === 'boolean') return value ? ui('yes') : ui('no');
  if (typeof value === 'string') {
    if (key === 'role' && Object.hasOwn(roleLabelsFr, value))
      return roleLabelsFr[value as keyof typeof roleLabelsFr];
    if (key === 'state' && Object.hasOwn(stateLabelsFr, value))
      return stateLabelsFr[value as keyof typeof stateLabelsFr];
    if (key === 'proof' && Object.hasOwn(proofLabelsFr, value))
      return proofLabelsFr[value as keyof typeof proofLabelsFr];
    if (key === 'risk' || key === 'effort') return serviceMessage(value);
    if (key === 'kind' && value === 'device') return ui('device');
    if (key === 'action') return eventText(value, '', 'fr').name;
  }
  if (
    typeof value === 'number' &&
    ['created', 'updated', 'expires', 'at', 'acceptedAt', 'noteAt'].includes(key) &&
    value > 1e11
  )
    return new Date(value).toLocaleString('fr-FR');
  return value;
}
function tableRow(row: unknown) {
  if (!row || typeof row !== 'object' || language() === 'en') return row;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [serviceMessage(k), display(k, v)]));
}
export const line = (t: Ticket) =>
  [
    t.id,
    t.project,
    t.workspacePlan &&
      t.workspacePlan.id + ' · ' + t.workspacePlan.position + '/' + t.workspacePlan.size,
    t.point?.kind === 'request' && ui('Project request'),
    t.state === 'paused' && !t.point && t.lastAnswer && ui('Reply received'),
    t.ready
      ? ui('Ready')
      : t.blocked && t.state === 'open'
        ? ui('Blocked')
        : intermediate(t) && t.state === 'delivered'
          ? ui('Assembled')
          : (language() === 'fr' ? stateLabelsFr : stateLabels)[t.state],
    t.bundle ? ui('Bundle ') + t.bundle + ' (' + t.step + '/' + t.steps + ')' : '',
    t.title,
    t.stale ? ui('No heartbeat from the device for over 2 min') : '',
    t.claim ? t.claim.account + ui(' on ') + t.claim.label : '',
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
    if (data.length === 0) console.log(ui('No results.'));
    else if (data.every((x) => typeof x === 'string')) console.log(clean(data.join('\n')));
    else console.table(data.map(tableRow));
    return;
  }
  if ('tickets' in data && Array.isArray(data.tickets)) {
    const list = data as List;
    if (!list.total) console.log(ui('No tickets.'));
    const groups = Map.groupBy(list.tickets, (t) => t.topic);
    for (const [name, ts] of groups) {
      console.log('\n' + clean(name));
      for (const t of ts) {
        console.log(clean('  ' + line(t)));
        if (o.has('findings'))
          for (const [k, item] of (t.findings ?? []).entries())
            console.log(clean('    ' + (k + 1) + ' · ' + item));
        if (t.point)
          console.log(
            clean(
              '    ' +
                (language() === 'fr' ? reasonLabelsFr : reasonLabels)[t.point.kind] +
                ' · ' +
                decisionText(t.point, language()).text.slice(0, 320),
            ),
          );
      }
    }
    if (list.total > list.tickets.length)
      console.log(
        ui('Showing ') +
          list.tickets.length +
          ui(' of ') +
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
      console.log(
        clean(
          (language() === 'fr' ? reasonLabelsFr : reasonLabels)[t.point.kind] +
            ' · ' +
            decisionText(t.point, language()).text,
        ),
      );
      for (const [k, x] of decisionText(t.point, language()).choices.entries())
        console.log(k + 1, clean(x));
      if (t.point.recommendation) console.log(clean(ui('Recommendation · ') + t.point.recommendation));
    }
    if ('ticket' in data) {
      const details = data as Detail;
      console.log(
        clean(
          [
            ui('Scope · ') + t.scope.join(', '),
            ui('Criteria · ') + t.criteria,
            ui('Evidence · ') + display('proof', t.proof) + ' · ' + display('risk', t.risk),
            t.plan ? 'Plan · ' + t.plan : '',
            ...(t.findings ?? []).map(
              (s, k) =>
                ui('Finding ') +
                (k + 1) +
                ' · ' +
                s +
                (details.followups?.[k + 1] ? ' → ' + details.followups[k + 1] : ''),
            ),
            t.evidence ? ui('Result · ') + t.evidence.summary : '',
            t.evidence ? 'Commit · ' + t.evidence.sha : '',
            t.evidence?.assumptions.length
              ? ui('Assumptions · ') + t.evidence.assumptions.join('\n')
              : '',
            t.depends.length ? ui('Dependencies · ') + t.depends.join(' ') : '',
            t.hidden ? t.hidden + ui(' hidden dependency or dependencies') : '',
            t.link,
            t.delivery,
            t.usage.requests
              ? ui('Usage · ') +
                t.usage.requests +
                ui(' requests · ') +
                t.usage.usd.toFixed(4) +
                ui(' USD API equivalent')
              : '',
            t.calls?.patch
              ? t.calls.worker
                ? ui('Express · fallback with tools')
                : ui('Express · direct patch attempted')
              : '',
            t.calls?.partial
              ? ui('Incomplete usage · a session stopped before its cost was confirmed.')
              : '',
            ...details.events
              .filter((e) => e.action !== 'usage')
              .slice(0, 20)
              .map((e) => {
                const event = eventText(e.action, e.detail, language());
                return (
                  '#' +
                  e.rev +
                  ' ' +
                  e.actor +
                  ' / ' +
                  e.device +
                  ' · ' +
                  (e.action === 'migrate' ? ui('Imported history') : event.name + ' · ' + event.detail)
                );
              }),
          ]
            .filter(Boolean)
            .join('\n'),
        ),
      );
    }
    if (t.state === 'approval' && t.point?.kind === 'delivery')
      console.log(
        ui('Read with claude-relais diff ') +
          t.id +
          ui(' then claude-relais approve ') +
          t.id +
          ' --commit ' +
          t.evidence?.sha,
      );
    if (t.state === 'waiting' && t.point?.kind === 'plan')
      console.log(ui('Approve with claude-relais approve ') + t.id);
    if (t.state === 'open') console.log(ui('Start with claude-relais go ') + t.id);
    if (t.state === 'landing') console.log(ui('Deliver with claude-relais land ') + t.id);
    if (t.state === 'delivered' && t.findings?.length && !('ticket' in data))
      console.log(ui('Read findings with claude-relais show ') + t.id);
    if (t.state === 'review')
      console.log(
        t.point?.kind === 'return'
          ? ui('After reviewing the diff · claude-relais review ') +
              t.id +
              ' --manual --commit ' +
              t.evidence?.sha +
              ui(' --summary "Detailed review"')
          : ui('Independent review with claude-relais review ') + t.id,
      );
    if (t.state === 'paused' && t.point?.kind === 'machine' && t.evidence)
      console.log(ui('Rerun checks with claude-relais recheck ') + t.id);
    if (t.state === 'approval' && t.point?.kind === 'forge')
      console.log(ui('Check the merge with claude-relais sync ') + t.id);
    return;
  }
  for (const [key, value] of Object.entries(data))
    console.log(
      clean(
        serviceMessage(key) +
          ' · ' +
          (typeof value === 'object' ? JSON.stringify(value) : String(display(key, value))),
      ),
    );
}
