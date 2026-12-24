# Claude Relais · proposition de refonte

**Garder la conversation pour piloter, rendre le ticket peu coûteux pour exécuter.** Le premier choix dépend de ce qui doit rester après le tour. Un échange, une réponse ou trois retouches sur la même vue profitent du contexte en place. Une modification qu’on peut nommer, tester et livrer mérite un ticket, même si son implémentation tient en une ligne.

[English](proposal.md) · [Proposition interactive](https://moukrea.github.io/ClaudeRelais/proposal.fr.html) · [Démonstration](https://moukrea.github.io/ClaudeRelais/fr/#demo) · [Consulter les chiffres](benchmarks/README.fr.md) · [Essayer](guide.fr.md) · [Déployer le magasin](cloudflare.fr.md)

## 1. Un lancement depuis le bon dossier

Dans un projet ou un sous-dossier, `claude-relais` ouvre l’orchestrateur du projet. À la racine de l’espace, il travaille sur ses projets accessibles liés ici. Une demande de réalisation peut ouvrir et lancer un ticket. L’option `--no-delegate` coupe ce lancement. Une fenêtre dédiée présente les questions. On peut aussi y répondre dans la conversation et y valider une livraison. Une livraison est liée au commit vérifié, une publication distante exige un accord de publication.

La version précédente distinguait déjà le travail piloté du travail confié. Une petite correction pouvait rester dans la conversation avec une note de sujet. Le manque concernait les petites corrections **à suivre comme de vrais tickets**. Envoyer chacune à un lead, à un éclaireur puis à un implémenteur aurait ajouté des démarrages, des instructions et des relectures.

La refonte sépare le coût du modèle de la traçabilité. La CLI valide les critères, enregistre le ticket, le réserve et prépare le worktree sans payer un tour de coordination. Le modèle sert seulement à la décision ou à l’écriture qui le justifie. Un seul numéro suit la correction, le recours aux outils, les tests, les questions, la revue et la livraison.

| Situation                                  | Premier choix                                                      | Coût évité                                                          | Quand élargir                                                                |
| ------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Question, incident, retouches en chaîne    | Conversation `claude-relais`, ou `--direct` sans les outils Relais | Démarrages et dossiers répétés                                      | Détacher une unité quand son contrat est clair                               |
| Changements liés que tu suis               | Un ticket par résultat dans la conversation (`here`)               | Relectures du projet dans des sessions neuves                       | Déléguer si tu veux passer à autre chose                                     |
| Correction isolée et testable              | Ticket express dans la conversation, ou `quick`                    | Cadrage par un autre modèle, liste d’outils et lectures successives | Si le périmètre manque, si un remplacement est ambigu ou si la preuve échoue |
| Travail autonome plus large                | Demande de réalisation, ou `ticket` puis `go`                      | Relecture de la conversation complète                               | Question précise si un choix produit manque                                  |
| Changements interdépendants, une livraison | `bundle` dans un dépôt                                             | Refaire le cadrage et demander plusieurs accords de livraison       | Revue des étapes sensibles et preuve d’ensemble                              |
| Projets distincts                          | Lier les tickets dans le chat ou valider un chantier d’espace      | Coordination permanente de plusieurs agents                         | Prévoir une preuve commune pour un résultat partagé                          |
| Suivi ou tri                               | `status`, `inbox`, `triage`, `stats` et navigateur                 | Modèle réveillé uniquement pour lire un état                        | Ouvrir une session seulement s’il faut raisonner                             |

Si l’orchestrateur a déjà la solution complète sur un petit fichier, il joint le remplacement à la création du ticket. Le lanceur vérifie l’objet Git, l’extrait exact et le worktree avant les contrôles habituels. Le formulaire local peut recueillir un accord sans nouveau tour de conversation. Le ticket, la prise et la preuve restent en place.

Le chemin express à une requête accepte entre un et cinq fichiers suivis, explicitement désignés, avec un maximum de 7 200 caractères pour les fichiers et conventions applicables. Il exclut les dépendances, les reprises, les choix déjà ouverts, le risque élevé et les preuves visuelles ou rouge puis vert. Il vérifie l’unicité des remplacements, leur absence de recouvrement, le contenu d’origine et le commit avant d’écrire. L’implémenteur classique peut reprendre ce même ticket dans le même worktree. Un résultat vert reste soumis aux règles de livraison du projet.

## 2. La taille d’un ticket ne se décide pas au compteur

L’ancien calcul proposait un optimum théorique vers 40 requêtes, puis vers 50 à 70 en ajoutant les frais de passage de relais. Une approximation éclaire la règle. Pour un travail de `N` requêtes réparti en lots de `n`, avec un coût fixe `F` par lot et une croissance marginale `g` du coût de contexte, on obtient une composante `N × (F / n + g × (n − 1) / 2)`. Son minimum est voisin de `√(2F / g)`. Une remise en cache après une pause, une revue ou un test rouge changent ces constantes.

Ce modèle compare des découpages d’un travail qu’on sait déjà découper. Il ne justifie ni de grossir un petit ticket ni de tronçonner une demande cohérente au soixantième appel. Une requête peut suffire si le lanceur porte le coût fixe. Une fonctionnalité de 150 requêtes peut rester d’un seul tenant si ses morceaux ne se vérifient pas séparément.

**Règle de découpage** — Extraire une partie si elle possède son résultat, sa preuve, son point de livraison et une interface stable avec la suite. Employer un chantier si plusieurs preuves locales sont utiles et qu’une seule livraison est requise. Conserver le contexte courant en cas de retouches itératives répétées. Demander un avis en lecture seule quand la réponse peut changer une décision.

## 3. Ce que montrent les essais

**Huit tickets liés.** Les [paires d’essais](benchmarks/README.fr.md) partent du même projet de prêt d’outils. Chaque parcours réussit les huit étapes. Avec Opus 5.6, les huit tickets coûtent en moyenne **4,50 $ avec Claude Code seul et 3,76 $ avec Relais 0.22.7**. Avec Opus 5.5, Relais 0.22.4 les faisait pour 5,95 $ au lieu de 9,04 $. Sur les huit dernières paires avec ce modèle, l’économie est de 21,7 % et varie de 2,3 % à 37,1 %. Un seul projet ne suffit pas à généraliser.

**Accord local.** Depuis la 0.18.1, un accord dans le chat déclenche une seule requête. Depuis la 0.19.0, « J’ai relu et je valide » n’en demande aucune : les huit accords du dernier parcours n’ont rien coûté. Depuis la 0.15.0, un formulaire peut recueillir un accord explicite sur un commit local à faible risque. Pour une modification de plusieurs lignes faite ici, la revue complète s’ouvre dans le navigateur du poste. Sans navigateur ou formulaire, la conversation reprend la revue. L’effet sur le coût reste à mesurer.

**Mesures archivées de la version 0.1.** Elles précèdent les sessions interactives de la version Rust. Il faut les refaire pour chiffrer le gain actuel.

**Conversation comprise.** Trois essais appariés d’un seul correctif synthétique de prix donnent 35,50 % de tokens et 15,14 % d’équivalent API en moins face à Claude Code seul, cache chaud et accord court. Les correctifs sont identiques. Un essai avec accord dans le chat a consommé plus de tokens que Claude Code seul. Mesurer tout le parcours avant de généraliser.

**Exécution seule.** Sur trois tâches synthétiques, chaque parcours a réussi ses neuf essais. Face à R, la correction express X réduit les tokens de 84,76 % et le coût de 64,07 % en médiane appariée. Le cadrage systématique V augmente le coût de 77,63 %. La première variante X avec outils réduisait le coût de 21,55 % et augmentait le volume de 4,59 %. [Résultats, protocole, cas et limites](benchmarks/README.fr.md).

Pour un premier calcul à l’échelle d’une journée, prendre la fraction **des dépenses** correspondant aux changements express admissibles, avant optimisation. Si chaque retour aux outils ajoute le coût moyen d’une implémentation complète, le gain quotidien simulé est `part admissible × (59,86 % − taux de retour)`. Exemple avec 20 % des dépenses admissibles et 10 % de retours, environ 10 % du total. Les autres travaux sont supposés inchangés. Cette estimation peut devenir négative. Une reprise complète peut coûter davantage que l’implémentation initiale.

Cette hypothèse doit céder devant les résultats locaux. Mesurer les coûts du cadrage et des essais échoués, la longueur de contexte, les reprises, la qualité à l’aveugle et le temps de validation humaine. Le tableau de bord additionne des consommations observées. Aucune économie fictive n’est créditée à un ticket. L’équivalent API n’indique pas exactement l’évolution d’un quota d’abonnement.

## 4. Architecture et responsabilités

```text
Toi ── claude-relais ── conversation de l’espace ou du projet
         │                           │ demande ciblée
         │             Lanceur Rust ├── worktree + tests
         │                           └── Claude Code dans Jaunt ou tmux
         │                                    │ question
         └── Fenêtre Questions ── ticket ◀────┘
                  │                  │
           réponse autorisée        ├── SQLite + événement local
                  └─▶ reprise       └── Worker + D1 + WebSocket
                                     │
                      Tableau · lecture et décisions en attente
```

Tu peux continuer à discuter avec l’orchestrateur pendant qu’un agent travaille sur son ticket. Son onglet Jaunt ou sa session tmux permet de suivre le travail et de taper une consigne. En mode standard, les permissions se valident ou se refusent dans ce terminal. Le mode dédié demande un accord explicite sur le poste. Les [seuils de coût](guide.fr.md#ce-que-couvre-le-budget) dépendent des relevés reçus. Une requête en cours peut les dépasser.

- **Poste** — La configuration du modèle, la recette, les commandes, les dossiers d’exécution, les journaux, les worktrees et les notes de sujet restent locaux. Un processus gère l’exécution demandée. Aucun modèle ne surveille le temps. Une commande d’arrière-plan peut continuer après la fermeture du terminal.
- **Conversation** — Un sujet nommé garde une note courte et ses identifiants de session. `topics` permet de les consulter et de préparer une reprise sans modèle. Le journal conserve les empreintes des messages par défaut. `--journal` conserve aussi le texte sur ce poste. Les outils MCP limitent la vue aux projets liés. Pour un second avis, le consultant ouvre une session en lecture seule sur le même ticket. Relais présente la limite de coût avant le lancement. Les critères et les retours priment sur un transcript complet.
- **Magasin** — Le service Rust pour SQLite et le Worker pour D1 vérifient le même contrat de tickets. Un événement est inscrit avec chaque révision. La prise appartient à un compte et à un poste. La version, les dépendances et un index unique empêchent la double prise. Une attente libère l’exécution du projet tout en conservant la prise. Une perte de signal n’attribue jamais le travail à un autre.
- **Implémenteur** — Il reçoit la demande, les critères, les extraits utiles, les décisions et les preuves disponibles. Il peut demander une clarification. Les outils éditent les fichiers du worktree. Les commandes de test sont fournies par la recette locale. Le modèle ne choisit pas sa commande de publication.
- **Relecteur** — Une session distincte intervient au risque haut, sur le diff et les critères. Un premier refus permet une correction, le suivant renvoie la décision à la personne. Le lanceur redétermine le risque à partir des fichiers réellement modifiés. Sur le parcours guidé (`--flow guided`), retirer des lignes de tests existants ou sortir du périmètre engage aussi la revue. Le diff peut y passer en plusieurs morceaux. Sa transmission incomplète ou une modification binaire impose une relecture humaine liée au SHA.
- **Navigation** — Un compte ne voit que ses projets. Un espace est un filtre de regroupement, les droits sont portés par le projet. Une session web consulte, et tranche une question, un plan ou une livraison en attente avec les droits de son compte. Le travail, la livraison et l’administration restent sur un poste. Un lien partagé vers un ticket ne transporte aucun droit.

### Qui est prévenu quand l’agent s’arrête ?

L’agent sauvegarde sa progression et rend le projet disponible. La prise reste sur son poste. Relais conserve une question, deux à quatre options et une recommandation. Au troisième blocage, le ticket revient en clarification. Cinq décisions en attente suspendent les nouveaux départs.

Le service local ouvre **Questions** sur le bureau et envoie une seule alerte par événement. Dans le terminal, il peut afficher le texte et les choix numérotés. Il attend une modification validée de la base, signalée par le système de fichiers ou par WebSocket authentifié. Le service fonctionne sans modèle. Un chat ouvert peut consommer du quota pour présenter une décision et maintenir son contexte en cache. Le tableau a son propre abonnement.

Un même sujet peut traverser plusieurs projets. La boîte de réception suit les droits et chaque message concerné peut recevoir jusqu’à dix changements résumés. Le titulaire répond aux questions techniques. Un responsable peut trancher un choix produit. Le même compte peut répondre depuis un autre poste. Seul le poste d’origine peut reprendre automatiquement, après vérification des droits, du périmètre, de la révision, du budget et de la capacité disponible. La décision d’un autre compte reste sur le ticket jusqu’à la reprise par le titulaire, sauf si le ticket était proposé à tous.

Une attente gérée peut survivre à la fermeture de la conversation. Après extinction du poste, relancer `claude-relais` sur celui-ci pour retrouver les décisions en attente. Répondre ne valide jamais la livraison.

[Voir les cinq canaux](https://moukrea.github.io/ClaudeRelais/fr/#questions) · [Essayer sur deux projets](https://moukrea.github.io/ClaudeRelais/fr/#cross-project)

### Coordonner par le magasin

| Lien              | Ce qui circule                                                                                | Ce qui démarre                                                                                                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dépendance        | Un ticket attendu et éventuellement une condition de fusion, de publication ou de déploiement | Le ticket devient éligible quand la condition est remplie. La synchronisation peut vérifier une fusion. Les autres étapes nécessitent une attestation du responsable sur le commit livré. |
| Demande           | Un descriptif confirmé, le compte et le projet source                                         | Un responsable du projet destinataire trie un brouillon. Un refus bloque la source.                                                                                                       |
| Interface         | Un contrat de 1 200 caractères au plus, publié pour un consommateur                           | Seuls les tickets qui la demandent chargent la fiche. Son retrait empêche de nouveaux lancements avec cette interface.                                                                    |
| Chantier d’espace | Un sujet, une note courte et un ticket livré séparément par projet                            | Une séquence confirmée, chaque ticket avec son plafond. Le test final peut lire les versions livrées de tous les projets précédents.                                                      |

Le code reste sur les postes. Les agents n’échangent pas de flux de messages entre sessions. S’il manque une décision historique, une consultation ciblée peut retrouver la réponse. Entre deux tickets, aucun appel périodique ne maintient le cache chaud. Pendant un travail, quelques tours d’un mot peuvent le rafraîchir. Un échec du test d’ensemble bloque la dernière livraison et laisse les précédentes en place.

Pour mesurer le volume associé aux échanges, compter les envois et les premières requêtes après réception, dédupliquer leur union et isoler les lectures de cache. Une économie se vérifie séparément, sur des essais appariés avec les mêmes critères. [Reproduire le décompte](development.fr.md#mesure-locale-des-échanges).

## 5. Contrat de qualité et limites de confiance

1. Un ticket contient un projet, une origine, un résultat observable et un type de preuve. Sur le parcours guidé, un périmètre absent entraîne le risque haut et un plan sensible demande un accord avant implémentation. Une découverte tardive de risque impose une revue et un accord de livraison.
2. Chaque ticket travaille sur une branche séparée. Les fichiers non commités du checkout principal restent en place. Le lanceur enregistre l’état vérifié avant de lancer les commandes et s’assure que le travail est resté propre. Un test rouge est gelé au commit correspondant. Un test qui passe déjà ne démontre pas le défaut.
3. La recette doit donner une non-régression, des chemins sensibles et un accord explicite d’intégration automatique pour livrer sans intervention au risque bas. Le visuel ou une hypothèse exigent une validation. Un risque élevé, une recette incomplète ou une publication de forge aussi, sauf si le projet laisse ses contrôles valider (`--approval checks`). Une étape intermédiaire de chantier reste sur sa branche privée. La validation finale rassemble les hypothèses.
4. L’accord porte sur un SHA complet. Le lanceur vérifie le commit, la recette, la destination et la base avant livraison. La branche locale d’intégration avance par comparaison atomique de sa valeur précédente. Une base avancée impose de refaire la preuve. Une fusion sur forge doit correspondre à la demande, à la base et au commit lus.
5. Les contrôles sont utiles si les tests couvrent les critères. Un refus de test peut avoir une cause étrangère au défaut. Relire le diff et les journaux pour les cas sensibles. Le service distant conserve des preuves déclarées par le poste. Une équipe qui ne fait pas confiance à ses postes doit imposer une CI protégée et une revue externe avant fusion.
6. L’accord de poste dédié vaut pour les sessions créées par Relais. Le contournement des permissions est puissant. Un agent ouvert est une session Claude Code ordinaire : les hooks tiennent seulement le contrat du ticket. Un agent scellé y ajoute une liste d’outils. Bubblewrap isole les commandes de preuve, pas l’ensemble de la conversation. Rester en mode standard sur un poste non dédié. Ne jamais confier de dépôt inconnu ou d’accès de production à un agent sans permissions.

## 6. Décisions recommandées

| Question                          | Choix livré ou recommandé                                                                                                                                           | Quand revoir                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Réglages des sessions             | Modèle et effort de Claude Code, fenêtre de 300 000 pour la conversation et 250 000 pour l’implémenteur, sorties Bash à 30 000 caractères                           | Si les compactages coûtent plus que les relectures évitées                                                                    |
| Cache                             | Une heure pour la conversation. Cinq minutes pour les corrections ponctuelles et les sous-agents, une heure pour ceux qui attendent souvent. Ajustement par profil  | Lire la durée proposée par `usage` sur 30 jours                                                                               |
| Vérifier avant une généralisation | Banc synthétique contrôlé puis pilote réel sur projet volontaire                                                                                                    | Obtenir un budget séparé et vérifier la confidentialité des données réelles                                                   |
| Continuer la voie confiée         | Activée dans la conversation, un lancement ou une confirmation de groupe par message                                                                                | Suivre les départs injustifiés, les arrêts et le coût complet, conversation comprise                                          |
| Seuil d’adoption                  | Au moins 15 % d’économie, deux fois le bruit, volume de tokens inférieur et aucune régression de preuve                                                             | Entre 5 et 15 %, arbitrer selon le temps humain. Rejeter une dégradation du direct de plus de 5 % ou du délai de plus de 25 % |
| Attente                           | Un processus local reçoit les événements. L’agent s’arrête. Le chat peut se relancer et consommer du quota.                                                         | Vérifier les reconnexions, alertes manquantes et doubles reprises                                                             |
| Fin de session                    | Aucun compactage systématique. Reprise probable à chaud ou sous 100 000 tokens. Au-delà, note et dossier frais pour le worker, choix explicite pour la conversation | Si la perte de contexte dégrade les preuves                                                                                   |
| Revue                             | Tickets à risque élevé, chemins sensibles, et plus de 400 lignes de code modifiées par un agent ou là où les contrôles valident seuls                               | Contrôler manuellement un échantillon de livraisons à risque faible                                                           |
| Livraison                         | Branche d’intégration locale par défaut. PR ou MR explicite sur un dépôt partagé avec CI. Fusion humaine                                                            | Ne considérer une fusion automatique qu’avec droits, tests et politique de déploiement propres au dépôt                       |
| Isolation                         | Commandes de recette sous Bubblewrap. Les projets d’exploitation sensibles restent pilotés                                                                          | Bac à sable renforcé avant toute délégation sur données de production                                                         |
| Dépôts et diffusion               | Code public sous licence MIT. Les tickets restent sur le poste par défaut.                                                                                          | Choisir le compte Cloudflare, la résidence des données, les responsables et la rétention avant ouverture                      |
| Code Mode                         | Éteint, expérimentation isolée seulement                                                                                                                            | Rejouer le même banc avec et sans le mode                                                                                     |
| Intégrations                      | Champ de référence externe, historique et API versionnable                                                                                                          | Jira et Linear viendront avec un identifiant externe stable, une gestion des conflits et une synchronisation idempotente      |

## 7. Périmètre du pilote

Le pilote inclut le suivi partagé, la migration locale, le tableau de bord, les permissions et les alertes. Dans un dépôt, un chantier regroupe les étapes en une livraison. Dans un espace, chaque projet a sa livraison. Un échec du test commun bloque la dernière et conserve les précédentes. Les recettes restent locales pour empêcher un projet distant de distribuer une commande shell. Relier explicitement un clone et y installer ses dépendances. Les branches locales ne sont pas répliquées par le magasin. Sur deux postes, préférer une forge pour les travaux dépendants.

Les demandes de fusion empilées, le suivi permanent des pipelines, les chantiers atomiques multi-dépôts et la synchronisation bidirectionnelle ne font pas partie du pilote. La fusion automatique et la reprise après renouvellement du quota existent, désactivées par défaut (`init --merge`, `init --auto-start` avec le service). Chaque dépendance attend l’étape convenue, de la livraison locale au déploiement attesté. Les commandes `sync` et `queue` sont explicites. Une limite de budget est appliquée au lancement des modèles, le fournisseur peut encore annoncer un dépassement au dernier tour.

Sur une semaine volontaire, consigner le périmètre et les preuves avant travail. Comparer les retouches, les tâches confiées et les reprises avec des références séparées. Exiger zéro travail perdu, une qualité au moins égale et une file d’intervention soutenable. Détecter un écart sur les tests cachés ou une perte de contexte coûteuse suffit à suspendre le parcours concerné.
