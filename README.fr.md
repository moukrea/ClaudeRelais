<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.png">
    <img src="assets/header-light.png" alt="Claude Relais" height="72">
  </picture>
</p>

<p align="center">
  <b>Claude Relais est un outil indépendant. Anthropic ne le développe pas,<br>
  ne lui est pas affilié et ne le soutient ni ne le parraine.</b><br>
  <sub>Claude et Claude Code sont des marques d’Anthropic.</sub>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="#installation">Installation</a> · <a href="#premiers-pas">Premiers pas</a> · <a href="docs/guide.md">Guide complet</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshot-dark-fr.png">
    <img src="assets/screenshot-light-fr.png" alt="Sept tickets sur quatre projets, dont deux à traiter dans Claude Relais" width="860">
  </picture>
</p>

Claude Relais aide à consommer moins de tokens dans Claude Code. Gardez la conversation pour
explorer un problème. Dès qu’une modification peut être livrée seule, confiez-la à un **ticket**
avec son périmètre et son test, puis vérifiez le résultat avant de l’intégrer.

- **Petite correction.** Une seule requête peut suffire. Si la correction exige des outils,
  l’implémenteur reprend le même ticket avec les mêmes contrôles et le même budget.
- **Travail plus long.** Chaque ticket s’exécute dans un worktree Git séparé. Il conserve les
  questions, les résultats des tests, la relecture et le commit vérifié.
- **Tableau de bord.** Consultez les tickets, les décisions en attente et la consommation par
  espace et par projet. Le tableau est en lecture seule, en français et en anglais, sur votre
  poste ou en équipe.

## Installation

