# Partager les tickets avec Cloudflare

[English](cloudflare.md) · [Guide illustré](https://moukrea.github.io/ClaudeRelais/fr/#cloud) · [Utilisation quotidienne](guide.fr.md)

Une personne met un magasin en ligne. Les autres le rejoignent avec un code. Tout le monde voit les mêmes tickets, et chacun travaille dans sa propre copie du code, sur son propre poste.

**Une adresse et un code reçus ?** Aller directement à [Rejoindre un magasin](#rejoindre-un-magasin).

## 1. Avant de commencer

### Quand un magasin partagé est utile

Sur un seul poste, rien de cette page n’est nécessaire. Les tickets restent dans un fichier local, sans compte ni serveur. Voir [Rester sur un seul poste](guide.fr.md#rester-sur-un-seul-poste).

Un magasin partagé est utile dans trois cas :

- Plusieurs personnes travaillent sur les mêmes projets.
- Une personne travaille sur deux postes.
- Quelqu’un veut suivre le travail dans un navigateur, sans rien installer.

Il a trois parties, toutes dans le compte Cloudflare :

- Un **Worker** sert le tableau de bord et répond aux postes.
- Une **base D1** garde les comptes, les projets, les rôles et les tickets.
- Un **Durable Object** prévient les postes connectés que quelque chose a changé. Il ne contient aucun texte de ticket.

Claude n’y tourne pas. Les agents travaillent sur les postes.

Quatre choses à décider d’abord :

- **Le compte Cloudflare.** Les personnes qui le gèrent peuvent lire les tickets dans la base.
- **L’administrateur.** Un seul compte a ce rôle et voit tous les projets. Le rôle ne peut pas passer à un autre compte.
- **L’emplacement des données.** Il se choisit à la création de la base.
- **Ce qu’on peut écrire dans un ticket.** Voir [Ce que le magasin reçoit](#ce-que-le-magasin-reçoit). Les anciens tickets ne s’effacent jamais tout seuls.

Deux organisations aux règles différentes ont besoin de deux magasins. Un espace regroupe des projets. Il ne cache rien à l’administrateur.

### Ce qu’il faut

| Qui                                                            | Quoi                                                                                    |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Toute personne qui travaille sur des tickets, sur chaque poste | [Claude Relais](../README.fr.md#installation) et Claude Code. Pas de compte Cloudflare  |
| La personne qui déploie, sur un de ses postes                  | La même chose, plus Git, Node.js 22.19 ou plus récent avec npm, et un compte Cloudflare |
| Quelqu’un qui utilise seulement un navigateur                  | Rien à installer                                                                        |

Le compte Cloudflare doit pouvoir gérer les Workers, D1, les Durable Objects et les secrets.

### Ce que cela coûte

Relais utilise un Worker, une base D1 et un Durable Object avec stockage SQLite. L’offre gratuite « Workers Free » couvre les trois. Voici ses limites, lues le 27 décembre 2026 :

| Quoi           | Limite de l’offre gratuite                          |
| -------------- | --------------------------------------------------- |
| Requêtes       | 100 000 par jour, 10 ms de temps de calcul chacune  |
| Lignes lues    | 5 millions par jour                                 |
| Lignes écrites | 100 000 par jour                                    |
| Stockage       | 500 Mo pour une base, et Relais n’en utilise qu’une |

Une fois une limite du jour dépassée, le magasin répond par des erreurs jusqu’à 00:00 UTC. L’offre payante commence à 5 USD par mois. Nous n’avons pas mesuré quelle taille d’équipe tient dans les limites gratuites. Un poste connecté qui attend n’envoie aucune requête : le magasin le prévient quand quelque chose change.

Vérifier les chiffres à jour chez Cloudflare : [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/).

Claude se paie à part. Chaque poste utilise l’accès Claude Code de la personne qui y travaille.

## 2. Créer une instance partagée

### Déployer

1. **Récupérer le code source**, sur le poste qui déploiera aussi les mises à jour.

   ```sh
   git clone https://github.com/moukrea/ClaudeRelais.git
   cd ClaudeRelais
   npm ci --include=dev
   ```

   Cette étape installe aussi Wrangler, l’outil de Cloudflare. Lancer toutes les commandes `npm` et `npx` de cette page dans ce dossier.

2. **Vérifier le paquet.** Cette commande ne demande aucun compte Cloudflare et ne crée rien.

   ```sh
   npm run deploy -- --dry-run
   ```

3. **Se connecter à Cloudflare.** La première commande ouvre une page dans le navigateur.

   ```sh
   npx wrangler login
   npx wrangler whoami
   ```

   Si `whoami` affiche plusieurs comptes, copier l’identifiant du bon. Le définir de nouveau dans chaque nouveau terminal avant de déployer.

   ```sh
   export CLOUDFLARE_ACCOUNT_ID=IDENTIFIANT_DU_COMPTE
   ```

4. **Choisir un nom et un emplacement pour les données**, si besoin. Le premier déploiement enregistre ces choix et les suivants les reprennent.

   ```sh
   export RELAIS_WORKER=relais-studio
   export RELAIS_JURISDICTION=eu
   ```

   | Variable              | Rôle                                                                                                 |
   | --------------------- | ---------------------------------------------------------------------------------------------------- |
   | `RELAIS_WORKER`       | Nom du magasin, qui commence son adresse. Sinon `claude-relais-` et huit caractères                  |
   | `RELAIS_DATABASE`     | Nom de la base. Sinon le nom du magasin                                                              |
   | `RELAIS_JURISDICTION` | Garde la base dans une seule zone juridique, par exemple `eu` pour l’Union européenne                |
   | `RELAIS_D1_ID`        | Identifiant d’une base qui existe déjà, pour l’utiliser au lieu d’en créer une. Donner aussi son nom |

   Pour demander une région plutôt qu’une zone juridique, créer la base soi-même. Donner ensuite son nom et l’identifiant affiché par Wrangler. Ici, `weur` désigne l’Europe de l’Ouest.

   ```sh
   npx wrangler d1 create relais-studio --location weur --no-update-config
   export RELAIS_DATABASE=relais-studio RELAIS_D1_ID=IDENTIFIANT_DE_LA_BASE
   ```

   Lire [l’emplacement des données D1](https://developers.cloudflare.com/d1/configuration/data-location/) avant de choisir.

5. **Déployer.** Cette commande crée de vraies ressources dans le compte Cloudflare.

   ```sh
   npm run deploy
   ```

   Wrangler peut poser ces questions, en anglais :

   | Question                                                  | Réponse                                                                                     |
   | --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
   | `Select an account`                                       | Le compte de l’étape 3                                                                      |
   | `About to apply … migration(s)`                           | Oui. Cela crée les tables                                                                   |
   | `Would you like to register a workers.dev subdomain now?` | Oui, puis choisir un nom. Dans `https://relais-studio.exemple.workers.dev`, c’est `exemple` |

À la fin, le terminal affiche l’adresse du magasin et la commande qui connecte le premier poste. La page de connexion est publique. Les tickets ne le sont pas : chaque requête demande un accès valide.

**Garder une copie privée de `wrangler.production.json`.** Le script vient d’écrire ce fichier dans le dossier, et Git l’ignore. Chaque mise à jour en a besoin. Sans lui, `npm run deploy` crée un second magasin, vide. [Que faire s’il est perdu](#le-fichier-wranglerproductionjson-est-perdu).

`claude-relais store deploy` lance le même script. Depuis un autre dossier, ajouter `--path /chemin/vers/ClaudeRelais`.

### Premier poste

Copier la commande affichée par le script. Remplacer `URL` par l’adresse du magasin et `compte` par son propre identifiant, en minuscules. Cet identifiant ne peut plus changer ensuite. La commande ressemble à ceci :

```sh
claude-relais login https://relais-studio.exemple.workers.dev \
  --profile equipe --bootstrap --account pilote \
  < "$HOME/.local/state/claude-relais/bootstrap/relais-studio.txt"
claude-relais whoami
```

Ce compte devient l’administrateur. `equipe` est le nom du magasin sur ce poste, et la suite de cette page l’utilise.

**`whoami` doit afficher `administrateur · oui`.** C’est la vraie vérification. `/api/health` ne prouve rien : il répond même quand les tables manquent. Ouvrir ensuite le tableau de bord :

```sh
claude-relais dashboard --open
```

### Retirer le premier secret

Le faire dès que `whoami` affiche `administrateur · oui`. Le secret n’ouvre plus rien, puisque l’administrateur existe. Supprimer son fichier, dont le chemin termine la commande de connexion. Ensuite, retirer le secret de Cloudflare et confirmer.

```sh
rm "$HOME/.local/state/claude-relais/bootstrap/relais-studio.txt"
npx wrangler secret delete RELAIS_BOOTSTRAP --config wrangler.production.json
```

Ne pas oublier le fichier : tant qu’il existe, chaque déploiement envoie de nouveau le secret.

### Deuxième poste du même compte

**Relier un deuxième poste tout de suite.** Le magasin a un seul compte administrateur, et un poste reste relié 365 jours. Si tous les postes de ce compte sont perdus ou expirés, Relais ne peut pas rendre l’accès.

Sur le premier poste, créer une invitation. Le code sert une fois, dans les 15 minutes.

```sh
claude-relais admin invite pilote --profile equipe
```

Sur le deuxième poste, saisir ce code quand le terminal le demande :

```sh
claude-relais login https://relais-studio.exemple.workers.dev --profile equipe
claude-relais whoami
```

`whoami` affiche aussi le jour où l’accès expire. Relier un autre poste avant ce jour. Le dernier poste administrateur ne peut pas se déconnecter.

Ne jamais copier `profile.json` d’un poste à l’autre. Chaque poste a besoin de son propre accès.

**L’administrateur s’en va ?** Relier à ce compte un poste de la personne qui prend la suite, avec une invitation du même genre. Cette personne [retire ensuite les anciens postes](#retirer-un-poste).

## 3. Inviter et révoquer

Ajouter `--profile equipe` aux commandes `admin`, comme ci-dessous. Sans cette option, elles agissent sur le profil actif. Une invitation créée avec le profil `local` ne sert à personne d’autre.

### Créer un projet

```sh
claude-relais admin project catalogue --name Catalogue --space Produit --profile equipe
```

Cette commande est inutile dans deux cas. `claude-relais init` crée le projet quand l’administrateur [lie un clone](#lier-un-clone). Et si le projet a déjà des tickets sur un poste, [les copier](#copier-les-tickets-dun-poste) le crée aussi.

Au départ, un seul ticket du projet tourne à la fois, pour tout le monde ensemble. Cette commande ouvre trois places :

```sh
claude-relais admin update-project catalogue --parallel 3 --profile equipe
```

`admin update-project` ne change que ce qui est nommé dans la commande.

### Inviter quelqu’un

**Dans la conversation**, sur un poste avec un écran. Lancer `claude-relais` dans un dossier lié et demander « Invite lea comme membre de catalogue ». Vérifier le compte et le rôle. Répondre **Je confirme pour lea** dans les cinq minutes. Une page privée affiche l’adresse et le code. Elle s’ouvre une seule fois, une minute au maximum.

**Dans un terminal**, par exemple en SSH :

```sh
claude-relais admin invite lea --profile equipe
claude-relais admin grant lea catalogue member --profile equipe
```

La première commande crée le compte et affiche le code. La seconde donne un [rôle](#qui-peut-faire-quoi). Sans rôle, lea ne voit aucun projet.

**Pour quelqu’un qui utilise seulement un navigateur**, ne pas inviter de poste. Créer un code web. Dans la conversation, demander un « accès web uniquement ».

```sh
claude-relais admin account sam --profile equipe
claude-relais admin grant sam catalogue reader --profile equipe
claude-relais admin web-code sam --profile equipe
```

Ce code sert une fois, dans les 5 minutes. La session dure huit heures au maximum. Ensuite, l’administrateur doit créer un nouveau code. La session s’arrête aussi si le poste qui a créé le code est retiré. Pour un usage régulier, inviter plutôt un poste.

Envoyer l’adresse et le code en privé, jamais dans un ticket ni dans la conversation avec Claude. `claude-relais profiles` affiche l’adresse. Pour annuler un code que personne n’a utilisé, trouver son identifiant avec `claude-relais admin devices --profile equipe`, puis lancer `claude-relais admin revoke-device ID --profile equipe`.

### Rejoindre un magasin

Il faut l’adresse du magasin et un code. Installer [Claude Relais](../README.fr.md#installation) et se connecter à Claude Code avant de demander le code : il ne dure que 15 minutes.

```sh
claude-relais login https://relais-studio.exemple.workers.dev --profile equipe
claude-relais whoami
claude-relais projects
```

Saisir le code quand le terminal le demande. Les autres voient ce poste sous le nom de l’ordinateur : ajouter `--label "Fixe du bureau"` à `login` pour en choisir un autre. Le magasin devient le profil par défaut de ce poste. Les tickets déjà présents restent dans le profil `local`. Si `projects` n’affiche aucun projet, demander un rôle. Ensuite, [lier son clone](#lier-un-clone).

**Un code web reçu ?** Ouvrir l’adresse dans un navigateur et y saisir le code. Il dure 5 minutes.

Depuis un poste relié, deux commandes connectent au tableau de bord. `claude-relais dashboard --open` l’ouvre sur ce poste. `claude-relais web-code` affiche un code à saisir dans un autre navigateur.

### Qui peut faire quoi

Un compte reçoit un rôle dans chaque projet : `reader` (lecteur), `member` (membre) ou `manager` (responsable). Tous ses postes le partagent. Une personne tient un ticket dès qu’elle l’a pris, sur un poste.

| Action                                                 | `reader` | `member`                                 | `manager`                                                                                   |
| ------------------------------------------------------ | -------- | ---------------------------------------- | ------------------------------------------------------------------------------------------- |
| Lire les tickets, les résultats et les coûts           | Oui      | Oui                                      | Oui                                                                                         |
| Créer un ticket                                        | Non      | Pour soi                                 | Pour tout le monde                                                                          |
| Attribuer un ticket à quelqu’un, ou le proposer à tous | Non      | Non                                      | Oui                                                                                         |
| Demander le départ d’un ticket                         | Non      | S’il lui est attribué                    | N’importe lequel                                                                            |
| Prendre un ticket et y travailler                      | Non      | S’il lui est attribué, ou proposé à tous | S’il lui est attribué, ou proposé à tous                                                    |
| Répondre à une question                                | Non      | En tenant le ticket                      | En tenant le ticket, s’il a été proposé à tous, ou si la question est pour les responsables |
| Accepter un plan, approuver ou renvoyer une livraison  | Non      | En ayant écrit le ticket ou en le tenant | N’importe lequel                                                                            |
| Arrêter ou rendre un ticket                            | Non      | Sur le poste qui le tient                | N’importe lequel                                                                            |
| Donner, changer ou retirer un rôle                     | Non      | Non                                      | Oui, jusqu’à `manager`                                                                      |
| Relier son propre deuxième poste                       | Oui      | Oui                                      | Oui                                                                                         |

**L’administrateur** est responsable de tous les projets. Seul ce compte peut inviter une nouvelle personne, donner un code web à quelqu’un d’autre, créer un projet, supprimer un compte, mettre le magasin en pause et y copier des tickets locaux.

Bon à savoir :

- La personne qui a écrit un ticket proposé à tous peut aussi répondre à ses questions.
- Dans un navigateur, chacun lit, répond, accepte, approuve et renvoie avec les mêmes droits. Tout le reste demande un poste.
- Le diff complet se trouve seulement sur le poste qui a fait le travail.
- **Aucune deuxième personne n’est exigée.** La personne qui a fait le travail peut l’approuver. Pour exiger quelqu’un d’autre, protéger la branche chez l’hébergeur Git.
- Chacun est prévenu pour ses propres tickets. Les responsables sont aussi prévenus des questions auxquelles ils peuvent répondre et des tickets qui ont besoin d’aide, mais pas des livraisons des autres. Les lecteurs ne sont jamais prévenus.

Pour changer un rôle, donner le nouveau :

```sh
claude-relais admin members catalogue --profile equipe
claude-relais admin grant lea catalogue manager --profile equipe
claude-relais admin revoke lea catalogue --profile equipe
```

Dans la conversation, essayer « Passe lea en membre », « Quels postes utilise lea ? » ou « Retire uniquement l’accès à catalogue pour lea ». Chaque changement se confirme à part.

Pour refuser toute décision depuis un navigateur, donner au Worker la variable `RELAIS_READ_ONLY` avec la valeur `1` :

```sh
npx wrangler secret put RELAIS_READ_ONLY --config wrangler.production.json
```

La même commande avec `delete` à la place de `put` autorise de nouveau les décisions.

### Supprimer l’accès d’un membre

**Supprimer une personne ne libère pas ses tickets.** Suivre cet ordre.

1. **Récupérer d’abord ses changements.** Le travail inachevé se trouve seulement sur son poste. Le faire terminer ou pousser.

2. **Supprimer le compte.** La première commande montre seulement ce qui sera retiré. La seconde le fait.

   ```sh
   claude-relais admin remove-account lea --profile equipe
   claude-relais admin remove-account lea --profile equipe --apply
   ```

   Dans la conversation, demander la suppression du compte, lire l’aperçu, puis répondre **Supprime le compte lea**.

3. **Donner ses tickets à quelqu’un d’autre.** Un ticket en cours doit être arrêté, puis rendu, puis attribué.

   ```sh
   claude-relais stop ID --profile equipe
   claude-relais release ID --profile equipe
   claude-relais edit ID --assignee pilote --profile equipe
   ```

   `--assignee '*'` le propose à tous. Pour un ticket qui n’a pas commencé, `edit` suffit. La colonne **Attribué à** du tableau de bord montre les tickets encore attribués à lea.

Le compte perd aussitôt ses rôles, ses postes, ses codes et ses sessions de navigateur. Son identifiant ne pourra plus jamais servir. Les tickets et leur historique restent dans le magasin, et les copies locales restent sur le poste de cette personne. Le compte administrateur ne peut pas être supprimé.

### Retirer un poste

Terminer ou rendre d’abord les tickets qu’il tient. Ensuite, lancer cette commande sur le poste lui-même :

```sh
claude-relais logout --profile equipe
```

Ou le retirer depuis un autre poste, avec son identifiant :

```sh
claude-relais admin devices --profile equipe
claude-relais admin revoke-device ID --profile equipe
```

Ses sessions de navigateur et ses codes inutilisés s’arrêtent avec lui. Les autres postes du compte continuent de fonctionner.

### Reconnecter un poste

Se déconnecter, demander une nouvelle invitation pour le même compte, puis se connecter de nouveau :

```sh
claude-relais logout --profile equipe
claude-relais login https://relais-studio.exemple.workers.dev --profile equipe
```

Les réglages, les notes de sujet et les worktrees restent sur le disque. Le poste reçoit un nouvel identifiant : un responsable doit donc rendre les tickets tenus sous l’ancien. Pour un autre compte ou un autre magasin, choisir un autre nom avec `--profile`.

## 4. Lier les clones et copier le magasin local

### Lier un clone

Lancer ces commandes dans chaque clone, sur chaque poste :

```sh
claude-relais profile use equipe
claude-relais init --project catalogue --check 'node --test'
claude-relais profile pin equipe
```

Le magasin partage les tickets. Les fichiers, les commandes de contrôle et les secrets restent sur chaque poste. Chaque poste règle donc les siens.

La dernière commande garde ce magasin pour ce dossier, même si le profil par défaut change. Dans la conversation, demander « Retiens ce profil pour ce dossier » et répondre **Je confirme ce profil**. `claude-relais profile use local` remet le magasin local par défaut. [Retenir un profil par dossier](https://moukrea.github.io/ClaudeRelais/fr/#storage).

Pour un dossier parent qui contient plusieurs clones, y lancer `claude-relais init --space Produit`.

Avec le service en arrière-plan, relancer `claude-relais service install` pendant que `equipe` est le profil actif. Le service suit un seul profil.

### Copier les tickets d’un poste

La copie va dans un seul sens, du magasin local vers le magasin partagé. L’administrateur la lance sur le poste qui contient les tickets locaux.

1. **Terminer ou rendre chaque ticket en cours.** Seuls les tickets ouverts, livrés ou retirés peuvent être copiés. Un chantier doit être livré en entier, ou pas du tout.

2. **Sauvegarder, puis prévisualiser.** La seconde commande n’écrit rien. D’anciens tickets peuvent contenir des noms ou des secrets : les relire d’abord.

   ```sh
   claude-relais store backup /chemin/prive/magasin.sqlite --profile local
   claude-relais store migrate --profile equipe --project catalogue
   ```

3. **Copier, puis vérifier.**

   ```sh
   claude-relais store migrate --profile equipe --project catalogue --apply
   claude-relais status --profile equipe --project catalogue --all
   ```

4. **Travailler seulement dans le magasin partagé.** Y [lier son clone](#lier-un-clone). Le magasin local reste tel quel.

La copie crée le projet. S’il existe déjà dans le magasin partagé, son nom, ses espaces et son résumé doivent être les mêmes dans les deux magasins.

Utiliser `--all` à la place de `--project catalogue` si des tickets dépendent d’un autre projet, ou pour copier les chantiers d’espace et les fiches d’interface.

La copie peut être relancée. Elle ajoute ce qui est nouveau et ignore ce qui est déjà là. Si un ticket a changé dans les deux magasins, la copie s’arrête là et n’écrase rien. Elle refuse un ticket ou un chantier de plus de 4 Mo.

**Ces éléments ne sont pas copiés :**

| Non copié                                                                   | Que faire                                                                                                    |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Images et sons                                                              | Garder la sauvegarde                                                                                         |
| Places, nombre de questions et règle d’approbation du projet                | `claude-relais admin update-project catalogue --parallel 3 --questions 5 --approval checks --profile equipe` |
| Demandes de départ                                                          | `claude-relais launch ID --profile equipe`                                                                   |
| La personne à qui un ticket était attribué. L’administrateur prend sa place | `claude-relais edit ID --assignee lea --profile equipe`. Un ticket proposé à tous le reste                   |
| Comptes et rôles                                                            | [Inviter chaque personne](#inviter-quelquun)                                                                 |
| Commandes de contrôle et notes de sujet                                     | Régler de nouveau les contrôles avec `init`. Les notes restent dans le profil `local`                        |

## 5. Exploitation et sauvegardes

### Ce que le magasin reçoit

**Il reçoit** le texte des tickets : titres, critères, notes, questions avec leurs choix, réponses, plans, relectures, découvertes, résumés, hypothèses et rapports. Il reçoit aussi :

- les chemins nommés par un ticket, les noms des fichiers modifiés, les empreintes des commits et les liens des demandes de fusion,
- les noms des contrôles courants comme `node --test`, et les noms des tests déjà en échec avant le changement,
- le modèle, les tokens, les coûts et les identifiants de session,
- les noms des postes et le journal des accès,
- les fiches d’interface, les demandes entre projets et les chantiers d’espace.

Les images et les sons d’une question sont effacés une fois la réponse donnée. Ceux joints à une réponse, une correction ou une note sont gardés.

**Il ne reçoit jamais** le dépôt, le diff complet, les conversations, les réglages, les commandes de contrôle, les notes de sujet ni les chemins des dossiers. Un texte peut quand même citer du code ou un secret : le relire avant de l’envoyer.

Claude reçoit ce dont il a besoin pour son travail, comme dans toute session Claude Code.

Le magasin garde seulement une empreinte de chaque code et de chaque accès de poste. Il vérifie les droits à chaque requête. Aucun script ne peut lire le cookie du navigateur (HttpOnly, SameSite Strict, Secure).

### Mettre à jour

**Mettre à jour le magasin d’abord, puis chaque poste.** Un magasin récent répond aux programmes plus anciens. Un magasin plus ancien refuse ce qu’il ne connaît pas.

1. [Sauvegarder](#sauvegarder).

2. Dans le dossier qui contient `wrangler.production.json` :

   ```sh
   git pull --ff-only
   npm ci --include=dev
   npm run deploy
   git describe --tags
   ```

   Répondre oui si Wrangler demande d’appliquer des migrations. `No migrations to apply!` est une réponse normale. La dernière commande affiche la version, par exemple `v0.22.10`. La noter : rien n’affiche ensuite la version d’un magasin.

3. Sur chaque poste :

   ```sh
   claude-relais update --apply
   ```

### Sauvegarder

Le faire avant chaque mise à jour.

1. Copier `wrangler.production.json` dans un endroit privé.

2. Noter le repère de la base. C’est le point auquel il est possible de revenir.

   ```sh
   npx wrangler d1 time-travel info DB --config wrangler.production.json
   ```

   Cloudflare garde ces points 7 jours avec l’offre gratuite et 30 jours avec l’offre payante.

3. Pour garder les textes plus longtemps, copier aussi les tables hors du dépôt. Il faut `jq`.

   ```sh
   umask 077
   copy="$HOME/relais-$(date +%Y%m%d-%H%M%S)" && mkdir "$copy"
   d1() { npx wrangler d1 execute DB --remote --json --config wrangler.production.json --command "$1"; }
   for table in $(d1 "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*'" | jq -r '.[0].results[].name'); do
     d1 "SELECT * FROM \"$table\"" > "$copy/$table.json" || break
   done
   ```

   Cette copie est faite pour être lue. Aucune commande ne la recharge dans un magasin. Ne pas la remplacer par `wrangler d1 export` : ce fichier change certains retours à la ligne dans les textes.

### Restaurer

Cloudflare remet toute la base comme elle était au moment choisi. **Tout ce qui a été écrit depuis est perdu.**

1. **Mettre le magasin en pause.** Plus rien ne démarre, sur aucun poste. Il reste possible d’écrire des tickets et des réponses : prévenir les autres.

   ```sh
   claude-relais admin pause --profile equipe
   ```

2. **Restaurer**, avec le repère noté. Sans repère, remplacer `--bookmark` par une heure, par exemple `--timestamp=2026-12-27T10:00:00Z`.

   ```sh
   npx wrangler d1 time-travel restore DB --config wrangler.production.json --bookmark=REPERE
   ```

   Répondre `y`. Wrangler affiche alors le repère précédent. Le noter : il annule cette restauration.

3. **Remettre en pause**, avec la commande de l’étape 1. La pause est gardée dans la base, elle est donc aussi revenue en arrière.

4. **Vérifier les accès.** Un accès retiré depuis ce moment fonctionne de nouveau : le retirer encore. Un poste relié depuis ne fonctionne plus : l’inviter de nouveau.

   ```sh
   claude-relais admin accounts --profile equipe
   claude-relais admin devices --profile equipe
   claude-relais admin log --profile equipe
   ```

5. **Vérifier les tickets en cours.** Le magasin peut être en retard sur le poste qui y travaille.

6. **Lever la pause.**

   ```sh
   claude-relais admin pause --off --profile equipe
   ```

En savoir plus sur [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/).

### Limites

| Quoi                                                | Limite                                                                                                          |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Tickets d’un projet qui tournent en même temps      | 1 au départ, 8 au maximum                                                                                       |
| Questions qu’un ticket peut poser                   | 2 au départ, 100 au maximum                                                                                     |
| Critères d’un ticket                                | 24 000 caractères et 64 chemins                                                                                 |
| Une réponse, une correction, une note ou un rapport | 12 000 caractères                                                                                               |
| Images et sons                                      | 1 Mo chacun. Six images et un son pour une question, sept fichiers pour une réponse, une correction ou une note |
| Un poste relié                                      | 365 jours                                                                                                       |
| Une invitation pour un poste                        | 15 minutes, un seul usage                                                                                       |
| Un code web                                         | 5 minutes, un seul usage                                                                                        |
| Une session dans un navigateur                      | 8 heures                                                                                                        |

**Un poste silencieux.** Un poste au travail se signale toutes les 30 secondes. Un `stop` envoyé d’un autre poste lui parvient à ce moment-là. Après deux minutes de silence, le tableau de bord affiche **Sans signal**. Après dix minutes, sa place va à un autre ticket. Le ticket lui-même reste à son poste, puisque le travail s’y trouve.

**Non inclus :** l’inscription publique, la connexion unique (SSO), la synchronisation avec Jira ou Linear, et la suppression des anciens tickets.

**Garder une CI indépendante sur les branches protégées.** Chaque poste annonce ses propres résultats.

**Derrière un proxy**, laisser passer les connexions WebSocket.

## 6. En cas de problème

| Ce qui s’affiche                                               | Que faire                                                                                                                                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Session expirée ou révoquée`                                  | Le poste a été retiré, ou ses 365 jours sont passés. [Le reconnecter](#reconnecter-un-poste)                                                                                                                       |
| `Code invalide, déjà utilisé ou expiré`                        | Un code sert une fois, pendant 15 minutes sur un poste et 5 minutes dans un navigateur. En demander un nouveau                                                                                                     |
| `Origine HTTPS requise`                                        | Donner l’adresse seule, par exemple `https://relais-studio.exemple.workers.dev`, sans rien après                                                                                                                   |
| `Profil déjà présent`                                          | Ce poste a déjà un magasin de ce nom. Lancer `claude-relais profile use equipe`, ou choisir un autre nom                                                                                                           |
| `Profil inconnu` ou `Lancer login pour ce profil`              | Ce poste ne connaît pas ce nom. `claude-relais profiles` affiche ceux qu’il connaît                                                                                                                                |
| `projects` n’affiche aucun projet                              | Le compte n’a pas encore de rôle. S’adresser à un responsable ou à l’administrateur                                                                                                                                |
| `No private display available`                                 | Aucun écran ne peut montrer le code, il a donc été annulé. Lancer `claude-relais admin invite lea --profile equipe` dans un terminal                                                                               |
| `Destinataire sans droit de travail`                           | Un ticket ne peut pas être attribué à un lecteur ni à un compte supprimé. Donner le rôle `member`, ou choisir quelqu’un d’autre                                                                                    |
| `Définition distante différente pour catalogue`                | Son nom, ses espaces ou son résumé ne sont pas les mêmes dans les deux magasins. Les comparer avec `claude-relais projects --profile local` et `--profile equipe`, puis en corriger un avec `admin update-project` |
| `Installation déjà initialisée`                                | L’administrateur existe. Demander une invitation                                                                                                                                                                   |
| `Initialisation non autorisée`                                 | Le premier secret n’est pas celui de Cloudflare. Si aucun compte n’existe encore, lancer `npm run deploy -- --bootstrap`, puis la commande affichée                                                                |
| `Erreur interne du service` à la première connexion            | Les tables manquent. Voir [Les migrations ont été refusées](#les-migrations-ont-été-refusées)                                                                                                                      |
| `Erreur interne du service` ou `Réponse inattendue du serveur` | Sur un magasin qui marchait, voir [Une limite du jour est atteinte](#une-limite-du-jour-est-atteinte)                                                                                                              |

### Le fichier wrangler.production.json est perdu

S’il en reste une copie, la remettre dans le dossier.

Sans copie, **ne pas lancer `npm run deploy` seul :** il créerait un second magasin, vide. Trouver le nom et l’identifiant de la base, puis les donner une fois au script. `RELAIS_WORKER` est le premier mot de l’adresse du magasin.

```sh
npx wrangler d1 list
export RELAIS_WORKER=relais-studio RELAIS_DATABASE=relais-studio RELAIS_D1_ID=IDENTIFIANT_DE_LA_BASE
npm run deploy
```

Le script écrit de nouveau le fichier. Il envoie aussi un nouveau premier secret et affiche la commande d’un premier poste. Ne pas lancer cette commande, puisque l’administrateur existe déjà. [Retirer le secret](#retirer-le-premier-secret) de nouveau.

Les mêmes commandes terminent un premier déploiement qui s’est arrêté après avoir créé la base, avant d’avoir écrit le fichier. Dans ce cas, personne n’est encore connecté : lancer la commande affichée.

### Une limite du jour est atteinte

Avec l’offre gratuite, le magasin fonctionne de nouveau à 00:00 UTC. Pour continuer plus tôt, passer le compte Cloudflare à l’offre payante.

Le travail en cours reste sur chaque poste. Une session qui ne reçoit aucune réponse du magasin pendant dix minutes s’arrête. Quand le magasin répond de nouveau, lancer `claude-relais recover ID`, puis `claude-relais go ID`.

### Les migrations ont été refusées

Après une réponse non à Wrangler, le magasin est en ligne sans ses tables, ou avec les anciennes. Relancer `npm run deploy` et répondre oui.

### Il ne reste aucun poste administrateur

Relais ne peut pas rendre l’accès, et le premier secret ne réinitialise pas un compte existant. Les membres et les responsables gardent leurs rôles, mais personne ne peut plus inviter une nouvelle personne, créer un projet ou supprimer un compte. C’est pourquoi un [deuxième poste](#deuxième-poste-du-même-compte) est important.

## 7. Répéter en local

Un magasin partagé peut s’essayer sur un seul poste, sans compte Cloudflare. Dans le dossier du code source, préparer un premier secret et démarrer le magasin. La première commande refuse de remplacer un fichier `.dev.vars` existant. Répondre oui quand Wrangler demande d’appliquer les migrations.

```sh
node -e 'const fs=require("node:fs"), c=require("node:crypto"); fs.writeFileSync(".dev.vars", "RELAIS_BOOTSTRAP="+c.randomBytes(32).toString("hex")+"\n", {mode:0o600,flag:"wx"})'
npm run dev
```

Dans un second terminal, dans le même dossier, utiliser le port affiché par Wrangler :

```sh
sed -n 's/^RELAIS_BOOTSTRAP=//p' .dev.vars | \
  claude-relais login http://127.0.0.1:8787 --profile essai --bootstrap --account pilote
claude-relais whoami
claude-relais admin project atelier --name Atelier --space Démo
claude-relais dashboard --open
```

La fois suivante, sauter `login` : le profil `essai` est prêt. Revenir à ses tickets avec `claude-relais profile use local`. Une adresse sans HTTPS est acceptée sur ce poste seulement.

Les scénarios de test complets sont dans [Développement et tests](development.fr.md).
