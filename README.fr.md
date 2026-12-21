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

Claude Relais ajoute **les tickets, les contrôles et les alertes à Claude Code**.
Lance **`claude-relais`** dans un projet ou son espace. Tu retrouves une session interactive
de Claude Code, d’où tu peux piloter plusieurs projets. Décris le résultat attendu dans le chat.
Relais confie à chaque agent un ticket ciblé, sans lui renvoyer toute la conversation.

- **Une petite correction** peut reprendre la ligne proposée dans le chat. Si des outils sont
  nécessaires, l’agent continue sur le même ticket avec le budget restant.
- **Chaque agent** a sa session Claude Code dans Jaunt ou tmux. La fenêtre **Questions**
  s’ouvre quand il a besoin de toi. L’attente ne consomme aucun token.
- **Deux projets liés** peuvent échanger une fiche ou une demande et vérifier ensemble
  les commits livrés. [Voir les deux projets en action](https://moukrea.github.io/ClaudeRelais/fr/#cross-project).
- **Un ticket autonome** s’exécute dans une copie Git séparée. Le diff, les tests et le commit
  restent associés au ticket.
- **Le tableau de bord** affiche les tickets et la consommation par projet, et reçoit tes
  réponses et tes accords. En local ou à plusieurs, avec des droits par projet.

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
Tu peux laisser Relais choisir le modèle et l’effort.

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
| « Montre ma consommation par rôle sur sept jours. »                  | Distingue la conversation, l’implémentation et la revue  |
| « Invite lea en lecture seule sur boutique. »                        | Présente les accès et demande de confirmer le compte     |

[Au quotidien](https://moukrea.github.io/ClaudeRelais/fr/#chat) · [Collaborer](https://moukrea.github.io/ClaudeRelais/fr/#team) · [Commandes facultatives](https://moukrea.github.io/ClaudeRelais/fr/#commands)

Les outils directs peuvent modifier ton dossier courant. Le budget des tickets se mesure en
dollars équivalent API. Le chat et les consultations demandées sont comptés séparément.
Relais vérifie la consommation déclarée en cours de session. Une requête déjà lancée peut
dépasser le budget restant. [Comprendre les accords](https://moukrea.github.io/ClaudeRelais/fr/#review).

## Travailler à plusieurs

Commence en local avec SQLite. Pour retrouver les mêmes tickets sur plusieurs postes, déploie
[un Worker Cloudflare avec D1 et un Durable Object](https://moukrea.github.io/ClaudeRelais/fr/#cloud) avec Wrangler.
[Invite les membres, attribue des rôles et retire les accès](https://moukrea.github.io/ClaudeRelais/fr/#access).
Le navigateur se connecte avec un code à usage unique valable cinq minutes. Chaque poste garde
son clone, ses réglages et ses conversations Claude.

## Questions

- **Combien puis-je économiser ?** Sur [trois essais appariés avec la version 0.1](docs/benchmarks/README.fr.md),
  le même petit correctif a consommé **35,5 % de tokens en moins** et coûté **15,1 % de moins**
  en équivalent API en médiane, conversation et validation courte comprises. Un échange de plus
  peut annuler le gain. Ces essais précèdent les agents interactifs. Mesure tes propres projets.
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
