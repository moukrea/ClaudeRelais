import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { ensure, slug } from '../core/foundation.js';
import { help, Options } from './options.js';
import { print } from './output.js';
const actions = new Set([
  'go',
  'stop',
  'launch',
  'plan',
  'retire',
  'release',
  'reopen',
  'recover',
  'recheck',
  'consult',
  'runs',
  'show',
  'diff',
  'edit',
  'note',
  'red',
  'check',
  'finish',
  'follow',
  'review',
  'land',
  'sync',
  'answer',
  'correct',
  'approve',
]);
const commands = new Set([
  ...actions,
  'init',
  'doctor',
  'verify',
  'setup',
  'tune',
  'profile',
  'profiles',
  'login',
  'logout',
  'usage',
  'topics',
  'stats',
  'bench',
  'report',
  'demo',
  'lab',
  'admin',
  'projects',
  'whoami',
  'dashboard',
  'web-code',
  'ticket',
  'chantier',
  'queue',
  'quick',
  'inbox',
  'status',
  'triage',
  'store',
  'list',
  'help',
  'version',
  'lead',
]);
export async function main(args: string[]) {
  const first = args[0];
  if (first === '__mcp') return (await import('../local/mcp.js')).pipeMcp(args[1]!);
  if (first === '__hook') return (await import('../local/hooks.js')).hook(args[1]!);
  if (first === '--version' || first === 'version') {
    console.log('claude-relais 0.1.0');
    return;
  }
  if (first === 'help' || args.includes('--help') || first === '-h') {
    console.log(help);
    return;
  }
  const cmd = first && commands.has(first) ? first : 'lead';
  const av = first === cmd ? args.slice(1) : args;
  if (process.env.RELAIS_CHILD)
    throw new Error('Dans une session gérée, utiliser les outils MCP Relais.');
  if (cmd === 'lead') {
    const take = (key: string) => {
      const index = av.indexOf(key);
      if (index === -1) return false;
      av.splice(index, 1);
      return true;
    };
    const opts = {
      dry: take('--dry-run'),
      full: take('--full'),
      direct: take('--direct'),
      delegate: take('--delegate'),
      fresh: take('--fresh'),
      journal: take('--journal'),
      args: av,
    };
    const { connect } = await import('../local/client.js'),
      c = await connect();
    try {
      return await (await import('../local/lead.js')).lead(c, opts);
    } finally {
      c.close();
    }
  }
  const o = new Options(av);
  if (o.has('manual') || o.has('background')) {
    ensure(
      (['go', 'quick', 'ticket', 'answer', 'approve'].includes(cmd) ||
        (cmd === 'review' &&
          o.has('manual') &&
          o.has('commit') &&
          o.has('summary') !== o.has('reason'))) &&
        (!['answer', 'approve'].includes(cmd) || o.has('start')) &&
        !(o.has('manual') && o.has('background')) &&
        !(o.has('background') && o.has('retry')),
      400,
      'Le mode manuel ou en arrière-plan exige une commande de lancement compatible.',
    );
  }
  if (cmd === 'review' && !o.has('manual'))
    ensure(
      !o.has('commit') && !o.has('summary') && !o.has('reason'),
      400,
      'Ajouter --manual pour transmettre un avis humain.',
    );
  if (o.has('dry-run'))
    ensure(
      ['go', 'quick', 'ticket'].includes(cmd) || (cmd === 'store' && o.args[0] === 'deploy'),
      400,
      'Simulation indisponible pour cette commande. Aucun lancement.',
    );
  if (o.has('no-run'))
    ensure(
      ['quick', 'ticket'].includes(cmd) && !o.has('start'),
      400,
      'Utiliser --no-run uniquement pour un nouveau ticket sans --start.',
    );
  if (o.has('budget')) o.num('budget', 0, 0.01, 1000);
  ensure(
    !o.has('start') || ['ticket', 'quick', 'chantier', 'approve', 'answer'].includes(cmd),
    400,
    'Commande incompatible avec --start',
  );
  if (o.has('profile') && cmd !== 'login') process.env.RELAIS_PROFILE = o.get('profile');
  if (cmd === 'lab') return print(o, (await import('../local/lab.js')).lab());
  if (cmd === 'topics') {
    const { topics } = await import('../local/topics.js');
    ensure(
      o.args.length <= 1 && !(o.has('stdin') && o.has('save')),
      400,
      'Utiliser topics [sujet] [--save texte | --stdin]',
    );
    ensure(!o.has('stdin') || !process.stdin.isTTY, 400, 'Envoyer une note sur l’entrée standard.');
    const result = topics(o.args[0], o.has('stdin') ? readFileSync(0, 'utf8') : o.get('save'));
    if (o.has('json')) return print(o, result);
    if (Array.isArray(result))
      return print(
        o,
        result.map((row) => ({
          sujet: row.topic,
          session: row.session,
          pic: row.peak,
          note: row.hasNote ? 'oui' : '—',
          activité: row.updated ? new Date(row.updated).toLocaleString('fr-FR') : '—',
        })),
      );
    print(
      o,
      result.topic +
        ' · ' +
        (result.noteAt ? new Date(result.noteAt).toLocaleString('fr-FR') : 'Sans note'),
    );
    if (result.note) print(o, result.note);
    return print(
      o,
      result.sessions.map((row) => ({
        session: row.session,
        courante: row.session === result.latest ? 'oui' : '',
        pic: row.peak ?? '—',
        activité:
          row.last || row.started ? new Date(row.last ?? row.started!).toLocaleString('fr-FR') : '—',
      })),
    );
  }
  if (cmd === 'report') {
    const { report } = await import('../local/report.js');
    return print(o, report(JSON.parse(readFileSync(o.need(0, 'fichier du banc'), 'utf8'))));
  }
  if (cmd === 'bench') {
    ensure(
      o.has('real') && o.has('budget'),
      400,
      'Le banc consomme le quota Claude. Préciser --real --budget USD.',
    );
    const home =
      process.env.RELAIS_HOME ??
      join(process.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'claude-relais');
    const path = join(home, 'machine.json');
    const dedicated = existsSync(path) && JSON.parse(readFileSync(path, 'utf8')).dedicated === true;
    await (
      await import('../local/bench.js')
    ).bench({
      runs: o.num('runs', 1, 1, 10),
      budget: o.num('budget', 0, 1, 1000),
      destination: o.get('output') ?? 'relais-bench-' + Date.now() + '.json',
      model: o.get('model') ?? 'opus',
      only: o.get('only'),
      arms: o.get('arms'),
      dedicated,
    });
    return;
  }
  if (cmd === 'usage') {
    ensure(
      !o.has('audit') || (!o.has('relais') && !o.args.length),
      400,
      '--audit nécessite les transcripts Claude. Choisir --days, --session ou --file.',
    );
    ensure(
      [o.has('days'), o.has('file'), o.has('session'), !!o.args.length].filter(Boolean).length <= 1,
      400,
      'Choisir une période, un fichier, une session ou un ticket.',
    );
    if (o.has('relais')) {
      ensure(
        !o.args.length && !o.has('session') && !o.has('file'),
        400,
        'Choisir le bilan Relais ou une session en particulier.',
      );
      const { breakdown } = await import('../local/meter.js');
      const data = await breakdown(
        Date.now() - o.num('days', 7, 1, 3650) * 86400000,
        o.has('project') ? slug(o.get('project')) : undefined,
      );
      if (o.has('json')) return print(o, data);
      if (!data.rows.length)
        console.log('Aucune exécution Relais enregistrée dans ce profil sur cette période.');
      else
        console.table(
          [...data.rows, { label: 'Total', ...data.total }].map((m) => ({
            source: m.label,
            sessions: m.sessions,
            reprises: m.resumes,
            requêtes: m.usage.requests,
            tokens: m.tokens,
            cacheRelu: m.usage.read,
            pic: m.usage.peak || '—',
            échecs: m.failed,
            incomplets: m.partial,
            USDconnus: m.usage.usd?.toFixed(5) ?? '—',
          })),
        );
      console.log(
        'Mesures locales par date de lancement. Les montants connus excluent les conversations et les appels sans coût retourné.',
      );
      if (data.unreadable) console.log(data.unreadable + ' ligne(s) illisible(s) ignorée(s).');
      return;
    }
    const { claudeDir, transcript, profile } = await import('../local/usage.js');
    if (o.args[0]) {
      const { connect } = await import('../local/client.js'),
        c = await connect();
      try {
        print(o, (await c.get(o.args[0])).ticket.usage);
      } finally {
        c.close();
      }
      return;
    }
    const path = o.has('session')
      ? transcript(o.get('session')!)
      : o.has('file')
        ? resolve(o.get('file')!)
        : claudeDir();
    ensure(path && existsSync(path), 404, 'Aucun transcript à cet emplacement');
    const report = await profile(
      path,
      o.has('file') || o.has('session') ? 0 : Date.now() - o.num('days', 7, 1, 3650) * 86400000,
      o.has('audit'),
    );
    if (o.has('json')) print(o, report);
    else {
      console.table(
        [
          ['Sessions', report.main],
          ['Sous-contextes', report.subagents],
          ['Total', report.total],
        ].map(([label, entry]) => {
          const x = entry as typeof report.main,
            u = x.usage;
          return {
            source: label,
            contextes: x.contexts,
            requêtes: u.requests,
            entrée: u.input,
            sortie: u.output,
            lecture: u.read,
            écriture5m: u.write5,
            écriture1h: u.write60,
            total: x.totalTokens,
            pic: u.peak,
            TTL: x.suggestedTTL,
          };
        }),
      );
      console.log(
        report.duplicates +
          ' doublons exclus · ' +
          report.ignored +
          ' lignes ignorées · aucun tarif appliqué',
      );
      if (report.outputs) {
        const x = report.total;
        const percent = x.totalTokens ? ((100 * x.tokensFrom100k) / x.totalTokens).toFixed(1) : '0';
        console.log(
          'À partir de 100 000 tokens · ' +
            x.requestsFrom100k +
            ' requêtes · ' +
            percent +
            ' % du volume · ' +
            x.returnsOver1hFrom100k +
            ' retours après plus d’une heure',
        );
        console.log(
          'Pauses de plus de 5 min à 1 h · ' +
            x.gapsFrom5mTo1h +
            ' sur ' +
            x.gaps +
            ' intervalles. Au-delà d’une heure · ' +
            x.gapsOver1h,
        );
        if (x.returnsOver1hFrom100k)
          console.log(
            'Au retour sur un gros sujet froid, comparer la reprise complète à une note actualisée avec --fresh.',
          );
        if (report.outputs.tools.length) {
          console.table(
            report.outputs.tools.map((r) => ({
              outil: r.tool,
              résultats: r.calls,
              erreurs: r.failed,
              caractères: r.characters,
              max: r.largest,
              '> 8 000': r.over8000,
              répétés: r.repeated,
              caractèresRépétés: r.repeatedCharacters,
            })),
          );
          console.log(
            'Texte des outils dans les transcripts, hors médias. Répétitions exactes dès 1 024 caractères par outil dans un même contexte. Ces caractères ne mesurent ni les tokens ni un gain.',
          );
          for (const tip of report.outputs.tips) console.log('· ' + tip);
        } else console.log('Aucun résultat d’outil lisible dans cette sélection.');
      }
    }
    return;
  }
  let demo: string | undefined;
  if (cmd === 'demo') {
    ensure(['fr', 'en'].includes(o.get('lang') ?? 'fr'), 400, 'Choisir --lang fr ou --lang en.');
    demo = mkdtempSync(join(tmpdir(), 'relais-demo-'));
    process.env.RELAIS_HOME = demo;
    process.env.RELAIS_PROFILE = 'local';
    process.env.RELAIS_DEVICE = o.get('lang') === 'en' ? 'Studio' : 'Atelier';
  }
  const { admin, configure, signIn, profiles, logout } = await import('./admin.js');
  if (cmd === 'setup') return print(o, await configure(o));
  if (cmd === 'login') return print(o, await signIn(o));
  if (cmd === 'profiles' || cmd === 'profile') return print(o, profiles(o));
  const { init, doctor, tune } = await import('./init.js');
  if (cmd === 'doctor') return print(o, doctor(o));
  if (cmd === 'tune') return print(o, tune(o));
  const { connect } = await import('../local/client.js');
  const c = await connect(demo ? 'camille' : undefined);
  try {
    if (cmd === 'demo' || cmd === 'dashboard') {
      if (demo)
        await (await import('../local/demo.js')).examples(c, o.get('lang') === 'en' ? 'en' : 'fr');
      await (
        await import('../local/dashboard.js')
      ).dashboard(c, o.num('port', demo ? 0 : 8788, 0, 65535), o.has('open'), demo ? 'demo' : 'local');
      return;
    }
    if (cmd === 'store') {
      const { store } = await import('./store.js');
      return print(o, await store(c, o));
    }
    const { create, chantier, listing, onTicket, triage, queue } = await import('./tickets.js');
    if (actions.has(cmd)) return print(o, await onTicket(c, cmd, o));
    switch (cmd) {
      case 'init':
        return print(o, await init(c, o));
      case 'verify': {
        const { identify } = await import('./init.js'),
          { recipe } = await import('../local/config.js');
        const id = identify(o);
        ensure(
          (await c.me()).projects.some((p) => p.id === id),
          404,
          'Projet introuvable',
        );
        return print(o, await (await import('../local/gates.js')).verifyRecipe(id, recipe(id)));
      }
      case 'whoami':
        return print(o, (await c.me()).actor);
      case 'stats': {
        const query = new URLSearchParams({
          project: o.get('project') ?? '',
          space: o.get('space') ?? '',
          days: String(o.num('days', 0, 0, 3650)),
        });
        const rows = await c.request<import('../core/types.js').CostRow[]>('/api/usage?' + query);
        const { tokens } = await import('../local/usage.js');
        return print(
          o,
          o.has('json')
            ? rows
            : rows.map((x) => ({
                projet: x.project,
                parcours: x.route,
                tickets: x.total,
                mesurés: x.measured,
                essaisExpress: x.tried,
                reprisAvecOutils: x.fallback,
                livrésEnUnAppel: x.single,
                incomplets: x.partial,
                requêtes: x.usage.requests,
                tokens: tokens(x.usage),
                USD: x.usage.usd.toFixed(5),
              })),
        );
      }
      case 'projects':
        return print(o, (await c.me()).projects);
      case 'admin':
        return print(o, await admin(c, o));
      case 'web-code':
        return print(o, await c.request('/api/auth/code', {}));
      case 'logout':
        return print(o, await logout(c));
      case 'ticket':
      case 'quick':
        return print(o, await create(c, o, cmd === 'quick'));
      case 'chantier':
        return print(o, await chantier(c, o));
      case 'queue':
        return print(o, await queue(c, o));
      case 'status':
      case 'list':
      case 'inbox':
        return print(o, await listing(c, o, cmd === 'inbox'));
      case 'triage':
        return print(o, await triage(c, o));
      default:
        throw new Error('Commande inconnue');
    }
  } finally {
    c.close();
    if (demo) rmSync(demo, { recursive: true, force: true });
  }
}
