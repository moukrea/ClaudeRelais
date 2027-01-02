# Utiliser Claude Relais

[English](guide.md) · [Guide illustré](https://moukrea.github.io/ClaudeRelais/fr/) · [Installation](../README.fr.md#installation) · [Premier ticket](../README.fr.md#premier-ticket) · [Équipes](cloudflare.fr.md) · [Choix de conception](proposal.fr.md) · [Mesures](benchmarks/README.fr.md)

## 1. Ouvrir ton projet

[Installer Relais sous Linux](../README.fr.md#installation) et connecter Claude Code. Ouvrir un dépôt de confiance sur la branche de départ voulue, avec au moins un commit. Lancer

```sh
claude-relais
```

Cette commande ouvre une session interactive de Claude Code. Relais y ajoute les tickets, les contrôles et les alertes. Tu peux configurer le projet directement dans le chat.

> Configure ce projet comme boutique. Propose les contrôles à exécuter et limite chaque ticket à 2 $.

Vérifier le dossier, la branche, les contrôles et le budget avant de confirmer. Quand `node_modules` ou `vendor` y est installé avec son fichier de verrouillage, les contrôles peuvent s’en servir, et l’aperçu le dit. Il prévient aussi quand le programme d’un contrôle est hors de leur portée. Pour plusieurs dépôts, partir du [dossier parent](#lier-plusieurs-dépôts). Pour un projet partagé, se connecter d’abord au [magasin de l’équipe](cloudflare.fr.md).

À chaque ouverture, Relais retrouve le projet ou l’espace depuis le dossier courant. Demander « Ouvre le tableau de bord ». Choisir l’espace dans **Projets**. **À traiter** regroupe les décisions par sujet. **Consommation** compare les parcours et les reprises.

[Projets](screenshots/projects-fr.png) · [Consommation](screenshots/usage-fr.png) · [Tickets](https://moukrea.github.io/ClaudeRelais/fr/#tickets)

Le terminal et le tableau de bord suivent la langue du système, ou prennent l’anglais s’ils ne l’ont pas. `claude-relais --lang en`, ou `RELAIS_LANG=en`, en choisit une autre. Le thème suit aussi le système, ou reste sombre. Les réglages permettent de changer la langue, le thème ou la couleur d’accent, parmi huit.

### Rester sur un seul poste

C’est ainsi que Relais commence. Il ne faut ni compte Relais ni serveur, seulement Claude Code connecté. La première commande crée un profil nommé `local`, et tu en es l’administrateur.

**Ce qui est gardé, et où.** Tout est dans `~/.local/state/claude-relais`, que seul ton compte sur cet ordinateur peut lire. `RELAIS_HOME` choisit un autre dossier. Tes tickets et tes réglages sont dans son dossier `profiles/local/`.

| Fichier ou dossier               | Ce qu’il contient                                        |
| -------------------------------- | -------------------------------------------------------- |
| `store.sqlite`                   | Tes tickets, leur historique, les réponses et les images |
| `recipes/` et `defaults.json`    | Tes réglages : contrôles, budgets, livraison             |
| `projects.json` et `spaces.json` | L’emplacement de tes clones et de tes espaces            |
| `topics/`                        | Les notes de tes conversations                           |
| `jobs/` et `trees/`              | Les journaux et les worktrees de tes tickets             |
| `profile.json`                   | La clé qui ouvre ce magasin                              |

**Ce qui sort du poste.** Relais n’envoie tes tickets nulle part. Trois choses utilisent le réseau :

- Claude Code, pour ses propres requêtes.
- Ta forge Git, avec `--delivery github` ou `gitlab`, ou un `--merge` autre que `person`.
- GitHub, pour chercher une nouvelle version de Relais. Cela arrive avec `claude-relais update`, et toutes les heures tant que `claude-relais-app` est ouvert. « Rechercher les mises à jour » se désactive dans les réglages de cette fenêtre.

**Le tableau de bord ne s’ouvre que sur ce poste.** Demander « Ouvre le tableau de bord », ou lancer `claude-relais dashboard --open`. La commande affiche aussi l’adresse, `http://127.0.0.1:8788`, et un code à usage unique pour se connecter. Elle tourne jusqu’à Ctrl+C. La même page est refusée sous le nom `localhost`, et ni un téléphone ni un autre ordinateur ne peuvent l’atteindre. `--port 9000` choisit un autre port.

**Sauvegarder.** Relais peut continuer à tourner pendant ce temps.

```sh
claude-relais store backup ./relais.sqlite --profile local
```

La copie contient tes tickets et leur historique. Elle ne contient ni les réglages, ni les notes, ni les worktrees, ni tes branches Git. Relais vérifie la copie et n’écrase jamais un fichier existant. La garder privée : tes tickets s’y lisent en clair.

**Restaurer, ou changer d’ordinateur**

1. Finir les tickets en cours, ou les rendre avec `claude-relais release ID`. Leur travail inachevé n’est pas dans la copie.
2. Sur l’autre ordinateur, avant toute commande `claude-relais`, placer la copie sous le nom `~/.local/state/claude-relais/profiles/local/store.sqlite`.
3. Dans chaque clone, lier à nouveau le projet avec ses réglages : `claude-relais init --project boutique --check 'npm test'`.
4. Regarder le résultat avec `claude-relais status --global --all`.

Si Relais a déjà tourné sur cet ordinateur, la copie remplace les tickets qui s’y trouvent. Avant l’étape 2, retirer de ce dossier `profile.json` et tous les fichiers dont le nom commence par `store.sqlite`. Sinon, chaque commande répond « Session expirée ou révoquée ».

Pour garder aussi les réglages et les notes, arrêter Relais et copier plutôt tout le dossier `profiles/local`. Si les clones ne sont pas au même endroit sur l’autre ordinateur, les relier comme ci-dessous.

**Un clone a changé de place ?** Lancer `claude-relais init` dans son nouveau dossier. Relais le reconnaît à ses tickets, même sous un autre nom. Ils continuent dans les mêmes worktrees et les mêmes sessions, et les notes comme le [profil retenu](#lier-plusieurs-dépôts) suivent.

- Relais n’attend que les tickets en plein travail. Les laisser finir, ou les arrêter avec `claude-relais stop ID`.
- Nommer le projet si aucun de ses tickets n’a démarré, si le clone est nouveau ou si le dossier est un worktree lié (`git worktree add`) : `claude-relais init --project boutique`.
- Relais ne distingue pas un clone de sa copie. S’il y en a une, lier l’original avant elle. S’il manque une partie du travail dans un clone, `init` demande quel projet il contient.
- Un nouveau clone n’a pas le travail inachevé de l’ancien. Lier l’ancien, ou rendre d’abord ses tickets avec `claude-relais release ID`.
- Les conversations passées restent avec l’ancien dossier, comme dans Claude Code. Si un réglage nomme ce dossier, `init` dit dans quel fichier.

Pour le dossier d’un espace, lancer `claude-relais init --space Studio` à sa nouvelle place.

**Plus tard, un deuxième ordinateur ou d’autres personnes ?** Il faut un [magasin partagé](cloudflare.fr.md). Tes tickets locaux peuvent y être [copiés](cloudflare.fr.md#4-lier-les-clones-et-copier-le-magasin-local).

## 2. Travailler au quotidien

- [Un correctif, du message à la livraison](https://moukrea.github.io/ClaudeRelais/fr/#start) montre tout le chemin dans une seule conversation. [Quand un test échoue](https://moukrea.github.io/ClaudeRelais/fr/#in-chat) suit un contrôle rouge jusqu’à sa correction et ton accord.
- [Les autres parcours](https://moukrea.github.io/ClaudeRelais/fr/#demo) montrent [une faute de frappe](https://moukrea.github.io/ClaudeRelais/fr/#express), [un fichier sensible avec une seconde relecture](https://moukrea.github.io/ClaudeRelais/fr/#protected), [la question d’un agent](https://moukrea.github.io/ClaudeRelais/fr/#remote-reply), [un accord depuis le tableau de bord](https://moukrea.github.io/ClaudeRelais/fr/#review), [un ticket sans code](https://moukrea.github.io/ClaudeRelais/fr/#report-ticket), [deux projets liés](https://moukrea.github.io/ClaudeRelais/fr/#cross-project), [une liste qui avance sans toi](https://moukrea.github.io/ClaudeRelais/fr/#auto), [un ticket pour un collègue](https://moukrea.github.io/ClaudeRelais/fr/#team) et [une liste pour toute l’équipe](https://moukrea.github.io/ClaudeRelais/fr/#list).
- [Comparer les coûts](https://moukrea.github.io/ClaudeRelais/fr/#savings) montre chaque usage avec et sans Relais. [Les mesures](benchmarks/README.fr.md) disent comment ils ont été relevés.

Un parcours se joue une fois tout seul et attend tant que le pointeur reste dessus. **Suivant** et **Précédent**, les repères entre les deux ou les flèches ← et → avancent d’une étape à la fois. Il ne part pas seul si le système demande moins d’animations. Sans JavaScript, les étapes se lisent comme une liste. Tu peux aussi [comparer deux copies de travail](https://moukrea.github.io/ClaudeRelais/fr/#checkout), [voir où une question te parvient](https://moukrea.github.io/ClaudeRelais/fr/#question-routes) et [préparer le test commun](https://moukrea.github.io/ClaudeRelais/fr/#joint-check).

Depuis l’espace

```sh
cd ~/Code/Studio
claude-relais
```

> Qu’est-ce qui attend une décision dans mes projets ? Ne lance rien.

Depuis un projet ou un sous-dossier

```sh
cd ~/Code/Studio/boutique/src
claude-relais
```

> Corrige le calcul dans src/prix.js pour conserver un prix de zéro. Si le prix manque, renvoie null. Vérifie avec les tests existants sans les modifier.

**Un changement demandé dans le chat est fait par cette même conversation**, dans une copie séparée du projet. Elle te montre ensuite le changement, ses contrôles et son commit, et tu donnes ton accord. Aucun autre agent ne démarre. [Voir comment cela se passe](#suivre-un-changement-dans-la-conversation).

Une autre session Claude fait le travail dans trois cas :

- tu demandes de le laisser tourner en arrière-plan, ou avec un autre modèle
- tu [lances des tickets](#plusieurs-tickets)
- le projet [avance seul](#6-laisser-un-projet-avancer-seul)

Cette session a le budget de son ticket. La conversation se paie en plus.

**C’est toi qui décides du départ.** Relais distingue une question, un brouillon et une demande de travail. Il ne lance rien quand ton message le refuse, et rien du tout depuis une conversation ouverte avec `--no-delegate`. Un message lance un seul travail, pendant sa réponse ou dans les 15 minutes. Les autres restent en brouillon, ou rejoignent la liste si le projet démarre ses tickets seul. Pour des projets indépendants, Relais peut proposer deux ou trois travaux côte à côte. Tu confirmes leur budget total.

**Aucun numéro de ticket à retenir.** Un simple « oui, vas-y » lance ce que la réponse précédente proposait, si son brouillon n’a pas changé depuis. « Oui, je confirme » aussi et, pour trois tickets, « Oui pour les trois ». Une réponse qui ne tranche pas ne lance rien, et Claude dit pourquoi. Après un simple merci, un « oui » suffit encore. Si tu n’en veux qu’une partie, Claude te la propose d’abord. Dire « Lance-le » pour un brouillon que tu viens de voir, ou nommer son sujet : « Retrouve la correction du prix et reprends-la ».

Pour le travail, la consommation ou le tableau de bord, demander directement à Relais. Par exemple, « Garde une note de reprise sur le panier » puis, dans une nouvelle conversation, « Reprends le panier avec la note et les tickets ». Pour une question au précédent implémenteur, Relais propose une consultation séparée avec son propre budget.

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
| Lire Relais dans une autre langue                                    | `claude-relais --lang en`        |
| Ouvrir le guide illustré                                             | `claude-relais guide --open`     |

Le mode normal charge les outils Relais, son plugin et le MCP explicitement configuré dans la recette. Il limite les plugins utilisateur désactivables à la liste à conserver. Le journal garde par défaut les empreintes des messages et leurs métadonnées. Ton dernier message reste sur ce poste jusqu’au suivant, pour qu’une correction arrive mot pour mot à l’agent. Une réponse qui te propose un travail y reste de même. Un ticket local ouvert par la conversation garde les mots qui l’ont demandé. Claude Code gère indépendamment ses propres transcripts.

**Les outils directs peuvent modifier le dossier courant**, y compris avec `--no-delegate`. Quand la conversation commence à y modifier les fichiers d’un projet sans ticket, Relais lui rappelle une fois par message d’en ouvrir un. Elle peut refaire la modification si c’est ce que tu as demandé. Seul un ticket a un worktree séparé et des contrôles de livraison. Sur un poste dédié ayant accepté le contournement, `--dangerously-skip-permissions` s’applique à toutes les sessions Relais. `claude-relais setup --standard` rétablit les permissions normales pour les lancements suivants sur ce poste. Les commandes de preuve ont un réglage d’isolation distinct.

### Ce que peut faire un agent

Un agent qui réalise, relit, planifie ou répond à une consultation est une session Claude Code ordinaire, ouverte dans le worktree du ticket. Elle dispose du shell, des skills, des règles du projet (`CLAUDE.md`, `AGENTS.md`, `.claude/`) et de la mémoire du dépôt. Elle charge les mêmes plugins et serveurs MCP que l’orchestrateur : ceux de `--plugins` et de `--mcp`. Relais lui donne le ticket et le dossier de travail. Il ne remplace pas le harnais de Claude Code.

Une nouvelle session paie d’abord la description de ses outils. Elle démarre donc sans ceux qu’un ticket n’utilise pas : `Artifact`, `AskUserQuestion`, `ListAgents`, `ReportFindings`, `ScheduleWakeup` et `Workflow`. `Artifact` représente à lui seul une grande partie de cette description. Un ticket qui parle d’un artifact retrouve cet outil. `--tools Artifact` le garde pour tout un projet, `--tools '*'` les garde tous. Un relecteur reçoit les outils de lecture et le shell, sans les skills.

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

Un worktree vit sous l’état de Relais, hors de tes dossiers. Un `CLAUDE.md` rangé dans un dossier au-dessus du dépôt n’y est donc pas lu. Nommer ce fichier avec `--instructions` : chaque agent reçoit son texte avec son rôle, et le fichier est relu à chaque session. Un fichier absent ou trop long arrête le lancement avant la prise du ticket.

Quatre garde-fous subsistent en mode ouvert, parce qu’ils tiennent le contrat du ticket :

- la livraison appartient à Relais : `git push`, la création et la fusion d’une demande sont refusés à l’agent ;
- le travail se fait dans le worktree du ticket : une édition du checkout principal est refusée ;
- un rôle de relecture, de plan ou de consultation ne modifie pas le worktree ;
- un test gelé par l’étape rouge, ou tous les tests si le ticket l’exige, restent intacts.

Ces refus sont des rappels pour l’agent, pas un bac à sable : une session ouverte a un shell. Le lanceur revérifie ensuite ce qui compte, sur le commit exact : tests gelés et fichiers sensibles. Le périmètre dit où le changement est attendu. Sur le parcours guidé, un changement en dehors envoie la livraison en relecture. Sur un poste qui n’est pas dédié, Claude Code demande ses permissions habituelles dans le terminal de l’agent. Pour un dépôt jamais ouvert dans Claude Code, la première session pose aussi la question de confiance du dossier : y répondre une fois dans ce terminal.

**Ce que l’agent lit.** Par défaut, un agent reçoit le ticket comme tu l’aurais tapé : le titre, les critères, les fichiers attendus, ce qui a été dit sur le ticket, et les messages de fin de trois tickets au plus, livrés avant lui sur le même sujet. Relais ajoute quelques règles. L’agent reste sur sa branche et ne pousse rien. Il ne joue que les tests dont il a besoin, car Relais joue ensuite toute la suite. Il suit l’effet de son changement jusqu’à l’utilisateur, attend la fin de ses tests et arrête ses serveurs. Relais lui dit aussi comment te poser une question et comment conclure. Pas de plan, pas de test à écrire d’abord, pas de format de réponse, pas d’outil en plus. Son dernier message devient le résumé de la livraison, et ce que lira le ticket suivant du sujet.

**Ce qui tourne sans modèle.** Une fois la session finie, Relais commite le travail, joue les contrôles et lit un échec avant d’appeler qui que ce soit. Un test qui échouait déjà sur la base, ou qui passe deux fois quand son fichier est rejoué seul, est noté sur le ticket et n’arrête rien. Seul un échec nouveau revient à l’agent, dans la même session. Pour comparer, il faut un lanceur de tests qui affiche le nom de chaque test en échec et finit sur leur nombre, comme Node, Jest, Vitest, Playwright, pytest, unittest et cargo.

Une suite qui s’arrête avant ce nombre, tuée ou bloquée, ne dit rien de sûr sur le travail. Relais la rejoue une fois, puis rejoue les fichiers des échecs affichés. Si aucun nouvel échec n’est confirmé, il n’y a pas encore de réponse, et aucun agent n’est appelé.

**Un contrôle sans réponse** est rejoué plus tard, sans modèle. Le ticket reste en cours pendant ce temps, et laisse sa place sur la machine aux autres.

| Ce qui s’est passé                                                          | Quand il est rejoué                                                            |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| La commande finit avec le code 75 : « pas maintenant, redemande plus tard » | Après 5, 10, 20 et 40 minutes, puis toutes les heures, pendant environ un jour |
| Elle a atteint `--timeout`, ou a été coupée sans nouvel échec confirmé      | Deux fois : après 5 minutes, puis après 10                                     |

Avant chaque nouvel essai, Relais retire du worktree ce que le contrôle y a laissé, sauf les fichiers que Git ignore : rien de cela n’entre dans la livraison. Quand tu remets un travail fait à la main, il nomme ces fichiers et te laisse les retirer.

Le code 75 sert à un contrôle à qui il manque quelque chose pour un moment, comme une base de test : mettre `tools/base-prete || exit 75` au début de son script. Une commande de fusion et un déploiement peuvent aussi finir ainsi. La liste dit quand vient le prochain essai. Après le dernier, le ticket s’arrête et t’attend, avec la dernière ligne et le chemin du journal, et `claude-relais recheck ID` rejoue les contrôles. Cette commande n’attend pas : elle dit tout de suite qu’il n’y a toujours pas de réponse, et une conversation aussi. Si le service avait démarré le ticket, il rejoue ensuite les contrôles de lui-même. Sinon, c’est à toi de redemander.

**Qui relit.** Le lanceur décide d’après le changement lui-même : un second agent le relit s’il touche un chemin sensible, ou si un agent a modifié plus de 400 lignes de code. Les tests, la documentation, les fichiers de verrou et ceux marqués `linguist-generated` ne comptent pas, et le relecteur ne reçoit que le nom des fichiers générés, sauf s’ils sont sensibles. Ce que la conversation a écrit elle-même t’est montré avant ton accord, quelle que soit sa longueur : une seconde lecture coûte autant qu’un petit ticket, et Claude Code seul n’en fait aucune. `--review-lines 400` fait aussi relire ces changements, et `--review-lines default` revient au réglage d’origine. Là où les contrôles valident seuls, personne ne verrait le changement : les 400 lignes y valent pour tous, et un changement sensible est relu même avec `--review never`. Une livraison relue attend ensuite ton accord, sauf si le projet [laisse ses contrôles valider](#qui-valide-et-qui-fusionne). Quand tu corriges un changement fait dans la conversation et que ses fichiers sensibles restent les mêmes, la relecture qu’ils ont eue est gardée, avec le commit sur lequel elle a été donnée.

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

Un ticket long, au-delà de 9 000 caractères, passe par un fichier que l’agent lit lui-même : Claude Code tronque à 10 000 caractères ce qu’un hook lui fournit. Les six dernières entrées du fil sont citées, 500 caractères chacune, et le fichier du fil entier est nommé. Une session qui reprend reçoit ta réponse et les notes ajoutées depuis sa dernière lecture du ticket, rien d’autre.

Sur le parcours guidé, une réponse est lue là où la session l’a écrite dans son dernier message. Une session qui finit sans elle se la voit redemander une fois, dans la même conversation. Un plan ou une relecture de plus de 1 600 caractères, ou un résumé de plus de 2 000, est coupé avec une note finale qui le dit. Rien de cela n’arrête un ticket dont le travail est fait.

### Travailler dans le terminal d’un agent

Avec la vue enrichie de Jaunt activée, l’ouvrir sur l’orchestrateur ou sur un agent en cours de travail comme avec `claude`. Partir d’un nouvel onglet de terminal. Une session déjà ouverte garde la version avec laquelle elle a démarré jusqu’à sa fermeture. Aucune option à ajouter.

Lancer `claude-relais` directement dans un onglet Jaunt. Un travail délégué ouvre son propre onglet Claude Code, avec le numéro du ticket et le rôle dans le titre. Un changement que la conversation fait elle-même n’en ouvre aucun. Pour parler à l’agent lui-même, aller dans son onglet pendant qu’il travaille et y écrire la correction. Ces échanges utilisent le budget du même travail.

Hors Jaunt, Relais crée des sessions interactives sur un serveur tmux distinct. Dire « Ouvre la session de l’agent ». Relais ouvre un terminal graphique si possible ou affiche la commande exacte. `tmux -L claude-relais list-sessions` liste les agents actifs. Se détacher avec **Ctrl+B**, puis **D**. Fermer le terminal d’un agent interrompt le travail. L’agent quitte quand il a fini ou qu’il pose une question bloquante. Répondre au ticket dans [Questions](#5-répondre-valider-et-livrer).

**Les agents qu’aucune conversation n’ouvre** peuvent avoir eux aussi des onglets Jaunt : ceux du [service](#6-laisser-un-projet-avancer-seul), et ceux que tu lances à la main hors de Jaunt. Sur le poste où ils travaillent, avec jaunt 0.48.21 ou plus récent, lancer :

```sh
claude-relais service tabs
```

Jaunt demande alors deux choses sur tes appareils : si Claude Relais peut se relier à lui, puis s’il peut ouvrir ses propres onglets. Faire toujours confiance à la seconde, sinon Jaunt redemande à chaque onglet. Dès lors, chaque agent s’ouvre dans un onglet nommé `Relais · titre du ticket · rôle`, et l’onglet part à la fin du travail. Si tu fermes cet onglet, l’agent continue en arrière-plan. Chaque fois que Jaunt ne donne pas d’onglet, parce qu’il ne tourne pas ou qu’il en a trop, l’agent s’ouvre dans tmux comme avant. Si Jaunt lui-même s’arrête, ses agents reprennent dans tmux là où ils en étaient. `service status` dit où on en est, et `service tabs off` annule tout.

- **Permissions normales.** Claude Code conserve ses demandes d’autorisation. L’alerte et la ligne d’état indiquent l’outil et le terminal. Lire la demande dans le terminal de l’agent, puis l’accepter ou la refuser à cet endroit. Un silence n’autorise jamais rien.
- **Poste dédié.** Le contournement s’applique à toutes les sessions Relais. Jaunt contrôle toujours qui peut ouvrir un onglet. Depuis une conversation, un refus suspend le lancement. Corriger ce droit dans Jaunt ou démarrer une nouvelle session dans un terminal classique.
- **Choix du terminal.** Il est automatique. `RELAIS_TERMINAL=tmux` impose tmux. `RELAIS_TERMINAL=jaunt` exige une conversation Jaunt active. Garder tmux disponible pour une reprise après fermeture de la session Jaunt d’origine, et pour les fois où Jaunt ne donne pas d’onglet.

### Ce que couvre le budget

Tous les rôles sont interactifs. La [référence de Claude Code](https://code.claude.com/docs/en/cli-reference) réserve ses limites intégrées de coût et de tours au mode d’impression. Relais suit les requêtes du journal local et le coût cumulé transmis par Claude Code. Après une reprise, il ne compte que les nouvelles requêtes. Il suspend la suite si le coût final manque. Une réponse ou un appel d’outil en cours peut dépasser le seuil. Le budget d’un ticket n’est pas un plafond de facturation garanti.

Le budget couvre ce que des sessions d’agent font sur un ticket. Un changement que la conversation fait elle-même compte dans la conversation. Une consultation en lecture seule que tu confirmes est comptée à part, elle aussi. Les montants en dollars sont des équivalents API. Ils ne prédisent pas ton quota d’abonnement. Si le client s’est arrêté sans raison visible, regarder `claude-relais runs ID` et `claude-relais usage --relais`.

### Retrouver un sujet long

```sh
claude-relais topics
claude-relais topics interface
claude-relais --name interface -c --dry-run
claude-relais topics interface --save "Le format UTC est validé. Voir src/date.js. Reste à tester le passage à l’heure d’été."
claude-relais --name interface --fresh
```

Seule la dernière commande démarre Claude. Pour ne pas laisser le texte dans l’historique du shell, utiliser `claude-relais topics interface --stdin < note.txt`. Chaque profil, racine de projet ou d’espace et sujet a sa propre note. Chaque enregistrement remplace la note précédente. La garder sous 3 800 caractères et 60 lignes. Y noter les décisions, les fichiers, les numéros de tickets et ce qui reste à faire. Ne pas y copier de secrets.

La reprise est proposée sous 100 000 tokens, ou tant qu’un cache chaud paraît probable. Le cache réel dépend du fournisseur. Pour un long transcript froid, choisir `--fresh` avec une note, ou `--resume-explicit` pour tout le contexte. `-c --dry-run` affiche `hasNote` et `needsChoice`. Un transcript manquant arrête la reprise. Avec un contexte froid et sans note, la question posée propose de garder toute la conversation. `--name interface --from-session UUID` choisit une ancienne conversation précise, avec son coût entier. Une note ou un identifiant de session ne transporte pas le transcript entre postes.

`/clear`, `/resume` et `/branch` ouvrent une autre session dans la même fenêtre. Relais t’y suit : ses outils lisent ce que tu y écris, et `claude-relais -c` reprend celle-là la fois suivante. Une modification présentée avant le changement doit l’être à nouveau avant que tu la valides.

## 3. Déclarer le projet et sa preuve

Pour une configuration guidée, lancer `claude-relais` dans le dépôt ou son dossier parent. Demander « Configure boutique et api dans Studio avec 2 $ par ticket ». Tu peux préciser des contrôles différents pour chaque projet. Vérifier chaque dossier, branche, profil et commande proposés. Sur un magasin partagé, un administrateur peut créer les projets manquants. Répondre **Je confirme ce dossier** dans les cinq minutes, puis demander à Relais de vérifier la base. Tu peux commencer à travailler dans la même conversation.

La configuration guidée utilise le bac à sable Linux et exige un accord de livraison. Chaque aperçu peut couvrir douze dépôts enfants directs, sans les worktrees secondaires ni les liens symboliques. Les contrôles déjà configurés sont gardés. Les commandes ci-dessous marchent aussi hors ligne sur un profil local. Elles servent à modifier une recette déjà définie ou à lier une autre arborescence.

Partir d’un dépôt de confiance avec au moins un commit, sur la branche de base voulue. Cet exemple suppose un petit projet Node sans dépendance externe. Le remplacer par des commandes qui marchent sur une copie neuve, hors ligne.

```sh
claude-relais init --project catalogue --name Catalogue --space Produit \
  --check 'node --test tests/*.test.js' \
  --regression 'node --test' \
  --sensitive 'src/auth,infra,migrations' \
  --budget 2 --timeout 120
claude-relais doctor
claude-relais projects
claude-relais verify
```

`verify` crée une copie détachée de la base d’intégration courante. Il y joue la préparation et les contrôles sans appeler de modèle, une seule fois pour deux commandes identiques. Il retire ensuite la copie et garde les journaux sur le poste. Corriger une base en échec avant de payer un lancement.

Un projet a besoin d’un contrôle avant qu’un agent puisse le modifier. Sans contrôle, seuls les [tickets `report`](#un-changement-plus-important) démarrent.

L’identifiant en minuscules désigne le projet partagé. Le chemin, les commandes et la branche de base restent sur ce poste. Le premier `init` retient la branche courante. Le répéter ne change que les réglages donnés, par exemple `init --project catalogue --base main`. Sur un magasin partagé, un administrateur crée le projet. Chaque membre utilise ensuite le même `--project` dans son clone.

### Lier plusieurs dépôts

Déclarer un dossier parent hors de Git. Quand ses dépôts utilisent les mêmes commandes, y prévisualiser puis appliquer la découverte.

```sh
cd ~/Code/Studio
claude-relais init --space Studio
claude-relais init --discover
# Vérifier les chemins, les identifiants et les commandes avant d’appliquer.
claude-relais init --discover --apply --check 'node --test' --regression 'node --test'
claude-relais where
claude-relais space list
```

La découverte regarde les enfants directs et ignore les worktrees secondaires. Un clone qui est peut-être celui d’un projet déplacé est laissé de côté, avec sa question. Pour des commandes différentes ou des dépôts plus profonds, lancer `init` dans chaque clone. Un nouveau projet hérite de l’espace déclaré le plus proche. Un projet partagé existant garde les espaces du magasin. Un administrateur peut remplacer la liste avec `admin update-project catalogue --space Produit,Studio`.

La racine la plus proche l’emporte. Une conversation de projet te suit dans les sous-dossiers. Une conversation d’espace voit les projets accessibles de cet espace liés sous son dossier, sans les espaces imbriqués. Un dossier parent que tu n’as pas déclaré marche aussi quand les projets placés juste dessous ont exactement un espace en commun. Sinon, le déclarer. Prévisualiser le retrait d’une racine locale avec `space detach Studio`, puis lancer `space detach Studio --apply`. Les projets et les tickets sont conservés.

**Retenir un profil par dossier.** Dans un projet lié ou un espace déclaré, demander « Retiens ce profil pour ce dossier ». Vérifier le chemin, le profil actif et la destination. Répondre **Je confirme ce profil** dans les cinq minutes. Pour revenir en arrière, demander d’oublier ce choix. Ces choix sont rangés dans `$RELAIS_HOME/folder-profiles` sur ce poste. Ils ne voyagent pas avec le dépôt et ne changent pas les sessions ouvertes.

Au terminal, utiliser `claude-relais profile pin equipe` à la racine liée exacte, et `claude-relais profile unpin` au même endroit pour revenir en arrière. `--profile NOM` passe avant `RELAIS_PROFILE`, puis viennent la racine retenue la plus proche et le profil par défaut du poste (`profile use NOM`). Un profil retenu mais déconnecté demande une nouvelle connexion ou un retrait explicite. `profiles` indique le profil actif, le profil par défaut et la racine retenue. [Voir les exemples](https://moukrea.github.io/ClaudeRelais/fr/#storage).

`status`, `inbox`, `stats`, `triage` et `dashboard --open` filtrent sur le projet ou l’espace. Ajouter `--global` pour tout le profil, ou `--project catalogue` pour un projet précis. Les filtres se changent dans le tableau de bord. Pour un lancement sans numéro de ticket depuis un espace, préciser le projet.

`status` a d’autres filtres, qui se combinent.

| Filtre                   | Ce qu’il montre                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `--mine`                 | Tes tickets                                                                           |
| `--ready`                | Les tickets lancés qui pourraient démarrer maintenant                                 |
| `--q "prix zéro"`        | Les tickets avec tous ces mots dans leur numéro, titre, critères, référence ou sujet  |
| `--topic Recherche`      | Un seul sujet                                                                         |
| `--state waiting,paused` | Ces états seulement. `--all` montre aussi ce qui est livré ou retiré                  |
| `--risk high`            | Les tickets sensibles                                                                 |
| `--route here`           | Les tickets faits par une conversation. `delegated` et `express` sont les deux autres |
| `--order priority`       | Les plus urgents d’abord                                                              |
| `--limit 20 --offset 20` | Les 20 tickets suivants. Une page en montre 40 par défaut, et 100 au plus             |

Une session de projet suit ses propres tickets. Une session d’espace peut suivre tous les projets accessibles liés ici. Demander « Suis aussi le sujet Exports » pour recevoir ses nouvelles dans ce chat. Au terminal, utiliser `--name Exports` pour une conversation et `--topic Exports` pour un ticket. Les alertes à l’écran et les résumés envoyés au modèle sont indépendants.

| Option de `init`         | Effet                                                                                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--check`                | Commande rapide. `{tests}` y désigne les fichiers de test que le changement touche, sans les données ni les pages qu’ils lisent : `node --test {tests}`                                                                               |
| `--regression`           | Contrôle complet, obligatoire pour les chantiers, une livraison automatique et un `--check` avec `{tests}`                                                                                                                            |
| `--prepare`              | Préparation hors ligne. Ne modifier aucun fichier suivi et ne créer aucun fichier non ignoré                                                                                                                                          |
| `--test-paths`           | Dossiers de tests supplémentaires, en plus des conventions usuelles. Un motif désigne aussi des tests qui ressemblent à des données : `*_test.yaml`                                                                                   |
| `--sensitive`            | Chemins toujours relus, puis validés par toi, séparés par des virgules. Un dossier vaut pour tout ce qu’il contient, et les motifs marchent : `src/**/auth`, `*.sql`. La CI, l’infrastructure, `auth` et les dépendances le sont déjà |
| `--budget` et `--turns`  | Budget cumulé du ticket en équivalent API, en USD, et seuil de requêtes par session d’agent. Par défaut, 12 $ et 300 : c’est le budget qui retient un long ticket. Commencer plus bas                                                 |
| `--timeout`              | Secondes permises à chaque contrôle. 600 par défaut, 7 200 au plus                                                                                                                                                                    |
| `--max-decisions`        | Décisions en attente pour ton compte avant que ce projet suspende les nouveaux départs. 5 par défaut                                                                                                                                  |
| `--review-all`           | Exiger un accord humain de livraison, ce qui est le réglage par défaut                                                                                                                                                                |
| `--auto-land`            | Intégrer les changements à faible risque sur la branche locale sans ton accord. Demande `--regression` et `--sensitive`. [Comparaison avec `--approval checks`](#qui-valide-et-qui-fusionne)                                          |
| `--delivery integration` | Par défaut. Branche locale d’intégration. `github` ou `gitlab` ouvre une demande une fois ton accord donné                                                                                                                            |
| `--no-patch` / `--patch` | Désactiver ou activer l’essai express en une requête                                                                                                                                                                                  |
| `--sandbox`              | Jouer les contrôles avec Bubblewrap dans `/work`, sans réseau ni dossier personnel. `localhost` s’y résout, pour un test qui lance son propre serveur                                                                                 |
| `--trusted --accept`     | Jouer la recette hors du bac à sable. À réserver au code que tu maîtrises                                                                                                                                                             |

Les options qui laissent un projet avancer sans toi sont au [chapitre 6](#6-laisser-un-projet-avancer-seul).

**Une suite longue.** Donner la suite à `--regression` et viser les tests touchés avec `--check`. L’agent apprend un premier échec en quelques secondes, quand son cache est encore chaud, et la suite ne part qu’une fois ces tests verts.

```sh
claude-relais init --project catalogue \
  --check 'node --test {tests}' --regression 'node --test'
```

Quand la suite échoue dans huit fichiers ou moins, Relais ne rejoue que ces fichiers : deux fois seuls, puis une fois sur la base. Avec plus de fichiers, ou sans `{tests}` dans `--check`, toute la commande tourne une fois sur la base. Seul un échec que la base n’a pas revient à l’agent.

**Une session qui ne répond plus.** Un agent peut travailler des heures : seuls son budget et `--turns` le bornent, et douze heures dans tous les cas. Après une demi-heure sans signe, ou trois fois `--timeout` si c’est plus long, Relais arrête la session et la reprend une fois là où elle en était. Si elle se bloque encore, le ticket attend `go ID`.

**Une commande longue de l’agent.** Un cache de cinq minutes expirerait pendant ce temps, et toute la conversation serait réécrite. Au bout de 3 min 45, la commande continue en arrière-plan. Tant qu’elle tourne, un tour d’un mot toutes les 3 min 45 garde le cache, huit fois au plus. Un serveur oublié ne retient pas le résultat : au bout d’une demi-heure, Relais prend le dernier message comme réponse. Le ticket montre combien de ces tours il a fallu. Il n’y en a aucun tant qu’un ticket attend une personne.

### Dépendances locales en lecture seule

Un worktree neuf ne contient pas les dépendances ignorées par Git. Bubblewrap ne donne pas accès au cache npm personnel. Installer d’abord les dépendances dans le checkout principal, puis choisir les dossiers de confiance.

```sh
claude-relais init --project catalogue --deps node_modules \
  --check 'npm test' --regression 'npm test'
claude-relais verify
```

Sous Linux, `--deps node_modules`, `--deps vendor` pour Composer ou `--deps node_modules,vendor` montent des dossiers ignorés de la racine, pour la préparation et les contrôles dans le bac à sable seulement. Ces dossiers ne peuvent pas être des liens symboliques. Le montage ne peut pas masquer un contenu du worktree : celui qui fait le travail est prévenu qu’il doit retirer ce qu’il y a installé. Versionner les manifestes et au moins un fichier de verrouillage. Les deux copies doivent demander les mêmes paquets. Dans `package.json`, un nouveau script ou une nouvelle version du projet ne compte pas. Pour une autre dépendance, le contrôle s’arrête jusqu’à ce que le dossier du projet l’ait aussi, ou que `init --no-deps` retire les montages. Quand un contrôle ne trouve pas son programme dans le bac à sable, l’erreur dit si ces montages ou une installation pour toute la machine le lui donneraient.

Les scripts peuvent lire le contenu monté. N’y garder aucun secret. Relais ne vérifie pas que les paquets installés correspondent à leur verrou, ni le manifeste de chaque sous-projet. Adapter les commandes de monorepo, les environnements d’exécution et les caches qui écrivent dans `node_modules`. Pour un travail qui demande des identifiants de production, préférer une session pilotée avec les permissions normales.

## 4. Choisir le parcours

### Suivre un changement dans la conversation

> Corrige le calcul du prix ici. Ajoute un test pour zéro et montre-moi le résultat.

C’est ce qui se passe par défaut quand tu demandes un changement. La conversation fait le travail elle-même, sur un seul ticket, avec les contrôles du projet (`route=here`, `proof=command`). Relais réserve le ticket et prépare une copie de travail Git isolée, le _worktree_. La conversation y modifie les fichiers, et son shell reste dans ce dossier. Elle peut réutiliser ce qu’elle a déjà lu. Tu n’as à nommer ni parcours, ni modèle, ni effort.

**Comment le ticket s’ouvre.** Sur un profil local, dans le dossier d’un seul projet, aucun appel d’outil n’est nécessaire. Relais annonce sous ton message l’emplacement du futur worktree, et la première commande qui le nomme crée le ticket et le dossier avant de s’exécuter. Tes mots servent de critères. Si ton message répond à une proposition, elle est jointe. En mode plan, le ticket s’ouvre une fois le plan accepté.

**Comment le commit est nommé.** Le titre donné avec cette commande le nomme. Sans ce titre, ou pour une correction, la réponse finit par une ligne « Commit : … ». Si tu demandes un autre titre, seul le nom du commit change : ses contrôles ne sont pas relancés.

**Dans les autres cas**, la conversation écrit le ticket avec l’outil `draft` :

- ton message nomme un modèle, un agent, une relecture ou plusieurs tickets
- le ticket va sur le service partagé, où d’autres personnes le lisent
- le projet est guidé ou scellé, n’a pas de contrôle, ou utilise `{external}` dans les noms de ses commits et de ses branches
- la conversation a été lancée avec `--full`, ou dans un dossier qui contient plusieurs projets

Quand la conversation termine sa réponse, Relais lance les contrôles du projet sur cette copie. En cas d’échec, il lui rend la sortie et le même dossier pour corriger. Une fois les contrôles réussis, Relais enregistre le commit, organise la revue éventuelle et affiche sous la réponse le diff, les contrôles, le commit et la destination. Cette étape ne demande aucune requête de plus au modèle. Une revue peut ouvrir une session payante. Les requêtes de la conversation comptent dans son propre usage, en dehors du budget d’exécution du ticket.

Une question dans le dernier paragraphe d’une réponse attend la tienne avant tout contrôle et tout commit. Si la modification a laissé un travail en arrière-plan, la conversation décide une fois s’il faut l’attendre. La touche Échap arrête les contrôles et le travail reprend dans la même copie. Des changements pas encore livrés le sont à la fin d’une réponse suivante. Une modification longue affiche le lien de sa revue complète à la place du diff. Un message envoyé avant l’affichage du changement n’approuve rien. Dire « ne commit pas », et aucun ticket ne s’ouvre : la modification se fait dans le dossier du projet. Dit pendant un ticket, le changement reste dans sa copie jusqu’à ce que tu demandes le commit. Quand les contrôles d’un projet valent accord, l’étape reste explicite : la conversation appelle `manage finish`, car terminer revient alors à intégrer.

**Quand une autre session fait le travail.** Demander un travail en arrière-plan pour laisser tourner une tâche. Relais démarre une session Claude séparée dans son propre worktree, avec le budget du ticket. Il peut aussi le faire pour un autre modèle, une enquête indépendante ou une suite d’étapes. Pour l’effort seul, utiliser `/effort` dans la conversation.

Pour plusieurs parties d’un même travail à mener en parallèle, le demander simplement. La conversation ouvre un seul ticket et confie les parties aux sous-agents de Claude Code. Leurs copies partent de celle du ticket et contiennent donc ce que Relais a déjà livré. Tu reçois une seule modification, avec un seul contrôle et une seule approbation.

### Petite modification indépendante

```sh
claude-relais quick "Conserver le zéro" --scope src/valeur.js \
  --criteria "Retourner 0 quand la valeur est 0 et null si elle est absente" \
  --budget 0.50 --dry-run
```

L’aperçu ne crée ni ticket ni worktree. Retirer `--dry-run` pour lancer, ou utiliser `--no-run` pour garder un brouillon. Donner des chemins exacts. Sans `--criteria`, le titre sert de critère.

**Réutiliser une correction du chat.** Sur un poste dédié, une demande courte qui désigne un seul fichier source peut joindre ce fichier à la conversation. Utiliser `boutique/src/prix.js` à la racine de l’espace ou `src/prix.js` dans le projet. Le fichier doit être suivi, propre, identique à la base du ticket, hors des chemins sensibles et des tests, et faire au plus 1 800 octets. Un nom ambigu, des identifiants probables, un ticket ouvert avec le même périmètre ou des consignes `CLAUDE.md` ou `AGENTS.md` écartent ce raccourci. Aucun filtre ne repère tous les secrets. `init --no-patch` désactive les deux raccourcis. Le mode standard désactive l’ajout automatique de fichiers.

La modification proposée reste hors du service de tickets. Relais vérifie à nouveau le commit et l’extrait d’origine dans le worktree et lance les contrôles du projet. Si la base a changé ou si un contrôle échoue, le même ticket peut mobiliser le budget restant pour un correctif séparé ou les outils. Les tokens de la conversation restent comptés.

Le chemin à une requête reçoit jusqu’à cinq fichiers courts suivis et leurs conventions. Chaque remplacement doit correspondre exactement une fois. Si le contexte ou la réponse ne convient pas, l’implémenteur avec outils peut reprendre le même ticket avec son budget restant et ses contrôles. `--proof tests` passe directement par les outils pour écrire un test en échec.

### Un changement plus important

Au terminal, `ticket` écrit la demande et `go` démarre un agent dessus, dans une session à part.

```sh
claude-relais ticket "Filtrer les résultats" \
  --criteria "Une recherche vide conserve la liste et les accents sont ignorés" \
  --scope src/recherche.js --scope tests/recherche.test.js \
  --proof tests --topic Recherche --priority 1
claude-relais go ID --dry-run
claude-relais go ID --budget 2
```

Remplacer `ID` par le numéro `R-…` renvoyé. Ajouter `--start` à la création pour un lancement immédiat. `--background` rend la main et affiche l’emplacement du journal. `--scope src/fichier.js:80-120` désigne un extrait. Il ne crée pas de restriction Git ligne par ligne. Il est facultatif : sans lui, l’agent trouve l’endroit lui-même.

`--proof` dit ce qui doit prouver le travail :

- `command` est la valeur par défaut : la commande `--check` du projet passe. `regression` demande sa commande `--regression`.
- `report` sert au travail dont le résultat est un texte : une analyse, une enquête, une comparaison, une décision à préparer. La session travaille comme d’habitude et ne modifie aucun fichier. Son rapport, jusqu’à 12 000 caractères, se lit dans le chat, dans le tableau de bord ou dans le fichier local que Relais indique. Ton accord clôt le ticket : rien n’est commité, contrôlé ni livré, et le projet n’a besoin d’aucune commande de contrôle. Une session qui a modifié un fichier est refusée : ouvrir un ticket avec contrôles pour ce changement.
- `tests` exige un test en échec avant la correction. Les fichiers concernés sont figés pour la suite. Ce choix suit le parcours guidé et coûte plus cher. Sans lui, un agent écrit quand même les tests que le changement demande.
- `visual` conserve la preuve automatisée disponible et exige un constat humain.

D’autres options d’un ticket :

- `--risk high` demande une relecture indépendante et une validation du commit, et celle d’un plan sur le parcours guidé.
- `--depends ID1,ID2` attend les livraisons. Sur un même projet, une intégration locale doit être disponible sur ce poste. `--external` garde une référence sans synchronisation.
- Un responsable peut affecter un ticket avec `--assignee compte` ou le [proposer à tous](#une-liste-pour-plusieurs-personnes) avec `--assignee '*'`. `--priority 1` passe avant 2, puis 3.

### Plusieurs tickets

```sh
claude-relais launch ID1 ID2     # ou launch --all : les tiens, et ceux proposés à tous si tu gères le projet
claude-relais status --plan      # ce qui tourne, ce qui part ensuite, ce que chacun des autres attend
claude-relais launch ID --off    # changer d’avis, tant que rien n’a commencé
claude-relais go
claude-relais queue --project catalogue --limit 3 --budget 2
```

Dans la conversation, dire « Lance ces tickets » ou « Qu’est-ce qu’il y a dans la file ? ».

`launch` demande le départ d’un ticket, ou d’un lot entier. Si le projet [démarre ses tickets seul](#6-laisser-un-projet-avancer-seul), ton poste prend ensuite chacun à son tour. Sinon c’est toi : `go` sans ID lance le prochain, et `queue` en enchaîne plusieurs avec un budget commun. Elle s’arrête à une décision, à la limite du lot ou quand rien ne peut partir. Les deux prennent d’abord tes tickets, puis ceux proposés à tous si [leur résultat arrive chez les autres](#une-liste-pour-plusieurs-personnes).

**Un ticket arrêté repart de la même façon.** Depuis n’importe lequel de tes postes, `launch ID` demande à celui qui a le travail de continuer. **Reprendre**, dans le tableau de bord, fait de même, aussi depuis ton téléphone avec un [magasin partagé](cloudflare.fr.md). Ce poste doit démarrer seul les tickets du projet. Sinon, y taper `go ID`. Pour dire quelque chose avant, utiliser `note ID "…"`. Si le poste ne peut pas continuer, par exemple parce que le budget est épuisé, le ticket dit pourquoi. Si rien ne s’est passé au bout d’un jour, il t’attend de nouveau.

Changer ce qu’un ticket demande retire son départ : le redemander avec `launch`. Claude le redemande lui-même quand il corrige un ticket qu’il vient d’écrire et de lancer pour toi.

**À qui le tour ?** Les mêmes règles valent pour le service, `go` et `queue` :

- Le travail en cours passe d’abord : ce qu’une panne a coupé, qui continue dans sa propre session, un contrôle à rejouer, une relecture à commencer.
- Tes propres tickets passent avant ceux proposés à tous.
- Vient ensuite la priorité, puis l’ancienneté. Un ticket prête sa priorité à ceux qu’il attend : ce dont un ticket urgent a besoin se fait en premier. À priorité égale, un ticket qui nomme les fichiers d’un travail pas encore livré passe après les autres.
- Un ticket qui dépend d’autres part quand ils sont livrés, sur quelque poste que ce soit.
- Deux tickets qui changent les mêmes fichiers ne partent pas côte à côte. Relais compare ce qu’ils nomment avec `--scope`, y compris un fichier et le dossier qui le contient. Sans `--scope`, il n’y a rien à comparer : le conflit éventuel se règle à la livraison. Dans un projet qui avance seul, le second peut [partir du travail du premier](#des-tickets-livrés-ensemble), et les deux sont livrés ensemble.
- Au départ, un seul ticket du projet tourne à la fois. `claude-relais admin update-project ID --parallel 3` ouvre trois places, pour tout le monde ensemble.
- Les projets qui démarrent leurs tickets seuls se partagent les [places d’une machine](#ce-qui-limite-la-dépense) dans ce même ordre.

Ces règles ne retiennent rien quand tu nommes un ticket : `go ID` le lance tout de suite, sauf s’il manque une dépendance ou une place. Sans place, `recheck ID` et `review ID` le disent. Si le service avait démarré le ticket, il s’en charge seul à la prochaine place, avant tout nouveau ticket.

**Un ticket ou plusieurs ?** Chaque ticket est une session à part, qui relit le projet. C’est le nombre de tickets qui pèse le plus sur le coût.

- Mettre dans un seul ticket ce qui touche les mêmes fichiers, ou se fait l’un après l’autre. Un ticket peut être long : il accepte 24 000 caractères et 64 fichiers.
- En faire plusieurs quand ils peuvent avancer côte à côte, aller à des personnes différentes ou être livrés à part.

La conversation regroupe ainsi ce que tu lui demandes de laisser tourner, sauf si tu veux un ticket par sujet. [Les mesures](benchmarks/README.fr.md) donnent le coût d’une version entière demandée en un message, et celui de la même version laissée en liste à deux postes.

Pour une seule livraison, adapter [l’exemple de chantier](../examples/bundle.json) au projet, l’enregistrer sous `bundle.json` et lancer les commandes suivantes. `go ID --manual` reste possible sur une étape.

```sh
claude-relais bundle ./bundle.json --project catalogue
claude-relais bundle ID --start --budget 3
claude-relais bundle ID
```

Un chantier crée ensemble deux à douze tickets. Son numéro est celui du dernier. Les étapes avancent dans l’ordre sur un seul poste, sur une branche de chantier locale. Une étape assemblée est disponible pour la suivante. Seul le dernier ticket peut servir de dépendance externe. Il porte le diff complet, les hypothèses, la non-régression et la livraison. Reprendre avec `bundle ID --start` après une décision. Entre plusieurs dépôts, utiliser des tickets dépendants.

### Un sujet entre deux projets

Ouvrir `claude-relais` à la racine de l’espace. [Voir le scénario API et boutique](https://moukrea.github.io/ClaudeRelais/fr/#cross-project).

| Ton besoin                          | Ce que tu peux dire                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| Attendre une livraison              | « Fais dépendre le client du ticket de l’API. »                                                   |
| Exiger une version                  | « Le client doit attendre le déploiement de l’API. »                                              |
| Obtenir un changement               | « Pour ce ticket, demande à l’API de renvoyer le prix en centimes. Reprends après livraison. »    |
| Éviter la relecture du dépôt voisin | « Donne à l’agent la fiche de l’API. »                                                            |
| Tester les deux ensemble            | « Prépare et lance un chantier pour l’API puis la boutique. Vérifie les deux versions ensemble. » |

**Ordre.** Par défaut, la livraison locale ou la fusion confirmée lève la dépendance. Pour exiger la fusion, une publication de version ou un déploiement, préciser l’étape. Une demande de fusion ouverte ne suffit pas. Relais sait constater la fusion lors de la synchronisation avec la forge. Pour une étape externe, un responsable peut dire « Atteste le déploiement du ticket API avec la référence prod-142 ». Vérifier le commit et la référence avant de confirmer. Cette attestation humaine ne lance aucune publication ni aucun déploiement.

**Fiche.** Depuis l’espace, un responsable peut demander « Publie la fiche de l’API pour la boutique et autorise ses demandes. GET /items renvoie price en centimes. Zéro est valide. null signifie prix inconnu. » Vérifier le destinataire avant de confirmer. La fiche de 1 200 caractères au plus devient lisible dans le projet consommateur. Les tickets qui la demandent la chargent au démarrage. Pour la retirer, demander « Retire la fiche de l’API partagée avec la boutique ». Si un des deux projets quitte l’espace, le partage cesse. Il faudra republier la fiche pour le rétablir.

**Demande.** Un projet autorisé peut déposer un besoin depuis un brouillon ou une question bloquante. Relais présente le texte à partager avec le compte et le projet source. Le responsable destinataire accepte le brouillon ou le refuse. L’acceptation ne déclenche aucune dépense. Le refus signale le blocage. Sans droit de lecture sur le projet destinataire, tu vois l’état du lien uniquement.

**Chantier d’espace.** Deux à douze projets, chacun avec son ticket, son budget, ses contrôles et sa livraison. Le sujet et la note commune sont partagés. Relire le tout avant de confirmer le lancement. Le prochain ticket démarre après livraison si sa recette, sa destination et ta copie de sa branche de départ n’ont pas changé. Ce que d’autres poussent entre-temps ne l’arrête pas. Après une interruption, demander « Où en est le chantier ? » sur le poste d’origine.

Le dernier projet doit disposer des commits et d’une commande de non-régression utilisant `RELAIS_PROJECTS`. Exemple si `test/contract.cjs` vérifie réellement la boutique avec le dossier API indiqué en argument.

```sh
claude-relais init --regression 'npm test && if [ -n "${RELAIS_PROJECTS:-}" ]; then node test/contract.cjs "$RELAIS_PROJECTS/api"; fi'
```

Le test reçoit des copies temporaires, sans métadonnées Git, liens symboliques, sous-modules ou fichiers sensibles reconnus. Sous Bubblewrap, ces copies sont en lecture seule. La commande de confiance doit vérifier la compatibilité réelle. Une erreur bloque la dernière livraison et laisse les précédentes en place. Chaque agent travaille dans son propre dépôt.

## 5. Répondre, valider et livrer

**La question arrive toute seule.** L’agent enregistre son travail et s’arrête. Sur un bureau graphique, [Questions](https://moukrea.github.io/ClaudeRelais/fr/#question-window) s’ouvre dans le navigateur. Vérifier le projet et le ticket, puis choisir une option ou écrire une réponse. Rien n’est coché au départ. Chaque question garde son brouillon dans cette fenêtre. **Répondre et reprendre** demande une seule reprise. **Envoyer la réponse** enregistre seulement la décision.

**Images et son.** Une question peut montrer jusqu’à six images et un son de 1 Mo chacun : PNG, JPEG, WebP ou GIF, et MP3, OGG ou WAV. Ils s’affichent dans la fenêtre Questions et sur le tableau de bord. Dans le chat et au terminal, Relais nomme les fichiers, et `claude-relais media ID` les enregistre dans un dossier. Ils restent avec le ticket jusqu’à la réponse. Sur un magasin partagé ils lui sont envoyés, contrairement à ton code.

**Tu peux en renvoyer.** Joindre jusqu’à sept images ou sons à une réponse ou à une correction sur le tableau de bord, ou avec `--image` et `--sound` sur `answer`, `correct` et `note`. Le tableau de bord réduit une photo trop lourde. L’agent les ouvre avec ton texte, et ils restent dans l’historique du ticket.

| Où                                                                                | Ce qui se passe                                                                                                                                                                                              |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Jaunt ou bureau](https://moukrea.github.io/ClaudeRelais/fr/#question-background) | Une alerte signale le ticket. Sous Linux, Relais peut utiliser `notify-send` et, à défaut, le terminal.                                                                                                      |
| [Terminal](https://moukrea.github.io/ClaudeRelais/fr/#question-chat)              | La ligne d’état garde tes informations habituelles. Sans fenêtre connectée, elle affiche la question en attente et les choix numérotés.                                                                      |
| Chat                                                                              | Dire « Rouvre les questions » ou « Réponds 2 à la question sur les exports ». Le sujet doit désigner une seule question visible. Au prochain message, le chat peut recevoir jusqu’à dix lignes de nouvelles. |
| [À traiter](https://moukrea.github.io/ClaudeRelais/fr/#question-inbox)            | Le tableau se met à jour à chaque événement. Relire les questions, plans, contrôles et livraisons par sujet et projet, puis répondre, valider ou renvoyer depuis le ticket.                                  |

**Quand tu t’absentes.** Le chat peut présenter une nouvelle décision en un tour. Avec le cache d’une heure, il surveille les 53 minutes qui suivent chaque tour. Il peut ensuite répondre « Waiting » pour rafraîchir le cache : jusqu’à quatre fois par message de ta part tant qu’un travail suivi tourne vraiment, une fois pour une décision qu’il vient de te présenter. Un ticket arrêté, une demande de fusion ouverte ou une vieille question ne rafraîchit rien. Chaque tour consomme du quota, même si tu ne reviens jamais. Il ne valide rien et ne prolonge aucun délai d’approbation. Avec le cache de cinq minutes, la surveillance dure 3 minutes 45 secondes, sans relance. Avec le cache désactivé par `DISABLE_PROMPT_CACHING=1`, la ligne d’état et le prochain message peuvent encore porter les nouvelles.

**Depuis le tableau de bord**, ouvrir le ticket, dans le navigateur ou dans `claude-relais-app`. Choisir une option ou écrire une réponse, accepter ou refuser un plan, approuver une livraison ou la renvoyer avec ce qu’il faut corriger, ou faire reprendre un ticket arrêté. La page montre le commit et le nombre de fichiers, jamais le diff : le lire avec `claude-relais diff ID` sur le poste du travail avant d’approuver. Ton compte garde les droits qu’il a dans une session, et le même code de connexion à usage unique ouvre la page.

Une fois approuvée, la livraison part seule du poste du travail, si le [service](#6-laisser-un-projet-avancer-seul) y tourne ou si Relais y est ouvert sans `--no-delegate`. Sinon, y lancer `claude-relais land ID`. Renvoyé, un ticket que le service avait démarré y reprend seul avec tes mots. Tout autre attend `go ID`, **Reprendre** sur cette page, ou ton ordre dans sa conversation. Lancer la page avec `claude-relais dashboard --read-only` pour montrer les décisions sans les prendre.

**[Un autre poste](https://moukrea.github.io/ClaudeRelais/fr/#question-device)** peut répondre, depuis une session Relais liée au même magasin et au même compte. Le travail reprend sur le poste d’origine. Les questions techniques vont au titulaire. Un responsable du projet peut trancher une décision produit. Après une réponse d’un autre compte, le titulaire choisit quand continuer. Un ticket qui était proposé à tous reprend seul.

**Qu’est-ce qui réveille l’agent ?** Un petit service local par profil et par poste reçoit un événement de fichier avec SQLite, ou un signal WebSocket authentifié avec Cloudflare. Il peut encore suivre une question en attente une fois le chat fermé. Avant de relancer, il vérifie la version du ticket, le poste, les droits, le worktree, les contrôles du projet, le budget et les places libres. Il n’appelle aucun modèle. Les tours du chat et la reprise de l’agent consomment du quota. La livraison garde ses propres contrôles et l’accord prévu.

En cas d’arrêt du poste, de perte de la session ou de changement de configuration, rouvrir `claude-relais` sur ce poste. Relais retrouve les décisions en attente et les livraisons manquées des sept derniers jours. La réponse reste sur le ticket si la reprise automatique est impossible. `claude-relais inbox` permet aussi de répondre par numéro. Entrée laisse le ticket en attente.

**Discrétion.** Ces réglages valent pour les prochains lancements. Les titres peuvent apparaître dans les alertes.

| Variable                    | Effet                                                                        |
| --------------------------- | ---------------------------------------------------------------------------- |
| `RELAIS_QUESTIONS=terminal` | Garde les choix dans le terminal                                             |
| `RELAIS_QUESTIONS=window`   | Demande la fenêtre locale                                                    |
| `RELAIS_QUESTIONS=off`      | Désactive l’aperçu des questions                                             |
| `RELAIS_NOTIFY=desktop`     | Utilise les alertes du bureau, même dans Jaunt                               |
| `RELAIS_NOTIFY=terminal`    | Garde les alertes dans le terminal                                           |
| `RELAIS_NOTIFY=off`         | Coupe les alertes et l’ouverture automatique, sauf si tu demandes la fenêtre |
| `RELAIS_STATUS_LINE=off`    | Garde ta propre ligne d’état                                                 |

Le lien à usage unique appartient au poste. Ne pas le partager.

**Accord local dans le terminal.** Pour une correction d’une ligne à faible risque, Claude Code peut montrer les deux versions de la ligne, le fichier, les contrôles et la cible dans un formulaire lié au commit. Pour un texte plus long modifié dans la conversation, Relais peut ouvrir une page privée en lecture seule dans le navigateur local. Y lire le diff complet, les contrôles et la relecture éventuelle. Comparer le commit et la cible avec ceux du formulaire avant de confirmer.

Le choix de départ est **No**. Sélectionner **Yes** puis accepter pour intégrer en local. Relais vérifie à nouveau la session, la révision du ticket, le commit, le worktree, les réglages et la base. Un refus, une annulation ou un délai dépassé laisse le ticket en attente. Le formulaire attend deux minutes au plus. Le ticket peut se reprendre dans le chat. Les changements sensibles, les fichiers binaires et les publications ne passent pas par ce raccourci.

Pour garder les accords dans le chat, utiliser `RELAIS_REVIEW=chat` ou `--full`. `RELAIS_NOTIFY=off` et `RELAIS_NOTIFY=terminal` empêchent l’ouverture automatique du navigateur. Sans formulaire compatible, ou sans navigateur pour un changement plus long, l’accord passe par le chat. Les hooks d’élicitation de Claude Code peuvent répondre aux formulaires. N’utiliser qu’une configuration de confiance. Voir [les formulaires MCP](https://code.claude.com/docs/en/mcp#respond-to-mcp-elicitation-requests).

**Dans le chat**, demander à voir le ticket. Lire ce que Relais montre, puis répondre dans le message suivant, dans la même session.

| Ce que Relais montre                               | Ce que tu réponds                                                       | Durée               |
| -------------------------------------------------- | ----------------------------------------------------------------------- | ------------------- |
| Une question                                       | Le numéro de l’option, de 1 à 6, ou tes propres mots                    | 15 minutes          |
| Un plan sensible                                   | **oui**. Cela approuve le plan, jamais la livraison                     | 15 minutes          |
| Un rapport                                         | **oui**                                                                 | 15 minutes          |
| Un commit qui reste sur ce poste                   | **oui**, après lecture du diff, des contrôles, du commit et de la cible | Une heure           |
| Un commit dans un projet réglé avec `--merge push` | **oui**. Il est aussi poussé dans la base distante                      | 15 minutes          |
| Une demande de fusion à ouvrir                     | **publie**                                                              | 15 minutes          |
| Un long changement, sur sa propre page             | **J’ai relu et je valide**, une fois tout lu                            | Celle de son commit |

Passé ce délai, demander à revoir le ticket. Faire de même si le ticket a changé ou si une autre décision est passée entre-temps. Une question peut recevoir sa réponse à tout moment si tu nommes son sujet : « Réponds 2 à la question sur les exports ». La relecture et la livraison demandent le poste qui a fait le travail.

**Comment tes mots sont lus.** Pour un commit qui reste sur ce poste, « LGTM », « vas-y » ou « ok pour moi » approuve comme « oui ». Un simple compliment, comme « parfait », ne suffit pas. Un simple « fais-le » confirme le départ ou l’action qui vient d’être proposé, pas un commit. « Oui pour les deux » ne compte que si deux ont été proposés. « Oui, et aussi… » approuve le commit, puis lance la suite. « Oui, mais… » est une correction. Un « oui » tapé avant la fin de la réponse qui montre ce qu’il concerne est redemandé, une seule fois.

**Pour corriger un changement**, tout décrire dans un seul message. C’est possible à tout moment. L’agent reçoit exactement tes mots, quelle que soit leur longueur. Si la conversation a fait le changement elle-même, une correction claire rouvre le ticket dès l’arrivée de ton message.

**Pour un changement volumineux**, demander « Ouvre la revue complète ». Cette page est privée et en lecture seule. Pour un fichier binaire, regarder dans le dossier qu’elle indique. Répondre ensuite « J’ai relu et je valide », avec un merci ou un 👍 si tu veux. Si le commit reste local, Relais l’intègre dès l’arrivée de ce message. S’il ne reste rien à faire ni à te dire, l’échange s’arrête là, avec une ligne et sans requête au modèle. Si tu avais aussi demandé un push, ou si la réponse gardait quelque chose pour après ton accord, la conversation continue avec cela. Quand une relecture par une personne est exigée, l’accord de livraison vient ensuite, à part.

**Quand la base a avancé** sous un commit qui reste local, Relais la fusionne et rejoue les contrôles sans modèle. Il montre ensuite le nouveau commit, qui demande son propre accord.

**Au terminal**, remplacer `ID` par le numéro du ticket et `SHA` par le hash complet vérifié.

```sh
claude-relais status --mine
claude-relais inbox
claude-relais show ID
claude-relais runs ID
claude-relais diff ID
```

| Situation            | Suite après `claude-relais`                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Question             | `answer ID 2 --start` ou `answer ID "Garder la saisie"` puis `go ID`                                                                                                                       |
| Plan en attente      | `approve ID --start` ou `answer ID "Garder le format précédent"`                                                                                                                           |
| Correction attendue  | `correct ID "Garder aussi les accents"` puis `go ID`                                                                                                                                       |
| Demande à corriger   | `sync ID --retry --reason "Garder aussi les accents"` puis `go ID`                                                                                                                         |
| Livraison en attente | Lire les preuves et `diff ID` sur le poste du travail, puis `approve ID --commit SHA`                                                                                                      |
| Accord donné         | `land ID` sur le poste qui tient le ticket                                                                                                                                                 |
| Livraison arrêtée    | `go ID` la reprend où elle s’est arrêtée. Une demande fusionnée entre-temps ferme le ticket                                                                                                |
| Pause                | `stop ID`, examiner, puis `go ID`. `edit ID --criteria "…"` invalide un travail devenu obsolète                                                                                            |
| Pause ailleurs       | `launch ID` : le poste qui a le travail continue, à son tour                                                                                                                               |
| Processus mort       | Vu en une minute par le service, sinon au prochain départ ou avec `recover ID`. La place est libérée, les modifications sont gardées. Les relire, puis `go ID`                             |
| Coupure de courant   | De même, mais la dernière minute peut être perdue. `show ID` cite les fichiers trouvés vides ou coupés, ou dit que le worktree a été refait                                                |
| Base avancée         | Demander à revoir la livraison, ou l’arrêter puis lancer `recheck ID` : la nouvelle base est reprise et les contrôles sont rejoués sans modèle. Une nouvelle relecture peut rester à faire |
| Conflit              | `go ID` : la session du ticket le règle. Un agent dont la livraison ne demande pas ton accord le fait de lui-même                                                                          |
| Ticket à rendre      | Une fois arrêté, `release ID`. Transférer les changements Git à part. Vérifier que le processus précédent est arrêté                                                                       |
| Demande abandonnée   | `retire ID --reason "…"`. `reopen ID` la rouvre sans démarrer de travail                                                                                                                   |
| Échecs répétés       | Lire `show ID` et les journaux locaux. Corriger les réglages ou les critères. `go ID --retry` remet à zéro le compte des contrôles rouges, pas ce que le ticket a dépensé                  |
| Quota épuisé         | `go ID` après la réouverture annoncée par Claude. Le service attend, puis reprend ce qu’il avait démarré lui-même                                                                          |

**Après une coupure de courant.** Un worktree refait laisse l’ancien dans `jobs/ID`. Pour un travail fait à la main, `stop ID` répare ce que Git a perdu, mais peut ne pas citer les fichiers revenus vides : vérifie ton travail avec `diff ID`.

**Quand Relais s’arrête et te demande.** Un ticket peut poser deux questions. À la troisième, il s’arrête et te demande de reformuler la demande. Un contrôle rouge revient tout seul à l’agent deux fois. Deux relectures défavorables, ou huit contrôles rouges en tout, arrêtent le ticket jusqu’à ce que tu le regardes. Avec cinq décisions qui t’attendent, aucun autre agent ne démarre : en traiter quelques-unes d’abord.

Un ticket qui t’attend ne tient aucune place, donc les autres continuent, et un commit approuvé n’en demande pas pour être livré. Les cinq décisions et les places ne comptent pas pour un ticket fait à la main, par une conversation ou par toi avec `go ID --manual`. [Toutes ces limites se changent](#ce-qui-limite-la-dépense).

`consult ID "Pourquoi ce choix ?"` démarre une consultation en lecture seule, payée à part, 0,75 $ par défaut et 3 $ au plus. Elle utilise une copie de la session si possible, sinon la note et le code. `show`, `runs`, `diff` et `note ID "…"` ne démarrent aucun modèle. Une note accepte 12 000 caractères, sur la ligne de commande ou avec `note ID --file notes.md`, et se pose aussi sur un ticket livré ou retiré.

**Une note ajoutée pendant qu’un agent travaille** n’interrompt rien : la même session la lit dès qu’elle s’arrête, avant de rendre son travail. Pendant une relecture, la note renvoie le travail à cette session, sauf si tu approuves la livraison toi-même : tu la lis alors dans l’historique, et `correct ID "…"` renvoie la livraison. Une fois la demande ouverte, c’est `sync ID --retry --reason "…"`. Une note ajoutée quand le travail est déjà sur sa base arrive trop tard : ouvre un autre ticket.

**Pause générale.** `claude-relais admin pause` retient tout départ sur tous les postes, et `admin pause --off` la lève. [Ce qu’elle arrête, et ce qu’elle n’arrête pas](#arrêter-un-ticket-ou-tout-arrêter).

### Relecture d’un changement volumineux

`review ID` démarre un relecteur Claude en lecture seule sur le poste du travail. Il reçoit la demande, le message de fin de l’auteur et le changement, dans son premier message si tout y tient, sinon dans un fichier. Sur le parcours guidé, il lit le changement par blocs de 5 500 caractères au plus, et un avis favorable n’est accepté qu’après l’envoi du dernier. Là, un fichier binaire ou un diff trop long pour les tours prévus demande la relecture d’une personne, et aucun modèle ne démarre. Un avis incomplet laisse le ticket dans `inbox`.

Après avoir vérifié tous les fichiers, le diff complet et les preuves, choisir une seule commande sur le poste du travail. La décision est inscrite dans l’historique. Faire vérifier le risque par une autre personne quand le dépôt l’exige.

```sh
claude-relais review ID --manual --commit SHA --summary "Compatibilité vérifiée avec les deux formats"
claude-relais review ID --manual --commit SHA --reason "Le cas zéro est absent des tests"
```

La relecture par une personne ne consomme aucun quota. Un refus demande une correction. Un changement sensible demande encore l’accord de livraison sur son hash. Une étape intermédiaire de chantier peut être assemblée. Un ticket en relecture garde sa place dans le projet. `stop ID` la libère si la relecture doit attendre.

### Intégration locale

`land` fait avancer `relais/PROJET/integration`. La branche de base et son checkout ne bougent pas. Adapter ces noms de branches.

```sh
git log --oneline main..relais/catalogue/integration
git diff main...relais/catalogue/integration
```

Un commit livré est nommé comme celui d’une demande, décrit plus bas : par le modèle `--commit-subject`, sinon par le nom que l’agent a tiré des règles du projet, sinon par le titre du ticket. Sa ligne `Relais-Ticket` donne le numéro du ticket. Relais ne signe pas ses commits, même quand `commit.gpgsign` est activé. Si le dépôt exige des signatures, signer au moment de la fusion.

Fusionner selon les usages du dépôt. Éviter d’extraire la branche d’intégration, car Relais refuse alors de la déplacer. Un magasin partagé ne transporte pas les commits : utiliser `git fetch` et pousser entre les postes. Préférer une forge partagée pour des changements qui s’enchaînent d’une machine à l’autre.

### Découvertes hors périmètre

L’implémenteur peut signaler une anomalie sans rapport avec son ticket. En mode manuel, répéter `--finding "Constat précis"` avec `finish`. Les découvertes sont visibles dans le détail du ticket et à sa livraison. Une découverte ne change ni la preuve ni la liste de travail. Ce qui empêche de satisfaire les critères bloque toujours le ticket.

```sh
claude-relais status --findings
claude-relais show ID
claude-relais follow ID 1 --scope src --criteria "Afficher la date du second rappel"
```

`follow` transforme la découverte d’un ticket livré en un seul brouillon du même projet. Dans un chantier, il dépend du ticket final. Ajouter au besoin `--title` ou `--proof`. Le lancer à part.

**Pour un autre projet.** Quand ce poste a d’autres projets dans le même espace, un agent connaît leurs noms. Il finit son message par une ligne pour chaque chose que l’un d’eux doit changer :

```text
→ boutique : Lire le nouveau champ `amount` sur la page des prix. L’API retire `cost`.
→ R-6722CD26DE : Il peut commencer, la route est en place.
```

Une fois le ticket livré, ou son rapport rendu, Relais remet ces points sans modèle :

- Ceux d’un même projet y font un seul ticket. Il est seulement proposé : il démarre quand tu le lances.
- Si un ticket que personne n’a commencé, ou qui attend une réponse, en parle déjà, il reçoit une note à la place. Celui que la ligne nomme aussi. Un point qui s’y trouve n’est pas ajouté deux fois.
- Un travail commencé n’est pas dérangé : un autre ticket est proposé, qui le nomme.
- Si son travail revient à l’agent, ses points tiennent, sauf s’il dit ensuite qu’il n’y a rien à changer là.
- Le ticket qui l’a dit garde une note de l’endroit où chaque point est allé. Tu lis ces lignes dans son message avant de le valider. Celles d’un rapport, ou d’un agent qui n’a rien changé, partent dès qu’il a fini.
- Aucune ne figure dans la demande ouverte sur ta forge Git.

Un projet qui ne partage aucun espace avec celui-ci, ou que tu peux seulement lire, ne reçoit rien : la ligne reste dans le message. Un ticket fait dans une conversation ne remet rien, puisque tu es là pour le demander.

### Demande de fusion

Régler `init --project catalogue --delivery github` ou `--delivery gitlab`. Installer et connecter [GitHub CLI](https://cli.github.com/manual/gh_pr_create) ou [GitLab CLI](https://docs.gitlab.com/cli/mr/create/). Vérifier `origin`, la base locale et ton droit de pousser une branche. Approuver le commit exact avant de publier.

`land ID` publie le contenu vérifié en un seul commit posé sur la base, sous ton identité Git, ouvre une demande et garde son adresse. Les commits de travail restent sur la branche locale du ticket. Une livraison corrigée remplace la précédente sur sa branche, seulement tant que celle-ci porte encore le commit publié par Relais. Un chantier garde l’historique de ses étapes.

**Noms.** Le sujet du commit est aussi le titre de la demande. Il vient du modèle `--commit-subject`, sinon du nom que l’agent a tiré des règles du projet, sinon du titre du ticket. La branche publiée suit la même règle avec `--branch-name`, et c’est la branche du ticket quand il n’y a pas de convention. Un nom mal formé, égal à la base ou déjà pris sur le dépôt distant est écarté.

```sh
claude-relais tune --commit-subject "fix: {external} {title}" --branch-name "fix/{external}-{slug}"
```

| Dans un modèle | Ce qui le remplace                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `{title}`      | Le titre du ticket                                                                                                |
| `{slug}`       | Le titre en minuscules, sans accents, 48 caractères au plus : « Garder le prix zéro » donne `garder-le-prix-zero` |
| `{id}`         | Le numéro du ticket                                                                                               |
| `{external}`   | La référence donnée avec `--external`                                                                             |
| `{project}`    | L’identifiant du projet                                                                                           |

Les hooks Git du dépôt ne s’exécutent pas sur les commits de Relais. Mettre leurs vérifications dans la commande `--check`. Un changement sensible part en brouillon.

**Une fois la demande ouverte.** Par défaut, Relais ne la fusionne jamais. [`--merge`](#qui-valide-et-qui-fusionne) change cela, et Relais surveille alors la demande pendant deux heures. Une demande qu’une personne fusionne est regardée de temps en temps quand le [service](#6-laisser-un-projet-avancer-seul) tourne. Sans le service, `sync ID` cherche la fusion du bon commit dans la bonne base. Si la CI ou un relecteur demande un changement, utiliser `sync ID --retry --reason "Correction attendue"` puis `go ID`. La correction repasse par les contrôles et l’accord.

### Mode manuel

```sh
claude-relais go ID --manual
claude-relais plan ID "Reproduire le défaut puis le corriger"   # parcours guidé seulement
# Écrire le test dans le worktree indiqué par go.
claude-relais red ID
# Modifier le code dans ce même worktree.
claude-relais check ID
claude-relais finish ID "Correction vérifiée"
```

Un ticket rapport se termine par son texte, après son plan sur le parcours guidé : `finish ID "Résumé" --report "Texte"` ou `--file rapport.md`. `show ID` affiche ensuite le rapport à approuver. Avec un texte de plus de 12 000 caractères, ou sans ce plan, `finish` refuse et laisse le ticket tel quel. Le rapport trop long d’un agent est coupé, et sa dernière ligne le dit. `ask ID "Quelle mise en page ?" --choice "Deux colonnes" --choice "Une colonne" --image avant.png` pose une question à une personne, avec jusqu’à six `--image` et un `--sound`.

Un script peut faire la même chose par le magasin : voir l’[API HTTP](api.fr.md).

N’utiliser `red` qu’avec `tests`. Si le test gelé est lui-même faux, le corriger dans le worktree, faire un commit, puis lancer `red ID --commit SHA` : le ticket garde son plan, sa session et la preuve du premier échec. Seul le titulaire le peut, quand aucune session ne tourne. Pour un plan sensible, lancer `approve ID` puis `go ID --manual`. Si une relecture est exigée, `review ID` démarre explicitement Claude. Les étapes manuelles ci-dessus ne demandent aucun modèle. Les commandes de la recette exécutent quand même du code.

## 6. Laisser un projet avancer seul

Écrire une liste de tickets, la lancer et partir. Relais démarre chaque ticket à son tour et joue ses contrôles. Il peut ensuite valider le résultat, le fusionner et le déployer. Tu choisis jusqu’où il va sans toi. [Voir une liste avancer seule](https://moukrea.github.io/ClaudeRelais/fr/#auto).

### Ce qu’il fait, et ce qu’il ne fait jamais seul

Tout est désactivé au départ. Chaque étape a son propre réglage.

| Étape     | Au départ                                                                      | Ce que tu peux permettre                                                 | Réglage                                                     |
| --------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Démarrer  | Tu démarres chaque ticket                                                      | Ce poste démarre les tickets lancés, dans un budget par jour             | `init --auto-start --day-budget 20`, puis `service install` |
| Valider   | Une personne approuve chaque livraison                                         | Les contrôles valident ce qui les passe                                  | `admin update-project boutique --approval checks`           |
| Fusionner | Le travail reste sur une branche locale, ou sa demande de fusion reste ouverte | Relais pousse le travail dans la branche de base, ou fusionne la demande | `init --merge push`, ou `squash`, `merge` ou `rebase`       |
| Déployer  | Rien n’est déployé                                                             | Relais lance ta commande après la fusion                                 | `init --deploy 'npm ci && npm run deploy' --accept`         |

Une étape peut être permise sans les autres. Seul le déploiement a besoin d’une autre : la fusion.

Certaines choses n’arrivent jamais seules :

- **Un ticket que personne n’a lancé ne démarre pas.** Écrire un ticket n’est pas le lancer.
- **Relais n’ajoute aucun travail à la liste.** Ce qu’un agent remarque à côté de son ticket reste une [découverte](#découvertes-hors-périmètre) jusqu’à ce que tu en fasses un ticket.
- **La branche de base ne fait qu’avancer.** Relais ne la réécrit jamais.
- **Rien n’est approuvé en ton nom.** L’historique dit « Validé par la règle du projet : les contrôles sont passés. »

### Le mettre en place sur un poste

Il faut

- Linux avec systemd, pour le service qui démarre les tickets
- Claude Code connecté, tmux, et Bubblewrap pour les contrôles
- un clone sur la branche qui reçoit le travail, appelée la base, avec un dépôt distant nommé `origin` où tu peux pousser
- ce clone approuvé dans Claude Code : y ouvrir `claude` une fois et répondre à sa question. Relais n’y répond jamais à ta place
- une commande qui contrôle le projet. Sans elle, seuls les [tickets `report`](#un-changement-plus-important) démarrent

Cet exemple pousse dans la base tout ce qui passe les contrôles.

1. Laisser les agents travailler sans demander d’autorisation.

   ```sh
   claude-relais setup --dedicated
   ```

   Lire l’avertissement, puis écrire `POSTE DÉDIÉ`. Ajouter `--accept` à la commande revient au même. Dès lors, dans **toutes** les sessions Relais de ce poste, Claude modifie des fichiers et utilise les accès de la machine sans te demander. Réserver une machine ou un compte à cet usage, sans accès sensible. En mode standard, chaque agent s’arrête à sa première demande d’autorisation et t’attend.

2. Dans le projet, donner le contrôle, le budget et la destination.

   ```sh
   claude-relais init --check 'npm test' --auto-start --day-budget 20 --budget 6 --merge push
   ```

   Ce poste a maintenant le droit de démarrer seul les tickets lancés. Il dépense au plus 20 USD par jour sur ce projet, et 6 USD par ticket. Un changement approuvé part directement dans la base sur `origin`. Le projet prend le nom de son dossier, ici `boutique`.

3. S’assurer que les contrôles passent avant tout changement.

   ```sh
   claude-relais verify
   ```

   Relais les joue sur une copie propre de la base. C’est gratuit : aucun modèle n’est appelé. S’ils échouent ici, ils échoueraient pour chaque ticket. S’ils ne trouvent pas les paquets du projet, [leur laisser lire les tiens](#dépendances-locales-en-lecture-seule).

4. Laisser les contrôles valider, et trois tickets avancer côte à côte.

   ```sh
   claude-relais admin update-project boutique --approval checks --parallel 3
   ```

   Sans cela, chaque livraison t’attend et un seul ticket tourne à la fois. Avec cela, ce sont tes contrôles qui décident : s’assurer qu’ils couvrent ce qui compte. Seul un administrateur peut le faire. Sur ta propre machine, tu l’es.

5. Installer le service.

   ```sh
   claude-relais service install
   ```

   Il démarre les tickets, même sans conversation ouverte, et ne coûte rien tant qu’il attend. L’installer une fois par machine. Il suit le profil actif à ce moment-là : pour en suivre un autre, l’installer à nouveau. Avec Jaunt, [`service tabs`](#travailler-dans-le-terminal-dun-agent) donne à chacun de ses agents son propre onglet.

6. Garder le service en marche après ta déconnexion, et après un redémarrage.

   ```sh
   loginctl enable-linger
   ```

7. Lire le résultat. La première ligne nomme le profil utilisé dans ce dossier.

   ```sh
   claude-relais service status
   ```

   ```text
   profil · local
   installé · oui
   actif · oui
   tourne sans session · oui
   boutique · par jour ici, au plus 20 USD · à la fois, pour tout le monde : 3 · validé par ses contrôles · poussé dans sa base
   ```

**Pour commencer plus doucement**, sauter l’étape 4. Relais démarre alors les tickets et les contrôle, et chaque livraison attend ton accord.

### Lancer une liste et la suivre

Dans le chat, donner sa liste et dire « Fais des tickets de cette liste et lance-les ». Au terminal :

```sh
claude-relais ticket "Garder les prix à zéro" --criteria "Rendre 0 pour zéro et null pour un prix absent" --scope src/prix.js
claude-relais ticket "Écrire Gratuit pour un prix à zéro" --criteria "Afficher Gratuit au lieu de 0" --depends ID
claude-relais ticket "Ménage de nuit" --criteria "Retirer les vieux paniers" --not-before 02:00
claude-relais launch --all
```

`--depends ID` attend le ticket qui porte ce numéro, ici le premier. `--not-before` prend une heure, un délai comme `+3h`, ou une date comme `2026-12-31T02:00`. `launch` demande le départ. `claude-relais status --plan` montre ensuite la liste comme le service la suit, ici avec trois tickets de plus.

```text
boutique · places prises : 0/3
Cet appareil les démarre automatiquement, dans cet ordre. Dépensé aujourd’hui : 0.00/20.00 USD
Ce qui passe ses contrôles est livré sans attendre personne, sauf s’il reste quelque chose à juger.
  R-6722CD26DE · Prochain · Garder les prix à zéro
  R-46D9F721C7 · Prochain · Arrondir le total du panier
  R-C08E89E856 · Attend · mêmes fichiers, après R-6722CD26DE · Exporter le panier
  R-2F3B30AED5 · Prochain · Comparer deux services de paiement
  R-1401AEA434 · Attend · après R-6722CD26DE · Écrire Gratuit pour un prix à zéro
  R-15B60F1B73 · Attend · pas avant 02:00 · Ménage de nuit
```

| Ce que tu lis                                     | Ce que cela veut dire                                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `En cours`                                        | Un agent y travaille. La ligne nomme le compte et le poste                                                                                |
| `En cours · … · attend ta réponse : …`            | Son agent demande une autorisation, ou Claude Code pose une question avant de démarrer. La ligne donne la commande qui ouvre son terminal |
| `En cours · … · check est resté sans réponse · …` | Un contrôle n’a pas pu répondre. Il est rejoué à l’heure indiquée, sans modèle                                                            |
| `Prochain`                                        | Il démarre quand vient son tour. Le mot reste le même quand le service est arrêté ou pendant une pause                                    |
| `Prochain · sa relecture commence`                | Un agent doit relire son travail. Cela passe avant tout nouveau ticket                                                                    |
| `Attend · à relire : …`                           | Personne ne relit son travail. La ligne donne la commande qui le fait relire par un agent                                                 |
| `Attend · après …`                                | Il dépend d’un ticket pas encore livré                                                                                                    |
| `Attend · mêmes fichiers, après …`                | Un ticket avant lui nomme les mêmes fichiers avec `--scope`                                                                               |
| `Attend · Prêt. Il sera livré avec …`             | Son travail est fait. Le ticket suivant, qui change les mêmes fichiers, part de là et livre les deux                                      |
| `Attend · pas de place libre`                     | Autant de tickets tournent que le projet en permet                                                                                        |
| `Attend · pas avant …`                            | Tu as demandé une heure plus tardive                                                                                                      |
| `Attend · À répondre`                             | Son agent a posé une question. `À valider` t’attend de la même façon                                                                      |

[Plusieurs tickets](#plusieurs-tickets) donne les règles de l’ordre, et dit quand un seul ticket vaut mieux que plusieurs. Si une liste n’avance pas, `status --plan` et `service status` disent ce qui manque, avec la commande qui le règle.

**Quand quelque chose échoue autour des tickets**, le service attend, puis continue seul.

| Ce qui arrive                                                                   | Ce que fait le service                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ton quota est épuisé                                                            | Il ne démarre rien avant l’heure de réouverture, puis reprend le ticket interrompu dans sa propre session. Si tu passes sur un autre compte entre-temps, il repart dans la minute                                                                                  |
| Claude ne répond pas                                                            | Il réessaie après 5 minutes, puis attend plus longtemps chaque fois, jusqu’à une heure                                                                                                                                                                             |
| Ta forge Git ne répond pas, ou demande de se connecter                          | Il ne démarre aucun ticket qui a besoin d’elle, et chacun garde son tour. Un seul départ par projet réessaie, après 15 secondes, puis de moins en moins souvent, jusqu’à toutes les 5 minutes. Dès que la forge répond, un travail fini part tout seul, à son tour |
| Un départ échoue avant tout travail pour une autre raison                       | Il réessaie après 1 minute, 5 minutes, puis toutes les 30 minutes. La liste donne la raison                                                                                                                                                                        |
| Un contrôle, une commande de fusion ou un déploiement n’a pas encore de réponse | Il le rejoue plus tard, pendant environ un jour au plus. Le [code 75](#ce-que-peut-faire-un-agent) le demande                                                                                                                                                      |
| La machine ou une session s’arrête                                              | Il reprend le ticket où il en était, trois fois au plus                                                                                                                                                                                                            |
| Aucun terminal ne s’ouvre pour un agent, par exemple sur une machine surchargée | L’agent le redemande après 15 secondes, 30 secondes, puis une minute. Rien n’est refait. Ensuite, le ticket t’attend                                                                                                                                               |
| Tu mets Relais à jour                                                           | Il redémarre avec la nouvelle version. Les tickets en cours continuent                                                                                                                                                                                             |

### Qui valide et qui fusionne

**L’accord.** Une personne approuve chaque livraison, sauf avec l’un de ces réglages.

|                                                     | `init --auto-land`                                    | `admin update-project boutique --approval checks` |
| --------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------- |
| Où il s’applique                                    | Ce projet, sur ce poste                               | Ce projet, sur tous les postes                    |
| Qui peut le choisir                                 | Toi                                                   | Un administrateur                                 |
| Ce qu’il approuve                                   | Les changements à faible risque                       | Tout ce qui passe ses contrôles                   |
| Un fichier sensible, ou plus de 400 lignes changées | Un second agent relit le changement, puis il t’attend | Un second agent relit le changement et décide     |
| Ce qu’il lui faut                                   | La livraison locale, `--regression` et `--sensitive`  | Un contrôle                                       |

`--approval checks` est celui d’un projet qui avance seul. Avec l’un comme avec l’autre, une question, une preuve `visual` et une hypothèse du parcours guidé t’attendent toujours. Le second agent est payé sur le budget du ticket.

**La fusion.** `--merge` dit ce que devient une livraison approuvée.

| Réglage                                                                    | Ce que fait Relais                                                                                                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `--merge person`                                                           | Par défaut. Le travail reste sur la branche locale `relais/PROJET/integration`, ou sa demande attend qu’une personne la fusionne     |
| `--merge push`                                                             | Il pousse le commit dans la base sur `origin`. Cela va avec la livraison locale                                                      |
| `--merge squash`, `merge` ou `rebase`                                      | Il ouvre une demande, attend ses contrôles et la fusionne de cette façon. Ajouter `--delivery github` ou `gitlab` à la même commande |
| `--merge-command 'tools/merge.sh' --accept`, avec l’un des deux précédents | Il lance ton script à la place de sa fusion, puis vérifie que la base contient le travail                                            |

Avec `--merge push`

- Le travail poussé par d’autres entre-temps est repris, et les contrôles sont rejoués. Relais le fait cinq fois au plus, puis le ticket t’attend.
- Un conflit retourne à la session du ticket, qui le règle.
- Tes commits pas encore poussés partent avec tes propres tickets, sauf si `origin` en a qui te manquent.

Avec une demande

- Relais a besoin de [`gh` ou `glab`](#demande-de-fusion), connecté.
- Il surveille la demande pendant deux heures et ne fusionne que le commit qu’il a contrôlé. Des contrôles rouges mettent le ticket en pause. Après deux heures, la demande ouverte t’attend. Si la forge demande de se connecter, tu es prévenu après cinq minutes, et la surveillance continue.
- Avec `--merge person`, le service regarde de temps en temps les demandes que tu fusionnes toi-même. Les tickets qui les suivent continuent alors.

### Déployer après la fusion

```sh
claude-relais init --deploy 'npm ci && npm run deploy' --accept
```

Cela s’ajoute aux réglages que tu as déjà. Relais lance ensuite la commande une fois le travail dans la base.

- **Il faut une fusion.** Avec la livraison locale, c’est `--merge push` : sans lui, la commande est refusée. Avec une demande, le déploiement suit la fusion, quel qu’en soit l’auteur.
- **Elle tourne sur une copie propre de la base.** Il n’y a ni `node_modules` ni `.env` dedans : la commande installe ce qu’il lui faut, comme `npm ci` ici.
- **Elle tourne hors du bac à sable, avec tes accès.** C’est pourquoi `--accept` est obligatoire.
- **Elle a le temps d’un contrôle**, 600 secondes sauf si `--timeout` dit autre chose. S’il lui faut plus, donne-lui sa propre limite : `--deploy-timeout 14400` permet quatre heures, et douze est le maximum.
- **Un seul déploiement tourne à la fois** pour un projet sur ce poste. Il prend toujours le dernier état de la base, jamais un plus ancien.
- **D’autres tickets peuvent démarrer pendant ce temps.** Il ne prend la place d’aucun agent sur ce poste, et son ticket ne compte plus parmi ceux que le projet fait tourner à la fois. Le suivant démarre dès que le travail est fusionné, même s’il change les mêmes fichiers.

La commande reçoit `RELAIS_TICKET`, `RELAIS_COMMIT`, `RELAIS_BASE`, `RELAIS_BRANCH`, `RELAIS_REQUEST` pour l’adresse de la demande, et `RELAIS_REPO` pour le dossier de ton clone. Quand [plusieurs tickets sont livrés ensemble](#des-tickets-livrés-ensemble), `RELAIS_WITH` nomme les autres. Une commande de fusion reçoit la même chose.

En cas d’échec, le ticket s’arrête avec la fin du journal. Avec le [code 75](#ce-que-peut-faire-un-agent), le déploiement est rejoué plus tard. Corriger la cause, puis déployer à nouveau sans retravailler le ticket : `claude-relais recheck ID` après un push, `claude-relais sync ID` après une demande. `claude-relais stop ID` arrête un déploiement en cours, et il repart de la même façon.

### Des tickets livrés ensemble

Les tickets qui changent les mêmes fichiers passent l’un après l’autre. Dans un projet qui avance seul, le suivant n’attend pas la livraison : il part du travail du précédent, dès que celui-ci est prêt. Le dernier livre alors le tout.

- **Un seul contrôle complet, une seule livraison.** Chaque ticket a sa session, son `--check` et, s’il y a lieu, sa relecture. La commande `--regression`, la fusion et le déploiement ne viennent qu’une fois pour tous. Une demande contient un commit par ticket et les nomme tous.
- **Quand quelque chose échoue.** Si le contrôle complet échoue encore après deux corrections, le dernier ticket s’arrête et ceux du dessous sont livrés sans lui, après un autre contrôle complet.
- **Quand tu en arrêtes un,** ceux construits sur lui attendent ta décision, comme la demande qui le contient. Ils repartent avec `go ID`, ou sans ses changements après `retire ID`.
- **Deux ou trois à la fois.** Relais en groupe trois quand au plus un contrôle complet récent sur dix a échoué, et deux sinon. `claude-relais init --chain 4` fixe le nombre, cinq au plus, et `--chain 1` livre chaque ticket à part.

Il faut un `--check` et un `--regression` différents, le service, un projet dont la règle est la [validation par les contrôles](#qui-valide-et-qui-fusionne) et une fusion qui n’attend personne. Les tickets demandent une preuve `command` ou `regression`, et sont faits sur le même poste. Avec une preuve `regression`, un ticket lance lui-même le contrôle complet : il ne vient qu’en dernier. Un magasin partagé doit d’abord être [mis à jour](cloudflare.fr.md#mettre-à-jour).

Un ticket que nul autre ne suit est livré tout de suite. Celui que tu livres toi-même avec `claude-relais land ID` aussi. `show ID` dit sur quoi un ticket est construit, et `status --plan` ce qu’il attend.

### Ce qui t’attend

Un ticket qui a besoin de toi s’arrête, garde son travail et libère sa place. Les autres continuent.

| Pourquoi il s’arrête                                                                                                                                                 | Que faire                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| L’agent pose une question                                                                                                                                            | Répondre                                                                                                             |
| La livraison demande une personne : la règle est `person`, la preuve est `visual`, ou l’agent a fait une hypothèse sur le parcours guidé                             | La lire, puis l’approuver ou la renvoyer                                                                             |
| Les contrôles échouent encore après deux corrections automatiques, une seconde relecture refuse, la session n’a rien changé, ou les contrôles d’une demande échouent | Lire `show ID`, dire quoi faire avec `note ID "…"`, puis `go ID`                                                     |
| Un contrôle n’a toujours pas de réponse après son dernier essai                                                                                                      | Lire le journal que le ticket indique, puis `recheck ID`                                                             |
| Le ticket a épuisé son budget                                                                                                                                        | Le relever avec `init --budget 10`, puis `go ID`                                                                     |
| Sa session a été coupée plus de trois fois, ou aucun terminal ne s’est ouvert pour elle                                                                              | `go ID`                                                                                                              |
| Claude Code a posé une question avant de démarrer, par exemple si tu fais confiance au projet, et personne n’a répondu en 5 minutes                                  | Ouvrir `claude` une fois dans le projet et répondre, puis `go ID`. Les tickets suivants du projet attendent celui-ci |
| La forge refuse la fusion, la demande est encore ouverte après deux heures, ou le déploiement échoue                                                                 | Corriger la cause, puis `sync ID`, ou `recheck ID` après un push                                                     |

**Où le voir.** Quand seul le service tourne, rien ne sonne et aucune fenêtre ne s’ouvre. Regarder au retour :

```sh
claude-relais status --plan   # toute la liste
claude-relais inbox           # seulement ce qui a besoin de toi
```

**À traiter**, dans le tableau de bord, montre la même chose, tout comme le prochain message d’une conversation.

**Comment répondre pour que le travail reprenne**

| Où                    | Que faire                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Le tableau de bord    | Répondre, approuver ou renvoyer. Le poste qui tient le ticket continue seul                                                    |
| `claude-relais inbox` | Taper le numéro de l’option ou tes propres mots. Le travail reprend                                                            |
| Une conversation      | Dire « Réponds 2 à la question sur les exports »                                                                               |
| Le terminal           | `claude-relais answer ID 2 --start` sur le poste qui tient le ticket. Sans `--start`, la réponse est gardée et rien ne reprend |

### Ce qui limite la dépense

| Limite                    | Au départ                         | Comment la changer                             | Ce qu’elle couvre                                       |
| ------------------------- | --------------------------------- | ---------------------------------------------- | ------------------------------------------------------- |
| Budget d’un ticket        | 12 USD                            | `init --budget 6`                              | Un ticket, avec ses corrections et ses relectures       |
| Budget d’un jour          | Aucun. `--auto-start` en exige un | `init --day-budget 20`                         | Un projet sur un poste, à l’heure de ce poste           |
| Tickets côte à côte       | 1, 8 au plus                      | `admin update-project boutique --parallel 3`   | Un projet, tous postes confondus                        |
| Tickets sur une machine   | 3, 16 au plus                     | `tune --max-runs 5`                            | Tous les projets et profils de cette machine            |
| Une machine occupée       | 60 % du temps                     | `tune --max-pressure 90`, 0 pour aucune limite | Cette machine. Au-delà, rien de nouveau ne démarre seul |
| Tickets livrés ensemble   | 2 ou 3, 5 au plus                 | `init --chain 4`, 1 pour aucun                 | Un projet sur un poste                                  |
| Décisions qui t’attendent | 5                                 | `init --max-decisions 10`, ou avec `tune`      | Ton compte. Au-delà, rien de nouveau ne démarre         |
| Questions d’un ticket     | 2, 100 au plus                    | `admin update-project boutique --questions 10` | Un ticket                                               |
| Requêtes d’une session    | 300, 500 au plus                  | `init --turns 200`                             | Une session d’agent                                     |
| Durée d’une session       | 12 heures                         | Fixe                                           | Une session d’agent                                     |

**Comment le jour se partage.** Le vrai coût d’un ticket n’est connu qu’à sa fin, donc chaque départ met tout son budget de côté. Avec 20 USD par jour et trois places, deux tickets tournent à la fois à 12 USD chacun, et trois avec `--budget 6`. Un ticket a besoin d’au moins un quart de son budget pour démarrer. S’il reste moins, il attend la fin d’un autre, ou demain une fois l’argent dépensé.

Les montants sont des équivalents API. Une requête déjà partie peut dépasser un peu : voir [ce que couvre le budget](#ce-que-couvre-le-budget).

**Quand la machine est saturée,** le service ne démarre aucun nouveau ticket. C’est le cas quand du travail, quel qu’il soit, a attendu un processeur libre plus de 60 % de la dernière minute, ou de la mémoire plus de 15 %, le quart de cette limite. Les tickets en cours continuent, et les suivants démarrent dès qu’il y a de nouveau de la place. `status --plan` le dit, et `doctor` indique si ton système mesure cette attente. Un ticket que tu lances toi-même avec `go ID` n’attend pas.

**Une liste libère ton temps. Ce n’est pas la façon la moins chère de travailler.** Chaque ticket est une session qui relit le projet. Les mêmes changements demandés dans une seule conversation coûtent moins.

### Une liste pour plusieurs personnes

Sur un [magasin partagé](cloudflare.fr.md), plusieurs machines peuvent avancer dans la même liste. Chaque machine libre prend le ticket suivant. [Voir une équipe partager une liste](https://moukrea.github.io/ClaudeRelais/fr/#list).

1. **Un administrateur, une fois,** laisse les contrôles valider et ouvre les places.

   ```sh
   claude-relais admin update-project boutique --approval checks --parallel 3 --profile equipe
   ```

   `equipe` est le nom du magasin partagé sur son poste. Sans `--parallel`, un seul ticket tourne à la fois pour toute l’équipe, et les autres machines attendent.

2. **Chaque personne, sur chaque poste,** lance ces commandes dans son propre clone, une fois connectée au magasin. Ce sont celles de la [mise en place sur un poste](#le-mettre-en-place-sur-un-poste), avec deux ajouts. La première ligne rend le magasin partagé actif. Avec `--take-offered`, le poste prend aussi les tickets proposés à tous.

   ```sh
   claude-relais profile use equipe
   claude-relais setup --dedicated
   claude-relais init --project boutique --check 'npm test' --auto-start --day-budget 20 --merge push --take-offered --accept
   claude-relais verify
   claude-relais service install
   loginctl enable-linger
   ```

3. **Un responsable** du projet propose les tickets et les lance. Dans le chat, dire « Propose ces tickets à tous et lance-les ». Au terminal, `--assignee '*'` propose un ticket, avec `ticket` ou `edit`, et `launch` demande son départ.

**Qui prend quoi ?** Un poste prend d’abord les tickets de sa propre personne, puis ceux proposés à tous. Deux postes ne travaillent jamais sur le même ticket : le premier l’obtient, l’autre est refusé avant tout travail et passe au suivant. Le ticket porte alors le nom de la personne dont le poste l’a pris. Un ticket confié à une personne ne démarre que sur les postes de cette personne.

- **Tes accès, ton quota.** `--take-offered` exécute ici ce que d’autres ont écrit, c’est pourquoi `--accept` est obligatoire. Pour la même raison, seuls la personne affectée ou un responsable peuvent lancer un ticket.
- **Le résultat doit atteindre les autres.** Le réglage est refusé si ce poste garde ses livraisons pour lui : ajouter `--merge push`, ou `--delivery github` ou `gitlab`.
- **Tes commits non poussés restent à toi.** Un ticket proposé à tous part de ce que le dépôt distant contient, pas de ce que ce poste y ajoute.
- **Les questions** vont à qui tient le ticket. Son auteur peut aussi y répondre, ou renvoyer une livraison avec ce qu’il faut corriger, et le travail continue où il est.
- **Une livraison qui attend un accord** prévient son auteur et qui tient le ticket. Les responsables ne reçoivent pas d’alerte : ils la trouvent dans **À traiter**, sur le tableau de bord.
- **Un jour a une limite sur chaque poste.** Deux postes avec `--day-budget 20` peuvent dépenser 40 USD ensemble.
- **Aucune seconde personne n’est obligatoire.** Qui a fait le travail peut aussi l’approuver. Pour exiger quelqu’un d’autre, protéger la branche sur la forge Git.

**Un poste ne répond plus.** Après dix minutes, sa place est libre pour un autre ticket. Son propre ticket reste à lui, puisque le travail est là, et `status --plan` dit « aucun signe de son appareil ». Le poste le reprend à son retour. Pour confier le ticket à un autre sans attendre, un responsable lance

```sh
claude-relais stop ID      # retirer le travail au poste muet
claude-relais release ID   # rendre le ticket, qui n’est plus lancé
claude-relais launch ID    # le prochain poste libre le prend
```

Le travail recommence depuis la base. Ce que le poste muet n’avait pas livré reste chez lui. Si le ticket était confié à une personne, ajouter `claude-relais edit ID --assignee '*'` avant `launch`.

**Donner à chaque poste un nom clair**, celui que les autres lisent dans la liste : ajouter `--label "Fixe du bureau"` à `login`. Si le magasin utilise une autorité de certification privée, donner son fichier PEM à `RELAIS_CA_CERT` avant `login` et `service install`. Pour ne plus prendre les tickets proposés à tous, lancer `claude-relais init --no-take-offered`.

### Arrêter un ticket ou tout arrêter

| Ce que tu veux arrêter                | Commande               | Ce qui se passe                                                           |
| ------------------------------------- | ---------------------- | ------------------------------------------------------------------------- |
| Un ticket qui n’a pas démarré         | `launch ID --off`      | Il reste écrit et ne démarre plus                                         |
| Un ticket en cours                    | `stop ID`              | Sa session s’arrête et son travail est gardé. `go ID` le reprend          |
| Les départs d’un projet, sur ce poste | `init --no-auto-start` | Ce qui tourne va jusqu’à son terme                                        |
| Tous les départs de ce poste          | `service remove`       | Ce qui tourne va jusqu’à son terme                                        |
| Tous les départs, sur tous les postes | `admin pause`          | Voir ci-dessous. `admin pause --off` la lève. Réservé à un administrateur |

**Une pause n’est pas un arrêt d’urgence.** Elle retient tout départ et toute reprise. Les réponses, les notes et les corrections restent enregistrées, et le travail qu’elles libèrent démarre à la fin de la pause. Mais une session déjà en cours va jusqu’à son terme. Si son travail passe les contrôles et ne demande l’accord de personne, il est quand même poussé, fusionné et déployé. S’il lui faut une autre session, pour une correction ou une relecture, cette session est refusée. Le ticket reste alors en pause jusqu’à ton `go ID`, après la pause.

Pour tout arrêter maintenant, lancer `admin pause`, puis `stop ID` pour chaque ticket que `status --plan` montre `En cours`. `status`, `status --plan` et le tableau de bord montrent la pause. `service status` ne la montre pas.

### Tout désactiver

Dans chaque projet, sur chaque poste :

```sh
claude-relais init --no-auto-start --no-take-offered --merge person --deploy ''
```

Garder ces options dans une seule commande : un déploiement sans fusion est refusé. Si une commande de fusion est réglée, ajouter `--merge-command ''`.

Puis, pour le projet et pour la machine :

```sh
claude-relais admin update-project boutique --approval person   # une personne approuve à nouveau
claude-relais service remove                                    # plus rien ne démarre ici
claude-relais setup --standard                                  # les agents redemandent les autorisations
```

## 7. Mesurer, adapter, sauvegarder

### Voir ce qui a été consommé

Demander « Combien de tickets ont nécessité une réponse cette semaine ? Combien de tokens ont consommé les reprises, dont les lectures en cache ? » Le tableau **Consommation → Questions et reprises** compte les questions bloquantes, les arrêts pour trop de questions et les tickets livrés après une question. Les demandes entre projets et les étapes d’un plan sont comptées à part.

Une reprise mesurée est le premier lancement d’implémentation ou de planification après la réponse à une question bloquante. Elle peut comprendre plusieurs requêtes et du travail sur le code. Ces tokens et l’équivalent API sont déjà dans le total du ticket. Les filtres de date portent sur la création des tickets.

```sh
claude-relais usage --days 30
claude-relais usage ID
claude-relais usage --session UUID
claude-relais usage --audit --days 7
claude-relais usage --audit --session UUID
claude-relais usage --relais --days 7
claude-relais stats --space Produit --days 30
```

Choisir une vue par question. Leurs périmètres se recouvrent : ne jamais les additionner.

- **`usage`** lit les transcripts disponibles sur ce poste et compte chaque requête une fois. Il sépare la conversation principale des sous-contextes et propose la durée de cache qui aurait coûté le moins. `usage ID` se limite à un ticket.
- **`usage --audit`** donne la part des requêtes d’au moins 100 000 tokens et le nombre de retours après une heure. Il classe les sorties textuelles par famille d’outils. Il signale celles de plus de 8 000 caractères, et les répétitions exactes d’au moins 1 024 caractères par famille et par fichier de session. Il compare des empreintes en mémoire et laisse de côté ce qui n’est pas du texte. Il n’affiche et n’envoie aucun contenu, chemin, nom de serveur ou commande. Une seconde lecture peut être nécessaire après une modification ou un compactage.
- **`usage --relais`** répartit la consommation de ce poste et de ce profil entre conversations, sessions directes, sous-contextes, express, plans, implémenteurs, relectures et consultations. Il compte les appels terminés par date de lancement, d’après les compteurs écrits à la fermeture de chaque conversation et le `runs.jsonl` des tickets. Une conversation reprise ne recompte pas ses lancements précédents. Les sous-contextes suivent leur parent. Une conversation interrompue peut manquer. Un tiret signale un prix non confirmé, donc une somme peut ne couvrir qu’une partie des requêtes. `--project catalogue` garde les tickets de ce projet et les conversations ouvertes depuis lui, sans celles ouvertes depuis un dossier parent. Les compteurs restent sur ce poste. `--json` donne le détail sans le texte des messages.
- **`stats`** regroupe le travail des tickets créés pendant la période. Les coûts sont les équivalents API transmis par Claude Code. Un arrêt brutal peut en laisser de côté.

`claude-relais triage --project catalogue` regarde les tickets ouverts eux-mêmes : doublons possibles, tickets sans activité depuis une semaine, postes qui ne répondent plus.

**Réponses suggérées.** Après chaque réponse à partir de la deuxième, Claude Code peut relire toute la conversation pour suggérer en gris ton prochain message. Ces requêtes se paient comme les autres. Relais les désactive dans ses conversations, sauf avec `--direct`. Pour les garder, mettre `"promptSuggestionEnabled": true` dans les réglages de Claude Code ou lancer avec `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=true`.

**Sur ce poste**, dans le tableau de bord local, montre les tokens par rôle. Le filtre porte sur la date de démarrage de la session. La conversation qui ouvre le tableau est incluse si son transcript est disponible. Seul un navigateur connecté depuis le poste du propriétaire local voit ces totaux. Ils ne sont pas envoyés au magasin partagé.

Dans `stats --json` et **Consommation**, `inline` compte les corrections vérifiées fournies par le chat sans autre appel d’implémentation. `tried` compte les tickets avec un essai de correction directe. `fallback` compte ceux qui ont aussi demandé les outils, reprises comprises. Le taux vaut `fallback / tried`. `single` compte les tickets livrés en une requête avec une mesure complète. Un ticket envoyé directement aux outils ne compte pas comme un retour. Comparer des périodes où le travail en attente se ressemble.

`partial` compte les tickets dont une exécution n’a pas de coût final connu. Relais lit le coût dans la ligne d’état de Claude Code, puis dans le total que Claude Code écrit en fermant la session. Sans l’un ni l’autre, il estime les requêtes manquantes d’après le coût des autres et marque l’exécution comme incomplète. Un travail fini passe quand même à ses contrôles. Un arrêt brutal ou une coupure réseau peut aussi laisser un coût inconnu : regarder `runs ID` et les journaux locaux avant de reprendre. Le serveur ne reçoit aucun transcript.

### Régler le cache et le contexte

```sh
claude-relais tune   # les réglages actuels
claude-relais tune --ttl 1h --subagent-ttl 5m --lead-output 30000
```

**Cache.** La durée que propose `usage` est celle qui aurait coûté le moins. Une heure coûte plus cher à écrire. Avec cinq minutes, tout le contexte est réécrit après chaque pause plus longue. `measure` signale un écart trop faible pour trancher, `insufficient` moins de 30 intervalles. Une pause de plus d’une heure ne profite à aucune des deux. Quand l’autre durée aurait coûté moins cher, `usage` nomme le réglage de Claude Code à changer.

**Fenêtre de contexte.** La fenêtre de compactage automatique vaut par défaut 300 000 tokens dans la conversation et 250 000 pour les agents. Sur Haiku 5.5 elle vaut 130 000, car ce modèle applique un tarif plus élevé au-delà de 100 000 tokens. Une fenêtre plus courte choisie avec `/autocompact` est gardée, modèle par modèle. Une fenêtre plus longue peut retarder un résumé entre tickets liés. Elle laisse aussi plus de contexte à relire aux tours suivants. Vérifier la valeur réelle avec `claude-relais --dry-run` : `window` est celle du modèle actuel, `windows` donne les autres. Comparer la consommation totale à travail égal.

**Ce qui l’emporte.** `tune` s’applique au profil choisi, et les réglages d’un projet le remplacent. Des variables Claude déjà exportées peuvent passer avant dans le chat : vérifier avec `--dry-run`. Sans `--ttl` ni `--subagent-ttl`, les durées de cache choisies dans les réglages de Claude Code s’appliquent, avec `promptCacheTtl` et `subagentPromptCacheTtl` ou leurs variables dans `env`. Sans choix là non plus, le cache de la conversation dure une heure. Celui de ses sous-agents dure cinq minutes, ou une heure si les derniers de ce dossier ont assez attendu des builds ou d’autres agents pour que ce soit moins cher : Relais compare les deux prix à l’ouverture, d’après la fin de leurs transcripts. Un sous-agent dont le fichier demande cinq minutes les garde.

Régler `--lead-window`, `--worker-window`, `--worker-output` et `--max-chars` un à la fois. `default` à la place d’un nombre ou d’une durée rend le choix à Relais. Voir les [variables de Claude Code](https://code.claude.com/docs/en/env-vars) et la [référence CLI](https://code.claude.com/docs/en/cli-reference).

### Fichiers et sauvegardes

Relais garde tout dans `$RELAIS_HOME`, ou `$XDG_STATE_HOME/claude-relais`, ou sinon `~/.local/state/claude-relais`. Chaque profil a son propre dossier sous `profiles/`. [Ce que contient chaque fichier](#rester-sur-un-seul-poste) est le même pour tous, mais les tickets d’un magasin partagé sont sur son serveur.

Les journaux, les diffs et les worktrees peuvent contenir du code privé. Ne pas les versionner.

**Le worktree d’un ticket livré est supprimé un jour après sa livraison.** Ce n’est qu’une copie entière du projet : le travail est déjà livré, et sa branche reste dans ton clone. `diff ID` montre toujours le changement, et `git switch relais/PROJET/ID` l’y ouvre. Ce que Git ignore part avec lui, comme un build, un `.env` local ou un autre dépôt cloné dans un dossier ignoré.

| Commande                             | Ce qu’elle fait                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `claude-relais tidy --dry-run`       | Dit lesquels partiraient, la place qu’ils prennent et pourquoi d’autres restent |
| `claude-relais tidy`                 | Les supprime maintenant                                                         |
| `claude-relais tune --tidy-after 72` | Nombre d’heures avant que Relais le fasse seul, 24 au départ, 0 pour jamais     |

Relais les cherche toutes les six heures, depuis son service ou à l’ouverture d’une conversation. Un worktree reste quand :

- il contient des changements qu’aucun commit n’a, ou n’est plus sur sa branche ;
- Git ne peut pas tout y lire, ou a pour consigne de ne pas regarder certains de ses fichiers ;
- un programme a son dossier courant dedans, ou un disque y est monté ;
- un autre worktree se trouve dedans, ou le reste de son lot n’est pas encore livré ;
- il montre la dernière livraison, et le dossier de ton projet ne l’a pas encore ;
- il a des sous-modules récupérés, ou tu l’as verrouillé avec Git.

Un ticket retiré sans être livré garde toujours le sien. `claude-relais doctor` dit combien il y en a, combien ont été supprimés et la place qui reste sur leur disque.

Pour un profil local, `claude-relais store backup` copie les tickets pendant que Relais tourne. Voir [comment sauvegarder, restaurer et déménager](#rester-sur-un-seul-poste). La copie contient aussi les empreintes de tes clés d’accès : la chiffrer et limiter qui peut la lire. Essayer d’abord une restauration dans un `RELAIS_HOME` séparé. Un magasin partagé a [ses propres sauvegardes](cloudflare.fr.md#5-exploitation-et-sauvegardes).

### Variables d’environnement

Les définir dans le shell qui démarre Relais.

| Variable                                                                   | Effet                                                                                                                                   |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `RELAIS_HOME`                                                              | Dossier où Relais garde tout                                                                                                            |
| `RELAIS_PROFILE`                                                           | Profil à utiliser, sauf si `--profile` en nomme un autre                                                                                |
| `RELAIS_LANG`                                                              | Langue : `en`, `fr` ou `system`. `--lang` passe avant                                                                                   |
| `RELAIS_DEVICE`                                                            | Nom de ce poste quand il se connecte, sauf si `login --label` en donne un                                                               |
| `RELAIS_CA_CERT`                                                           | Fichier PEM de l’autorité de certification du magasin partagé, si elle est privée                                                       |
| `RELAIS_BIN_DIR`                                                           | Dossier où l’installateur place le programme, `~/.local/bin` sauf indication contraire. Une mise à jour garde le dossier qu’elle trouve |
| `RELAIS_TERMINAL`                                                          | [Où s’ouvrent les agents](#travailler-dans-le-terminal-dun-agent) : `tmux` ou `jaunt`                                                   |
| `RELAIS_QUESTIONS`, `RELAIS_NOTIFY`, `RELAIS_STATUS_LINE`, `RELAIS_REVIEW` | [Où apparaissent questions, alertes et accords](#5-répondre-valider-et-livrer)                                                          |

Le [service](#6-laisser-un-projet-avancer-seul) garde les valeurs que `PATH`, `LANG`, `CLAUDE_CONFIG_DIR`, `RELAIS_HOME`, `RELAIS_LANG` et `RELAIS_CA_CERT` avaient à son installation. Il ne voit pas tes autres variables. Après un changement, lancer à nouveau `claude-relais service install`.
