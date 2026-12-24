# Utiliser Claude Relais

[English](guide.md) · [Guide illustré](https://moukrea.github.io/ClaudeRelais/fr/) · [Installation](../README.fr.md#installation) · [Premier ticket](../README.fr.md#premier-ticket) · [Droits et Cloudflare](cloudflare.fr.md) · [Choix de conception](proposal.fr.md) · [Lire les mesures](benchmarks/README.fr.md)

## 1. Ouvrir ton projet

[Installe Relais sur Linux](../README.fr.md#installation) et connecte-toi à Claude Code. Depuis la branche de départ d’un dépôt de confiance avec au moins un commit, lance

```sh
claude-relais
```

Cette commande ouvre une session interactive de Claude Code. Relais y ajoute les tickets, les contrôles et les alertes. Tu peux configurer le projet directement dans le chat.

> Configure ce projet comme boutique. Propose les contrôles à exécuter et limite chaque ticket à 2 $.

Vérifie le dossier, la branche, les tests et le plafond avant de confirmer. Quand `node_modules` ou `vendor` y est installé avec son fichier de verrouillage, les contrôles peuvent s’en servir, et l’aperçu le dit. Il prévient aussi quand le programme d’un contrôle est hors de leur portée. Pour plusieurs dépôts, ouvre le [dossier parent](#lier-plusieurs-dépôts). Pour un projet partagé, connecte-toi d’abord au [magasin de ton équipe](cloudflare.fr.md).

À chaque ouverture, Relais retrouve le projet ou l’espace depuis le dossier courant. Tu peux demander « Ouvre le tableau de bord ». Dans **Projets**, choisis ton espace. **À traiter** regroupe les décisions par sujet. **Consommation** permet de comparer les parcours et les reprises.

[Projets](screenshots/projects-fr.png) · [Consommation](screenshots/usage-fr.png) · [Tickets](https://moukrea.github.io/ClaudeRelais/fr/#tickets)

Le terminal et le navigateur suivent la langue du système. Si le français est indisponible, Relais utilise l’anglais. Le thème suit le système avec un repli sombre. La roue dentée donne accès à la langue, au thème et aux huit couleurs d’accent.

## 2. Travailler au quotidien

- [Un ticket fait dans la conversation](https://moukrea.github.io/ClaudeRelais/fr/#in-chat) montre un contrôle en échec, la reprise et l’accord local. [Le parcours délégué](https://moukrea.github.io/ClaudeRelais/fr/#start) montre comment un agent travaille à part pendant que tu gardes ton brouillon.
- [Les autres parcours](https://moukrea.github.io/ClaudeRelais/fr/#demo) couvrent [un fichier sensible avec plan et revue](https://moukrea.github.io/ClaudeRelais/fr/#protected), [une faute de frappe](https://moukrea.github.io/ClaudeRelais/fr/#express), [la question d’un agent](https://moukrea.github.io/ClaudeRelais/fr/#remote-reply), [un accord donné depuis le tableau de bord](https://moukrea.github.io/ClaudeRelais/fr/#review), [un ticket sans code](https://moukrea.github.io/ClaudeRelais/fr/#report-ticket), [deux projets liés](https://moukrea.github.io/ClaudeRelais/fr/#cross-project) et [le travail à plusieurs](https://moukrea.github.io/ClaudeRelais/fr/#team).
- [Huit tickets liés](https://moukrea.github.io/ClaudeRelais/fr/#measured-cost) donne le coût avec et sans Relais lors du dernier essai. Pour chaque ticket, tu vois ce que tu économises ou ce que tu paies en plus. Les [archives](benchmarks/README.fr.md) conservent les anciennes versions et les pauses simulées.

Un parcours se lit une fois tout seul et attend tant que le pointeur reste dessus. **Suivant** et **Précédent**, les repères entre les deux ou les flèches ← et → avancent d’une étape à la fois. Sans animation ou sans JavaScript, les mêmes étapes se lisent comme une liste numérotée. Tu peux aussi [comparer deux copies de travail](https://moukrea.github.io/ClaudeRelais/fr/#checkout), [voir où une question te parvient](https://moukrea.github.io/ClaudeRelais/fr/#question-routes) et [préparer le test commun](https://moukrea.github.io/ClaudeRelais/fr/#joint-check).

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

L’orchestrateur interprète le texte. Les refus courants de lancement sont aussi contrôlés par la CLI. Pour désactiver tout lancement par les outils de la conversation, utiliser `--no-delegate`. L’option historique `--delegate` et les préfixes ne sont plus nécessaires. Un message autorise au plus un lancement ou une confirmation de groupe, tant que la réponse est en cours ou dans les quinze minutes. Un simple « oui, vas-y » lance ce que la réponse précédente proposait. Un brouillon doit être neuf, inchangé et issu de ce message. Tout autre travail du message est gardé en brouillon, à lancer ensuite. Pour un brouillon déjà présenté, réponds « Lance-le ». Sinon, parle du sujet, par exemple « Retrouve la correction du prix et reprends-la ». L’orchestrateur retrouve lui-même le numéro. Pour des projets indépendants, il peut proposer un groupe de deux à trois travaux, avec confirmation du budget total.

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

Le mode normal charge les outils Relais, son plugin et le MCP explicitement configuré dans la recette. Il limite les plugins utilisateur désactivables à la liste à conserver. Le journal garde par défaut les empreintes des messages et leurs métadonnées. Ton dernier message reste sur ce poste jusqu’au suivant, pour qu’une correction arrive mot pour mot à l’agent. Une réponse qui te propose un travail y reste de même. Un ticket local ouvert par la conversation garde les mots qui l’ont demandé. Claude Code gère indépendamment ses propres transcripts.

**Les outils directs peuvent modifier le dossier courant**, y compris avec `--no-delegate`. Quand la conversation commence à y modifier les fichiers d’un projet sans ticket, Relais lui rappelle une fois par message d’en ouvrir un. Elle peut refaire la modification si c’est ce que tu as demandé. Seuls les tickets exécutés par le lanceur disposent du worktree séparé et des contrôles de livraison. Sur un poste dédié ayant accepté le contournement, `--dangerously-skip-permissions` s’applique à toutes les sessions Relais. `claude-relais setup --standard` rétablit les permissions normales pour les lancements suivants sur ce poste. Les commandes de preuve ont un réglage d’isolation distinct.

### Ce que peut faire un agent

Un agent qui réalise, relit, planifie ou répond à une consultation est une session Claude Code ordinaire, ouverte dans le worktree du ticket. Elle dispose du shell, des skills, des règles du projet (`CLAUDE.md`, `AGENTS.md`, `.claude/`) et de la mémoire du dépôt. Elle charge les mêmes plugins et serveurs MCP que l’orchestrateur : ceux de `--plugins` et de `--mcp`. Relais lui donne le ticket et le dossier de travail. Il ne remplace pas le harnais de Claude Code.

Une nouvelle session paie d’abord la description de ses outils. Elle démarre donc sans ceux qu’un ticket n’utilise pas : `Artifact`, `AskUserQuestion`, `ListAgents`, `ReportFindings`, `ScheduleWakeup` et `Workflow`. `Artifact` représente à lui seul la moitié de cette description. Un ticket qui parle d’un artifact retrouve cet outil. `--tools Artifact` le garde pour tout un projet, `--tools '*'` les garde tous. Un relecteur reçoit les outils de lecture et le shell, sans les skills.

| Réglage                             | Effet                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--agents open`                     | Par défaut. Session complète, plugins de `--plugins`, serveurs de `--mcp`.                                                                                                                                                                                                                                                                                                                                                                  |
| `--agents full`                     | Session complète avec tous tes plugins et serveurs MCP habituels, comme `claude-relais --full`.                                                                                                                                                                                                                                                                                                                                             |
| `--agents sealed`                   | Outils de lecture et d’édition seulement, sans shell, sans règles du projet ni réglages. Écritures limitées au périmètre déclaré.                                                                                                                                                                                                                                                                                                           |
| `--plugins '*'`                     | Garder tous les plugins, pour l’orchestrateur comme pour les agents.                                                                                                                                                                                                                                                                                                                                                                        |
| `--model`, `--effort`               | Modèle et effort des agents de ticket. Sans eux, les agents prennent ceux de la conversation qui les demande, ou tes réglages Claude Code. La conversation garde toujours ton choix : `/model`, `/effort` ou les options au lancement. Dans le chat, l’orchestrateur donne à chaque ticket l’effort qu’il lui faut, et le modèle que tu nommes. À la main : `ticket … --model opus --effort high`, ou `edit ID --model ''` pour y renoncer. |
| `--review-model`, `--review-effort` | Modèle et effort de la seule relecture, quoi que nomme le ticket. Sans réglage à elle, une relecture n’a jamais moins d’effort que celui du projet.                                                                                                                                                                                                                                                                                         |
| `--instructions FICHIER`            | Consignes données à chaque agent de ticket, 24 000 caractères au plus. `--instructions ''` les retire.                                                                                                                                                                                                                                                                                                                                      |

Ces réglages se posent avec `tune` pour le profil ou avec `init` pour un dépôt.

Un worktree vit sous l’état de Relais, hors de tes dossiers. Un `CLAUDE.md` rangé dans un dossier au-dessus du dépôt n’y est donc pas lu. Nomme ce fichier avec `--instructions` : chaque agent reçoit son texte avec son rôle, et le fichier est relu à chaque session. Un fichier absent ou trop long arrête le lancement avant la prise du ticket.

Quatre garde-fous subsistent en mode ouvert, parce qu’ils tiennent le contrat du ticket :

- la livraison appartient à Relais : `git push`, la création et la fusion d’une demande sont refusés à l’agent ;
- le travail se fait dans le worktree du ticket : une édition du checkout principal est refusée ;
- un rôle de relecture, de plan ou de consultation ne modifie pas le worktree ;
- un test gelé par l’étape rouge, ou tous les tests si le ticket l’exige, restent intacts.

Ces refus sont des rappels pour l’agent, pas un bac à sable : une session ouverte a un shell. Le lanceur revérifie ensuite ce qui compte, sur le commit exact : tests gelés et fichiers sensibles. Le périmètre dit où le changement est attendu. Sur le parcours guidé, un changement en dehors envoie la livraison en relecture. Sur un poste qui n’est pas dédié, Claude Code demande ses permissions habituelles dans le terminal de l’agent. Pour un dépôt jamais ouvert dans Claude Code, la première session pose aussi la question de confiance du dossier : y répondre une fois dans ce terminal.

**Ce que l’agent lit.** Par défaut, un agent reçoit le ticket comme tu l’aurais tapé : le titre, les critères, les fichiers attendus, ce qui a été dit sur le ticket, et les messages de fin de trois tickets au plus, livrés avant lui sur le même sujet. Relais ajoute trois phrases : rester sur cette branche sans pousser, comment te poser une question, comment conclure. Pas de plan, pas de test à écrire d’abord, pas de format de réponse, pas d’outil en plus. Son dernier message devient le résumé de la livraison, et ce que lira le ticket suivant du sujet.

**Ce qui tourne sans modèle.** Une fois la session finie, Relais commite le travail, joue les contrôles et lit un échec avant d’appeler qui que ce soit. Un test qui échouait déjà sur la base, ou qui passe deux fois quand son fichier est rejoué seul, est noté sur le ticket et n’arrête rien. Seul un échec nouveau revient à l’agent, dans la même session. Pour comparer, il faut un lanceur de tests qui affiche le nom de chaque test en échec et finit sur leur nombre, comme Node, Jest, Vitest, Playwright, pytest, unittest et cargo.

Une suite qui s’arrête avant ce nombre, tuée ou bloquée, ne dit rien de sûr sur le travail. Relais la rejoue une fois, puis rejoue les fichiers des échecs affichés. Si aucun nouvel échec n’est confirmé, le ticket s’arrête et t’attend, avec la dernière ligne et le chemin du journal, et aucun agent n’est appelé. `claude-relais recheck ID` rejoue les contrôles sans modèle une fois la machine libre.

**Qui relit.** Le lanceur décide d’après le changement lui-même : un second agent le relit s’il touche un chemin sensible, ou si un agent a modifié plus de 400 lignes de code. Les tests, la documentation, les fichiers de verrou et ceux marqués `linguist-generated` ne comptent pas, et le relecteur ne reçoit que le nom des fichiers générés, sauf s’ils sont sensibles. Ce que la conversation a écrit elle-même t’est montré avant ton accord, quelle que soit sa longueur : une seconde lecture coûte autant qu’un petit ticket, et Claude Code seul n’en fait aucune. `--review-lines 400` fait aussi relire ces changements, et `--review-lines default` revient au réglage d’origine. Là où les contrôles valident seuls, personne ne verrait le changement : les 400 lignes y valent pour tous, et un changement sensible est relu même avec `--review never`. Une livraison relue attend ton accord. Quand tu corriges un changement fait dans la conversation et que ses fichiers sensibles restent les mêmes, la relecture qu’ils ont eue est gardée, avec le commit sur lequel elle a été donnée.

| Réglage                    | Effet                                                                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--flow plain`             | Par défaut. Le ticket comme tu l’as tapé, décrit ci-dessus.                                                                                           |
| `--flow guided`            | Ajoute un plan à valider pour un ticket sensible, des fichiers cités, un outil de contrôle et une réponse à champs.                                   |
| `--review auto`            | Par défaut. `always` fait tout relire, `never` rien, sauf avec `--risk high` ou un changement sensible là où les contrôles valident seuls.            |
| `--review-lines 400`       | Lignes de code modifiées au-delà desquelles tout changement est relu. Sans lui, 400 pour le travail d’un agent, et là où les contrôles valident seuls |
| `--review-turns 15`        | Requêtes permises à un relecteur. À augmenter pour un changement de plusieurs milliers de lignes                                                      |
| `--generated 'src/api/**'` | Chemins laissés hors de ce compte, en plus de ceux que Git marque comme générés                                                                       |
| `--agent-ttl 5m`           | Par défaut, et Relais garde ce cache pendant une commande longue. `1h` coûte plus cher à écrire                                                       |

Un ticket avec `--proof tests`, ou un projet avec `--agents sealed`, suit toujours le parcours guidé.

Un ticket long, au-delà de 9 000 caractères, passe par un fichier que l’agent lit lui-même : Claude Code tronque à 10 000 caractères ce qu’un hook lui fournit. Les six dernières entrées du fil sont citées, 500 caractères chacune, et le fichier du fil entier est nommé. Une session qui reprend reçoit ta réponse et les notes ajoutées pendant son arrêt, rien d’autre.

Sur le parcours guidé, une réponse est lue là où la session l’a écrite dans son dernier message. Une session qui finit sans elle se la voit redemander une fois, dans la même conversation. Un plan ou une relecture de plus de 1 600 caractères, ou un résumé de plus de 2 000, est coupé avec une note finale qui le dit. Rien de cela n’arrête un ticket dont le travail est fait.

### Travailler dans le terminal d’un agent

Si tu as activé la vue enrichie dans Jaunt, ouvre-la sur l’orchestrateur ou sur un agent en cours de travail comme avec `claude`. Pars d’un nouvel onglet de terminal. Une session déjà ouverte garde son ancienne version de Relais jusqu’à sa fermeture. Aucune option à ajouter.

Lance `claude-relais` directement dans un onglet Jaunt. Chaque agent lancé a sa propre session Claude Code, avec le numéro du ticket et son rôle dans le titre. Une petite correction déjà fournie dans le chat peut éviter cette session. Si tu veux ajouter une consigne à un agent en cours d’exécution, écris directement dans son onglet. Ces échanges utilisent le budget du travail en cours.

Hors Jaunt, Relais crée des sessions interactives sur un serveur tmux distinct. Demande « Ouvre la session de l’agent ». Relais ouvre un terminal graphique si possible ou affiche la commande exacte. `tmux -L claude-relais list-sessions` liste les agents actifs. Pour te détacher, utilise **Ctrl+B**, puis **D**. Fermer le terminal de l’agent interrompt le travail. La session se termine quand l’agent finit ou pose une question bloquante. Réponds alors dans [Questions](#5-répondre-valider-et-livrer).

- **Permissions normales.** Claude Code conserve ses demandes d’autorisation. L’alerte et la ligne d’état indiquent l’outil et le terminal. Lis la demande dans le terminal de l’agent. Accepte ou refuse à cet endroit. Relais ne donne pas ton accord à ta place.
- **Poste dédié.** Le contournement s’applique à toutes les sessions Relais. Jaunt contrôle séparément le droit d’ouvrir un onglet. Un refus suspend le lancement. Vérifie les droits Jaunt ou démarre une nouvelle session dans un terminal classique.
- **Choix du terminal.** La détection est automatique. `RELAIS_TERMINAL=tmux` impose tmux. `RELAIS_TERMINAL=jaunt` exige une conversation Jaunt active. Garde tmux disponible pour une reprise après fermeture de la session Jaunt d’origine.

### Ce que couvre le budget

Tous les rôles sont interactifs. La [référence de Claude Code](https://code.claude.com/docs/en/cli-reference) réserve ses limites intégrées de coût et de tours au mode d’impression. Relais suit les requêtes du journal local et le coût cumulé transmis par Claude Code. Après une reprise, il ne compte que les nouvelles requêtes. Il suspend la suite si le coût final manque. Une réponse ou un appel d’outil en cours peut dépasser le seuil. Ni le budget du ticket ni le seuil du banc d’essai ne constituent une garantie de facturation.

Le budget porte sur l’exécution du ticket. La conversation et les consultations en lecture seule que tu confirmes sont comptées séparément. Les montants en dollars sont des équivalents API. Ils ne prédisent pas ton quota d’abonnement. En cas d’interruption, vérifie `claude-relais runs ID` et `claude-relais usage --relais`.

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

`/clear`, `/resume` et `/branch` ouvrent une autre session dans la même fenêtre. Relais t’y suit : ses outils lisent ce que tu y écris, et `claude-relais -c` reprend celle-là la fois suivante. Une modification présentée avant le changement doit l’être à nouveau avant que tu la valides.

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

| Paramètre de `init`      | Comportement                                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--check`                | Commande rapide. `{tests}` y désigne les fichiers de test que le changement touche : `node --test {tests}`.                                                                                                                            |
| `--regression`           | Vérification globale, obligatoire pour les chantiers, une livraison automatique et un `--check` avec `{tests}`.                                                                                                                        |
| `--prepare`              | Préparation du worktree. Elle doit réussir sans modifier de fichier suivi ni laisser de nouveau fichier non ignoré.                                                                                                                    |
| `--test-paths`           | Dossiers de tests supplémentaires selon le dépôt. Les conventions usuelles sont aussi détectées.                                                                                                                                       |
| `--sensitive`            | Chemins toujours relus, puis validés par toi, séparés par des virgules. Un dossier vaut pour tout ce qu’il contient, et les motifs marchent : `src/**/auth`, `*.sql`. La CI, l’infrastructure, `auth` et les dépendances le sont déjà. |
| `--budget` et `--turns`  | Budget cumulé du ticket en équivalent API et seuil de requêtes par session d’agent. Par défaut, 12 $ et 300 : c’est le budget qui retient un long ticket. Réduis-les pour débuter.                                                     |
| `--timeout`              | Durée maximale en secondes pour chaque commande de preuve.                                                                                                                                                                             |
| `--max-decisions`        | Décisions en attente pour ton compte avant que ce projet suspende les nouveaux départs. Par défaut, 5.                                                                                                                                 |
| `--review-all`           | Conserver un accord humain de livraison, comportement par défaut.                                                                                                                                                                      |
| `--auto-land`            | Autoriser l’intégration locale automatique à bas risque si la recette contient une non-régression et des chemins sensibles, sans hypothèse ni exigence visuelle.                                                                       |
| `--delivery integration` | Branches locales dédiées. `github` et `gitlab` demandent une publication explicite après accord.                                                                                                                                       |
| `--no-patch` / `--patch` | Désactiver ou réactiver la correction directe pour les tickets express.                                                                                                                                                                |
| `--sandbox`              | Lancer les commandes de preuve via Bubblewrap. Les commandes s’exécutent sous `/work` sans réseau ni dossier personnel. `localhost` s’y résout, pour un test qui lance son propre serveur.                                             |
| `--trusted --accept`     | Exception explicite qui exécute la recette hors du bac à sable. Réserver aux dépôts maîtrisés.                                                                                                                                         |

Par défaut, un worktree neuf ne réutilise pas les dépendances ignorées du checkout principal. Bubblewrap ne donne pas accès au cache npm personnel. Prévoir des dépendances livrées avec le code ou une préparation hors ligne adaptée. Si l’environnement exige des identifiants de production, privilégier une session pilotée avec permissions normales.

**Une suite longue.** Donne la suite à `--regression` et vise les tests touchés avec `--check`. L’agent apprend un premier échec en quelques secondes, quand son cache est encore chaud, et la suite ne part qu’une fois ces tests verts.

```bash
claude-relais init --project catalogue \
  --check 'node --test {tests}' --regression 'node --test'
```

**Une session qui ne répond plus.** Un agent peut travailler des heures : seuls son budget et `--turns` le bornent, et douze heures dans tous les cas. Après une demi-heure sans signe, ou trois fois `--timeout` si c’est plus long, Relais arrête la session et la reprend une fois là où elle en était. Si elle se bloque encore, le ticket attend `go ID`.

**Une commande longue de l’agent.** Un cache de cinq minutes expirerait pendant ce temps, et toute la conversation serait réécrite. Au bout de 3 min 45, la commande continue en arrière-plan. Tant qu’elle tourne, un tour d’un mot toutes les 3 min 45 garde le cache, huit fois au plus. Un serveur oublié ne retient pas le résultat : au bout d’une demi-heure, Relais prend le dernier message comme réponse. Le ticket montre combien de ces tours il a fallu. Il n’y en a aucun tant qu’un ticket attend une personne.

Un échec de la suite est ensuite vérifié sur ses seuls fichiers : rejoués deux fois seuls, puis une fois sur la base. La suite entière ne tourne jamais sur la base quand le lanceur de tests nomme le fichier de chaque échec.

### Dépendances locales en lecture seule

Sur un dépôt connu, installer les dépendances dans le checkout principal selon les instructions du projet, puis choisir explicitement les dossiers nécessaires aux tests. Pour un projet Node, par exemple.

```bash
claude-relais init --project catalogue --deps node_modules \
  --check 'npm test' --regression 'npm test'
claude-relais doctor
```

Sous Linux, `--deps node_modules`, `--deps vendor` pour Composer ou `--deps node_modules,vendor` ajoutent les répertoires à la recette locale. Le montage est limité aux commandes de préparation et de preuve dans Bubblewrap. Les dossiers doivent être ignorés par Git à la racine du clone, sans lien symbolique à leur racine et sans contenu à masquer dans le worktree : celui qui fait le travail est prévenu qu’il doit retirer ce qu’il y a installé. Les manifestes et au moins un fichier de verrouillage doivent être versionnés. Clone et worktree doivent demander les mêmes paquets. Dans `package.json`, un nouveau script ou une nouvelle version du projet ne compte pas. Pour une autre dépendance, la vérification s’arrête jusqu’à ce que le dossier du projet l’ait aussi, ou que `init --no-deps` retire les montages. Quand un contrôle ne trouve pas son programme dans le bac à sable, l’erreur dit si ces montages ou une installation pour toute la machine le lui donneraient.

La lecture seule protège ces dossiers des écritures. Les scripts exécutés peuvent lire leur contenu. N’y stocker aucun secret. Le lanceur ne vérifie pas que les paquets déjà installés correspondent à leur verrou, ni les manifestes de chaque sous-projet. Adapter les recettes de monorepo et les caches qui écrivent dans `node_modules`. Les runtimes nécessaires doivent être présents dans le bac à sable. Toujours tester les commandes sur un checkout neuf.

## 4. Choisir le parcours

### Suivre un changement dans la conversation

> Corrige le calcul du prix ici. Ajoute un test pour zéro et montre-moi le résultat.

La conversation peut traiter elle-même un ticket unique avec les contrôles du projet (`route=here`, `proof=command`). Relais réserve le ticket et prépare une copie de travail Git isolée, le _worktree_. La conversation y modifie les fichiers, et son shell reste dans ce dossier. Elle garde ce qu’elle a déjà lu. Tu peux demander ce parcours en une phrase, sans choisir de mode, de modèle ou d’effort.

Sur un profil local, dans le dossier d’un projet, le ticket s’ouvre sans appel d’outil. Relais annonce sous ton message l’emplacement du futur worktree, et la première commande qui le nomme crée le ticket et le dossier avant de s’exécuter. Tes mots servent de critères. Si ton message répond à une proposition, elle est jointe. Le titre donné avec la commande nomme le commit. Sans ce titre, ou pour une correction, la réponse finit par une ligne « Commit : … ». Si tu demandes un autre titre, seul le nom du commit change et ses contrôles ne sont pas relancés. En mode plan, le ticket s’ouvre une fois le plan accepté. La conversation rédige le ticket avec l’outil `draft` quand ton message nomme un modèle, un agent, une revue ou plusieurs tickets. Elle le fait aussi sur le service partagé, où d’autres personnes le lisent, pour un projet guidé ou scellé, pour un projet sans contrôle ou dont les noms de commit et de branche utilisent `{external}`, dans une conversation lancée avec `--full`, et dans un dossier qui contient plusieurs projets.

Quand la conversation termine sa réponse, Relais lance les contrôles du projet sur cette copie. En cas d’échec, il lui rend la sortie et le même dossier pour corriger. Une fois les contrôles réussis, Relais enregistre le commit, organise la revue éventuelle et affiche sous la réponse le diff, les contrôles, le commit et la destination. Cette étape ne demande aucune requête de plus au modèle. Une revue peut ouvrir une session payante. Les requêtes de la conversation comptent dans son propre usage, en dehors du budget d’exécution du ticket.

Une question dans le dernier paragraphe d’une réponse attend la tienne avant tout contrôle et tout commit. Si la modification a laissé un travail en arrière-plan, la conversation décide une fois s’il faut l’attendre. La touche Échap arrête les contrôles et le travail reprend dans la même copie. Des changements pas encore livrés le sont à la fin d’une réponse suivante. Une modification longue affiche le lien de sa revue complète à la place du diff. Un message envoyé avant l’affichage du changement n’approuve rien. Dis « ne commit pas » et aucun ticket ne s’ouvre : la modification se fait dans le dossier du projet. Dit pendant un ticket, le changement reste dans sa copie jusqu’à ce que tu demandes le commit. Quand les contrôles d’un projet valent accord, l’étape reste explicite : la conversation appelle `manage finish`, car terminer revient alors à intégrer.

Pour une tâche indépendante que tu veux laisser tourner, demande un travail en arrière-plan. Relais peut lancer une autre session dans sa propre copie de travail. Un autre modèle, une investigation indépendante ou plusieurs étapes peuvent aussi justifier cette séparation. Pour l’effort seul, utilise `/effort` dans la conversation.

Pour plusieurs parties d’un même travail à mener en parallèle, demande-le simplement. La conversation ouvre un seul ticket et confie les parties aux sous-agents de Claude Code. Leurs copies partent de celle du ticket et contiennent donc ce que Relais a déjà livré. Tu reçois une seule modification, avec un seul contrôle et une seule approbation.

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

Remplacer `ID` par le numéro `R-…` renvoyé. Un ticket normal reste ouvert tant qu’il n’est pas pris. `--start` sur la création permet un lancement immédiat. `--background` rend la main et indique le journal de lancement. `--scope src/fichier.js:80-120` cible un extrait du dossier, sans créer de restriction Git ligne par ligne. Le périmètre est facultatif : sans lui, l’agent trouve l’endroit lui-même.

- `command` exige une preuve locale configurée. `regression` exige la commande de non-régression.
- `report` sert au travail dont le résultat est un texte : une analyse, une enquête, une comparaison, une décision à préparer. La session travaille comme d’habitude et ne modifie aucun fichier. Son rapport, jusqu’à 12 000 caractères, se lit dans le chat, dans le tableau de bord ou dans le fichier local que Relais indique. Ton accord clôt le ticket : rien n’est commité, contrôlé ni livré, et le projet n’a besoin d’aucune commande de contrôle. Une session qui a modifié un fichier est refusée : ouvre un ticket avec contrôles pour ce changement.
- `tests` exige un test en échec avant la correction. Les fichiers concernés sont figés pour la suite. Ce choix suit le parcours guidé et coûte plus cher. Sans lui, un agent écrit quand même les tests que le changement demande.
- `visual` conserve la preuve automatisée disponible et exige le constat humain. Relais ne certifie pas le rendu.
- `--risk high` demande une relecture indépendante et une validation du commit, et celle d’un plan sur le parcours guidé.
- `--depends ID1,ID2` attend les livraisons. Sur un même dépôt, le commit d’une intégration locale doit être disponible. `--external` conserve une référence externe sans synchronisation.
- `--assignee compte` permet à un responsable d’affecter un ticket. `--assignee '*'` le [propose à tous](#une-liste-pour-plusieurs-personnes). `--priority 1` passe avant 2 puis 3.

### Plusieurs tickets

```bash
claude-relais launch ID1 ID2     # ou launch --all : les tiens, et ceux proposés à tous si tu gères le projet
claude-relais status --plan      # ce qui tourne, ce qui part ensuite, ce que chacun des autres attend
claude-relais launch ID --off    # changer d’avis, tant que rien n’a commencé
claude-relais go
claude-relais queue --project catalogue --limit 3 --budget 2
```

Dans la conversation, dis « Lance ces tickets » ou « Qu’est-ce qu’il y a dans la file ? ».

`launch` demande le départ d’un ticket, ou d’un lot entier. Si le projet [lance ses tickets seul](#laisser-un-projet-avancer-seul), ton poste prend ensuite chacun à son tour. Sinon c’est toi : `go` sans ID lance le prochain, et `queue` en enchaîne plusieurs avec un budget commun. Elle s’arrête à une décision, à la limite du lot ou quand rien ne peut partir. Les deux prennent d’abord tes tickets, puis ceux proposés à tous si [leur résultat arrive chez les autres](#une-liste-pour-plusieurs-personnes).

Changer ce qu’un ticket demande retire son départ : redemande-le avec `launch`. Claude le redemande lui-même quand il corrige un ticket qu’il vient d’écrire et de lancer pour toi.

**À qui le tour ?** Les mêmes règles valent pour le service, `go` et `queue` :

- Ce qu’une panne a coupé passe d’abord, et continue dans sa propre session.
- Vient ensuite la priorité, puis l’ancienneté. Un ticket prête sa priorité à ceux qu’il attend : ce dont un ticket urgent a besoin se fait en premier.
- Un ticket qui dépend d’autres part quand ils sont livrés, sur quelque poste que ce soit.
- Deux tickets qui changent les mêmes fichiers ne partent pas côte à côte. Relais compare ce qu’ils nomment avec `--scope`, y compris un fichier et le dossier qui le contient. Sans `--scope`, il n’y a rien à comparer : le conflit éventuel se règle à la livraison.
- Au départ, un seul ticket du projet tourne à la fois. `claude-relais admin update-project ID --parallel 3` ouvre trois places, pour tout le monde ensemble.

Ces règles ne retiennent rien quand tu nommes un ticket : `go ID` le lance tout de suite, sauf s’il manque une dépendance ou une place.

**Un ticket ou plusieurs ?** Chacun de ces tickets est une session à part, qui relit le projet. Ce qui touche les mêmes fichiers, ou se fait l’un après l’autre, coûte moins cher en un seul ticket, même long : il accepte 24 000 caractères et 64 fichiers. Fais-en plusieurs quand ils peuvent avancer côte à côte, aller à des personnes différentes ou être livrés à part. La conversation regroupe ainsi d’elle-même ce que tu lui demandes de laisser tourner, sauf si tu veux un ticket par sujet. [Dans nos mesures](benchmarks/README.fr.md#une-liste-laissée-à-deux-postes), une version de treize changements partagée entre deux postes a coûté 7,52 et 8,26 $ en treize tickets, 5,23 et 5,52 $ en quatre, 3,87 $ en trois et 3,41 $ en deux. Faite dans une seule conversation, elle a coûté 2,48 et 2,87 $. Tous les critères étaient remplis à chaque fois.

Pour une livraison commune, partir de [l’exemple de chantier](../examples/bundle.json). Adapter les chemins et les critères à la recette. Garder la première exécution en simulation de travail humain si nécessaire, avec `go ID --manual` sur une étape.

```bash
claude-relais bundle ./bundle.json --project catalogue
claude-relais bundle ID --start --budget 3
claude-relais bundle ID
```

Le numéro du chantier est celui de son dernier ticket. Deux à douze étapes sont créées ensemble. Elles avancent sur le même poste dans l’ordre, sur une branche de chantier locale. Une étape assemblée est disponible uniquement à la suivante. Seul le numéro final peut servir de dépendance externe. Le dernier ticket porte le diff complet, les hypothèses, la non-régression et la livraison du groupe. Reprendre avec `bundle ID --start` après avoir traité un point. Une livraison qui traverse des dépôts se représente par des tickets dépendants distincts.

### Une liste pour plusieurs personnes

Sur un [magasin partagé](cloudflare.fr.md), un ticket appartient à une personne, ou il est proposé à tous. Un responsable le propose avec `--assignee '*'` et demande son départ avec `launch`. Dans la conversation : « Propose-le à tous et lance-le ».

```bash
claude-relais init --auto-start --day-budget 20 --merge push --take-offered --accept
```

Un poste réglé ainsi prend aussi les tickets proposés, après ceux de sa propre personne. Le ticket porte alors son nom, et les autres postes passent au suivant : aucun ticket n’est fait deux fois. `release ID` le rend à tous.

- **Tes accès, ton quota.** `--take-offered` exécute ici ce que d’autres ont écrit, d’où le `--accept` obligatoire. Pour la même raison, seuls la personne à qui il est attribué ou un responsable peuvent demander le départ d’un ticket.
- **Le résultat doit arriver chez les autres.** Le réglage est refusé si ce poste garde ses livraisons pour lui : ajouter `--merge push`, ou `--delivery github` ou `gitlab`.
- **Tes commits non poussés restent à toi.** Un ticket proposé à tous part de ce que le dépôt distant contient, pas de ce que ce poste y ajoute.
- **Les questions** vont à qui tient le ticket. Son auteur peut y répondre aussi, ou renvoyer une livraison avec ce qu’il faut corriger, et le travail continue où il est.
- **Le jour a une limite par poste.** Deux postes avec `--day-budget 20` peuvent dépenser 40 USD à eux deux.
- **Un poste ne répond plus ?** Sa place est libérée après dix minutes. Son ticket lui reste, puisque le travail s’y trouve : `status --plan` le dit, et ce poste le reprend à son retour.

### Un sujet entre deux projets

Ouvre `claude-relais` à la racine de l’espace. [Voir le scénario API et boutique](https://moukrea.github.io/ClaudeRelais/fr/#cross-project).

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

**Chantier d’espace.** Deux à douze projets, chacun avec son ticket, son budget, ses contrôles et sa livraison. Le sujet et la note commune sont partagés. Relis le tout avant de confirmer le lancement. Le prochain ticket démarre après livraison si sa recette, sa destination et ta copie de sa branche de départ n’ont pas changé. Ce que d’autres poussent entre-temps ne l’arrête pas. En cas de suspension, demande « Où en est le chantier ? » sur le poste d’origine.

Le dernier projet doit disposer des commits et d’une commande de non-régression utilisant `RELAIS_PROJECTS`. Exemple si `test/contract.cjs` vérifie réellement la boutique avec le dossier API indiqué en argument.

```sh
claude-relais init --regression 'npm test && if [ -n "${RELAIS_PROJECTS:-}" ]; then node test/contract.cjs "$RELAIS_PROJECTS/api"; fi'
```

Le test reçoit des copies temporaires, sans métadonnées Git, liens symboliques, sous-modules ou fichiers sensibles reconnus. Sous Bubblewrap, ces copies sont en lecture seule. La commande de confiance doit vérifier la compatibilité réelle. Une erreur bloque la dernière livraison et laisse les précédentes en place. Chaque agent travaille dans son propre dépôt.

## 5. Répondre, valider et livrer

**La question arrive toute seule.** L’agent enregistre son travail et s’arrête. Sur un bureau graphique, [Questions](https://moukrea.github.io/ClaudeRelais/fr/#question-window) s’ouvre dans ton navigateur. Vérifie le projet et le ticket, puis choisis une option ou écris ta réponse. Aucun choix n’est coché au départ. Chaque question conserve son brouillon dans cette fenêtre. **Répondre et reprendre** demande une seule reprise. **Envoyer la réponse** enregistre uniquement la décision.

**Images et son.** Une question peut montrer jusqu’à six images et un son de 1 Mo chacun : PNG, JPEG, WebP ou GIF, et MP3, OGG ou WAV. Ils s’affichent dans la fenêtre Questions et sur le tableau de bord. Dans le chat et au terminal, Relais nomme les fichiers, et `claude-relais media ID` les enregistre dans un dossier. Ils restent avec le ticket jusqu’à la réponse. Sur un magasin partagé ils lui sont envoyés, contrairement à ton code.

**Tu peux en renvoyer.** Joins jusqu’à sept images ou sons à une réponse ou à une correction sur le tableau de bord, ou avec `--image` et `--sound` sur `answer`, `correct` et `note`. Le tableau de bord réduit une photo trop lourde. L’agent les ouvre avec ton texte, et ils restent dans l’historique du ticket.

| Où                                                                                | Ce qui se passe                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Jaunt ou bureau](https://moukrea.github.io/ClaudeRelais/fr/#question-background) | Une alerte signale le ticket. Sous Linux, Relais peut utiliser `notify-send` et, à défaut, le terminal.                                                                                                         |
| [Terminal](https://moukrea.github.io/ClaudeRelais/fr/#question-chat)              | La ligne d’état conserve tes informations habituelles. Sans fenêtre connectée, elle affiche la question en attente et les choix numérotés.                                                                      |
| Chat                                                                              | Demande « Rouvre les questions » ou « Réponds 2 à la question sur les exports ». Le sujet doit désigner une seule question visible. Au prochain message, le chat peut recevoir jusqu’à dix lignes de nouvelles. |
| [À traiter](https://moukrea.github.io/ClaudeRelais/fr/#question-inbox)            | Le tableau se met à jour à chaque événement. Tu y relis les questions, plans, contrôles et livraisons par sujet et projet, puis tu réponds, valides ou renvoies depuis le ticket.                               |

**Quand tu t’absentes.** Le chat peut présenter une nouvelle décision en un tour. Avec le cache d’une heure, il surveille les 53 minutes qui suivent chaque tour. Il peut ensuite répondre « Waiting » pour rafraîchir le cache : jusqu’à quatre fois par message de ta part tant qu’un travail suivi tourne vraiment, une fois pour une décision qu’il vient de te présenter. Un ticket arrêté, une pull request ouverte ou une vieille question ne rafraîchit rien. Chaque tour consomme du quota, même si tu ne reviens jamais. Il ne valide rien et ne prolonge aucun délai d’approbation. Avec le cache de cinq minutes, la surveillance dure 3 min 45 s sans relance. Si tu désactives le cache avec `DISABLE_PROMPT_CACHING=1`, la ligne d’état et le prochain message restent disponibles.

**Depuis le tableau de bord**, ouvre le ticket, dans le navigateur ou dans `claude-relais-app`. Choisis une option ou écris ta réponse, valide ou refuse un plan, approuve une livraison ou renvoie-la avec ce qu’il faut corriger. La page montre le commit et le nombre de fichiers, jamais le diff : lis-le avec `claude-relais diff ID` sur le poste qui exécute le ticket avant d’approuver. Ton compte garde les droits qu’il a dans une session, et le même code de connexion à usage unique ouvre la page. Une fois approuvée, la livraison part du poste qui exécute le ticket dès que Relais y est ouvert avec délégation, sinon avec `claude-relais land ID`. Renvoyé, un ticket que le [service](#laisser-un-projet-avancer-seul) avait lancé y reprend seul avec tes mots. Tout autre attend `go ID`, ou ton ordre dans sa conversation. Lance la page avec `claude-relais dashboard --read-only` pour afficher les décisions sans les prendre.

**[Depuis l’autre poste](https://moukrea.github.io/ClaudeRelais/fr/#question-device)**, ouvre Relais avec le même compte et le même service partagé. Tu peux répondre ici. Le code reprend sur le poste d’origine. Le titulaire répond aux questions techniques. Un responsable peut trancher une décision produit. Si un autre compte répond, le titulaire choisit quand relancer le travail. Un ticket qui était proposé à tous reprend seul.

**Qu’est-ce qui réveille l’agent ?** Un service local par profil et par poste reçoit un événement de fichier avec SQLite, ou un signal WebSocket authentifié avec Cloudflare. Une question en attente peut rester suivie après la fermeture du chat. Avant de relancer, le service vérifie la version du ticket, le poste, les droits, les fichiers, les contrôles du projet, le budget restant et les places libres. Le service local ne consomme aucun token. Les tours du chat et la reprise de l’agent consomment du quota. La livraison garde ses propres contrôles et ses accords.

En cas d’arrêt du poste, de perte de session ou de changement de configuration, rouvre `claude-relais` sur le poste d’origine. Relais retrouve les décisions en attente et les livraisons manquées sur les sept derniers jours. La réponse reste enregistrée si la reprise automatique est impossible. Tu peux aussi répondre par numéro avec `claude-relais inbox`. Entrée laisse le ticket en attente.

**Discrétion.** Les titres peuvent apparaître dans les notifications. `RELAIS_QUESTIONS=terminal` garde les choix dans le terminal. `RELAIS_QUESTIONS=window` demande la fenêtre locale. `RELAIS_QUESTIONS=off` désactive l’aperçu des questions. `RELAIS_NOTIFY=terminal` réserve l’alerte au terminal. `RELAIS_NOTIFY=off` coupe les alertes et l’ouverture automatique sauf demande explicite de la fenêtre. `RELAIS_STATUS_LINE=off` conserve ta ligne d’état. Le lien à usage unique appartient au poste. Ne le partage pas.

**Accord local dans le terminal.** Pour une correction d’une ligne à faible risque, Claude Code peut montrer les deux versions de la ligne, le fichier, les contrôles et la cible dans un formulaire lié au commit. Si la conversation modifie davantage de texte, Relais peut ouvrir une page privée en lecture seule dans le navigateur local. Lis le diff complet, les contrôles et la revue éventuelle. Compare le commit et la cible avec ceux du formulaire.

Le choix initial est **No**. Sélectionne **Yes** puis valide pour intégrer en local. Relais vérifie à nouveau la session, la révision du ticket, le commit, les fichiers, les réglages et la base. Un refus, une annulation ou un délai dépassé laisse le ticket en attente. Le formulaire attend deux minutes au maximum. Tu peux reprendre la revue dans la conversation. Les changements sensibles, les fichiers binaires et les publications gardent leur propre validation.

Pour garder les accords dans le chat, utilise `RELAIS_REVIEW=chat` ou `--full`. Les réglages `RELAIS_NOTIFY=off` et `RELAIS_NOTIFY=terminal` empêchent l’ouverture automatique du navigateur. Sans formulaire compatible, ou sans navigateur pour une revue longue, l’accord passe par la conversation. Les hooks d’élicitation de Claude Code peuvent répondre aux formulaires. Utilise une configuration de confiance. Voir [les formulaires MCP](https://code.claude.com/docs/en/mcp#respond-to-mcp-elicitation-requests).

**Dans la conversation**, demande à voir le ticket. Devant une question, réponds par le numéro de l’option ou le choix précis. Pour un plan sensible ou une livraison locale, lis la proposition puis réponds **oui** au message qui présente cette seule décision. La livraison doit montrer le diff complet, les contrôles, le commit et la cible. Une demande de fusion distante exige **publie**. Si le projet utilise `--merge push`, approuver l’intégration déclenche aussi l’envoi sur la branche distante.

Dans la même session, donne ton accord au message suivant. Tu as **une heure** après la présentation pour intégrer un commit sur la branche locale sans publication. Pour un plan, un rapport, une revue humaine séparée ou une publication (y compris `--merge push`), tu as **quinze minutes**. Une fois le délai passé, demande à revoir le ticket. Tu peux demander une correction à tout moment. Décris-la en entier dans un seul message : l’agent reçoit exactement tes mots, quelle que soit leur longueur. « Oui, et aussi… » approuve le commit, puis lance la suite. « Oui, mais… » est une correction. Si la conversation a fait le changement elle-même, une correction claire rouvre le ticket dès l’arrivée de ton message. « LGTM », « vas-y » ou « ok pour moi » approuve un commit qui reste sur cette machine, comme « oui ». Un simple compliment, comme « parfait », ne suffit pas. Un simple « fais-le » confirme le lancement ou l’action qui vient d’être proposé, pas un commit. La revue et la livraison demandent le poste qui exécute le ticket. Une modification ou une autre décision peut invalider l’accord. Demander à revoir le ticket. Si la base a avancé sous un commit qui reste local, Relais la fusionne, rejoue les contrôles sans modèle et montre le nouveau commit, qui demande son propre accord. Pour un changement volumineux, demande « Ouvre la revue complète ». Cette page locale privée reste en lecture seule. Inspecte les fichiers binaires dans le worktree indiqué. Après vérification, réponds « J’ai relu et je valide », avec un merci ou un 👍 si tu veux. Si le commit reste local, Relais l’intègre dès l’arrivée de ce message. S’il ne reste rien à faire ni à te dire, l’échange s’arrête là, avec une ligne et sans requête au modèle. Si tu avais aussi demandé un push, ou si la réponse gardait quelque chose pour après ton accord, la conversation continue avec cela. Si une revue humaine est requise, elle précède l’accord de livraison. Un accord sur le plan ne vaut jamais accord de livraison.

**Au terminal**, remplacer `ID` par le numéro du ticket et `SHA` par le hash complet vérifié.

```bash
claude-relais status --mine
claude-relais inbox
claude-relais show ID
claude-relais runs ID
claude-relais diff ID
```

| Situation                     | Commande suivante                                                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Question avec choix           | `answer ID 2 --start` ou `answer ID "Conserver la saisie"` puis `go ID`                                                                                                   |
| Plan en attente               | `approve ID --start` ou `answer ID "Modifier le plan sur ce point"`                                                                                                       |
| Correction avant livraison    | `correct ID "Garder aussi les accents"` puis `go ID`                                                                                                                      |
| Validation du résultat        | Lire les preuves et `diff ID` sur le poste du travail, puis `approve ID --commit SHA` avec le hash complet                                                                |
| Accord reçu                   | `land ID` sur le poste détenteur                                                                                                                                          |
| Arrêt volontaire              | `stop ID` puis `go ID` après examen. `edit ID --criteria "…"` invalide la préparation devenue obsolète                                                                    |
| Crash du processus            | Le poste détenteur le voit au prochain lancement et libère la place, ou tout de suite avec `recover ID`. Les modifications sont conservées. Relire, puis `go ID`          |
| Base avancée pendant l’accord | Redemander la livraison, ou après l’arrêt `recheck ID` : la nouvelle base est reprise et les contrôles sont rejoués sans modèle. Une nouvelle revue peut rester à faire   |
| Conflit                       | `go ID` : la session du ticket le règle. Un agent dont la livraison ne demande pas ton accord le fait de lui-même                                                         |
| Prise à rendre                | Une fois arrêté, `release ID`. Transférer les changements Git séparément. Ne pas s’approprier une prise qui pourrait encore être active                                   |
| Demande abandonnée            | `retire ID --reason "…"`. `reopen ID` la rouvre sans démarrer de travail                                                                                                  |
| Échecs répétés                | `show ID`, lire les logs locaux, corriger la recette ou les critères. `go ID --retry` remet à zéro le compteur des vérifications rouges. La dépense cumulée reste comptée |
| Quota épuisé                  | `go ID` après la réouverture annoncée par Claude. Le service attend, puis reprend ce qu’il avait lancé lui-même                                                           |

Une question laisse une prise nominative et libère le projet. Un ticket peut poser deux questions, ou le nombre réglé avec `claude-relais admin update-project ID --questions 10`, jusqu’à 100. Une de plus demande une reformulation. Deux refus de revue arrêtent la correction automatique. Après huit vérifications rouges, un retour humain est requis. À partir de cinq points en attente pour le compte, aucun autre agent ne démarre : traiter la file, ou relever le seuil avec `--max-decisions` sur un projet ou dans `tune`. Un seul ticket confié à un agent est en exécution ou en revue à la fois par projet. Un ticket qui t’attend ne tient aucune place, et un commit approuvé n’en demande pas pour être livré. Aucune de ces deux limites ne vise un ticket fait à la main par une conversation, ou avec `go ID --manual`. Un administrateur du magasin ouvre d’autres places avec `claude-relais admin update-project ID --parallel 3`, jusqu’à 8 : chaque ticket garde son worktree, et une livraison qui trouve la base déplacée la reprend et rejoue ses contrôles. Sur le poste, trois exécutions de tickets peuvent tourner simultanément pour un même répertoire d’état, tous profils confondus, ou le nombre réglé avec `claude-relais tune --max-runs`, jusqu’à 16. Un processus mort libère de la capacité sans transférer sa prise.

`consult ID "Pourquoi ce choix ?"` démarre une consultation locale en lecture seule. Elle est facturable séparément, avec un budget de 0,75 $ par défaut, au maximum 3 $. La consultation utilise une copie de la session si une reprise est possible, sinon la note et le code. `show`, `runs`, `diff` et `note ID "…"` ne lancent aucun modèle. Une note admet 12 000 caractères, sur la ligne de commande ou avec `note ID --file notes.md`, et se pose aussi sur un ticket livré ou retiré.

**Pause générale.** `claude-relais admin pause` retient tout lancement et toute reprise du magasin, sur tous les postes, et `admin pause --off` la lève. Elle revient à l’administrateur. Les réponses, les notes et les corrections restent enregistrées, et le travail qu’elles libèrent démarre à la fin de la pause. Une session déjà en cours va jusqu’à son terme, puis son ticket attend. `status` et le tableau de bord montrent la pause.

### Relecture d’un changement volumineux

`review ID` lance le relecteur Claude en lecture seule sur le poste détenteur. Il reçoit la demande, le message de fin de l’auteur et le changement, dans son premier message si tout y tient, sinon dans un fichier. Sur le parcours guidé, il lit le changement par blocs de 5 500 caractères au plus, et une réponse favorable n’est acceptée qu’après transmission du dernier. Cela vérifie la couverture du transport. La pertinence de l’avis reste à apprécier. Un fichier binaire ou un diff qui dépasse le nombre de tours possible y impose une revue humaine sans démarrer le modèle. Un avis incomplet laisse le ticket « En revue » dans `inbox`.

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

Un commit livré est nommé comme celui d’une demande, décrit plus bas : par le modèle `--commit-subject`, sinon par le nom que l’agent a tiré des règles du projet, sinon par le titre du ticket. Sa ligne `Relais-Ticket` donne le numéro du ticket. Relais ne signe pas ses commits, même quand `commit.gpgsign` est activé. Si le dépôt exige des signatures, signer au moment de la fusion.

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

`land ID` publie le contenu vérifié en un seul commit posé sur la base, à ton identité Git, ouvre une demande et garde son URL. Le sujet du commit sert aussi de titre à la demande. Il vient, dans cet ordre, du modèle `--commit-subject`, du nom que l’agent a tiré des règles du projet, puis du titre du ticket. La branche publiée suit la même règle avec `--branch-name`. Sans convention, c’est la branche du ticket. Un nom mal formé, égal à la base ou déjà pris sur le dépôt distant est écarté. Exemple : `tune --commit-subject "fix: {external} {title}" --branch-name "fix/{external}-{slug}"`. `{slug}` est le titre en minuscules, accents repliés : « Garder le prix zéro » donne `garder-le-prix-zero`. Les commits de travail restent sur la branche locale du ticket. Une livraison corrigée remplace la précédente sur sa branche, uniquement si celle-ci porte encore le commit publié par Relais. Un chantier garde l’historique de ses étapes.

Les hooks Git du dépôt ne s’exécutent pas sur les commits de Relais. Placer leurs vérifications dans la commande `--check`. Un changement sensible part en brouillon. `sync ID` consulte l’état de la demande à la demande. Si la forge indique une fusion du bon commit vers la bonne base, le ticket est livré. Par défaut, Relais ne fusionne aucune PR ou MR : [`--merge`](#laisser-un-projet-avancer-seul) change cela. Si le pipeline est rouge ou qu’une revue exige une modification, utiliser `sync ID --retry --reason "Correction attendue"` puis `go ID`. La correction repasse les contrôles et redemande une validation avant publication. Le suivi des pipelines n’est pas continu.

### Laisser un projet avancer seul

Quatre réglages retirent chacun la personne d’une étape. Tous sont désactivés par défaut, et chacun marche sans les autres.

| Étape     | Réglage                                                                        | Ce que Relais fait alors                                                                              |
| --------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Démarrer  | `init --auto-start --day-budget 20`, et `service install` une fois par machine | Lance les tickets que tu as demandés dès qu’ils sont prêts, jusqu’à 20 USD par jour pour le projet    |
| Valider   | `admin update-project boutique --approval checks`                              | Valide une livraison dont les contrôles sont passés, et une sensible quand sa relecture est favorable |
| Fusionner | `init --merge push`, ou `squash`, `merge` ou `rebase` pour une demande         | Fait avancer la base sur `origin`, ou fusionne la demande dès que ses contrôles sont passés           |
| Déployer  | `init --deploy 'npm run deploy' --accept`                                      | Lance ta commande après la fusion, sur une copie propre de la base telle que `origin` l’a             |

Une question, une hypothèse du parcours guidé et une preuve `visual` t’attendent toujours. L’historique dit quelle règle a validé, jamais ton nom.

Tout d’un coup, pour un projet qui pousse directement dans sa base :

```sh
claude-relais init --check 'npm test' --auto-start --day-budget 20 --budget 6 --merge push
claude-relais admin update-project boutique --approval checks --parallel 3
claude-relais service install
```

Demande ensuite le départ des tickets avec `launch`, ou dans la conversation : « Lance-les ». À plusieurs, chaque poste peut aussi prendre [ce qui est proposé à tous](#une-liste-pour-plusieurs-personnes).

**Démarrer.** Le service prend les tickets marqués avec `launch`, ou créés avec `--start` pour plus tard, [chacun à son tour](#plusieurs-tickets). `status --plan` montre la liste comme il la voit. Il se réveille sur un événement, suit aussitôt un réglage modifié et ne coûte rien tant qu’il attend. Quand le quota est épuisé ou que Claude ne répond plus, il ne lance rien jusqu’à l’heure de réouverture, ou réessaie après 5 minutes, puis jusqu’à une heure. Il reprend ensuite le ticket interrompu dans sa propre session. Toute session qui obtient une réponse met fin à l’attente. `--not-before 02:00` (ou `+3h`, ou `2026-12-31T02:00`) garde un ticket pour plus tard. Chaque départ met de côté le plus que son ticket peut coûter, 12 USD sauf si `--budget` dit autre chose : avec 20 USD par jour, deux tournent à la fois, et `--budget 6` fait de la place pour trois. Ce qui reste du jour doit couvrir un quart du budget habituel d’un ticket, ou un quart du jour s’il est plus petit. Sinon les tickets attendent la fin de ce qui tourne, ou demain une fois le budget du jour dépensé. Un départ refusé avant tout travail, parce que le réseau manque par exemple, est réessayé après 1 minute, puis 5, puis 30, et sa raison est affichée.

```sh
claude-relais service install   # un service systemd de ton compte, relancé avec ta session
claude-relais service status    # ce qu’il peut faire pour chaque projet, et ce qui manque
claude-relais ticket "Ménage de nuit" --criteria "..." --not-before 02:00 --start
```

Le poste doit être dédié : sinon un agent s’arrête à sa première permission. `admin pause` retient tout d’un coup. Une mise à jour relance le service avec la nouvelle version, et les tickets qu’il a lancés continuent.

**Fusionner.** `--merge push` va avec la livraison locale et ne fait jamais qu’avancer la base. Si quelqu’un a poussé entre-temps, son travail est repris, le projet est préparé à nouveau et les contrôles sont rejoués. Un conflit retourne à la session du ticket. Tes commits pas encore poussés partent avec tes propres tickets, tant que le dépôt distant n’en a pas qui te manquent. Avec `--delivery github` ou `gitlab`, la demande part sur la base de ses contrôles, et Relais la surveille pendant deux heures. Un pipeline en échec met le ticket en pause. Une demande encore ouverte ensuite t’attend. Avec `--merge person`, le service regarde de temps en temps les demandes que tu fusionnes toi-même, pour que les tickets qui les suivent continuent. Une fusion refusée par la forge, ou un déploiement qui échoue après elle, t’arrive aussitôt avec sa raison et n’est pas retenté seul : règle la cause, puis lance `sync ID`.

Un projet qui ne fusionne que par son propre script ajoute `--merge-command 'tools/merge.sh' --accept`. Relais le lance à la place de sa fusion, puis vérifie que la base contient bien le travail, regroupé ou non en un commit.

**Déployer.** La commande tourne hors du bac à sable avec tes propres accès, d’où `--accept`. Comme la commande de fusion, elle reçoit `RELAIS_TICKET`, `RELAIS_COMMIT`, `RELAIS_BASE`, `RELAIS_BRANCH`, `RELAIS_REQUEST` et `RELAIS_REPO`. Un seul déploiement à la fois par projet, toujours le dernier état de la base, jamais un plus ancien. S’il échoue, le ticket s’arrête avec la fin du journal : corrige la cause, puis `recheck ID` déploie à nouveau sans retravailler le ticket.

### Mode manuel

```bash
claude-relais go ID --manual
claude-relais plan ID "Reproduire le défaut puis le corriger"   # parcours guidé seulement
# Écrire le test dans le worktree indiqué par go.
claude-relais red ID
# Modifier le code dans ce même worktree.
claude-relais check ID
claude-relais finish ID "Correction et vérifications effectuées"
```

Un ticket rapport se termine par son texte, après son plan sur le parcours guidé : `finish ID "Résumé" --report "Texte"` ou `--file rapport.md`. `show ID` affiche ensuite le rapport à approuver. Avec un texte de plus de 12 000 caractères, ou sans ce plan, `finish` refuse et laisse le ticket tel quel. Le rapport trop long d’un agent est coupé, et sa dernière ligne le dit. `ask ID "Quelle mise en page ?" --choice "Deux colonnes" --choice "Une colonne" --image avant.png` pose une question à une personne, avec jusqu’à six `--image` et un `--sound`.

Un script peut faire la même chose par le magasin : voir l’[API HTTP](api.fr.md).

`red` concerne les seuls tickets `tests`. Si le test gelé est lui-même faux, corrige-le dans le worktree, fais un commit, puis lance `red ID --commit SHA` : le ticket garde son plan, sa session et la preuve du premier échec. Seul le titulaire le peut, quand aucune session ne tourne. Un plan haut risque passe par `approve ID` puis `go ID --manual`. Si le résultat passe à l’état « En revue », `review ID` lance **explicitement** le relecteur Claude. Les autres étapes ci-dessus ne nécessitent aucune inférence. Une commande de recette reste du code exécutable.

## 6. Mesurer, adapter, sauvegarder

Demande « Combien de tickets ont nécessité une réponse cette semaine ? Combien de tokens ont consommé les reprises, dont les lectures en cache ? » Le tableau **Consommation → Questions et reprises** compte les questions bloquantes, les renvois pour trop de questions et les tickets livrés après une question. Les demandes entre projets et les étapes d’un chantier sont comptées séparément.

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
claude-relais tune --ttl 1h --subagent-ttl 5m --lead-output 30000
claude-relais store backup ./relais-local.sqlite --profile local
```

`usage --days` lit les transcripts disponibles localement et déduplique les identifiants de requête. Il sépare la conversation principale des sous-contextes et propose la durée de cache qui aurait coûté le moins. `usage ID` se limite au ticket. `stats` regroupe les exécutions des tickets créés pendant la période. Les coûts sont les équivalents API transmis par Claude Code. Les données manquantes lors d’un arrêt brutal peuvent sous-estimer le total. Le plafond de lancement réduit le risque de dépassement sans constituer un verrou de facturation.

**Réponses suggérées.** À partir de la deuxième réponse, Claude Code peut relire toute la conversation pour te suggérer en gris le message suivant. Sur un parcours mesuré de huit tickets, cela a ajouté environ 0,67 $, soit 8 % de la conversation. Relais désactive ces suggestions dans ses conversations, sauf avec `--direct`. Pour les garder, ajoute `"promptSuggestionEnabled": true` à tes réglages Claude Code ou lance avec `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=true`.

Avec `--audit`, le rapport donne la part du volume sur les requêtes d’au moins 100 000 tokens et le nombre de retours après une heure. Il classe les sorties textuelles par famille d’outils, signale les réponses de plus de 8 000 caractères et les répétitions exactes d’au moins 1 024 caractères par famille dans un même fichier de session. Les pièces non textuelles sont exclues de la taille. La comparaison utilise des empreintes en mémoire. Aucun texte, chemin, nom de serveur MCP ou contenu des commandes n’est affiché par ce classement ou envoyé au magasin. Les caractères observés dans le transcript peuvent différer du contenu réellement lu. Une seconde lecture peut être indispensable après une modification ou un compactage.

Le délai de cache proposé est celui qui aurait coûté le moins. Une heure coûte plus cher à écrire. Avec cinq minutes, tout le contexte est réécrit après chaque pause plus longue. `measure` signale un écart trop faible pour trancher, `insufficient` moins de trente intervalles. Une pause de plus d’une heure ne profite à aucune des deux durées. Quand l’autre durée aurait coûté moins cher, `usage` nomme le réglage de Claude Code à changer.

`claude-relais usage --relais --days 7` répond à une autre question. Sur ce poste et pour ce profil, quelle part du volume revient aux conversations, au mode direct, aux sous-contextes, à l’express, aux plans, aux implémenteurs, aux revues et aux consultations ? Le bilan regroupe les appels terminés par date de lancement. Il relit les compteurs produits à la fermeture de chaque conversation et le fichier `runs.jsonl` des tickets. La reprise d’une conversation ne recompte pas les requêtes des lancements précédents. Les sous-contextes sont regroupés sous leur session principale. Une conversation interrompue sans fermeture normale peut manquer. Une ligne marquée `—` n’a pas de prix confirmé. La somme des prix connus peut donc couvrir une fraction des requêtes.

Ajouter `--project catalogue` pour les tickets de ce projet et les conversations ouvertes depuis ce dépôt lié. Les conversations ouvertes depuis un dossier parent restent dans le total du profil. Les compteurs de conversation ne sont pas envoyés au Worker. `--json` donne le détail sans le contenu des messages. Éviter d’additionner `usage`, `usage --relais` et `stats`, leurs périmètres se recouvrent.

Dans le tableau local, **Sur ce poste** compte les tokens par rôle selon la date de démarrage. La conversation qui ouvre le tableau est incluse si la transcription est disponible. Seul un navigateur connecté depuis le poste du propriétaire local voit ces totaux. Ils ne partent pas vers le Worker. Les compteurs du poste et des tickets se recoupent, éviter de les additionner.

Dans `stats --json` et la page Consommation, `inline` compte les corrections vérifiées fournies par le chat sans autre appel d’implémentation. `tried` compte les tickets pour lesquels une correction directe a été tentée. `fallback` compte ceux qui ont aussi demandé un implémenteur avec outils, y compris les reprises. Le taux de retour vaut `fallback / tried`. `single` se limite aux tickets déjà livrés en une requête avec une mesure complète. Un ticket express envoyé directement aux outils, par exemple pour écrire un test, ne compte pas comme un retour. La rubrique inclut les travaux en cours et en attente d’accord. Comparer les périodes à file d’attente comparable.

`partial` compte les tickets dont une exécution n’a pas de coût final connu. Relais lit le coût dans la ligne d’état de Claude Code, puis dans le total que Claude Code écrit en fermant la session. Sans l’un ni l’autre, il estime les requêtes non couvertes d’après le coût des autres et marque l’exécution comme incomplète. Un travail fini passe quand même à ses contrôles. Une extinction brutale du processus ou une coupure réseau peut aussi laisser un coût inconnu : examiner `runs ID` et les journaux locaux avant de reprendre. Le serveur ne reçoit pas les transcripts.

La fenêtre de compactage automatique vaut par défaut 300 000 tokens dans la conversation et 250 000 pour les agents. Sur Haiku 5.5 elle vaut 130 000 : au-delà de 100 000 tokens, ce modèle coûte cinq fois plus cher. Une fenêtre plus courte choisie avec `/autocompact` est gardée, modèle par modèle. Une fenêtre plus longue peut retarder un résumé entre tickets liés. Elle laisse aussi davantage de contexte à relire aux tours suivants. Vérifie la valeur effective avec `claude-relais --dry-run` : `window` est celle de ton modèle actuel, `windows` donne les autres. Compare l’usage total à travail égal.

Les valeurs de `tune` s’appliquent au profil actif. Les réglages de `init` sur un projet les remplacent. Une variable Claude déjà exportée peut prévaloir dans la conversation. Contrôler `--dry-run`. Sans `--ttl` ni `--subagent-ttl`, les durées de cache choisies dans les réglages de Claude Code s’appliquent, avec `promptCacheTtl` et `subagentPromptCacheTtl` ou leurs variables dans `env`. Sans choix non plus, le cache de la conversation dure une heure. Celui de ses sous-agents dure cinq minutes, ou une heure si les derniers de ce dossier ont assez attendu des builds ou d’autres agents pour que ce soit moins cher : Relais compare les deux prix à l’ouverture, d’après la fin de leurs transcripts. Un sous-agent dont le fichier demande cinq minutes les garde. `--lead-window`, `--worker-window`, `--worker-output` et `--max-chars` ajustent les bornes. `default` à la place d’un nombre ou d’une durée rend le choix à Relais. Évaluer un changement à la fois. [Variables Claude Code](https://code.claude.com/docs/en/env-vars) et [référence CLI](https://code.claude.com/docs/en/cli-reference).

Le répertoire local est `$RELAIS_HOME`, ou `$XDG_STATE_HOME/claude-relais`, par défaut `~/.local/state/claude-relais`. Sous `profiles/NOM/` se trouvent `recipes/`, `projects.json`, `spaces.json`, `topics/`, `jobs/ID/` et `trees/PROJET/ID/`. Les dossiers de travail, diffs et journaux peuvent contenir du code confidentiel. Ne pas les versionner. Les worktrees persistent pour inspection après une livraison. Vérifier leur état et la présence de leurs commits avant toute suppression manuelle.

La sauvegarde SQLite crée un fichier privé neuf et vérifie son intégrité. Elle contient aussi les empreintes des accès. Elle ne contient pas les branches Git, fichiers de recette ni les secrets locaux en clair. Conserver les sauvegardes chiffrées et à accès restreint. Restaurer d’abord dans un `RELAIS_HOME` distinct, dans `profiles/local/store.sqlite`, sans importer d’ancien fichier WAL. Vérifier avec `status --global --all`. Garder les processus arrêtés pendant une restauration. Pour la migration depuis SQLite vers une équipe, suivre le [guide Cloudflare](cloudflare.fr.md).
