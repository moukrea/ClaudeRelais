# Contribuer à Claude Relais

[English](development.md) · [Installation](../README.fr.md#installation) · [Guide](guide.fr.md) · [Déploiement](cloudflare.fr.md) · [Mesures](benchmarks/README.fr.md)

Utiliser Linux avec Git, Rust 1.91 ou plus récent, Cargo, un compilateur C, CMake, Node.js 22.19 ou plus récent, npm, tmux et Bubblewrap. Les espaces de noms utilisateur doivent fonctionner. Les tests de terminal utilisent `script` du paquet util-linux ou Python 3. À la racine d’une copie neuve du dépôt, lancer les vérifications.

```sh
npm ci --include=dev
npm run check
npm run test:https
npm run test:terminal
```

`npm ci` prépare `build/web/`. Rust embarque ces fichiers dans `target/debug/claude-relais`. Utiliser ce binaire pour essayer une modification. `npm run build` laisse la commande installée intacte. Pour installer une version optimisée depuis les sources, terminer les travaux actifs puis lancer `./install.sh --from-source --no-setup`. Le binaire publié s’installe sans outils de développement.

La fenêtre, `claude-relais-app`, est une seconde crate dans `crates/relais-app`. Elle a besoin des en-têtes de GTK 3 et de WebKitGTK 4.1 (`libgtk-3-dev` et `libwebkit2gtk-4.1-dev` sous Debian et Ubuntu) : `cargo build` et `cargo test` seuls la laissent donc de côté. La compiler avec `cargo build -p claude-relais-app` et l’essayer sans aucun profil avec `target/debug/claude-relais-app --demo`. Son cadre, son dialogue de mise à jour et ses propres pages sont dans `crates/relais-app/ui/`. L’app les ajoute au tableau qu’elle affiche, quel qu’il soit : un serveur d’équipe n’a pas besoin d’être à la même version. `RELAIS_APP_TRACE=1` affiche le début de chaque message que la page envoie à la fenêtre.

La suite utilise Chrome ou Chromium dans `/usr/bin`. Définir `CHROME_BIN` pour choisir un autre exécutable ou lancer `npx playwright install --only-shell chromium` en l’absence de navigateur système. Le test HTTPS utilise aussi OpenSSL et curl.

Pour Firefox et WebKit, installer les moteurs Playwright et leurs dépendances Linux. Seules les captures de diagnostic facultatives sont ignorées sur WebKit, car Playwright y injecte un style en ligne. Les assertions et la politique de sécurité du tableau restent actives.

```sh
npx playwright install firefox webkit
RELAIS_UI_BROWSER=firefox npm run test:ui
RELAIS_UI_BROWSER=webkit npm run test:ui
```

| Commande                | Rôle                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `npm run build`         | Ressources web, polices IBM Plex et CLI Rust                                               |
| `npm run typecheck`     | Types du Worker et du tableau, sans écrire de fichier                                      |
| `npm run format`        | Met en forme Rust, TypeScript, scripts, tests et documentation. `bench/` reste à part      |
| `npm test`              | Tests unitaires Rust, contrat du service SQLite et tests d’intégration de la CLI           |
| `npm run test:ui`       | Tableau jetable, fenêtre Questions et guide sous Playwright                                |
| `npm run test:cloud`    | Wrangler local, D1, Durable Object, relais entre deux postes et déploiement à blanc        |
| `npm run test:https`    | Connexion, écritures refusées, signaux WSS pour Rust et Chromium et retrait de droits      |
| `npm run check`         | Mise en forme, `npm test`, Clippy, cohérence du guide, Cloudflare local et Chromium        |
| `npm run test:terminal` | Claude Code installé, fournisseur sur la boucle locale, vrais terminaux et réglages isolés |

La suite de tests du terminal utilise un dossier personnel temporaire et des dépôts Git synthétiques. Neuf parcours interactifs couvrent le lancement dans un projet, un espace, la première utilisation, un ticket fait dans la conversation, la réception d’une alerte au repos, le report, la validation et le commit d’intégration. Côté agent, on vérifie la saisie au clavier, les demandes de permission, la reprise et la limite de requêtes. Le dernier essai utilise un double de test local.

Pour contrôler les relances avec le client installé, lancer ces essais après la compilation. Le fournisseur local donne des réponses prédéfinies. Le délai est ramené à quelques secondes. Les trois premiers essais vérifient l’attente avant accord, la relance unique et l’arrêt après livraison. Les deux derniers introduisent une question pendant une pause et vérifient qu’elle reste sans réponse. Ces essais ne mesurent aucun prix.

```sh
node scripts/test-terminal.mjs --watch=1h
node scripts/test-terminal.mjs --watch=5m
node scripts/test-terminal.mjs --watch=off
node scripts/test-terminal.mjs --workspace --watch=5m
node scripts/test-terminal.mjs --workspace --watch=off
```

Pour vérifier Jaunt après compilation, lancer `node scripts/test-terminal.mjs --workspace --jaunt` depuis un terminal Jaunt actif. Le test ouvre un onglet temporaire. La suite ordinaire utilise un serveur tmux isolé. Le programme Linux `script` ou Python 3 fournit un pseudo-terminal à l’orchestrateur.

Aucune de ces vérifications ne consomme de quota. [Mesurer une version](#mesurer-une-version) en consomme.

## Ouvrir une pull request

Le titre décide de la prochaine version. Il doit suivre les [Conventional Commits](https://www.conventionalcommits.org/), par exemple `fix(app): …`. Le type est `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `style` ou `revert`. La portée est facultative. Un point d’exclamation avant les deux-points signale un changement incompatible.

| Workflow                      | Quand                                              | Ce qu’il vérifie                                                                                                                          |
| ----------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml`    | À chaque pull request                              | Le titre, la mise en forme, le guide généré, Clippy, les tests Rust et Node.js, le guide dans un navigateur et le démarrage de la fenêtre |
| `.github/workflows/bench.yml` | Quand `bench/` ou ce workflow change, ou à la main | Les outils du banc et leurs projets synthétiques, de vrais terminaux des deux côtés et le rejeu des deux scénarios de onze étapes         |

Aucun des deux n’appelle de modèle. Avant de pousser, lancer `npm run format`. Après une modification dans `scripts/guide/`, `docs/ui/`, `public/` ou `docs/benchmarks/`, lancer aussi `npm run guide`.

## Préparer une version Linux

Chaque push sur `main` est publié par `.github/workflows/release.yml`. La version vient des commits fusionnés depuis le dernier tag : un changement incompatible monte la majeure (la mineure avant la 1.0), `feat` la mineure, le reste le correctif (`scripts/next-version.sh`, qui écrit aussi les notes de version). Le workflow inscrit cette version dans sa copie avec `scripts/set-version.mjs`, empaquette, installe le résultat dans un dossier personnel vide et publie. Le dépôt garde une version de développement.

Pour produire les mêmes fichiers à la main sur une machine Linux x86_64, installer `musl-tools`, binutils et les en-têtes de la fenêtre ci-dessus, puis la cible Rust et les notices de sa bibliothèque standard. Lancer `npm ci --include=dev` une fois dans le dépôt. Choisir un nouveau répertoire pour le résultat.

```sh
rustup target add x86_64-unknown-linux-musl
./scripts/package-linux.sh target/package
(cd target/package && sha256sum --check SHA256SUMS)
```

Le script vérifie les versions, compile un exécutable statique et la fenêtre, réunit les licences et calcule les empreintes. Il ne publie rien. Si la distribution place la notice de musl ailleurs, indiquer son chemin dans `MUSL_COPYRIGHT`. Essayer les fichiers dans un dossier personnel isolé avec `./install.sh --release-dir target/package --no-setup`. Les six fichiers partent ensemble avec le tag Git correspondant, comme dernière version : la commande d’installation télécharge `install.sh` depuis `releases/latest`, et ce script installe la version avec laquelle il a été empaqueté. Un poste hors ligne peut utiliser le même installateur et le dossier de la version.

## Mesurer une version

Les chiffres publiés décrivent une seule version de Relais : la dernière mesurée. Ils viennent de deux fichiers, qui contiennent des compteurs et des prix. Ils ne contiennent ni demande, ni code, ni transcription.

| Fichier                       | Contenu                                             | Lu par                     |
| ----------------------------- | --------------------------------------------------- | -------------------------- |
| `docs/benchmarks/usages.json` | Chaque usage mesuré, un relevé par passage          | `scripts/guide/usages.mjs` |
| `docs/benchmarks/chain.json`  | Les passages des huit tickets liés, étape par étape | `scripts/guide/chain.mjs`  |

[Le banc](../bench/README.md) mène un seul côté à travers un scénario. Un côté est Claude Code seul, ou Relais. Sans `--real`, il affiche les étapes et ne lance rien.

Avec `--real`, les sessions sont payantes. Un `--budget` positif est alors exigé, en dollars et en équivalent API. Le banc le contrôle entre deux étapes et compte le lecteur indépendant. Chaque passage a son budget. Pour un seuil global, déduire les `spentUsd` des passages précédents avant le suivant. Ne jamais utiliser un dépôt réel, des identifiants ou des données client comme exemples de test.

1. **Choisir le binaire.** Prendre celui qui est publié pour la version à mesurer. L’utiliser pour tous les passages avec Relais. Le banc relève sa version et son empreinte.
2. **Mesurer les deux côtés.** Donner aux deux côtés d’un scénario les mêmes options et la même version de Claude Code. Faire au moins deux passages par côté. À partir de quatre par côté, un test statistique peut départager des prix qui se recoupent.

   ```sh
   node bench/run.mjs --side plain --case everyday --out passes/everyday-c1 \
     --model claude-opus-5-6 --effort high --extensions none --budget 10 --real
   node bench/run.mjs --side relais --case everyday --out passes/everyday-r1 \
     --model claude-opus-5-6 --effort high --extensions none --budget 10 --real
   ```

3. **Les comparer.** Lancer `node bench/report.mjs passes/everyday-c1 passes/everyday-r1` et examiner chaque avertissement. Refaire un passage touché par une interruption ou un changement de compte.
4. **Écrire les relevés.** Remplacer les passages des deux fichiers, avec un relevé par passage. Aucun script ne le fait. Les compteurs viennent de `pass.json` et du rapport avec `--json`, où `usd` correspond à `measuredUsd` et `closedUsd` à `closingUsd`. `readerUsd` est `spentUsd` moins le prix à la clôture. `relais` contient les douze premiers caractères de l’empreinte. Garder dans `usages.json` les passages dont une étape a échoué, et nommer l’étape dans `failed`. Ne pas versionner les dossiers des passages.
5. **Régénérer le site** avec `npm run guide`.
6. **Mettre à jour les tableaux**, et les phrases qui les résument, dans `README.md` et `docs/benchmarks/README.md`, dans les deux langues. Les tests ci-dessous les comparent aux fichiers, case par case. Quand un tableau diffère, l’échec affiche les lignes attendues.

   ```sh
   node --test tests/usages.test.mjs tests/chain-measures.test.mjs
   ```

La génération s’arrête quand les chiffres ne sont pas comparables : deux versions de Relais, deux compilations sous une même version, un usage mesuré d’un seul côté ou deux côtés sur des versions différentes de Claude Code. Pour les huit tickets, elle refuse aussi un passage avec une étape échouée ou une correction. Elle s’arrête enfin quand aucun usage ne montre d’économie, car les textes du guide en annoncent une. Les revoir d’abord.

Le banc n’a pas de scénario pour la liste laissée à deux postes.

## Mesure locale des échanges

Choisir les dossiers des journaux Claude Code des projets à mesurer. Ce script facultatif tourne sur le poste, sans appel au modèle. Il affiche uniquement des totaux.

```sh
node scripts/measure-coordination.mjs \
  --from 2026-01-01T00:00:00Z --to 2026-01-31T00:00:00Z \
  /chemin/vers/le/dossier/de/journaux
```

- La période inclut le début et exclut la fin. Le script parcourt les fichiers `.jsonl` et leurs sous-dossiers, y compris les sous-agents. Il ignore les liens symboliques. Il retient le maximum de chaque compteur par identifiant de requête ou, à défaut, de message de l’assistant.
- `send` compte les requêtes contenant `SendMessage`. Pour une autre messagerie, indiquer la fin du nom de l’outil et le préfixe des messages reçus, par exemple `--send-tool team_send --incoming-prefix "[team bridge]"`. `afterIncoming` retient la première requête de l’assistant après un message entrant reconnu dans le même journal. Un message humain interrompt cette attribution. `sendOrReceive` compte chaque requête une seule fois. `questions` couvre `AskUserQuestion` et, en option, une commande comme `--ask-command "team ask"`.
- `invalidLines` compte les lignes candidates illisibles toutes dates confondues. `missingUsage` compte les entrées de l’assistant dans la période sans identifiant ou relevé exploitable. Des journaux incomplets ou des messages non reconnus peuvent faire baisser les chiffres.
- Lire séparément l’entrée, la sortie, la lecture et l’écriture du cache. Une requête peut aussi faire avancer le travail. Son volume ne permet pas de déduire le coût du seul échange ni de prédire une économie. Pour cela, comparer les mêmes tâches avec et sans Relais, en comptant la conversation et les contrôles, et ne garder que des résultats équivalents.

Garder privés les journaux bruts. Le script ne les envoie nulle part.

## Prévisualiser le tableau

```sh
npm run build
target/debug/claude-relais demo --lang fr --open
```

La CLI ouvre une nouvelle démo sur un port local libre. Fermer avec Ctrl+C. Si le navigateur reste fermé, utiliser l’URL et le code à usage unique du terminal. `--lang fr` choisit le contenu des tickets. **Réglages** change séparément la langue de l’interface.

Maintenir les listes de fichiers autorisés du tableau dans `crates/relais/src/web.rs` et `src/core/api.ts`. La fenêtre Questions utilise une origine locale distincte, une clé à usage unique et un canal dédié. Ne jamais exposer son canal d’écriture au tableau. Le service SQLite natif et le Worker doivent passer le même contrat dans `tests/contract.mjs`.

## Prévisualiser le guide

Modifier ensemble les textes anglais et français dans `scripts/guide/`. Régénérer les pages, les variables de thème et les ressources avant de les versionner. Chaque page intègre ses styles, la navigation et les parcours animés. Seules les polices, les captures et les icônes du navigateur se chargent séparément.

| Élément                                       | Sources à modifier                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------- |
| Menus, infobulles et indicateurs de sélection | `public/controls.css` et `public/controls.js`. Le guide les intègre.                  |
| Navigation, recherche et choix du dossier     | `docs/ui/site.js` et `docs/ui/site.css`                                               |
| Parcours animés : textes et objets affichés   | `scripts/guide/walk.mjs`. Une histoire est une liste d’étapes sur six stations fixes. |
| Parcours animés : piste, panneau et lecture   | `docs/ui/walk.css` et `docs/ui/walk.js`                                               |
| Schémas des autres chapitres                  | `scripts/guide/scenes.mjs` et `docs/ui/site.css`                                      |

Utiliser `data-picker` autour d’un sélecteur nommé, `data-rail` sur un groupe de choix et `data-tip` pour les indications courtes. Émettre `relais:paint` après remplacement des contrôles. Un nom stable sur `data-rail` conserve la position de l’indicateur quand le tableau se redessine.

```sh
npm run guide
npm run guide:check
npm run guide:preview
```

Ouvrir l’URL affichée. La prévisualisation reprend le chemin `/ClaudeRelais/`. La racine suit la langue du navigateur. Les liens `en/` et `fr/` imposent la langue. Le thème suit le système avec un repli sombre. Vérifier la navigation au clavier, la réduction des animations, les écrans étroits et les deux langues. GitHub Pages sert `/docs` sur `main` avec `.nojekyll`. Le site n’accède à aucun magasin de tickets.

```sh
npx playwright test tests/guide
RELAIS_GUIDE_URL=https://moukrea.github.io/ClaudeRelais/ npx playwright test tests/guide
```

La première commande lance la prévisualisation isolée. La seconde rejoue les contrôles sur le site publié.

Ouvrir chaque chapitre qui contient un parcours, comme `#start`, `#questions` ou `#cross-project`. Un parcours montre une seule étape à la fois, sur la même piste de six stations. Il se lit une fois seul, attend sous le pointeur et s’arrête dès qu’on choisit une étape. Vérifier **Suivant**, **Précédent**, les repères et les flèches du clavier, puis la liste numérotée avec les animations réduites et sans JavaScript. Les liens déjà publiés doivent toujours aboutir. `tests/guide-walk.spec.mjs` les contrôle.

Une étape tient en un titre, une phrase et un ou deux objets concrets. Après une modification des phrases dites dans un parcours (`script()` dans `walk.mjs`), reconstruire le binaire et lancer la commande ci-dessous. La CLI Rust rejoue ces phrases dans des dépôts Git isolés, avec des réponses d’agents prédéfinies.

```sh
node --test tests/feature.test.mjs tests/walkthrough.test.mjs tests/walkthrough-chat.test.mjs
```

- `feature.test.mjs` couvre une correction en une ligne sans appel d’implémentation supplémentaire, et un prix corrigé entre deux dépôts.
- `walkthrough.test.mjs` couvre un agent qui pose une question, et un fichier sensible relu avant l’accord. Les deux se déroulent à côté d’un brouillon inachevé. Il vérifie aussi que le guide montre chaque phrase rejouée.
- `walkthrough-chat.test.mjs` couvre un ticket fait dans la conversation, avec un contrôle en échec corrigé avant l’accord.

`tests/remote-reply.mjs` couvre le transport entre postes lors de `npm run test:cloud`. Aucun de ces tests ne fournit de coût. Les coûts du guide viennent uniquement des [passages publiés](benchmarks/README.fr.md).

## Ressources visuelles

`assets/logo.svg` contient le ticket monochrome avec son étoile découpée. Le tableau colore ce masque et `assets/squircle.svg` suivant l’accent et le thème. L’icône du navigateur, celle de l’écran d’accueil et les README utilisent le corail. Les [licences IBM Plex](licenses) couvrent les polices distribuées.

```sh
npm run assets
```

Cette commande régénère `assets/icon.svg` et `assets/icon-256.png`, compile le projet et démarre une démo isolée par langue. Playwright produit les deux en-têtes et les quatre captures claires et sombres à double résolution. L’écran de 1080 × 700 est entouré de 60 pixels transparents. Le [guide](guide.fr.md) comprend aussi des vues des projets, de la consommation et du mobile dans les deux langues. Les numéros de tickets et les dates changent. Vérifier les images avant le commit. Ne jamais capturer un profil de travail pour la documentation.

## Cloudflare

`npm run deploy -- --dry-run` vérifie le paquet du Worker sans le publier. Lire le [guide de déploiement](cloudflare.fr.md) avant de créer des ressources, d’appliquer des migrations ou de connecter des appareils. Chaque personne a un compte distinct et chaque poste son propre accès.
