import { randomUUID } from 'node:crypto';
import { type Client } from './client.js';
import { emptyUsage } from '../core/types.js';
export async function examples(c: Client) {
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
    let t = await c.create({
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
    t = await c.change(t, 'claim', { session: randomUUID() });
    t = await c.change(t, 'plan', {
      text: 'Lire le comportement existant, couvrir le cas limite et vérifier les autres parcours.',
    });
    if (kind === 'work') continue;
    if (kind === 'waiting') {
      await c.change(t, 'ask', {
        text: 'Quel enregistrement garder quand deux versions diffèrent ?',
        choices: ['Le plus récent', 'Le premier importé'],
        recommendation: 'Le plus récent, pour conserver les corrections.',
      });
      continue;
    }
    t = await c.change(t, 'usage', {
      usage: {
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
    t = await c.change(t, 'submit', {
      sha: 'a'.repeat(40),
      base: 'b'.repeat(40),
      files: ['src/interface.ts'],
      gates: ['check', 'regression'],
      summary: 'Les contrôles de régression sont verts.',
      assumptions: kind === 'approval' ? ['Le lien doit rester valable pendant une semaine.'] : [],
      complete: true,
    });
    if (kind === 'done')
      await c.change(t, 'land', { sha: t.evidence!.sha, delivery: 'relais/integration' });
  }
}
