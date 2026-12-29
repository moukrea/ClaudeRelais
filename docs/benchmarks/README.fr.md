# Ce que mesurent les essais

[English](README.md) · [Les résultats dans le guide](https://moukrea.github.io/ClaudeRelais/fr/#savings) · [Refaire les essais](../../bench/README.md)

Les mêmes messages sont tapés dans Claude Code seul, puis dans Relais, avec le même modèle et le même effort. Des tests cachés vérifient le travail à chaque étape. Cette page compare ce que les conversations ont coûté.

## Résultats

Relais 0.22.10 coûte moins cher dans 10 des 15 situations mesurées, de 13 % à 75 %. Dans 3 autres, l’écart est trop petit ou trop variable pour conclure. Dans les 2 dernières, Claude Code seul a manqué des étapes et Relais aucune : leurs prix ne se comparent pas.

Mesuré avec Relais 0.22.10, sur Claude Code 2.1.355, 2.1.357 et 2.1.358. Quelques passages par côté donnent un ordre de grandeur, pas une preuve. Un pourcentage n’apparaît que si les deux fourchettes ne se recoupent pas et si les deux côtés ont réussi la même part des étapes. Avec un seul passage de chaque côté, il faut aussi au moins 15 % d’écart. Avec au moins quatre passages par côté, des prix peuvent se recouper si un test statistique rend le hasard improbable (Mann-Whitney, moins de 5 %).

| Usage                         | Modèle et effort |                      Claude Code seul |                           Avec Relais | Coût avec Relais | Sans réponses suggérées ni compactages |       Étapes réussies |
| ----------------------------- | ---------------: | ------------------------------------: | ------------------------------------: | ---------------: | -------------------------------------: | --------------------: |
| Demandes courtes et questions |   Opus 5.6, high | 1,48 $ (5 passages, de 1,20 à 1,61 $) | 1,09 $ (4 passages, de 1,07 à 1,13 $) |    26 % de moins |                          16 % de moins | 45 sur 45 · 36 sur 36 |
| Six correctifs séparés        |   Opus 5.6, high | 1,60 $ (2 passages, de 1,55 à 1,66 $) | 1,40 $ (2 passages, de 1,37 à 1,42 $) |    13 % de moins |                          10 % de moins | 12 sur 12 · 12 sur 12 |
| Huit tickets liés             |   Opus 5.6, high | 4,44 $ (6 passages, de 3,92 à 5,13 $) | 3,99 $ (4 passages, de 3,87 à 4,11 $) |  pas d’écart net |                        pas d’écart net | 48 sur 48 · 32 sur 32 |
| Treize travaux en un message  |   Opus 5.6, high | 3,32 $ (2 passages, de 3,17 à 3,47 $) | 2,76 $ (2 passages, de 2,73 à 2,78 $) |    17 % de moins |                          15 % de moins |     4 sur 4 · 4 sur 4 |
| Travaux en parallèle          |   Opus 5.6, high | 2,64 $ (2 passages, de 2,39 à 2,89 $) | 2,47 $ (2 passages, de 2,45 à 2,48 $) |  pas d’écart net |                        pas d’écart net |     4 sur 4 · 4 sur 4 |
| Conversation déjà lourde      |   Opus 5.6, high | 6,58 $ (2 passages, de 6,42 à 6,74 $) | 5,08 $ (2 passages, de 4,87 à 5,29 $) |    23 % de moins |                          20 % de moins |     6 sur 6 · 6 sur 6 |
| Longue conversation           |   Opus 5.6, high | 7,34 $ (2 passages, de 6,80 à 7,88 $) | 7,63 $ (2 passages, de 6,99 à 8,26 $) |  pas d’écart net |                        pas d’écart net | 34 sur 34 · 34 sur 34 |
| Liste laissée à deux postes   | Opus 5.6, medium | 8,39 $ (2 passages, de 8,32 à 8,46 $) | 3,21 $ (2 passages, de 2,97 à 3,46 $) |    62 % de moins |                          62 % de moins | 26 sur 26 · 26 sur 26 |
| Demandes courtes et questions |    Opus 5.6, low |          1,28 $ (2 passages à 1,28 $) | 1,09 $ (2 passages, de 1,02 à 1,17 $) |    14 % de moins |                        pas d’écart net | 18 sur 18 · 18 sur 18 |
| Demandes courtes et questions |  Opus 5.6, xhigh | 1,61 $ (2 passages, de 1,55 à 1,67 $) | 1,23 $ (2 passages, de 1,22 à 1,24 $) |    24 % de moins |                          17 % de moins | 18 sur 18 · 18 sur 18 |
| Demandes courtes et questions |    Opus 5.6, max | 3,54 $ (2 passages, de 3,46 à 3,61 $) | 2,38 $ (2 passages, de 2,06 à 2,70 $) |    33 % de moins |                          25 % de moins | 18 sur 18 · 18 sur 18 |
| Demandes courtes et questions |  Fable 5.2, high |                    3,14 $ (1 passage) | 2,90 $ (2 passages, de 2,79 à 3,01 $) |   non comparable |                         non comparable |   8 sur 9 · 18 sur 18 |
| Demandes courtes et questions | Sonnet 5.6, high | 0,71 $ (2 passages, de 0,69 à 0,73 $) | 0,53 $ (2 passages, de 0,52 à 0,54 $) |    25 % de moins |                          12 % de moins | 18 sur 18 · 18 sur 18 |
| Demandes courtes et questions |   Haiku 5.5, low | 0,09 $ (2 passages, de 0,07 à 0,11 $) |          0,06 $ (2 passages à 0,06 $) |   non comparable |                         non comparable | 14 sur 18 · 18 sur 18 |
| Huit tickets liés             |   Haiku 5.5, low | 1,13 $ (3 passages, de 1,01 à 1,22 $) | 0,29 $ (2 passages, de 0,28 à 0,29 $) |    75 % de moins |                          77 % de moins | 24 sur 24 · 16 sur 16 |

Relais désactive les réponses que Claude Code suggère en gris : c’est une partie du gain sur les demandes courtes. Le tableau donne aussi l’écart sans elles. Pour avoir cette partie sans Relais, règle `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`.

Les prix sont des moyennes par conversation entière, au tarif de l’API. « Sans réponses suggérées ni compactages » retire ce que Claude Code n’ajoute à son total qu’à la fermeture.

Haiku 5.5 coûte cinq fois plus cher pour une requête de plus de 100 000 tokens. Relais résume la conversation avant ce seuil. Avec ce modèle, tout l’écart des huit tickets liés vient de là.

## Ce que contient chaque usage

- **Demandes courtes et questions.** Douze messages en neuf étapes : un bug mal décrit, des questions, un changement d’avis, trois changements dans un seul message, un envoi, et un message en français.
- **Six correctifs séparés.** Six petits bugs sans lien. Chacun a sa propre conversation, et les prix s’additionnent.
- **Huit tickets liés.** Huit demandes à la suite dans la même conversation. Chacune s’appuie sur les précédentes.
- **Treize travaux en un message.** Toute une version demandée d’un coup, puis une dernière demande.
- **Travaux en parallèle.** Quatre morceaux confiés aux sous-agents de Claude Code, puis une suite. Relais ne change pas la façon dont ces sous-agents travaillent.
- **Conversation déjà lourde.** La conversation lit d’abord un an de notes, jusqu’à 280 000 tokens. Viennent ensuite deux gros changements.
- **Longue conversation.** Dix-sept étapes. La fenêtre de contexte est ramenée à 160 000 tokens des deux côtés, pour que la conversation soit résumée plusieurs fois.
- **Liste laissée à deux postes.** Les mêmes treize travaux, écrits en tickets par une conversation, puis faits par deux postes sans personne au clavier. Le prix comprend cette conversation. Elle choisit le nombre de tickets et l’effort de chacun : deux tickets dans les deux passages, l’un d’eux à l’effort high dans le second. Pour l’essai, les deux postes sont deux installations séparées sur la même machine. En face, Claude Code seul ouvre une session par travail, l’une après l’autre.

## Les huit tickets liés, un par un

Le projet est un service de prêt d’outils inventé. Les demandes portent sur la durée des prêts, les pénalités de retard, les réservations, les renouvellements, une fiche à imprimer, les suspensions, les relevés de compte et les conditions de chaque prêt.

| Ticket              | Claude Code seul | Avec Relais |           Écart |
| ------------------- | ---------------: | ----------: | --------------: |
| Règles de prêt      |           0,76 $ |      0,77 $ | pas d’écart net |
| Pénalités de retard |           0,53 $ |      0,58 $ | pas d’écart net |
| Réservations        |           0,53 $ |      0,48 $ | pas d’écart net |
| Renouvellements     |           0,35 $ |      0,34 $ | pas d’écart net |
| Fiche à imprimer    |           0,28 $ |      0,21 $ |   27 % de moins |
| Suspensions         |           0,80 $ |      0,72 $ | pas d’écart net |
| Relevé de compte    |           0,34 $ |      0,36 $ | pas d’écart net |
| Conditions de prêt  |           0,61 $ |      0,54 $ | pas d’écart net |

Ce sont des moyennes sur tous les passages. Les réponses suggérées n’y sont pas : elles n’apparaissent que dans le total, à la fermeture de la conversation.

## Comment se passe un essai

1. **Même départ.** Chaque côté reçoit une copie neuve du même projet et les mêmes messages, dans la même application. Le modèle, l’effort et les versions de Claude Code sont les mêmes. Les plugins et la mémoire de Claude Code sont coupés des deux côtés. La plupart des passages sans Relais ont été faits quelques jours plus tôt, sur les mêmes versions.
2. **Mêmes contrôles.** Après chaque étape, des tests que le modèle ne voit pas vérifient ce qui était demandé. Les tests du projet passent aussi, et les fichiers générés doivent être identiques à une compilation neuve. Dans les huit tickets liés, un relecteur séparé vérifie aussi les règles écrites, sur une copie qui ne dit pas quel côté l’a faite.
3. **Les corrections comptent.** Quand une étape échoue, le programme demande une correction. Son coût est compris.
4. **Tout compte jusqu’à la fin.** Le prix est le total que Claude Code enregistre à la fermeture de la conversation : réponses, accords, agents, relectures et résumés. Le relecteur séparé n’est pas compté.

## Ce qu’ils ne montrent pas

- **Tes projets.** C’est un seul projet JavaScript inventé. Un autre code, d’autres habitudes ou un autre modèle donnent d’autres chiffres.
- **Une garantie.** Le même essai peut coûter un tiers de plus d’un passage à l’autre, du même côté.
- **Les longues pauses.** Personne ne quitte le clavier pendant une heure dans ces essais.
- **Une facture.** Avec un abonnement, lis ces montants comme une comparaison de consommation.

[Mesure ton propre usage](https://moukrea.github.io/ClaudeRelais/fr/#savings) sans appeler de modèle : `claude-relais usage --relais --days 7`.

## Les données

- [usages.json](usages.json) contient chaque passage du premier tableau : compteurs, prix et ce qui tournait, sans aucun texte. Un passage qui rate une étape y reste, et l’étape est nommée.
- [chain.json](chain.json) contient les huit tickets, étape par étape.

Trois passages sont exclus. Dans un passage sans Relais, pour les treize travaux, Claude Code a changé de compte en route, ce qui réécrit tout le contexte en cache (4,34 $ à la fermeture). Deux passages avec Relais, pour la conversation déjà lourde et pour les demandes courtes, ont été coupés par le programme d’essai sur une machine surchargée : une partie du prix ne dit rien.

Un passage est compté avec une interruption. Dans la deuxième série de huit tickets avec Relais et Haiku, le modèle a laissé ouverte une commande qui ne finit jamais. Le programme d’essai l’a attendue 22 minutes, puis n’a pas su fermer la conversation seul. Les huit tickets étaient faits et réussis.

Seule la dernière version mesurée figure sur cette page. [Les résultats des versions précédentes](https://github.com/moukrea/ClaudeRelais/blob/v0.22.10/docs/benchmarks/README.fr.md) restent lisibles là où ils ont été publiés.

Cette commande compare les tableaux de cette page aux données, sans appeler de modèle :

```sh
node --test tests/usages.test.mjs tests/chain-measures.test.mjs
```

[Protocole et commandes](../../bench/README.md) · [Projets, demandes et tests cachés](../../bench/subject/README.md) · [Mesurer une version](../development.fr.md#mesurer-une-version)
