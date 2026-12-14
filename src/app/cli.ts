import { ui, language, selectLanguage, dateLocale } from '../local/i18n.js';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { ensure, slug } from '../core/foundation.js';
import { englishHelp } from './help.js';
import { frenchHelp, Options } from './options.js';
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
  'where',
  'space',
  'guide',
  'whoami',
  'dashboard',
  'web-code',
  'ticket',
  'bundle',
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
  selectLanguage(args);
  const first = args[0] === 'chantier' ? 'bundle' : args[0];
  if (first === '__mcp') return (await import('../local/mcp.js')).pipeMcp(args[1]!);
  if (first === '__hook') return (await import('../local/hooks.js')).hook(args[1]!);
  if (first === '--version' || first === 'version') {
    console.log('claude-relais 0.1.0');
    return;
  }
  if (first === 'help' || args.includes('--help') || first === '-h') {
    console.log(language() === 'fr' ? frenchHelp : englishHelp);
    return;
  }
  const cmd = first && commands.has(first) ? first : 'lead';
  const av = first === cmd ? args.slice(1) : args;
  if (process.env.RELAIS_CHILD) throw new Error(ui('Use the Relais MCP tools in managed sessions.'));
  if (cmd === 'lead') {
    const profileIndex = av.findIndex((a) => a === '--profile' || a.startsWith('--profile='));
    if (profileIndex >= 0) {
      const separate = av[profileIndex] === '--profile';
      const entries = av.splice(profileIndex, separate ? 2 : 1);
      process.env.RELAIS_PROFILE = slug(separate ? entries[1] : entries[0]!.slice(10));
    }
    const take = (key: string) => {
      const index = av.indexOf(key);
      if (index === -1) return false;
      av.splice(index, 1);
      return true;
    };
    const direct = take('--direct'),
      delegate = take('--delegate'),
      manual = take('--no-delegate');
    ensure(!(delegate && (direct || manual)), 400, ui('Choose --delegate, --no-delegate or --direct.'));
    const opts = {
      dry: take('--dry-run'),
      full: take('--full'),
      direct,
      delegate: !direct && !manual,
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
      ui('Manual and background modes require a compatible launch command.'),
    );
  }
  if (cmd === 'review' && !o.has('manual'))
    ensure(
      !o.has('commit') && !o.has('summary') && !o.has('reason'),
      400,
      ui('Add --manual to submit a human review.'),
    );
  if (o.has('dry-run'))
    ensure(
      ['go', 'quick', 'ticket'].includes(cmd) || (cmd === 'store' && o.args[0] === 'deploy'),
      400,
      ui('Preview unavailable for this command. No job started.'),
    );
  if (o.has('no-run'))
    ensure(
      ['quick', 'ticket'].includes(cmd) && !o.has('start'),
      400,
      ui('Use --no-run only for new tickets without --start.'),
    );
  if (o.has('budget')) o.num('budget', 0, 0.01, 1000);
  ensure(
    !o.has('start') || ['ticket', 'quick', 'bundle', 'approve', 'answer'].includes(cmd),
    400,
    ui('This command does not support --start'),
  );
  if (o.has('profile') && cmd !== 'login') process.env.RELAIS_PROFILE = o.get('profile');
  if (cmd === 'guide') {
    const { guideLink, browser } = await import('../local/views.js');
    const url = guideLink();
    if (o.has('open') && !(await browser(new URL(url)))) console.error(ui('Open the link manually.'));
    return print(o, url);
  }
  if (cmd === 'space') {
    const { spaces, detachSpace } = await import('../local/config.js');
    if (!o.args.length || o.args[0] === 'list') return print(o, spaces());
    ensure(o.args[0] === 'detach', 400, ui('Use space list or space detach NAME [--apply].'));
    return print(o, detachSpace(o.need(1, ui('workspace name')), o.has('apply')));
  }
  if (cmd === 'lab') return print(o, (await import('../local/lab.js')).lab());
  if (cmd === 'topics') {
    const { topics } = await import('../local/topics.js');
    ensure(
      o.args.length <= 1 && !(o.has('stdin') && o.has('save')),
      400,
      ui('Use topics [topic] [--save text | --stdin]'),
    );
    ensure(!o.has('stdin') || !process.stdin.isTTY, 400, ui('Send a note through standard input.'));
    const result = topics(o.args[0], o.has('stdin') ? readFileSync(0, 'utf8') : o.get('save'));
    if (o.has('json')) return print(o, result);
    if (Array.isArray(result))
      return print(
        o,
        result.map((row) => ({
          [ui('topic')]: row.topic,
          session: row.session,
          [ui('peak')]: row.peak,
          note: row.hasNote ? ui('yes') : '—',
          [ui('activity')]: row.updated ? new Date(row.updated).toLocaleString(dateLocale()) : '—',
        })),
      );
    print(
      o,
      result.topic +
        ' · ' +
        (result.noteAt ? new Date(result.noteAt).toLocaleString(dateLocale()) : ui('No note')),
    );
    if (result.note) print(o, result.note);
    return print(
      o,
      result.sessions.map((row) => ({
        session: row.session,
        [ui('current')]: row.session === result.latest ? ui('yes') : '',
        [ui('peak')]: row.peak ?? '—',
        [ui('activity')]:
          row.last || row.started
            ? new Date(row.last ?? row.started!).toLocaleString(dateLocale())
            : '—',
      })),
    );
  }
  if (cmd === 'report') {
    const { report } = await import('../local/report.js');
    return print(o, report(JSON.parse(readFileSync(o.need(0, ui('benchmark file')), 'utf8'))));
  }
  if (cmd === 'bench') {
    ensure(
      o.has('real') && o.has('budget'),
      400,
      ui('This benchmark uses Claude quota. Specify --real --budget USD.'),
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
      ui('--audit requires Claude transcripts. Select --days, --session or --file.'),
    );
    ensure(
      [o.has('days'), o.has('file'), o.has('session'), !!o.args.length].filter(Boolean).length <= 1,
      400,
      ui('Choose a time range, file, session or ticket.'),
    );
    if (o.has('relais')) {
      ensure(
        !o.args.length && !o.has('session') && !o.has('file'),
        400,
        ui('Choose either a Relais report or a specific session.'),
      );
      const { breakdown } = await import('../local/meter.js');
      const data = await breakdown(
        Date.now() - o.num('days', 7, 1, 3650) * 86400000,
        o.has('project') ? slug(o.get('project')) : undefined,
      );
      if (o.has('json')) return print(o, data);
      if (!data.rows.length)
        console.log(ui('No Relais runs were recorded for this profile in the selected period.'));
      else
        console.table(
          [...data.rows, { label: 'Total', ...data.total }].map((m) => ({
            source: m.label,
            sessions: m.sessions,
            [ui('resumes')]: m.resumes,
            [ui('requests')]: m.usage.requests,
            tokens: m.tokens,
            [ui('cacheRead')]: m.usage.read,
            [ui('peak')]: m.usage.peak || '—',
            [ui('failures')]: m.failed,
            [ui('incomplete')]: m.partial,
            [ui('knownUSD')]: m.usage.usd?.toFixed(5) ?? '—',
          })),
        );
      console.log(
        ui(
          'Local usage by start date. Known costs exclude lead conversations and calls with unreported costs.',
        ),
      );
      if (data.unreadable) console.log(data.unreadable + ui(' unreadable line(s) skipped.'));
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
    ensure(path && existsSync(path), 404, ui('No transcript at this location'));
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
          [ui('Subcontexts'), report.subagents],
          ['Total', report.total],
        ].map(([label, entry]) => {
          const x = entry as typeof report.main,
            u = x.usage;
          return {
            source: label,
            [ui('contexts')]: x.contexts,
            [ui('requests')]: u.requests,
            [ui('input')]: u.input,
            [ui('output')]: u.output,
            [ui('read')]: u.read,
            [ui('write5m')]: u.write5,
            [ui('write1h')]: u.write60,
            total: x.totalTokens,
            [ui('peak')]: u.peak,
            TTL: x.suggestedTTL,
          };
        }),
      );
      console.log(
        report.duplicates +
          ui(' duplicates removed · ') +
          report.ignored +
          ui(' lines skipped · no prices applied'),
      );
      if (report.outputs) {
        const x = report.total;
        const percent = x.totalTokens ? ((100 * x.tokensFrom100k) / x.totalTokens).toFixed(1) : '0';
        console.log(
          ui('From 100,000 tokens · ') +
            x.requestsFrom100k +
            ui(' requests · ') +
            percent +
            ui(' % of all tokens · ') +
            x.returnsOver1hFrom100k +
            ui(' returns after more than one hour'),
        );
        console.log(
          ui('Breaks longer than 5 min up to 1 h · ') +
            x.gapsFrom5mTo1h +
            ui(' of ') +
            x.gaps +
            ui(' intervals. Over an hour · ') +
            x.gapsOver1h,
        );
        if (x.returnsOver1hFrom100k)
          console.log(
            ui(
              'When returning to a long, cold conversation, compare a full resume with an updated note using --fresh.',
            ),
          );
        if (report.outputs.tools.length) {
          console.table(
            report.outputs.tools.map((r) => ({
              [ui('tool')]: r.tool,
              [ui('results')]: r.calls,
              [ui('errors')]: r.failed,
              [ui('characters')]: r.characters,
              max: r.largest,
              '> 8 000': r.over8000,
              [ui('repeats')]: r.repeated,
              [ui('repeatedCharacters')]: r.repeatedCharacters,
            })),
          );
          console.log(
            ui(
              'Tool text in transcripts, excluding media. Exact repeats of at least 1,024 characters per tool in one context. Character counts do not measure tokens or savings.',
            ),
          );
          for (const tip of report.outputs.tips) console.log('· ' + tip);
        } else console.log(ui('No readable tool output in this selection.'));
      }
    }
    return;
  }
  let demo: string | undefined;
  if (cmd === 'demo') {
    demo = mkdtempSync(join(tmpdir(), 'relais-demo-'));
    process.env.RELAIS_HOME = demo;
    process.env.RELAIS_PROFILE = 'local';
    process.env.RELAIS_DEVICE = language() === 'en' ? 'Studio' : 'Atelier';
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
    if (
      !o.has('project') &&
      !o.has('space') &&
      !o.has('global') &&
      ['dashboard', 'stats', 'list', 'status', 'inbox', 'triage'].includes(cmd)
    ) {
      const { resolveScope } = await import('../local/scope.js');
      const scope = await resolveScope(c);
      if (scope.kind === 'ambiguous') throw new Error(scope.hint);
      if (scope.project) o.opts.set('project', [scope.project]);
      if (scope.space && (!scope.project || cmd === 'dashboard')) o.opts.set('space', [scope.space]);
    }
    if (cmd === 'demo' || cmd === 'dashboard') {
      if (demo) await (await import('../local/demo.js')).examples(c, language());
      await (
        await import('../local/dashboard.js')
      ).dashboard(c, o.num('port', demo ? 0 : 8788, 0, 65535), o.has('open'), demo ? 'demo' : 'local', {
        project: o.get('project'),
        space: o.get('space'),
      });
      return;
    }
    if (cmd === 'store') {
      const { store } = await import('./store.js');
      return print(o, await store(c, o));
    }
    const { create, bundle, listing, onTicket, triage, queue } = await import('./tickets.js');
    if (actions.has(cmd)) return print(o, await onTicket(c, cmd, o));
    switch (cmd) {
      case 'where': {
        const { describeScope, resolveScope, scopeLabel } = await import('../local/scope.js');
        const scope = await resolveScope(c),
          view = describeScope(scope);
        if (o.has('json')) return print(o, view);
        print(o, scopeLabel(scope));
        print(o, scope.root);
        if (scope.project && scope.space) print(o, ui('Workspace · ') + scope.space);
        for (const p of view.projects) print(o, '  ' + p.id + ' · ' + p.role + ' · ' + p.path);
        if (scope.hint) print(o, scope.hint);
        return;
      }
      case 'init':
        return print(o, await init(c, o));
      case 'verify': {
        const { identify } = await import('./init.js'),
          { recipe } = await import('../local/config.js');
        const id = identify(o);
        ensure(
          (await c.me()).projects.some((p) => p.id === id),
          404,
          'Project not found',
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
                [ui('project')]: x.project,
                [ui('route')]: x.route,
                tickets: x.total,
                [ui('measured')]: x.measured,
                [ui('fromChat')]: x.inline ?? 0,
                [ui('patchAttempts')]: x.tried,
                [ui('fallbacks')]: x.fallback,
                [ui('singleCall')]: x.single,
                [ui('incomplete')]: x.partial,
                [ui('requests')]: x.usage.requests,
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
      case 'bundle':
        return print(o, await bundle(c, o));
      case 'queue':
        return print(o, await queue(c, o));
      case 'status':
      case 'list':
        return print(o, await listing(c, o));
      case 'inbox':
        return await (await import('./inbox.js')).inbox(c, o, await listing(c, o, true));
      case 'triage':
        return print(o, await triage(c, o));
      default:
        throw new Error(ui('Unknown command'));
    }
  } finally {
    c.close();
    if (demo) rmSync(demo, { recursive: true, force: true });
  }
}
