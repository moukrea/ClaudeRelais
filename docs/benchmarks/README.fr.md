# Ce que mesure le banc

[English](README.md) · [Comprendre la consommation](https://moukrea.github.io/ClaudeRelais/fr/#savings) · [Conception](../proposal.fr.md)

## Huit tickets dans le même projet

Sur deux passages par côté, huit tickets ont coûté en moyenne **9,52 $ avec Claude Code seul et 8,36 $ avec Relais 0.15.1** à la clôture des sessions. L’écart moyen est de −1,16 $ par parcours (−12,2 %). Les quatre nouveaux parcours réussissent chacun les huit étapes sans correction. Deux passages par côté sur un même projet ne permettent pas de prédire le coût sur d’autres tâches.

### Coût moyen par ticket

Les essais 1 et 2 du guide correspondent aux paires 3 et 4 des journaux. Les colonnes donnent le coût des requêtes à chaque étape, accords inclus. Le pourcentage compare les deux moyennes avant arrondi.

| Ticket              | Claude Code seul (USD) | Relais (USD) | Coût avec Relais |
| ------------------- | ---------------------: | -----------: | ---------------: |
| Règles de prêt      |                  1,218 |        1,165 |   4,4 % de moins |
| Pénalités de retard |                  1,170 |        1,049 |  10,4 % de moins |
| Réservations        |                  1,355 |        1,149 |  15,2 % de moins |
| Renouvellements     |                  0,974 |        0,791 |  18,7 % de moins |
| Fiche à imprimer    |                  0,568 |        0,583 |    2,6 % de plus |
| Suspensions         |                  1,963 |        1,562 |  20,4 % de moins |
| Relevé de compte    |                  0,819 |        0,820 |    0,2 % de plus |
| Conditions de prêt  |                  1,458 |        1,241 |  14,8 % de moins |

La fiche et le relevé coûtent un peu plus cher en moyenne. Les suspensions coûtent moins cher en moyenne, mais plus cher au second essai. Les montants par ticket excluent les frais de fermeture de la conversation.

[Explorer les comparaisons](https://moukrea.github.io/ClaudeRelais/fr/#measured-cost) · [Compteurs par étape](chain.json) · [Protocole et commandes](../../bench/README.md)

Chaque paire part du même projet synthétique de prêt d’outils. Les demandes portent sur les règles de prêt, les pénalités de retard, les réservations, les renouvellements, une fiche à imprimer, les suspensions, un relevé et les conditions du prêt. Chaque étape doit préserver les acquis des précédentes. Les deux côtés utilisent Claude Code 2.1.353 avec Opus 5.5 et un effort élevé. Chaque témoin garde une conversation ouverte.

### Les deux passages par côté en 0.15.1

Nous avons inversé l’ordre des sessions dans la paire 4 pour que chaque côté commence une fois. Le tableau suit l’ordre réel des passages. La dépense totale de 36,67 $ en équivalent API comprend 35,77 $ pour les deux côtés à la clôture et 0,90 $ pour les lectures indépendantes.

| Ordre et session | Clôture en USD | Lecteur en USD | Total en USD |
| ---------------- | -------------: | -------------: | -----------: |
| 1 · Claude Code  |         9,9936 |         0,2226 |      10,2162 |
| 2 · Relais       |         7,8799 |         0,2259 |       8,1058 |
| 3 · Relais       |         8,8425 |         0,2218 |       9,0642 |
| 4 · Claude Code  |         9,0549 |         0,2273 |       9,2822 |

**Vérifications.** À chaque étape, le banc contrôle les exigences cumulées avec des tests cachés, lance les tests du projet et compare les fichiers distribués à une nouvelle compilation, octet par octet. Au sixième ticket, un lecteur indépendant reçoit une copie anonyme du projet et vérifie les règles destinées aux adhérents. Son coût est inclus dans la dépense totale du banc et exclu des comparaisons. Les demandes, le projet de départ et les critères des huit tickets sont les mêmes que dans les deux premières paires. Le lecteur reçoit désormais sa consigne dans le message.

**Interruptions.** Dans la paire 3, le pilote du terminal s’est arrêté deux fois sur la suggestion de commande `/exit`. Après le contrôle du sixième ticket du témoin, nous avons conservé l’avis original du lecteur et vérifié la livraison à l’identique avant de reprendre au septième ticket. À la fin du parcours Relais, nous avons récupéré les comptes après la fermeture. Aucune demande n’a été répétée. Les deux correctifs du pilote concernent uniquement la fermeture des sessions. La paire 4 utilise les deux correctifs. Sur les deux paires historiques, le premier témoin et chacun des deux parcours Relais ont connu une interruption. Leurs chiffres couvrent les étapes terminées et excluent les tentatives abandonnées.

### D’où vient l’écart en 0.15.1 ?

Ces montants donnent le coût de Relais moins celui de Claude Code seul, en dollars. Une valeur négative indique une économie.

| Poste              | Paire 3 | Paire 4 | Moyenne |
| ------------------ | ------: | ------: | ------: |
| Entrées sans cache | +0,0001 | +0,0003 | +0,0002 |
| Écritures en cache | −0,5647 | −0,2025 | −0,3836 |
| Lectures du cache  | −0,4733 | +0,5409 | +0,0338 |
| Sorties            | −1,0757 | −0,5510 | −0,8133 |
| Écart à la clôture | −0,0002 | −0,0002 | −0,0002 |
| Total à la clôture | −2,1137 | −0,2125 | −1,1631 |

Claude Code seul totalise 201 requêtes. Relais en totalise 233, dont 32 liées aux accords. Sur les deux parcours réunis, Relais produit 81 333 tokens de sortie de moins. Cela explique 1,63 $ sur les 2,33 $ économisés. Dans la paire 4, les lectures du cache coûtent 0,54 $ de plus avec Relais, ce qui absorbe presque tout le gain de 0,55 $ sur les sorties.

Relais coûte moins cher sur 13 des 16 étapes comparées et plus cher sur les trois autres. Les étapes d’une même session partagent le contexte. Pour évaluer la variabilité, on dispose de deux parcours par côté.

**Les trois surcoûts** concernent la fiche à imprimer (+0,098 $), les suspensions (+0,153 $) et le relevé (+0,086 $) dans la paire 4. La même fiche coûte 0,068 $ de moins avec Relais dans la paire 3. Dans la paire 4, l’accord pour cette fiche coûte 0,088 $. Même en le retirant intégralement, à travail inchangé, il resterait environ 0,010 $ de surcoût.

**Accords dans le chat.** Sur les deux parcours avec Relais 0.15.1, les seize accords ont déclenché deux requêtes chacun. Les 5 728 015 tokens relus en cache coûtent 1,15 $, soit 86,4 % des frais d’approbation. Les compteurs `approvalTokens` permettent de vérifier ce montant. Le coût d’un accord passe en moyenne de 0,047 $ au premier ticket à 0,116 $ au dernier. Remplacer un échange dans le chat peut aussi changer la suite de la conversation.

### Comment lire les chiffres

**Mesuré** compte une fois chaque requête distincte de toutes les sessions participantes pendant les huit étapes terminées. Le [fichier JSON](chain.json) contient les compteurs et les tarifs retenus par million de tokens. Multiplie chacune des valeurs `input`, `cache5`, `cache60`, `cacheRead` et `output` par son tarif, additionne et divise par un million. Les coûts d’approbation sont déjà compris dans les totaux. Ces équivalents API ne prédisent pas la consommation de ton abonnement.

**À la clôture** reprend les totaux écrits par Claude Code à la fermeture des sessions concernées. Ils incluent déjà les requêtes mesurées ainsi que les compactages. Pour les paires 3 et 4, `order` donne l’ordre des passages et `spentUsd` additionne la clôture et le lecteur (`readerUsd`). Les moyennes et les écarts sont calculés avant arrondi.

**Avec pauses** simule sept interruptions de plus d’une heure. Ajoute au total mesuré le contexte de la conversation (`leadLast`) à la fin de chacune des étapes 1 à 7, multiplié par l’écart entre une écriture en cache pour une heure et une lecture (8,00 $ − 0,20 $ par million de tokens). Cette estimation garde le travail identique et exclut les compactages. Aucune attente réelle n’a servi à la mesurer. Un premier calcul donnait 21,27 $ pour le second témoin en ajoutant 265 274 tokens d’une ancienne session avant la première étape. Après retrait de ces 2,07 $, il reste 19,20 $.

### Rejouer le scénario

`node bench/run.mjs --side relais --case chain --out passes/r1` affiche les huit étapes sans lancer de session. Le [protocole](../../bench/README.md) couvre aussi six correctifs indépendants, onze tickets dans un dépôt et les mêmes onze dans deux dépôts. Les [contrôles en terminal](../../bench/subject/README.md#testing-the-terminal-driver) utilisent des solutions de référence et un client simulé. Seul le scénario `chain` a été mesuré ici avec un modèle.

### Historique et pauses simulées

| Paire et session  | Requêtes | Messages saisis | Mesuré en USD | À la clôture en USD | Avec pauses, estimation en USD |
| ----------------- | -------: | --------------: | ------------: | ------------------: | -----------------------------: |
| 1 · Claude Code   |       91 |               8 |          7,95 |                7,95 |                          17,05 |
| 1 · Relais 0.13.0 |      242 |              24 |         13,21 |               13,21 |                          17,86 |
| 2 · Claude Code   |       97 |               8 |          9,04 |                9,04 |                          19,20 |
| 2 · Relais 0.14.0 |      121 |              16 |          9,14 |                9,35 |                          18,91 |
| 3 · Claude Code   |      104 |               8 |          9,99 |                9,99 |                          20,33 |
| 3 · Relais 0.15.1 |      112 |              16 |          7,88 |                7,88 |                          16,75 |
| 4 · Claude Code   |       97 |               8 |          9,05 |                9,05 |                          19,28 |
| 4 · Relais 0.15.1 |      121 |              16 |          8,84 |                8,84 |                          18,30 |

### Ce qui change entre les essais

- **Paire 1, Relais 0.13.0.** Un agent commence chaque ticket. Ces agents font 159 requêtes (9,99 $). La conversation en ajoute 83 (3,22 $). Le total de 242 requêtes couvre les deux rôles.
- **Paire 2, Relais 0.14.0.** La conversation d’origine modifie les copies de travail des tickets. Elle effectue les 121 requêtes. Les huit échanges d’approbation représentent 19 requêtes et 0,78 $ sur les 9,14 $ mesurés avant la clôture. Un compactage explique l’essentiel de l’écart de 0,2141 $ à la fermeture.
- **Paires 3 et 4, Relais 0.15.1.** Relais coûte 21,2 % de moins sur la paire 3 et 2,3 % de moins sur la paire 4. Les deux passages de Relais totalisent 16 messages d’approbation et 32 requêtes sur ces échanges, soit 1,33 $ déjà inclus dans les coûts mesurés. Le pilote fixe `RELAIS_REVIEW=chat`. La fenêtre de conversation a augmenté depuis la 0.14.0, mais ces parcours ne permettent pas d’isoler son effet. Ils ne mesurent pas non plus le coût du formulaire interactif.

## Essais antérieurs

**Résultats archivés de la version 0.1.** Ces essais précèdent la CLI Rust et les sessions interactives Jaunt et tmux. Ils expliquent le choix du parcours express. Les chiffres ci-dessous ne mesurent pas la version 0.2. Pour la comparer, rejouer les mêmes scénarios avec un budget dédié et compter aussi la conversation.

## Une conversation complète

**Un correctif synthétique, trois essais appariés.** Claude Code 2.1.346, `claude-opus-5-5`, effort élevé, clone Git vierge à chaque essai. La consigne était identique dans les deux parcours de chaque paire.

> Corrige le prix dans src/prix.cjs pour garder un prix nul de zéro et renvoyer null si le prix est absent. Garde le comportement actuel quand le produit lui-même est absent. Vérifie avec les tests existants sans les modifier (node --test).

Les six correctifs sont identiques. Les [compteurs](conversation.json) ne contiennent ni code ni transcription.

| Paire | Tokens Claude Code | Tokens Relais | USD Claude Code | USD Relais |
| ----- | -----------------: | ------------: | --------------: | ---------: |
| 1     |             29 745 |        19 185 |       0,0364024 |  0,0308900 |
| 2     |             29 656 |        19 242 |       0,0345504 |  0,0318218 |
| 3     |             30 513 |        19 142 |       0,0419578 |  0,0304656 |

La médiane des trois écarts relatifs donne **35,50 % de tokens en moins et 15,14 % d’économie en équivalent API**. Les compteurs incluent les échanges complets, les lectures et écritures du cache et tous les appels de l’orchestrateur et des exécutants. Ce cas précis a bénéficié d’un cache chaud. Il ne suffit pas à valider le protocole à trois scénarios décrit plus bas.

- Même client en flux avec un programme hôte pour les confirmations, huit tours et une limite de 0,30 $ par session. Extensions personnelles, mémoire et recherche d’outils désactivées. Claude Code avait les outils de lecture, recherche, écriture et shell. Les commandes demandées ont été autorisées. Il a modifié le fichier et exécuté les tests. Il a aussi cherché des fichiers de projet absents et vérifié séparément le cas du produit manquant. Il n’a pas créé de commit.
- Relais disposait des outils de fichiers et de tickets. En mode dédié, le lanceur a transmis le fichier court et propre nommé dans le message après avoir vérifié les tickets actifs. L’orchestrateur a fourni le remplacement exact avec le ticket. Le lanceur l’a appliqué dans un worktree, testé avec Bubblewrap puis intégré localement après lecture et validation du diff. Le programme hôte a transmis cet accord via le formulaire du client. L’interface du terminal a été vérifiée séparément avec un fournisseur simulé. Aucun appel supplémentaire d’implémentation.
- Un contrôle indépendant a comparé les fichiers octet par octet et vérifié que les tests étaient intacts. Il a couvert les prix nuls, positifs, négatifs, décimaux et absents. Les deux solutions conservent l’exception en l’absence de produit. Cela ne garantit que le comportement testé.

### Quand une petite correction coûte plus cher

Sur un premier essai avec une demande plus courte, répondre « oui » dans le chat a porté le total de 19 347 à **40 265 tokens**. Avant la réutilisation de la correction, Relais en avait consommé **52 168**. Une exécution de Claude Code seul en avait consommé **29 575**. Dans un autre essai exploratoire, une commande shell a été refusée à Claude Code et Relais a aussi changé le cas du produit manquant. Les trois paires ci-dessus précisent ce cas et le vérifient séparément. Les réglages de permissions et l’état du cache variaient entre ces essais exploratoires. Leurs chiffres restent à part.

## Comparer les implémenteurs

Le 14 décembre 2026, avec Claude Code 2.1.346, modèle `claude-opus-5-5` et effort `high`, les quatre parcours ont réussi les 36 exécutions du [banc final](bench-v3.json). **L’express économise 84,76 % du volume de tokens et 64,07 % du coût équivalent API en médiane appariée** face à la même demande donnée à un implémenteur avec outils. Ces résultats portent sur neuf comparaisons de petits travaux. Ils ne mesurent ni un mois d’utilisation, ni un abonnement, ni une session interactive de plusieurs heures.

## Vérification gratuite

Depuis le dépôt installé, ces commandes relisent les chiffres sans lancer un modèle.

```bash
claude-relais report docs/benchmarks/bench-v2.json
claude-relais report docs/benchmarks/bench-v3.json
claude-relais report docs/benchmarks/bench-v3.json --json
node --test tests/metrics.test.mjs
```

| Parcours du banc final                  | Preuves | Requêtes cumulées | Tokens médians | USD médians | Durée médiane | Gain de coût face à R |
| --------------------------------------- | ------: | ----------------: | -------------: | ----------: | ------------: | --------------------: |
| T · exécution témoin avec outils        |     9/9 |                48 |         19 739 |    0,033336 |      10,591 s |               −3,15 % |
| R · même exécution avec réglages Relais |     9/9 |                49 |         19 685 |    0,032190 |       9,071 s |             Référence |
| X · ticket express, correction directe  |     9/9 |                 9 |          3 342 |    0,016463 |       6,949 s |              +64,07 % |
| V · cadrage forcé, puis implémenteur    |     9/9 |                69 |         37 354 |    0,057181 |      16,625 s |              −77,63 % |

Le signe positif représente une économie. Le calcul associe chaque essai à R pour le même cas et la même répétition, calcule `1 − mesure / référence` puis prend la médiane des rapports. Diviser deux médianes produit une statistique différente. Les neuf X représentent **30 404 tokens et 0,1557634 $**, les neuf R **219 545 tokens et 0,3880464 $**. Sur les totaux, le gain de coût est de 59,86 %. La durée médiane appariée de X baisse de 44,52 %. Un essai témoin de 115,788 secondes est conservé dans les données.

| Cas                                             | Tokens médians R | Tokens médians X | USD médians R | USD médians X |
| ----------------------------------------------- | ---------------: | ---------------: | ------------: | ------------: |
| Singulier et pluriel                            |           19 094 |            2 911 |      0,025471 |      0,008983 |
| Pagination avec bornes et immutabilité          |           19 685 |            3 342 |      0,032190 |      0,016463 |
| Normalisation et recherche dans quatre fichiers |           36 356 |            3 870 |      0,070535 |      0,024803 |

## Protocole et limites

Ces mesures archivées utilisent [les instructions et cas français d’origine](https://github.com/moukrea/ClaudeRelais/tree/57d63ca/src/local). Le banc actuel est en anglais. Le comparatif exclut la conversation interactive qui demande le travail. Pour mesurer aussi son coût, consulter `usage --relais`.

- Le [jeu de cas](../../crates/relais/resources/scenarios.json) fournit les mêmes critères aux quatre parcours. Trois répétitions par cas, ordre des parcours en rotation, dépôt et magasin neufs à chaque essai. Les tests visibles restent inchangés. Les assertions cachées sont injectées uniquement après la réponse depuis le lanceur. Elles incluent des entrées invalides, des tableaux gelés et des bornes. Les commandes tournent sous Bubblewrap. Les assertions sont cachées à l’agent pendant le travail et disponibles ici pour audit.
- Pour ces mesures, T et R utilisaient le même client non interactif avec les mêmes outils de fichiers, la même preuve et le même effort. T retire les variables Relais de durée de cache, fenêtre et sortie Bash. Les deux isolent les réglages, extensions et MCP personnels. T constitue un témoin contrôlé, loin de reproduire chaque configuration Claude Code. Les deux ont écrit en cache d’une heure dans cette série. R seul réduit très peu le volume sur ces petits cas.
- X reçoit les fichiers nécessaires et renvoie des remplacements exacts sans outils. Le lanceur borne le contexte, valide la réponse, applique sur la bonne base et exécute les preuves. Les neuf essais ont réussi dès la première requête. Le [premier banc complet](bench-v2.json), également 36/36, utilisait un implémenteur avec outils pour X. Il gagnait 21,55 % en coût et **consommait 4,59 % de tokens supplémentaires** en médiane appariée. C’est la raison du changement. Le chemin avec outils se teste avec `init --no-patch` pour un projet.
- V impose une courte session de cadrage en lecture seule, puis un implémenteur sur le ticket. Il mesure le coût de cette séparation sur des demandes modestes. Il ne valide ni n’invalide la délégation sur un chantier long. Le lanceur ne crée pas systématiquement cette première session.
- Le volume additionne entrée hors cache, lectures, écritures à 5 minutes et à 1 heure, puis sortie. Le coût reprend le champ `total_cost_usd` du CLI. Les prix de ces catégories diffèrent. Les valeurs de pic absentes du résumé CLI valent 0 dans les fichiers bruts. La comparaison ignore ces pics. Les temps incluent l’exécution et les contrôles du banc, avec les variations du service. Le coût du cadrage de V est inclus.
- [Le rapport](../../crates/relais/src/commands/report.rs) contrôle les identifiants, les paires et le coût total. Il signale les échecs et les interventions. Il exige au moins trois cas et trois répétitions de R par cas, un gain de coût d’au moins 15 % et deux fois le bruit estimé, un volume réduit et aucune durée médiane par cas dégradée de plus de 25 %. Le bruit est la plus grande médiane des écarts absolus relatifs de R à la médiane de son cas, soit 1,25 % ici. Ce filtre de décision ne constitue pas un intervalle de confiance.
- L’échantillon est petit. Le cache partagé, les variations du modèle, l’ordre et la simplicité des contrats limitent l’extrapolation. Les tests montrent l’absence de régression **sur ces assertions**. Ils ne démontrent pas l’équivalence de qualité sur des fonctions complexes, le visuel, l’exploitation ou la sécurité.

Les deux bancs complets ont consommé 1,6762154 $ et 1,5622156 $ en équivalent API. Un essai indépendant du parcours rouge puis vert a réussi avec quatre requêtes, 0,0866608 $ et deux commandes vertes. Les essais exploratoires et le pilote incomplet sont exclus des comparaisons.

## Mesurer un autre environnement

```bash
# Consomme le quota Claude. Le banc refuse un fichier de sortie existant.
claude-relais bench --real --model claude-opus-5-5 --budget 4.5 --runs 3 --output mon-banc.json
claude-relais report mon-banc.json
```

Pour un sous-ensemble, utiliser `--only singular`, `--only limits`, `--only routing` ou `--arms RX`. Les nouveaux essais s’exécutent en session interactive. Le lanceur interrompt les essais à partir de la consommation signalée par Claude Code. Une requête en cours peut dépasser le seuil. Prévoir une marge. Les fichiers contiennent des mesures par essai et le type d’exécution, sans code ni message.

`npm run test:terminal` vérifie les vrais terminaux avec un fournisseur local synthétique. Il permet de tester une reprise ou une demande de permission. Il n’établit aucun tarif. Même la taille des données envoyées ne suffit pas à prévoir le gain. Une sortie trop courte peut coûter une deuxième lecture.

Pour décider en conditions réelles, conserver un groupe de référence, contrôler la qualité à l’aveugle et comparer des changements de taille, de risque et de preuve comparables. Mesurer aussi la retouche en série, le coût des reprises, le taux de retour vers les outils, la charge de validation et les délais. Refuser toute régression de qualité, ralentissement supérieur à 25 % ou dégradation du travail direct de plus de 5 %. Entre 5 et 15 % d’économie, décider selon le temps humain réellement libéré.
