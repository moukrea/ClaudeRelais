import { readFileSync } from 'node:fs';
import { kit, esc, gh } from './kit.mjs';
import { chainComparison } from './chain.mjs';
const source = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
// Keep the calculator self-contained, including the numeric data behind the charts.
// Do not embed prompts, session logs or workspace-specific measurements.
const trials = JSON.parse(source('../../docs/benchmarks/bench-v3.json')).results.map(
  ({ arm, scenario, rep, usage: u }) => [
    arm,
    scenario,
    rep,
    u.input + u.output + u.read + u.write5 + u.write60,
    u.usd,
    u.seconds,
  ],
);
const json = (obj) => JSON.stringify(obj).replaceAll('<', '\\u003c');

export function proposal(lang) {
  const { l, en, p } = kit(lang, './');
  const costs = chainComparison({ l, lang });
  const routes = {
    direct: [
      l('Conversation · contexte conservé', 'Conversation · keep context'),
      l('Rester sur le même sujet', 'Stay on the same topic'),
      l(
        'Ouvre le terminal dans ton espace ou ton projet. Pose ta question, affine la réponse et confie la correction dès que les critères sont clairs.',
        'Open the terminal in your workspace or project. Ask a question, refine the answer and request a change when the criteria are clear.',
      ),
      'claude-relais\nclaude-relais -c',
      l(
        'La seconde commande reprend le sujet après fermeture. Pour travailler sans les outils de tickets, utilise --direct.',
        'The second command resumes the topic after you close it. Use --direct to work without ticket tools.',
      ),
    ],
    here: [
      l('Conversation · ticket isolé', 'Conversation · isolated ticket'),
      l('Corriger sans perdre le fil', 'Fix it in context'),
      l(
        'Demande à la conversation de traiter le ticket ici. Elle modifie sa copie Git. Relais exécute les contrôles du projet et rend les erreurs à corriger dans la même copie.',
        'Ask the conversation to handle the ticket here. It edits an isolated worktree. Relais runs the project checks and returns failures for correction in that same worktree.',
      ),
      'claude-relais',
      l(
        'Un formulaire peut recueillir ton accord sur le commit local. Tes échanges restent comptés dans la consommation de la conversation.',
        'A form can collect your approval for the local commit. Your exchanges still count towards conversation usage.',
      ),
    ],
    quick: [
      l('Express · un ticket suivi', 'Express · a tracked ticket'),
      l('Aller directement à la correction', 'Go straight to the fix'),
      l(
        'Demande la correction à l’orchestrateur. Une seule requête peut suffire pour un à cinq fichiers suivis, 7 200 caractères avec les conventions, un risque faible et une preuve par commande.',
        'Ask the orchestrator for a fix. A single request can cover one to five tracked files, up to 7,200 characters including conventions, at low risk with an automated check.',
      ),
      l(
        'claude-relais quick "Gérer le pluriel" --scope src/label.js --criteria "Afficher 1 article et 2 articles" --budget 0.50 --dry-run',
        'claude-relais quick "Handle plurals" --scope src/label.js --criteria "Show 1 item and 2 items" --budget 0.50 --dry-run',
      ),
      l(
        'Variante au terminal dans un projet lié. Retire --dry-run pour exécuter. Si la réponse est ambiguë ou les tests échouent, le même ticket peut passer aux outils avec le budget restant.',
        'Optional terminal preview in a linked project. Remove --dry-run to execute. If the patch is ambiguous or tests fail, tools can take over the same ticket with the remaining budget.',
      ),
    ],
    long: [
      l('Ticket · implémenteur avec outils', 'Ticket · implementer with tools'),
      l('Déléguer un résultat vérifiable', 'Delegate a verifiable outcome'),
      l(
        'Précise les chemins et la preuve attendue. L’implémenteur reçoit les critères utiles. Il peut poser une question. Un risque élevé impose un plan préalable.',
        'Give the paths and the required checks. The implementer receives the relevant criteria and can ask a question. High risk requires an approved plan.',
      ),
      l(
        'claude-relais ticket "Borner la pagination" --criteria "Refuser les limites négatives" --scope src,tests --proof tests\nclaude-relais go ID --dry-run',
        'claude-relais ticket "Bound pagination" --criteria "Reject negative limits" --scope src,tests --proof tests\nclaude-relais go ID --dry-run',
      ),
      l(
        'Remplace ID par le numéro rendu. La preuve tests exige un test rouge gelé, puis une correction et le passage au vert.',
        'Replace ID with the returned number. The tests option requires a failing test, freezes it and checks it passes after the fix.',
      ),
    ],
    lot: [
      l('Chantier · un seul dépôt', 'Bundle · one repository'),
      l('Garder une livraison commune', 'Keep one delivery'),
      l(
        'Groupe deux à douze étapes ordonnées. Chacune a sa preuve. La livraison finale valide le résultat d’ensemble.',
        'Group two to twelve ordered steps. Each has its own check. The final delivery verifies the combined result.',
      ),
      'claude-relais bundle ./bundle.json\nclaude-relais bundle ID --start --budget 3',
      l(
        'Adapte examples/bundle.json et remplace ID par le numéro final. La seconde commande consomme du quota. Un même poste exécute toutes les étapes.',
        'Adapt examples/bundle.json and replace ID with the final ticket number. The second command uses quota. The same device runs every step.',
      ),
    ],
    deps: [
      l('Dépendances · plusieurs projets', 'Dependencies · multiple projects'),
      l('Livrer chaque dépôt sur sa branche', 'Deliver each repository on its branch'),
      l(
        'Ouvre l’espace et demande un ticket par projet. Vérifie le contrat commun, le plafond et le test final. Après ton accord, la livraison de l’API débloque le client.',
        'Open the workspace and ask for one ticket per project. Review the shared contract, budget and final test. Once you approve the plan, delivering the API unlocks the client.',
      ),
      l(
        'claude-relais\n« Ajoute le prix à l’API, adapte le client puis vérifie les deux ensemble. »',
        'claude-relais\n“Add the price field to the API, update the client and check them together.”',
      ),
      l(
        'Le test final doit utiliser RELAIS_PROJECTS. Pour une simple dépendance, précise le jalon attendu. Les déploiements restent indépendants.',
        'The final test must use RELAIS_PROJECTS. For a simple dependency, specify the required milestone. Deployments remain independent.',
      ),
    ],
    read: [
      l('Suivi · zéro appel Claude', 'Monitoring · no Claude calls'),
      l('Interroger le magasin', 'Read the store'),
      l(
        'Cherche un ticket, consulte les décisions en attente et filtre les mesures par espace, projet ou période. Le navigateur utilise une session authentifiée, qui lit et tranche les décisions en attente.',
        'Find a ticket, check pending decisions and filter usage by workspace, project or period. The browser uses an authenticated session that reads and settles pending decisions.',
      ),
      'claude-relais inbox\nclaude-relais dashboard --open\nclaude-relais stats --days 7',
      l(
        'Le tableau utilise le profil courant. Demande « Ouvre le tableau de bord » dans la conversation.',
        'The dashboard uses your active profile. Ask “Open the dashboard” in the conversation.',
      ),
    ],
  };
  const labels = [
    l('T · Témoin', 'T · Control'),
    l('R · Implémenteur avec outils', 'R · Implementer with tools'),
    'X · Express',
    l('V · Cadrage puis travail', 'V · Scope then implement'),
  ];
  const options = [
    ['direct', 'Je retouche en direct', 'I’m refining a change'],
    ['here', 'Je suis un ticket ici', 'I’m following a ticket here'],
    ['quick', 'Je corrige un détail isolé', 'I’m fixing a small bug'],
    ['long', 'Je confie une fonctionnalité', 'I’m delegating a feature'],
    ['lot', 'Je veux une seule livraison', 'I want a single delivery'],
    ['deps', 'J’ai plusieurs dépôts', 'I have multiple repositories'],
    ['read', 'Je regarde l’avancement', 'I’m checking progress'],
  ];
  const decisions = [
    [
      l('Fenêtres et sorties', 'Windows and output'),
      l(
        'Modèle et effort de Claude Code, fenêtre de 300 000 tokens en conversation et 250 000 en implémentation. Bash à 30 000 caractères. Relever le plafond si une sortie trop courte provoque des relectures.',
        'Model and effort from Claude Code, 300k tokens for chat and 250k for implementation. Bash output limit of 30k characters. Raise it if short outputs trigger rereads.',
      ),
    ],
    [
      l('Durée de cache', 'Cache duration'),
      l(
        'Une heure en conversation, cinq minutes pour les sous-agents. Une heure pour eux aussi dans les dossiers où ils attendent assez pour que ce soit moins cher : Relais compare les deux prix à l’ouverture.',
        'One hour for chat and five minutes for subagents. One hour for them too in folders where they wait enough for it to cost less: Relais compares both prices when it opens.',
      ),
    ],
    [
      l('Protocole d’essai', 'Trial design'),
      l(
        'Comparer séparément les retouches, l’express et les dossiers longs. Garder les mêmes critères, le même modèle et les mêmes contrôles. Inclure les corrections et les reprises.',
        'Compare iterative edits, express and longer jobs separately. Keep the same criteria, model and checks. Count corrections and retries.',
      ),
    ],
    [
      l('Délégation depuis la conversation', 'Dispatch from chat'),
      l(
        'Demande le changement en langage naturel. Un message peut lancer un ticket ou confirmer un groupe de deux à trois projets dans les quinze minutes. --no-delegate désactive ces lancements.',
        'Ask in plain language. A message can start one ticket or confirm a group across two or three projects within fifteen minutes. Use --no-delegate to disable dispatch.',
      ),
    ],
    [
      l('Seuil d’adoption', 'Adoption threshold'),
      l(
        'Exiger au moins 15 % d’économie, deux fois le bruit mesuré, un volume inférieur et aucune régression de preuve. Refuser un ralentissement supérieur à 25 % ou une dégradation du direct de plus de 5 %.',
        'Require savings of at least 15% and twice the measured noise, lower volume and passing checks. Reject a slowdown over 25% or degradation in direct work over 5%.',
      ),
    ],
    [
      l('Attentes et questions', 'Waiting and questions'),
      l(
        'La fenêtre Questions reçoit les choix. L’agent en attente s’arrête. Les relances du chat ouvert consomment du quota. Un poste silencieux ne cède jamais automatiquement un travail à un autre poste.',
        'The Questions window receives pending decisions. The waiting agent stops. Automatic turns in an open chat use quota. A missing heartbeat never transfers a claim automatically.',
      ),
    ],
    [
      l('Reprise après une pause', 'Resume after a break'),
      l(
        'Reprendre à chaud ou sous 100 000 tokens. Au-delà, privilégier la note et le contexte frais. La conversation propose le choix. topics retrouve les notes et les identifiants de session.',
        'Resume while warm or below 100k tokens. Otherwise prefer a note and fresh context. Chat offers a choice. Use topics to find notes and session IDs.',
      ),
    ],
    [
      l('Revue selon le risque', 'Risk-based review'),
      l(
        'Relecteur indépendant pour un ticket à risque élevé, un chemin sensible ou plus de 400 lignes de code modifiées par un agent. Le parcours guidé demande d’abord un accord sur le plan. Il relit aussi une extension du périmètre ou un retrait de lignes de tests, et confie un diff incomplet ou binaire à une personne.',
        'Independent review for high-risk tickets, sensitive paths and more than 400 changed lines of code by an agent. The guided path asks you to approve the plan first. It also reviews scope changes or removed test lines, and leaves incomplete or binary diffs to a person.',
      ),
    ],
    [
      l('Intégration et forge', 'Integration and forge'),
      l(
        'La branche d’intégration avance sur la base validée. Si elle a changé, refaire les contrôles. Par défaut, la branche principale reste intacte et une personne fusionne sur la forge.',
        'The integration branch advances from the verified base. Repeat checks if it moved. By default the main branch stays untouched and a person merges on the forge.',
      ),
    ],
    [
      l('Isolation et permissions', 'Isolation and permissions'),
      l(
        'Réserver le contournement aux postes dédiés après accord local. Bubblewrap isole les commandes de preuve. La conversation garde accès au poste. Écarter les dépôts inconnus et les secrets de production.',
        'Only bypass permissions after local consent on dedicated devices. Bubblewrap isolates check commands. Chat retains device access. Keep unknown code and production secrets away.',
      ),
    ],
    [
      l('Diffusion et droits', 'Distribution and roles'),
      l(
        'Le code est public sous licence MIT. Les tickets restent locaux par défaut. Les rôles lecteur, membre et responsable sont attribués par projet. Le navigateur consulte et tranche les décisions en attente, rien d’autre.',
        'The code is public under MIT. Tickets stay local by default. Reader, member and manager roles belong to projects. The browser reads and settles pending decisions, nothing else.',
      ),
    ],
    [
      'Code Mode',
      l(
        'Laisser ce mode expérimental désactivé. Rejouer le même protocole avec et sans cette option avant de l’adopter.',
        'Keep this experiment off. Rerun the same comparison with and without it before adoption.',
      ),
    ],
    [
      l('Jira et Linear', 'Jira and Linear'),
      l(
        'Conserver une référence externe. La synchronisation future devra définir la source d’autorité, les conflits, l’identité et la déduplication des événements.',
        'Keep an external reference. Future sync requires a source of truth, conflict handling, stable IDs and event deduplication.',
      ),
    ],
  ];
  const card = (label, title, detail) =>
    `<article class="box"><div class="small">${esc(label)}</div><h3>${esc(title)}</h3>${p(detail)}</article>`;
  const guide = lang + '/#savings';
  const icon = source('../../assets/icon.svg').replace('<svg ', '<svg aria-hidden="true" ');
  const url = l('proposal.html?lang=en', 'proposal.fr.html');
  const other = l('en', 'fr');

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Claude Relais v3</title>
<meta name="description" content="${l('Parcours, mesures et décisions techniques de Claude Relais.', 'Claude Relais workflows, measurements and design decisions.')}">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<style>${source('proposal.css')}
${source('../../public/controls.css')}</style>
<script>
if(/^https?:$/.test(location.protocol)){
  let preferred,scheme;
  try {
    preferred=localStorage.getItem('claude-relais-guide-language');
    scheme=localStorage.getItem('claude-relais-guide-theme');
  }catch{}
  const french=['en','fr'].includes(preferred)?preferred==='fr':/^fr(?:[-_]|$)/i.test(navigator.language||'');
  if(french && document.documentElement.lang==='en' && new URLSearchParams(location.search).get('lang')!=='en')
    location.replace('proposal.fr.html'+location.hash);
  if(['dark','light'].includes(scheme))document.documentElement.dataset.scheme=scheme;
}
</script>
</head>
<body>
<header id="top">
<b><span class="brand">${icon}</span>Claude Relais</b>
<a id="switch" href="${url}" lang="${other}" hreflang="${other}">${l('English', 'Français')}</a>
<nav aria-label="Sections">
<a href="#routes">${l('Parcours', 'Routes')}</a><a href="#results">${l('Archives', 'Archive')}</a><a href="#decisions">${l('Décisions', 'Decisions')}</a><a href="${guide}">Guide ↗</a>
</nav>
</header>
<main>
<section>
<div class="hero"><div>
<div class="eyebrow">${l('Choix de conception · 21 déc. 2026', 'Design decisions · 21 Dec 2026')}</div>
<h1>${l('Un ticket dans <em>la conversation</em>.', 'A ticket in <em>the conversation</em>.')}</h1>
${p(l('La conversation peut réutiliser ce qu’elle a lu et travailler dans une copie Git par ticket. Relais garde les contrôles et la livraison. Pour un travail indépendant, un agent prend le relais dans sa propre session.', 'The conversation can reuse what it read and work in a separate Git checkout for each ticket. Relais handles checks and delivery. A separate session can handle independent work.'))}
</div><div class="ticket"><div class="line"><span>${l('Exemple · un prix à zéro', 'Example · a zero price')}</span><span class="stamp">Chat</span></div>
<ol>${l(
    [
      'Ticket et branche isolée',
      'Correction dans le chat',
      'Tests et non-régression',
      'Accord sur le commit livré',
    ],
    [
      'Ticket and isolated branch',
      'Change made in chat',
      'Tests and regression checks',
      'Approve the exact commit',
    ],
  )
    .map((item) => `<li>${item}</li>`)
    .join('')}</ol>
</div></div>
<div class="figures">
<div class="tile"><b>${l('8 sur 8', '8 of 8')}</b><span>${l('étapes réussies de chaque côté', 'steps passed on both sides')}</span></div>
<div class="tile"><b>${costs.plain}</b><span>${l('Claude Code seul', 'Claude Code alone')}</span></div>
<div class="tile"><b>${costs.relais}</b><span>Relais ${costs.version}</span></div></div>
<p class="caption">${l(`Coût moyen des huit tickets à la clôture avec ${costs.model}, sur ${costs.trials} passages par côté${costs.settled ? '' : ' : un écart que le hasard peut expliquer'}. Avec ${costs.before.model}, Relais coûtait ${costs.before.saving} de moins. Les accords sont donnés dans le chat. Le coût du formulaire reste à mesurer.`, `Average cost of eight tickets at session close with ${costs.model}, over ${costs.trials} runs per side${costs.settled ? '' : ': a gap that chance alone may explain'}. With ${costs.before.model}, Relais cost ${costs.before.saving} less. Approvals are given in chat. The form’s cost remains unmeasured.`)} <a href="${lang}/#measured-cost">${l('Voir le coût par ticket', 'See the cost per ticket')} ↗</a></p>
</section>
<section id="routes">
<div class="eyebrow">01 / ${l('Orienter la demande', 'Choose a route')}</div>
<h2>${l('Qu’est-ce qui doit rester après le tour ?', 'What do you need after this turn?')}</h2>
${p(l('Lance claude-relais dans ton projet ou à la racine de ton espace. Une question reste dans la conversation. Une demande de réalisation peut créer et lancer un ticket. Voici aussi les commandes pour piloter chaque parcours au terminal.', 'Run claude-relais in your project or at your workspace root. Questions stay in chat. An implementation request can create and start a ticket. You can also use the terminal commands below.'))}
<div class="work"><div class="choices" data-rail role="group" aria-label="${l('Choisir le travail', 'Select a task')}">
${options.map(([id, fr, english]) => `<button data-mode="${id}" aria-pressed="${id === 'here'}">${l(fr, english)}</button>`).join('\n')}
</div><div class="box" aria-live="polite">
<div class="key" id="route"></div><h3 id="job"></h3><p id="reason"></p>
<pre id="command"></pre><p class="hint" id="when"></p>
</div></div>
<h3>${l('L’agent attend une décision', 'An agent needs a decision')}</h3>
${p(l('La fenêtre Questions présente le choix dès que l’agent s’arrête. En terminal, le texte et les options s’affichent directement. Une réponse du même compte, même depuis un autre poste, peut réveiller le travail d’origine après contrôle du budget et des droits. Le service Rust attend un événement local ou un signal WebSocket, sans appeler Claude.', 'The Questions window shows the decision as soon as the agent stops. On a terminal you see the question and its options. A reply from the same account, even on a different device, can wake the original job after budget and access checks. The Rust service listens for local events or WebSocket signals without calling Claude.'))}
${p(l('Chaque agent travaille dans une session Claude Code interactive. Ouvre son onglet Jaunt ou sa session tmux pour lui parler. En mode standard, les demandes de permission se traitent dans ce terminal. La validation de la livraison reste distincte.', 'Each agent works in an interactive Claude Code session. Use its Jaunt tab or tmux session to talk to it. In standard mode, handle permission prompts there. Delivery needs its own approval when required.'))}

<p><a href="${lang}/#questions">${l('Qui reçoit quoi ?', 'Who gets notified?')}</a> · <a href="${lang}/#cross-project">${l('Voir deux projets en action', 'Watch two projects work together')}</a></p>
<div class="tip">${p(l('**40, puis 50 à 70 requêtes.** L’ancien optimum comparait des découpages d’un travail déjà divisible. Les frais fixes poussaient vers des lots plus larges. Un livrable minuscule se traite dès qu’il est vérifiable. Un travail de 150 requêtes peut rester entier si aucun morceau ne se livre seul.', '**40, then 50 to 70 requests.** The previous estimate compared ways to split work that could already be divided. Fixed costs favoured larger batches. A tiny change is ready when it can be checked. A 150-request feature can stay together if no part ships independently.'))}</div>
<details><summary>${l('Pourquoi la taille d’un ticket ne se décide pas au compteur', 'Why request counts do not set ticket size')}</summary>
${p(l('Avec un coût fixe F par ticket et une croissance de contexte g par tour, une approximation du surcoût par requête vaut F / n + g × (n − 1) / 2. Le minimum est proche de √(2F / g). Les pauses, le cache et le type de preuve changent ces valeurs. En express, le lanceur remplace plusieurs opérations de coordination.', 'With a fixed cost F per ticket and context growth g per turn, approximate overhead per request is F / n + g × (n − 1) / 2. Its minimum is near √(2F / g). Pauses, caching and checks change these values. The express launcher takes care of coordination.'))}
${p(l('Découper quand chaque partie a son résultat, sa preuve, une interface stable et un point de livraison. Demander un second avis quand la réponse peut changer une décision.', 'Split when each piece has an outcome, evidence, stable interface and delivery point. Request a second opinion when the answer can change a decision.'))}
</details>
</section>
<section id="results">
<div class="eyebrow">02 / ${l('Archives · version 0.1', 'Archive · version 0.1')}</div>
<h2>${l('Comparer les implémenteurs seuls', 'Compare implementation alone')}</h2>
${p(l('Les quatre parcours ont réussi les 36 essais du banc final, tests visibles et assertions cachées compris. Un tour de cadrage supplémentaire a coûté 77,63 % de plus sur ces petites tâches. Une étude séparée devra juger les travaux longs.', 'All four routes passed the visible and hidden checks across 36 trials. An additional scoping step increased cost by 77.63% on these small tasks. Longer tasks need a separate study.'))}
<div class="pair"><div class="box"><div class="control">
<div class="metric" data-rail role="group" aria-label="${l('Unité', 'Unit')}">
<button data-metric="0" aria-pressed="true">Tokens</button>
<button data-metric="1" aria-pressed="false">${l('Coût', 'Cost')}</button>
<button data-metric="2" aria-pressed="false">${l('Durée', 'Time')}</button>
</div>
<span class="case-picker" data-picker><select id="case" aria-label="${l('Cas du banc', 'Benchmark case')}">
<option value="all">${l('Tous les cas', 'All cases')}</option>
<option value="singular">${l('Pluriel', 'Plural')}</option>
<option value="limits">Pagination</option>
<option value="routing">${l('Quatre fichiers', 'Four files')}</option>
</select></span>
</div>
<div class="small">${l('Médiane par parcours', 'Median by route')}</div>
<div id="bars"></div><p id="finding" aria-live="polite"></p>
<p class="caption">${l('Le gain compare chaque essai à R pour le même cas et la même répétition, puis retient l’écart médian. Diviser les médianes des barres donnerait un autre chiffre.', 'Savings compare each trial with R for the same case and repetition, then take the median difference. Dividing the bar medians gives a different result.')}</p>
</div>
<div class="box sim"><div class="eyebrow">${l('Simulation · coût total', 'Simulation · total cost')}</div>
<h3>${l('Sur une journée entière', 'Across a full day')}</h3>
<label for="share">${l('Part de la dépense éligible', 'Eligible share of spend')} <output id="portion" for="share"></output></label>
<input id="share" type="range" min="0" max="100" step="1" value="20">
<label for="retry">${l('Retour aux outils après l’essai', 'Fallback to tools')} <output id="fallback" for="retry"></output></label>
<input id="retry" type="range" min="0" max="100" step="1" value="10">
<div class="summary" aria-live="polite"><strong class="saving" id="saving"></strong><p id="direction"></p></div>
<p class="hint">${l('Les neuf X ont coûté 0,15576 $ contre 0,38805 $ pour les neuf R. Le gain sur ces totaux atteint 59,86 %. La simulation suppose qu’un retour ajoute le coût moyen d’un R complet et que les autres dépenses restent stables. La part éligible porte sur les dépenses initiales.', 'Nine X runs cost $0.15576 against $0.38805 for nine R runs, a 59.86% saving on the totals. Each fallback adds the average cost of one full R in this model. Other spending stays constant. Eligibility is a share of the original spend.')}</p>
<p class="hint">${l('Changer le cas du graphique laisse cette hypothèse globale inchangée. Le seuil de rentabilité se situe vers 60 % de retours.', 'Selecting a case only changes the chart. The global break-even point is close to 60% fallback.')}</p>
</div></div>
<details><summary>${l('Lire le protocole et la première tentative', 'Method and first attempt')}</summary>
${p(l('Claude Code 2.1.346, modèle claude-opus-5-5, effort high, ordre des parcours en rotation, nouveau dépôt par essai et même cahier de tests. T et R emploient les mêmes outils de fichiers, isolés des configurations personnelles. T sert de témoin contrôlé. R ajoute les réglages Relais. X envoie le petit périmètre complet sans outils. V paie d’abord une session de cadrage en lecture seule.', 'Claude Code 2.1.346, claude-opus-5-5 at high effort, rotating order, a fresh repository per run and identical checks. T and R use the same file tools in isolation from personal settings. T is the control. R adds Relais settings. X sends the small scope in one call without tools. V pays for a read-only scoping session first.'))}
${p(l('Conversation et accord compris, trois essais appariés du même petit correctif de prix ont donné 35,50 % de tokens et 15,14 % d’équivalent API en moins face à Claude Code seul. Cache chaud et accord dans le terminal. Dans un autre essai, l’accord par message a coûté plus de tokens que Claude seul.', 'Including the conversation and approval, three paired runs of one small price fix saved 35.50% in tokens and 15.14% in API equivalents against Claude Code alone. The cache was warm and approval used the terminal form. In a separate trial, approving in chat cost more tokens than Claude alone.'))}
${p(l('Le premier banc, avec un implémenteur express encore équipé d’outils, a réussi 36 essais sur 36. Il réduisait le coût de 21,55 % et augmentait le volume de 4,59 %. D’où le second essai avec un envoi unique. Le volume inclut les lectures et écritures en cache. Les coûts transmis par le CLI ne mesurent pas le quota d’abonnement.', 'The first benchmark still gave the express implementer tools. It passed 36/36, saving 21.55% in cost while using 4.59% more tokens. This led to the one-request version. Volume includes cache reads and writes. CLI costs do not measure subscription quota.'))}
<a href="${gh}/blob/main/docs/benchmarks/README${en ? '' : '.fr'}.md">${l('Examiner les données', 'Inspect the data')} ↗</a></details>
</section>

<section id="contract"><div class="eyebrow">03 / ${l('Suivre la livraison', 'Follow delivery')}</div>
<h2>${l('Un dossier court, une preuve vérifiable', 'Short context, verifiable evidence')}</h2><div class="cards">
${card(l('Sur le poste', 'On the device'), l('Le contexte utile', 'Relevant context'), l('Un sujet garde une note courte. Le ticket porte les critères, les chemins et les décisions. Les recettes locales définissent les commandes de test. Chaque ticket travaille dans un worktree séparé.', 'A topic has a short note. The ticket records criteria, paths and decisions. Local recipes define test commands. Each ticket runs in a separate worktree.'))}
${card(l('Sur la branche', 'On the branch'), l('La preuve avant l’accord', 'Evidence before approval'), l('Le lanceur vérifie le commit, les commandes, la base et la portée réellement touchée. Un changement sensible appelle un relecteur distinct. Par défaut, une hypothèse, du visuel ou un contrôle incomplet imposent une validation humaine.', 'The launcher checks the commit, commands, base and actual changes. Sensitive changes need a separate reviewer. By default, assumptions, visual work or incomplete checks require human inspection.'))}
${card(l('Dans le magasin', 'In the store'), l('Les faits partagés', 'Shared records'), l('SQLite en local ou Worker Cloudflare avec D1 et Durable Object en équipe. Une prise lie compte et poste. Le navigateur authentifié consulte l’historique, les preuves et les coûts. La CLI gère les droits par projet.', 'Use SQLite locally or a Cloudflare Worker with D1 and a Durable Object as a team. Claims bind an account and device. An authenticated browser shows history, evidence and costs. The CLI manages project roles.'))}
</div><div class="tip">${p(l('**Limite de confiance.** Le service reçoit les preuves déclarées par les postes. Pour une branche protégée, imposer la CI et la revue de la forge. Le clone et les commandes restent locaux. Chaque poste possède son propre accès révocable.', '**Trust boundary.** Devices report their own evidence. Require CI and forge review on protected branches. Clones and commands remain local. Every device has its own revocable credential.'))}</div>
</section>
<section id="decisions"><div class="eyebrow">04 / ${l('Arbitrer', 'Decide')}</div>
<h2>${l('Les trois choix avant d’élargir l’essai', 'Three choices before wider use')}</h2><div class="cards">
${card(l('01 · Hébergement', '01 · Hosting'), l('Où placer les tickets ?', 'Where do tickets live?'), l('Commencer sur le poste. Pour partager, choisir un compte Cloudflare autorisé, la résidence de D1, la rétention et le premier administrateur. Séparer les magasins si les règles divergent.', 'Start locally. Before sharing, choose an authorized Cloudflare account, D1 location, retention policy and initial administrator. Separate stores where policies differ.'))}
${card(l('02 · Livraison', '02 · Delivery'), l('Qui donne l’accord ?', 'Who approves?'), l('Garder l’intégration locale et l’accord sur le SHA au départ. Utiliser une PR ou une MR avec CI pour le travail partagé. Attribuer la lecture seule aux personnes qui consultent le tableau.', 'Start with local integration and commit approval. Use PRs or MRs with CI for shared work. Assign reader access for dashboard-only users.'))}
${card(l('03 · Généralisation', '03 · Adoption'), l('Où mesurer la suite ?', 'What to measure next?'), l('Choisir un projet volontaire, un budget dédié et des cas comparables. Sur une semaine, inclure les retouches, reprises, échecs et minutes humaines. Relire les résultats à l’aveugle avant de généraliser.', 'Choose an opt-in project, a budget and comparable work. Include edits, resumes, failures and review time over a week. Check results blind before rolling out.'))}
</div>
<h3 style="margin-top:30px">${l('Les réglages et leurs critères de révision', 'Settings and when to revisit them')}</h3>
<div class="decisions">${decisions.map(([label, body], i) => `<details><summary>${String(i + 1).padStart(2, '0')} · ${esc(label)}</summary>${p(body)}</details>`).join('\n')}</div>
</section>
<section id="trial"><div class="eyebrow">05 / ${l('Démarrer', 'Start here')}</div>
<h2>${l('Ton premier ticket', 'Your first ticket')}</h2>
<div class="pair"><div class="box"><h3>${l('Depuis ton dépôt', 'From your repository')}</h3>
<pre>claude-relais</pre>
${p(l('Une fois le projet configuré, décris le résultat attendu. « Corrige le panier pour que le prix zéro reste visible. Ajoute un test. » Relais garde la preuve avec le ticket.', 'After setup, describe the outcome. “Fix the cart so a zero price stays visible. Add a test.” Relais keeps the evidence on the ticket.'))}
</div><div class="box"><h3>${l('Relire les mesures', 'Check the results')}</h3>
<pre>claude-relais report docs/benchmarks/bench-v3.json
claude-relais usage --audit --days 30
claude-relais usage --relais --days 30
claude-relais stats --days 30</pre>
${p(l('Depuis le dépôt d’installation, contrôle les paires du banc. L’audit local repère les sorties volumineuses. Le bilan Relais sépare les rôles. Les statistiques concernent les tickets. Les périmètres se recouvrent.', 'Check benchmark pairs from the installation directory. The local audit finds large outputs. The Relais report separates roles. Statistics count tickets. These scopes overlap.'))}
</div></div>
<a href="${lang}/#space">${l('Créer un espace avec ses projets', 'Set up a workspace with projects')} →</a>
</section></main>
<footer><span>Claude Relais · ${l('Proposition v3', 'Proposal v3')}</span><a href="#top">${l('Retour au début', 'Back to top')} ↑</a></footer>
<script id="sample" type="application/json">${json({ trials, labels, routes })}</script>
<script>${source('../../public/controls.js')}</script>
<script>${source('calculator.js')}</script>
</body></html>
`;
}
