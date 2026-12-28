import { chainChart } from './chain.mjs';
import { gh } from './kit.mjs';
import {
  usageChart,
  usageData,
  usageGroups,
  usageLabels,
  usageNotes,
  usageRows,
  usageSummary,
  usageTable,
} from './usages.mjs';

// One version of Relais at a time. Every amount and every sentence that
// compares them comes from the measurements in docs/benchmarks.
export function savings(k, page) {
  const { l, lang, section, p, link, docs, note, details, say, list, steps } = k;
  const rows = usageRows(usageData);
  const text = usageLabels(k);
  // A work is named by its kind, the others by their model.
  const [work] = usageGroups(rows);
  const name = (row) =>
    work.includes(row) ? text.name(row)[0].toLowerCase() + text.name(row).slice(1) : text.model(row);
  const named = (kind) =>
    new Intl.ListFormat(lang).format(rows.filter(({ change }) => change === kind).map(name));
  const [unclear, unequal] = ['unclear', 'unequal'].map(named);
  const { version } = rows[0];
  // Results of earlier versions stay readable where they were published.
  const earlier = gh + '/blob/v0.22.10/docs/benchmarks/' + l('README.fr.md', 'README.md');
  page(
    'savings',
    1,
    'chart',
    l('Comparer les coûts', 'Compare costs'),
    l('Relais coûte-t-il moins cher ?', 'Does Relais cost less?'),
    l(
      `Les mêmes demandes, dans la même application, avec et sans Relais. Voici les résultats de la version ${version} pour chaque façon de travailler.`,
      `The same requests, in the same app, with and without Relais. These are the results of version ${version} for each way of working.`,
    ),
    `<span id="measured-cost" data-guide-anchor></span>`,
    p(usageSummary(k, rows)),
    usageChart(k, rows),
    p(
      l(
        'Coût moyen d’une conversation entière, au tarif de l’API. Avec un abonnement, lis-le comme une comparaison de consommation, pas comme une facture.',
        'Average cost of a whole conversation, at API prices. With a subscription, read it as a comparison of usage, not as a bill.',
      ),
    ),
    unclear || unequal
      ? details(
          l('Quand il n’y a pas de pourcentage', 'When there is no percentage'),
          list(
            ...[
              unclear && [
                l('Pas d’écart net', 'No clear difference'),
                l(
                  `Les prix des deux côtés se mélangent, ou l’écart est trop petit pour si peu de passages. On ne peut y promettre aucun gain : ${unclear}.`,
                  `The prices of both sides overlap, or the gap is too small for so few runs. No saving can be promised there: ${unclear}.`,
                ),
              ],
              unequal && [
                l('Non comparable', 'Not comparable'),
                l(
                  `Un des deux côtés n’a pas réussi toutes les étapes. Les deux prix ne paient donc pas le même travail : ${unequal}.`,
                  `One of the two sides did not pass every step. The two prices do not pay for the same work: ${unequal}.`,
                ),
              ],
            ].filter(Boolean),
          ),
        )
      : '',
    details(
      l('Tous les chiffres, passage par passage', 'Every figure, run by run'),
      usageTable(k, rows),
    ),
    section(
      l('D’où vient l’écart ?', 'Where does the gap come from?'),
      p(
        l(
          'Chaque requête au modèle relit toute la conversation. Relais en évite et garde la conversation plus courte.',
          'Each request to the model reads the whole conversation again. Relais avoids some of them and keeps the conversation shorter.',
        ),
      ),
      list(
        [
          l('Tests et commit sans modèle', 'Tests and commit without a model'),
          l(
            'Relais les lance à la fin de la réponse. Claude n’a rien à demander, sauf si un test échoue.',
            'Relais runs them when the reply ends. Claude has nothing to ask for, unless a test fails.',
          ),
        ],
        [
          l('Accord sans modèle', 'Approval without a model'),
          l(
            'Le formulaire et « J’ai relu et je valide » ne coûtent aucune requête. Un simple « oui » en coûte deux.',
            'The form and “I reviewed and approve” cost no request. A plain “yes” costs two.',
          ),
        ],
        [
          l('Réponses suggérées coupées', 'Suggested replies off'),
          l(
            'Claude Code relit la conversation pour te proposer une réponse en gris. Relais désactive cette option dans ses sessions.',
            'Claude Code reads the conversation again to suggest a reply in grey. Relais turns this off in its sessions.',
          ),
        ],
        [
          l('Fichiers envoyés ensemble', 'Files sent together'),
          l(
            'Un ticket demande de lire et d’écrire plusieurs fichiers d’un coup, et de ne pas recopier le changement dans la réponse.',
            'A ticket asks for several files to be read and written at once, and for the reply not to repeat the change.',
          ),
        ],
        [
          l('Travaux regroupés', 'Work grouped'),
          l(
            'D’une longue liste, Relais fait peu de tickets : ce qui touche les mêmes fichiers va ensemble. Moins de sessions relisent le projet.',
            'Relais makes few tickets out of a long list: what touches the same files goes together. Fewer sessions read the project again.',
          ),
        ],
        [
          l('Résumé plus tôt', 'Earlier summary'),
          l(
            'La conversation est résumée à 300 000 tokens : une longue session reste moins chère à relire. Un seuil plus bas réglé dans Claude Code est gardé. Avec Haiku 5.5, le résumé vient avant 100 000 tokens : une requête plus longue y coûte cinq fois plus cher.',
            'The conversation is summarised at 300,000 tokens: a long session stays cheaper to read again. A lower threshold set in Claude Code is kept. With Haiku 5.5 the summary comes before 100,000 tokens: a longer request costs five times more there.',
          ),
        ],
      ),
    ),
    section(
      l('Le détail des huit tickets liés', 'The eight related tickets, one by one'),
      p(
        l(
          'Une seule conversation les enchaîne. Chaque ticket s’appuie sur les précédents.',
          'One conversation does them in a row. Each ticket builds on the ones before.',
        ),
      ),
      chainChart(k),
    ),
    section(
      l('Comment on mesure', 'How it is measured'),
      ...usageNotes(k, rows).map(p),
      list(
        [
          l('Pareil des deux côtés', 'The same on both sides'),
          l(
            'Les messages, l’application, le modèle, l’effort et les versions de Claude Code.',
            'The messages, the app, the model, the effort and the versions of Claude Code.',
          ),
        ],
        [
          l('Qualité', 'Quality'),
          l(
            'Des tests que le modèle ne voit pas vérifient chaque étape. Un essai incomplet ne donne aucun pourcentage.',
            'Tests hidden from the model check every step. An incomplete run gives no percentage.',
          ),
        ],
        [
          l('Compté', 'Included'),
          l(
            'Toute la conversation jusqu’à sa fermeture, avec les accords, les agents, les relectures et les résumés.',
            'The whole conversation until it closes, with approvals, agents, reviews and summaries.',
          ),
        ],
        [
          l('Pas mesuré', 'Not measured'),
          l(
            'Tes projets. Un autre code, d’autres habitudes ou un autre modèle donnent d’autres chiffres.',
            'Your projects. Other code, other habits or another model give other figures.',
          ),
        ],
      ),
      `<span id="archive-cost" data-guide-anchor></span><span id="extra-turn" data-guide-anchor></span>`,
      `<div class="after">${docs('benchmarks/README.md', l('Méthode et données', 'Method and data'))}${link(gh + '/blob/main/bench/README.md', l('Refaire les essais', 'Run the trials again'), 'external')}${link(earlier, l('Résultats des versions précédentes', 'Results of earlier versions'), 'external')}</div>`,
    ),
    section(
      l('Mesure ton propre usage', 'Measure your own usage'),
      say(
        l(
          'Compare ma consommation des sept derniers jours par rôle.',
          'Break down my usage by role over the past seven days.',
        ),
      ),
      k.terminal('claude-relais usage --relais --days 7\nclaude-relais stats --days 7'),
      p(
        l(
          'La première commande compte les sessions de ce poste, la seconde les tickets. Les mêmes tokens apparaissent dans les deux : ne les additionne pas. Aucun des deux n’appelle un modèle.',
          'The first command counts the sessions of this computer, the second the tickets. The same tokens appear in both: do not add them up. Neither calls a model.',
        ),
      ),
      p(
        l(
          'Le tableau de bord montre la même chose dans **Consommation**. Le tableau partagé ne reçoit pas les compteurs de tes conversations.',
          'The dashboard shows the same under **Usage**. The shared dashboard does not receive the counters of your conversations.',
        ),
      ),
    ),
    details(
      l('Ce qu’un chat laissé ouvert consomme', 'What a chat left open uses'),
      p(
        l(
          'Claude peut te présenter une décision pendant ton absence. Avec un cache d’une heure, le chat peut ensuite se relancer pour garder le contexte en cache : jusqu’à quatre fois si un travail tourne, une fois pour une décision présentée. Ces tours consomment du quota et ne donnent aucun accord.',
          'Claude can present a decision while you are away. With a one-hour cache, the chat can then take more turns to keep the context cached: up to four while a job runs, one for a decision it has shown you. These turns use quota and never approve anything.',
        ),
      ),
    ),
    details(
      l('Ce qu’une question d’agent consomme', 'What a question from an agent uses'),
      p(
        l(
          'Rien pendant l’attente : l’agent s’est arrêté et ton poste écoute les changements du ticket sans appeler de modèle. Ta réponse entraîne une seule reprise, sur le poste d’origine.',
          'Nothing while it waits: the agent has stopped and your computer listens for changes to the ticket without calling a model. Your answer leads to a single resumption, on the original computer.',
        ),
      ),
      p(
        l(
          'Dans **Consommation → Questions et reprises**, tu vois la première exécution après chaque réponse. Ces tokens figurent déjà dans le total.',
          'Under **Usage → Questions and resumes**, you see the first run after each reply. Those tokens already count toward the total.',
        ),
      ),
      link('#remote-reply', l('Voir la réponse arriver', 'Watch a reply arrive'), 'play'),
    ),
  );
}
