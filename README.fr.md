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

Claude Relais te permet de **travailler sur plusieurs projets depuis une conversation Claude Code**.
Lance **`claude-relais`** dans un projet ou son espace et décris le résultat attendu.
Relais confie à chaque agent un ticket ciblé, sans lui renvoyer toute la conversation.

- **Une petite correction** peut reprendre la ligne proposée dans le chat. Si des outils sont
  nécessaires, l’agent continue sur le même ticket avec le budget restant.
- **Une question de l’agent** déclenche une alerte sur le bureau ou dans le terminal.
  Un compteur reste visible. L’agent s’arrête et l’attente ne consomme aucun token.
- **Deux projets liés** peuvent échanger une fiche ou une demande et vérifier ensemble
  les commits livrés. [Essaie la démo](https://moukrea.github.io/ClaudeRelais/fr/#cross-project).
- **Un ticket autonome** s’exécute dans une copie Git séparée. Le diff, les tests et le commit
  restent associés au ticket.
- **Le tableau de bord** affiche les tickets et la consommation par projet, en local ou à
  plusieurs, avec des droits par projet.

<p align="center">
  <a href="README.md">English</a> · <a href="https://moukrea.github.io/ClaudeRelais/fr/">Guide illustré</a> · <a href="https://moukrea.github.io/ClaudeRelais/fr/#demo">Démo interactive</a> · <a href="#installation">Installation</a> · <a href="#premiers-pas">Premiers pas</a>
</p>

## Installation

Sur **Linux**, installe Git, Node.js 22.19 ou plus récent, npm et Bubblewrap (`bwrap`) avec les
espaces de noms utilisateur. Installe [Claude Code](https://code.claude.com/docs/en/setup) et
connecte-toi pour les conversations réelles.

```sh
git clone https://github.com/moukrea/ClaudeRelais.git
cd ClaudeRelais
./install.sh
export PATH="$HOME/.local/bin:$PATH"
claude-relais doctor
```

Sur une installation neuve, appuie sur **Entrée** pour les permissions normales. Réserve le
contournement à un poste dédié de confiance. Il ajoute `--dangerously-skip-permissions` à
**toutes** les sessions Relais du poste, y compris les discussions directes et les revues.
Les lancements ordinaires de `claude` gardent leurs réglages. Pour désactiver le contournement,
lance `claude-relais setup --standard`.

## Premiers pas

**Essayer sans quota Claude.** Lance `claude-relais demo --lang fr --open`, choisis **À traiter**
et ouvre **Vérifier le lien de désinscription**. Arrête la démo avec Ctrl+C.
Puis lance `claude-relais lab` pour reproduire un défaut, vérifier la correction et intégrer le
commit exact dans un dépôt Git temporaire.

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

L’orchestrateur peut créer le ticket, le lancer et te présenter le résultat. Tu n’as besoin
d’aucun préfixe ni d’option de lancement. Demande un brouillon si tu veux seulement préparer
le travail. Une simple question reste dans la conversation.

**Si l’agent attend ton choix**, tu reçois l’alerte sans avoir à écrire.
Demande « Qu’est-ce qui attend ma réponse ? » puis réponds dans le chat. Au prochain message
sur ce sujet, tu reçois aussi un résumé. La vue **À traiter** se met à jour toute seule.
[Voir les canaux de remontée](https://moukrea.github.io/ClaudeRelais/fr/#questions).

**Lis le diff, les contrôles et la destination.** Pour une ligne, le terminal peut proposer
**Intégrer le commit**. Choisis **Yes** puis valide, ou laisse le ticket en attente.
Dans le chat, réponds **oui** à cette livraison pour intégrer le commit sur `relais/boutique/integration`.
Un plan sensible a son propre accord. Pour un gros changement, demande à Relais d’ouvrir la revue complète sur ton poste.
Tu décides quand fusionner dans `main`.
[Essayer la correction et choisir le libellé du prix manquant](https://moukrea.github.io/ClaudeRelais/fr/#demo).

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

Les outils directs peuvent modifier ton dossier courant. Une demande de réalisation peut
consommer le budget du projet. Ce budget en dollars équivalent API exclut la conversation et
peut être dépassé au dernier tour.
[Comprendre les accords](https://moukrea.github.io/ClaudeRelais/fr/#review).

## Travailler à plusieurs

Commence en local avec SQLite. Pour retrouver les mêmes tickets sur plusieurs postes, déploie
[un Worker Cloudflare et D1](https://moukrea.github.io/ClaudeRelais/fr/#cloud) avec Wrangler.
[Invite les membres, attribue des rôles et retire les accès](https://moukrea.github.io/ClaudeRelais/fr/#access).
Le navigateur se connecte avec un code à usage unique valable cinq minutes. Chaque poste garde
son clone, ses réglages et ses conversations Claude.

## Questions

- **Combien puis-je économiser ?** Sur [trois essais appariés du même petit correctif synthétique](docs/benchmarks/README.fr.md),
  Relais a consommé **35,5 % de tokens en moins** et coûté **15,1 % de moins** en équivalent API
  en médiane face à Claude Code seul, conversation et validation courte comprises. Le code obtenu
  est identique. Un échange de plus peut annuler le gain. Ton quota et tes projets peuvent donner d’autres résultats.
- **Comment mesurer ma consommation ?** Demande à Relais de comparer les sessions locales et la consommation des tickets. [Explorer les mesures](https://moukrea.github.io/ClaudeRelais/fr/#savings).
- **Comment changer la langue et le thème ?** Ils suivent le système. Les replis sont l’anglais
  et le thème sombre. Utilise `--lang fr` ou `--lang en` dans le terminal et les sélecteurs sur le web.
- **Un contrôle échoue.** Demande à Relais de vérifier le projet et ses contrôles. Tu peux monter des
  [dépendances locales](docs/guide.fr.md#dépendances-locales-en-lecture-seule) en lecture seule.
  [Dépannage](https://moukrea.github.io/ClaudeRelais/fr/#help).
- **Comment mettre à jour ou désinstaller ?** Termine les travaux actifs. Depuis le dépôt
  d’installation, lance `git pull --ff-only` puis `npm ci --include=dev`. Pour retirer la commande et
  conserver les profils, les bases et les worktrees, lance `./install.sh --uninstall`.

[Guide technique](docs/guide.fr.md) · [Exploitation Cloudflare](docs/cloudflare.fr.md) ·
[Choix de conception](docs/proposal.fr.md) · [Développement et tests](docs/development.fr.md) ·
[Licences des polices](docs/licenses) · [Licence MIT](LICENSE)
