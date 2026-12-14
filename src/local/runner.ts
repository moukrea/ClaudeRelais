import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { recordRun } from './meter.js';
import { active, inScope, intermediate, finale, type Ticket } from '../core/types.js';
import { ensure, list, str, ticketId } from '../core/foundation.js';
import { type Client } from './client.js';
import { type Recipe, recipe, root, write } from './config.js';
import { applyPacket, packet, type Packet } from './express.js';
import { dossier } from './dossier.js';
import {
  assertBase,
  assertRecipe,
  assertClean,
  at,
  ancestor,
  changes,
  checkedWork,
  currentBase,
  dirty,
  git,
  integrate,
  isTest,
  prepareTree,
  readWork,
  saveWork,
  sensitive,
  snapshot,
  workPath,
  type Work,
} from './git.js';
import { assertFrozen, check, recordRed, sandboxAvailable, setup } from './gates.js';
import { forgeInfo, publish } from './forge.js';
import { locked, notify, unmark } from './jobs.js';
import { type Args, type Tool, tool } from './mcp.js';
import { parseAnswer, resumeHere, runModel, support, type RunOptions } from './model.js';
import { profile, transcript } from './usage.js';

type Options = { manual?: boolean; budget?: number; retry?: boolean };
class IncompleteReview extends Error {}
const question =
  'Si un choix produit ou une information indispensable manque, arrête-toi avec {"question":"contexte et question","choices":["option 1","option 2"],"recommendation":"option et raison"}.';
const instructions = {
  plan:
    'Propose uniquement un plan court pour ce ticket sensible. Ne modifie rien. Réponds uniquement en JSON {"plan":"étapes et preuve"}. ' +
    question,
  review:
    'Relecture indépendante. Compare le diff fourni aux critères. Cherche les régressions et failles des tests. Toute incertitude bloquante ou partie critique non couverte doit faire échouer la revue. Réponds uniquement en JSON {"ok":true,"text":"analyse précise ou défauts bloquants"}.',
  worker:
    'Implémente ce seul ticket dans le dossier courant. Va au plus court sans affaiblir les tests. Les extraits sont cités. Aucun push ni commit. Ne demande pas de travail à une autre session. Réponds uniquement en JSON {"plan":"plan bref","summary":"résultat précis","assumptions":[]}. Laisse assumptions vide sauf décision produit ambiguë qui change le comportement demandé et exige réellement une validation. Ni constat, ni choix technique, ni cas hors contrat. Résumé en une phrase. ' +
    question,
};
const sanitize = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').slice(0, 1200);
const localOnly = 'Voir le journal local de ce poste.';
const ticketLimit = (t: Ticket, r: Recipe, opts: Options) =>
  Math.min(r.budget, opts.budget ?? r.budget) - t.usage.usd;
