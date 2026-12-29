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
Lance `claude-relais` à la place de `claude` : c’est le même chat. Chaque changement que tu demandes devient
un ticket. Il est fait dans une copie du projet, testé, puis livré avec ton accord. Ton dossier ne bouge pas,
même avec un travail en cours dedans.

- **Tu suis un changement.** La même conversation le fait, avec ce qu’elle a déjà lu. Un test raté lui
  revient. [Voir un correctif étape par étape](https://moukrea.github.io/ClaudeRelais/fr/#start).
- **Tu laisses tourner une tâche.** Demande un travail en arrière-plan : une session Claude Code séparée s’en
  charge. S’il manque un choix, elle te le demande et attend. [Suivre une question](https://moukrea.github.io/ClaudeRelais/fr/#questions).
- **Tu laisses tourner une liste.** Lance tes tickets et pars. Ils avancent dans l’ordre, avec un budget par
  jour. [Voir le mode autonome](https://moukrea.github.io/ClaudeRelais/fr/#auto).
- **Vous êtes plusieurs.** Tout le monde voit les mêmes tickets et garde son ordinateur et ses accès. Le code
  passe par Git. [Travailler en équipe](https://moukrea.github.io/ClaudeRelais/fr/#team).
- **Deux projets changent ensemble.** Relais les livre dans l’ordre et les teste ensemble.
  [Suivre l’API et la boutique](https://moukrea.github.io/ClaudeRelais/fr/#cross-project).

Relais garde le modèle et l’effort que tu as choisis dans Claude Code.

<p align="center">
  <a href="README.md">English</a> · <a href="https://moukrea.github.io/ClaudeRelais/fr/">Guide illustré</a> · <a href="https://moukrea.github.io/ClaudeRelais/fr/#demo">Parcours animés</a> · <a href="#installation">Installation</a> · <a href="#premier-ticket">Premier ticket</a> · <a href="#quatre-façons-de-lutiliser">Quatre façons de l’utiliser</a>
</p>

## Ce que tu économises

Relais 0.22.10 coûte moins cher dans 10 des 15 situations mesurées, de 13 % à 75 %. Dans 3 autres, l’écart est trop petit ou trop variable pour conclure. Dans les 2 dernières, Claude Code seul a manqué des étapes et Relais aucune : leurs prix ne se comparent pas.

| Usage                         | Modèle et effort | Claude Code seul | Avec Relais | Coût avec Relais |
| ----------------------------- | ---------------: | ---------------: | ----------: | ---------------: |
| Demandes courtes et questions |   Opus 5.6, high |           1,48 $ |      1,09 $ |    26 % de moins |
| Six correctifs séparés        |   Opus 5.6, high |           1,60 $ |      1,40 $ |    13 % de moins |
| Huit tickets liés             |   Opus 5.6, high |           4,44 $ |      3,99 $ |  pas d’écart net |
| Treize travaux en un message  |   Opus 5.6, high |           3,32 $ |      2,76 $ |    17 % de moins |
| Travaux en parallèle          |   Opus 5.6, high |           2,64 $ |      2,47 $ |  pas d’écart net |
| Conversation déjà lourde      |   Opus 5.6, high |           6,58 $ |      5,08 $ |    23 % de moins |
| Longue conversation           |   Opus 5.6, high |           7,34 $ |      7,63 $ |  pas d’écart net |
| Liste laissée à deux postes   | Opus 5.6, medium |           8,39 $ |      3,21 $ |    62 % de moins |

Avec d’autres modèles et efforts :

| Usage                         | Modèle et effort | Claude Code seul | Avec Relais | Coût avec Relais |
| ----------------------------- | ---------------: | ---------------: | ----------: | ---------------: |
| Demandes courtes et questions |    Opus 5.6, low |           1,28 $ |      1,09 $ |    14 % de moins |
| Demandes courtes et questions |  Opus 5.6, xhigh |           1,61 $ |      1,23 $ |    24 % de moins |
| Demandes courtes et questions |    Opus 5.6, max |           3,54 $ |      2,38 $ |    33 % de moins |
| Demandes courtes et questions |  Fable 5.2, high |           3,14 $ |      2,90 $ |   non comparable |
| Demandes courtes et questions | Sonnet 5.6, high |           0,71 $ |      0,53 $ |    25 % de moins |
| Demandes courtes et questions |   Haiku 5.5, low |           0,09 $ |      0,06 $ |   non comparable |
| Huit tickets liés             |   Haiku 5.5, low |           1,13 $ |      0,29 $ |    75 % de moins |

Coût moyen d’une conversation entière, au tarif de l’API. Les deux côtés reçoivent les mêmes messages dans la
même application, et des tests cachés vérifient chaque étape. « Pas d’écart net » signifie que les prix des
deux côtés se recoupent, ou que l’écart est trop petit pour si peu de passages. Pour la liste, Claude Code
seul ouvre une session par travail, et Relais les a regroupés en deux tickets.

[Chaque usage expliqué](https://moukrea.github.io/ClaudeRelais/fr/#savings) · [Méthode et données](docs/benchmarks/README.fr.md) · [Refaire les essais](bench/README.md)

## Installation

Relais fonctionne sous Linux x86_64. Il faut Git, curl et [Claude Code](https://code.claude.com/docs/en/setup),
déjà connecté. Bubblewrap isole les tests de chaque ticket. tmux sert aux agents en arrière-plan et aux
relectures, sauf si tu utilises Jaunt.

```sh
sudo apt install bubblewrap tmux   # Fedora : sudo dnf install bubblewrap tmux
curl -fsSL https://github.com/moukrea/ClaudeRelais/releases/latest/download/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"
claude-relais doctor
```

`doctor` doit afficher `compatible · oui` et `isolation · oui`. Si la commande est introuvable la fois
suivante, ajoute `~/.local/bin` au `PATH` de ton terminal. L’installateur vérifie la somme de contrôle de la
[version publiée](https://github.com/moukrea/ClaudeRelais/releases/latest), installe pour ton compte seulement
et ne touche pas à ta configuration Claude. Sur une autre architecture, [compile depuis les sources](docs/development.fr.md).

Il apporte aussi `claude-relais-app`, le tableau de bord dans sa propre fenêtre. La fenêtre demande
WebKitGTK 4.1 (`libwebkit2gtk-4.1-0` sous Debian et Ubuntu).

**Mets à jour** avec `claude-relais update --apply`, une fois les travaux en cours terminés. **Désinstalle**
avec la commande d’installation, en ajoutant `-s -- --uninstall` après `bash` : tes tickets et tes copies restent.

## Premier ticket

**1. Lie le projet.** Place-toi dans un dépôt Git qui a au moins un commit et lance `claude-relais`. Demande ensuite :

> Configure ce dossier. Propose les contrôles à lancer et limite chaque ticket à 2 $.

Vérifie le dossier, la branche, les tests et le budget. Réponds **Je confirme ce dossier** dans les cinq
minutes, puis demande « Vérifie le projet avant toute modification ». Les tests doivent passer hors ligne,
dans une copie propre.

**2. Demande un changement**, dans la même conversation :

> Corrige src/prix.js pour conserver un prix de zéro et renvoyer null si le prix est absent.
> Vérifie avec les tests existants sans les modifier.

```mermaid
flowchart TD
    T["Ticket dans une copie du projet"] --> C["Même conversation, par défaut"]
    T --> A["Agent séparé, si tu demandes un travail en arrière-plan"]
    C --> V{"Les contrôles passent ?"}
    A --> V
    V -->|Non| F["L’échec revient au même ticket"]
    F --> V
    V -->|Oui| R["Tu relis le changement"]
    R -->|Accord| B["Branche d’intégration, sur ton ordinateur"]
```

**3. Donne ton accord.** Le terminal montre un changement d’une ligne, ou en ouvre un plus long dans ton
navigateur. La réponse est **No** tant que tu ne choisis pas **Yes**. Sans bureau graphique, le changement
s’affiche sous la réponse et Relais indique les mots à répondre. Le commit arrive sur
`relais/boutique/integration`, une branche de ton ordinateur. `main` ne bouge pas et rien n’est poussé, sauf
si tu règles le projet pour ça. [Choisir où va le travail](https://moukrea.github.io/ClaudeRelais/fr/#review).

Un autre jour, relance simplement `claude-relais`. Depuis un dossier qui contient plusieurs dépôts liés, la
même commande ouvre [leur espace](https://moukrea.github.io/ClaudeRelais/fr/#space). Dans Jaunt, chaque agent
en cours de travail a son onglet.

## Quatre façons de l’utiliser

### Sur un seul poste

C’est le mode par défaut. Il n’y a ni compte à créer ni serveur : les tickets sont dans
`~/.local/state/claude-relais`.

```sh
claude-relais dashboard --open
claude-relais store backup ~/relais.sqlite --profile local
```

[Ce qui reste sur ton ordinateur](https://moukrea.github.io/ClaudeRelais/fr/#local)

### Sans toi, en mode autonome

Les tickets lancés démarrent seuls, dans l’ordre, même sans conversation ouverte.

```sh
claude-relais setup --dedicated --accept
claude-relais init --check 'npm test' --auto-start --day-budget 20 --budget 6
claude-relais verify
claude-relais service install
loginctl enable-linger    # garde le service actif après ta déconnexion
```

> Fais des tickets de cette liste et lance-les.

Chaque livraison attend ton accord, sauf si le projet laisse ses tests valider :
`claude-relais admin update-project boutique --approval checks`. Un ticket que personne n’a lancé ne démarre
jamais, et plus rien ne démarre une fois le budget du jour pris. `claude-relais status --plan` dit ce qui
attend, et quoi.

`--dedicated` laisse **toutes** les sessions Relais de ce poste agir sans demander d’autorisation. Réserve-le
à une machine ou à un compte mis de côté pour ça. `claude-relais setup --standard` revient en arrière.

[Le régler pas à pas](https://moukrea.github.io/ClaudeRelais/fr/#auto) · [Toutes les règles](docs/guide.fr.md#6-laisser-un-projet-avancer-seul)

### Sur plusieurs postes, avec Cloudflare

Une personne déploie le service, une seule fois, sur son compte Cloudflare. L’offre gratuite couvre les
services utilisés, avec des limites par jour.

```sh
git clone https://github.com/moukrea/ClaudeRelais.git && cd ClaudeRelais
npm ci --include=dev
npx wrangler login
npm run deploy
```

Le script affiche ensuite la commande qui connecte ton poste. Le service contient les tickets, les réponses
et les comptes. Le code reste sur les postes et chez ton hébergeur Git.

[Déployer pas à pas](https://moukrea.github.io/ClaudeRelais/fr/#cloud) · [Exploitation et limites](docs/cloudflare.fr.md)

### À plusieurs

Chacun se connecte depuis son ordinateur et lie son propre clone.

```sh
claude-relais admin invite lea --profile equipe                  # affiche un code valable 15 minutes
claude-relais admin grant lea boutique member --profile equipe   # ou reader, ou manager
claude-relais login URL --profile equipe                         # sur le poste de Léa
```

Attribue un ticket à quelqu’un, ou propose toute une liste à tous : le premier poste libre prend le suivant.
Une demande de fusion ouverte par Relais est fusionnée par une personne, sur GitHub ou GitLab.

[Inviter et donner un rôle](https://moukrea.github.io/ClaudeRelais/fr/#access) · [Partager une liste](https://moukrea.github.io/ClaudeRelais/fr/#team)

## Ce que tu peux dire

Une fois le projet lié, la seule commande à taper est **`claude-relais`**.

| Ce que tu peux dire                                                  | Ce que Relais fait                                       |
| -------------------------------------------------------------------- | -------------------------------------------------------- |
| « Reprends le panier à partir de la note et des tickets. »           | Retrouve le contexte conservé pour ce dossier            |
| « Prépare la correction du prix. Ne lance rien. » Puis « Lance-la. » | Démarre le même ticket et lance les contrôles            |
| « Fais-le en arrière-plan : … »                                      | Confie le ticket à un agent séparé                       |
| « Montre-moi ce qui attend ma réponse. Ouvre le tableau. »           | Retrouve les points en attente et ouvre le tableau privé |
| « Corrige l’API puis la boutique et vérifie-les ensemble. »          | Propose un chantier ordonné et son budget total          |
| « Propose ces trois tickets à tous et lance-les. »                   | Démarre chacun à son tour, sur un poste libre            |
| « Qu’est-ce qu’il y a dans la file ? »                               | Liste ce qui tourne, ce qui attend et pourquoi           |
| « Montre ma consommation par rôle sur sept jours. »                  | Distingue la conversation, l’implémentation et la revue  |
| « Invite lea en lecture seule sur boutique. »                        | Présente les accès et demande de confirmer le compte     |

[Au quotidien](https://moukrea.github.io/ClaudeRelais/fr/#chat) · [Commandes facultatives](https://moukrea.github.io/ClaudeRelais/fr/#commands)

## Questions

- **Quand demander un agent séparé ?** Quand tu veux continuer à discuter, ou un second avis. Pour des
  changements liés, garde la même conversation : elle connaît déjà le code et coûte moins cher.
- **Que couvre le budget ?** Le travail des agents séparés et des relectures. Ce que fait la conversation
  compte dans sa propre consommation. Une requête en cours peut dépasser un peu.
- **Comment mesurer ma consommation ?** Lance `claude-relais usage --relais --days 7`. Aucun modèle n’est appelé.
- **Comment changer la langue et le thème ?** Ils suivent le système. Utilise `--lang fr` ou `--lang en` dans
  le terminal et les sélecteurs sur le web.
- **Un contrôle échoue.** Demande à Relais de vérifier le projet et ses contrôles. Tu peux monter des
  [dépendances locales](docs/guide.fr.md#dépendances-locales-en-lecture-seule) en lecture seule.
  [Dépannage](https://moukrea.github.io/ClaudeRelais/fr/#help).

[Guide technique](docs/guide.fr.md) · [API HTTP](docs/api.fr.md) · [Exploitation Cloudflare](docs/cloudflare.fr.md) ·
[Choix de conception](docs/proposal.fr.md) · [Développement et tests](docs/development.fr.md) ·
[Licences des polices](docs/licenses) · [Licence MIT](LICENSE)
