# Ce que mesure le banc

[English](README.md) · [Comprendre la consommation](https://moukrea.github.io/ClaudeRelais/fr/#savings) · [Conception](../proposal.fr.md)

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

- Le [jeu de cas](../../src/local/cases.ts) fournit les mêmes critères aux quatre parcours. Trois répétitions par cas, ordre des parcours en rotation, dépôt et magasin neufs à chaque essai. Les tests visibles restent inchangés. Les assertions cachées sont injectées uniquement après la réponse depuis le lanceur. Elles incluent des entrées invalides, des tableaux gelés et des bornes. Les commandes tournent sous Bubblewrap. Les assertions sont cachées à l’agent pendant le travail et disponibles ici pour audit.
- T et R lancent le même CLI non interactif avec les mêmes outils de fichiers, la même preuve et le même effort. T retire les variables Relais de durée de cache, fenêtre et sortie Bash. Les deux isolent les réglages, extensions et MCP personnels. T constitue un témoin contrôlé, loin de reproduire chaque configuration Claude Code. Les deux ont écrit en cache d’une heure dans cette série. R seul réduit très peu le volume sur ces petits cas.
- X reçoit les fichiers nécessaires et renvoie des remplacements exacts sans outils. Le lanceur borne le contexte, valide la réponse, applique sur la bonne base et exécute les preuves. Les neuf essais ont réussi dès la première requête. Le [premier banc complet](bench-v2.json), également 36/36, utilisait un implémenteur avec outils pour X. Il gagnait 21,55 % en coût et **consommait 4,59 % de tokens supplémentaires** en médiane appariée. C’est la raison du changement. Le chemin avec outils se teste avec `init --no-patch` pour un projet.
- V impose une courte session de cadrage en lecture seule, puis un implémenteur sur le ticket. Il mesure le coût de cette séparation sur des demandes modestes. Il ne valide ni n’invalide la délégation sur un chantier long. Le lanceur ne crée pas systématiquement cette première session.
- Le volume additionne entrée hors cache, lectures, écritures à 5 minutes et à 1 heure, puis sortie. Le coût reprend le champ `total_cost_usd` du CLI. Les prix de ces catégories diffèrent. Les valeurs de pic absentes du résumé CLI valent 0 dans les fichiers bruts. La comparaison ignore ces pics. Les temps incluent l’exécution et les contrôles du banc, avec les variations du service. Le coût du cadrage de V est inclus.
- [Le rapport](../../src/local/report.ts) contrôle les identifiants, les paires et le coût total. Il signale les échecs et les interventions. Il exige au moins trois cas et trois répétitions de R par cas, un gain de coût d’au moins 15 % et deux fois le bruit estimé, un volume réduit et aucune durée médiane par cas dégradée de plus de 25 %. Le bruit est la plus grande médiane des écarts absolus relatifs de R à la médiane de son cas, soit 1,25 % ici. Ce filtre de décision ne constitue pas un intervalle de confiance.
- L’échantillon est petit. Le cache partagé, les variations du modèle, l’ordre et la simplicité des contrats limitent l’extrapolation. Les tests montrent l’absence de régression **sur ces assertions**. Ils ne démontrent pas l’équivalence de qualité sur des fonctions complexes, le visuel, l’exploitation ou la sécurité.

Les deux bancs complets ont consommé 1,6762154 $ et 1,5622156 $ en équivalent API. Un essai indépendant du parcours rouge puis vert a réussi avec quatre requêtes, 0,0866608 $ et deux commandes vertes. Les essais exploratoires et le pilote incomplet sont exclus des comparaisons.

## Mesurer un autre environnement

```bash
# Consomme le quota Claude. Le banc refuse un fichier de sortie existant.
claude-relais bench --real --model claude-opus-5-5 --budget 4.5 --runs 3 --output mon-banc.json
claude-relais report mon-banc.json
```

Restreindre le protocole avec `--only singular`, `--only limits`, `--only routing` ou `--arms RX`. Le lanceur arrête de démarrer des essais avant le plafond et borne chaque appel. Le CLI peut annoncer le coût après une réponse. Prévoir une marge. Les fichiers de résultats contiennent des mesures agrégées par essai et peuvent être archivés sans le code ni les messages.

`node scripts/probe-claude.mjs` exerce le binaire réel avec une configuration synthétique, une clé factice et un serveur local. Il vérifie les outils autorisés, l’édition dans le worktree, la protection des tests gelés, la reprise, la correction express sans outil et la revue d’un diff long. Une sortie Bash déterministe est passée de 18 340 à 2 330 octets sérialisés sur deux postes avec ce CLI. Les tailles des instructions et schémas d’outils approchent 68 300 octets en conversation, 65 900 en `--direct` et 5 100 en express. **Les octets mesurent uniquement la taille du contenu sérialisé.** Une sortie trop courte peut coûter une deuxième lecture. Conserver les lignes utiles et le fichier de preuve.

Pour décider en conditions réelles, conserver un groupe de référence, contrôler la qualité à l’aveugle et comparer des changements de taille, de risque et de preuve comparables. Mesurer aussi la retouche en série, le coût des reprises, le taux de retour vers les outils, la charge de validation et les délais. Refuser toute régression de qualité, ralentissement supérieur à 25 % ou dégradation du travail direct de plus de 5 %. Entre 5 et 15 % d’économie, décider selon le temps humain réellement libéré.
