<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.png">
    <img src="assets/header-light.png" alt="Claude Relais" height="72">
  </picture>
</p>

<p align="center">
  <b>Claude Relais est un outil libre, gratuit et indépendant. Anthropic ne le développe pas,<br>
  ne lui est pas affilié et ne le soutient ni ne le parraine.</b><br>
  <sub>Claude et Claude Code sont des marques d’Anthropic.</sub>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshot-dark-fr.png">
    <img src="assets/screenshot-light-fr.png" alt="Sept tickets sur quatre projets, dont deux à traiter dans Claude Relais" width="860">
  </picture>
</p>

**Garde la modification, ses contrôles et ton accord ensemble dans Claude Code.**
Ouvre `claude-relais` dans un projet Git et décris le résultat attendu. Le ticket conserve
la demande, les résultats des tests et le commit exact. Ton brouillon peut rester dans ton dossier habituel.

- **Tu suis une correction ?** Continue dans la même conversation. Elle travaille dans une
  copie isolée et peut réutiliser ce qu’elle a lu. [Voir la correction après un test raté](https://moukrea.github.io/ClaudeRelais/fr/#in-chat).
- **Tu veux laisser tourner une tâche ?** Demande un travail en arrière-plan. Une session Claude Code
  s’ouvre dans Jaunt ou tmux. Si l’agent a besoin de toi, la fenêtre Questions te permet de répondre et de le relancer.
- **Tu veux laisser tourner toute une liste ?** Lance plusieurs tickets et pars. Chacun démarre à son tour,
  après ceux dont il dépend et jamais à côté d’un autre qui change les mêmes fichiers. En équipe, le premier
  poste libre prend un ticket proposé à tous. [Laisser tourner une liste](docs/guide.fr.md#laisser-un-projet-avancer-seul).
- **Deux projets changent ensemble ?** Lie les tickets et vérifie les commits livrés ensemble.
  [Suivre l’API et la boutique](https://moukrea.github.io/ClaudeRelais/fr/#cross-project).

Le tableau de bord regroupe l’avancement, les décisions et la consommation. Commence en local
avec SQLite ou partage les tickets avec ton équipe sur plusieurs postes. Tu peux laisser Relais
choisir le parcours. Il garde le modèle et l’effort que tu as choisis dans Claude Code.

<p align="center">
  <a href="README.md">English</a> · <a href="https://moukrea.github.io/ClaudeRelais/fr/">Guide illustré</a> · <a href="https://moukrea.github.io/ClaudeRelais/fr/#demo">Parcours animé</a> · <a href="#installation">Installation</a> · <a href="#premier-ticket">Premier ticket</a>
</p>

## Installation

Le [binaire Rust pour Linux x86_64](https://github.com/moukrea/ClaudeRelais/releases/latest) embarque
SQLite et le tableau de bord local. Installe Git, curl, Bubblewrap (`bwrap`) avec les espaces de noms
utilisateur et tmux pour les sessions hors Jaunt. Connecte-toi à [Claude Code](https://code.claude.com/docs/en/setup).
L’installateur vérifie la somme de contrôle du binaire. Sur une autre architecture Linux,
[compile depuis les sources](docs/development.fr.md).

```sh
curl -fsSL https://github.com/moukrea/ClaudeRelais/releases/latest/download/install.sh | bash
```

La même commande met Claude Relais à jour. Elle installe pour ton compte seulement, dans
`~/.local/bin`, et ne touche pas à ta configuration Claude. Lance ensuite `claude-relais doctor`.
Si la commande est introuvable, ajoute `~/.local/bin` à ton `PATH`.

La version apporte aussi `claude-relais-app` : le tableau de bord dans sa propre fenêtre, pour le
stockage local comme pour un serveur d’équipe. Elle rejoint le menu des applications quand WebKitGTK 4.1
est installé (`libwebkit2gtk-4.1-0` sous Debian et Ubuntu). La fenêtre cherche une nouvelle version
toutes les heures et l’installe depuis son bouton de mise à jour. Dans un terminal,
`claude-relais update` compare ta version avec la dernière publiée et `claude-relais update --apply`
l’installe.

Les permissions restent normales. Réserve le contournement à un poste dédié de confiance, avec
`claude-relais setup --dedicated`. Il ajoute `--dangerously-skip-permissions` à **toutes** les
sessions Relais du poste, y compris les discussions directes et les revues. Les lancements
ordinaires de `claude` gardent leurs réglages. Pour désactiver le contournement, lance
`claude-relais setup --standard`.

## Premiers pas

**Lier ton projet depuis la conversation.** Place-toi dans un clone de confiance, sur la branche de départ avec au moins un commit, puis lance

```sh
claude-relais
```

> Configure ce projet sous le nom boutique. Utilise node --test pour les contrôles et la non-régression. Limite chaque ticket à 2 $.

Vérifie le dossier, le profil, la branche, les commandes et le budget. Réponds **Je confirme ce dossier**.
Puis demande « Vérifie le projet avant toute modification ». Les tests doivent fonctionner hors
ligne sur une copie propre. Pour plusieurs dépôts, démarre dans le dossier parent et indique
les dossiers à lier. [Créer un espace ou rejoindre une équipe](https://moukrea.github.io/ClaudeRelais/fr/#space).

## Premier ticket

Continue dans la même conversation. Pour revenir un autre jour, relance simplement `claude-relais`.

> Corrige src/prix.js pour conserver un prix de zéro et renvoyer null si le prix est absent.
> Vérifie avec les tests existants sans les modifier.

Pour une modification que tu suis ici, la conversation peut travailler elle-même dans une copie Git isolée.
Relais lance les contrôles, lui rend les erreurs à corriger et prépare le commit pour ta revue.
Demande un travail en arrière-plan pour lancer une autre session, ou un brouillon pour garder une idée.
La conversation garde ton modèle et ton effort de Claude Code, et les agents partent des mêmes.

```mermaid
flowchart TD
    T["Ticket dans une copie Git isolée"] --> C["Même conversation"]
    T --> A["Session en arrière-plan"]
    C --> V{"Contrôles du projet réussis ?"}
    A --> V
    V -->|Non| F["Corriger sur le même ticket"]
    F --> V
    V -->|Oui| R["Relire le diff, le commit et la cible"]
    R -->|Accord| B["Branche locale d’intégration"]
```

**Si l’agent a besoin de toi**, la fenêtre Questions s’ouvre sur ton bureau. Choisis une
option ou écris ta réponse. **Répondre et reprendre** réveille le bon ticket sur le poste
d’origine. Sans interface graphique, la question et ses choix apparaissent dans le terminal.
Tu peux aussi répondre dans le chat. [Suivre une question](https://moukrea.github.io/ClaudeRelais/fr/#questions).

**Dans Jaunt**, lance `claude-relais` depuis un nouvel onglet de terminal. Si la vue enrichie
est activée dans Jaunt, tu peux l’ouvrir comme avec `claude`. L’orchestrateur et chaque
agent en cours de travail ont leur propre onglet Claude Code.

**Pour parler à un agent en cours de travail**, rejoins son onglet Jaunt ou demande « Ouvre
la session de l’agent ». En mode standard, tu y autorises ou refuses les outils.
Jaunt garde la main sur le droit d’ouvrir un onglet.

**Lis le diff, les contrôles et la destination.** Pour un changement local à faible risque, le formulaire du terminal
peut montrer la ligne corrigée ou ouvrir la revue complète dans ton navigateur. Le choix initial **No** laisse le ticket en attente.
Choisis **Yes** puis valide pour intégrer le commit affiché sur `relais/boutique/integration`.
Dans la conversation, réponds à cette seule proposition au message suivant, dans l’heure.
Les plans sensibles et les publications ont leurs propres règles. [Revue et livraison](docs/guide.fr.md#5-répondre-valider-et-livrer).

[Suivre un correctif du message à la livraison](https://moukrea.github.io/ClaudeRelais/fr/#start) · [Voir les autres parcours animés](https://moukrea.github.io/ClaudeRelais/fr/#demo) · [Suivre deux projets liés](https://moukrea.github.io/ClaudeRelais/fr/#cross-project)

| Dossier de départ                          | Ce que `claude-relais` ouvre                                      |
| ------------------------------------------ | ----------------------------------------------------------------- |
| `~/Code/Studio`                            | L’orchestrateur de l’espace pour les projets accessibles liés ici |
| `~/Code/Studio/boutique` ou `boutique/src` | L’orchestrateur de la boutique et ses sujets                      |

Si certains dossiers utilisent un serveur partagé, demande **« Retiens ce profil pour ce dossier. »** Vérifie la destination et réponds **Je confirme ce profil**. [Changer de profil selon le dossier](https://moukrea.github.io/ClaudeRelais/fr/#storage).

Une fois la configuration terminée, la seule commande à taper est **`claude-relais`**. La suite se passe dans la conversation.

| Ce que tu peux dire                                                  | Ce que Relais fait                                       |
| -------------------------------------------------------------------- | -------------------------------------------------------- |
| « Reprends le panier à partir de la note et des tickets. »           | Retrouve le contexte conservé pour ce dossier            |
| « Prépare la correction du prix. Ne lance rien. » Puis « Lance-la. » | Démarre le même ticket et lance les contrôles            |
| « Montre-moi ce qui attend ma réponse. Ouvre le tableau. »           | Retrouve les points en attente et ouvre le tableau privé |
| « Fais dépendre le travail du client de celui de l’API. »            | Enregistre la dépendance dans ton espace                 |
| « Demande à l’API de renvoyer le prix en centimes. »                 | Prépare une demande pour un responsable de l’API         |
| « Corrige l’API puis la boutique et vérifie-les ensemble. »          | Propose un chantier ordonné et son budget total          |
| « Propose ces trois tickets à tous et lance-les. »                   | Démarre chacun à son tour, sur un poste libre            |
| « Montre ma consommation par rôle sur sept jours. »                  | Distingue la conversation, l’implémentation et la revue  |
| « Invite lea en lecture seule sur boutique. »                        | Présente les accès et demande de confirmer le compte     |

[Au quotidien](https://moukrea.github.io/ClaudeRelais/fr/#chat) · [Collaborer](https://moukrea.github.io/ClaudeRelais/fr/#team) · [Commandes facultatives](https://moukrea.github.io/ClaudeRelais/fr/#commands)

Les outils directs peuvent modifier ton dossier courant. Le budget du ticket couvre le travail
délégué et la revue. Les requêtes de la conversation, y compris les modifications faites ici,
et les consultations demandées sont comptées séparément. Une requête en cours peut dépasser
le budget restant. [Comprendre les accords](https://moukrea.github.io/ClaudeRelais/fr/#review).

## Combien coûtent huit tickets ?

Sur le même projet de prêt d’outils, à l’effort élevé, le gain dépend du modèle. Les deux côtés ont réussi les huit tickets à chaque essai.

- **Opus 5.6 : 16,5 % de moins avec Relais 0.22.7.** En moyenne 3,76 $, contre 4,50 $ avec Claude Code seul, sur quatre essais. Quelques prix se recoupent, mais un test statistique face à nos six passages sans Relais rend le hasard improbable (Mann-Whitney, moins de 5 %). Ces six passages coûtent de 3,92 à 5,13 $, 4,44 $ en moyenne. Par rapport à cette moyenne, l’écart est de −15,2 %.
- **Opus 5.5 : 34,2 % de moins avec Relais 0.22.4**, sur deux essais. Ce modèle envoie souvent ses fichiers un par un, et chaque envoi relit toute la conversation. Un ticket lui demande de tout envoyer ensemble. Opus 5.6 le fait de lui-même.

| Huit tickets      | Modèle       | Essais | Claude Code seul | Avec Relais |    Coût avec Relais |
| ----------------- | ------------ | -----: | ---------------: | ----------: | ------------------: |
| **Relais 0.22.7** | **Opus 5.6** |  **4** |       **4,50 $** |  **3,76 $** | **16,5 % de moins** |
| Relais 0.22.6     | Opus 5.6     |      2 |           4,30 $ |      4,32 $ |     pas d’écart net |
| Relais 0.22.4     | Opus 5.5     |      2 |           9,04 $ |      5,95 $ |     34,2 % de moins |
| Relais 0.22.2     | Opus 5.5     |      1 |           8,97 $ |      7,62 $ |     15,1 % de moins |
| Relais 0.20.0     | Opus 5.5     |      1 |           9,82 $ |      6,18 $ |     37,1 % de moins |
| Relais 0.18.3     | Opus 5.5     |      1 |           9,90 $ |      7,78 $ |     21,4 % de moins |
| Relais 0.18.1     | Opus 5.5     |      1 |           8,93 $ |      8,32 $ |     pas d’écart net |
| Relais 0.15.1     | Opus 5.5     |      2 |           9,52 $ |      8,36 $ |     12,2 % de moins |

Le coût varie beaucoup d’un essai à l’autre, même sans Relais. Avec Opus 5.6, les huit tickets prennent de 21 à 25 requêtes, contre 23 à 32 sans Relais. Avec Opus 5.5 et Relais 0.22.4, ils en prenaient 63 et 55, contre 95 et 85. Sur les huit derniers essais avec Opus 5.5, l’économie est de 21,7 %. Les montants utilisent le tarif de l’API à la clôture des sessions, accords dans le chat compris. Ces essais ne mesurent ni le formulaire ni les relances automatiques du chat.

[Voir les huit tickets](https://moukrea.github.io/ClaudeRelais/fr/#measured-cost) · [Méthode et archives](docs/benchmarks/README.fr.md) · [Voir les scénarios](bench/README.md)

## Et les autres façons de travailler ?

Les mêmes messages, envoyés des deux côtés avec Opus 5.6 et un effort élevé. Aucune étape n’a échoué.

| Usage                         | Claude Code seul | Avec Relais | Coût avec Relais |
| ----------------------------- | ---------------: | ----------: | ---------------: |
| Demandes courtes et questions |           1,48 $ |      1,15 $ |    22 % de moins |
| Travaux en parallèle          |           2,64 $ |      2,35 $ |  pas d’écart net |
| Treize travaux en un message  |           3,32 $ |      2,92 $ |    12 % de moins |
| Conversation déjà lourde      |           6,42 $ |      6,19 $ |  pas d’écart net |
| Longue conversation           |           7,34 $ |      7,33 $ |  pas d’écart net |

Quelques passages par côté donnent un ordre de grandeur, pas une preuve. « Pas d’écart net » signifie que les prix des deux côtés se recoupent trop pour conclure, ou qu’un seul passage par côté montre moins de 15 % d’écart. Sur les demandes courtes, l’essentiel de l’écart vient des réponses suggérées en gris, que Relais désactive. [Tous les modèles et efforts](docs/benchmarks/README.fr.md#les-autres-façons-de-travailler)

## Travailler à plusieurs

Commence en local avec SQLite. Pour retrouver les mêmes tickets sur plusieurs postes, déploie
[un Worker Cloudflare avec D1 et un Durable Object](https://moukrea.github.io/ClaudeRelais/fr/#cloud) avec Wrangler.
[Invite les membres, attribue des rôles et retire les accès](https://moukrea.github.io/ClaudeRelais/fr/#access).
Le navigateur se connecte avec un code à usage unique valable cinq minutes. Chaque poste garde
son clone, ses réglages et ses conversations Claude.

## Questions

- **Quand garder le même chat ?** Pour des changements liés. Sur une petite correction précise,
  Relais peut vérifier la modification directement. Une session en arrière-plan libère la conversation et peut coûter plus cher.
- **Comment mesurer ma consommation ?** Demande à Relais de comparer les sessions locales et la consommation des tickets. [Explorer les mesures](https://moukrea.github.io/ClaudeRelais/fr/#savings).
- **Comment changer la langue et le thème ?** Ils suivent le système. Les replis sont l’anglais
  et le thème sombre. Utilise `--lang fr` ou `--lang en` dans le terminal et les sélecteurs sur le web.
- **Un contrôle échoue.** Demande à Relais de vérifier le projet et ses contrôles. Tu peux monter des
  [dépendances locales](docs/guide.fr.md#dépendances-locales-en-lecture-seule) en lecture seule.
  [Dépannage](https://moukrea.github.io/ClaudeRelais/fr/#help).
- **Comment mettre à jour ou désinstaller ?** Termine les travaux actifs, puis relance la commande
  d’installation : elle garde ton choix de permissions. Pour retirer la commande et conserver les
  profils, les bases et les worktrees, ajoute `-s -- --uninstall` après `bash`.

[Guide technique](docs/guide.fr.md) · [API HTTP](docs/api.fr.md) · [Exploitation Cloudflare](docs/cloudflare.fr.md) ·
[Choix de conception](docs/proposal.fr.md) · [Développement et tests](docs/development.fr.md) ·
[Licences des polices](docs/licenses) · [Licence MIT](LICENSE)