function workTools(w: Work, t: Ticket, r: Recipe, signal: AbortSignal, redFile: string): Tool[] {
  const tools = [
    tool(
      'check',
      'Vérifie le code courant avec la recette, retourne seulement les échecs.',
      {},
      [],
      async () => {
        const result = await check(w, t, r, false, signal);
        return 'Vert · ' + result.sha.slice(0, 12);
      },
    ),
  ];
  if (t.proof === 'tests' && !w.red)
    tools.push(
      tool(
        'red',
        'Lance le test avant le correctif et le gèle si le défaut est reproduit.',
        {},
        [],
        async () => {
          const message = await recordRed(w, t, r, signal);
          write(redFile, w.red?.files ?? []);
          return message;
        },
      ),
    );
  return tools;
}
function workPrompt(t: Ticket, w: Work) {
  const test =
    t.proof === 'tests' && !w.red
      ? 'Écris uniquement le test, appelle mcp__relais__red, puis corrige le code.'
      : 'Ne modifie aucun test gelé.';
  const gate =
    t.route === 'express'
      ? 'Le lanceur vérifie à ta sortie. Utilise check seulement en cas de doute.'
      : 'Appelle mcp__relais__check avant de rendre le résultat. Corrige les échecs.';
  if (t.route === 'express')
    return (
      'Modifie uniquement ce qui est demandé. Résultat JSON bref {"summary":"une phrase","assumptions":[]}. Laisse assumptions vide sauf ambiguïté produit réelle qui nécessite une validation. ' +
      question +
      ' ' +
      test +
      ' ' +
      gate
    );
  return (
    instructions.worker +
    '\n' +
    test +
    ' ' +
    gate +
    ' Si tu rencontres un défaut distinct en chemin, ne le traite pas. Ajoute éventuellement "findings" au JSON, liste de cinq constats au plus, brefs, vérifiables et sans secret.'
  );
}
function validateRecipe(r: Recipe, t: Ticket) {
  ensure(
    r.check || r.regression,
    400,
    'Recette sans vérification. Configurer --check ou --regression avec init.',
  );
  ensure(t.proof !== 'tests' || r.check, 400, 'Le parcours rouge puis vert exige une commande check');
  ensure(
    t.proof !== 'regression' || r.regression,
    400,
    'La non-régression exige une commande --regression',
  );
  ensure(!t.bundle || r.regression, 400, 'Définir --regression pour vérifier le chantier complet');
  ensure(r.sandbox !== 'linux' || sandboxAvailable(), 400, 'bubblewrap indisponible sur ce poste.');
}
export function localDiff(t: Ticket) {
  const w = checkedWork(t);
  return git(w.path, ['diff', '--no-ext-diff', '--no-textconv', w.combinedBase ?? w.base, '--']);
}
export async function recover(c: Client, t: Ticket) {
  const me = await c.me();
  ensure(t.claim?.device === me.actor.device, 403, 'Reprise réservée au poste détenteur');
  unmark(t.id);
  let text = 'Processus arrêté. Examiner le worktree puis utiliser go.';
  if (readWork(t.id)) {
    const w = checkedWork(t);
    if (dirty(w.path)) text = 'Sauvegarde non vérifiée · ' + snapshot(w, 'Interruption, non vérifié');
  }
  if (!active(t)) return t;
  return c.change(t, 'incident', { text });
}

