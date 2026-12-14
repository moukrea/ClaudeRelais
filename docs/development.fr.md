# Contribuer à Claude Relais

[English](development.md) · [Installation](../README.fr.md#installation) · [Guide](guide.fr.md) · [Déploiement](cloudflare.fr.md) · [Mesures](benchmarks/README.fr.md)

Utiliser Linux avec Node.js 22.19 ou plus récent, Git, npm et les espaces de noms utilisateur nécessaires à Bubblewrap. Travailler à la racine du dépôt. La compilation prépare la CLI dans `dist/` et le tableau dans `build/web/`. Le lien symbolique créé par `install.sh` utilise cette compilation. Terminer les travaux actifs avant de la remplacer.

```sh
npm ci --include=dev
npm run check
npm run test:https
```

La suite utilise Chrome ou Chromium dans `/usr/bin`. Définir `CHROME_BIN` pour choisir un autre exécutable ou lancer `npx playwright install --only-shell chromium` en l’absence de navigateur système. Le test HTTPS utilise aussi OpenSSL et curl.

Pour Firefox et WebKit, installer les moteurs Playwright et leurs dépendances Linux. Seules les captures de diagnostic facultatives sont ignorées sur WebKit, car Playwright y injecte un style en ligne. Les assertions et la politique de sécurité du tableau restent actives.

```sh
npx playwright install firefox webkit
RELAIS_UI_BROWSER=firefox npm run test:ui
RELAIS_UI_BROWSER=webkit npm run test:ui
```

| Commande                        | Vérification                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| `npm run build`                 | TypeScript, fichiers web, polices IBM Plex et CLI                                             |
| `npm test`                      | Commandes, worktrees Git, accès et cycle des tickets                                          |
| `npm run test:ui`               | Tableau SQLite temporaire, guide et proposition interactive sous Playwright                   |
| `npm run test:cloud`            | Wrangler local, D1, clients et simulation de déploiement                                      |
| `npm run test:https`            | Connexion au Worker local avec TLS, types de fichiers, droits et révocation                   |
| `npm run check`                 | Format, tests Node, cohérence du guide, Cloudflare local et Playwright                        |
| `node scripts/probe-claude.mjs` | Binaire Claude Code installé, fournisseur simulé sur la boucle locale et configuration isolée |

Avec `npm run test:terminal`, le programme Linux `script` ou Python 3 ouvre aussi le vrai client Claude Code dans un pseudo-terminal avec un fournisseur simulé sur la boucle locale, un dépôt fictif et un dossier personnel temporaire. Le test démarre `claude-relais` sans argument, depuis un sous-dossier puis un espace, et vérifie le commit livré et la branche de base. Le test d’espace dépose une question pendant que le terminal est inactif. Il vérifie qu’une seule alerte arrive et que le compteur change sans appel à l’orchestrateur. Cinq essais couvrent la validation courte, le report suivi d’un accord dans le chat, le lancement depuis un espace et deux premières configurations. Dans un dépôt comme dans un espace à deux projets, le premier ticket démarre dans la même conversation. Un programme hôte peut demander les formulaires avec `RELAIS_REVIEW=form` et `--input-format stream-json --output-format stream-json --permission-prompts host` en gérant l’élicitation MCP. Ne pas automatiser l’approbation.

Ces vérifications ne consomment pas de quota. Le [banc réel](benchmarks/README.fr.md) demande une action distincte. Ne jamais utiliser un dépôt réel, des identifiants ou des données client comme exemples de test.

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
claude-relais demo --lang fr --open
```

Sans lien symbolique, utiliser `node bin/claude-relais.mjs demo --lang fr --open`. Chaque démo ouvre un port local libre. Fermer avec Ctrl+C. Si le navigateur ne s’ouvre pas, saisir le code à usage unique à l’adresse indiquée. Utiliser `--lang en` pour des tickets en anglais. La langue des menus se règle indépendamment du contenu des tickets.

Le serveur HTTP local et le Worker Cloudflare utilisent la même liste de fichiers. Déclarer les nouveaux modules et ressources dans `src/core/api.ts` et les nouveaux types de fichiers dans `src/local/client.ts`. Servir scripts, styles, icônes et polices depuis la même origine. Le navigateur consulte les tickets et utilise les routes de session pour se connecter et se déconnecter.

## Prévisualiser le guide

Modifier ensemble les textes anglais et français dans `scripts/guide/`. Régénérer les pages, les variables de thème et les ressources avant de les versionner.

| Élément                                       | Sources à modifier                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Menus, infobulles et indicateurs de sélection | `public/controls.css` et `public/controls.js`. Le guide les copie et la proposition hors ligne les intègre. |
| Navigation, recherche et choix du dossier     | `docs/ui/site.js` et `docs/ui/site.css`                                                                     |
| Démonstration, remontées et illustrations     | `scripts/guide/film.mjs`, `questions.mjs` et `illustrations.mjs`                                            |
| Animations, rythme et commandes de lecture    | `docs/ui/motion.css` et `docs/ui/motion.js`                                                                 |

Utiliser `data-picker` autour d’un sélecteur nommé, `data-rail` sur un groupe de choix et `data-tip` pour les indications courtes. Émettre `relais:paint` après remplacement des contrôles. Un nom stable sur `data-rail` conserve la position de l’indicateur quand le tableau se redessine.

```sh
npm run guide
npm run guide:check
npm run guide:preview
```

Ouvrir l’URL affichée. La prévisualisation reprend le chemin `/ClaudeRelais/`. La racine suit la langue du navigateur. Les liens `en/` et `fr/` imposent la langue. Le thème suit le système avec un repli sombre. Vérifier la navigation au clavier, la réduction des animations, les écrans étroits et les deux langues. GitHub Pages sert `/docs` sur `main` avec `.nojekyll`. Le site n’accède à aucun magasin de tickets.

```sh
npx playwright test tests/guide.spec.mjs
RELAIS_GUIDE_URL=https://moukrea.github.io/ClaudeRelais/ npx playwright test tests/guide.spec.mjs
```

La première commande lance la prévisualisation isolée. La seconde rejoue les contrôles sur le site publié.

Essayer `#demo`, `#express` et `#questions`. Tester les deux réponses, contrôler le diff et vérifier que la lecture s’arrête avant la livraison. La démonstration utilise des données fictives. Les boutons ne créent aucun ticket et n’appellent aucun modèle. Vérifier aussi la version texte sans JavaScript.

## Ressources visuelles

`assets/logo.svg` contient le ticket monochrome avec son étoile découpée. Le tableau colore ce masque et `assets/squircle.svg` suivant l’accent et le thème. L’icône du navigateur, celle de l’écran d’accueil et les README utilisent le corail. Les [licences IBM Plex](licenses) couvrent les polices distribuées.

```sh
npm run assets
```

Cette commande régénère `assets/icon.svg` et `assets/icon-256.png`, compile le projet et démarre une démo isolée par langue. Playwright produit les deux en-têtes et les quatre captures claires et sombres à double résolution. L’écran de 1080 × 700 est entouré de 60 pixels transparents. Le [guide](guide.fr.md) comprend aussi des vues des projets, de la consommation et du mobile dans les deux langues. Les numéros de tickets et les dates changent. Vérifier les images avant le commit. Ne jamais capturer un profil de travail pour la documentation.

## Cloudflare

`npm run deploy -- --dry-run` vérifie le paquet du Worker sans le publier. Lire le [guide de déploiement](cloudflare.fr.md) avant de créer des ressources, d’appliquer des migrations ou de connecter des appareils. Chaque personne a un compte distinct et chaque poste son propre accès.
