# Claude Relais

Claude Relais lance Claude Code, garde les tickets à l’extérieur des dépôts et vérifie le commit livré. Le tableau de bord se consulte dans le navigateur. Les écritures passent par le terminal ou les outils du lead.

## Essayer en local

Linux, Git, Node.js 22.13 ou ultérieur, npm et Claude Code. Pour les preuves isolées, installer aussi Bubblewrap (`bwrap`). Le compte Claude est nécessaire uniquement pour les appels à un modèle.

```bash
mkdir -p ~/Code/Personnal
cd ~/Code/Personnal
gh repo clone moukrea/claude-relais
cd claude-relais
./install.sh
claude-relais doctor
claude-relais demo --open
```

Le lien pointe sur `~/.local/bin/claude-relais`. La démo utilise un magasin temporaire, quatre projets et sept tickets fictifs. Elle ne dépense aucun token. Fermer avec Ctrl+C.

Lors de l’installation, confirmer le mode sans permissions uniquement sur un poste dédié. Après accord, **chaque session Relais** reçoit `--dangerously-skip-permissions`, y compris les reprises et la revue. Les sessions `claude` ordinaires restent inchangées. Sans accord, le lead garde ses permissions normales et les travailleurs utilisent les outils restreints de Claude Code. `claude-relais setup --standard` désactive le contournement. `claude-relais setup --dedicated` permet de le confirmer plus tard.

## Quel parcours choisir ?

| Travail                                         | Entrée                                                              | Comportement                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Discussion, diagnostic ou retouches successives | `claude-relais --name interface`                                    | Même conversation, sorties plafonnées, pas de ticket imposé.                                                 |
| Correction précise, livrable seule              | `claude-relais quick "…" --scope src/fichier.js`                    | Ticket et prise, puis implémenteur direct. Les mêmes vérifications restent obligatoires.                     |
| Travail autonome plus long                      | `claude-relais ticket "…" --criteria "…" --scope src --proof tests` | Spécification, dossier local, test rouge, implémentation, revue selon le risque. `go ID` démarre le travail. |
| Suivi sans modèle                               | `claude-relais status`, `inbox`, `dashboard --open`                 | Consultation du magasin courant.                                                                             |

## Lier un dépôt

Depuis un dépôt Git de confiance avec au moins un commit, remplacer les commandes de preuve par celles du projet. Elles tournent dans un worktree neuf. Le bac à sable Linux coupe le réseau et ne dispose pas des dépendances installées dans le checkout principal.

```bash
claude-relais init --project vitrine --space Studio --check 'node --test' --regression 'node --test' --sensitive 'src/auth,infra'
claude-relais quick "Gérer la liste vide" --criteria "Retourner [] si la collection est vide" --scope src/liste.js
claude-relais inbox
```

Le ticket s’arrête sur une validation humaine par défaut. Lire le diff avec `claude-relais diff ID`, approuver le SHA affiché avec `claude-relais approve ID --commit SHA` puis lancer `claude-relais land ID`. L’intégration est locale sur `relais/vitrine/integration`. La branche de base et son checkout restent intacts.

Pour un espace de plusieurs dépôts, lancer `claude-relais init --discover` dans leur dossier parent. Examiner la liste, puis relancer avec `--apply --space Studio`. Configurer les preuves dépôt par dépôt. Ouvrir ensuite `claude-relais` depuis le parent. Pour conserver tous les plugins et MCP du poste, utiliser `--full`. Pour reprendre un sujet, utiliser `claude-relais -c --name interface`.

## Partager

Un magasin local correspond à un seul poste. Pour deux machines ou une équipe, déployer un Worker et D1, puis enrôler chaque poste avec un code distinct. Les rôles se donnent projet par projet. Le code source et les transcripts restent sur le poste. Le magasin partagé reçoit notamment les titres, critères, notes, chemins, preuves et mesures. Vérifier ces champs avant d’y placer des données confidentielles.

```bash
npm run deploy -- --dry-run
```

## Développement

```bash
npm ci
npm test
npm run test:cloud
npx playwright install chromium
npm run test:ui
node scripts/probe-claude.mjs
```

Le test Cloudflare utilise une base D1 locale jetable. Le test du binaire Claude utilise un fournisseur simulé sur la boucle locale. Ces commandes ne dépensent pas de quota. Le banc payant exige `bench --real --budget USD`.

Pour mettre à jour le programme, utiliser `git pull --ff-only` puis `npm ci` depuis son dépôt. `./install.sh --uninstall` enlève seulement le lien vers la commande.
