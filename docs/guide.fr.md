# Utiliser Claude Relais

[English](guide.md) · [Guide illustré](https://moukrea.github.io/ClaudeRelais/fr/) · [Installation](../README.fr.md#installation) · [Premier ticket](../README.fr.md#premier-ticket) · [Droits et Cloudflare](cloudflare.fr.md) · [Choix de conception](proposal.fr.md) · [Lire les mesures](benchmarks/README.fr.md)

## 1. Vérifier le poste sans consommer de quota

```bash
claude-relais doctor
claude-relais --dry-run
claude-relais lab
claude-relais demo --lang fr --open
```

`doctor` indique la version de Node, les binaires disponibles, l’isolation, le profil, les permissions et la recette du projet courant. La compatibilité du CLI ne préjuge pas du quota restant. `lab` exerce un vrai dépôt Git temporaire avec une correction écrite par le scénario, sans modèle. `demo` démarre un magasin jetable avec quatre projets et sept tickets fictifs. L’option `--open` utilise le navigateur par défaut. Sinon copier le code affiché à l’adresse indiquée. Ctrl+C ferme la démonstration.

Pour voir les tickets du dossier, demander « Ouvre le tableau de bord » dans la conversation. La commande facultative `claude-relais dashboard --open` ouvre aussi le tableau. En mode local le serveur écoute sur `127.0.0.1:8788`. Utiliser `--port 0` pour un port libre. Avec un profil Cloudflare, le navigateur ouvre le Worker du profil. Le tableau est en lecture seule. La touche `/` place le curseur dans la recherche. Échap ferme un ticket. Un lien de détail peut être partagé avec une personne déjà habilitée sur le même magasin.

### Visiter le tableau de bord

La démo démarre toujours dans un magasin temporaire. Elle ne modifie ni les données ni le profil de travail. Utiliser `claude-relais demo --lang en --open` pour charger les exemples en anglais. Par défaut, le terminal suit la langue du système et le navigateur sa langue préférée. Seul le français sélectionne la version française, toute autre langue ouvre l’anglais. Utiliser `--lang fr`, `--lang en` ou `RELAIS_LANG` pour choisir, `--lang system` pour revenir au réglage du système. Le thème suit le système, avec un repli sombre en l’absence de préférence détectable. La roue dentée donne accès à la langue, au thème système, clair ou sombre, aux huit couleurs d’accent et à la déconnexion.

1. Dans **Projets**, choisir l’espace **Atelier**. Il contient trois projets. La barre de chaque carte indique la part des tickets livrés ou assemblés parmi les tickets non retirés.
2. Ouvrir **1 à traiter** sur **Courrier**, puis **Vérifier le lien de désinscription**. Examiner la demande de livraison, le commit et les contrôles. Sur un vrai ticket en attente, copier le message de la fiche [dans la conversation du projet](#5-répondre-valider-et-livrer).
3. Revenir aux **Tickets** et taper `/` puis `rappels`. Pour restreindre le résultat à un parcours ou un niveau de risque, ouvrir **Filtres**. Les compteurs du haut portent sur l’espace. Les compteurs d’état suivent les filtres de la liste.
4. Dans **Consommation**, sélectionner **Prisme** et comparer les 7 et 30 derniers jours. La période porte sur la création des tickets. Choisir la ligne du parcours pour retrouver les tickets qui contribuent au total.

![Les trois projets de l’espace Atelier dans la démo](screenshots/projects-fr.png)

[Voir la consommation](screenshots/usage-fr.png) · [Voir la liste sur téléphone](screenshots/mobile-fr.png)

Pour retrouver un changement effectué dans le terminal, cliquer sur **Actualiser**. Le tableau recharge aussi les droits au retour dans l’onglet. Si le premier tableau réel est vide, vérifier le profil avec `claude-relais whoami` et les projets avec `claude-relais projects`. L’administrateur peut [déclarer un projet](#3-déclarer-le-projet-et-sa-preuve). Pour rejoindre un projet partagé, obtenir [un accès au bon compte](cloudflare.fr.md#3-inviter-et-révoquer).

## 2. Travailler au quotidien

Ouvrir un terminal dans le dossier voulu. Un seul lancement suffit. Les deux exemples ci-dessous montrent deux points de départ.

```bash
cd ~/Code/Studio
claude-relais
```

> Qu’est-ce qui attend une décision dans mes projets ? Ne lance rien.

```bash
cd ~/Code/Studio/boutique/src
claude-relais
```

> Corrige le calcul dans src/prix.js pour conserver un prix de zéro. Si le prix manque, renvoie null. Vérifie avec les tests existants sans les modifier.

L’orchestrateur distingue une question, un brouillon et une demande de travail. Pour une tâche précise, il peut créer le ticket et l’exécuter dans le même échange. L’express essaie d’abord une correction courte lorsque le contrat le permet. L’implémenteur avec outils peut prendre la suite sous le même numéro. Le coût de la conversation s’ajoute à celui du ticket.

L’orchestrateur interprète le texte. Les refus courants de lancement sont aussi contrôlés par la CLI. Pour désactiver tout lancement par les outils de la conversation, utiliser `--no-delegate`. L’option historique `--delegate` et les préfixes ne sont plus nécessaires. Un message autorise au plus un lancement ou une confirmation de groupe, dans les quinze minutes. Un brouillon doit être neuf, inchangé et issu de ce message. Pour un brouillon déjà présenté, réponds « Lance-le ». Sinon, parle du sujet, par exemple « Retrouve la correction du prix et reprends-la ». L’orchestrateur retrouve lui-même le numéro. Pour des projets indépendants, il peut proposer un groupe de deux à trois travaux, avec confirmation du budget total.

Pour le suivi, la reprise, les coûts ou le tableau, décris ta demande à Relais. Par exemple, « Garde une note de reprise sur le panier » puis, dans une nouvelle conversation, « Reprends le panier avec la note et les tickets ». Pour une question au précédent implémenteur, Relais propose une consultation séparée avec son propre budget.

### Options facultatives du terminal

| Je veux…                                                             | Commande                         |
| -------------------------------------------------------------------- | -------------------------------- |
| Vérifier le profil, le dossier et mes droits sans appeler le modèle  | `claude-relais where`            |
| Parler au projet ou à l’espace du dossier actif                      | `claude-relais`                  |
| Reprendre le dernier sujet de ce projet, même depuis un sous-dossier | `claude-relais -c`               |
| Donner un nom à un sujet                                             | `claude-relais --name recherche` |
| Discuter ou préparer un ticket sans le lancer                        | `claude-relais --no-delegate`    |
| Travailler sans les outils MCP ni le plugin de Relais                | `claude-relais --direct`         |
| Garder mes intégrations Claude habituelles                           | `claude-relais --full --chrome`  |
| Conserver le texte des messages dans le journal local                | `claude-relais --journal`        |
| Ouvrir le guide illustré                                             | `claude-relais guide --open`     |

Le mode normal charge les outils Relais, son plugin et le MCP explicitement configuré dans la recette. Il limite les plugins utilisateur désactivables à la liste à conserver. Le journal garde par défaut les empreintes des messages et leurs métadonnées. Claude Code gère indépendamment ses propres transcripts.

**Les outils directs peuvent modifier le dossier courant**, y compris avec `--no-delegate`. Seuls les tickets exécutés par le lanceur disposent du worktree séparé et des contrôles de livraison. Sur un poste dédié ayant accepté le contournement, `--dangerously-skip-permissions` s’applique à toutes les sessions Relais. `claude-relais setup --standard` rétablit les permissions normales pour les lancements suivants sur ce poste. Les commandes de preuve ont un réglage d’isolation distinct.

### Retrouver un sujet long

```bash
claude-relais topics
claude-relais topics interface
claude-relais --name interface -c --dry-run
claude-relais topics interface --save "Le format UTC est validé. Voir src/date.js. Reste à tester le passage à l’heure d’été."
claude-relais --name interface --fresh
```

Les quatre premières commandes sont locales. La dernière démarre une conversation avec la note. Pour écrire une note sans laisser son texte dans l’historique du shell, utiliser `claude-relais topics interface --stdin < note.txt`. La note appartient au **profil, à la racine du projet ou de l’espace et au sujet**. Elle accepte 3 800 caractères et 60 lignes. Elle remplace la précédente. Une bonne note garde les décisions, les endroits où vérifier, les numéros de tickets et ce qui manque. Ne pas y copier de secrets.

La reprise est proposée si le contexte est inférieur à 100 000 tokens ou si la dernière requête laisse présumer un cache chaud. Sinon, choisir entre `--fresh` avec la note et `--resume-explicit` pour le transcript entier. Le cache réel dépend du fournisseur. `-c --dry-run` affiche `hasNote` et `needsChoice`. Si le transcript demandé manque, la reprise s’arrête. Si le contexte est froid et sans note, la confirmation interactive propose de conserver la conversation complète. Pour récupérer une ancienne conversation de la liste de ce même sujet, remplacer `UUID` par son identifiant complet dans `claude-relais --name interface --from-session UUID`. Cette sélection explicite assume le coût d’une reprise à froid. Une note et un identifiant ne transportent pas le transcript entre postes.

## 3. Déclarer le projet et sa preuve

Pour une première configuration guidée, lance `claude-relais` dans le dépôt ou son dossier parent. Demande « Configure boutique et api dans Studio avec 2 $ par ticket ». Tu peux préciser des contrôles différents par projet. Vérifie les chemins, les branches, le profil et les commandes. Dans un espace partagé, un administrateur peut créer les projets manquants. Réponds **Je confirme ce dossier** dans les cinq minutes, puis demande à Relais de vérifier la base. Tu peux commencer à travailler dans la même conversation.

La configuration guidée utilise l’isolation Linux et exige un accord de livraison. Chaque aperçu peut couvrir douze dépôts enfants directs, hors liens symboliques et worktrees secondaires. Les contrôles existants sont conservés. Les commandes ci-dessous fonctionnent aussi hors ligne sur un profil local. Elles permettent de modifier une recette déjà définie ou de lier une arborescence particulière.

Exemple pour un petit utilitaire Node sans dépendances externes. À adapter au dépôt. Lancer depuis sa racine sur la branche de base voulue, avec au moins un commit.

```bash
claude-relais init --project catalogue --name Catalogue --space Produit \
  --check 'node --test tests/*.test.js' \
  --regression 'node --test' \
  --sensitive 'src/auth,infra,migrations' \
  --budget 2 --timeout 120
claude-relais doctor
claude-relais projects
claude-relais verify
```

Avant le premier ticket, `verify` exécute la préparation et les contrôles de la recette sur une copie détachée de la base d’intégration courante. Deux commandes de test identiques ne sont jouées qu’une fois. L’essai utilise le même environnement que les preuves, sans modèle. La copie jetable est retirée à la fin, les journaux restent sur le poste. Une commande rouge sur cette base signale un problème d’environnement ou un défaut déjà présent. Corriger la recette ou choisir une preuve de référence adaptée avant de payer un appel.

Le projet partagé a un identifiant stable en minuscules. La commande lie le chemin du clone local à cet identifiant. Le premier `init` retient la branche courante. `init --project catalogue --base main` la modifie. Répéter `init` complète la recette existante. Sur le service partagé, un administrateur crée le projet, puis les autres postes lient leur clone avec le même `--project`. Les commandes restent locales.

### Lier plusieurs dépôts

Dans un dossier parent hors Git, déclarer l’espace avant de lier ses projets. Ce réglage est local au profil. Si tous les dépôts utilisent les mêmes commandes, procéder ainsi.

```bash
cd ~/Code/Studio
claude-relais init --space Studio
claude-relais init --discover
# Après vérification des dépôts, des identifiants et des commandes
claude-relais init --discover --apply --check 'node --test' --regression 'node --test'
claude-relais where
claude-relais space list
```

La découverte cible les dépôts enfants directs et ignore les worktrees secondaires. Pour des recettes différentes ou des projets imbriqués, entrer dans chaque clone et lancer `init` avec ses propres options. Un nouveau projet hérite de l’espace le plus proche. Un projet partagé existant garde les espaces du magasin. Pour modifier cette liste, l’administrateur utilise `admin update-project catalogue --space Produit,Studio`.

La racine liée la plus proche détermine le contexte. Dans l’espace, l’orchestrateur voit les dépôts liés, accessibles, dans cet espace et sous cette racine, en excluant les espaces imbriqués. Depuis un ancien dossier parent, Relais peut déduire un espace si ses projets enfants directs ont exactement un espace en commun. En cas d’ambiguïté, lier ce dossier explicitement. Pour retirer un lien d’espace, vérifier `space detach Studio` puis `space detach Studio --apply`. Les projets et tickets sont conservés.

**Retenir un profil par dossier.** Dans un projet lié ou un espace enregistré, demander « Retiens ce profil pour ce dossier ». Vérifier le chemin, le profil et la destination. Répondre **Je confirme ce profil** dans les cinq minutes. Pour revenir en arrière, demander d’oublier ce choix. Le poste conserve ces préférences dans `$RELAIS_HOME/folder-profiles`. Elles restent hors du dépôt et n’affectent pas les sessions ouvertes.

Au terminal, utiliser `claude-relais profile pin equipe` à la racine liée et `claude-relais profile unpin` au même endroit pour retirer la préférence. `--profile NOM` est prioritaire, suivi de `RELAIS_PROFILE`, de la racine épinglée la plus proche et enfin du profil par défaut du poste (`profile use NOM`). Si le profil est déconnecté, le reconnecter ou retirer le choix explicitement. `profiles` indique le profil actif, le profil par défaut et la racine retenue. [Voir les exemples](https://moukrea.github.io/ClaudeRelais/fr/#storage).

`status`, `inbox`, `triage`, `stats` et `dashboard --open` suivent le projet ou filtrent sur l’espace. Utiliser `--global` pour tout le profil, `--project catalogue` pour cibler un projet précis. Le tableau permet de changer de filtre entre les projets autorisés. Pour une commande d’exécution sans numéro depuis l’espace, préciser le projet.

Une session de projet suit ses tickets. Depuis le dossier parent, elle peut suivre tous les projets accessibles de l’espace. Demande « Suis aussi le sujet Exports » pour recevoir ses changements dans ce chat. En option, `--name Exports` sur la conversation et `--topic Exports` sur un ticket permettent d’imposer le même nom. Les alertes à l’écran et les résumés envoyés au modèle sont indépendants.

| Paramètre de `init`      | Comportement                                                                                                                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--check`                | Commande rapide. Obligatoire pour une preuve rouge puis verte.                                                                                                   |
| `--regression`           | Vérification globale, obligatoire pour les chantiers et une livraison automatique.                                                                               |
| `--prepare`              | Préparation du worktree. Elle doit réussir sans modifier de fichier suivi ni laisser de nouveau fichier non ignoré.                                              |
| `--test-paths`           | Dossiers de tests supplémentaires selon le dépôt. Les conventions usuelles sont aussi détectées.                                                                 |
| `--sensitive`            | Chemins à haut risque, séparés par des virgules. La CI, l’infrastructure et des manifestes de dépendances déclenchent déjà des contrôles.                        |
| `--budget` et `--turns`  | Budget cumulé du ticket en équivalent API et nombre maximal de tours par appel Claude. Défauts 12 $ et 85. Réduire pour le pilote.                               |
| `--timeout`              | Durée maximale en secondes pour chaque commande de preuve.                                                                                                       |
| `--review-all`           | Conserver un accord humain de livraison, comportement par défaut.                                                                                                |
| `--auto-land`            | Autoriser l’intégration locale automatique à bas risque si la recette contient une non-régression et des chemins sensibles, sans hypothèse ni exigence visuelle. |
| `--delivery integration` | Branches locales dédiées. `github` et `gitlab` demandent une publication explicite après accord.                                                                 |
| `--no-patch` / `--patch` | Désactiver ou réactiver la correction directe pour les tickets express.                                                                                          |
| `--sandbox`              | Lancer les commandes de preuve via Bubblewrap. Les commandes s’exécutent sous `/work` sans réseau ni dossier personnel.                                          |
| `--trusted --accept`     | Exception explicite qui exécute la recette hors du bac à sable. Réserver aux dépôts maîtrisés.                                                                   |

Par défaut, un worktree neuf ne réutilise pas les dépendances ignorées du checkout principal. Bubblewrap ne donne pas accès au cache npm personnel. Prévoir des dépendances livrées avec le code ou une préparation hors ligne adaptée. Si l’environnement exige des identifiants de production, privilégier une session pilotée avec permissions normales.

### Dépendances locales en lecture seule

Sur un dépôt connu, installer les dépendances dans le checkout principal selon les instructions du projet, puis choisir explicitement les dossiers nécessaires aux tests. Pour un projet Node, par exemple.

```bash
claude-relais init --project catalogue --deps node_modules \
  --check 'npm test' --regression 'npm test'
claude-relais doctor
```

Sous Linux, `--deps node_modules`, `--deps vendor` pour Composer ou `--deps node_modules,vendor` ajoutent les répertoires à la recette locale. Le montage est limité aux commandes de préparation et de preuve dans Bubblewrap. Les dossiers doivent être ignorés par Git à la racine du clone, sans lien symbolique à leur racine et sans contenu à masquer dans le worktree. Les manifestes et au moins un fichier de verrouillage doivent être versionnés et identiques entre clone et worktree. Si un verrou change, la vérification s’arrête. `init --no-deps` retire les montages.

La lecture seule protège ces dossiers des écritures. Les scripts exécutés peuvent lire leur contenu. N’y stocker aucun secret. Le lanceur ne vérifie pas que les paquets déjà installés correspondent à leur verrou, ni les manifestes de chaque sous-projet. Adapter les recettes de monorepo et les caches qui écrivent dans `node_modules`. Les runtimes nécessaires doivent être présents dans le bac à sable. Toujours tester les commandes sur un checkout neuf.

## 4. Choisir le parcours

### Petite modification indépendante

```bash
claude-relais quick "Conserver le zéro" --scope src/valeur.js \
  --criteria "Retourner 0 quand la valeur est 0 et null si elle est absente" \
  --budget 0.50 --dry-run
```

La simulation indique le parcours probable et la preuve disponible. Elle ne crée ni ticket ni worktree. Retirer `--dry-run` pour créer et traiter le ticket, ou le remplacer par `--no-run` pour le garder ouvert. Donner un ou plusieurs fichiers précis. À défaut de `--criteria`, le titre sert de critère. Un simple libellé vague ne suffit pas pour garantir un bon résultat.

**Réutiliser une correction du chat.** Sur un poste dédié, une demande courte qui désigne un seul fichier source peut joindre ce fichier à la conversation. Utiliser `boutique/src/prix.js` à la racine de l’espace ou `src/prix.js` dans le projet. Le fichier doit être suivi, propre, identique à la base du ticket, hors des chemins sensibles et des tests, et faire au plus 1 800 octets. Un nom ambigu, des identifiants probables, un ticket ouvert avec le même périmètre ou des consignes `CLAUDE.md` ou `AGENTS.md` écartent ce raccourci. Aucun filtre ne repère tous les secrets. `init --no-patch` désactive les deux raccourcis. Le mode standard désactive l’ajout automatique de fichiers.

La modification proposée reste hors du service de tickets. Relais vérifie à nouveau le commit et l’extrait d’origine dans le worktree et lance les contrôles du projet. Si la base a changé ou si un contrôle échoue, le même ticket peut mobiliser le budget restant pour un correctif séparé ou les outils. Les tokens de la conversation restent comptés.

Le chemin à une requête reçoit jusqu’à cinq fichiers courts suivis et leurs conventions. Un remplacement doit être unique et non ambigu. Si le contexte ou la réponse ne convient pas, l’implémenteur avec outils reprend le même ticket. Le budget, les preuves et les droits ne changent pas. `--proof tests` emploie directement l’implémenteur avec outils pour écrire un test.

### Travail autonome

```bash
claude-relais ticket "Filtrer les résultats" \
  --criteria "Une recherche vide conserve la liste et les accents sont ignorés" \
  --scope src/recherche.js --scope tests/recherche.test.js \
  --proof tests --topic Recherche --priority 1
claude-relais go ID --dry-run
claude-relais go ID --budget 2
```

Remplacer `ID` par le numéro `R-…` renvoyé. Un ticket normal reste ouvert tant qu’il n’est pas pris. `--start` sur la création permet un lancement immédiat. `--background` rend la main et indique le journal de lancement. `--scope src/fichier.js:80-120` cible un extrait du dossier, sans créer de restriction Git ligne par ligne. Un dépassement de périmètre engage un contrôle de risque supplémentaire.

- `command` exige une preuve locale configurée. `regression` exige la commande de non-régression.
- `tests` exige un test en échec avant la correction. Les fichiers concernés sont figés pour la suite.
- `visual` conserve la preuve automatisée disponible et exige le constat humain. Relais ne certifie pas le rendu.
- `--risk high` demande une validation de plan avant le travail, une revue indépendante et une validation du commit.
- `--depends ID1,ID2` attend les livraisons. Sur un même dépôt, le commit d’une intégration locale doit être disponible. `--external` conserve une référence externe sans synchronisation.
- `--assignee compte` permet à un responsable d’affecter un ticket. `--assignee '*'` l’ouvre à une prise volontaire par son numéro. `--priority 1` passe avant 2 puis 3.

### Plusieurs tickets

```bash
claude-relais launch ID
claude-relais status --ready
claude-relais go
claude-relais queue --project catalogue --limit 3 --budget 2
```

`launch` rend un ticket éligible. `go` sans ID choisit un ticket prêt affecté au compte. `queue` enchaîne les tickets lancés du projet dans l’ordre de priorité et d’ancienneté, avec un budget commun. Elle s’arrête au premier point d’intervention, à la limite du lot ou quand plus rien n’est prêt. Chaque démarche est explicite. Aucune file ne démarre sur une horloge.

Pour une livraison commune, partir de [l’exemple de chantier](../examples/bundle.json). Adapter les chemins et les critères à la recette. Garder la première exécution en simulation de travail humain si nécessaire, avec `go ID --manual` sur une étape.

```bash
claude-relais bundle ./bundle.json --project catalogue
claude-relais bundle ID --start --budget 3
claude-relais bundle ID
```

Le numéro du chantier est celui de son dernier ticket. Deux à douze étapes sont créées ensemble. Elles avancent sur le même poste dans l’ordre, sur une branche de chantier locale. Une étape assemblée est disponible uniquement à la suivante. Seul le numéro final peut servir de dépendance externe. Le dernier ticket porte le diff complet, les hypothèses, la non-régression et la livraison du groupe. Reprendre avec `bundle ID --start` après avoir traité un point. Une livraison qui traverse des dépôts se représente par des tickets dépendants distincts.

### Un sujet entre deux projets

Ouvre `claude-relais` à la racine de l’espace. [Essaie le scénario API et boutique](https://moukrea.github.io/ClaudeRelais/fr/#cross-project).

| Ton besoin                          | Ce que tu peux dire                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| Attendre une livraison              | « Fais dépendre le client du ticket de l’API. »                                                   |
| Exiger une version                  | « Le client doit attendre le déploiement de l’API. »                                              |
| Obtenir un changement               | « Pour ce ticket, demande à l’API de renvoyer le prix en centimes. Reprends après livraison. »    |
| Éviter la relecture du dépôt voisin | « Donne à l’agent la fiche de l’API. »                                                            |
| Tester les deux ensemble            | « Prépare et lance un chantier pour l’API puis la boutique. Vérifie les deux versions ensemble. » |

**Ordre.** Par défaut, la livraison locale ou la fusion confirmée lève la dépendance. Pour exiger la fusion, une publication de version ou un déploiement, précise l’étape. Une demande de fusion ouverte ne suffit pas. Relais sait constater la fusion lors de la synchronisation avec la forge. Pour une étape externe, un responsable peut dire « Atteste le déploiement du ticket API avec la référence prod-142 ». Vérifie le commit et la référence avant de confirmer. Cette attestation humaine ne lance aucune publication ni aucun déploiement.

**Fiche.** Depuis l’espace, un responsable peut demander « Publie la fiche de l’API pour la boutique et autorise ses demandes. GET /items renvoie price en centimes. Zéro est valide. null signifie prix inconnu. » Vérifie le destinataire avant de confirmer. La fiche de 1 200 caractères au plus devient lisible dans le projet consommateur. Les tickets qui la demandent la chargent au démarrage. Pour la retirer, demande « Retire la fiche de l’API partagée avec la boutique ». Si un des deux projets quitte l’espace, le partage cesse. Il faudra republier la fiche pour le rétablir.

**Demande.** Un projet autorisé peut déposer un besoin depuis un brouillon ou une question bloquante. Relais présente le texte à partager avec le compte et le projet source. Le responsable destinataire accepte le brouillon ou le refuse. L’acceptation ne déclenche aucune dépense. Le refus signale le blocage. Sans droit de lecture sur le projet destinataire, tu vois l’état du lien uniquement.

**Chantier d’espace.** Deux à douze projets, chacun avec son ticket, son budget, ses contrôles et sa livraison. Le sujet et la note commune sont partagés. Relis le tout avant de confirmer le lancement. Le prochain ticket démarre après livraison si sa recette, sa branche de départ et sa destination n’ont pas changé. En cas de suspension, demande « Où en est le chantier ? » sur le poste d’origine.

Le dernier projet doit disposer des commits et d’une commande de non-régression utilisant `RELAIS_PROJECTS`. Exemple si `test/contract.cjs` vérifie réellement la boutique avec le dossier API indiqué en argument.

```sh
claude-relais init --regression 'npm test && if [ -n "${RELAIS_PROJECTS:-}" ]; then node test/contract.cjs "$RELAIS_PROJECTS/api"; fi'
```

Le test reçoit des copies temporaires, sans métadonnées Git, liens symboliques, sous-modules ou fichiers sensibles reconnus. Sous Bubblewrap, ces copies sont en lecture seule. La commande de confiance doit vérifier la compatibilité réelle. Une erreur bloque la dernière livraison et laisse les précédentes en place. Chaque agent travaille dans son propre dépôt.

## 5. Répondre, valider et livrer

**Une question d’agent ?** Si tu attends le résultat, [le chat](https://moukrea.github.io/ClaudeRelais/fr/#question-chat) présente les choix. En arrière-plan, le travail est sauvegardé et l’agent s’arrête. Le projet reste disponible. L’alerte arrive sans attendre ton prochain message.

| Où                                                                                   | Ce que tu vois                                                                                                                                                           |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Bureau ou terminal](https://moukrea.github.io/ClaudeRelais/fr/#question-background) | Une notification à chaque décision ou livraison. Sous Linux, Relais essaie `notify-send`. À défaut, il envoie un signal au terminal. Le titre peut apparaître à l’écran. |
| Ligne d’état                                                                         | Le compteur des points qui t’attendent, à côté de ta ligne habituelle.                                                                                                   |
| Conversation                                                                         | Au prochain message sur le sujet, jusqu’à dix lignes de changements. L’alerte ne déclenche aucun appel à Claude.                                                         |
| [À traiter](https://moukrea.github.io/ClaudeRelais/fr/#question-inbox)               | Les tickets par sujet. Le tableau est en lecture seule et vérifie les changements toutes les dix secondes quand il est visible.                                          |

Demande « Montre-moi la question sur les exports » et réponds **2** après lecture. Si tu connais déjà le choix et que le sujet est unique, « Réponds 2 à la question sur les exports » fonctionne depuis un autre chat qui a accès à ce projet. Une réponse technique revient au titulaire, un choix produit à un responsable. La troisième question nécessite une clarification du ticket.

**[Depuis l’autre poste](https://moukrea.github.io/ClaudeRelais/fr/#question-device)**, utilise le même compte sur le même magasin partagé. Sur le poste d’origine, une conversation Relais du projet ou de l’espace doit rester ouverte ou être rouverte. Elle consulte le magasin partagé toutes les dix secondes en fonctionnement normal. Pour un travail confié depuis le chat ou lancé en arrière-plan, une réponse explicite peut relancer le ticket une fois, dans la limite du budget et si le projet est libre, la prise, les fichiers et la recette inchangés. Une réponse d’un autre compte est enregistrée. Le titulaire garde la main sur la reprise. La livraison exige toujours ses contrôles.

**Sans modèle**, `claude-relais inbox` affiche les questions et permet de choisir dans un terminal interactif. Entrée laisse le ticket en attente. Seule la reprise de l’implémentation peut consommer du quota. `--json` ne pose aucune question.

Si plusieurs questions arrivent ensemble, chacune garde son numéro, son projet et son sujet. Relais les signale par groupes de cinq au maximum. Un échec de transmission est réessayé tant que le point reste visible et que Relais est ouvert. Le système peut accepter une notification sans l’afficher.

**Discrétion.** `RELAIS_NOTIFY=terminal` réserve le signal au terminal, `RELAIS_NOTIFY=off` coupe les notifications et `RELAIS_STATUS_LINE=off` laisse la ligne d’état intacte. La présentation dépend du terminal, des réglages système et du mode Ne pas déranger. Il n’y a pas de service de veille après fermeture des processus. À la réouverture, Relais retrouve les points en attente et les livraisons manquées des sept derniers jours sur ce poste.

**Accord rapide.** Pour une ligne à faible risque proposée dans le chat, Claude Code peut montrer les deux versions de la ligne, le fichier, les contrôles, la cible et un choix pour ce commit précis. Appuyer sur **Espace**, descendre sur **Accept** et valider. La valeur initiale **No**, un refus ou une annulation laissent le ticket en attente. Les publications, plans sensibles et changements volumineux ont leur propre validation. Relais revérifie la version, le commit, la configuration et la base avant l’intégration. Pour garder tous les accords dans le chat, définir `RELAIS_REVIEW=chat`. Les hooks d’élicitation de Claude Code peuvent répondre aux formulaires. Utiliser une configuration de confiance. Voir [les formulaires MCP](https://code.claude.com/docs/en/mcp#respond-to-mcp-elicitation-requests).

**Dans la conversation**, demander à voir le ticket. Devant une question, répondre par le numéro de l’option ou le choix précis. Pour un plan sensible ou une livraison locale, lire la proposition, puis répondre **oui** au message qui présente cette seule décision. La livraison doit montrer le diff complet, les contrôles, le commit et la cible. Pour une demande de fusion distante, le mot **publie** est requis. Un simple « oui » ne publie rien.

Réponds au message qui présente la décision dans la même session, sous quinze minutes. La revue et la livraison demandent le poste qui exécute le ticket. Une modification, une nouvelle base ou une autre décision peut invalider l’accord. Demander à revoir le ticket. Pour un changement volumineux, demande « Ouvre la revue complète ». Cette page locale privée reste en lecture seule. Inspecte les fichiers binaires dans le worktree indiqué. Après vérification, réponds « J’ai relu et je valide ». Si une revue humaine est requise, elle précède l’accord de livraison. Un accord sur le plan ne vaut jamais accord de livraison.

**Au terminal**, remplacer `ID` par le numéro du ticket et `SHA` par le hash complet vérifié.

```bash
claude-relais status --mine
claude-relais inbox
claude-relais show ID
claude-relais runs ID
claude-relais diff ID
```

| Situation                     | Commande suivante                                                                                                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Question avec choix           | `answer ID 2 --start` ou `answer ID "Conserver la saisie"` puis `go ID`                                                                                                     |
| Plan en attente               | `approve ID --start` ou `answer ID "Modifier le plan sur ce point"`                                                                                                         |
| Correction avant livraison    | `correct ID "Garder aussi les accents"` puis `go ID`                                                                                                                        |
| Validation du résultat        | Lire les preuves et `diff ID` sur le poste du travail, puis `approve ID --commit SHA` avec le hash complet                                                                  |
| Accord reçu                   | `land ID` sur le poste détenteur                                                                                                                                            |
| Arrêt volontaire              | `stop ID` puis `go ID` après examen. `edit ID --criteria "…"` invalide la préparation devenue obsolète                                                                      |
| Crash du processus            | `recover ID` sur le poste détenteur pour conserver les modifications non vérifiées et signaler l’incident. Relire, puis `go ID`                                             |
| Base avancée pendant l’accord | Après l’arrêt, `recheck ID` pour mettre la base à jour et rejouer les contrôles sans modèle. Un conflit exige une résolution locale. Une nouvelle revue peut rester à faire |
| Prise à rendre                | Une fois arrêté, `release ID`. Transférer les changements Git séparément. Ne pas s’approprier une prise qui pourrait encore être active                                     |
| Demande abandonnée            | `retire ID --reason "…"`. `reopen ID` la rouvre sans démarrer de travail                                                                                                    |
| Échecs répétés                | `show ID`, lire les logs locaux, corriger la recette ou les critères. `go ID --retry` remet à zéro le compteur des vérifications rouges. La dépense cumulée reste comptée   |
| Quota épuisé                  | Attendre la réouverture annoncée par Claude. Vérifier le ticket, puis `go ID` au moment choisi                                                                              |

Une question laisse une prise nominative et libère le projet. À la troisième question, le ticket demande une reformulation. Deux refus de revue arrêtent la correction automatique. Après huit vérifications rouges, un retour humain est requis. À partir de cinq points en attente pour le compte, traiter la file avant de prendre un nouveau ticket. Un seul ticket est en exécution, revue ou livraison à la fois par projet. Sur le poste, trois exécutions de tickets peuvent tourner simultanément pour un même répertoire d’état, tous profils confondus. Un processus mort libère de la capacité sans transférer sa prise.

`consult ID "Pourquoi ce choix ?"` démarre une consultation locale en lecture seule. Elle est facturable séparément, avec un budget de 0,75 $ par défaut, au maximum 3 $. La consultation utilise une copie de la session si une reprise est possible, sinon la note et le code. `show`, `runs`, `diff` et `note ID "…"` ne lancent aucun modèle.

### Relecture d’un changement volumineux

`review ID` lance le relecteur Claude en lecture seule sur le poste détenteur. Son dossier inclut le début du diff. Si nécessaire, un outil local fournit la suite par blocs de 5 500 caractères au plus. Une réponse favorable n’est acceptée qu’après transmission du dernier bloc. Cela vérifie la couverture du transport. La pertinence de l’avis reste à apprécier. Un fichier binaire ou un diff qui dépasse le nombre de tours possible impose une revue humaine sans démarrer le modèle. Un avis incomplet laisse aussi le ticket « En revue » dans `inbox`.

Après revue complète du diff, des fichiers et des contrôles, choisir une seule des commandes suivantes sur le poste du travail. L’avis est inscrit dans l’historique. Faire vérifier le risque par une autre personne quand le dépôt l’exige.

```bash
claude-relais review ID --manual --commit SHA --summary "Suppression et compatibilité vérifiées sur les deux formats"
claude-relais review ID --manual --commit SHA --reason "Le cas zéro est absent des tests"
```

L’avis humain ne consomme aucun quota. Un refus demande une correction. Pour une livraison sensible, l’accord de livraison sur le SHA reste nécessaire après un avis positif. Une étape intermédiaire de chantier peut être assemblée. Le projet reste occupé pendant la revue. `stop ID` permet de suspendre le travail si la revue doit attendre.

### Intégration locale

Le changement validé arrive sur `relais/PROJET/integration`. La commande `land` laisse la branche de base et son checkout à leur place. Pour examiner le résultat depuis le dépôt, adapter les noms de branches.

```bash
git log --oneline main..relais/catalogue/integration
git diff main...relais/catalogue/integration
```

La décision de fusionner ensuite cette branche de travail selon les usages du dépôt t’appartient. Éviter de garder la branche d’intégration extraite, car Relais refuse alors de la déplacer. Sur un autre poste, le magasin ne remplace ni `git fetch` ni le transport des commits. Si les deux machines doivent enchaîner des changements sur la même branche, préférer une forge partagée.

### Découvertes hors périmètre

L’implémenteur avec outils peut signaler une anomalie distincte en fin de travail. En mode manuel, répéter `--finding "Constat précis"` avec `finish`. Les constats sont visibles dans le détail du ticket et signalés à sa livraison. Un constat n’affecte ni la preuve ni la file de travail. Un problème qui empêche de satisfaire les critères du ticket reste bloquant.

```bash
claude-relais status --findings
claude-relais show ID
claude-relais follow ID 1 --scope src --criteria "Afficher la date du second rappel"
```

`follow` transforme une découverte d’un ticket livré en un unique brouillon du même projet. Dans un chantier, le nouveau travail dépend du ticket final. Préciser éventuellement `--title` et `--proof` puis utiliser `go` séparément.

### Demande de fusion

Définir `init --project catalogue --delivery github` ou `--delivery gitlab`. Installer et connecter respectivement [GitHub CLI](https://cli.github.com/manual/gh_pr_create) ou [GitLab CLI](https://docs.gitlab.com/cli/mr/create/). Vérifier que le dépôt a un `origin` correct, que sa base locale est à jour et que le compte peut y publier une branche. Une approbation sur le commit est requise avant la publication.

`land ID` pousse la branche du ticket, ouvre une demande et garde son URL. Un changement sensible part en brouillon. `sync ID` consulte l’état de la demande à la demande. Si la forge indique une fusion du bon commit vers la bonne base, le ticket est livré. Relais ne fusionne aucune PR ou MR. Si le pipeline est rouge ou qu’une revue exige une modification, utiliser `sync ID --retry --reason "Correction attendue"` puis `go ID`. La correction repasse les contrôles et redemande une validation avant publication. Le suivi des pipelines n’est pas continu.

### Mode manuel

```bash
claude-relais go ID --manual
claude-relais plan ID "Reproduire le défaut puis le corriger"
# Écrire le test dans le worktree indiqué par go.
claude-relais red ID
# Modifier le code dans ce même worktree.
claude-relais check ID
claude-relais finish ID "Correction et vérifications effectuées"
```

`red` concerne les seuls tickets `tests`. Un plan haut risque passe par `approve ID` puis `go ID --manual`. Si le résultat passe à l’état « En revue », `review ID` lance **explicitement** le relecteur Claude. Les autres étapes ci-dessus ne nécessitent aucune inférence. Une commande de recette reste du code exécutable. Pour une démonstration automatique de cette séquence sur un dépôt éphémère, lancer `claude-relais lab`.

## 6. Mesurer, adapter, sauvegarder

Demande « Combien de tickets ont nécessité une réponse cette semaine ? Combien de tokens ont consommé les reprises, dont les lectures en cache ? » Le tableau **Consommation → Questions et reprises** compte les questions bloquantes, les retours à la troisième question et les tickets livrés après une question. Les demandes entre projets et les étapes d’un chantier sont comptées séparément.

Une reprise mesurée correspond au premier lancement de l’implémenteur ou de la planification après une réponse à une question bloquante. Elle peut comprendre plusieurs requêtes et du travail sur le code. Les tokens et l’équivalent API sont déjà inclus dans le total du ticket. Les exécutions antérieures à l’ajout de ce compteur restent sans mesure de reprise. La période porte sur la création des tickets.

```bash
claude-relais usage --days 30
claude-relais usage --audit --days 7
claude-relais usage --audit --session UUID
claude-relais usage --session UUID
claude-relais usage ID
claude-relais stats --space Produit --days 30
claude-relais triage --project catalogue
claude-relais tune
claude-relais tune --ttl 1h --subagent-ttl 5m --lead-output 8000
claude-relais store backup ./relais-local.sqlite --profile local
```

`usage --days` lit les transcripts disponibles localement et déduplique les identifiants de requête. Il sépare la conversation principale des sous-contextes et propose une durée de cache d’après les intervalles observés. `usage ID` se limite au ticket. `stats` regroupe les exécutions des tickets créés pendant la période. Les coûts sont les équivalents API transmis par Claude Code. Les données manquantes lors d’un arrêt brutal peuvent sous-estimer le total. Le plafond de lancement réduit le risque de dépassement sans constituer un verrou de facturation.

Avec `--audit`, le rapport donne la part du volume sur les requêtes d’au moins 100 000 tokens et le nombre de retours après une heure. Il classe les sorties textuelles par famille d’outils, signale les réponses de plus de 8 000 caractères et les répétitions exactes d’au moins 1 024 caractères par famille dans un même fichier de session. Les pièces non textuelles sont exclues de la taille. La comparaison utilise des empreintes en mémoire. Aucun texte, chemin, nom de serveur MCP ou contenu des commandes n’est affiché par ce classement ou envoyé au magasin. Les caractères observés dans le transcript peuvent différer du contenu réellement lu. Une seconde lecture peut être indispensable après une modification ou un compactage.

Le délai de cache proposé repose sur les intervalles entre deux réponses. Moins de trente intervalles donne un résultat insuffisant. Tester une heure si plus de 3 % des pauses dépassent cinq minutes sans dépasser une heure, cinq minutes sous 2 %. Une pause de plus d’une heure ne profite à aucune des deux durées. Ce repère ne modifie aucun réglage et ne prédit pas le coût.

`claude-relais usage --relais --days 7` répond à une autre question. Sur ce poste et pour ce profil, quelle part du volume revient aux conversations, au mode direct, aux sous-contextes, à l’express, aux plans, aux implémenteurs, aux revues et aux consultations ? Le bilan regroupe les appels terminés par date de lancement. Il relit les compteurs produits à la fermeture de chaque conversation et le fichier `runs.jsonl` des tickets. La reprise d’une conversation ne recompte pas les requêtes des lancements précédents. Les sous-contextes sont regroupés sous leur session principale. Une conversation interrompue sans fermeture normale peut manquer. Une ligne marquée `—` n’a pas de prix confirmé. La somme des prix connus peut donc couvrir une fraction des requêtes.

Ajouter `--project catalogue` pour les tickets de ce projet et les conversations ouvertes depuis ce dépôt lié. Les conversations ouvertes depuis un dossier parent restent dans le total du profil. Les compteurs de conversation ne sont pas envoyés au Worker. `--json` donne le détail sans le contenu des messages. Éviter d’additionner `usage`, `usage --relais` et `stats`, leurs périmètres se recouvrent.

Dans le tableau local, **Sur ce poste** compte les tokens par rôle selon la date de démarrage. La conversation qui ouvre le tableau est incluse si la transcription est disponible. Seul un navigateur connecté depuis le poste du propriétaire local voit ces totaux. Ils ne partent pas vers le Worker. Les compteurs du poste et des tickets se recoupent, éviter de les additionner.

Dans `stats --json` et la page Consommation, `inline` compte les corrections vérifiées fournies par le chat sans autre appel d’implémentation. `tried` compte les tickets pour lesquels une correction directe a été tentée. `fallback` compte ceux qui ont aussi demandé un implémenteur avec outils, y compris les reprises. Le taux de retour vaut `fallback / tried`. `single` se limite aux tickets déjà livrés en une requête avec une mesure complète. Un ticket express envoyé directement aux outils, par exemple pour écrire un test, ne compte pas comme un retour. La rubrique inclut les travaux en cours et en attente d’accord. Comparer les périodes à file d’attente comparable.

`partial` compte les tickets affectés par une exécution dont le résumé de coût n’a pas été reçu. Relais récupère les compteurs disponibles du transcript et arrête le travail si possible. Une extinction brutale du processus ou une coupure réseau peut aussi empêcher ce signalement. Examiner `runs ID` et les journaux locaux avant de reprendre. Le serveur ne reçoit ni les transcripts ni une estimation inventée des montants manquants.

Les valeurs de `tune` s’appliquent au profil actif. Les réglages de `init` sur un projet les remplacent. Une variable Claude déjà exportée peut prévaloir dans la conversation. Contrôler `--dry-run`. À titre d’essai, `tune --subagent-ttl 1h` convient mieux aux sous-agents qui attendent régulièrement plus de cinq minutes. `--lead-window`, `--worker-window`, `--worker-output` et `--max-chars` ajustent les bornes. Évaluer un changement à la fois. [Variables Claude Code](https://code.claude.com/docs/en/env-vars) et [référence CLI](https://code.claude.com/docs/en/cli-reference).

Le répertoire local est `$RELAIS_HOME`, ou `$XDG_STATE_HOME/claude-relais`, par défaut `~/.local/state/claude-relais`. Sous `profiles/NOM/` se trouvent `recipes/`, `projects.json`, `spaces.json`, `topics/`, `jobs/ID/` et `trees/PROJET/ID/`. Les dossiers de travail, diffs et journaux peuvent contenir du code confidentiel. Ne pas les versionner. Les worktrees persistent pour inspection après une livraison. Vérifier leur état et la présence de leurs commits avant toute suppression manuelle.

La sauvegarde SQLite crée un fichier privé neuf et vérifie son intégrité. Elle contient aussi les empreintes des accès. Elle ne contient pas les branches Git, fichiers de recette ni les secrets locaux en clair. Conserver les sauvegardes chiffrées et à accès restreint. Restaurer d’abord dans un `RELAIS_HOME` distinct, dans `profiles/local/store.sqlite`, sans importer d’ancien fichier WAL. Vérifier avec `status --all`. Garder les processus arrêtés pendant une restauration. Pour la migration depuis SQLite vers une équipe, suivre le [guide Cloudflare](cloudflare.fr.md).
