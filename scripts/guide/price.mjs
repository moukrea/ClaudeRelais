// Every measured bar is derived from the published matched trials. Keep the
// earlier, non-matched approval example out of the three-pair calculation.
import { readFileSync } from 'node:fs';
import { esc } from './kit.mjs';
import { shot, cue, flag, ink, pair, type, digits, gift } from './stage.mjs';
import { portrait } from './illustrations.mjs';

const { rows } = JSON.parse(
  readFileSync(new URL('../../docs/benchmarks/conversation.json', import.meta.url)),
);
const pairs = rows
  .filter((r) => r.arm === 'direct')
  .map((d) => [d, rows.find((r) => r.trial === d.trial && r.arm === 'relais')]);
if (rows.length !== 6 || pairs.length !== 3 || pairs.some(([d, r]) => !r || r.tokens >= d.tokens)) {
  throw new Error('Review the price story against the published conversation trials');
}
const middle = (key) => pairs.map(([d, r]) => 100 * (1 - r[key] / d[key])).sort((a, b) => a - b)[1];
const [direct, relay] = pairs[0];
export const priceTask = (l) =>
  l(
    'Corrige price.js pour garder 0 pour un cadeau. Sans prix, renvoie null. Si le produit manque, garde l’erreur. Lance les tests sans les modifier.',
    'Fix price.js to keep 0 for a gift. Return null for a missing price. Keep the error for a missing product. Run the tests unchanged.',
  );

