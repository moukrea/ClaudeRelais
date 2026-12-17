# Share tickets on Cloudflare

[Français](cloudflare.fr.md) · [Illustrated guide](https://moukrea.github.io/ClaudeRelais/en/#cloud) · [Daily use](guide.md)

A Worker serves both the dashboard and the API. D1 stores accounts, projects, roles, tickets and events. A Durable Object signals changes to connected devices. A browser session reads, and can answer a question, approve or refuse a plan, and approve or send back a delivery, with the rights of its account. Everything else needs a CLI device, and each has its own credential. Work runs on a device with a linked clone and local commands.

**Before going live**, choose the Cloudflare account, initial administrator, acceptable data, D1 location and retention policy. Use separate stores for organizations with incompatible policies. Workspaces group projects. A store administrator sees all projects. Local tests create no remote resources.

## 1. Rehearse locally

From the **ClaudeRelais source checkout**, prepare the pinned Wrangler release with Node.js 22.19 or later and npm. This is only needed on the deployment machine. Members install the [native CLI](../README.md#install).

```sh
git clone https://github.com/moukrea/ClaudeRelais.git
cd ClaudeRelais
npm ci --include=dev
npm run deploy -- --dry-run
```

For the optional end-to-end rehearsal, install the [development tools](development.md) including Rust and run `npm run test:cloud`.

The test applies [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) to a disposable database. It starts the Worker on loopback, connects synthetic devices and a reader, tests access and concurrent claims, imports tickets and checks web resources. A deployment dry run builds the package without testing permissions on your Cloudflare account.

For a persistent developer instance, create a private `.dev.vars`. This command refuses to overwrite an existing file.

```sh
node -e 'const fs=require("node:fs"), c=require("node:crypto"); fs.writeFileSync(".dev.vars", "RELAIS_BOOTSTRAP="+c.randomBytes(32).toString("hex")+"\n", {mode:0o600,flag:"wx"})'
npm run dev
```

In a second terminal in the same folder, adjust the port to match Wrangler. This consumes the initial bootstrap secret. Reuse the resulting profile on subsequent visits.

```sh
sed -n 's/^RELAIS_BOOTSTRAP=//p' .dev.vars | \
  claude-relais login http://127.0.0.1:8787 --profile trial --bootstrap --account owner
claude-relais whoami
claude-relais admin project studio --name Studio --space Demo
claude-relais dashboard --open
claude-relais profile use local
```

The `trial` profile points to this emulator. Keep test D1 data separate. Plain HTTP is allowed only on loopback. A remote profile requires an HTTPS origin without a path, credentials or parameters.

### Test HTTPS end to end

With OpenSSL, curl and a compatible Chromium browser, run `npm run test:https`. This creates a disposable TLS Worker and checks sign-in via a URL fragment, removal of the code from the current history entry, `__Host-relais` cookie attributes, project membership, blocked writes, a question delivered over WSS and automatic revocation. The browser blocks other origins. The CLI trusts a process-local CA. The test browser accepts the temporary certificate only in this isolated context. Nothing installs a system certificate.

## 2. Create a shared instance

**These commands create real Cloudflare resources.** Check [D1 pricing and limits](https://developers.cloudflare.com/d1/platform/pricing/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/). The account needs permission to manage D1, Workers, Durable Objects and secrets. By default the public sign-in page is on `workers.dev`. Ticket data requires authentication.

```sh
npx wrangler login
npx wrangler whoami
npm run deploy
```

From the checkout you can also run `claude-relais store deploy`. From another directory, add `--path /path/to/ClaudeRelais`. The script chooses a name such as `claude-relais-XXXXXXXX`, creates D1 and writes an ignored `wrangler.production.json` in the checkout. It applies remote migrations and publishes the Worker, Durable Object, [static assets](https://developers.cloudflare.com/workers/static-assets/binding/) and a [bootstrap secret](https://developers.cloudflare.com/workers/configuration/secrets/). The secret is generated locally and transferred through a private temporary file.

To customize the first deployment, export any settings **before** running `npm run deploy`. Later runs reuse the saved configuration.

| Variable              | Purpose                                                                                                                                                    |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RELAIS_WORKER`       | Unique Worker name such as `relais-studio`                                                                                                                 |
| `RELAIS_DATABASE`     | Database name, defaults to the Worker name                                                                                                                 |
| `RELAIS_D1_ID`        | UUID of an existing database. Check both name and account                                                                                                  |
| `RELAIS_JURISDICTION` | Wrangler `--jurisdiction` value at creation, e.g. `eu`. Review [D1 data location](https://developers.cloudflare.com/d1/configuration/data-location/) first |

Back up `wrangler.production.json` privately. If D1 creation succeeded but the script stopped before writing the file, check `npx wrangler d1 list`. Retry with the existing name and UUID. Deploy from one installation. Connect other devices to that instance.

### First device

Wrangler prints the URL. The script prints a command with the actual secret file path, keeping its contents private. Substitute your URL, account and file path.

```sh
claude-relais login https://relais-studio.example.workers.dev \
  --profile team --bootstrap --account owner \
  < "$HOME/.local/state/claude-relais/bootstrap/relais-studio.txt"
claude-relais whoami
claude-relais admin devices
claude-relais dashboard --open
```

Bootstrap creates the single administrator account once. After checking a second administrator device, remove the Worker secret with `npx wrangler secret delete RELAIS_BOOTSTRAP --config wrangler.production.json`. Delete **only the corresponding local bootstrap file** so a later deploy cannot restore it. If the first deployment failed and no account exists, `npm run deploy -- --bootstrap` can prepare a missing secret.

### Second device for the same account

On the first device, `claude-relais admin invite owner` produces a single-use invitation valid for 15 minutes. Send it privately. Use the same Worker address on the other device and enter the code at the masked prompt.

```sh
claude-relais login https://relais-studio.example.workers.dev --profile team
claude-relais whoami
claude-relais projects
claude-relais dashboard --open
```

Every device has its own ID, token and commands. Never copy `profile.json` between machines. Remote device credentials expire after one year. Enrol a replacement before expiry using a valid access. Keep two administrator devices for the **same account**. The last valid administrator device cannot log out. Bootstrap cannot reset an existing administrator account.

### Reconnect a device

`claude-relais logout` revokes the remote device token and returns to the local profile. A revoked device can sign out locally. Recipes, topic notes and worktrees remain on disk. Finish or release claims first. A new login receives a new device ID.

Reusing a signed-out profile requires the same URL, store ID and account. A different member, a new database at the same URL or an old profile without a verifiable identity requires a new `--profile` name.

## 3. Invite and revoke

After setup, start `claude-relais` in the linked folder. Ask “Invite lea as a reader on catalog.” Check the account and role. Reply **Confirm for lea** within five minutes. An administrator can create the account, set the role and issue the invitation together. For a guest, ask for **browser-only access**. Share the URL and one-time code privately. Do not paste the code into chat. A new device inherits all roles on the account.

Try “Give lea member access”, “Which devices does lea use?” or “Revoke only catalog for lea”. Removing an account requires a separate preview followed by **Delete account lea**. One change can be approved per message. If a previous operation finished only partly, review the account and project before continuing.

### Optional terminal controls

```sh
claude-relais admin project catalog --name Catalog --space Product,Studio
claude-relais admin account lea
claude-relais admin grant lea catalog reader
claude-relais admin members catalog
claude-relais admin web-code lea
```

For browser-only access use `admin account`, grant a role and send the Worker URL and web code privately. To withdraw a pending code, use `admin revoke-device DEVICE_ID` with its ID from creation or `admin devices`.

For CLI access, `admin invite lea` creates the account if needed and issues a single-use device invitation. Enrolled users can generate their own web code with `web-code` or `dashboard --open`. `admin update-project catalog --name "New name"` changes only the supplied fields and keeps the existing workspaces when `--space` is omitted.

| Access              | Read                | Create and claim tickets          | Assign and manage project access | Create accounts and projects |
| ------------------- | ------------------- | --------------------------------- | -------------------------------- | ---------------------------- |
| `reader`            | Granted projects    | No                                | No                               | No                           |
| `member`            | Granted projects    | Within assignment and claim rules | No                               | No                           |
| `manager`           | Granted projects    | Yes                               | Managed projects                 | No                           |
| Store administrator | All                 | Yes                               | Yes                              | Yes                          |
| Browser, any role   | Account permissions | No                                | No                               | No                           |

A manager grants access to existing accounts. Members can invite their own additional devices. Active claims belong to the account and device together. An administrator can request a stop, but only the working device has the worktree.

Use the commands below individually as needed.

```sh
claude-relais admin grant lea catalog member
claude-relais admin grant lea catalog manager
claude-relais admin revoke lea catalog
claude-relais admin devices
claude-relais admin revoke-device DEVICE_ID
claude-relais admin log
```

A web code works once within five minutes. A browser session lasts up to eight hours. Its cookie is HttpOnly, SameSite Strict and Secure over HTTPS. The service compares token hashes and reloads permissions on each request. Revoking a device invalidates attached browser sessions and unspent codes. Other enrolled devices are independent.

### Remove a member

Revoking a single project role leaves unrelated projects accessible. When someone leaves, an administrator can remove their access across the store. Review outstanding claims, arrange Git handoff and inspect the preview before applying.

```sh
claude-relais admin accounts
claude-relais admin remove-account lea
# Check the number of projects, credentials and claims before confirming.
claude-relais admin remove-account lea --apply
claude-relais admin log
```

This revokes memberships, device access, invitations, codes and browser sessions for the account. Its ID is permanently reserved. Tickets, authors and history are retained. Check remaining claims and reassign work where needed. Local copies and personal information in history remain. You cannot remove the administrator account this way.

## 4. Link clones and copy local tickets

On each device run `claude-relais profiles` then `claude-relais profile use team`. In the non-Git parent folder use `init --space Product`. Run `init --project catalog` with your check commands in the matching clone. Ticket history is shared. Git files, secrets and check configurations remain local. Ask “Remember this profile for this folder” and reply **Confirm this profile** after checking the destination. `profile use local` restores SQLite as the device default. A folder preference still takes precedence. [Use a different profile in each folder](https://moukrea.github.io/ClaudeRelais/en/#storage). Most admin commands also accept `--profile NAME`.

**Optional one-way copy.** Back up the source and inspect all fields before sending them. From the source device with a remote administrator profile:

```sh
claude-relais store backup /private/path/store.sqlite --profile local
claude-relais store migrate --profile team --project catalog
claude-relais store migrate --profile team --project catalog --apply
claude-relais status --profile team --project catalog --all
```

Without `--apply` the command previews the destination, projects and ticket count. Use `--all` instead of `--project ID` for cross-project dependencies. An existing project must have the same definition. Finish or release claims and complete partially assembled bundles. A ticket or bundle larger than 4 MB requires separate archival handling.

Use `--all` for workspace plans and shared interfaces. The preview lists each provider and consumer. Check the contents of every card and whether it accepts incoming requests before applying. An existing remote interface must match. A single-project migration never republishes a card. Finish each active step or release its claim before copying a plan. The receiving manager still has to accept a pending request.

Open work returns to the backlog. Deliveries retain their evidence and past events. Named local assignments map to the importing administrator. Reassign work after checking it. Active session IDs, accounts, credentials and recipes are excluded. Historical text can contain names and sensitive data. Imports are marked in history.

Each ticket or whole bundle is a transaction. A later failure leaves earlier units imported. Retry skips identical copies. A ticket that moved on at the source is extended at the destination, as long as it did not change there and stands outside a bundle. Any other collision is rejected and nothing is overwritten. Keep one working copy after migration. Local data remains intact.

## 5. Operations and backups

- Check `/api/health` and `whoami`, then test a reader with no role on a second project. `dashboard --open` places a code in the URL fragment. The application removes it on opening. Prefer private entry on a shared terminal.
- D1 receives titles, criteria, scope, dependencies, authors, device labels, session IDs, notes, answers, assumptions, changed file names, summaries, hashes, references, counters and recognised check names such as `node --test`. Check names use an exact allowlist. Extra arguments, paths and custom scripts stay out of automatic evidence. The runner does not upload the repository, full diff or transcript to the store. Free-text fields can still contain code or secrets. Claude separately receives context needed for its work.
- D1 also stores shared briefs, interface text and recipients, workspace plans, milestone references and commit IDs used for joint checks. Keep secrets out of those fields. Only local Git copies supply the files for a joint test.
- One helper per device and profile listens on authenticated `/api/live`. Each visible dashboard uses its own subscription. A [hibernating Durable Object](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) sends only `ready`, `change` or `revoked`. The client fetches the permitted data when signalled or reconnected. There are no scheduled Claude prompts or idle ticket queries. A dashboard session can settle a pending decision and nothing else. The separate local Questions window uses the device account.
- **A dashboard that only shows.** Set the Worker variable `RELAIS_READ_ONLY` to `1`, with `npx wrangler secret put RELAIS_READ_ONLY --config wrangler.production.json`, to refuse every decision from a browser. Answers then come from a Relais session or the Questions window. Delete the variable to allow them again.
- **Upgrading from 0.1** — back up first, then update the Worker before the clients. The script adds the `LIVE` binding for `RelaisEvents` and its `relais-events-v1` [migration](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/) to the saved config. A dry run leaves it unchanged. Keep WebSocket upgrades enabled on any reverse proxy. Test an incoming question and a revoked membership after deployment.

- A monitored run signals activity every 30 seconds. After two minutes without a signal, check the actual process before reassignment. Claims never transfer automatically. A remote `stop` can take one interval. Confirm Git state separately.
- Before an update, back up configuration, note the current Time Travel bookmark and copy the tables of D1 to a new protected folder outside the repository. Each deployment applies migrations. The copy needs `jq`.

```sh
umask 077
npx wrangler d1 time-travel info DB --config wrangler.production.json
copy="$HOME/relais-$(date +%Y%m%d-%H%M%S)" && mkdir "$copy"
d1() { npx wrangler d1 execute DB --remote --json --config wrangler.production.json --command "$1"; }
for table in $(d1 "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*'" | jq -r '.[0].results[].name'); do
  d1 "SELECT * FROM \"$table\"" > "$copy/$table.json" || break
done
```

Do not rely on `wrangler d1 export` for a backup. Its SQL file turns every `\n` typed as two characters into a line break, in any text that also holds a real line break. The JSON copy keeps texts exact. To go back, use the bookmark: Time Travel restores the database as it was, within its retention period.

Before rolling back, stop writes, preserve the current state and verify the target with the data owner. See [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/). A restore can reactivate revoked access. Audit devices, roles and claims afterwards.

This release uses sign-in codes. Public registration, SSO, Jira or Linear sync and automatic retention cleanup are outside its scope. Before organizational use, set network controls, request limits, retention and administrator recovery procedures. Authorized devices report their own evidence. Keep independent CI on protected branches.