Sous **Linux**, prévoyez Git, Node.js 22.19 ou ultérieur, npm et l’accès au dépôt avec
[GitHub CLI](https://cli.github.com/). Les contrôles locaux utilisent Bubblewrap (`bwrap`) avec
les espaces de noms utilisateur activés. Pour lancer un modèle, installez
[Claude Code](https://docs.anthropic.com/claude-code) et connectez-vous.

```sh
mkdir -p ~/Code/Personnal
cd ~/Code/Personnal
gh repo clone moukrea/claude-relais
cd claude-relais
./install.sh
export PATH="$HOME/.local/bin:$PATH"
claude-relais doctor
```

Sur une installation neuve, appuyez sur **Entrée** pour garder les permissions normales.
Réservez le contournement aux postes dédiés de confiance. Une fois accepté, il ajoute
`--dangerously-skip-permissions` à **toutes les sessions Relais** de ce poste, y compris les
conversations directes et les relectures. Les sessions `claude` ordinaires gardent leurs propres
réglages. Pour le retirer, lancez `claude-relais setup --standard`.

## Premiers pas

1. Lancez `claude-relais demo --open`. Ouvrez **À traiter**, puis **Vérifier le lien de
   désinscription**. Consultez les preuves et appuyez sur Échap. Dans **Consommation**, cliquez
   sur une ligne pour retrouver les tickets qui expliquent le total. Ctrl+C ferme la démo.
2. Lancez `claude-relais lab`. Ce scénario reproduit un défaut dans un dépôt Git temporaire,
   le corrige, vérifie le résultat et laisse `main` intacte. **Ces deux commandes ne consomment
   aucun quota Claude.**
3. Depuis un dépôt de confiance, lancez `claude-relais --name recherche` pour travailler en
   conversation. Reprenez avec `claude-relais -c --name recherche`. Cette session utilise Claude
   et peut modifier votre dossier de travail courant.

La roue dentée ouvre les **Réglages** pour choisir la langue, le thème, la couleur d’accent
ou se déconnecter. La démo possède ses propres données temporaires. Pour retrouver vos vrais
tickets, lancez `claude-relais dashboard --open`.

## Premier ticket

Placez-vous à la racine du dépôt, sur la branche de départ. L’exemple suppose un projet Node
avec au moins un commit. Adaptez le fichier, le comportement attendu et les tests à votre
projet. Les contrôles doivent fonctionner sur un checkout neuf sans réseau.

```sh
claude-relais init --project boutique --space Studio \
  --check 'node --test' --regression 'node --test' \
  --sensitive 'src/auth,infra' --budget 2
claude-relais verify
claude-relais quick "Conserver un prix nul" --scope src/prix.js \
  --criteria "Garder 0 et retourner null quand le prix est absent" --no-run
claude-relais dashboard --open
```

Retrouvez **Conserver un prix nul** dans **Studio**. Remplacez `ID` par le numéro affiché
par `quick`. Gardez le tableau ouvert et utilisez un deuxième terminal dans le même dépôt.

- `--no-run` crée un vrai ticket sans appeler Claude. `--dry-run` simule le parcours sans rien
  enregistrer. Sans ces options, `quick` lance immédiatement le travail.
- `claude-relais go ID --dry-run` affiche le parcours proposé et les contrôles prévus. Si
  `configured` vaut `false`, corrigez d’abord la configuration du projet.
- `claude-relais go ID --budget 0.50` lance Claude. Les budgets sont en dollars équivalents API.
  La dernière réponse du modèle peut faire dépasser le plafond.

Quand la livraison attend votre accord, lancez `claude-relais show ID` et `claude-relais diff ID`
sur le poste qui a traité le ticket. Examinez les preuves et les modifications. Si vous les acceptez,
remplacez `SHA` par le hash complet de la ligne **Commit** de `show`.

```sh
claude-relais approve ID --commit SHA
claude-relais land ID
git diff HEAD...relais/boutique/integration
```

Par défaut, `land` met à jour la branche d’intégration du projet. Vous décidez du moment de la
fusion. Pour une modification sensible, lisez d’abord le plan et utilisez
`claude-relais approve ID --start` si vous l’acceptez.

## Quelle commande utiliser ?

| Je veux…                                           | Commande                                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Discuter sans charger les outils de tickets Relais | `claude-relais --direct --name recherche`                                                               |
| Conserver mes intégrations Claude Code habituelles | `claude-relais --full --name recherche`                                                                 |
| Corriger un point précis                           | `claude-relais quick "…" --scope src/prix.js`                                                           |
| Exiger un test qui échoue avant la correction      | `claude-relais ticket "…" --criteria "…" --scope src,tests --proof tests` puis `claude-relais go ID`    |
| Livrer ensemble plusieurs étapes liées             | `claude-relais chantier examples/chantier.json` après adaptation de [l’exemple](examples/chantier.json) |
| Voir les décisions en attente                      | `claude-relais inbox`                                                                                   |
| Consulter le coût des tickets du mois écoulé       | `claude-relais stats --days 30`                                                                         |

## Partager le tableau de bord

Chaque poste démarre avec une base SQLite locale. Pour consulter les mêmes tickets sur plusieurs
postes, déployez le Worker et D1 avec Wrangler et enregistrez chaque poste séparément. Les droits
de lecture, membre et responsable sont attribués par projet. Un code à usage unique valable cinq
minutes ouvre la session du navigateur. Les branches Git et les recettes locales se synchronisent
séparément.

[Guide pas à pas](docs/guide.md) · [Cloudflare et droits](docs/cloudflare.md) ·
[Proposition de refonte](docs/proposition.md)

## Mise à jour

Terminez les travaux en cours. Dans le dossier d’installation, lancez `git pull --ff-only` puis
`npm ci --include=dev`. La commande existante utilise la nouvelle version compilée.

## Désinstallation

Dans le dossier d’installation, lancez `./install.sh --uninstall`. La commande retire son lien.
Les profils, bases et worktrees sont conservés.

## Questions

- **Combien peut-on économiser ?** Sur [trois petits travaux synthétiques](docs/benchmarks/README.md),
  la correction directe a réduit les tokens de **84,76 %** et le coût équivalent API de **64,07 %**
  en médiane appariée face à l’implémenteur avec outils. Les 36 exécutions ont passé les tests visibles
  et cachés. Le gain varie selon les tâches et le calcul du quota d’abonnement.
- **Comment mesurer mon usage ?** `claude-relais usage --relais --days 7` analyse les sessions
  Relais du poste. `claude-relais usage --audit --days 7` inclut aussi les autres sessions locales.
  Le tableau de bord regroupe les exécutions mesurées des tickets.
- **Le navigateur ne s’ouvre pas ?** Utilisez l’adresse et le code affichés par `dashboard`.
  Un poste connecté peut générer un nouveau code avec `claude-relais web-code`. Gardez-le privé.
- **Un contrôle échoue ?** Commencez par `claude-relais doctor` et `claude-relais verify`.
  Les [dépendances locales](docs/guide.md#dépendances-locales-en-lecture-seule) peuvent être montées
  en lecture seule.
- **Vous développez Relais ?** Voir [les tests du dépôt](docs/development.md) et les
  [licences des polices](docs/licenses).
