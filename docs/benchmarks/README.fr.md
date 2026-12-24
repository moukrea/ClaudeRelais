# Ce que mesure le banc

[English](README.md) · [Comprendre la consommation](https://moukrea.github.io/ClaudeRelais/fr/#savings) · [Conception](../proposal.fr.md)

## Huit tickets dans le même projet

Le résultat dépend du modèle. Avec **Opus 5.6**, sur quatre essais, huit tickets coûtent en moyenne **4,50 $ avec Claude Code seul et 3,76 $ avec Relais 0.22.7** à la clôture des sessions. Quelques prix se recoupent, mais un test statistique face à nos six passages sans Relais rend le hasard improbable (Mann-Whitney, moins de 5 %). Ces six passages coûtent de 3,92 à 5,13 $, 4,44 $ en moyenne. Par rapport à cette moyenne, l’écart est de −15,2 %. Avec **Opus 5.5**, Relais 0.22.4 les faisait pour 34,2 % de moins.

### Avec Opus 5.6, paires 13 à 16

| Paire       | Claude Code seul | Avec Relais |       Écart | Requêtes sans Relais | Requêtes avec Relais |
| ----------- | ---------------: | ----------: | ----------: | -------------------: | -------------------: |
| 13          |            5,130 |       4,091 |     −20,3 % |                   32 |                   25 |
| 14          |            3,924 |       3,671 |      −6,4 % |                   23 |                   22 |
| 15          |            4,301 |       3,757 |     −12,7 % |                   24 |                   21 |
| 16          |            4,663 |       3,533 |     −24,2 % |                   29 |                   24 |
| **Moyenne** |        **4,505** |   **3,763** | **−16,5 %** |             **27,0** |             **23,0** |

Prix en dollars, à la clôture. Voici les mêmes prix par ticket, en moyenne sur les quatre paires.

| Ticket              | Claude Code seul | Avec Relais |   Écart |
| ------------------- | ---------------: | ----------: | ------: |
| Règles de prêt      |            0,763 |       0,721 |  −5,4 % |
| Pénalités de retard |            0,555 |       0,560 |  +1,0 % |
| Réservations        |            0,533 |       0,446 | −16,4 % |
| Renouvellements     |            0,362 |       0,318 | −12,3 % |
| Fiche à imprimer    |            0,276 |       0,212 | −23,2 % |
| Suspensions         |            0,849 |       0,725 | −14,6 % |
| Relevé de compte    |            0,329 |       0,312 |  −5,3 % |
| Conditions de prêt  |            0,617 |       0,469 | −24,0 % |

Et par poste, en dollars.

| Poste                  | Claude Code seul | Avec Relais |      Écart |
| ---------------------- | ---------------: | ----------: | ---------: |
| Écritures en cache     |            1,592 |       1,384 |     −0,208 |
| Lectures du cache      |            0,717 |       0,524 |     −0,193 |
| Sorties                |            1,974 |       1,854 |     −0,120 |
| Réponses suggérées     |            0,221 |       0,000 |     −0,221 |
| **Total à la clôture** |        **4,505** |   **3,763** | **−0,742** |

- **Requêtes.** Opus 5.6 envoie d’ordinaire ensemble le code, les tests et la documentation d’un ticket, avec ou sans Relais. Le gain mesuré avec Opus 5.5 venait de là.
- **Réponses suggérées.** Relais les désactive. Elles coûtent 0,15 à 0,32 $ aux témoins, à la clôture. Sans elles, l’écart serait de −12,2 %.
- **Hasard.** Un même ticket coûte jusqu’à 0,32 $ de plus d’un essai à l’autre, du même côté. Avec les deux passages de la 0.22.6, qui demandait plus de texte par ticket, Relais coûterait 3,95 $ en moyenne, soit −11,0 % face aux six témoins, et le test ne conclurait pas.

Les quatre paires ont coûté 34,73 $, dont 1,66 $ pour les lecteurs indépendants. Deux passages tournaient à la fois sur le même poste. Claude Code seul passe en premier dans les paires 13, 15 et 16, Relais dans la paire 14.

### Avec Opus 5.5

Sur deux essais, huit tickets coûtent en moyenne **9,04 $ avec Claude Code seul et 5,95 $ avec Relais 0.22.4** à la clôture des sessions (−34,2 %). L’écart est de −36,4 % au premier essai et de −31,7 % au second. Les dix témoins mesurés avec ce modèle coûtent de 7,95 à 9,99 $, 9,17 $ en moyenne. Par rapport à cette moyenne, l’écart est de **−35,1 %**.

Relais coûte moins cher dans chacune des huit dernières paires avec ce modèle. Au total, elles coûtent 74,76 $ avec Claude Code seul et 58,52 $ avec Relais (−21,7 %). Les seize parcours réussissent les huit étapes. Un seul projet ne permet pas de prédire le coût sur d’autres tâches.

| Paire et version   | Claude Code seul (USD) | Relais (USD) | Coût avec Relais |
| ------------------ | ---------------------: | -----------: | ---------------: |
| 10 · Relais 0.22.4 |                   8,43 |         5,76 |  31,7 % de moins |
| 9 · Relais 0.22.4  |                   9,66 |         6,14 |  36,4 % de moins |
| 8 · Relais 0.22.2  |                 8,97 ² |         7,62 |  15,1 % de moins |
| 7 · Relais 0.20.0  |                   9,82 |         6,18 |  37,1 % de moins |
| 6 · Relais 0.18.3  |                 9,90 ¹ |         7,78 |  21,4 % de moins |
| 5 · Relais 0.18.1  |                   8,93 |         8,32 |   6,8 % de moins |
| 4 · Relais 0.15.1  |                   9,05 |         8,84 |   2,3 % de moins |
| 3 · Relais 0.15.1  |                   9,99 |         7,88 |  21,2 % de moins |

¹ Ce témoin a coûté 10,28 $ à la clôture. Le compte qui l’a mesuré avait sa propre mémoire en ligne, environ 12 700 tokens dans chaque requête, que Relais ne chargeait pas. Nous retirons son coût estimé, 0,38 $ (`memoryUsd`). Avant de le découvrir, nous avions publié une économie de 24,3 % pour cette paire. Le banc coupe maintenant cette mémoire des deux côtés.

² Ce témoin a coûté 9,66 $ à la clôture. Nous en retirons deux montants que le banc lui a fait payer. Le compte de Claude Code a changé pendant le deuxième ticket : la conversation a réécrit en cache 69 935 tokens qu’elle aurait relus, soit 0,55 $ (`movedTokens`). Au troisième, le banc a demandé une correction à tort, parce que son contrôle refusait une règle juste écrite avec d’autres mots, soit 0,14 $ (`wrongCorrection`). Ce contrôle accepte maintenant ces formulations. Un témoin avec Haiku avait reçu la même demande : ses 0,04 $ restent comptés dans le tableau des usages.

#### Coût par ticket, paires 9 et 10

Les colonnes donnent le coût des requêtes à chaque étape, accords inclus. Le guide montre aussi la moyenne des deux paires. Les pourcentages utilisent les montants avant arrondi.

| Ticket              | Claude Code, paire 9 | Relais, paire 9 |   Écart | Claude Code, paire 10 | Relais, paire 10 |   Écart |
| ------------------- | -------------------: | --------------: | ------: | --------------------: | ---------------: | ------: |
| Règles de prêt      |                1,127 |           0,975 | −13,4 % |                 1,163 |            1,080 |  −7,1 % |
| Pénalités de retard |                1,120 |           0,716 | −36,1 % |                 1,079 |            0,767 | −28,9 % |
| Réservations        |                1,103 |           0,827 | −25,0 % |                 1,012 |            0,693 | −31,6 % |
| Renouvellements     |                0,924 |           0,550 | −40,4 % |                 0,625 |            0,492 | −21,4 % |
| Fiche à imprimer    |                0,788 |           0,338 | −57,2 % |                 0,499 |            0,359 | −28,0 % |
| Suspensions         |                1,751 |           1,253 | −28,5 % |                 1,686 |            1,072 | −36,4 % |
| Relevé de compte    |                0,910 |           0,580 | −36,3 % |                 0,658 |            0,576 | −12,5 % |
| Conditions de prêt  |                1,525 |           0,902 | −40,9 % |                 1,313 |            0,722 | −45,0 % |

Avec la 0.22.4, les huit tickets coûtent moins cher dans les deux paires. Ces montants excluent les réponses suggérées, comptées à la clôture.

[Explorer la comparaison](https://moukrea.github.io/ClaudeRelais/fr/#measured-cost) · [Compteurs par étape](chain.json) · [Protocole et commandes](../../bench/README.md)

Chaque paire part du même projet synthétique de prêt d’outils. Les demandes portent sur les règles de prêt, les pénalités de retard, les réservations, les renouvellements, une fiche à imprimer, les suspensions, un relevé et les conditions du prêt. Chaque étape doit préserver les acquis des précédentes. Les deux côtés utilisent Claude Code 2.1.353, puis 2.1.355 dans la paire 7, 2.1.357 dans les paires 8 et 9 et 2.1.358 depuis la paire 10. L’effort est élevé, avec Opus 5.5 jusqu’à la paire 10 et Opus 5.6 ensuite. Chaque témoin garde une conversation ouverte.

### D’où venait l’écart avec Opus 5.5 depuis la 0.20 ?

Coût de Relais moins celui de Claude Code seul, en dollars. Une valeur négative indique une économie. La paire 8 garde le coût brut de son témoin.

| Poste              | Paire 7 · 0.20.0 | Paire 8 · 0.22.2 | Paire 9 · 0.22.4 | Paire 10 · 0.22.4 |
| ------------------ | ---------------: | ---------------: | ---------------: | ----------------: |
| Entrées sans cache |          −0,0004 |          −0,0002 |          −0,0003 |           −0,0003 |
| Écritures en cache |          −0,4327 |          −0,6500 |          −0,4608 |           −0,2856 |
| Lectures du cache  |          −1,9546 |          −0,5566 |          −1,5085 |           −1,2884 |
| Sorties            |          −0,8438 |          −0,5812 |          −1,1383 |           −0,6997 |
| Écart à la clôture |          −0,4149 |          −0,2536 |          −0,4066 |           −0,3951 |
| Total à la clôture |          −3,6463 |          −2,0417 |          −3,5146 |           −2,6691 |

- **Requêtes.** Depuis la 0.20.0, la première commande d’un message ouvre son ticket : le modèle n’appelle aucun outil pour cela et ne recopie rien. Les quatre parcours comptent 70, 84, 63 et 55 requêtes, contre 107, 98, 95 et 85 pour leurs témoins. Leur conversation finit à 227 000, 262 000, 237 000 et 229 000 tokens, au lieu de 294 000, 280 000, 296 000 et 274 000. L’essentiel du gain sur les lectures du cache vient de là.
- **Fichiers envoyés un par un.** Opus 5.5 écrit souvent un seul fichier par requête, et chaque requête relit toute la conversation. Dans les paires 7 et 8, 29 des 70 requêtes de Relais et 40 des 84 ne font qu’écrire un fichier de plus juste après un autre. Leurs témoins en comptent 40 sur 107 et 46 sur 98. Depuis la 0.22.4, un ticket demande d’envoyer ensemble le code, les tests et la documentation : il en reste 12 sur 63 et 15 sur 55 dans les paires 9 et 10, contre 44 sur 95 et 45 sur 85 pour leurs témoins.
- **Accords.** Depuis la 0.19.0, « J’ai relu et je valide » intègre un commit local sans aucune requête. Le banc écrit cette phrase, en anglais. Un simple « oui » prend toujours une requête.
- **Réponses suggérées.** Claude Code relit parfois toute la conversation pour suggérer en gris le message suivant. Ces requêtes n’apparaissent que dans les comptes de clôture : 0,40 à 0,41 $ par témoin. Relais les désactive depuis la 0.18.2. Sans elles, l’écart serait de −34,4 % pour la paire 7, −12,8 % pour la paire 8, −33,6 % pour la paire 9 et −28,3 % pour la paire 10.
- **Résumé préparé à l’avance.** Dans la paire 8, Relais a fait préparer un résumé de la conversation avant qu’elle ne soit pleine. Ses 0,16 $ sont comptés à la clôture.

Un ou deux passages par version ne permettent pas d’attribuer l’écart à chacun de ces changements.

**Déroulement.** Les deux côtés tournent sur le même poste et le même compte. Dans la paire 9, Relais part dix-sept minutes après son témoin. Dans la paire 10, le témoin part neuf minutes après Relais. Les deux paires ont coûté 30,83 $ : 29,99 $ pour les quatre parcours à la clôture et 0,85 $ pour les lecteurs indépendants. Un témoin arrêté après six tickets (10,72 $) est exclu : au troisième, le banc a refusé à tort sa façon d’écrire une règle, puis lui a redemandé la même correction à chaque étape.

### Les deux passages par côté en 0.15.1

En moyenne, les huit tickets ont coûté 9,52 $ avec Claude Code seul et 8,36 $ avec Relais 0.15.1 (−12,2 %).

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

**À la clôture** reprend les totaux écrits par Claude Code à la fermeture des sessions concernées. Ils incluent déjà les requêtes mesurées ainsi que les compactages. À partir de la paire 5, ils comprennent aussi les réponses suggérées. À partir de la paire 3, `order` donne l’ordre des passages et `spentUsd` additionne la clôture et le lecteur (`readerUsd`). Les moyennes et les écarts sont calculés avant arrondi.

**Avec pauses** simule sept interruptions de plus d’une heure. Ajoute au total mesuré le contexte de la conversation (`leadLast`) à la fin de chacune des étapes 1 à 7, multiplié par l’écart entre une écriture en cache pour une heure et une lecture (8,00 $ − 0,20 $ par million de tokens). Cette estimation garde le travail identique et exclut les compactages. Aucune attente réelle n’a servi à la mesurer. Un premier calcul donnait 21,27 $ pour le second témoin en ajoutant 265 274 tokens d’une ancienne session avant la première étape. Après retrait de ces 2,07 $, il reste 19,20 $.

### Rejouer le scénario

`node bench/run.mjs --side relais --case chain --out passes/r1` affiche les huit étapes sans lancer de session. Le [protocole](../../bench/README.md) couvre aussi six correctifs indépendants, onze tickets dans un dépôt et les mêmes onze dans deux dépôts. Les [contrôles en terminal](../../bench/subject/README.md#testing-the-terminal-driver) utilisent des solutions de référence et un client simulé. Six scénarios ont été mesurés avec un modèle : `chain` ici, puis `everyday`, `long`, `heavy`, `orchestration` et `backlog` [plus bas](#les-autres-façons-de-travailler). Les autres ne l’ont pas été.

### Historique et pauses simulées

| Paire et session   | Requêtes | Messages saisis | Mesuré en USD | À la clôture en USD | Avec pauses, estimation en USD |
| ------------------ | -------: | --------------: | ------------: | ------------------: | -----------------------------: |
| 1 · Claude Code    |       91 |               8 |          7,95 |                7,95 |                          17,05 |
| 1 · Relais 0.13.0  |      242 |              24 |         13,21 |               13,21 |                          17,86 |
| 2 · Claude Code    |       97 |               8 |          9,04 |                9,04 |                          19,20 |
| 2 · Relais 0.14.0  |      121 |              16 |          9,14 |                9,35 |                          18,91 |
| 3 · Claude Code    |      104 |               8 |          9,99 |                9,99 |                          20,33 |
| 3 · Relais 0.15.1  |      112 |              16 |          7,88 |                7,88 |                          16,75 |
| 4 · Claude Code    |       97 |               8 |          9,05 |                9,05 |                          19,28 |
| 4 · Relais 0.15.1  |      121 |              16 |          8,84 |                8,84 |                          18,30 |
| 5 · Claude Code    |       76 |               8 |          8,53 |                8,93 |                          18,20 |
| 5 · Relais 0.18.1  |       88 |              16 |          7,65 |                8,32 |                          17,21 |
| 6 · Claude Code    |      110 |               8 |          9,85 |               10,28 |                          20,27 |
| 6 · Relais 0.18.3  |       91 |              16 |          7,78 |                7,78 |                          17,03 |
| 7 · Claude Code    |      107 |               8 |          9,41 |                9,82 |                          19,78 |
| 7 · Relais 0.20.0  |       70 |              16 |          6,18 |                6,18 |                          14,05 |
| 8 · Claude Code    |       98 |               9 |          9,25 |                9,66 |                          18,81 |
| 8 · Relais 0.22.2  |       84 |              16 |          7,46 |                7,62 |                          16,73 |
| 9 · Claude Code    |       95 |               8 |          9,25 |                9,66 |                          18,97 |
| 9 · Relais 0.22.4  |       63 |              16 |          6,14 |                6,14 |                          14,41 |
| 10 · Claude Code   |       85 |               8 |          8,03 |                8,43 |                          17,42 |
| 10 · Relais 0.22.4 |       55 |              16 |          5,76 |                5,76 |                          13,96 |
| 11 · Claude Code   |       24 |               8 |          3,92 |                4,08 |                          11,30 |
| 11 · Relais 0.22.6 |       22 |              17 |          4,34 |                4,34 |                          12,25 |
| 12 · Claude Code   |       32 |               8 |          4,24 |                4,53 |                          11,57 |
| 12 · Relais 0.22.6 |       29 |              16 |          4,30 |                4,30 |                          12,18 |
| 13 · Claude Code   |       32 |               8 |          4,81 |                5,13 |                          13,20 |
| 13 · Relais 0.22.7 |       25 |              17 |          4,09 |                4,09 |                          11,62 |
| 14 · Claude Code   |       23 |               8 |          3,77 |                3,92 |                          10,93 |
| 14 · Relais 0.22.7 |       22 |              16 |          3,67 |                3,67 |                          10,89 |
| 15 · Claude Code   |       24 |               8 |          4,15 |                4,30 |                          11,63 |
| 15 · Relais 0.22.7 |       21 |              16 |          3,76 |                3,76 |                          10,85 |
| 16 · Claude Code   |       29 |               8 |          4,41 |                4,66 |                          12,46 |
| 16 · Relais 0.22.7 |       24 |              17 |          3,53 |                3,53 |                          10,22 |

### Ce qui change entre les essais

- **Paire 1, Relais 0.13.0.** Un agent commence chaque ticket. Ces agents font 159 requêtes (9,99 $). La conversation en ajoute 83 (3,22 $). Le total de 242 requêtes couvre les deux rôles.
- **Paire 2, Relais 0.14.0.** La conversation d’origine modifie les copies de travail des tickets. Elle effectue les 121 requêtes. Les huit échanges d’approbation représentent 19 requêtes et 0,78 $ sur les 9,14 $ mesurés avant la clôture. Un compactage explique l’essentiel de l’écart de 0,2141 $ à la fermeture.
- **Paires 3 et 4, Relais 0.15.1.** Relais coûte 21,2 % de moins sur la paire 3 et 2,3 % de moins sur la paire 4. Les deux passages de Relais totalisent 16 messages d’approbation et 32 requêtes sur ces échanges, soit 1,33 $ déjà inclus dans les coûts mesurés. Le pilote fixe `RELAIS_REVIEW=chat`. La fenêtre de conversation a augmenté depuis la 0.14.0, mais ces parcours ne permettent pas d’isoler son effet. Ils ne mesurent pas non plus le coût du formulaire interactif.
- **Paires 5 et 6, Relais 0.18.1 et 0.18.3.** Relais coûte 6,8 % de moins sur la paire 5 et 21,4 % de moins sur la paire 6, une fois retirée la mémoire en ligne de son témoin. Les accords passent toujours par le chat, avec une requête chacun.
- **Paire 7, Relais 0.20.0.** Relais coûte 37,1 % de moins. Les tickets s’ouvrent sans appel d’outil et les huit accords n’ont demandé aucune requête.
- **Paire 8, Relais 0.22.2.** Relais coûte 15,1 % de moins, les deux montants payés pour le banc retirés du témoin. Cette version donne aux tickets une liste partagée et autonome, que ce parcours n’utilise pas. Le témoin passe après Relais, sur le même poste. Un premier passage avec la 0.22.2 (7,59 $) est exclu : il chargeait les plugins du compte, son témoin non.
- **Paires 9 et 10, Relais 0.22.4.** Relais coûte 36,4 % et 31,7 % de moins. Les modifications d’un ticket partent ensemble, et le chemin du dossier de travail n’est plus répété avant chaque commande.
- **Paires 11 et 12, Relais 0.22.6, avec Opus 5.6.** En moyenne 4,32 $ avec Relais et 4,30 $ sans : pas d’écart net. Cette version ne change rien à ces tickets depuis la 0.22.4.
- **Paires 13, 14, 15 et 16, Relais 0.22.7, avec Opus 5.6.** En moyenne 3,76 $ avec Relais et 4,50 $ sans. Un ticket demande moins de texte : il ne parle plus de tests ni de documentation, et rappelle que la personne reçoit déjà les modifications. Le modèle les réaffiche moins : de 1 500 à 3 900 tokens par essai, contre 1 800 à 23 300 sans Relais. Un passage de plus s’est arrêté au septième ticket, sur un poste saturé : la base locale est restée verrouillée plus de dix secondes. La 0.22.8 corrige ce défaut.
- **Déroulement des paires 5 à 7.** Dans les paires 5 et 6, les deux côtés tournent en même temps sur le même poste. Dans la paire 7, Relais passe huit heures après son témoin. Les trois paires ont coûté 53,04 $, lecteurs compris. Trois tentatives abandonnées des paires 5 et 6 ajoutent 4,83 $ et sont exclues : un témoin arrêté par le pilote (1,20 $), un parcours avec la 0.18.2, qui perdait le cache partagé (2,53 $), et son témoin, coupé par le réseau (1,10 $).

## Les autres façons de travailler

Mesuré avec Relais 0.20.0, 0.22.4 et 0.22.7, sur Claude Code 2.1.355, 2.1.357 et 2.1.358. Quelques passages par côté donnent un ordre de grandeur, pas une preuve. Un pourcentage n’apparaît que si les deux fourchettes ne se recoupent pas et si les deux côtés ont réussi la même part des étapes. Avec un seul passage de chaque côté, il faut aussi au moins 15 % d’écart. Avec au moins quatre passages par côté, des prix peuvent se recouper si un test statistique rend le hasard improbable (Mann-Whitney, moins de 5 %).

| Usage                         | Modèle et effort |                      Claude Code seul |                           Avec Relais | Coût avec Relais | Sans réponses suggérées ni compactages |       Étapes réussies |
| ----------------------------- | ---------------: | ------------------------------------: | ------------------------------------: | ---------------: | -------------------------------------: | --------------------: |
| Demandes courtes et questions |   Opus 5.6, high | 1,48 $ (5 passages, de 1,20 à 1,61 $) | 1,15 $ (4 passages, de 1,10 à 1,23 $) |    22 % de moins |                          11 % de moins | 45 sur 45 · 36 sur 36 |
| Demandes courtes et questions |  Opus 5.6, xhigh | 1,61 $ (2 passages, de 1,55 à 1,67 $) |                    1,40 $ (1 passage) |    13 % de moins |                           6 % de moins |   18 sur 18 · 9 sur 9 |
| Demandes courtes et questions |    Opus 5.6, max |                    3,46 $ (1 passage) |                    1,97 $ (1 passage) |    43 % de moins |                          36 % de moins |     9 sur 9 · 9 sur 9 |
| Demandes courtes et questions |    Opus 5.6, low | 1,28 $ (2 passages, de 1,28 à 1,28 $) |                    1,07 $ (1 passage) |    16 % de moins |                        pas d’écart net |   18 sur 18 · 9 sur 9 |
| Demandes courtes et questions |  Fable 5.2, high |                    3,14 $ (1 passage) |                    2,78 $ (1 passage) |   non comparable |                         non comparable |     8 sur 9 · 9 sur 9 |
| Demandes courtes et questions | Sonnet 5.6, high | 0,71 $ (2 passages, de 0,69 à 0,73 $) | 0,60 $ (2 passages, de 0,60 à 0,61 $) |    15 % de moins |                        pas d’écart net | 18 sur 18 · 18 sur 18 |
| Demandes courtes et questions |   Haiku 5.5, low | 0,09 $ (2 passages, de 0,07 à 0,11 $) | 0,06 $ (2 passages, de 0,06 à 0,07 $) |   non comparable |                         non comparable | 14 sur 18 · 18 sur 18 |
| Travaux en parallèle          |   Opus 5.6, high | 2,64 $ (2 passages, de 2,39 à 2,89 $) | 2,35 $ (2 passages, de 2,25 à 2,46 $) |  pas d’écart net |                        pas d’écart net |     4 sur 4 · 4 sur 4 |
| Treize travaux en un message  |   Opus 5.6, high | 3,32 $ (2 passages, de 3,17 à 3,47 $) | 2,92 $ (2 passages, de 2,76 à 3,08 $) |    12 % de moins |                          10 % de moins |     4 sur 4 · 4 sur 4 |
| Conversation déjà lourde      |   Opus 5.6, high |                    6,42 $ (1 passage) |                    6,19 $ (1 passage) |  pas d’écart net |                        pas d’écart net |     3 sur 3 · 3 sur 3 |
| Longue conversation           |   Opus 5.6, high | 7,34 $ (2 passages, de 6,80 à 7,88 $) | 7,33 $ (2 passages, de 7,27 à 7,38 $) |  pas d’écart net |                        pas d’écart net | 34 sur 34 · 34 sur 34 |
| Huit tickets liés             |   Haiku 5.5, low | 1,13 $ (3 passages, de 1,01 à 1,22 $) |                    0,29 $ (1 passage) |    74 % de moins |                          75 % de moins |   24 sur 24 · 8 sur 8 |
| Huit tickets liés             |   Opus 5.6, high | 4,44 $ (6 passages, de 3,92 à 5,13 $) | 3,76 $ (4 passages, de 3,53 à 4,09 $) |    15 % de moins |                          11 % de moins | 48 sur 48 · 32 sur 32 |

Relais désactive les réponses que Claude Code suggère en gris. Cela explique au moins la moitié de l’écart sur les demandes courtes, sauf à l’effort max. `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false` apporte ce gain sans Relais.

- **Demandes courtes et questions.** Douze messages en neuf étapes : constats vagues, questions, changements d’avis, un push, du français. Relais réussit les neuf étapes avec chaque modèle.
- **Longue conversation.** Dix-sept étapes, avec la fenêtre de contexte ramenée à 160 000 tokens des deux côtés pour provoquer plusieurs compactages. Avec la 0.22.4, Relais y coûtait 8,21 $ en moyenne. La 0.22.7 descend à 7,33 $ : le modèle y réaffiche de 7 000 à 10 000 tokens de modifications par passage, au lieu de 35 000 à 37 000.
- **Conversation déjà lourde.** Une conversation qui contient déjà 280 000 tokens, puis deux gros changements.
- **Travaux en parallèle.** Quatre chantiers confiés aux sous-agents de Claude Code, puis une suite. Ces sous-agents font plus de la moitié du coût, et Relais n’y change rien. Les quatre témoins publiés ont coûté de 2,39 à 3,43 $ : aucune économie n’est démontrée ici.
- **Treize travaux en un message.** Une version entière demandée d’un coup, puis une demande de plus.
- **Huit tickets liés.** Le parcours détaillé plus haut. Le tableau compte tous les témoins mesurés avec le même modèle. Haiku, à l’effort le plus bas, coûte cinq fois plus cher au-delà de 100 000 tokens de contexte, un seuil que le parcours avec Relais ne franchit pas.

Deux passages sont exclus, un de chaque côté : le compte de Claude Code y a changé en route, ce qui réécrit le contexte en cache. Il s’agit d’un témoin des treize travaux (128 434 tokens réécrits, 4,34 $ à la clôture) et d’un passage de Relais sur les travaux en parallèle (81 287 tokens, 2,90 $).

« Sans réponses suggérées ni compactages » compare les seules requêtes des transcriptions. Les [compteurs de chaque passage](usages.json) sont publiés, étapes ratées comprises. Ceux que des passages plus récents remplacent y restent, sous `earlier`. Les deux côtés n’ont ni plugin ni mémoire en ligne. Ils passent sur le même poste, à quelques heures d’écart.

### Une liste laissée à deux postes

La même version de treize changements, demandée en un message, puis laissée à deux postes sans personne au clavier. Opus 5.6, un passage par ligne, [compteurs](list.json) compris.

| Façon de faire                                           |       Coût | Dont la conversation |  Durée | Critères remplis |
| -------------------------------------------------------- | ---------: | -------------------: | -----: | ---------------: |
| Relais 0.22.0, un ticket demandé pour chaque changement  |     7,52 $ |               0,89 $ | 19 min |        62 sur 62 |
| Relais 0.22.0, au choix de la conversation : 13 tickets  |     8,26 $ |               0,89 $ | 21 min |        62 sur 62 |
| Consigne de la 0.22.2, au choix : 4 tickets              |     5,52 $ |               0,93 $ | 14 min |        62 sur 62 |
| Relais 0.22.8, au choix : 4 tickets                      |     5,23 $ |               0,73 $ | 15 min |        62 sur 62 |
| Relais 0.22.9, au choix : 3 tickets                      |     3,87 $ |               0,69 $ | 11 min |        62 sur 62 |
| **Relais 0.22.10, au choix : 2 tickets**                 | **3,41 $** |               0,53 $ | 11 min |        62 sur 62 |
| Claude Code seul, une session par changement, à la suite |     8,46 $ |                    – | 22 min |        62 sur 62 |

Depuis la 0.22.2, la conversation met dans un seul ticket ce qui change les mêmes fichiers ou se suit. Elle garde un ticket par sujet si tu le demandes. D’autres listes, écrites sur le même message sans être exécutées, le confirment : onze tickets les deux fois avec la 0.22.0, trois les deux fois avec la nouvelle consigne, et treize quand le message les demande un par un.

**Un long ticket coûte moins cher que deux moitiés.** Huit des treize changements se suivent dans les mêmes fichiers. Ils ont coûté 4,00 $ en deux tickets avec la 0.22.8, et 2,68 $ en un seul avec la 0.22.9 : une session de moins relit le projet, et il y a une relecture de moins à payer. Deux choses les faisaient encore séparer :

- Un ticket s’arrêtait à 12 000 caractères et 32 fichiers. Il en accepte 24 000 et 64 depuis la 0.22.9.
- La règle était dans la compétence de Relais, que Claude n’ouvre pas toujours, et ne disait rien de la longueur. Une liste sur treize, écrite sans l’ouvrir, comptait encore treize tickets. Depuis la 0.22.10, la règle est dans l’outil qui crée les tickets, lu à chaque fois.

Les quatre listes écrites avec la 0.22.10 gardent ces huit changements dans un seul ticket. Deux autres, écrites sans la compétence, comptent deux et trois tickets.

**Une seule conversation reste moins chère.** Le même message y a coûté 2,48 et 2,87 $ avec Relais 0.22.4, 2,95 et 3,18 $ sans, à un effort plus élevé : une seule session lit le projet. Une liste libère la conversation, se partage entre plusieurs postes ou attend une date. Elle ne sert pas à dépenser moins.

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
