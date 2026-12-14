import { ui } from '../local/i18n.js';
import { ensure } from '../core/foundation.js';
const boolean = new Set([
  'help',
  'json',
  'manual',
  'findings',
  'relais',
  'audit',
  'background',
  'retry',
  'auto-land',
  'review-all',
  'trusted',
  'sandbox',
  'high',
  'low',
  'all',
  'discover',
  'released',
  'ready',
  'start',
  'dedicated',
  'accept',
  'standard',
  'open',
  'stdin',
  'yes',
  'real',
  'apply',
  'bootstrap',
  'force',
  'no-run',
  'local',
  'dry-run',
  'verbose',
  'mine',
  'journal',
  'delegate',
  'fresh',
  'full',
  'chrome',
  'global',
  'experimental',
  'no-experimental',
  'no-patch',
  'no-deps',
  'patch',
  'exact',
  'debug',
]);
const values = new Set([
  'expected-rev',
  'commit',
  'project',
  'space',
  'name',
  'topic',
  'criteria',
  'scope',
  'proof',
  'priority',
  'depends',
  'deps',
  'assignee',
  'external',
  'title',
  'route',
  'summary',
  'base',
  'sensitive',
  'check',
  'regression',
  'prepare',
  'delivery',
  'model',
  'effort',
  'ttl',
  'subagent-ttl',
  'timeout',
  'turns',
  'budget',
  'max-chars',
  'lead-window',
  'worker-window',
  'lead-output',
  'worker-output',
  'mcp',
  'plugins',
  'profile',
  'account',
  'label',
  'port',
  'q',
  'limit',
  'offset',
  'state',
  'risk',
  'order',
  'path',
  'session',
  'save',
  'file',
  'days',
  'runs',
  'output',
  'only',
  'arms',
  'choices',
  'reason',
  'from',
  'url',
  'branch',
  'test-paths',
  'assumptions',
  'finding',
  'design',
  'mode',
]);
export class Options {
  readonly opts = new Map<string, string[]>();
  readonly args: string[] = [];
  constructor(av: string[]) {
    for (let i = 0; i < av.length; i++) {
      const arg = av[i]!;
      if (arg === '--') {
        this.args.push(...av.slice(i + 1));
        break;
      }
      if (!arg.startsWith('--')) {
        this.args.push(arg);
        continue;
      }
      const eq = arg.indexOf('='),
        key = arg.slice(2, eq < 0 ? undefined : eq);
      ensure(boolean.has(key) || values.has(key), 400, ui('Unknown option --') + key);
      const v = boolean.has(key) ? 'true' : eq >= 0 ? arg.slice(eq + 1) : av[++i];
      ensure(typeof v === 'string' && !v.startsWith('--'), 400, ui('Value required for --') + key);
      ensure(eq === -1 || !boolean.has(key), 400, ui('The --') + key + ui(' flag takes no value'));
      this.opts.set(key, [...(this.opts.get(key) ?? []), v]);
    }
  }
  has(k: string) {
    return this.opts.has(k);
  }
  get(k: string) {
    return this.opts.get(k)?.at(-1);
  }
  many(k: string) {
    return this.opts
      .get(k)
      ?.flatMap((s) => s.split(','))
      .map((x) => x.trim())
      .filter(Boolean);
  }
  num(k: string, fallback: number, min = 0, max = 1e8) {
    const n = Number(this.get(k) ?? fallback);
    ensure(Number.isFinite(n) && n >= min && n <= max, 400, ui('Invalid value for --') + k);
    return n;
  }
  need(i: number, description: string) {
    const s = this.args[i];
    ensure(s, 400, ui('Required argument · ') + description);
    return s;
  }
}
export const frenchHelp = `Claude Relais · sessions Claude Code et tickets vérifiables

Démarrage
  claude-relais                          Parler à l’orchestrateur du dossier courant
  claude-relais -c                       Reprendre la dernière conversation du projet ou de l’espace
  claude-relais where                    Vérifier le profil, le dossier et les droits sans modèle
  claude-relais guide --open             Ouvrir le guide illustré
  claude-relais setup --dedicated        Accord local pour le mode sans permissions
  claude-relais setup --standard         Permissions normales et outils bornés
  claude-relais init --space Studio      Lier un dossier parent hors Git à un espace
  claude-relais init --check 'npm test'  Lier le dépôt courant à un projet
  claude-relais init --discover          Repérer les dépôts du dossier parent
  claude-relais space list | space detach Studio [--apply]
  claude-relais doctor                   Vérifier le poste et la recette
  claude-relais verify                   Tester la recette sur une copie de la base sans modèle
  claude-relais demo --open [--lang en]   Voir un tableau de bord jetable (exemples français ou anglais)
  claude-relais lab                      Vérifier un ticket sans modèle sur un dépôt jetable

Conversation
  claude-relais [--name sujet] [-c] [--direct | --full] [--journal] [--no-delegate]
  Les demandes de réalisation peuvent lancer un ticket. --no-delegate désactive son lancement.
  --direct retire les outils Relais. Le travail direct peut toujours modifier le dossier.
  claude-relais topics [sujet] [--save texte | --stdin]
  claude-relais --name sujet [--fresh | --resume-explicit | --from-session UUID]
  claude-relais --dry-run                Voir les réglages sans lancer Claude
  claude-relais tune [--ttl 1h] [--subagent-ttl 5m] [--lead-output 8000]
  claude-relais usage [--audit] [--session UUID | --file chemin | --days 7]
  claude-relais usage --relais [--project id] [--days 30]
  claude-relais stats [--project id] [--space nom] [--days 30]

Tickets
  claude-relais quick "Titre" --scope fichier --criteria "Résultat attendu"
  Ajouter --dry-run pour simuler, --no-run pour enregistrer sans lancer Claude.
  claude-relais ticket "Titre" --scope src --criteria "..." --proof tests
  claude-relais bundle fichier.json | ID [--start] [--budget USD]
  claude-relais status [--all] [--project id] [--space nom] [--json]
  claude-relais show ID | diff ID | inbox | triage
  claude-relais status --findings | follow ID N --criteria "..." --scope src
  claude-relais edit ID [--title ...] [--scope ...] [--depends ID,ID]
  claude-relais go [ID] [--background | --manual] [--budget USD]
  claude-relais launch ID | queue --project id --budget USD [--limit 3]
  claude-relais stop ID | recover ID | retire ID | release ID | reopen ID
  claude-relais answer ID "Réponse" | approve ID --start | correct ID "Précision"
  claude-relais approve ID --commit SHA  Valider le résultat vérifié avant land
  claude-relais review ID | land ID | sync ID | recheck ID
  claude-relais review ID --manual --commit SHA [--summary accord | --reason refus]
  claude-relais red ID | check ID | finish ID "Résumé"  (mode manuel)
  claude-relais consult ID "Question"      Relecture bornée de session locale

Équipe et mesure
  claude-relais dashboard [--port 8788] [--open] [--global] | web-code
  claude-relais login https://… --profile equipe [--bootstrap --account nom]
  claude-relais admin invite compte | grant compte projet reader|member|manager
  claude-relais admin account nom | web-code nom | members projet
  claude-relais admin revoke compte projet | devices | revoke-device identifiant
  claude-relais admin accounts | remove-account compte [--apply]
  claude-relais admin project id --space Studio | update-project id --space Studio
  claude-relais profile use nom | profiles | whoami | projects
  claude-relais profile pin [nom] | profile unpin   Retenir un profil pour cette racine liée
  claude-relais store deploy | bench --real --budget USD [--runs 3]
  claude-relais report fichier.json      Comparer les résultats sans appel payant
  claude-relais store backup fichier.sqlite --profile local
  claude-relais store migrate --profile equipe --project ID [--apply]

Les identifiants de profil et de projet sont en minuscules sans espaces.
La langue suit le système. Choisis --lang fr|en|system ou RELAIS_LANG pour la modifier.
Guide illustré · https://moukrea.github.io/ClaudeRelais/fr/`;