export class Runner {
  r: Recipe;
  private w!: Work;
  private signal!: AbortSignal;
  private followup = '';
  private abortWatch?: NodeJS.Timeout;
  private executing = false;
  constructor(
    public c: Client,
    public t: Ticket,
    public opts: Options = {},
  ) {
    this.r = recipe(t.project);
  }
  private async set(action: string, payload: Args = {}) {
    this.t = await this.c.change(this.t, action, payload);
    return this.t;
  }
  private async ensureOwnership() {
    const { ticket } = await this.c.get(this.t.id);
    ensure(
      ticket.rev === this.t.rev && ticket.claim?.device === this.c.profile.device && active(ticket),
      409,
      'Le ticket a changé. Arrêt de l’exécution.',
    );
    ensure(!this.signal.aborted, 409, 'Exécution interrompue');
  }
  private async call(role: 'worker' | 'plan' | 'review' | 'patch', fast?: Packet) {
    if (
      role === 'worker' &&
      this.t.session === this.w.session &&
      !resumeHere(this.w.session, this.w.lastRequest, this.w.peak, this.r.sessionTTL)
    )
      await this.set('session', { session: randomUUID() });
    const { t, w, r } = this;
    await this.ensureOwnership();
    const details = await this.c.get(t.id);
    const parents =
      role === 'review' && finale(t)
        ? (await this.c.list({ bundle: t.bundle })).tickets.filter((x) => x.id !== t.id)
        : await Promise.all(t.depends.map(async (id) => (await this.c.get(id)).ticket));
    const pack = fast
      ? { content: fast.prompt, path: undefined, pages: [], binary: false }
      : dossier(details, w, r, parents, role === 'review');
    let page = 0;
    const maxTurns = role === 'patch' ? 2 : role === 'worker' ? r.maxTurns : Math.min(r.maxTurns, 15);
    if (role === 'review' && (pack.binary || pack.pages.length >= maxTurns))
      throw new IncompleteReview(
        pack.binary
          ? 'Le diff contient des modifications binaires.'
          : 'Le diff dépasse le budget de lecture du relecteur.',
      );
    const more = role === 'review' && pack.pages.length > 0;
    const reviewTools = more
      ? [
          tool(
            'next_diff',
            'Lit le morceau suivant du diff sur le commit vérifié.',
            {},
            [],
            async () => {
              ensure(page < pack.pages.length, 409, 'Tout le diff a déjà été transmis.');
              return 'Diff · ' + (page + 1) + '/' + pack.pages.length + '\n' + pack.pages[page++];
            },
          ),
        ]
      : [];
    const resume =
      role === 'worker' &&
      t.session === w.session &&
      resumeHere(w.session, w.lastRequest, w.peak, r.sessionTTL);
    const user = role === 'worker' ? workPrompt(t, w) : role === 'patch' ? '' : instructions[role];
    const context = resume
      ? JSON.stringify({
          ticket: t.id,
          criteria: t.criteria,
          plan: t.plan,
          answer: t.lastAnswer,
          retry: this.followup,
        })
      : pack.content + '\n' + this.followup;
    const redFile = join(root(), 'jobs', t.id, 'frozen.json');
    write(redFile, w.red?.files ?? []);
    const quick =
      role === 'patch' ||
      (t.route === 'express' &&
        t.risk === 'low' &&
        !resume &&
        role === 'worker' &&
        r.sessionTTL === '1h' &&
        r.timeoutSeconds < 240);
    const options: RunOptions = {
      r: quick ? { ...r, sessionTTL: '5m' } : r,
      role,
      session: role === 'review' ? randomUUID() : t.session!,
      resume,
      cwd: w.path,
      name: t.id + ' ' + role,
      prompt:
        user +
        (more
          ? ' Le diff se poursuit en ' +
            pack.pages.length +
            ' morceaux. Appelle mcp__relais__next_diff pour chacun avant d’approuver.'
          : '') +
        '\n\n' +
        context,
      budget: ticketLimit(t, r, this.opts),
      signal: this.signal,
      tools: role === 'worker' ? workTools(w, t, r, this.signal, redFile) : reviewTools,
      redFile,
      context: pack.path,
      maxTurns,
    };
    const started = Date.now();
    const result = await runModel(options);
    const file = transcript(result.session);
    if (file) {
      try {
        const stats = await profile(file, started);
        if (stats.total.usage.requests) {
          const { usage } = stats.total;
          result.usage = { ...usage, usd: result.usage.usd, seconds: result.usage.seconds };
        }
      } catch {
        /* Usage from CLI remains available if the transcript format changes. */
      }
    }
    recordRun(t.id, {
      at: started,
      project: t.project,
      role,
      session: result.session,
      resume,
      characters: options.prompt.length,
      usage: result.usage,
      partial: !!result.partial,
      ok: !result.error,
    });
    await this.set('usage', { usage: result.usage, role, partial: !!result.partial });
    if (role === 'worker' && !result.partial) {
      w.session = result.session;
      w.lastRequest = Date.now();
      w.peak = result.usage.peak;
      saveWork(w);
    }
    if (result.error) throw new Error(result.error);
    if (role === 'patch') {
      try {
        return parseAnswer(result.response);
      } catch {
        return { needWorker: true };
      }
    }
    const answer = parseAnswer(result.response);
    if (more && answer.ok === true && page < pack.pages.length)
      throw new IncompleteReview(
        'Le relecteur a reçu ' +
          page +
          ' sur ' +
          pack.pages.length +
          ' morceaux supplémentaires du diff.',
      );
    return answer;
  }
  private async question(data: Args) {
    if (!data.question) return false;
    if (dirty(this.w.path)) snapshot(this.w, 'Question, non vérifié');
    await this.set('ask', {
      text: data.question,
      choices: data.choices,
      recommendation: data.recommendation,
    });
    return true;
  }
  private async implement() {
    if (!this.followup) {
      const fast = packet(this.t, this.w, this.r);
      if (fast) {
        const result = await this.call('patch', fast);
        await this.ensureOwnership();
        let accepted: ReturnType<typeof applyPacket> | undefined;
        if (!result.needWorker) {
          try {
            accepted = applyPacket(this.w, fast, result);
          } catch (e) {
            if (dirty(this.w.path) || at(this.w.path) !== fast.sha) throw e;
          }
        }
        if (accepted) {
          try {
            await this.submit(accepted.summary, accepted.assumptions);
            return;
          } catch (e) {
            if (!(e instanceof Error) || !e.message.startsWith('Preuve rouge')) throw e;
            this.followup = 'Correction initiale insuffisante. Sortie de test citée · ' + e.message;
          }
        }
        await this.set('session', { session: randomUUID() });
      }
    }
    const data = await this.call('worker');
    if (await this.question(data)) return;
    if (this.t.route !== 'express' && !this.t.plan)
      await this.set('plan', { text: str(data.plan, 1600) });
    const summary = str(data.summary, 2000),
      assumptions = list(data.assumptions ?? [], 8, 400);
    await this.ensureOwnership();
    const findings = Array.isArray(data.findings)
      ? data.findings
          .filter((x): x is string => typeof x === 'string' && !!x.trim())
          .slice(0, 5)
          .map((x) => sanitize(x).trim().slice(0, 400))
          .filter(Boolean)
      : [];
    await this.submit(summary, assumptions, false, findings);
  }
  private async submit(
    summary: string,
    assumptions: string[],
    forceApproval = false,
    findings: string[] = [],
  ) {
    const { w, t, r } = this;
    assertRecipe(w, t, recipe(t.project));
    const last = w.last;
    const unchanged = last && !dirty(w.path) && at(w.path) === last.sha;
    const full = !intermediate(t);
    const all =
      unchanged &&
      (!r.check || last.gates.includes('check') || r.check === r.regression) &&
      ((!full && t.proof !== 'regression') || !r.regression || last.gates.includes('regression'));
    const green = all ? last : await check(w, t, r, full, this.signal);
    assertClean(w, green.sha);
    assertFrozen(w);
    const individual = changes(w.path, w.base);
    // Removing existing test lines can invalidate much more than the changed file.
    const changedTests = individual.filter((f) => isTest(f, r));
    const testRemoved =
      changedTests.length > 0 &&
      git(w.path, ['diff', '--no-renames', '--numstat', '-z', w.base, 'HEAD', '--', ...changedTests])
        .split('\0')
        .some((line) => line && line.split('\t')[1] !== '0');
    const files = w.combinedBase ? changes(w.path, w.combinedBase) : individual;
    if (t.bundle && t.step! > 1) {
      for (const stage of (await this.c.list({ bundle: t.bundle })).tickets.filter(
        (v) => v.step! < t.step! && v.evidence?.red,
      )) {
        const test = checkedWork(stage).red;
        ensure(
          test &&
            test.sha === stage.evidence?.red &&
            !git(w.path, ['diff', '--name-only', '-z', test.sha, '--', ...test.files]),
          409,
          'Test gelé d’une étape précédente modifié',
        );
      }
    }
    const complete = !!(
      !forceApproval &&
      r.sensitive.length &&
      r.regression &&
      r.autoLand &&
      r.delivery === 'integration'
    );
    await this.set('submit', {
      ...green,
      base: w.combinedBase ?? w.base,
      summary,
      assumptions,
      findings,
      files,
      complete,
      high: testRemoved || sensitive(r, files) || individual.some((f) => !inScope(f, t.scope)),
      red: w.red?.sha,
    });
  }
  private async review() {
    const e = this.t.evidence!;
    assertClean(this.w, e.sha);
    try {
      const result = await this.call('review');
      assertClean(this.w, e.sha);
      await this.set('review', { sha: e.sha, ok: result.ok === true, text: str(result.text, 1600) });
    } catch (error) {
      if (!(error instanceof IncompleteReview)) throw error;
      assertClean(this.w, e.sha);
      await this.set('pending-review', {
        sha: e.sha,
        text: error.message + ' Relecture humaine complète requise sur ' + e.sha + '.',
      });
    }
  }
  private async land() {
    const { t, w, r } = this;
    ensure(t.state === 'landing' && t.evidence, 409, 'Validation ou preuve manquante');
    const sha = t.evidence.sha;
    await this.ensureOwnership();
    assertRecipe(w, t, recipe(t.project));
    assertClean(w, sha);
    assertFrozen(w);
    ensure(w.last?.sha === sha, 409, 'Preuve locale introuvable. Reprendre le ticket.');
    if (intermediate(t) || r.delivery === 'integration') {
      integrate(w, sha);
      await this.set('land', { sha, delivery: w.target.slice(11) });
    } else {
      assertBase(w);
      ensure(t.evidence.approval, 409, 'Accord humain requis avant publication.');
      const link = publish(w, t, r);
      await this.set('published', { sha, link });
    }
  }
  async sync(retry = false, reason?: string) {
    const { t, r } = this,
      w = checkedWork(t);
    assertRecipe(w, t, r);
    ensure(
      t.point?.kind === 'forge' && t.link && t.evidence && r.delivery !== 'integration',
      409,
      'Aucune fusion attendue',
    );
    const info = forgeInfo(w, r);
    ensure(
      info &&
        info.url === t.link &&
        info.sha === t.evidence.sha &&
        'refs/heads/' + info.base === w.baseRef,
      409,
      'Demande de fusion modifiée ou indisponible. Relecture requise.',
    );
    if (info.merged) return this.set('merged', { sha: t.evidence.sha, link: t.link, delivery: t.link });
    if (retry) {
      const states = [info.pipeline].flat().map((x) => String(x).toLowerCase());
      const failed = states.some((x) =>
        ['failure', 'failed', 'timed_out', 'error', 'action_required'].includes(x),
      );
      ensure(
        !info.closed && (failed || reason?.trim()),
        409,
        'Il faut un pipeline en échec ou une demande de correction avec --reason.',
      );
      return this.set('revision', {
        sha: t.evidence.sha,
        link: t.link,
        text: str(
          reason ??
            'Pipeline en échec. Lire les journaux de la forge et préciser la correction avant de reprendre.',
          1400,
        ),
      });
    }
    return { state: info.closed ? 'closed' : 'open', pipeline: info.pipeline, link: info.url };
  }
  private async verifyOrLand() {
    if (this.t.state === 'review' && !this.opts.manual) await this.review();
    if (this.t.state === 'landing') await this.land();
    return this.t;
  }
  private async reserve() {
    const { t, r } = this;
    ensure(
      ['open', 'paused'].includes(t.state),
      409,
      'Ticket déjà pris ou fermé. Consulter show avant de reprendre.',
    );
    validateRecipe(r, t);
    const live = currentBase(t.project, r, t);
    for (const id of t.depends) {
      const dep = (await this.c.get(id)).ticket;
      if (dep.project === t.project && dep.evidence && !dep.link) {
        ensure(
          t.bundle && dep.bundle === t.bundle
            ? live.stageHead === dep.evidence.sha
            : ancestor(live.repo, dep.evidence.sha, live.start),
          409,
          'Changement de la dépendance absent de ce poste. Importer la branche partagée.',
        );
      }
    }
    if (!this.opts.manual) {
      support();
      ensure(
        ticketLimit(t, r, this.opts) >= 0.01,
        409,
        'Budget épuisé. Revoir la recette avant de reprendre.',
      );
    }
    if (t.state === 'open') {
      const points = await this.c.list({ inbox: 1, mine: (await this.c.me()).actor.account, limit: 1 });
      ensure(points.total < 5, 409, 'Cinq points ou plus attendent une réponse.');
    }
    const old = readWork(t.id);
    const resume =
      t.state === 'paused' && old && resumeHere(old.session, old.lastRequest, old.peak, r.sessionTTL);
    const session = resume ? old!.session! : randomUUID();
    await this.set(t.state === 'paused' ? 'resume' : 'claim', {
      session,
      watch: !this.opts.manual && !this.c.db,
    });
    this.executing = true;
    this.w = prepareTree(this.t, r);
    if (resume && (!this.w.session || (!this.t.planOK && this.t.risk === 'high')))
      await this.set('session', { session: randomUUID() });
    if (this.opts.retry) {
      this.w.checks = 0;
      saveWork(this.w);
    }
    await setup(this.w, r, this.signal);
  }
  async run() {
    return this.protect(async () => {
      await this.reserve();
      if (this.opts.manual) return this.t;
      let fixes = 0;
      for (;;) {
        if (
          !this.t.planOK &&
          (this.t.risk === 'high' ||
            sensitive(
              this.r,
              this.t.scope.map((s) => s.split(':')[0]!),
            ))
        ) {
          const answer = await this.call('plan');
          if (!(await this.question(answer)))
            await this.set('plan', { text: str(answer.plan, 1600), high: true });
          return this.t;
        }
        try {
          await this.implement();
        } catch (e) {
          if (!(e instanceof Error) || !e.message.startsWith('Preuve rouge') || fixes++ >= 2) throw e;
          this.followup =
            'Sortie de test citée. Corrige cet échec sans diminuer la preuve.\n' + e.message;
          continue;
        }
        await this.verifyOrLand();
        if (
          this.t.state === 'paused' &&
          this.t.reviews === 1 &&
          this.t.point?.kind === 'pause' &&
          this.t.lastAnswer
        ) {
          this.followup = 'Défauts relevés en revue · ' + this.t.lastAnswer;
          await this.reserve();
          continue;
        }
        return this.t;
      }
    });
  }
  async finish(summary: string, assumptions: string[] = [], findings: string[] = []) {
    return this.protect(async () => {
      this.w = checkedWork(this.t);
      await this.ensureOwnership();
      this.executing = true;
      await this.submit(summary, assumptions, false, list(findings, 5, 400));
      return this.verifyOrLand();
    });
  }
  async recheck() {
    const previous = this.t.evidence;
    ensure(
      previous && this.t.state === 'paused' && this.t.point?.kind === 'machine',
      409,
      'Reprise de preuve réservée à une livraison interrompue.',
    );
    ensure(this.t.risk !== 'high' || this.t.planOK, 409, 'Valider un plan avant la reprise avec go.');
    return this.protect(async () => {
      const before = checkedWork(this.t);
      assertClean(before, previous.sha);
      ensure(before.last?.sha === previous.sha, 409, 'Dernière preuve locale introuvable.');
      this.opts.manual = true;
      await this.reserve();
      delete this.w.last;
      saveWork(this.w);
      const assumptions = finale(this.t)
        ? previous.assumptions.filter((v) => !/^R-[A-F0-9]{10} · /.test(v))
        : previous.assumptions;
      await this.submit(previous.summary, assumptions, !!previous.approval || !previous.complete);
      return this.verifyOrLand();
    });
  }
  async deliver(human?: { sha: string; ok: boolean; text: string }) {
    return this.protect(async () => {
      this.w = checkedWork(this.t);
      ensure(this.t.claim?.device === this.c.profile.device, 403, 'Seul le poste détenteur peut livrer');
      if (human) {
        const sha = this.t.evidence?.sha;
        ensure(
          this.t.state === 'review' && sha && sha === human.sha,
          409,
          'Relecture attendue sur le commit complet vérifié.',
        );
        await this.ensureOwnership();
        assertClean(this.w, sha);
        assertRecipe(this.w, this.t, recipe(this.t.project));
        assertFrozen(this.w);
        this.executing = true;
        const reviewed = await this.set('review', {
          sha,
          ok: human.ok,
          text: 'Relecture humaine · ' + str(human.text, 1500),
        });
        if (reviewed.state === 'landing') await this.land();
        return this.t;
      }
      if (this.t.state === 'review') {
        ensure(
          this.t.point?.kind !== 'return',
          409,
          'Relecture humaine requise. Utiliser review ID --manual --commit SHA --summary texte.',
        );
        support();
      }
      ensure(
        this.t.state === 'landing' || this.t.state === 'review',
        409,
        'Attendre la validation de la livraison',
      );
      this.executing = true;
      return this.verifyOrLand();
    });
  }
  private async protect<T>(fn: () => Promise<T>) {
    return locked(ticketId(this.t.id), this.t.project, async (signal) => {
      const ctrl = new AbortController();
      signal.addEventListener('abort', () => ctrl.abort(), { once: true });
      this.signal = ctrl.signal;
      let inflight = false;
      if (!this.c.db)
        this.abortWatch = setInterval(async () => {
          if (!this.executing || !this.t.claim || !active(this.t) || inflight) return;
          inflight = true;
          const current = this.t.session;
          try {
            if (this.t.claim.watched)
              await this.c.request('/api/tickets/' + this.t.id + '/pulse', { session: current });
            else await this.ensureOwnership();
          } catch {
            if (this.t.session === current && active(this.t)) ctrl.abort();
          } finally {
            inflight = false;
          }
        }, 30000);
      try {
        return await fn();
      } catch (e) {
        const msg = sanitize((e as Error).message);
        if (this.executing && this.t.claim?.device === this.c.profile.device && active(this.t)) {
          try {
            if (this.w && dirty(this.w.path)) snapshot(this.w, 'Arrêt, non vérifié');
          } catch {
            /* Leave the worktree intact if Git refuses a checkpoint. */
          }
          try {
            const reason = /Preuve rouge|budget|Huit vérifications|Réponse non structurée/i.test(msg)
              ? 'return'
              : 'machine';
            if (existsSync(workPath(this.t.id)))
              write(join(root(), 'jobs', this.t.id, 'error.json'), { at: Date.now(), msg });
            if (signal.aborted) await this.set('stop');
            else
              await this.set('incident', {
                reason,
                text: this.c.db
                  ? msg
                  : reason === 'return'
                    ? 'Intervention nécessaire. ' + localOnly
                    : 'Exécution interrompue. ' + localOnly,
              });
          } catch {
            /* The ticket was stopped remotely or the network is down. recover can reconcile. */
          }
        }
        throw e;
      } finally {
        clearInterval(this.abortWatch);
        if (this.t.point || this.t.state === 'delivered') {
          try {
            notify(this.t);
          } catch {
            console.error('Relais · notification locale non enregistrée. Consulter inbox.');
          }
        }
      }
    });
  }
}
