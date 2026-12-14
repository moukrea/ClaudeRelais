# Claude Relais

Lance Claude Code avec des réglages de contexte mesurables. Transforme une demande isolée en ticket vérifiable et garde le suivi hors du dépôt. Le tableau de bord se consulte dans le navigateur, sur le poste ou en équipe avec Cloudflare.

[Guide pas à pas](docs/guide.md) · [Déploiement et accès](docs/cloudflare.md) · [Proposition de refonte](docs/proposition.md) · [Résultats et protocole](docs/benchmarks/README.md)

![Tableau des tickets dans le magasin de démonstration](docs/screenshots/board.png)

## Essayer en cinq minutes

Prérequis de référence sous Linux, Git, Node.js 22.19 ou ultérieur, npm et Bubblewrap (`bwrap`) avec les espaces de noms utilisateur autorisés. Claude Code est nécessaire pour les appels à un modèle. `gh` sert ici à cloner le dépôt privé.

```bash
mkdir -p ~/Code/Personnal
cd ~/Code/Personnal
gh repo clone moukrea/claude-relais
cd claude-relais
./install.sh
claude-relais doctor
claude-relais lab
claude-relais demo --open
```

Le lien d’installation est `~/.local/bin/claude-relais`. Si le répertoire est absent du PATH, l’ajouter au profil du shell. `lab` valide un cycle rouge puis vert dans un dépôt jetable. `demo` affiche sept tickets fictifs sur quatre projets. Les deux fonctionnent sans quota Claude. Fermer la démo avec Ctrl+C.

**Permissions.** Le premier lancement de l’installateur propose un accord local. Réserver le mode sans permissions aux machines dédiées. Après confirmation, chaque session Relais reçoit `--dangerously-skip-permissions`, y compris les reprises, l’implémentation et la revue. Les sessions `claude` ordinaires gardent leurs réglages. `claude-relais setup --standard` désactive ce mode. `claude-relais setup --dedicated` permet de le confirmer plus tard. Les contrôles de preuve et l’isolation de Bubblewrap ne protègent pas toute la session interactive.

## Quel parcours choisir ?

| Travail                             | Entrée                                                              | Comportement                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Discussion, diagnostic ou retouches | `claude-relais --name interface`                                    | Même conversation, sorties plafonnées, outils de tickets disponibles                               |
| Conversation sans outils Relais     | `claude-relais --direct --name diagnostic`                          | Réglages économiques du profil, sans plugin ni MCP Relais                                          |
| Correction précise, livrable seule  | `claude-relais quick "…" --scope src/fichier.js`                    | Un ticket, tentative en une requête si possible, retour à l’implémenteur avec outils si nécessaire |
| Travail autonome plus long          | `claude-relais ticket "…" --criteria "…" --scope src --proof tests` | Dossier court, test rouge, implémentation, revue selon le risque. `go ID` démarre le travail       |
| Changements liés                    | `claude-relais chantier ./chantier.json`                            | Étapes ordonnées, preuve d’ensemble et livraison unique                                            |
| Consultation sans modèle            | `claude-relais status`, `inbox`, `stats`, `dashboard --open`        | Tickets et consommation du profil courant                                                          |

La CLI interactive peut agir sur le checkout courant. Les tickets sont implémentés dans des worktrees séparés. `--full` conserve les intégrations Claude du poste, `-c --name interface` reprend un sujet. Sans `--delegate`, les outils de conversation préparent des tickets sans lancer d’implémenteur en arrière-plan.

## Premier projet

Depuis un dépôt Git de confiance, adapter les chemins et les commandes de test à un **checkout neuf**. Le bac à sable de preuve n’a ni réseau ni dépendances ignorées du checkout principal.

```bash
claude-relais init --project vitrine --space Studio \
  --check 'node --test' --regression 'node --test' \
  --sensitive 'src/auth,infra' --budget 2

claude-relais verify
claude-relais quick "Gérer la liste vide" \
  --criteria "Retourner [] si la collection est vide" \
  --scope src/liste.js --budget 0.50 --dry-run
```

