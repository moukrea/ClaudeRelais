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

La fenêtre, `claude-relais-app`, est une seconde crate dans `crates/relais-app`. Elle a besoin des en-têtes de GTK 3 et de WebKitGTK 4.1 (`libgtk-3-dev` et `libwebkit2gtk-4.1-dev` sous Debian et Ubuntu) : `cargo build` et `cargo test` seuls la laissent donc de côté. La compiler avec `cargo build -p claude-relais-app` et l’essayer sans aucun profil avec `target/debug/claude-relais-app --demo`. Son cadre, son dialogue de mise à jour et ses propres pages sont dans `crates/relais-app/ui/`. L’app les ajoute au tableau qu’elle affiche, quel qu’il soit : un serveur d’équipe n’a pas besoin d’être à la même version.

La suite utilise Chrome ou Chromium dans `/usr/bin`. Définir `CHROME_BIN` pour choisir un autre exécutable ou lancer `npx playwright install --only-shell chromium` en l’absence de navigateur système. Le test HTTPS utilise aussi OpenSSL et curl.

Pour Firefox et WebKit, installer les moteurs Playwright et leurs dépendances Linux. Seules les captures de diagnostic facultatives sont ignorées sur WebKit, car Playwright y injecte un style en ligne. Les assertions et la politique de sécurité du tableau restent actives.

```sh
npx playwright install firefox webkit
RELAIS_UI_BROWSER=firefox npm run test:ui
RELAIS_UI_BROWSER=webkit npm run test:ui
```

| Commande                | Vérification                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `npm run build`         | Ressources web, polices IBM Plex et CLI Rust                                               |
| `npm test`              | Tests unitaires Rust, contrat du service SQLite et tests d’intégration de la CLI           |
| `npm run test:ui`       | Tableau jetable, fenêtre Questions, guide et proposition sous Playwright                   |
| `npm run test:cloud`    | Wrangler local, D1, Durable Object, relais entre deux postes et déploiement à blanc        |
| `npm run test:https`    | Connexion, lecture seule, signaux WSS pour Rust et Chromium et retrait de droits           |
| `npm run check`         | Format, tests, Clippy, cohérence du guide, Cloudflare local et Chromium                    |
| `npm run test:terminal` | Claude Code installé, fournisseur sur la boucle locale, vrais terminaux et réglages isolés |

La suite de tests du terminal utilise un dossier personnel temporaire et des dépôts Git synthétiques. Cinq parcours interactifs couvrent le lancement dans un projet, un espace, la première utilisation, la réception d’une alerte au repos, le report, la validation et le commit d’intégration. Côté agent, on vérifie la saisie au clavier, les demandes de permission, la reprise et la limite de requêtes. Le dernier essai utilise un double de test local.

Pour vérifier Jaunt après compilation, lancer `node scripts/test-terminal.mjs --workspace --jaunt` depuis un terminal Jaunt actif. Le test ouvre un onglet temporaire. La suite ordinaire utilise un serveur tmux isolé. Le programme Linux `script` ou Python 3 fournit un pseudo-terminal à l’orchestrateur.

Ces vérifications ne consomment pas de quota. Le [banc réel](benchmarks/README.fr.md) demande une action distincte. Ne jamais utiliser un dépôt réel, des identifiants ou des données client comme exemples de test.

## Préparer une version Linux

