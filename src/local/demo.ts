import { randomUUID } from 'node:crypto';
import { Client } from './client.js';
import { emptyUsage, type Ticket } from '../core/types.js';
import { change } from '../core/tickets.js';
import { serve } from '../core/api.js';
import { ensure } from '../core/foundation.js';
async function member(owner: Client, account: string, label: string, projects: string[]) {
  ensure(owner.db, 400, 'Local demo only');
  if ((await owner.me()).actor.account === account) return owner;
  const { code } = await owner.admin('invite', { account });
  const res = await serve(
    new Request('http://127.0.0.1/api/auth/enroll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, label }),
    }),
    { db: owner.db },
  );
  ensure(res.ok);
  for (const project of projects) await owner.admin('grant', { account, project, role: 'member' });
  return new Client(await res.json(), owner.db);
}
export async function examples(c: Client, language: 'fr' | 'en' = 'fr') {
  ensure(c.db, 400, 'Local demo only');
  const db = c.db;
  const text = (fr: string, en: string) => (language === 'en' ? en : fr);
  const projects = [
    [
      'atlas',
      'Atlas',
      text('Application web et parcours de navigation.', 'Web application and navigation.'),
    ],
    [
      'courrier',
      text('Courrier', 'Courier'),
      text('Distribution des notifications de l’équipe.', 'Team notification delivery.'),
    ],
    [
      'prisme',
      text('Prisme', 'Prism'),
      text('Bibliothèque de composants.', 'Shared component library.'),
    ],
    ['registre', text('Registre', 'Registry'), text('Service de données.', 'Data service.')],
  ];
  for (const [id, name, summary] of projects)
    await c.admin('project', {
      project: id,
      name,
      summary,
      spaces: id === 'registre' ? ['Services'] : [text('Atelier', 'Studio')],
    });
  const developer = await member(c, 'sacha', text('Portable', 'Laptop'), ['prisme', 'courrier']);
  const lead = await member(c, 'ines', text('Bureau', 'Desktop'), ['registre', 'atlas']);
  const day = 1440;
  const items = [
    [
      'prisme',
      text('Ajouter les variantes compactes du sélecteur', 'Add compact variants to the picker'),
      'done',
      10 * day,
    ],
    [
      'atlas',
      text('Adapter la navigation aux petits écrans', 'Adapt navigation for small screens'),
      'open',
      3 * day,
    ],
    [
      'courrier',
      text('Rendre les rappels de lecture optionnels', 'Make reading reminders optional'),
      'open',
      19 * 60,
    ],
    [
      'registre',
      text('Dédupliquer les entrées importées', 'Remove duplicates from imported records'),
      'waiting',
      4 * 60,
    ],
    ['prisme', text('Aligner les états du champ de recherche', 'Align search field states'), 'work', 39],
    [
      'courrier',
      text('Vérifier le lien de désinscription', 'Check the unsubscribe link'),
      'approval',
      12,
    ],
    [
      'atlas',
      text('Conserver les filtres à la réouverture', 'Keep filters when reopening a view'),
      'work',
      2,
    ],
  ] as const;
  for (const [project, title, kind, minutes] of items) {
    const user =
      kind === 'approval' || (project === 'atlas' && kind === 'work')
        ? c
        : project === 'registre' || project === 'atlas'
          ? lead
          : developer;
    const { actor, projects: visible } = await user.me();
    let at = Date.now() - minutes * 60000 - 30000;
    async function record(previous: Ticket | undefined, action: string, body: Record<string, unknown>) {
      at += 5000;
      return (
        await change(db, visible, actor, action, { ...body, rev: previous?.rev }, previous?.id, at)
      ).ticket;
    }
    let t = await record(undefined, 'create', {
      project,
      title,
      scope: ['src'],
      origin: 'demo',
      criteria:
        title +
        text(
          '. Les tests existants restent verts et le cas est couvert.',
          '. Add a test for this case and keep existing tests green.',
        ),
      topic: text('Expérience utilisateur', 'User experience'),
      proof: 'regression',
      route: kind === 'approval' ? 'express' : 'delegated',
    });
    if (kind === 'open') continue;
    t = await record(t, 'claim', { session: randomUUID() });
    t = await record(t, 'plan', {
      text: text(
        'Lire le comportement existant, couvrir le cas limite et vérifier les autres parcours.',
        'Read the current implementation, cover the edge case and verify the other flows.',
      ),
    });
    if (kind === 'work') {
      const scale = project === 'atlas' ? 1 : 3;
      await record(t, 'usage', {
        role: 'worker',
        usage: {
          ...emptyUsage(),
          requests: 5 * scale,
          input: 180 * scale,
          output: 1740 * scale,
          read: 38940 * scale,
          write60: 8420 * scale,
          peak: 21421 * scale,
          usd: 0.11 * scale,
        },
      });
      continue;
    }
    if (kind === 'waiting') {
      await record(t, 'ask', {
        text: text(
          'Quel enregistrement garder quand deux versions diffèrent ?',
          'Which record should we keep if two versions differ?',
        ),
        choices: [
          text('Le plus récent', 'The latest version'),
          text('Le premier importé', 'The first import'),
        ],
        recommendation: text(
          'Le plus récent, pour conserver les corrections.',
          'Keep the latest version to preserve corrections.',
        ),
      });
      continue;
    }
    if (kind === 'done') {
      t = await record(t, 'ask', {
        text: text('Quel format conserver sur mobile ?', 'Which size should mobile keep?'),
        choices: [text('Compact', 'Compact'), text('Standard', 'Standard')],
        recommendation: text(
          'Compact, pour conserver les deux actions.',
          'Compact, to keep both actions visible.',
        ),
        audience: 'holder',
      });
      t = await record(t, 'answer', { text: 'Compact' });
      t = await record(t, 'resume', { session: randomUUID() });
    }
    t = await record(t, 'usage', {
      role: kind === 'approval' ? 'patch' : 'worker',
      usage:
        kind === 'approval'
          ? {
              ...emptyUsage(),
              requests: 1,
              input: 2,
              output: 319,
              read: 2190,
              write5: 715,
              peak: 3226,
              usd: 0.0104,
            }
          : {
              ...emptyUsage(),
              requests: 8,
              input: 402,
              output: 2238,
              read: 80400,
              write5: 15209,
              peak: 20100,
              usd: 0.14,
            },
    });
    t = await record(t, 'submit', {
      sha: 'aed42bc9097e3ca9c64fc7584d903d0f9e79c8f2',
      base: 'ed8cfd274f33b2a7532758cb7a1ab5b15a74cde5',
      files: ['src/interface.ts'],
      gates: ['check', 'regression'],
      findings:
        kind === 'approval'
          ? [
              text(
                'Le gabarit du second rappel omet la date limite.',
                'The second reminder template omits the deadline.',
              ),
            ]
          : [],
      summary: text('Les contrôles de régression sont verts.', 'Regression checks passed.'),
      assumptions:
        kind === 'approval'
          ? [
              text(
                'Le lien doit rester valable pendant une semaine.',
                'The link should stay valid for a week.',
              ),
            ]
          : [],
      complete: true,
    });
    if (kind === 'done')
      await record(t, 'land', { sha: t.evidence!.sha, delivery: 'relais/' + project + '/integration' });
  }
}
