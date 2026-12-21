# Ce que mesure le banc

[English](README.md) · [Comprendre la consommation](https://moukrea.github.io/ClaudeRelais/fr/#savings) · [Conception](../proposal.fr.md)

## Huit tickets dans le même projet

**À la clôture du second essai, Claude Code seul a coûté 9,04 $ et Relais 0.14.0 a coûté 9,35 $.** Les quatre parcours ont réussi les huit étapes sans correction. Avec un seul passage par version et près de 14 % d’écart entre les deux témoins, ces résultats ne permettent pas de conclure à une économie.

Chaque paire part du même projet synthétique de prêt d’outils. Les demandes portent sur les règles de prêt, les pénalités de retard, les réservations, les renouvellements, une fiche à imprimer, les suspensions, un relevé et les conditions du prêt. Chaque étape doit préserver les acquis des précédentes. Les deux côtés utilisent Claude Code 2.1.353 avec Opus 5.5 et un effort élevé. Chaque témoin garde une conversation ouverte.

| Paire et session  | Requêtes | Messages saisis | Mesuré en USD | À la clôture en USD | Avec pauses, estimation en USD |
| ----------------- | -------: | --------------: | ------------: | ------------------: | -----------------------------: |
| 1 · Claude Code   |       91 |               8 |          7,95 |                7,95 |                          17,05 |
| 1 · Relais 0.13.0 |      242 |              24 |         13,21 |               13,21 |                          17,86 |
| 2 · Claude Code   |       97 |               8 |          9,04 |                9,04 |                          19,20 |
| 2 · Relais 0.14.0 |      121 |              16 |          9,14 |                9,35 |                          18,91 |

[Explorer les comparaisons](https://moukrea.github.io/ClaudeRelais/fr/#measured-cost) · [Compteurs par étape](chain.json) · [Protocole en revue](https://github.com/moukrea/ClaudeRelais/pull/28)

### Ce qui change entre les essais

- **En 0.13.0**, un agent commence chaque ticket. Ces agents font 159 requêtes (9,99 $). La conversation en ajoute 83 (3,22 $). Le total de 242 requêtes couvre les deux rôles.
- **En 0.14.0**, la conversation d’origine modifie les copies de travail des tickets. Elle effectue les 121 requêtes. Les huit échanges d’approbation représentent 19 requêtes et 0,78 $ sur les 9,14 $. Ce coût correspond à l’intervalle entre l’acceptation de chaque résultat par le banc et la fin de sa validation. Changer la façon de valider peut aussi modifier la suite de la conversation.
- **La 0.15.0** propose un formulaire pour certaines revues locales et agrandit la fenêtre de conversation par défaut. Ces deux changements sont postérieurs aux essais. Leur effet sur le coût reste à mesurer.

### Comment lire les chiffres

**Mesuré** compte une fois chaque requête distincte de toutes les sessions participantes pendant les huit étapes terminées. Le [fichier JSON](chain.json) contient les compteurs et les tarifs retenus par million de tokens. Multiplie chacune des valeurs `input`, `cache5`, `cache60`, `cacheRead` et `output` par son tarif, additionne et divise par un million. Ces équivalents API ne prédisent pas la consommation de ton abonnement.

**À la clôture** reprend les totaux écrits par Claude Code à la fermeture des sessions concernées. On y retrouve un écart de 0,2141 $ sur le parcours avec compactage. Les trois autres écarts restent sous 0,001 $. Les montants à la clôture incluent déjà les requêtes mesurées.

**Avec pauses** simule sept interruptions de plus d’une heure. Ajoute au total mesuré le contexte de la conversation (`leadLast`) à la fin de chacune des étapes 1 à 7, multiplié par l’écart entre une écriture en cache pour une heure et une lecture (8,00 $ − 0,20 $ par million de tokens). Cette estimation garde le travail identique et exclut les compactages. Aucune attente réelle n’a servi à la mesurer. Un premier calcul donnait 21,27 $ pour le second témoin en ajoutant 265 274 tokens d’une ancienne session avant la première étape. Après retrait de ces 2,07 $, il reste 19,20 $.

**Qualité et limites.** À chaque étape, le banc vérifie les exigences cumulées avec des tests cachés, lance les tests du projet et compare les fichiers distribués à une nouvelle compilation, octet par octet. Un relecteur indépendant examine les règles destinées aux adhérents à la sixième étape. Son coût est exclu des deux côtés. Le premier témoin et chacun des deux parcours Relais ont connu une interruption. Les totaux couvrent les étapes terminées et excluent les tentatives abandonnées. Les contrôles portent sur ce seul sujet. Il faut répéter les deux côtés avec la même version pour conclure.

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
