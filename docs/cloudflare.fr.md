# Partager les tickets avec Cloudflare

[English](cloudflare.md) · [Guide illustré](https://moukrea.github.io/ClaudeRelais/fr/#cloud) · [Utilisation quotidienne](guide.fr.md)

Un Worker sert le tableau de bord et l’API. Un Durable Object signale les changements aux postes connectés. Une base D1 contient les comptes, les projets, les droits, les tickets et leurs événements. Une session de navigateur lit, et peut répondre à une question, valider ou refuser un plan, approuver ou renvoyer une livraison, avec les droits de son compte. Tout le reste demande un poste, et la CLI de chaque poste reçoit son propre accès. Les postes exécutent les travaux pour lesquels ils disposent d’un clone et d’une recette.

**Décision avant une publication réelle.** Choisir le compte Cloudflare, l’administrateur initial, les données admissibles, l’emplacement de D1 et la durée de conservation. Utiliser un magasin séparé si deux organisations ont des politiques incompatibles. Les espaces organisent l’affichage. Un administrateur voit tous les projets du magasin. Les tests locaux ne créent aucune ressource distante.

## 1. Répéter en local

Le poste de déploiement utilise les **sources de ClaudeRelais**, Node.js 22.19 ou plus récent et npm. Wrangler est fourni à la version indiquée dans le dépôt. Les autres membres installent la [CLI native](../README.fr.md#installation).

```sh
git clone https://github.com/moukrea/ClaudeRelais.git
cd ClaudeRelais
npm ci --include=dev
npm run deploy -- --dry-run
```

Pour une répétition complète facultative, installer les [outils de développement](development.fr.md) dont Rust et lancer `npm run test:cloud`.

Le test applique les [migrations D1](https://developers.cloudflare.com/d1/reference/migrations/) dans une base locale jetable. Il démarre le Worker sur la boucle locale, connecte deux postes fictifs et un lecteur, vérifie les droits et la prise concurrente, importe une sauvegarde logique et teste les ressources web. Le déploiement à blanc compile les fichiers. Il ne vérifie pas les droits de ton compte Cloudflare.

Pour garder une instance de développement, créer un fichier `.dev.vars` local privé. La commande refuse de remplacer un fichier existant.

```bash
node -e 'const fs=require("node:fs"), c=require("node:crypto"); fs.writeFileSync(".dev.vars", "RELAIS_BOOTSTRAP="+c.randomBytes(32).toString("hex")+"\n", {mode:0o600,flag:"wx"})'
npm run dev
```

Dans un second terminal au même endroit, remplacer le port si Wrangler en affiche un autre. Cette commande consomme le secret d’amorçage initial. À la prochaine ouverture, utiliser le profil existant.

```bash
sed -n 's/^RELAIS_BOOTSTRAP=//p' .dev.vars | \
  claude-relais login http://127.0.0.1:8787 --profile essai --bootstrap --account pilote
claude-relais whoami
claude-relais admin project atelier --name Atelier --space Démo
claude-relais dashboard --open
claude-relais profile use local
```

Le profil `essai` pointe vers cet émulateur seulement. Conserver un répertoire D1 distinct pour les tests. L’HTTP sans TLS est accepté uniquement sur une origine de boucle locale. Les profils distants nécessitent une origine HTTPS sans chemin, identifiant ni paramètre.

### Vérifier le parcours complet en HTTPS

Avec OpenSSL, curl et un navigateur Chromium compatible, exécuter `npm run test:https`. Le scénario crée une instance locale éphémère avec un certificat jetable. La CLI crée deux projets et un compte de lecture. Le navigateur vérifie la connexion par code dans le fragment de l’adresse, la suppression de ce code de l’historique courant, les attributs du cookie `__Host-relais`, la consultation du seul projet autorisé, le refus d’écriture et la révocation automatique. Le test vérifie aussi la réception d’une question par WSS sur le poste. Il bloque les requêtes vers une autre origine. La CLI vérifie le certificat local avec une autorité dédiée au processus. Le navigateur de test accepte le certificat auto-signé dans ce seul contexte jetable. Aucun certificat n’est installé sur la machine.

## 2. Créer une instance partagée

**Les commandes suivantes créent réellement des ressources Cloudflare.** Vérifier [les limites et la tarification D1](https://developers.cloudflare.com/d1/platform/pricing/), [celles de Workers](https://developers.cloudflare.com/workers/platform/pricing/) et [celles de Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/). Le compte doit pouvoir créer et administrer D1, les Workers, les Durable Objects et leurs secrets. Le script utilise `workers.dev` par défaut. La page de connexion y est accessible publiquement. Les données requièrent une session valide.

```bash
npx wrangler login
npx wrangler whoami
npm run deploy
```

Depuis le dépôt, `claude-relais store deploy` lance aussi le script. Depuis un autre dossier, ajouter `--path /chemin/vers/ClaudeRelais`. Par défaut, il choisit un nom `claude-relais-XXXXXXXX`, crée D1 et enregistre `wrangler.production.json` dans le dépôt. Ce fichier est ignoré par Git. Il applique les migrations distantes puis publie le Worker, le Durable Object, [les ressources statiques](https://developers.cloudflare.com/workers/static-assets/binding/) et le [secret d’amorçage](https://developers.cloudflare.com/workers/configuration/secrets/). Le secret est généré localement et transmis via un fichier temporaire privé.

Pour personnaliser la première installation, exporter les variables souhaitées **avant** `npm run deploy`. Une configuration de production déjà présente est réutilisée.

| Variable              | Rôle                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RELAIS_WORKER`       | Nom unique du Worker, par exemple `relais-studio`                                                                                                                                                       |
| `RELAIS_DATABASE`     | Nom de la base, par défaut celui du Worker                                                                                                                                                              |
| `RELAIS_D1_ID`        | UUID d’une base existante. Évite de créer une autre base. Vérifier la correspondance avec le nom et le compte                                                                                           |
| `RELAIS_JURISDICTION` | Option `--jurisdiction` de Wrangler à la création, par exemple `eu`. Lire la [documentation sur la localisation D1](https://developers.cloudflare.com/d1/configuration/data-location/) avant de choisir |

Conserver une copie privée de `wrangler.production.json` pour les mises à jour. Si la création D1 a réussi puis le script s’est interrompu avant l’écriture de ce fichier, consulter `npx wrangler d1 list` et relancer avec le nom et l’UUID existants. Éviter de créer une instance différente depuis le second poste.

### Premier poste

Le script imprime une commande incluant le chemin exact du fichier de secret, sans afficher sa valeur. Utiliser l’URL renvoyée par Wrangler et remplacer le nom du compte. Exemple avec l’emplacement par défaut.

```bash
claude-relais login https://relais-studio.exemple.workers.dev \
  --profile equipe --bootstrap --account pilote \
  < "$HOME/.local/state/claude-relais/bootstrap/relais-studio.txt"
claude-relais whoami
claude-relais admin devices
claude-relais dashboard --open
```

Une seule création de compte administrateur est autorisée. Après connexion et contrôle du second poste, retirer le secret du Worker avec `npx wrangler secret delete RELAIS_BOOTSTRAP --config wrangler.production.json`. Supprimer également **ce fichier de secret local précis** pour que le déploiement suivant ne le réintroduise pas. Si la première publication a échoué et qu’aucun compte n’existe, `npm run deploy -- --bootstrap` permet de préparer le secret manquant.

### Deuxième poste du même compte

Sur le premier poste, `claude-relais admin invite pilote` fournit un code d’enrôlement valable quinze minutes, utilisable une fois. Le transmettre par un canal privé. Sur l’autre machine, utiliser la même URL, puis saisir le code à l’invite masquée.

```bash
claude-relais login https://relais-studio.exemple.workers.dev --profile equipe
claude-relais whoami
claude-relais projects
claude-relais dashboard --open
```

Chaque poste a son identifiant, son jeton et ses recettes. Ne jamais copier le fichier `profile.json` entre machines. Une session de poste distant expire après un an. Avant expiration, enrôler un poste de remplacement depuis un accès valide. Un poste ne peut pas déconnecter le dernier accès administrateur valide via `logout`. Préserver deux accès administrateur distincts au **même compte**. Le secret initial ne réinitialise pas un compte qui existe déjà.

### Reconnecter un poste

`claude-relais logout` révoque le jeton du poste distant et revient au profil local. Un compte déjà révoqué peut se déconnecter localement. Les recettes, notes de sujet et dossiers de travail restent sur le disque. Avant de se déconnecter, terminer ou rendre les prises du poste. Une nouvelle connexion reçoit un identifiant de poste distinct.

Sur un profil déjà utilisé, `login` vérifie l’URL, l’identifiant du magasin et le compte attendu. Seule une nouvelle invitation pour le même compte du même magasin permet de reprendre ce profil. Une invitation pour un autre membre reste utilisable avec un autre `--profile`. Une nouvelle base à la même adresse nécessite aussi un profil neuf. Les bases existantes reçoivent leur identifiant par la troisième migration. Les profils antérieurs sans identité enregistrée doivent utiliser un nom neuf à la prochaine connexion.

## 3. Inviter et révoquer

Après la configuration, lance `claude-relais` dans le dossier lié. Demande « Invite lea en lecture seule sur catalogue ». Vérifie le compte et le rôle. Réponds **Je confirme pour lea** dans les cinq minutes. Un administrateur peut créer le compte, donner le rôle et préparer l’invitation en une demande. Pour un invité, précise **accès web uniquement**. Transmets l’adresse et le code à usage unique en privé, hors du chat. Un nouveau poste hérite de tous les rôles du compte.

Essaie « Passe lea en membre », « Quels postes utilise lea ? » ou « Retire uniquement l’accès à catalogue pour lea ». La suppression d’un compte exige un aperçu suivi de **Supprime le compte lea**. Un message valide une seule opération. Si une étape a échoué, vérifie le compte et le projet avant de reprendre.

### Commandes facultatives

```bash
claude-relais admin project catalogue --name Catalogue --space Produit,Atelier
claude-relais admin account lea
claude-relais admin grant lea catalogue reader
claude-relais admin members catalogue
claude-relais admin web-code lea
```

Pour un lecteur exclusivement web, `admin account lea` crée un compte sans émettre d’invitation de poste. Après attribution des droits, transmettre en privé l’URL du Worker et le code de `admin web-code lea`. Il ouvre une session navigateur avec un seul usage du code. Pour annuler un code en attente, utiliser `admin revoke-device IDENTIFIANT` avec son identifiant ou celui listé par `admin devices`.

Pour donner un accès CLI, utiliser `admin invite lea`. La commande crée le compte si besoin et émet un code à usage unique pour un poste. Les utilisateurs déjà enrôlés génèrent leur propre code navigateur avec `web-code` ou `dashboard --open`. L’opération `admin update-project catalogue --name "Nouveau nom"` met à jour les champs fournis et conserve les espaces si `--space` est omis.

| Accès                             | Lire les projets accordés  | Créer et prendre des tickets         | Affecter et gérer les droits du projet | Créer des comptes et projets |
| --------------------------------- | -------------------------- | ------------------------------------ | -------------------------------------- | ---------------------------- |
| `reader`                          | Oui                        | Non                                  | Non                                    | Non                          |
| `member`                          | Oui                        | Oui, selon la prise et l’affectation | Non                                    | Non                          |
| `manager`                         | Oui                        | Oui                                  | Oui, sur ses projets                   | Non                          |
| Administrateur du magasin         | Tous                       | Oui                                  | Oui                                    | Oui                          |
| Navigateur, quel que soit le rôle | Selon les droits du compte | Non                                  | Non                                    | Non                          |

Un responsable peut gérer les droits d’un compte existant sur son projet. Un membre peut générer un autre code pour son propre compte. Les prises actives sont nominatives, y compris si plusieurs appareils utilisent le même compte. Un administrateur peut gérer les accès ou demander un arrêt. Une autre machine ne possède pas pour autant le worktree à livrer.

```bash
claude-relais admin grant lea catalogue member
claude-relais admin grant lea catalogue manager
claude-relais admin revoke lea catalogue
claude-relais admin devices
claude-relais admin revoke-device IDENTIFIANT
claude-relais admin log
```

Un code web expire en cinq minutes et sert une fois. Une session navigateur dure huit heures au maximum. Le cookie est HttpOnly, SameSite Strict et Secure en HTTPS. Les jetons aléatoires sont comparés à leurs empreintes côté service. Les autorisations sont relues à chaque requête. La révocation du poste coupe ses sessions navigateur et les codes encore rattachés. Les autres postes déjà enrôlés sont indépendants.

### Supprimer l’accès d’un membre

Révoquer un droit de projet laisse les autres intacts. Pour le départ d’un membre, l’administrateur peut retirer le compte du service. Examiner les prises, sauvegarder les modifications Git et organiser la reprise avant de confirmer.

```bash
claude-relais admin accounts
claude-relais admin remove-account lea
# Après vérification du nombre de projets, des accès et des prises
claude-relais admin remove-account lea --apply
claude-relais admin log
```

L’application supprime les droits, les invitations, les codes ainsi que les sessions web et les accès de poste de ce compte. Son identifiant reste réservé définitivement. Les tickets, leurs auteurs et l’historique sont conservés. Les prises nécessitent une vérification puis une réaffectation si besoin. Cette commande n’efface ni les copies locales ni les données personnelles de l’historique. Elle ne s’applique pas au compte administrateur.

## 4. Lier les clones et copier le magasin local

Sur chaque machine, utiliser `claude-relais profiles` puis `claude-relais profile use equipe`. Depuis le dossier parent hors Git, lancer `init --space Produit`, puis `init --project catalogue` dans le clone correspondant avec ses commandes de preuve. Le magasin partage des tickets et de l’historique. Il ne synchronise ni fichiers Git, ni secrets, ni commandes shell. Demander « Retiens ce profil pour ce dossier » puis répondre **Je confirme ce profil** après vérification. `profile use local` rétablit SQLite par défaut. Une préférence de dossier reste prioritaire. [Retenir un profil par dossier](https://moukrea.github.io/ClaudeRelais/fr/#storage). La plupart des commandes administratives acceptent aussi `--profile NOM`.

**Migration facultative, dans un seul sens.** Faire une sauvegarde puis contrôler les champs partagés avant transmission. Sur le poste source, avec une connexion administrateur distante active, utiliser par exemple les commandes suivantes.

```bash
claude-relais store backup /chemin/prive/magasin.sqlite --profile local
claude-relais store migrate --profile equipe --project catalogue
claude-relais store migrate --profile equipe --project catalogue --apply
claude-relais status --profile equipe --project catalogue --all
```

Sans `--apply`, le client présente la cible, les projets et le nombre de tickets. Utiliser `--all` à la place de `--project ID` pour inclure les projets dont les dépendances traversent plusieurs dépôts. Un projet existant doit avoir la même définition. Terminer ou rendre les prises. Finir les chantiers partiellement assemblés. Un ticket ou chantier dont la représentation dépasse 4 Mo demande un traitement d’archive séparé.

Utiliser `--all` pour les chantiers d’espace et les fiches partagées. L’aperçu liste chaque fournisseur et son destinataire. Vérifier le texte de chaque fiche et l’autorisation des demandes avant la copie. Si une fiche existe déjà sur la cible, elle doit être identique. Migrer un seul projet ne republie aucune fiche. Terminer chaque étape en cours ou libérer sa prise. Une demande en attente reste soumise au responsable du projet destinataire.

Les tickets ouverts reviennent au backlog, les livraisons gardent leurs preuves et les événements antérieurs sont conservés. Les affectations nominatives locales sont rattachées au compte administrateur importateur. Réaffecter le travail à distribuer après contrôle. Les identifiants de session actifs et les comptes, jetons de poste et recettes locales ne sont pas importés. Les commentaires historiques peuvent citer des noms et des données sensibles. Les événements d’import sont identifiés.

Une transaction protège un ticket ou un chantier entier. Un problème sur une unité suivante ne défait pas les unités déjà importées. Relancer la même commande ignore les copies identiques. Un ticket qui a avancé à la source est complété à la destination, tant qu’il n’y a pas changé et qu’il n’est pas dans un lot. Toute autre collision est refusée et rien n’est écrasé. Ne pas continuer à travailler en parallèle sur les deux copies. Le profil local reste intact.

## 5. Exploitation et sauvegardes

- Vérifier `/api/health` et `whoami`, puis la connexion d’un lecteur sans droit sur un autre projet. `dashboard --open` utilise un code dans le fragment de l’URL, supprimé par l’application à l’ouverture. Pour un terminal partagé, préférer une saisie privée. Ne pas publier de capture d’un code valide.
- Les champs envoyés à D1 incluent titres, critères, périmètres, dépendances, auteurs, étiquettes de poste, identifiants de session, notes, réponses, hypothèses, noms des fichiers modifiés, résumés, SHA, références, compteurs et noms de contrôles reconnus tels que `node --test`. La preuve automatique ne retient que des noms exacts prédéfinis. Elle exclut les arguments supplémentaires, chemins et scripts personnalisés. Le lanceur ne téléverse pas le dépôt, le diff intégral ou le transcript. Les champs libres peuvent toutefois contenir du code ou des secrets. Relire avant envoi. Claude reçoit par ailleurs les données dont il a besoin pour travailler selon le chemin choisi.
- D1 reçoit aussi les demandes partagées, le texte et les destinataires des fiches, les chantiers d’espace, les références des jalons et les commits vérifiés ensemble. Garder les secrets hors de ces champs. Les fichiers du test commun proviennent uniquement des copies Git locales.
- Un service par poste et par profil écoute `/api/live` après authentification. Chaque tableau visible ouvre son propre canal. Un [Durable Object compatible avec l’hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) transmet uniquement `ready`, `change` ou `revoked`. Le client relit les données autorisées au signal ou à la reconnexion. Au repos, aucune requête périodique ne consulte les tickets ou ne réveille Claude. Une session du tableau peut trancher une décision en attente, rien d’autre. La fenêtre Questions utilise le compte du poste.
- **Un tableau qui ne fait qu’afficher.** Définis la variable `RELAIS_READ_ONLY` du Worker à `1`, avec `npx wrangler secret put RELAIS_READ_ONLY --config wrangler.production.json`, pour refuser toute décision depuis un navigateur. Les réponses passent alors par une session Relais ou la fenêtre Questions. Supprime la variable pour les autoriser de nouveau.
- **Mise à jour depuis la version 0.1** — sauvegarder, puis mettre à jour le Worker avant les clients. Le script ajoute la liaison `LIVE` pour `RelaisEvents` et sa [migration](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/) `relais-events-v1` à la configuration enregistrée. Un essai à blanc la laisse intacte. Si un proxy précède le Worker, autoriser les connexions WebSocket. Vérifier la réception d’une question et le retrait d’un accès après déploiement.

- Un appareil en exécution suivie signale son activité toutes les trente secondes. Au-delà de deux minutes sans signal, vérifier directement l’état du processus avant toute réattribution. Relais ne vole pas la prise. Une demande de `stop` distante peut mettre un intervalle à être observée. Ne jamais considérer l’arrêt distant comme la confirmation d’une sauvegarde Git.
- Les migrations sont appliquées à chaque déploiement. Avant une mise à jour, sauvegarder la configuration, noter le repère Time Travel du moment et copier les tables de D1 dans un nouveau dossier protégé, hors du dépôt. La copie demande `jq`.

```bash
umask 077
npx wrangler d1 time-travel info DB --config wrangler.production.json
copy="$HOME/relais-$(date +%Y%m%d-%H%M%S)" && mkdir "$copy"
d1() { npx wrangler d1 execute DB --remote --json --config wrangler.production.json --command "$1"; }
for table in $(d1 "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*'" | jq -r '.[0].results[].name'); do
  d1 "SELECT * FROM \"$table\"" > "$copy/$table.json" || break
done
```

Ne pas compter sur `wrangler d1 export` comme sauvegarde. Son fichier SQL change en retour à la ligne chaque `\n` tapé en deux caractères, dans tout texte qui contient aussi un vrai retour à la ligne. La copie JSON garde les textes exacts. Pour revenir en arrière, utiliser le repère : Time Travel rétablit la base telle qu’elle était, dans la limite de sa durée de conservation.

Avant de revenir à un point précis, arrêter les écritures, conserver une sauvegarde de l’état courant et vérifier le point visé avec le propriétaire des données. Consulter [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/). Une restauration peut réactiver des accès précédemment révoqués. Auditer les appareils, les rôles et les prises après toute restauration.

Le pilote utilise des codes de connexion. Il n’inclut pas d’inscription publique, de SSO, de synchronisation Jira ou Linear, ni de suppression automatique des historiques. Pour une organisation, définir le contrôle d’accès réseau, les limites de requêtes, la rétention et la procédure de récupération administrateur avant la mise en service. Les postes autorisés restent responsables de la véracité des résultats remontés. Une CI indépendante demeure le contrôle de référence sur une branche protégée.
