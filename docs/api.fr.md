# API HTTP

La ligne de commande, le tableau de bord et la fenêtre Questions parlent tous à un magasin Relais par une seule API HTTP. Un script peut s’en servir aussi : pour créer des tickets, en traiter un à la main, répondre à une question ou importer un historique.

Cette page décrit la **version 1** de cette API.

## Stabilité

`GET /api/health` répond `{"ok":true,"version":1}`.

Tout ce qui figure sur cette page forme le contrat de la version 1 : les routes, les champs, les limites et les codes de réponse.

- Un changement qui retire ou renomme une route ou un champ, abaisse une limite ou change un code de réponse augmente `version` et sort dans une version majeure.
- Les nouvelles routes, les nouvelles actions, les nouveaux champs facultatifs et les limites relevées gardent la version. Ignorer les champs inconnus.
- Les messages d’erreur sont écrits pour des personnes, en anglais, et peuvent être reformulés. S’appuyer sur le code de réponse.
- Les routes citées sous [Hors contrat](#hors-contrat) peuvent changer à chaque version.

Le magasin local et le magasin Cloudflare passent le même test de contrat, `tests/contract.mjs`. Un test vérifie aussi que cette page nomme chaque action de ticket que le magasin accepte.

## Joindre l’API

| Magasin              | Adresse                                                            |
| -------------------- | ------------------------------------------------------------------ |
| Local (SQLite)       | `claude-relais dashboard --port 8788` sert `http://127.0.0.1:8788` |
| Partagé (Cloudflare) | L’adresse du Worker, celle donnée à `claude-relais login`          |

Signer chaque requête avec le jeton d’un appareil lié. C’est le champ `token` du fichier `profile.json` dans le dossier du profil, par défaut `~/.local/state/claude-relais/profiles/NOM/`. Le jeton donne tous les droits du compte : le garder hors des journaux et des tickets.

```sh
TOKEN=$(jq -r .token ~/.local/state/claude-relais/profiles/local/profile.json)
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8788/api/me
```

- Seuls `GET` et `POST` existent.
- Un `POST` porte un objet JSON avec `Content-Type: application/json`, de 196 608 octets au plus (1 500 000 pour une pièce jointe, 4 194 304 pour un import).
- Ne pas envoyer l’en-tête `Origin`. S’il est présent, il doit être l’adresse du magasin.
- Les réponses sont en JSON. Une erreur s’écrit `{"error":"message"}`.
- Les textes sont débarrassés des espaces de début et de fin et ne contiennent aucun caractère de contrôle. Sans limite indiquée, un champ de texte prend 1 à 180 caractères.
- L’identifiant d’un projet ou d’un compte prend 1 à 48 caractères : minuscules sans accent, chiffres, `.`, `_` et `-`, avec une lettre ou un chiffre en premier.

| Code | Signification                                                                |
| ---- | ---------------------------------------------------------------------------- |
| 200  | Fait                                                                         |
| 201  | Créé (ticket, pièce jointe)                                                  |
| 400  | Un champ manque, est trop long ou n’a pas une valeur permise                 |
| 401  | Jeton absent, expiré ou révoqué                                              |
| 403  | Le compte ou l’appareil n’a pas ce droit                                     |
| 404  | Route, ticket, projet ou action inconnus                                     |
| 405  | Méthode autre que `GET` ou `POST`                                            |
| 409  | Le ticket n’est pas dans l’état que l’action demande, ou sa révision a bougé |
| 413  | Corps trop gros                                                              |
| 415  | Corps qui n’est pas du JSON, ou pièce jointe d’un type inconnu               |
| 426  | `GET /api/live` demandé sans WebSocket                                       |
| 500  | Panne du magasin                                                             |
| 503  | Le suivi en direct n’est pas disponible                                      |

Une session de navigateur (cookie) lit le tableau. Elle ne peut que répondre, approuver et renvoyer (`answer`, `approve`, `correct`), faire reprendre un ticket `paused` (`launch`), et envoyer les [fichiers](#post-apiticketsidfiles) qui vont avec une réponse ou une correction. Un jeton d’appareil fait tout ce que son compte peut faire.

## Révisions

Chaque ticket porte un numéro de révision, `rev`. Toute action envoie le `rev` qu’elle a lu, et la réponse rend le ticket avec le suivant. Si quelqu’un a changé le ticket entre-temps, le magasin répond 409 avec `State changed. Refresh and retry.` : relire le ticket et décider à nouveau.

## Un ticket

| Champ                              | Contenu                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                               | `R-` suivi de dix chiffres hexadécimaux en majuscules                                                                                                                                                                                                                                                                                                                             |
| `project`, `author`                | Le projet et le compte qui a créé le ticket                                                                                                                                                                                                                                                                                                                                       |
| `rev`, `created`, `updated`        | Révision, et dates en millisecondes                                                                                                                                                                                                                                                                                                                                               |
| `state`                            | `open`, `working`, `waiting`, `paused`, `review`, `approval`, `landing`, `delivered` ou `retired`                                                                                                                                                                                                                                                                                 |
| `title`, `criteria`, `topic`       | Ce qui est demandé                                                                                                                                                                                                                                                                                                                                                                |
| `origin`, `external`               | Une clé au choix, et une référence dans un autre outil                                                                                                                                                                                                                                                                                                                            |
| `proof`                            | `tests`, `regression`, `command`, `visual` ou `report`                                                                                                                                                                                                                                                                                                                            |
| `route`, `risk`, `priority`        | `delegated`, `express` ou `here` (fait dans la conversation), `low` ou `high`, 1 à 3                                                                                                                                                                                                                                                                                              |
| `scope`, `depends`, `assignee`     | Chemins, tickets à livrer d’abord, et compte qui peut le prendre (`*` pour tous)                                                                                                                                                                                                                                                                                                  |
| `conditions`                       | L’étape attendue de certains tickets de `depends` : `{"id":…,"stage":…}`                                                                                                                                                                                                                                                                                                          |
| `uses`                             | Les projets dont l’agent reçoit l’interface                                                                                                                                                                                                                                                                                                                                       |
| `design`, `keepTests`              | Une note de conception donnée à l’agent avec le ticket, et `true` quand les fichiers de tests doivent rester tels quels                                                                                                                                                                                                                                                           |
| `bundle`, `step`, `steps`          | Dans un chantier : l’identifiant de son dernier ticket, la position de celui-ci et le nombre de tickets                                                                                                                                                                                                                                                                           |
| `started`                          | `true` dès qu’un départ a été demandé, par `launch` ou par `claim`. Sans cela, un ticket n’est jamais `ready`                                                                                                                                                                                                                                                                     |
| `offered`                          | `true` quand quelqu’un a pris un ticket qui était pour tous. `assignee` est alors ce compte, et redevient `*` quand le ticket est libéré ou rouvert                                                                                                                                                                                                                               |
| `model`, `effort`                  | Le modèle et l’effort de ses agents, quand le ticket nomme les siens                                                                                                                                                                                                                                                                                                              |
| `claim`                            | Qui y travaille : `account`, `device`, `label`, `session`, `since`, `watched` s’il a été pris avec `watch: true`, `managed`, et `manual` pour un travail fait à la main                                                                                                                                                                                                           |
| `on`                               | Les tickets pas encore livrés sur lesquels celui-ci est construit, le plus proche d’abord. Fixé par `claim` et `submit`, retiré par `release`                                                                                                                                                                                                                                     |
| `plan`, `planOK`                   | Le plan, et si un plan sensible a été approuvé                                                                                                                                                                                                                                                                                                                                    |
| `point`                            | Ce qui attend une personne : `kind`, `text`, `choices`, pour une question `recommendation`, `audience`, `media`, pour une relecture ou une livraison interrompue `step`, `until` tant qu’un appareil surveille une fusion ou doit reprendre, `holds` tant qu’il attend le ticket suivant pour être livré avec lui, et `with`, l’identifiant du ticket dont la livraison l’emporte |
| `questions`, `attempts`, `reviews` | Compteurs                                                                                                                                                                                                                                                                                                                                                                         |
| `lastAnswer`                       | La dernière réponse ou correction donnée                                                                                                                                                                                                                                                                                                                                          |
| `evidence`                         | Le résultat remis : `sha`, `base`, `files`, `gates`, `commands`, `summary`, `complete`, `assumptions`, `known`, `red`, `plain`, `inline`, `later`, `peers` et `report` tels qu’envoyés à `submit`, puis `checkedAt`, `review` et `approval` (un compte, ou `auto:checks`, `auto:review`, `auto:report`)                                                                           |
| `findings`                         | Ce que l’agent a vu et qui ne fait pas partie de ce ticket : 12 lignes au plus, numérotées à partir de 1 pour `follow`                                                                                                                                                                                                                                                            |
| `notBefore`                        | L’heure en millisecondes avant laquelle le ticket n’est pas `ready`                                                                                                                                                                                                                                                                                                               |
| `milestones`                       | Ce qui a été consigné après la livraison : `stage`, `reference`, `by`, `at`                                                                                                                                                                                                                                                                                                       |
| `usage`                            | La consommation mesurée sur le ticket : `requests`, `input`, `output`, `read`, `write5` et `write60` (cache écrit pour cinq minutes ou une heure), `peak` (tokens de la plus grande requête), `usd` et `seconds`                                                                                                                                                                  |
| `costs`                            | Ce que chaque étape a coûté : `requests` et `usd` sous `patch`, `plan`, `worker` et `review`, et `waits`, les requêtes qui n’ont servi qu’à garder le cache pendant une commande                                                                                                                                                                                                  |
| `delivery`, `link`                 | Comment il a été livré, et l’adresse de la demande sur l’hébergeur Git                                                                                                                                                                                                                                                                                                            |
| `ready`, `blocked`, `busy`         | Calculés : un départ a été demandé et rien ne le retient, nombre de dépendances encore attendues, projet déjà plein                                                                                                                                                                                                                                                               |
| `hidden`, `outside`                | Calculés : le nombre de dépendances dans des projets que ce compte ne voit pas, absentes de `depends`, et l’état de chacune : `pending`, `accepted`, `delivered` ou `withdrawn`                                                                                                                                                                                                   |
| `withdrawn`                        | Calculé : `true` quand une dépendance a été retirée                                                                                                                                                                                                                                                                                                                               |
| `overlap`                          | Calculé sur un ticket `open` : l’identifiant d’un ticket qu’un agent traite en ce moment, ou qui attend le suivant avec `point.holds`, et dont le `scope` nomme les mêmes fichiers, ou `null`                                                                                                                                                                                     |
| `lastSeen`, `stale`                | Calculés dans `working`, `review` et `landing`, pour une prise faite avec `watch: true` : le dernier signe de son appareil, et `true` après deux minutes sans signe                                                                                                                                                                                                               |

`point.kind` vaut `question`, `plan`, `delivery`, `forge`, `request`, `return`, `machine` ou `pause`.

## Routes

### `GET /api/health`

Sans jeton. Répond `{"ok":true,"version":1}`.

### `GET /api/me`

Répond `{"actor":…,"projects":[…]}` : le compte et l’appareil derrière le jeton, et les projets qu’il voit. Chaque projet donne `id`, `name`, `summary`, `spaces`, `role` (`reader`, `member` ou `manager`), `parallel` (tickets exécutés à la fois), `questions` (questions qu’un ticket peut poser) et `approval` (`person` ou `checks`). `chains` vaut `true` là où un ticket peut partir d’un autre qui n’est pas encore livré. `paused` vaut `true` tant que la [pause générale](#post-apiadmin) est posée, et manque sinon.

### `GET /api/tickets`

Liste les tickets, les derniers modifiés d’abord. Répond `{"tickets":[…],"total":n,"offset":n,"counts":{état:n}}`, avec `next` tant qu’il reste des tickets.

| Paramètre                                                       | Effet                                                                                                                                                  |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `project` (répétable), `space`                                  | Limiter à des projets ou à un espace                                                                                                                   |
| `state`                                                         | États séparés par des virgules, ou `active` pour tous les ouverts                                                                                      |
| `q`                                                             | Des mots, chacun à trouver dans l’ID, le titre, les critères, la référence ou le sujet. Moins de 300 caractères, et les 12 premiers mots comptent      |
| `topic`, `risk`, `route`, `assignee`, `bundle`, `workspacePlan` | Valeur exacte du champ                                                                                                                                 |
| `mine`                                                          | Compte qui a écrit le ticket, le tient ou en est chargé                                                                                                |
| `inbox=1`, `findings=1`, `ready=1`                              | En attente d’une personne, avec constats, prêts à démarrer                                                                                             |
| `days`                                                          | Créés ces derniers jours, 1 à 3650                                                                                                                     |
| `order=priority`                                                | Par priorité, puis par âge                                                                                                                             |
| `limit`, `offset`                                               | Page de 1 à 100 tickets, 40 par défaut                                                                                                                 |
| `after`                                                         | Le `next` de la page précédente. Aucun ticket n’est sauté ni répété si d’autres changent entre-temps. Avec l’ordre par défaut seulement, sans `offset` |
| `since`                                                         | Modifiés à partir de cette heure, en millisecondes                                                                                                     |

### `POST /api/tickets`

Crée un ticket. Répond 201 avec `{"ticket":…,"events":[…]}`.

| Champ        | Contenu                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `project`    | Obligatoire. Un projet dont le compte est membre ou responsable                                                                |
| `title`      | Obligatoire. 180 caractères                                                                                                    |
| `criteria`   | Obligatoire. 24 000 caractères                                                                                                 |
| `origin`     | Obligatoire. 200 caractères. Une clé au choix pour le ticket                                                                   |
| `proof`      | Obligatoire. `tests`, `regression`, `command`, `visual` ou `report`                                                            |
| `scope`      | Jusqu’à 64 chemins relatifs, `fichier` ou `fichier:10-20`                                                                      |
| `topic`      | 100 caractères, `General` par défaut                                                                                           |
| `route`      | `delegated` (par défaut), `express` ou `here`                                                                                  |
| `risk`       | `low` (par défaut) ou `high`. Forcé à `high` sur des chemins sensibles                                                         |
| `priority`   | 1, 2 (par défaut) ou 3                                                                                                         |
| `depends`    | Jusqu’à 16 identifiants de tickets                                                                                             |
| `conditions` | Jusqu’à 16 `{"id":…,"stage":…}`. Chacune nomme un ticket de `depends` et attend qu’il soit `merged`, `published` ou `deployed` |
| `uses`       | Jusqu’à 6 identifiants de projets. L’agent reçoit l’interface que chacun publie pour ce projet. 409 s’il en manque une         |
| `assignee`   | Un compte, ou `*` pour tous. Le compte qui crée le ticket par défaut. Toute autre valeur demande un responsable du projet      |
| `external`   | 240 caractères                                                                                                                 |
| `notBefore`  | Une heure en millisecondes. Le ticket n’est pas `ready` avant                                                                  |
| `design`     | 4 000 caractères                                                                                                               |
| `keepTests`  | `true` pour interdire de modifier les tests. Pas avec `proof: "tests"`                                                         |
| `model`      | 128 caractères. Le modèle de ses agents, à la place de celui du projet                                                         |
| `effort`     | `low`, `medium`, `high`, `xhigh` ou `max`. Leur effort, à la place de celui du projet                                          |

Un ticket `report` ne change aucun fichier : il est toujours `delegated`, `low` et hors d’un chantier.

### `GET /api/tickets/ID`

Répond `{"ticket":…,"events":[…]}` avec les 200 derniers événements (`rev`, `at`, `actor`, `device`, `action`, `detail`). `?before=REV` répond les 200 événements d’avant cette révision. `files` liste ce que les personnes ont joint aux événements montrés : `rev` de l’événement, `n`, `type`, `name` et `size`. `followups` associe le numéro d’un constat au ticket ouvert pour lui.

### `POST /api/tickets/ID/ACTION`

Change un ticket. Le corps porte toujours `rev`. La réponse est celle de `GET /api/tickets/ID`.

**Tout compte qui a des droits sur le ticket** (son auteur, son détenteur, un responsable) :

| Action    | Corps                                                 | État de départ → d’arrivée                             | Remarques                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------- | ----------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `edit`    | Champs d’un ticket                                    | `open`, `paused`                                       | Abandonne le plan et le résultat remis, et retire le lancement demandé. Changer seulement `priority`, `depends`, `conditions`, `notBefore`, `topic`, `external` ou `assignee` les garde. Un `model` ou un `effort` vide, ou `notBefore: 0`, le retire                                                                                                                                                                                                                                                                                                      |
| `launch`  |                                                       | `open`, `paused`                                       | Marque le ticket comme voulu. Un appareil doit encore le prendre. Réservé au compte chargé du ticket et aux responsables, car il engage la machine et le quota de qui le prendra. Plus bas pour un ticket `paused`                                                                                                                                                                                                                                                                                                                                         |
| `hold`    |                                                       | `open`, `paused`                                       | Retire cette demande. Coupé, répondu ou renvoyé, le ticket ne repart plus de lui-même sur son appareil                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `claim`   | `session`, `watch`, `managed`, `manual`, `auto`, `on` | `open` → `working`                                     | `session` est un UUID en minuscules. 409 tant qu’une dépendance n’est pas livrée, que le projet est plein ou que les lancements sont en pause. `managed: true` dit que cet appareil reprend le ticket de lui-même après une réponse. `manual: true` ne prend aucune place du projet. `auto: true`, pour un départ que personne ne surveille, reçoit aussi 409 tant que le ticket a un `overlap`. `on` liste les tickets dont il part, le plus proche d’abord, quatre au plus : chacun est écarté de cette comparaison tant qu’il attend avec `point.holds` |
| `stop`    | `text` (400)                                          | `working`, `review`, `landing` → `paused`              | L’appareil détenteur ou un responsable                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `release` |                                                       | `paused`, `waiting`, `approval` → `open`               | L’appareil qui le tient ou un responsable. Abandonne la prise, l’approbation du plan et le résultat remis. Un ticket `offered` est de nouveau pour tous                                                                                                                                                                                                                                                                                                                                                                                                    |
| `retire`  | `text` (600)                                          | tout état inactif → `retired`                          |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `reopen`  |                                                       | `retired` → `open`                                     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `answer`  | `text` (12 000), `files`, `approve`, `resume`         | `waiting` → `paused`                                   | Voir plus bas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `approve` | `sha`                                                 | `approval` → `landing`, ou `delivered` pour un rapport | `sha` est le commit du résultat remis                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `correct` | `text` (12 000), `files`, `resume`                    | `approval` → `paused`                                  | Renvoie la livraison. Abandonne le résultat remis                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `note`    | `text` (12 000), `files`                              | tout état                                              | Ajoute une ligne à l’historique, aussi sur un ticket livré ou retiré. Augmente `rev` et ne change rien d’autre : un appareil qui travaille sur le ticket le relit après le 409, puis continue                                                                                                                                                                                                                                                                                                                                                              |
| `follow`  | `index`, `criteria`, `title`, `scope`, `proof`        | `delivered`                                            | Ouvre un ticket pour le constat numéro `index`. Seuls `index` et `criteria` sont obligatoires                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `accept`  |                                                       | `open`                                                 | Un responsable prend une demande venue d’un autre projet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `decline` |                                                       | `open` → `retired`                                     | Un responsable la refuse                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `attest`  | `sha`, `stage`, `reference` (100)                     | `delivered`                                            | Un responsable consigne `merged`, `published` ou `deployed`. `reference` est un tag de version, un identifiant de tâche ou de déploiement                                                                                                                                                                                                                                                                                                                                                                                                                  |

Une demande venue d’un autre projet (`point.kind` vaut `request`) n’accepte que `accept` et `decline` tant qu’un responsable ne l’a pas réglée. Toute autre action, `note` comprise, reçoit 403 ou 409.

`launch` sur un ticket `paused` demande à l’appareil qui le tient de continuer : `resumeRequested` vaut alors `true`. S’il y a un `point`, son `until` est fixé 24 heures plus tard. Jusque-là, le ticket n’est dans aucune boîte de réception et ne déclenche aucune alerte. Ensuite, il attend de nouveau une personne. L’auteur d’un ticket `offered` peut aussi le demander. Fait à la main (`claim.manual`), un ticket ne l’accepte que du compte qui en est chargé. L’appareil répond par `resume`. S’il ne peut pas continuer, il envoie une `note` avec `stuck: true`, dont le texte devient celui de `point`. Un ticket qui n’en a pas reçoit un `point` de type `machine`. `hold`, ou un `edit` qui change la demande, la retire.

`answer` règle une question ou un plan. Qui peut répondre dépend de `point.audience` : `manager` pour un responsable du projet, `holder` pour le compte qui tient le ticket, et pour l’auteur et les responsables d’un ticket `offered`, sinon toute personne ayant des droits sur le ticket. Pour un plan, `approve: true` l’accepte et toute autre valeur l’abandonne. `resume: true`, envoyé par le compte qui tient le ticket, ou par l’auteur ou un responsable d’un ticket `offered`, demande à son appareil de repartir. Le ticket attend ensuite `resume` dans l’état `paused`. `correct` le prend de la même façon.

Un projet fait travailler autant d’agents que le dit `parallel`. Un ticket prend une place dans `working`, `review` et `landing`, sauf quand il est fait à la main, quand sa relecture attend une personne, et quand une prise faite avec `watch: true` n’a donné aucun signe depuis dix minutes. Cette prise reste valable, et reprend quand son appareil revient. Une approbation, et la livraison qui la suit, ne demandent aucune place.

**Seulement l’appareil qui tient le ticket** (403 pour tout autre) :

| Action           | Corps                                                                  | État de départ → d’arrivée                                 | Remarques                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `resume`         | `session`, `watch`, `managed`, `manual`, `review`, `landing`           | `paused` → `working`, `review` ou `landing`                | 409 pour les mêmes raisons que `claim`. `watch`, `managed` et `manual` sont lus à nouveau. Voir plus bas pour `review` et `landing`                                                                                                                                                                                                                                                        |
| `session`        | `session`                                                              | `working`                                                  | Consigne une nouvelle session de travail                                                                                                                                                                                                                                                                                                                                                   |
| `plan`           | `text` (1 600), `high`                                                 | `working`, ou → `waiting` s’il est sensible                | Un plan à risque `high` attend `answer` avec `approve: true`                                                                                                                                                                                                                                                                                                                               |
| `ask`            | `text` (4 000), `choices`, `recommendation` (600), `audience`, `media` | `working` → `waiting`                                      | Voir plus bas                                                                                                                                                                                                                                                                                                                                                                              |
| `submit`         | Voir plus bas                                                          | `working` → `review`, `approval`, `landing` ou `delivered` |                                                                                                                                                                                                                                                                                                                                                                                            |
| `review`         | `sha`, `text` (1 600), `ok`                                            | `review` → `approval`, `landing` ou `paused`               | `ok: true` consigne la revue. Toute autre valeur met le ticket en pause                                                                                                                                                                                                                                                                                                                    |
| `pending-review` | `sha`, `text` (700)                                                    | `review`                                                   | Demande à une personne de relire à la main                                                                                                                                                                                                                                                                                                                                                 |
| `refresh`        | `sha`, `text` (1 600), `work`, `session`                               | `approval`, `review` → `paused`                            | La base a bougé. Avec `work: true`, aussi depuis `landing`, le ticket passe directement à `working` avec une nouvelle `session` et les mêmes champs que `resume` : l’appareil met le commit à jour et le remet. Une approbation déjà donnée ne vaut pas pour le nouveau commit                                                                                                             |
| `incident`       | `text` (1 600), `reason`                                               | `working`, `review`, `landing` → `paused`                  | `reason: "return"` demande une personne                                                                                                                                                                                                                                                                                                                                                    |
| `usage`          | `usage`, `role`, `partial`, `waits`                                    | tous, tant que dure la prise                               | Ajoute une consommation mesurée. `role` vaut `patch`, `plan`, `worker` ou `review`. `waits` dit combien de ses requêtes n’ont servi qu’à garder le cache                                                                                                                                                                                                                                   |
| `published`      | `sha`, `link` (500), `auto`                                            | `landing` → `approval`                                     | `link` est l’adresse `https://` de la demande sur l’hébergeur Git. Avec `auto: true`, l’appareil la fusionne lui-même                                                                                                                                                                                                                                                                      |
| `revision`       | `sha`, `link`, `text` (1 400)                                          | `approval` → `paused`                                      | L’hébergeur Git demande un changement                                                                                                                                                                                                                                                                                                                                                      |
| `merged`         | `sha`, `link`, `delivery` (500), `stages`                              | `approval` → `delivered`                                   | La demande a été fusionnée                                                                                                                                                                                                                                                                                                                                                                 |
| `rest`           | `sha`, `text` (1 600), `lasts`, `holds`, `with`                        | `landing`                                                  | Le travail est arrivé, et il ne reste que son déploiement, pour `lasts` secondes au plus. Le ticket reste dans `landing` avec un `point` : sa place et ses fichiers vont au ticket suivant. Avec `holds: true`, le travail n’est pas arrivé : il attend le ticket suivant, pour être livré avec lui, et garde ses fichiers. `with` est l’identifiant du ticket dont la livraison l’emporte |
| `land`           | `sha`, `delivery` (500), `stages`                                      | `landing` → `delivered`                                    | Livré en local                                                                                                                                                                                                                                                                                                                                                                             |

Un ticket arrêté pendant sa relecture, par `stop` ou `incident`, passe à `paused` avec `point.step` à `review`. L’appareil qui a encore le commit vérifié peut alors envoyer `resume` avec `review: true` : le ticket revient à `review` avec son résultat, et il ne reste que la relecture à faire. Une livraison arrêtée dans `landing` est gardée de la même façon, avec `landing: true`. Dans tout autre cas, ces champs n’ont aucun effet et le ticket passe à `working`.

`published` avec `auto: true` dit que l’appareil attend les contrôles de la demande puis la fusionne. `point.until` est alors fixé deux heures et cinq minutes plus tard. Jusque-là, le ticket n’est dans aucune boîte de réception et ne déclenche aucune alerte. Quand la fusion échoue, l’appareil envoie une `note` avec `stuck: true` : son texte devient celui de `point`, et le ticket arrive aussitôt à une personne. Elle a pu en être avertie plus tôt : un autre texte inscrit donc aussi dans `point.news` la révision de cette note, et les alertes s’y fient. Quand un déploiement suit la fusion, il envoie une `note` avec `lasts`, un nombre de secondes jusqu’à 172 800 : le texte devient aussi celui de `point`, et `point.until` est repoussé d’autant. Après un push, `rest` fait de même : jusqu’à `point.until`, le ticket n’est dans aucune boîte de réception non plus.

`stages` consigne ce qui a suivi la livraison, comme `attest` : jusqu’à trois `{"stage":…,"reference":…}`. Il faut un responsable, ou un projet dont `approval` vaut `checks`.

`ask` prend 2 à 6 `choices` de 400 caractères au plus et une `recommendation`. `audience` vaut `manager` ou `holder`. `media` liste les numéros des [pièces jointes](#post-apiticketsidmedia) à montrer. Un projet laisse un ticket poser 2 questions, ou le nombre réglé avec `update-project`. Une de plus n’arrive à personne : le ticket passe en `paused` avec `One question too many. Clarify the ticket.`, et `answer` reçoit alors 409.

L’historique garde chaque question entière. Le `detail` de son événement `ask` contient le texte, les options numérotées, la recommandation, le destinataire et le nom des pièces jointes, un par ligne. Les fichiers eux-mêmes sont supprimés avec la réponse.

`answer`, `correct` et `note` prennent `files`, les numéros des [fichiers](#post-apiticketsidfiles) qui vont avec le texte.

`submit` remet le résultat.

| Champ         | Contenu                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `sha`, `base` | Empreintes complètes du commit du résultat et de sa base                                                                                    |
| `files`       | Chemins modifiés, jusqu’à 500. Au-delà, des dossiers avec le nombre de fichiers de chacun : `pages/ (812)`                                  |
| `gates`       | Vérifications passées : `check`, `regression`                                                                                               |
| `later`       | `true` quand la vérification complète reste à faire, une seule fois pour ce ticket et ceux construits dessus                                |
| `on`          | Les tickets pas encore livrés dont il contient le travail, comme dans `claim`                                                               |
| `commands`    | Les commandes derrière `gates`. Seules les plus connues sont gardées, comme `npm test` ou `cargo test`                                      |
| `summary`     | 4 000 caractères                                                                                                                            |
| `complete`    | `true` s’il ne reste rien à décider. Sinon le ticket attend une approbation                                                                 |
| `assumptions` | Jusqu’à 8 lignes de 400 caractères. Toute hypothèse fait attendre une approbation                                                           |
| `red`         | Commit du test en échec, obligatoire avec `proof: "tests"`                                                                                  |
| `known`       | Jusqu’à 20 lignes de 300 caractères : tests en échec sans lien avec ce changement                                                           |
| `plain`       | `true` pour un travail fait sans plan. `high` dit alors seul s’il faut le relire                                                            |
| `inline`      | `true` pour un changement `express` écrit par la conversation elle-même. Sans effet dès qu’un agent a travaillé sur le ticket               |
| `peers`       | Pour le dernier ticket d’un chantier d’espace : ce que chaque ticket précédent a livré, dans l’ordre, sous la forme `{"project":…,"sha":…}` |
| `findings`    | Jusqu’à 5 lignes de 400 caractères                                                                                                          |
| `report`      | 12 000 caractères. Obligatoire pour un ticket `report`                                                                                      |

Il faut d’abord un plan, sauf sur la route `express` ou avec `plain: true`. Un ticket `report` envoie `sha` égal à `base`, sans `files` ni `gates`, et attend une approbation.

Dans un projet dont `approval` vaut `checks`, personne n’est sollicité quand il ne reste rien à juger : un résultat dont les contrôles sont passés va à `landing`, un résultat sensible aussi dès que sa relecture est favorable, un rapport va à `delivered`, et un plan est accepté. `evidence.approval` commence alors par `auto:`, et l’événement dit quelle règle a joué. Une hypothèse, une preuve `visual` et une question attendent toujours une personne.

### `POST /api/tickets/ID/pulse`

`{"session":"…"}`, sans `rev`. Dit au magasin qu’une prise surveillée est toujours vivante. Seul un appareil qui a pris le ticket avec `watch: true` en a besoin.

### `POST /api/tickets/ID/media`

Enregistre une image ou un son pour la prochaine question d’un ticket. Seulement l’appareil qui y travaille (état `working`). Répond 201 avec `{"n":…,"type":…,"name":…,"size":…}`.

| Champ  | Contenu                                                        |
| ------ | -------------------------------------------------------------- |
| `n`    | Numéro de 1 à 7. Renvoyer un numéro remplace le fichier        |
| `name` | Nom de fichier de 120 caractères, sans dossier                 |
| `data` | Le fichier en base64, 1 048 576 octets au plus une fois décodé |

Le type est lu dans le fichier lui-même : image PNG, JPEG, WebP ou GIF, son MP3, OGG ou WAV. Une question montre au plus six images et un son. Nommer ensuite les numéros dans `ask`, par exemple `"media":[1,2]`. Les fichiers que la question ne nomme pas sont supprimés, et ceux d’une question le sont dès qu’elle a sa réponse.

Les pièces jointes sont gardées dans le magasin avec le ticket. Sur un magasin partagé, elles lui sont envoyées, contrairement au code du projet.

### `GET /api/tickets/ID/media/N`

Répond les octets du fichier avec son type, à toute personne qui voit le ticket. `?json=1` répond du JSON avec le fichier en base64 dans `data`.

### `POST /api/tickets/ID/files`

Enregistre une image ou un son pour le prochain `answer`, `correct` ou `note` du même compte. Tout membre ou responsable du projet, depuis un appareil ou le tableau de bord, dans tout état. Mêmes `name`, `data` et types que [plus haut](#post-apiticketsidmedia), et le magasin choisit le numéro. Répond 201 avec `{"n":…,"type":…,"name":…,"size":…}`.

Nommer ensuite les numéros dans l’action, sept au plus, par exemple `"files":[3]`. Ces fichiers restent avec l’historique du ticket, et l’agent les reçoit avec le texte. Envoyer un fichier supprime ceux que ce ticket a reçus plus d’un jour avant et qu’aucune action n’a nommés. Un ticket contient 40 fichiers. Un de plus reçoit 409.

### `GET /api/tickets/ID/files/N`

Répond le fichier comme `GET /api/tickets/ID/media/N`.

### `GET /api/live`

Un WebSocket qui dit quand relire. Se connecter avec le jeton d’un appareil. L’adresse ne prend aucun paramètre.

| Message reçu           | Sens                                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| `ready`                | Connecté. Lire une fois ce qui est utile, puis attendre                   |
| `change`               | Quelque chose a changé dans un projet visible par ce compte. Rien de plus |
| `revoked`, puis 4001   | Le jeton a expiré ou a été révoqué. Ne plus se servir de ce jeton         |
| Code de fermeture 4011 | Le magasin n’a pas pu vérifier l’accès. Se reconnecter et tout relire     |

Ne rien envoyer : un message ferme la connexion avec 1008. Une requête qui ne demande pas de WebSocket reçoit 426 d’un magasin partagé et 400 du magasin local. 503 dit qu’un magasin partagé n’a pas de suivi en direct pour le moment. Sans WebSocket, interroger `GET /api/attention?watch=1`.

### `GET /api/attention`

Répond ce qui attend ce compte : `{"cursor":…,"observedAt":…,"rows":[…],"more":false,"projects":[…]}`. Chaque ligne donne `id`, `project`, `rev`, `topic`, `title`, `kind` et `updated`. `next` est là quand un ticket attendra quelqu’un à cette heure-là sans aucun changement : redemander alors, sans le curseur. `questions=1` ajoute à chaque ligne la question en attente. Renvoyer le dernier `cursor` pour ne recevoir que `{"cursor":…}` tant que rien n’a changé. `project` et `space` limitent la réponse. `watch=1` répond toujours `{"cursor":…}` seul : il change dès que quelque chose de visible change.

### `GET /api/usage`

Répond la consommation mesurée par projet et par route. `project`, `space` et `days` la limitent.

### `POST /api/admin`

`{"action":"…",…}`. Jetons d’appareil seulement.

| Action           | Corps                                                                                                                                                                   | Qui                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `project`        | `project`, et au choix les champs de `update-project`                                                                                                                   | Administrateur                                                                 |
| `update-project` | `project`, et au choix `name` (100), `summary` (400), `spaces` (12 noms de 60 caractères), `parallel` (1 à 8), `questions` (1 à 100), `approval` (`person` ou `checks`) | Administrateur                                                                 |
| `account`        | `account`                                                                                                                                                               | Administrateur                                                                 |
| `accounts`       |                                                                                                                                                                         | Administrateur                                                                 |
| `invite`         | `account`                                                                                                                                                               | Administrateur, ou le compte lui-même pour un autre appareil                   |
| `web-code`       | `account`                                                                                                                                                               | Administrateur                                                                 |
| `remove-account` | `account`, `apply`                                                                                                                                                      | Administrateur                                                                 |
| `grant`          | `account`, `project`, `role`                                                                                                                                            | Responsable du projet                                                          |
| `revoke`         | `account`, `project`                                                                                                                                                    | Responsable du projet                                                          |
| `members`        | `project`                                                                                                                                                               | Responsable du projet                                                          |
| `devices`        |                                                                                                                                                                         | Tout compte, pour les siens. Un administrateur reçoit ceux de tous les comptes |
| `revoke-device`  | `device`                                                                                                                                                                | Le compte, ou un administrateur                                                |
| `log`            |                                                                                                                                                                         | Administrateur                                                                 |
| `pause`          | `on`                                                                                                                                                                    | Administrateur                                                                 |

`pause` avec `on: true` retient tout lancement et toute reprise du magasin, et `on: false` la lève. Pendant ce temps, `claim` et `resume` répondent 409. Tout le reste fonctionne : les réponses, les notes et les corrections sont enregistrées, et le travail qu’elles libèrent démarre à la fin de la pause. Une session déjà en cours va jusqu’à son terme.

### `POST /api/admin/import`

Importe l’historique de tickets traités ailleurs. Seulement l’administrateur, depuis un appareil. La requête admet 4 194 304 octets.

`{"project":"…","records":[…]}` avec 1 à 12 enregistrements : un ticket seul, ou un chantier entier. Chaque enregistrement donne `id`, `rev`, `created`, `updated`, `data` (les champs d’un ticket, avec son `state` et un objet `usage`, `{}` si rien n’a été mesuré) et `events` (un par révision, numérotés à partir de 1, avec un `detail` de 12 000 caractères au plus, gardé tel qu’il est écrit, espaces de début et de fin compris). Un enregistrement est `open`, `retired` ou `delivered`, et ne porte aucune prise. Un ticket livré porte son `evidence` et sa `delivery`.

Répond `{"imported":n,"skipped":n,"updated":n}`. Renvoyer les mêmes enregistrements ne change rien et répond `skipped`.

Un ticket dont l’historique a grandi est complété et compté dans `updated`. Deux conditions : les événements connus du magasin sont le début des nouveaux, et le ticket n’a pas changé dans ce magasin depuis son import. L’envoyer seul : un chantier n’est pas complété. Tout autre cas sur un identifiant connu répond 409 et rien n’est écrasé.

## Exemples

Traiter un ticket rapport à la main, de la création à l’approbation :

```sh
api() { curl -s -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$@"; }
URL=http://127.0.0.1:8788

ID=$(api -d '{"project":"boutique","title":"Comparer les deux caches","criteria":"Une page de constats","origin":"etude-1","proof":"report"}' \
  $URL/api/tickets | jq -r .ticket.id)
api -d '{"rev":1,"session":"'$(uuidgen)'"}' $URL/api/tickets/$ID/claim
api -d '{"rev":2,"text":"Lire les deux, mesurer, écrire la page"}' $URL/api/tickets/$ID/plan
SHA=$(git rev-parse HEAD)
api -d '{"rev":3,"sha":"'$SHA'","base":"'$SHA'","summary":"Le cache B est plus rapide","report":"…"}' $URL/api/tickets/$ID/submit
api -d '{"rev":4,"sha":"'$SHA'"}' $URL/api/tickets/$ID/approve
```

Poser une question avec une capture d’écran, puis y répondre. Le ticket est dans l’état `working` à la révision 3, pris et avec son plan :

```sh
(printf '{"n":1,"name":"avant.png","data":"'; base64 -w0 avant.png; printf '"}') > corps.json
api -d @corps.json $URL/api/tickets/$ID/media
api -d '{"rev":3,"text":"Quelle mise en page ?","choices":["Deux colonnes","Une colonne"],"recommendation":"Deux colonnes","media":[1]}' \
  $URL/api/tickets/$ID/ask
api -d '{"rev":4,"text":"Deux colonnes","resume":true}' $URL/api/tickets/$ID/answer
api -d '{"rev":5,"session":"'$(uuidgen)'"}' $URL/api/tickets/$ID/resume
```

## Hors contrat

Ces routes existent et peuvent changer sans préavis : `/api/auth/*` (lier un appareil, connecter un navigateur), `/api/bundles`, `/api/workspace-plans`, `/api/requests`, `/api/interfaces` et `/api/device-usage`. De même pour les paramètres `overview` et `live` de `GET /api/me`, qui servent au tableau de bord.
