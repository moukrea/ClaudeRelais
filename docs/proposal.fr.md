# Claude Relais · choix de conception

[English](proposal.md) · [Guide](guide.fr.md) · [Parcours animés](https://moukrea.github.io/ClaudeRelais/fr/#demo) · [Mesures](benchmarks/README.fr.md) · [Déploiement](cloudflare.fr.md)

Cette page donne les raisons du fonctionnement actuel de Relais. Le [guide](guide.fr.md) explique comment l’utiliser.

Une idée traverse l’ensemble. **La conversation pilote le travail. Un ticket l’exécute à faible coût.** Une question ou quelques retouches sur la même vue profitent de ce que la session sait déjà. Un changement qu’on peut nommer, tester et livrer mérite un ticket, même s’il tient en une ligne.

## 1. Une commande dans le bon dossier

`claude-relais` ouvre une conversation sur le projet du dossier courant ou d’un dossier parent. À la racine d’un espace, la conversation couvre les projets liés sur ce poste que le compte peut ouvrir.

**Le programme fait l’intendance.** Il enregistre le ticket, le prend, prépare le worktree, lance les contrôles et livre. Aucune de ces étapes n’appelle un modèle. Un modèle sert seulement à décider, à écrire ou à relire.

Un seul numéro suit le changement, de la demande à la livraison, avec ses questions, ses contrôles et ses revues.

| Situation                              | Premier choix                                              | Raison                                                | Quand en changer                                               |
| -------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------- |
| Question, incident, série de retouches | La conversation, ou `--direct` sans les outils de Relais   | Le contexte est déjà là                               | Ouvrir un ticket dès que le résultat attendu est clair         |
| Changements suivis de près             | Un ticket par résultat, fait dans la conversation (`here`) | Aucune nouvelle session ne relit le projet            | Le confier à un agent pour garder la conversation libre        |
| Petite correction indépendante         | Un ticket express, dans la conversation ou avec `quick`    | Une seule requête, sans outils                        | Périmètre inconnu, remplacement ambigu ou contrôle en échec    |
| Changement plus large                  | Une demande dans la conversation, ou `ticket` puis `go`    | L’agent part du ticket, pas de toute la conversation  | Un choix de produit manque : l’agent pose une question précise |
| Étapes liées, une seule livraison      | `bundle`, dans un dépôt                                    | Un seul accord pour l’ensemble                        | Une étape sensible garde sa propre revue                       |
| Plusieurs projets                      | Des tickets liés, ou un chantier d’espace                  | Aucun agent n’a à coordonner les autres en permanence | Ajouter un test commun pour un résultat partagé                |
| Suivi et tri                           | `status`, `inbox`, `triage`, `stats` et le tableau         | Lire un état n’appelle aucun modèle                   | Ouvrir une conversation s’il faut raisonner                    |

**Une petite correction doit rester petite.** Si la conversation a déjà le remplacement complet pour un fichier, elle le joint au ticket. Relais vérifie le contenu d’origine, l’extrait exact et le worktree, puis lance les contrôles habituels. Aucune autre session ne démarre.

Sinon, un ticket express demande la correction en une seule requête. Il accepte un à cinq fichiers suivis par Git, avec au plus 7 200 caractères, règles applicables comprises. Il exclut les dépendances, les reprises, les chemins sensibles, le risque élevé, les résultats visuels et les tests qui doivent d’abord échouer. Quand une requête ne suffit pas, un agent ordinaire continue le même ticket, dans le même worktree.

## 2. Découper par livraison

Une nouvelle session a un coût fixe : elle lit le projet, le ticket et la description de ses outils. Dans une longue session, chaque requête relit le contexte, et ce contexte grandit. Découper le travail réduit le second coût et paie à nouveau le premier. L’équilibre dépend du projet. Relais ne fixe donc aucun nombre de requêtes par ticket.

**Extraire une partie si elle a son propre résultat, sa propre preuve, sa propre livraison et une interface stable avec le reste.** Dans les autres cas :

- Mettre dans un même ticket les changements qui touchent les mêmes fichiers ou se suivent.
- Utiliser un chantier quand plusieurs étapes ont chacune un contrôle mais partent ensemble.
- Rester dans la conversation pour une série de retouches.
- Demander un avis en lecture seule uniquement si la réponse peut changer une décision.

L’outil qui crée les tickets énonce cette règle, car la conversation en lit la description à chaque fois. Un ticket contient jusqu’à 24 000 caractères et 64 fichiers. Un long ticket n’a pas à être coupé faute de place.

## 3. Architecture et responsabilités

```text
Personne ── claude-relais ── conversation de l’espace ou du projet
              │                           │ demande
              │              Lanceur Rust ├── worktree + contrôles
              │                           └── Claude Code dans Jaunt ou tmux
              │                                    │ question
              └── Fenêtre Questions ── ticket ◀────┘
                       │                  │
                réponse autorisée         ├── SQLite + événement local
                       └─▶ reprise        └── Worker + D1 + WebSocket
                                          │
                           Tableau · lecture et décisions
```

La conversation reste libre pendant qu’un agent travaille sur son ticket. L’onglet Jaunt ou la session tmux de l’agent montre le travail, et on peut y écrire. En mode standard, les permissions des outils s’acceptent ou se refusent dans ce terminal. Le mode dédié les supprime et demande un accord explicite sur le poste. Relais contrôle le [budget](guide.fr.md#ce-que-couvre-le-budget) sur la consommation relevée : une requête en cours peut le dépasser.

- **Poste.** Réglages du modèle, recettes, commandes, worktrees, journaux et notes de sujet y restent. Aucun modèle ne surveille l’heure. Un travail en arrière-plan peut continuer après la fermeture du terminal.
- **Conversation.** Elle ne voit que les projets liés sur ce poste. Un sujet nommé garde une note courte et les identifiants de ses sessions. `topics` les affiche sans modèle. Le journal garde une empreinte de chaque message. Avec `--journal`, il garde aussi le texte, sur ce poste uniquement.
- **Magasin.** Le service SQLite local et le Worker Cloudflare suivent le même contrat et passent les mêmes tests. Chaque révision d’un ticket a son événement. Une prise appartient à un compte et à un poste. Chaque changement cite la révision dont il part : deux postes ne peuvent pas prendre le même ticket. Un poste silencieux libère sa place et garde son ticket.
- **Agent.** Par défaut, c’est une session Claude Code ordinaire dans le worktree du ticket. Il reçoit le ticket tel qu’il a été écrit, la façon de poser une question et la façon de conclure. Il fait son propre plan. Le parcours guidé (`--flow guided`) ajoute un plan à approuver et des fichiers cités.
- **Contrôles.** Relais commite le travail et lance les commandes de la recette. Un test qui échouait déjà sur la base est noté et n’arrête rien. Seul un nouvel échec revient à l’agent.
- **Relecteur.** Un second agent lit les changements les plus risqués : un chemin sensible, un risque élevé, ou plus de 400 lignes de code modifiées par un agent. Après deux refus, une personne décide.
- **Navigateur.** Le tableau montre les projets que le compte peut lire. On peut y répondre à une question, approuver un plan ou une livraison, ou les renvoyer. Le démarrage du travail et l’administration restent sur un poste. Un lien vers un ticket ne donne aucun droit.

### Qui est prévenu quand un agent s’arrête ?

L’agent enregistre son travail, pose une question et quitte. Sa place dans le projet se libère pour un autre ticket. Le ticket, lui, reste sur son poste. Une question a de deux à six options et une recommandation. Un ticket peut poser deux questions, ou le nombre fixé pour le projet. Une de plus le renvoie à la rédaction, car la demande n’était pas assez claire. Avec cinq décisions en attente pour le même compte, aucun autre agent ne démarre.

Un processus local ouvre **Questions** sur le bureau et envoie une seule alerte par événement. Il attend un changement du magasin local ou un signal du magasin partagé, et n’appelle jamais de modèle. Une conversation ouverte peut présenter la décision d’elle-même. Ce tour consomme du quota.

Le même compte peut répondre depuis un autre poste. Un responsable peut trancher un choix de produit. Seul le poste qui détient le ticket reprend le travail, après vérification des droits, de la révision, de la recette, du budget et des places libres. Quand un autre compte répond, le titulaire décide du moment de la reprise, sauf si le ticket était proposé à tous. Une réponse n’approuve jamais une livraison.

Si le poste était éteint, y ouvrir `claude-relais` pour retrouver les réponses arrivées entre-temps.

[Voir où arrive une question](https://moukrea.github.io/ClaudeRelais/fr/#questions) · [Suivre un changement entre deux projets](https://moukrea.github.io/ClaudeRelais/fr/#cross-project)

### Coordonner par le magasin

Les agents ne se parlent pas. Dans un échange continu, chacun lirait des messages sans rapport avec son travail. Les tickets portent ce dont les autres ont besoin.

| Lien              | Ce qui circule                                                                      | Ce qui peut démarrer                                                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dépendance        | Le ticket attendu et, au besoin, une condition : fusion, publication ou déploiement | Le ticket dépendant, une fois la condition remplie. Relais peut vérifier une fusion. Un responsable atteste les autres étapes, pour le commit exact |
| Demande           | Un descriptif confirmé, avec son auteur et son projet d’origine                     | Un brouillon, une fois accepté par un responsable du projet destinataire. Un refus bloque le ticket demandeur                                       |
| Interface         | Un contrat de 1 200 caractères au plus, publié pour un projet                       | Seuls les tickets qui la demandent la reçoivent. Une fois retirée, elle ne sert à aucun nouveau lancement                                           |
| Chantier d’espace | Un sujet, une note courte et un ticket par projet, chacun avec sa livraison         | Une suite confirmée, avec un plafond par ticket. Le dernier test peut lire ce que les projets précédents ont livré                                  |

Chaque agent travaille dans son propre dépôt. Le magasin n’en garde aucune copie. S’il manque une décision ancienne, interroger avec `consult` le ticket qui la porte. Quand un test commun échoue, la dernière livraison s’arrête et les précédentes restent.

Aucun appel périodique ne garde un cache chaud entre deux tickets. Pendant un travail, la conversation peut envoyer quelques tours d’un mot pour garder le sien. Un script local [compte ce que consomment les messages entre sessions](development.fr.md#mesure-locale-des-échanges).

## 4. Preuves et confiance

1. **Un ticket dit ce qui le prouvera.** Il contient le projet, l’auteur, les critères et le type de preuve. Un risque découvert pendant le travail appelle une revue.
2. **Le brouillon du dossier de travail reste en place.** Chaque ticket a sa branche et son worktree. Les contrôles portent sur le commit exact, et Relais vérifie qu’ils laissent l’arbre propre. Un test qui doit d’abord échouer est gelé à son commit. Un test qui passe déjà ne reproduit pas le défaut.
3. **Par défaut, une personne approuve chaque livraison.** Deux réglages changent cela. `--auto-land` intègre les changements à faible risque, et seulement avec une commande de non-régression et une liste de chemins sensibles. `--approval checks` laisse les contrôles d’un projet approuver, avec une revue en plus pour un changement sensible. Une question, une hypothèse et un résultat visuel attendent toujours une personne.
4. **Un accord porte sur un seul commit.** Il vise l’empreinte complète. Avant de livrer, Relais vérifie de nouveau le commit, la recette, la destination et la base. Pour une livraison locale, si la base a avancé, les contrôles repassent sur un nouveau commit, qui demande son propre accord. La branche d’intégration n’avance que si rien d’autre ne l’a déplacée. Une demande de fusion garde son commit, et son hébergeur dit si elle peut encore être fusionnée.
5. **Les tests ne prouvent que ce qu’ils couvrent.** Un contrôle peut aussi échouer pour une raison étrangère. Lire le diff et les journaux d’un changement sensible. Un magasin partagé garde les preuves que déclare un poste. Si certains postes ne sont pas dignes de confiance, exiger une CI protégée et une revue externe avant la fusion.
6. **Le mode dédié est puissant.** L’accord vaut pour toutes les sessions de Relais sur le poste. Un agent ouvert a un shell : les hooks lui rappellent le contrat et ne sont pas un bac à sable. Un agent scellé peut seulement lire et modifier des fichiers. Bubblewrap isole les commandes de contrôle et coupe leur réseau. Il n’isole pas la conversation. Garder les permissions standard sur tout autre poste. Ne jamais confier un dépôt inconnu ou un accès de production à une session sans demandes de permission.

## 5. Valeurs par défaut et quand les changer

| Choix               | Valeur par défaut                                                                                                                                            | Raison                                                                                   | Quand en changer                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Taille des sessions | Résumé à 300 000 tokens pour une conversation, à 250 000 pour un agent, à 130 000 pour les deux avec Haiku 5.5. Sortie Bash coupée à 30 000 caractères       | Chaque requête lit tout le contexte. Haiku 5.5 coûte plus cher au-delà de 100 000 tokens | Un résumé perd ce dont le travail a besoin                                                                         |
| Cache               | Une heure pour une conversation, cinq minutes pour un agent. Pour les sous-agents, une heure si les derniers du dossier ont attendu assez souvent            | Une conversation attend une personne. Un agent attend rarement                           | `usage` propose une autre durée                                                                                    |
| Lancement           | Un message lance un travail ou confirme un groupe                                                                                                            | Une phrase ambiguë ne peut pas lancer une série de sessions                              | `--no-delegate` pour ne rien lancer depuis la conversation, `--auto-start` pour des tickets qui partent seuls      |
| Attente             | L’agent quitte et un processus local écoute                                                                                                                  | Une session en attente garderait une place                                               | `RELAIS_QUESTIONS` et `RELAIS_NOTIFY` si les alertes arrivent au mauvais endroit                                   |
| Reprise             | Une session continue si son cache est sans doute chaud ou son contexte petit. Sinon un agent repart du ticket et de son worktree, et la conversation demande | Réécrire un grand contexte peut coûter plus que repartir d’une note                      | La perte de contexte nuit au résultat                                                                              |
| Revue               | Risque élevé, chemins sensibles et plus de 400 lignes modifiées par un agent. Là où les contrôles approuvent seuls, ce seuil vaut pour tous les changements  | Une revue est une session entière                                                        | Un échantillon de petites livraisons montre des défauts : baisser `--review-lines`                                 |
| Livraison           | Une branche d’intégration locale, après accord                                                                                                               | La branche de base et le dossier de travail ne bougent pas                               | PR ou MR avec CI pour un dépôt partagé                                                                             |
| Isolation           | Bubblewrap pour les commandes de contrôle                                                                                                                    | Elles exécutent du code qu’un modèle vient d’écrire                                      | La renforcer avant de donner un accès de production à un agent                                                     |
| Partage             | Les tickets restent sur le poste                                                                                                                             | Une personne seule n’a pas besoin de serveur                                             | Avant de partager, choisir le compte Cloudflare, le lieu des données, les responsables et la durée de conservation |
| Code Mode           | Éteint                                                                                                                                                       | C’est une expérimentation de Claude Code                                                 | Une comparaison du même travail avec et sans ce mode                                                               |

### Ce qui reste en dehors

- **Recettes.** Le magasin ne les transporte jamais : un projet distant ne peut pas envoyer une commande à un poste. Lier chaque clone et y installer ses dépendances.
- **Branches.** Le magasin ne les copie pas. Utiliser un hébergeur Git quand deux postes travaillent sur des changements qui dépendent l’un de l’autre.
- **Une seule livraison pour plusieurs dépôts.** Un chantier d’espace livre chaque projet séparément.
- **Demandes de fusion empilées.** Une demande encore ouverte ne remplit pas une dépendance. Le ticket suivant attend la fusion.
- **Synchronisation dans les deux sens avec un outil de suivi.** Un ticket a un champ pour une référence externe et un historique d’événements. Jira ou Linear demanderaient des identifiants stables, une règle pour les conflits et une synchronisation qu’on peut relancer sans dégât.
