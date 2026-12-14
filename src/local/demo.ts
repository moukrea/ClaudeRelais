import { randomUUID } from 'node:crypto';
import { Client } from './client.js';
import { emptyUsage } from '../core/types.js';
import { serve } from '../core/api.js';
import { ensure } from '../core/foundation.js';
async function member(owner: Client, account: string, label: string, projects: string[]) {
  ensure(owner.db, 400, 'Démonstration locale uniquement');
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
export async function examples(c: Client) {
  ensure(c.db, 400, 'Démonstration locale uniquement');
  const projects = [
    ['atlas', 'Atlas', 'Application web et parcours de navigation.'],
    ['courrier', 'Courrier', 'Distribution des notifications de l’équipe.'],
    ['prisme', 'Prisme', 'Bibliothèque de composants.'],
    ['registre', 'Registre', 'Service de données.'],
  ];
  for (const [id, name, summary] of projects)
    await c.admin('project', {
      project: id,
      name,
      summary,
      spaces: id === 'registre' ? ['Services'] : ['Atelier'],
    });
  const developer = await member(c, 'sacha', 'Portable', ['prisme', 'courrier']);
  const lead = await member(c, 'ines', 'Bureau', ['registre', 'atlas']);
  const items = [
    ['prisme', 'Ajouter les variantes compactes du sélecteur', 'done'],
    ['atlas', 'Adapter la navigation aux petits écrans', 'open'],
    ['courrier', 'Rendre les rappels de lecture optionnels', 'open'],
    ['registre', 'Dédupliquer les entrées importées', 'waiting'],
    ['prisme', 'Aligner les états du champ de recherche', 'work'],
    ['courrier', 'Vérifier le lien de désinscription', 'approval'],
    ['atlas', 'Conserver les filtres à la réouverture', 'work'],
  ] as const;
  for (const [project, title, kind] of items) {
    const user =
      kind === 'approval' || (project === 'atlas' && kind === 'work')
        ? c
        : project === 'registre' || project === 'atlas'
          ? lead
          : developer;
    let t = await user.create({
      project,
      title,
      scope: ['src'],
      origin: 'demo',
      criteria: title + '. Les tests existants restent verts et le cas est couvert.',
      topic: 'Expérience utilisateur',
      proof: 'regression',
      route: kind === 'approval' ? 'express' : 'delegated',
    });
    if (kind === 'open') continue;
    t = await user.change(t, 'claim', { session: randomUUID() });
    t = await user.change(t, 'plan', {
      text: 'Lire le comportement existant, couvrir le cas limite et vérifier les autres parcours.',
    });
    if (kind === 'work') {
      const scale = project === 'atlas' ? 1 : 3;
      await user.change(t, 'usage', {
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
      await user.change(t, 'ask', {
        text: 'Quel enregistrement garder quand deux versions diffèrent ?',
        choices: ['Le plus récent', 'Le premier importé'],
        recommendation: 'Le plus récent, pour conserver les corrections.',
      });
      continue;
    }
    t = await user.change(t, 'usage', {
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
    t = await user.change(t, 'submit', {
      sha: 'a'.repeat(40),
      base: 'b'.repeat(40),
      files: ['src/interface.ts'],
      gates: ['check', 'regression'],
      findings: kind === 'approval' ? ['Le gabarit du second rappel omet la date limite.'] : [],
      summary: 'Les contrôles de régression sont verts.',
      assumptions: kind === 'approval' ? ['Le lien doit rester valable pendant une semaine.'] : [],
      complete: true,
    });
    if (kind === 'done')
      await user.change(t, 'land', { sha: t.evidence!.sha, delivery: 'relais/integration' });
  }
}
