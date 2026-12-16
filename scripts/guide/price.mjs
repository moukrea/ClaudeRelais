// Every measured bar is derived from the published matched trials. Keep the
// earlier, non-matched approval example out of the three-pair calculation.
import { readFileSync } from 'node:fs';
import { esc } from './kit.mjs';
import {
  shot,
  cue,
  flag,
  ink,
  pair,
  type,
  digits,
  gift,
  exchange,
  row,
  tile,
  waiting,
} from './stage.mjs';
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
// The illustrated line is also exercised by the current Rust fixture.
export const pricePatch = { before: 'product.price || null', after: 'product.price ?? null' };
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
  const command = l('Tests d’origine à conserver', 'Keep the original tests');
  const prompt = priceTask(l);
  const tokens = direct.tokens - relay.tokens,
    cached = direct.hit - relay.hit;
  const lane = (label, steps, calls, color, start) =>
    `<div class="f-lane ${color}"><div class="lane-tag">${label}</div><div class="lane-steps">
      <i data-tween="${start},${start + 2600}"></i>${steps.map(([shape, name], i) => cue(start + i * 1250, `<i>${ink(shape, 21)}</i><span>${esc(name)}</span>`, 'station')).join('')}</div>
      ${cue(start + 2850, `<span class="f-tally" aria-hidden="true">${Array.from({ length: calls }, (_, i) => `<i data-at="${start + 2850 + i * 165}"></i>`).join('')}</span>${calls} ${l('appels', 'calls')}`, 'f-amount')}</div>`;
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
    relaisName = flag('brand', 'Claude Code + Relais', 'peach');
  return [
    shot(
      'launch',
      l('Principe', 'Start'),
      'v0.2',
      l('Tu parles toujours à Claude Code', 'You still talk to Claude Code'),
      `<div class="f-launch" data-tween="1150,1770">
        <div class="f-command">${ink('folder', 18)}<small>~/Studio/${l('boutique', 'shop')}</small><code><b>❯</b> ${type('claude-relais', 140, 1220)}</code>${cue(1280, ink('enter', 18))}</div>
        <div class="f-shell" data-tween="2050,2800">
          <div class="f-core" data-tween="1300,1840">
            ${flag('terminal', 'Claude Code', 'iris')}
            <small>${l('Session interactive', 'Interactive session')}</small>
            <div class="f-core-prompt">${portrait}<span><b>Léa</b>${type(l('Les cadeaux à 0 € affichent « Prix inconnu ». Corrige ça et teste le panier.', 'The shop shows “Price unknown” for $0 gifts. Fix it and run the tests.'), 2000, 5290)}</span></div>
          </div>
          <div class="f-layer" data-tween="2020,2540">
            <strong>${ink('brand')}Relais</strong>
            ${cue(2600, flag('tickets', l('Tickets', 'Tickets')))}
            ${cue(3350, flag('circle', l('Tests', 'Checks')))}
            ${cue(4100, flag('point', l('Alertes', 'Alerts')))}
          </div>
        </div>
      </div>`,
      l('Une seule commande.', 'One command.'),
      l(
        'Dans ton projet, claude-relais ouvre Claude Code. Autour du chat, Relais suit les tickets, lance les tests et te prévient.',
        'Run claude-relais to open Claude Code in your project. Around the chat, Relais tracks tickets, runs checks and sends alerts.',
      ),
      l(
        'Dans son projet, Léa tape claude-relais. Elle demande à Claude Code de corriger un bug. La boutique affiche « Prix inconnu » pour les cadeaux à 0 €.',
        'In her project, Léa types claude-relais. She asks Claude Code to fix a bug. The shop shows “Price unknown” for $0 gifts.',
      ),
    ),
    shot(
      'gift',
      l('Le bug', 'The bug'),
      l('Dépôt test · v0.1', 'Test repo · v0.1'),
      l('Combien coûte la même correction ?', 'What does the same fix cost?'),
      pair(
        `<div class="f-offer" data-tween="0,1700">${gift(zero)}<div><b>${l('Cadeau dans le panier', 'Gift in cart')}</b>
      ${cue(750, flag('point', l('Prix inconnu', 'Price unknown'), 'red'), 'wrong-tag')}</div></div>`,
        `<div class="write-me"><div class="write-top">${portrait} <strong>Léa</strong><small>${l('Consigne du test', 'Test request')}</small></div>
      <div class="large-dialog">${type(prompt, 1050, 7100)}</div>
      ${cue(7250, flag('check', command, 'green'))}</div>`,
        'f-start',
      ),
      l('Avec et sans Relais.', 'With and without Relais.'),
      l(
        'On donne la même consigne à Claude Code sur deux copies identiques. Même modèle, mêmes tests.',
        'Claude Code gets the same request on two clean copies. Same model, same tests.',
      ),
      l(
        'Un cadeau gratuit affiche « Prix inconnu ». Léa donne la même consigne à Claude Code, avec et sans Relais.',
        'A free gift shows “Price unknown”. Léa gives Claude Code the same request with and without Relais.',
      ) +
        ' ' +
        prompt,
    ),
    shot(
      'paths',
      l('Méthode', 'Method'),
      comparison,
      l(
        `Le modèle reçoit ${relay.turns} appels au lieu de ${direct.turns}`,
        `The model gets ${relay.turns} calls instead of ${direct.turns}`,
      ),
      `<div class="f-lanes">${lane(
        flag('terminal', l('Claude Code seul', 'Claude Code alone')),
        [
          ['search', l('Claude lit', 'Claude reads')],
          ['edit', l('Claude modifie', 'Claude edits')],
          ['terminal', l('Claude teste', 'Claude tests')],
        ],
        direct.turns,
        'iris',
        350,
      )}
       ${lane(
         relaisName,
         [
           ['box', l('Relais lit', 'Relais reads')],
           ['tickets', l('Claude propose', 'Claude proposes')],
           ['bolt', l('Relais teste', 'Relais tests')],
         ],
         relay.turns,
         'peach',
         3950,
       )}</div>`,
      l('Le petit fichier est déjà là.', 'The small file is already there.'),
      l(
        'Léa a nommé price.js dans sa demande. Relais le fournit à Claude, puis exécute les tests en local.',
        'Léa named price.js in the request. Relais includes it for Claude, then runs tests locally.',
      ),
      l(
        'Claude Code explore, modifie et vérifie avec ses outils en quatre tours. Aucun agent supplémentaire ne démarre. Pour ce petit fichier nommé, Relais fournit le code au chat. Deux tours de modèle suffisent, validation comprise.',
        'Claude Code explores, edits and checks with tools in four turns. No additional agent starts. For this small named file, Relais includes the code in chat. Two model turns cover the request and approval.',
      ),
    ),
    shot(
      'patch',
      l('Ticket', 'Ticket'),
      l('Reconstitution · v0.1', 'Reconstruction · v0.1'),
      l('Claude envoie le correctif dans le ticket', 'Claude sends the edit in the ticket'),
      `<div class="f-envelope">${pair(
        tile(
          'iris',
          flag('terminal', 'Claude Code') + '<code>price.js</code>',
          cue(350, l('Zéro est un prix valide.', 'Zero is a valid price.'), 'f-message') +
            cue(1000, `<s>− ${pricePatch.before}</s>`, 'red') +
            cue(1650, `<code>+ ${type(pricePatch.after, 1650, 2850)}</code>`, 'green'),
        ),
        tile(
          'peach',
          flag('brand', l('Relais · Ticket', 'Relais · Ticket')),
          waiting(l('En attente de la correction', 'Waiting for the edit')) +
            row('branch', l('Copie isolée', 'Isolated copy'), l('Modifiée', 'Patched'), '', 4900) +
            row('circle', 'node --test', l('Réussi', 'Passed'), 'green', 6000) +
            row('check', l('Accord de Léa', 'Léa approves'), l('Intégré', 'Integrated'), 'green', 7550),
        ),
      )}${exchange('Claude Code', l('Ticket + correctif', 'Ticket + edit'), 'Relais', 2900)}</div>`,
      l('Aucun autre agent.', 'No extra agent.'),
      l(
        'Claude donne la ligne exacte. Relais applique la correction, lance les tests et attend l’accord de Léa avant d’intégrer.',
        'Claude supplies the exact line. Relais applies the edit, runs tests and waits for Léa’s approval before integrating it.',
      ),
      l(
        'Le code confondait 0 et un prix absent. La correction remplace || par ?? dans price.js. Relais vérifie le changement dans une copie Git et garde le résultat sur le ticket.',
        'The code treated zero like a missing price. The fix replaces || with ?? in price.js. Relais tests it in an isolated checkout and keeps the result on the ticket.',
      ),
    ),
    shot(
      'same',
      l('Qualité', 'Quality'),
      benchmark,
      l('Moins d’appels, le même fichier corrigé', 'Fewer calls, the same corrected file'),
      `<div class="f-proof"><div class="f-proofline f-label"><span>${l('Cas testé', 'Test case')}</span>${directName}${relaisName}</div>
      ${quality(l('Prix à zéro', 'Zero price'), zero, 300)}
      ${quality(l('Prix absent', 'Missing price'), 'null', 1700)}
      ${quality(l('Sans produit', 'No product'), l('Erreur', 'Error'), 3100)}
      ${cue(5000, flag('circle', l('6 sur 6 · tests intacts', '6 of 6 · tests unchanged'), 'green'), 'proof-stamp')}</div>`,
      l('Six corrections identiques.', 'Six identical fixes.'),
      l(
        'Trois essais par méthode. On compare chaque fichier octet par octet et on vérifie les cas limites séparément.',
        'Three runs per method. Each result matches byte for byte and passes the same independent edge cases.',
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
      l('Deux appels en moins, moins de contexte relu', 'Two fewer calls mean less context to reread'),
      `<div class="f-meters">${bar(direct, directName, 'iris') + bar(relay, relaisName, 'peach')}
       ${cue(4200, flag('chart', l(n(tokens) + ' tokens de moins', n(tokens) + ' fewer tokens'), 'green'), 'f-delta')}</div>`,
      l('Les hachures indiquent le cache.', 'Stripes show cache reads.'),
      l(
        `Sur ${n(tokens)} tokens évités, ${n(cached)} étaient des relectures moins chères que du texte neuf.`,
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
      l('Le coût baisse moins que le nombre de tokens', 'Cost falls less than the token count'),
      `<div class="f-study">
      <div class="study-grid">
        <div><small>${l('Écart par paire', 'Per pair')}</small><strong>Tokens</strong><strong>${l('Coût API', 'API cost')}</strong></div>
        ${pairs.map(([d, r], i) => cue(420 + i * 1150, `<span>${l('Essai', 'Trial')} ${d.trial}</span><b>${pct(100 * (1 - r.tokens / d.tokens))}</b><b>${pct(100 * (1 - r.usd / d.usd))}</b>`)).join('')}
        ${cue(4350, `<span>${l('Médiane', 'Median')}</span><b>${pct(middle('tokens'))}</b><b>${pct(middle('usd'))}</b>`, 'study-result')}
      </div>
      ${cue(5300, flag('circle', l('Même correctif vérifié · 6 sur 6', 'Same verified edit · 6 of 6'), 'green'), 'proof-stamp')}</div>`,
      l(
        `${pct(middle('tokens'))} de tokens, ${pct(middle('usd'))} en coût API.`,
        `${pct(middle('tokens'))} tokens, ${pct(middle('usd'))} API cost.`,
      ),
      l(
        'Cette médiane inclut le chat et la validation. Le quota d’abonnement n’est pas mesuré.',
        'This median includes chat and approval. The trials did not measure subscription usage.',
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
      l('Un « oui » dans le chat peut effacer le gain', 'A “yes” in chat can erase the saving'),
      `<div class="f-meters f-extra">
       <div class="f-meter iris"><div class="meter-label">${directName}<strong>${n(chatOnly)} tokens</strong></div>
       <div class="measure"><i data-tween="150,1450" style="width:${(100 * chatOnly) / after}%"></i></div></div>
       <div class="f-meter peach"><div class="meter-label">${relaisName}<strong>${digits(after, 4050, 6250, lang).replace('data-count', `data-from="${before}" data-count`)} tokens</strong></div>
       <div class="measure"><i data-tween="900,2000" style="width:${(100 * before) / after}%"></i><i class="extra" data-tween="4050,6250" style="width:${100 * (1 - before / after)}%"></i></div>
       <div class="meter-note"><span>${n(before)} ${l('avant accord', 'before approval')}</span><span class="red" data-at="4100">+${n(after - before)} · ${l('accord par chat', 'chat approval')}</span></div></div>
       ${cue(6800, flag('point', l('Plus cher en tokens cette fois', 'More tokens this time'), 'red'), 'f-delta')}</div>`,
      l('Un autre essai.', 'A separate trial.'),
      l(
        'Un message fait relire le contexte à Claude. Si le terminal propose de valider, vérifie et confirme sur place.',
        'When Léa replies in chat, Claude rereads context. If the terminal offers approval, review the edit and confirm there.',
      ),
      l(
        'Sur un essai exploratoire distinct, la validation par message porte le total de 19 347 à 40 265 tokens. Claude Code seul en utilisait 29 575. Les conditions diffèrent des trois paires.',
        'In a separate exploratory trial, chat approval increased Relais usage from 19,347 to 40,265 tokens against 29,575 for Claude Code. Conditions differed from the three pairs.',
      ),
    ),
  ];
}
