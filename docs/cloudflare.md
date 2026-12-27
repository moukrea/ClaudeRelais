# Share tickets on Cloudflare

[Français](cloudflare.fr.md) · [Illustrated guide](https://moukrea.github.io/ClaudeRelais/en/#cloud) · [Daily use](guide.md)

One person puts a store online. The others join it with a code. Everyone sees the same tickets, and each person works in their own copy of the code, on their own computer.

**You received an address and a code?** Go straight to [Join a store](#join-a-store).

## 1. Before you start

### When a shared store is useful

On a single computer you need nothing from this page. Your tickets stay in a local file, with no account and no server. See [Use it on one machine only](guide.md#use-it-on-one-machine-only).

A shared store is useful in three cases:

- Several people work on the same projects.
- You work on two computers.
- Someone wants to follow the work in a browser, without installing anything.

It has three parts, all in your Cloudflare account:

- A **Worker** serves the dashboard and answers the devices.
- A **D1 database** keeps the accounts, projects, roles and tickets.
- A **Durable Object** tells the connected devices that something has changed. It holds no ticket text.

Claude does not run there. The agents work on your computers.

Decide four things first:

- **The Cloudflare account.** The people who manage it can read the tickets in the database.
- **The administrator.** One account has this role and sees every project. The role cannot move to another account.
- **Where the data is kept.** You choose it when the database is created.
- **What people may write in a ticket.** See [What the store receives](#what-the-store-receives). Nothing deletes old tickets by itself.

Two organizations with different rules need two stores. A workspace groups projects. It hides nothing from the administrator.

### What you need

| Who                                               | What                                                                          |
| ------------------------------------------------- | ----------------------------------------------------------------------------- |
| Everyone who works on tickets, on each computer   | [Claude Relais](../README.md#install) and Claude Code. No Cloudflare account  |
| The person who deploys, on one of their computers | The same, plus Git, Node.js 22.19 or later with npm, and a Cloudflare account |
| Someone who only uses a browser                   | Nothing to install                                                            |

The Cloudflare account must be allowed to manage Workers, D1, Durable Objects and secrets.

### What it costs

Relais uses one Worker, one D1 database and one Durable Object with SQLite storage. The Workers Free plan covers all three. These are its limits, read on 27 December 2026:

| What         | Limit of the free plan                            |
| ------------ | ------------------------------------------------- |
| Requests     | 100,000 a day, 10 ms of CPU time each             |
| Rows read    | 5 million a day                                   |
| Rows written | 100,000 a day                                     |
| Storage      | 500 MB for one database, and Relais uses only one |

Past a daily limit, the store answers with errors until 00:00 UTC. The paid plan starts at 5 USD a month. We have not measured how large a team fits in the free limits. A connected device that waits sends no request: the store tells it when something changes.

Check the current figures on Cloudflare: [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/).

Claude is paid separately. Each device uses the Claude Code access of the person who works on it.

## 2. Create a shared instance

### Deploy

1. **Get the source code**, on the computer that will also deploy the updates.

   ```sh
   git clone https://github.com/moukrea/ClaudeRelais.git
   cd ClaudeRelais
   npm ci --include=dev
   ```

   This also installs Wrangler, the Cloudflare tool. Run every `npm` and `npx` command of this page in this folder.

2. **Check the package.** This needs no Cloudflare account and creates nothing.

   ```sh
   npm run deploy -- --dry-run
   ```

3. **Sign in to Cloudflare.** The first command opens a page in your browser.

   ```sh
   npx wrangler login
   npx wrangler whoami
   ```

   If `whoami` lists several accounts, copy the ID of the right one. Set it again in each new terminal before you deploy.

   ```sh
   export CLOUDFLARE_ACCOUNT_ID=ACCOUNT_ID
   ```

4. **Choose a name and a place for the data**, if you want to. The first deployment saves these choices and the next ones reuse them.

   ```sh
   export RELAIS_WORKER=relais-studio
   export RELAIS_JURISDICTION=eu
   ```

   | Variable              | Purpose                                                                                      |
   | --------------------- | -------------------------------------------------------------------------------------------- |
   | `RELAIS_WORKER`       | Name of the store, which starts its address. Otherwise `claude-relais-` and eight characters |
   | `RELAIS_DATABASE`     | Name of the database. Otherwise the name of the store                                        |
   | `RELAIS_JURISDICTION` | Keeps the database in one legal area, such as `eu` for the European Union                    |
   | `RELAIS_D1_ID`        | ID of a database that already exists, to use it instead of creating one. Also give its name  |

   To ask for a region rather than a legal area, create the database yourself. Then give its name and the ID that Wrangler prints. Here `weur` is western Europe.

   ```sh
   npx wrangler d1 create relais-studio --location weur --no-update-config
   export RELAIS_DATABASE=relais-studio RELAIS_D1_ID=DATABASE_ID
   ```

   Read [D1 data location](https://developers.cloudflare.com/d1/configuration/data-location/) before you choose.

5. **Deploy.** This creates real resources in your Cloudflare account.

   ```sh
   npm run deploy
   ```

   Wrangler can ask these questions:

   | Question                                                  | Answer                                                                                   |
   | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
   | `Select an account`                                       | The account of step 3                                                                    |
   | `About to apply … migration(s)`                           | Yes. This creates the tables                                                             |
   | `Would you like to register a workers.dev subdomain now?` | Yes, then choose a name. In `https://relais-studio.example.workers.dev`, it is `example` |

At the end, the terminal shows the address of the store and the command that connects the first device. The sign-in page is public. The tickets are not: every request needs a valid access.

**Keep a private copy of `wrangler.production.json`.** The script has just written this file in the folder, and Git ignores it. Each update needs it. Without it, `npm run deploy` creates a second, empty store. [What to do if it is lost](#the-file-wranglerproductionjson-is-lost).

`claude-relais store deploy` runs the same script. From another folder, add `--path /path/to/ClaudeRelais`.

### First device

Copy the command that the script printed. Replace `URL` with the address of the store and `account` with your identifier, in lower case. This identifier cannot be changed later. The command looks like this:

```sh
claude-relais login https://relais-studio.example.workers.dev \
  --profile team --bootstrap --account owner \
  < "$HOME/.local/state/claude-relais/bootstrap/relais-studio.txt"
claude-relais whoami
```

This account becomes the administrator. `team` is the name of the store on this device, and the rest of this page uses it.

**`whoami` must say `admin · yes`.** This is the real check. `/api/health` proves nothing: it answers even when the tables are missing. Then open the dashboard:

```sh
claude-relais dashboard --open
```

### Remove the first secret

Do it as soon as `whoami` says `admin · yes`. The secret opens nothing any more, because the administrator exists. Delete its file, whose path ends the command you just ran. Then remove the secret from Cloudflare and confirm.

```sh
rm "$HOME/.local/state/claude-relais/bootstrap/relais-studio.txt"
npx wrangler secret delete RELAIS_BOOTSTRAP --config wrangler.production.json
```

Do not forget the file: as long as it exists, each deployment sends the secret again.

### Second device for the same account

**Link a second device right away.** The store has one administrator account, and a device stays linked for 365 days. If all the devices of this account are lost or expired, Relais cannot give the access back.

On the first device, create an invitation. The code works once, within 15 minutes.

```sh
claude-relais admin invite owner --profile team
```

On the second device, type this code when asked:

```sh
claude-relais login https://relais-studio.example.workers.dev --profile team
claude-relais whoami
```

`whoami` also shows the day the access expires. Link another device before that day. The last administrator device cannot sign out.

Never copy `profile.json` from one computer to another. Each device needs its own access.

**The administrator is leaving?** Link a device of the next person to this account, with the same kind of invitation. That person then [removes the old devices](#remove-a-device).

## 3. Invite and revoke

Add `--profile team` to the `admin` commands, as below. Without it, they act on the active profile. An invitation made with the `local` profile is useless to someone else.

### Create a project

```sh
claude-relais admin project catalog --name Catalog --space Product --profile team
```

You can skip this command in two cases. `claude-relais init` creates the project when the administrator [links a clone](#link-your-clone). And if the project already has tickets on one computer, [copying them](#copy-the-tickets-of-one-computer) creates it too.

At first, one ticket of the project runs at a time, for everyone together. This opens three places:

```sh
claude-relais admin update-project catalog --parallel 3 --profile team
```

`admin update-project` only changes what you name in the command.

### Invite someone

**In the conversation**, on a computer with a screen. Start `claude-relais` in a linked folder and ask “Invite lea as a member on catalog.” Check the account and the role. Reply **Confirm for lea** within five minutes. A private page shows the address and the code. It opens once, for one minute at most.

**In a terminal**, for example over SSH:

```sh
claude-relais admin invite lea --profile team
claude-relais admin grant lea catalog member --profile team
```

The first command creates the account and prints the code. The second one gives a [role](#who-can-do-what). Without a role, lea sees no project.

**For someone who only uses a browser**, do not invite a device. Create a web code. In the conversation, ask for “browser-only access”.

```sh
claude-relais admin account sam --profile team
claude-relais admin grant sam catalog reader --profile team
claude-relais admin web-code sam --profile team
```

This code works once, within 5 minutes. The session lasts eight hours at most. After that, the administrator has to create a new code. The session also ends if the device that made the code is removed. For regular use, invite a device instead.

Send the address and the code privately, never in a ticket or in the conversation with Claude. `claude-relais profiles` shows the address. To cancel a code that nobody has used, find its ID with `claude-relais admin devices --profile team`, then run `claude-relais admin revoke-device ID --profile team`.

### Join a store

You need the address of the store and a code. Install [Claude Relais](../README.md#install) and sign in to Claude Code before you ask for the code: it only lasts 15 minutes.

```sh
claude-relais login https://relais-studio.example.workers.dev --profile team
claude-relais whoami
claude-relais projects
```

Type the code when asked. The others see this device under the name of the computer: add `--label "Office desktop"` to `login` to choose another one. The store becomes the default profile of this device. Tickets you already had stay in the `local` profile. If `projects` shows nothing, ask for a role on a project. Then [link your clone](#link-your-clone).

**You received a web code?** Open the address in a browser and type the code there. It lasts 5 minutes.

Two commands sign you in to the dashboard from a linked device. `claude-relais dashboard --open` opens it on this computer. `claude-relais web-code` prints a code to type in another browser.

### Who can do what

An account gets a role in each project: `reader`, `member` or `manager`. All its devices share it. A person holds a ticket once they have taken it, on one device.

| Action                                            | `reader` | `member`                           | `manager`                                                                      |
| ------------------------------------------------- | -------- | ---------------------------------- | ------------------------------------------------------------------------------ |
| Read tickets, results and costs                   | Yes      | Yes                                | Yes                                                                            |
| Create a ticket                                   | No       | For themselves                     | For anyone                                                                     |
| Give a ticket to someone, or offer it to everyone | No       | No                                 | Yes                                                                            |
| Launch a ticket                                   | No       | If it is given to them             | Any                                                                            |
| Take a ticket and work on it                      | No       | If it is given to them, or offered | If it is given to them, or offered                                             |
| Answer a question                                 | No       | If they hold the ticket            | If they hold the ticket, if it was offered, or if the question is for managers |
| Accept a plan, approve or send back a delivery    | No       | If they wrote or hold the ticket   | Any                                                                            |
| Stop or release a ticket                          | No       | On the device that holds it        | Any                                                                            |
| Give, change or remove a role                     | No       | No                                 | Yes, up to `manager`                                                           |
| Link their own second device                      | Yes      | Yes                                | Yes                                                                            |

**The administrator** is a manager of every project. Only this account can invite someone new, give someone else a web code, create a project, remove an account, pause the store and copy local tickets to it.

Good to know:

- The person who wrote a ticket offered to everyone can also answer its questions.
- In a browser, each person reads, answers, accepts, approves and sends back with the same rights. Everything else needs a device.
- The full diff is only on the device that did the work.
- **No second person is required.** Whoever did the work can approve it. To require someone else, protect the branch on your Git host.
- Each person is notified about their own tickets. Managers are also notified of the questions they can answer and of tickets that need help, but not of the deliveries of others. Readers are never notified.

Change a role by giving the new one:

```sh
claude-relais admin members catalog --profile team
claude-relais admin grant lea catalog manager --profile team
claude-relais admin revoke lea catalog --profile team
```

In the conversation, try “Give lea member access”, “Which devices does lea use?” or “Revoke only catalog for lea”. Each change is confirmed separately.

To forbid every decision from a browser, give the Worker the variable `RELAIS_READ_ONLY` with the value `1`:

```sh
npx wrangler secret put RELAIS_READ_ONLY --config wrangler.production.json
```

The same command with `delete` instead of `put` allows decisions again.

### Remove a member

**Removing a person does not free their tickets.** Follow this order.

1. **Get their changes first.** Unfinished work is only on that person's computer. Have it finished or pushed.

2. **Remove the account.** The first command only shows what will be removed. The second one does it.

   ```sh
   claude-relais admin remove-account lea --profile team
   claude-relais admin remove-account lea --profile team --apply
   ```

   In the conversation, ask to remove the account, read the preview, then reply **Delete account lea**.

3. **Give their tickets to someone else.** A ticket in progress must be stopped, then released, then given.

   ```sh
   claude-relais stop ID --profile team
   claude-relais release ID --profile team
   claude-relais edit ID --assignee owner --profile team
   ```

   `--assignee '*'` offers it to everyone. For a ticket that has not started, `edit` is enough. The **Assignee** column of the dashboard shows the tickets still given to lea.

The account loses its roles, devices, codes and browser sessions at once. Its identifier can never be used again. The tickets and their history stay in the store, and the local copies stay on that person's computer. The administrator account cannot be removed.

### Remove a device

Finish or release the tickets it holds first. Then run this on the device itself:

```sh
claude-relais logout --profile team
```

Or remove it from another device, with its ID:

```sh
claude-relais admin devices --profile team
claude-relais admin revoke-device ID --profile team
```

Its browser sessions and unused codes end with it. The other devices of the account keep working.

### Reconnect a device

Sign out, ask for a new invitation for the same account, then sign in again:

```sh
claude-relais logout --profile team
claude-relais login https://relais-studio.example.workers.dev --profile team
```

The settings, topic notes and worktrees stay on the disk. The device gets a new ID, so tickets held under the old one must be released by a manager. For another account or another store, choose another `--profile` name.

## 4. Link clones and copy local tickets

### Link your clone

Run this in each clone, on each device:

```sh
claude-relais profile use team
claude-relais init --project catalog --check 'node --test'
claude-relais profile pin team
```

The store shares tickets. Files, check commands and secrets stay on each device, so each device sets its own.

The last command keeps this store for this folder, even if the default profile changes. In the conversation, ask “Remember this profile for this folder” and reply **Confirm this profile**. `claude-relais profile use local` makes the local store the default again. [Use a different profile in each folder](https://moukrea.github.io/ClaudeRelais/en/#storage).

For a parent folder that holds several clones, run `claude-relais init --space Product` there.

If you use the background service, run `claude-relais service install` again while `team` is the active profile. The service follows one profile.

### Copy the tickets of one computer

The copy goes one way, from the local store to the shared one. The administrator runs it on the computer that holds the local tickets.

1. **Finish or release every ticket in progress.** Only open, delivered and retired tickets can be copied. A bundle must be delivered entirely, or not at all.

2. **Back up, then preview.** The second command writes nothing. Old tickets can contain names or secrets: read them first.

   ```sh
   claude-relais store backup /private/path/store.sqlite --profile local
   claude-relais store migrate --profile team --project catalog
   ```

3. **Copy, then check.**

   ```sh
   claude-relais store migrate --profile team --project catalog --apply
   claude-relais status --profile team --project catalog --all
   ```

4. **Work in the shared store only.** [Link your clone](#link-your-clone) to it. The local store stays as it was.

The copy creates the project. If it already exists in the shared store, its name, workspaces and summary must be the same in both stores.

Use `--all` instead of `--project catalog` if tickets depend on another project, or to copy workspace plans and interface cards.

You can run the copy again. It adds what is new and skips what is already there. If a ticket changed in both stores, the copy stops there and overwrites nothing. It refuses a ticket or a bundle over 4 MB.

**These are not copied:**

| Not copied                                                            | What to do                                                                                               |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Images and sounds                                                     | Keep the backup                                                                                          |
| Places, number of questions and approval rule of the project          | `claude-relais admin update-project catalog --parallel 3 --questions 5 --approval checks --profile team` |
| Launch requests                                                       | `claude-relais launch ID --profile team`                                                                 |
| The person a ticket was given to. The administrator takes their place | `claude-relais edit ID --assignee lea --profile team`. A ticket offered to everyone stays offered        |
| Accounts and roles                                                    | [Invite each person](#invite-someone)                                                                    |
| Check commands and topic notes                                        | Set the checks again with `init`. The notes stay in the `local` profile                                  |

## 5. Operations and backups

### What the store receives

**It receives** the text of tickets: titles, criteria, notes, questions with their choices, answers, plans, reviews, findings, summaries, assumptions and reports. It also receives:

- the paths a ticket names, the names of changed files, commit hashes and merge request links,
- the names of common checks such as `node --test`, and the names of tests that failed before the change,
- the model, tokens, costs and session IDs,
- the names of the devices and the access log,
- interface cards, requests between projects and workspace plans.

The images and sounds of a question are deleted once it is answered. Those joined to an answer, a correction or a note are kept.

**It never receives** the repository, the full diff, the conversations, your settings, your check commands, your topic notes or the paths of your folders. A text can still quote code or a secret: read it before you send it.

Claude receives what it needs for its work, as in any Claude Code session.

The store keeps only a fingerprint of each code and device access. It checks the rights at every request. Scripts cannot read the browser cookie (HttpOnly, SameSite Strict, Secure).

### Update

**Update the store first, then each computer.** A recent store answers older programs. An older store refuses what it does not know.

1. [Back up](#back-up).

2. In the folder that holds `wrangler.production.json`:

   ```sh
   git pull --ff-only
   npm ci --include=dev
   npm run deploy
   git describe --tags
   ```

   Say yes if Wrangler asks to apply migrations. `No migrations to apply!` is a normal answer. The last command prints the version, such as `v0.22.10`. Write it down: nothing shows the version of a store afterwards.

3. On each computer:

   ```sh
   claude-relais update --apply
   ```

### Back up

Do it before each update.

1. Copy `wrangler.production.json` to a private place.

2. Write down the bookmark of the database. It is the point you can return to.

   ```sh
   npx wrangler d1 time-travel info DB --config wrangler.production.json
   ```

   Cloudflare keeps these points for 7 days on the free plan and 30 days on the paid plan.

3. To keep the texts longer, also copy the tables outside the repository. This needs `jq`.

   ```sh
   umask 077
   copy="$HOME/relais-$(date +%Y%m%d-%H%M%S)" && mkdir "$copy"
   d1() { npx wrangler d1 execute DB --remote --json --config wrangler.production.json --command "$1"; }
   for table in $(d1 "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*'" | jq -r '.[0].results[].name'); do
     d1 "SELECT * FROM \"$table\"" > "$copy/$table.json" || break
   done
   ```

   This copy is made to be read. No command loads it back into a store. Do not replace it with `wrangler d1 export`: that file changes some line breaks in the texts.

### Restore

Cloudflare puts the whole database back as it was at the chosen moment. **Everything written since then is lost.**

1. **Pause the store.** Nothing starts any more, on any device. Tickets and answers can still be written, so warn the others.

   ```sh
   claude-relais admin pause --profile team
   ```

2. **Restore**, with the bookmark you wrote down. Without one, replace `--bookmark` with a time, such as `--timestamp=2026-12-27T10:00:00Z`.

   ```sh
   npx wrangler d1 time-travel restore DB --config wrangler.production.json --bookmark=BOOKMARK
   ```

   Answer `y`. Wrangler then prints the previous bookmark. Write it down: it cancels this restore.

3. **Pause again**, with the command of step 1. The pause is kept in the database, so it went back in time too.

4. **Check the accesses.** An access removed since that moment works again: remove it again. A device linked since then no longer works: invite it again.

   ```sh
   claude-relais admin accounts --profile team
   claude-relais admin devices --profile team
   claude-relais admin log --profile team
   ```

5. **Check the tickets in progress.** The store can be behind the device that works on them.

6. **End the pause.**

   ```sh
   claude-relais admin pause --off --profile team
   ```

More on [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/).

### Limits

| What                                        | Limit                                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Tickets of one project running at once      | 1 at first, 8 at most                                                                                 |
| Questions a ticket can ask                  | 2 at first, 100 at most                                                                               |
| Criteria of a ticket                        | 24,000 characters and 64 paths                                                                        |
| An answer, a correction, a note or a report | 12,000 characters                                                                                     |
| Images and sounds                           | 1 MB each. Six images and one sound for a question, seven files for an answer, a correction or a note |
| A linked device                             | 365 days                                                                                              |
| An invitation for a device                  | 15 minutes, one use                                                                                   |
| A web code                                  | 5 minutes, one use                                                                                    |
| A session in a browser                      | 8 hours                                                                                               |

**A silent device.** A device at work reports every 30 seconds. A `stop` sent from another device reaches it then. After two minutes of silence, the dashboard shows **No signal**. After ten minutes, its place goes to another ticket. The ticket itself stays with its device, since the work is there.

**Not included:** public sign-up, single sign-on, sync with Jira or Linear, and deletion of old tickets.

**Keep an independent CI on protected branches.** Each device reports its own results.

**Behind a proxy**, let WebSocket connections through.

## 6. When something goes wrong

| What you see                                             | What to do                                                                                                                                                                                     |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Session expired or revoked`                             | The device was removed, or its 365 days are over. [Reconnect it](#reconnect-a-device)                                                                                                          |
| `Invalid, used or expired code`                          | A code works once, for 15 minutes on a device and 5 minutes in a browser. Ask for a new one                                                                                                    |
| `Use an HTTPS origin`                                    | Give the address alone, such as `https://relais-studio.example.workers.dev`, with nothing after it                                                                                             |
| `Profile already exists`                                 | This device already has a store with that name. Run `claude-relais profile use team`, or choose another name                                                                                   |
| `Unknown profile` or `Run login for this profile`        | This device does not know that name. `claude-relais profiles` lists the ones it knows                                                                                                          |
| `projects` shows nothing                                 | The account has no role yet. Ask a manager or the administrator                                                                                                                                |
| `No private display available`                           | No screen can show the code, so it was cancelled. Run `claude-relais admin invite lea --profile team` in a terminal                                                                            |
| `The assignee lacks permission to work on this project`  | A ticket cannot be given to a reader or to a removed account. Give the `member` role, or choose someone else                                                                                   |
| `Remote definition differs for catalog`                  | Its name, workspaces or summary are not the same in both stores. Compare them with `claude-relais projects --profile local` and `--profile team`, then correct one with `admin update-project` |
| `Instance already initialised`                           | The administrator exists. Ask for an invitation                                                                                                                                                |
| `Initialisation denied`                                  | The first secret does not match the one on Cloudflare. If no account exists yet, run `npm run deploy -- --bootstrap`, then the printed command                                                 |
| `Internal service error` at the first sign-in            | The tables are missing. See [The migrations were refused](#the-migrations-were-refused)                                                                                                        |
| `Internal service error` or `Unexpected server response` | On a store that worked, see [A daily limit is reached](#a-daily-limit-is-reached)                                                                                                              |

### The file wrangler.production.json is lost

If you kept a copy, put it back in the folder.

Without a copy, **do not run `npm run deploy` alone:** it would create a second, empty store. Find the name and the ID of the database, then give them to the script once. `RELAIS_WORKER` is the first word of the address of the store.

```sh
npx wrangler d1 list
export RELAIS_WORKER=relais-studio RELAIS_DATABASE=relais-studio RELAIS_D1_ID=DATABASE_ID
npm run deploy
```

The script writes the file again. It also sends a new first secret and prints the command for a first device. Do not run that command, since the administrator already exists. [Remove the secret](#remove-the-first-secret) again.

The same commands finish a first deployment that stopped after it created the database, before it wrote the file. In that case nobody is connected yet: run the printed command.

### A daily limit is reached

On the free plan, the store works again at 00:00 UTC. To go on sooner, move the Cloudflare account to the paid plan.

The work in progress stays on each device. A session that gets no answer from the store for ten minutes stops. Once the store answers again, run `claude-relais recover ID`, then `claude-relais go ID`.

### The migrations were refused

If you answered no to Wrangler, the store is online without its tables, or with the old ones. Run `npm run deploy` again and answer yes.

### No administrator device is left

Relais cannot give the access back, and the first secret does not reset an existing account. The members and managers keep their roles, but nobody can invite someone new, create a project or remove an account. This is why a [second device](#second-device-for-the-same-account) matters.

## 7. Rehearse locally

You can try a shared store on your computer, with no Cloudflare account. In the folder of the source code, prepare a first secret and start the store. The first command refuses to replace an existing `.dev.vars` file. Say yes when Wrangler asks to apply the migrations.

```sh
node -e 'const fs=require("node:fs"), c=require("node:crypto"); fs.writeFileSync(".dev.vars", "RELAIS_BOOTSTRAP="+c.randomBytes(32).toString("hex")+"\n", {mode:0o600,flag:"wx"})'
npm run dev
```

In a second terminal, in the same folder, use the port that Wrangler shows:

```sh
sed -n 's/^RELAIS_BOOTSTRAP=//p' .dev.vars | \
  claude-relais login http://127.0.0.1:8787 --profile trial --bootstrap --account owner
claude-relais whoami
claude-relais admin project studio --name Studio --space Demo
claude-relais dashboard --open
```

Next time, skip `login`: the `trial` profile is ready. Return to your tickets with `claude-relais profile use local`. An address without HTTPS is accepted on this computer only.

The full test scenarios are in [Development and tests](development.md).