export function priceStory({ lang, l }) {
  const n = (v) => v.toLocaleString(lang);
  const pct = (v) =>
    '−' + v.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + l(' %', '%');
  const usd = (v) => v.toLocaleString(lang, { minimumFractionDigits: 5, maximumFractionDigits: 5 });
  const dollar = (v) => l(usd(v) + ' $', '$' + usd(v));
  const reduction = pct(middle('tokens')).slice(1);
  const saving = pct(middle('usd')).slice(1);
  const zero = l('0 €', '$0');
  const comparison = l('Essai 1 sur 3 · v0.1', 'Trial 1 of 3 · v0.1');
  const benchmark = l('3 paires · v0.1', '3 pairs · v0.1');
  const command = l('Même demande · même code initial', 'Same request · same starting code');
  const prompt = priceTask(l);
  const tokens = direct.tokens - relay.tokens,
    cached = direct.hit - relay.hit;
  const lane = (label, steps, result, color, start) =>
    `<div class="f-lane ${color}"><div class="lane-tag">${label}</div><div class="lane-steps">
      <i data-tween="${start},${start + 2600}"></i>${steps.map(([shape, name], i) => cue(start + i * 1250, `<i>${ink(shape, 21)}</i><span>${esc(name)}</span>`, 'station')).join('')}</div>
      ${cue(start + 2850, result, 'f-amount')}</div>`;
  const quality = (label, result, at) =>
    cue(
      at,
      `<span>${label}</span>${[0, 1].map((i) => `<b data-at="${at + 420 + 360 * i}">${ink('check')}${result}</b>`).join('')}`,
      'f-proofline',
    );
  const bar = (record, label, style) => {
    const start = style === 'iris' ? 400 : 1900;
    return `<div class="f-meter ${style}">
      <div class="meter-label">${label} <strong>${digits(record.tokens, start, start + 1600, lang)} tokens</strong></div>
      <div class="measure"><i style="width:${(100 * record.tokens) / direct.tokens}%" data-tween="${start},${start + 1600}"><u style="width:${(100 * record.hit) / record.tokens}%"></u></i></div>
      <div class="meter-note">${l('Lus en cache', 'Cache reads')} · ${n(record.hit)}<b>${dollar(record.usd)}</b></div></div>`;
  };
  const chatOnly = 29575,
    before = 19347,
    after = 40265;
  const directName = flag('terminal', 'Claude Code', 'iris'),
    relaisName = flag('brand', 'Claude Relais', 'peach');
  return [
    shot(
      'gift',
      l('Le bug', 'The bug'),
      l('Dépôt test · v0.1', 'Synthetic repo · v0.1'),
      l('Pourquoi un cadeau à 0 € perd-il son prix ?', 'Why does a $0 gift lose its price?'),
      pair(
        `<div class="f-offer" data-tween="0,1700">${gift(zero)}<div><b>${l('Cadeau dans le panier', 'Gift in cart')}</b>
      ${cue(750, flag('point', l('Prix inconnu', 'Price unknown'), 'red'), 'wrong-tag')}</div></div>`,
        `<div class="write-me"><div class="write-top">${portrait} <strong>Léa</strong><small>${l('Demande reformulée', 'Request paraphrased')}</small></div>
      <div class="large-dialog">${type(prompt, 1050, 7100)}</div>
      ${cue(7250, flag('check', command, 'green'))}</div>`,
        'f-start',
      ),
      l(
        `Même correction. Sur trois comparaisons, la baisse médiane est de ${reduction} en tokens et de ${saving} en coût équivalent API.`,
        `Same edit. Over three pairs, the median reduction is ${reduction} in tokens and ${saving} in API-equivalent cost.`,
      ),
      l(
        'Le code confond zéro et prix absent. Léa envoie la même demande au même modèle, avec et sans Relais.',
        'The code treats zero as a missing price. Léa gives the same model the same task with and without Relais.',
      ),
      l(
        'Un cadeau gratuit affiche « Prix inconnu ». Léa donne la même consigne à Claude Code et à Claude Relais.',
        'A free gift shows “Price unknown”. Léa gives Claude Code and Relais the same request.',
      ) +
        ' ' +
        prompt,
    ),
    shot(
      'paths',
      l('Méthode', 'Method'),
      comparison,
      l('Qui applique la correction et lance les tests ?', 'Who applies the edit and runs the tests?'),
      `<div class="f-lanes">${lane(
        flag('terminal', 'claude'),
        [
          ['search', l('Cherche le code', 'Finds the code')],
          ['edit', l('Modifie le fichier', 'Edits the file')],
          ['terminal', l('Lance les tests', 'Runs tests')],
        ],
        l(direct.turns + ' tours', direct.turns + ' turns'),
        'iris',
        350,
      )}
       ${lane(
         flag('brand', 'claude-relais'),
         [
           ['box', l('Fichier fourni', 'File included')],
           ['tickets', l('Ticket + correctif', 'Ticket + edit')],
           ['bolt', l('Relais teste', 'Relais tests')],
         ],
         l(relay.turns + ' tours', relay.turns + ' turns'),
         'peach',
         3950,
       )}</div>`,
      l(
        'Chaque tour est une requête au modèle. En direct, Claude utilise ses outils pour lire, modifier et tester.',
        'A turn here means a model request. In the direct run Claude uses tools to explore, edit and test.',
      ),
      l(
        'Claude donne la modification exacte avec le ticket. Relais l’applique et teste en local, sans ouvrir de deuxième session.',
        'Claude includes the exact edit in the ticket. Relais applies and tests it locally without starting a second session.',
      ),
      l(
        'Claude Code explore, modifie et vérifie avec ses outils en quatre tours. Pour ce petit fichier nommé, Relais fournit le code au chat. Deux tours de modèle suffisent, validation comprise.',
        'Claude Code explores, edits and checks with tools in four turns. For this small named file, Relais includes the code in chat. Two model turns cover the request and approval.',
      ),
    ),
    shot(
      'same',
      l('Qualité', 'Quality'),
      benchmark,
      l('Le même résultat, y compris les erreurs ?', 'Same result, including errors?'),
      `<div class="f-proof"><div class="f-proofline f-label"><span>${l('Vérification indépendante', 'Independent check')}</span>${directName}${relaisName}</div>
      ${quality(l('Prix à zéro', 'Zero price'), zero, 300)}
      ${quality(l('Prix absent', 'Missing price'), 'null', 1700)}
      ${quality(l('Produit absent', 'No product'), l('Erreur', 'Error'), 3100)}
      ${cue(5000, flag('circle', l('6 sur 6 · tests intacts', '6 of 6 · tests unchanged'), 'green'), 'proof-stamp')}</div>`,
      l(
        'Un raccourci qui renverrait aussi null pour un produit inexistant serait une régression. On teste les deux cas.',
        'Returning null for a missing product would be a regression. The independent check tests both cases.',
      ),
      l(
        'Trois essais par méthode. Les six corrections sont identiques, octet par octet. Les mêmes contrôles passent sur les six.',
        'Three runs per method. All six edits match byte for byte and pass the same independent checks.',
      ),
      l(
        'Les deux méthodes gardent zéro, renvoient null pour un prix absent et conservent l’erreur si le produit manque. Les vérifications couvrent aussi les prix positifs, négatifs et décimaux.',
        'Both paths preserve zero, return null for a missing price and keep the error for a missing product. Checks also cover positive, negative and decimal prices.',
      ),
    ),
    shot(
      'tokens',
      l('Tokens', 'Tokens'),
      comparison,
      l('Combien de tokens ont circulé ?', 'How many tokens did it take?'),
      `<div class="f-meters">${bar(direct, directName, 'iris') + bar(relay, relaisName, 'peach')}
       ${cue(4200, flag('chart', l(n(tokens) + ' tokens de moins', n(tokens) + ' fewer tokens'), 'green'), 'f-delta')}</div>`,
      l(
        'Un nouveau tour peut relire du contexte. Les hachures représentent les tokens relus depuis le cache.',
        'A new turn may reread context. Stripes show the tokens read from cache.',
      ),
      l(
        `Sur les ${n(tokens)} tokens évités, ${n(cached)} étaient des lectures du cache. Elles coûtent moins cher que les entrées neuves.`,
        `Of the ${n(tokens)} fewer tokens, ${n(cached)} were cache reads. Those cost less than fresh input.`,
      ),
      l(
        `Conversation entière en équivalent API. Claude Code utilise ${n(direct.tokens)} tokens pour ${dollar(direct.usd)}. Relais en utilise ${n(relay.tokens)} pour ${dollar(relay.usd)}.`,
        `Full conversation in API equivalents. Claude Code uses ${n(direct.tokens)} tokens at ${dollar(direct.usd)}. Relais uses ${n(relay.tokens)} at ${dollar(relay.usd)}.`,
      ),
    ),
    shot(
      'cost',
      l('Coût', 'Cost'),
      benchmark,
      l('Quelle économie à résultat identique ?', 'How much did the same result save?'),
      `<div class="f-study">
      <div class="study-grid">
        <div><small>${l('Écart par paire', 'Per pair')}</small><strong>Tokens</strong><strong>${l('Coût API', 'API cost')}</strong></div>
        ${pairs.map(([d, r], i) => cue(420 + i * 1150, `<span>${l('Essai', 'Trial')} ${d.trial}</span><b>${pct(100 * (1 - r.tokens / d.tokens))}</b><b>${pct(100 * (1 - r.usd / d.usd))}</b>`)).join('')}
        ${cue(4350, `<span>${l('Médiane', 'Median')}</span><b>${pct(middle('tokens'))}</b><b>${pct(middle('usd'))}</b>`, 'study-result')}
      </div>
      ${cue(5300, flag('circle', l('Même correctif vérifié · 6 sur 6', 'Same verified edit · 6 of 6'), 'green'), 'proof-stamp')}</div>`,
      l(
        'Pour chaque paire, on compare les volumes, puis les montants en dollars estimés par Claude Code.',
        'Within each pair, compare the token totals and then the dollar estimates reported by Claude Code.',
      ),
      l(
        'Le chat et l’accord sont compris. Sur ce seul fichier, le gain en dollars est inférieur au gain en tokens à cause du cache.',
        'Chat and approval count. In this small example, cheaper cache reads explain why the dollar saving is smaller.',
      ),
      l(
        `Sur trois paires, la baisse médiane est de ${reduction} en tokens et de ${saving} en coût équivalent API. Il s’agit de la version 0.1, avant les agents interactifs.`,
        `The median reduction across three pairs is ${reduction} in tokens and ${saving} in API-equivalent cost. These results predate interactive agents and apply to version 0.1.`,
      ),
    ),
    shot(
      'overhead',
      l('Limite', 'Trade-off'),
      l('Autre essai · v0.1', 'Separate trial · v0.1'),
      l('Un message en plus peut effacer le gain', 'One extra message can erase the saving'),
      `<div class="f-meters f-extra">
       <div class="f-meter iris"><div class="meter-label">${directName}<strong>${n(chatOnly)} tokens</strong></div>
       <div class="measure"><i data-tween="150,1450" style="width:${(100 * chatOnly) / after}%"></i></div></div>
       <div class="f-meter peach"><div class="meter-label">${relaisName}<strong>${digits(after, 4050, 6250, lang).replace('data-count', `data-from="${before}" data-count`)} tokens</strong></div>
       <div class="measure"><i data-tween="900,2000" style="width:${(100 * before) / after}%"></i><i class="extra" data-tween="4050,6250" style="width:${100 * (1 - before / after)}%"></i></div>
       <div class="meter-note"><span>${n(before)} ${l('avant accord', 'before approval')}</span><span class="red" data-at="4100">+${n(after - before)} · ${l('accord par chat', 'chat approval')}</span></div></div>
       ${cue(6800, flag('point', l('Plus cher en tokens cette fois', 'More tokens this time'), 'red'), 'f-delta')}</div>`,
      l(
        'Autre essai, hors du calcul. Relais a déjà le correctif. Léa l’approuve dans un nouveau message.',
        'A separate trial, outside those three pairs. The edit is ready. Léa approves it in a new message.',
      ),
      l(
        'Si le terminal propose la validation, lis le correctif et confirme ici. Un message de plus peut faire relire le contexte.',
        'When the terminal offers approval, check the change and confirm there. A new chat message can reread the context.',
      ),
      l(
        'Sur un essai exploratoire distinct, la validation par message porte le total de 19 347 à 40 265 tokens. Claude Code seul en utilisait 29 575. Les conditions diffèrent des trois paires.',
        'In a separate exploratory trial, chat approval increased Relais usage from 19,347 to 40,265 tokens against 29,575 for Claude Code. Conditions differed from the three pairs.',
      ),
    ),
  ];
}