Chaque push sur `main` est publié par `.github/workflows/release.yml`. La version vient des [Conventional Commits](https://www.conventionalcommits.org/) fusionnés depuis le dernier tag : un changement incompatible monte la majeure, `feat` la mineure, le reste le correctif (`scripts/next-version.sh`, qui écrit aussi les notes de version). Le workflow inscrit cette version dans sa copie avec `scripts/set-version.mjs`, empaquette, installe le résultat dans un dossier personnel vide et publie. Le dépôt garde une version de développement. Les pull requests lancent `.github/workflows/ci.yml`.

Pour produire les mêmes fichiers à la main sur une machine Linux x86_64, installer `musl-tools`, binutils et les en-têtes de la fenêtre ci-dessus, puis la cible Rust et les notices de sa bibliothèque standard. Lancer `npm ci --include=dev` une fois dans le dépôt. Choisir un nouveau répertoire pour le résultat.

```sh
rustup target add x86_64-unknown-linux-musl
./scripts/package-linux.sh target/package
(cd target/package && sha256sum --check SHA256SUMS)
```

Le script vérifie les versions, compile un exécutable statique et la fenêtre, réunit les licences et calcule les empreintes. Il ne publie rien. Si ta distribution place la notice de musl ailleurs, indiquer son chemin dans `MUSL_COPYRIGHT`. Essayer les fichiers dans un dossier personnel isolé avec `./install.sh --release-dir target/package --no-setup`. Les six fichiers partent ensemble avec le tag Git correspondant, comme dernière version : la commande d’installation télécharge `install.sh` depuis `releases/latest`, et ce script installe la version avec laquelle il a été empaqueté. Un poste hors ligne peut utiliser le même installateur et le dossier de la version.

## Mesure locale des échanges

Choisis les dossiers des journaux Claude Code des projets à mesurer. Ce script facultatif tourne sur ton poste, sans appel au modèle. Il affiche uniquement des totaux.

```sh
node scripts/measure-coordination.mjs \
  --from 2026-01-01T00:00:00Z --to 2026-01-31T00:00:00Z \
  /chemin/vers/le/dossier/de/journaux
```

- La période inclut le début et exclut la fin. Le script parcourt les fichiers `.jsonl` et leurs sous-dossiers, y compris les sous-agents. Il ignore les liens symboliques. Il retient le maximum de chaque compteur par identifiant de requête ou, à défaut, de message de l’assistant.
- `send` compte les requêtes contenant `SendMessage`. Pour une autre messagerie, indique la fin du nom de l’outil et le préfixe des messages reçus, par exemple `--send-tool team_send --incoming-prefix "[team bridge]"`. `afterIncoming` retient la première requête de l’assistant après un message entrant reconnu dans le même journal. Un message humain interrompt cette attribution. `sendOrReceive` compte chaque requête une seule fois. `questions` couvre `AskUserQuestion` et, en option, une commande comme `--ask-command "team ask"`.
- `invalidLines` compte les lignes candidates illisibles toutes dates confondues. `missingUsage` compte les entrées de l’assistant dans la période sans identifiant ou relevé exploitable. Des journaux incomplets ou des messages non reconnus peuvent faire baisser les chiffres.
- Distingue entrée, sortie, lecture et écriture du cache. Une requête peut aussi faire avancer le travail. Son volume ne permet pas de déduire le coût du seul échange ni de prédire une économie. Compare les mêmes tâches avec et sans Relais en comptant la conversation et les contrôles. Vérifie que le résultat est équivalent.

Garde les journaux bruts privés. Le script ne les envoie nulle part.

## Prévisualiser le tableau

```sh
npm run build
target/debug/claude-relais demo --lang fr --open
```

La CLI ouvre une nouvelle démo sur un port local libre. Fermer avec Ctrl+C. Si le navigateur reste fermé, utiliser l’URL et le code à usage unique du terminal. `--lang fr` choisit le contenu des tickets. **Réglages** change séparément la langue de l’interface.

Maintenir les listes de fichiers autorisés du tableau dans `crates/relais/src/web.rs` et `src/core/api.ts`. La fenêtre Questions utilise une origine locale distincte, une clé à usage unique et un canal dédié. Le tableau doit rester en lecture seule. Le service SQLite natif et le Worker doivent passer le même contrat dans `tests/contract.mjs`.

## Prévisualiser le guide

Modifier ensemble les textes anglais et français dans `scripts/guide/`. Régénérer les pages, les variables de thème et les ressources avant de les versionner. Chaque page intègre ses styles, la navigation et le lecteur. Seules les polices, les captures et les icônes du navigateur se chargent séparément.

| Élément                                       | Sources à modifier                                                                              |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Menus, infobulles et indicateurs de sélection | `public/controls.css` et `public/controls.js`. Le guide et la proposition les intègrent.        |
| Navigation, recherche et choix du dossier     | `docs/ui/site.js` et `docs/ui/site.css`                                                         |
| Comparaison et nuit en équipe                 | `scripts/guide/feature.mjs`, `stage.mjs`, `price.mjs`, `overnight.mjs` et `docs/ui/feature.css` |
| Démonstration, remontées et illustrations     | `scripts/guide/story.mjs`, `film.mjs`, `questions.mjs` et `illustrations.mjs`                   |
| Animations et rythme des scènes               | `docs/ui/motion.css` et `docs/ui/motion.js`                                                     |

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

Ouvrir `#start`, `#demo`, `#measured-cost`, `#overnight`, `#joint-check`, `#checkout`, `#solo`, `#protected`, `#express`, `#questions` et `#cross-project`. Chaque étape doit rester sur son résultat. Vérifier le bouton de poursuite avant et après la fin de l’animation. Rejouer l’étape, la mettre en pause et ramener la barre de lecture juste avant la réponse. La question doit être visible et la réponse masquée. Vérifier le récit complet avec les animations réduites et sans JavaScript.

Après une modification des dialogues, reconstruire le binaire et lancer `node --test tests/feature.test.mjs tests/walkthrough.test.mjs`. La CLI Rust rejoue les consignes dans des dépôts Git isolés avec des réponses d’agents prédéfinies. Le premier test vérifie la correction du prix sans appel d’implémentation supplémentaire, la reprise du calcul du port et le passage du panier de 55 € à 50 €. Le second vérifie le cas du brouillon. `tests/remote-reply.mjs` couvre le transport entre postes lors de `npm run test:cloud`. Les coûts viennent uniquement des [essais archivés](benchmarks/README.fr.md).

## Ressources visuelles

`assets/logo.svg` contient le ticket monochrome avec son étoile découpée. Le tableau colore ce masque et `assets/squircle.svg` suivant l’accent et le thème. L’icône du navigateur, celle de l’écran d’accueil et les README utilisent le corail. Les [licences IBM Plex](licenses) couvrent les polices distribuées.

```sh
npm run assets
```

Cette commande régénère `assets/icon.svg` et `assets/icon-256.png`, compile le projet et démarre une démo isolée par langue. Playwright produit les deux en-têtes et les quatre captures claires et sombres à double résolution. L’écran de 1080 × 700 est entouré de 60 pixels transparents. Le [guide](guide.fr.md) comprend aussi des vues des projets, de la consommation et du mobile dans les deux langues. Les numéros de tickets et les dates changent. Vérifier les images avant le commit. Ne jamais capturer un profil de travail pour la documentation.

## Cloudflare

`npm run deploy -- --dry-run` vérifie le paquet du Worker sans le publier. Lire le [guide de déploiement](cloudflare.fr.md) avant de créer des ressources, d’appliquer des migrations ou de connecter des appareils. Chaque personne a un compte distinct et chaque poste son propre accès.