`verify` exécute la recette dans un worktree jetable, sans lancer Claude. Si les tests requièrent des paquets locaux, voir [le montage en lecture seule](docs/guide.md#dépendances-locales-en-lecture-seule). Vérifier la simulation. Retirer `--dry-run` pour exécuter. `--no-run` conserve le brouillon pour plus tard. Le budget est exprimé en équivalent API. Il est appliqué au lancement et peut être dépassé par la dernière réponse du fournisseur.

Par défaut la livraison attend une validation humaine. Remplacer `ID` par le numéro de ticket affiché et `SHA` par le commit vérifié.

```bash
claude-relais inbox
claude-relais show ID
claude-relais diff ID
claude-relais approve ID --commit SHA
claude-relais land ID
git diff main...relais/vitrine/integration
```

Les commandes ci-dessus visent la livraison. Pour un plan sensible, utiliser `approve ID --start` après lecture du plan. La branche de base et son checkout restent intacts. Pour plusieurs dépôts, exécuter `init --discover` dans leur dossier parent et examiner la liste avant `init --discover --apply --space Studio`. [Voir les recettes, questions, risques, reprises et forges](docs/guide.md).

## Partager avec un autre poste

Un profil local s’appuie sur SQLite et appartient à un seul poste. Pour un même tableau sur deux machines ou pour plusieurs membres, déployer un Worker et D1 puis enrôler chaque poste avec un code distinct. Les rôles lecture, membre et responsable sont attribués par projet. Le tableau de bord reste en lecture seule. La copie de tickets locaux est facultative et explicite. Le magasin ne transporte ni branches Git ni recettes.

```bash
npm run test:cloud
npm run test:https
npm run deploy -- --dry-run
```

Ces commandes vérifient l’émulateur et le paquet sans publier. Le test HTTPS facultatif nécessite OpenSSL, curl et Chromium. Il relie le Worker local, D1, la CLI et le navigateur dans le même scénario. [Suivre le guide Cloudflare pour le déploiement réel](docs/cloudflare.md).

## Mesurer les gains

Sur [trois petits travaux synthétiques](docs/benchmarks/README.md) répétés trois fois chacun, le parcours express a réduit de **84,76 % les tokens** et **64,07 % le coût équivalent API** en médiane appariée face à l’implémenteur avec outils. Les 36 exécutions comparées ont passé les tests visibles et cachés. Sur ces mêmes travaux, imposer une session de cadrage supplémentaire a coûté 77,63 % de plus. Ces observations ne garantissent pas la même économie sur des travaux longs ou interactifs.

```bash
claude-relais report docs/benchmarks/bench-v3.json
claude-relais usage --audit --days 7
claude-relais usage --relais --days 7
claude-relais stats --days 30
```

Le rapport relit le banc sans consommer de quota. `usage` analyse les compteurs des transcripts locaux. `usage --relais` isole les lancements de ce profil sur le poste, y compris les conversations directes et les consultations. `stats` regroupe les exécutions des tickets. Le tableau distingue le volume, les caches et l’équivalent API. Il ne prédit pas le renouvellement du quota.

![Répartition des consommations des tickets fictifs par projet et parcours](docs/screenshots/usage.png)

Pour les sujets longs, `claude-relais topics` liste les conversations ouvertes depuis le dossier courant. `claude-relais topics interface` affiche la note et les sessions du sujet. `claude-relais --name interface -c --dry-run` indique si une reprise exige un choix. Le [guide de reprise](docs/guide.md#retrouver-un-sujet-long) explique comment conserver les décisions sans recharger un ancien contexte complet.

## Développement et mise à jour

```bash
npm ci
# Si aucun Chrome ou Chromium compatible n’est installé
npx playwright install --only-shell chromium
npm run check
node scripts/probe-claude.mjs
```

`npm run check` vérifie le format puis exécute les tests Node, Wrangler local avec D1, la compilation du Worker et les tests Playwright. La configuration cherche un Chrome ou Chromium système dans `/usr/bin`. Pour sélectionner un autre exécutable, utiliser `CHROME_BIN=/chemin/vers/chromium npm run test:ui`. La dernière commande du bloc vérifie le binaire Claude réel sur un fournisseur local simulé et sans clé réelle. Ces vérifications n’envoient aucun prompt au service Claude. Le [banc payant](docs/benchmarks/README.md) exige explicitement `--real --budget USD`.

Pour mettre à jour, terminer les exécutions en cours, puis `git pull --ff-only` et `npm ci` depuis le dépôt. `./install.sh --uninstall` enlève seulement le lien vers la commande. Les profils, worktrees et bases restent disponibles. Les polices embarquées sont accompagnées de leurs [licences](docs/licenses).
