<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.png">
    <img src="assets/header-light.png" alt="Claude Relais" height="72">
  </picture>
</p>

<p align="center">
  <b>Claude Relais is an independent tool. Anthropic does not make, sponsor or endorse it.<br>
  Claude Relais is unaffiliated with Anthropic.</b><br>
  <sub>Claude and Claude Code are trademarks of Anthropic.</sub>
</p>

<p align="center">
  <a href="README.fr.md">Français</a> · <a href="#install">Install</a> · <a href="#first-steps">First steps</a> · <a href="#your-first-ticket">Your first ticket</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshot-dark.png">
    <img src="assets/screenshot-light.png" alt="Claude Relais showing seven tickets across four projects, with two awaiting a decision" width="860">
  </picture>
</p>

Claude Relais helps you spend fewer tokens in Claude Code. Stay in the conversation while you
explore a problem. When a change can ship on its own, give it a **ticket** with a scope and a
test, then review the result before it lands.

- **Small fixes** can take one model request. If the patch needs tools, the implementer picks
  up the same ticket with the same checks and budget.
- **Longer jobs** run in a separate Git worktree. A ticket keeps its questions, test results,
  review and exact commit together.
- **One dashboard** shows tickets, pending decisions and measured usage by space and project.
  Open it on your computer or share it with a team. It is read-only, in English and French.

## Install

On **Linux**, you need Git, Node.js 22.19 or later, npm and access to this repository through
[GitHub CLI](https://cli.github.com/). Local checks use Bubblewrap (`bwrap`) with user namespaces.
Install and sign in to [Claude Code](https://docs.anthropic.com/claude-code) to run a model.

```sh
mkdir -p ~/Code/Personnal
cd ~/Code/Personnal
gh repo clone moukrea/claude-relais
cd claude-relais
./install.sh
export PATH="$HOME/.local/bin:$PATH"
claude-relais doctor
```

Press **Enter** for standard permissions on a new installation. Only opt in on a dedicated
computer you trust. That choice adds `--dangerously-skip-permissions` to **every** Relais
session on that computer, including direct chats and reviews. Ordinary `claude` sessions keep
their own settings. Run `claude-relais setup --standard` to turn the bypass off.

## First steps

1. Run `claude-relais demo --lang en --open`. Open **Inbox**, then **Check the unsubscribe
   link**. Review the evidence and press Escape to return. Under **Usage**, select a row to
   see the tickets behind its total. Press Ctrl+C in the terminal to stop the demo.
2. Run `claude-relais lab`. It reproduces a bug in a temporary Git repository, fixes it, checks
   the result and leaves `main` intact. **Both commands use zero Claude requests.**
3. In a trusted repository, run `claude-relais --name search` to start a conversation. Resume it
   with `claude-relais -c --name search`. This can edit your current checkout and uses Claude.

The gear opens **Settings** for language, theme, accent colour and sign-out. The terminal speaks
French. The demo has its own temporary data. For your real tickets, run
`claude-relais dashboard --open`.

## Your first ticket

Start at the root of a repository on the branch you want to build from. This example assumes a
Node project with an existing commit. Adapt the file, expected behaviour and tests to your code.
The tests must work in a fresh checkout without a network connection.

```sh
claude-relais init --project shop --space Studio \
  --check 'node --test' --regression 'node --test' \
  --sensitive 'src/auth,infra' --budget 2
claude-relais verify
claude-relais quick "Keep a zero price" --scope src/price.js \
  --criteria "Keep 0 and return null for a missing price" --no-run
claude-relais dashboard --open
```

Look for **Keep a zero price** in **Studio**. Use the ticket number printed by `quick` in place
of `ID` below. You can keep the dashboard running and use a second terminal in the same project.

- `--no-run` saves a real ticket without calling Claude. `--dry-run` previews a route without
  saving anything. Without either flag, `quick` starts the ticket immediately.
- `claude-relais go ID --dry-run` shows the proposed route and checks. If `configured` is false,
  fix the project commands first.
- `claude-relais go ID --budget 0.50` starts Claude. Budgets are API-equivalent US dollars.
  The last model response can take the total over the limit.

When a delivery needs your approval, run `claude-relais show ID` and `claude-relais diff ID`
on the computer that ran the ticket. Review the tests and the diff. If you accept them, replace
`SHA` with the full verified commit from `show`.

```sh
claude-relais approve ID --commit SHA
claude-relais land ID
git diff HEAD...relais/shop/integration
```

By default, `land` updates the project's integration branch. You decide when to merge it.
For a sensitive change, read the plan first and use `claude-relais approve ID --start` only
if you accept it.

## Which command should I use?

| I want to…                                                | Run                                                                                                  |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Discuss a problem without loading the Relais ticket tools | `claude-relais --direct --name search`                                                               |
| Keep my usual Claude Code integrations                    | `claude-relais --full --name search`                                                                 |
| Make a small, well-defined change                         | `claude-relais quick "…" --scope src/price.js`                                                       |
| Require a failing test before the fix                     | `claude-relais ticket "…" --criteria "…" --scope src,tests --proof tests` then `claude-relais go ID` |
| Deliver several dependent steps together                  | `claude-relais chantier examples/chantier.json` after adapting the [example](examples/chantier.json) |
| See what needs a decision                                 | `claude-relais inbox`                                                                                |
| Check ticket costs over the last month                    | `claude-relais stats --days 30`                                                                      |

## Share the dashboard (optional)

Each computer starts with a local SQLite database. For one dashboard across devices, deploy
the Worker and D1 with Wrangler and enrol each computer separately. Grant access per project
as a reader, member or manager. Browsers sign in with a single-use code valid for five minutes.
Keep Git branches and local test settings in sync separately.

[Cloudflare setup and access](docs/cloudflare.md) · [Detailed guide](docs/guide.md) ·
[Design decisions](docs/proposition.md) (in French)

## Update

Finish active tickets first. From the installation directory, run `git pull --ff-only` and
`npm ci --include=dev`. The existing command picks up the new build.

## Uninstall

Run `./install.sh --uninstall` in the installation directory. This removes the command link.
Your profiles, databases and worktrees stay on disk.

## Questions

- **How much can I save?** On [three small synthetic tasks](docs/benchmarks/README.md), the
  direct patch used **84.76% fewer tokens** and **64.07% less API-equivalent cost** in paired
  medians versus the tool-using implementer. All 36 runs passed visible and hidden tests.
  Savings on larger tasks and subscription quotas will vary.
- **How do I measure my own work?** Run `claude-relais usage --relais --days 7` for local
  Relais sessions. `claude-relais usage --audit --days 7` also examines other local sessions.
  The dashboard covers measured ticket runs only.
- **The browser did not open.** Use the URL and one-time code printed by `dashboard`. For a new
  code on a connected device, run `claude-relais web-code`. Keep codes private.
- **A check failed.** Start with `claude-relais doctor` and `claude-relais verify`.
  [Local dependencies](docs/guide.md#dépendances-locales-en-lecture-seule) can be mounted read-only.
- **Working on Relais itself?** See [development and tests](docs/development.md) and the
  [bundled font licences](docs/licenses).
