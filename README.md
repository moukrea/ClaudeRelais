<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.png">
    <img src="assets/header-light.png" alt="Claude Relais" height="72">
  </picture>
</p>

<p align="center">
  <b>Claude Relais is an independent, free and open-source tool. It is not made by Anthropic,<br>
  not affiliated with Anthropic, and not endorsed or sponsored by Anthropic.</b><br>
  <sub>Claude and Claude Code are trademarks of Anthropic.</sub>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshot-dark.png">
    <img src="assets/screenshot-light.png" alt="Claude Relais showing seven tickets across four projects, with two awaiting a decision" width="860">
  </picture>
</p>

**Keep a change, its checks and your approval together in Claude Code.**
Run `claude-relais` instead of `claude`: it is the same chat. Each change you ask for becomes a ticket.
It is made in a copy of the project, tested, then delivered with your approval. Your own folder does not
move, even with unfinished work in it.

- **You follow a change.** The same conversation makes it, with what it has already read. A failed check
  goes back to it. [Watch a fix, step by step](https://moukrea.github.io/ClaudeRelais/en/#start).
- **You leave a job running.** Ask for background work: a separate Claude Code session does it. If a
  choice is missing, it asks you and waits. [Follow a question](https://moukrea.github.io/ClaudeRelais/en/#questions).
- **You leave a list running.** Launch your tickets and step away. They go on in order, within a daily
  budget. [See the autonomous mode](https://moukrea.github.io/ClaudeRelais/en/#auto).
- **You work with others.** Everyone sees the same tickets and keeps their own computer and access. Code
  goes through Git. [Work as a team](https://moukrea.github.io/ClaudeRelais/en/#team).
- **You change two projects.** Relais delivers them in order and tests them together.
  [Follow the API and the shop](https://moukrea.github.io/ClaudeRelais/en/#cross-project).

Relais keeps the model and effort you chose in Claude Code.

<p align="center">
  <a href="README.fr.md">Français</a> · <a href="https://moukrea.github.io/ClaudeRelais/en/">Illustrated guide</a> · <a href="https://moukrea.github.io/ClaudeRelais/en/#demo">Animated walkthroughs</a> · <a href="#install">Install</a> · <a href="#your-first-ticket">First ticket</a> · <a href="#four-ways-to-use-it">Four ways to use it</a>
</p>

## What it saves

Relais 0.22.10 costs less in 10 of the 15 situations measured, by 13% to 75%. In 3 others, the gap is too small or too variable to tell. In the last 2, Claude Code alone missed steps and Relais none, so their prices do not compare.

| Use                            | Model and effort | Claude Code alone | With Relais |    Cost with Relais |
| ------------------------------ | ---------------: | ----------------: | ----------: | ------------------: |
| Short requests and questions   |   Opus 5.6, high |             $1.48 |       $1.09 |            26% less |
| Six separate fixes             |   Opus 5.6, high |             $1.60 |       $1.40 |            13% less |
| Eight related tickets          |   Opus 5.6, high |             $4.44 |       $3.99 | no clear difference |
| Thirteen pieces in one message |   Opus 5.6, high |             $3.32 |       $2.76 |            17% less |
| Work in parallel               |   Opus 5.6, high |             $2.64 |       $2.47 | no clear difference |
| Conversation already heavy     |   Opus 5.6, high |             $6.58 |       $5.08 |            23% less |
| Long conversation              |   Opus 5.6, high |             $7.34 |       $7.63 | no clear difference |
| List left to two devices       | Opus 5.6, medium |             $8.39 |       $3.21 |            62% less |

With other models and efforts:

| Use                          | Model and effort | Claude Code alone | With Relais | Cost with Relais |
| ---------------------------- | ---------------: | ----------------: | ----------: | ---------------: |
| Short requests and questions |    Opus 5.6, low |             $1.28 |       $1.09 |         14% less |
| Short requests and questions |  Opus 5.6, xhigh |             $1.61 |       $1.23 |         24% less |
| Short requests and questions |    Opus 5.6, max |             $3.54 |       $2.38 |         33% less |
| Short requests and questions |  Fable 5.2, high |             $3.14 |       $2.90 |   not comparable |
| Short requests and questions | Sonnet 5.6, high |             $0.71 |       $0.53 |         25% less |
| Short requests and questions |   Haiku 5.5, low |             $0.09 |       $0.06 |   not comparable |
| Eight related tickets        |   Haiku 5.5, low |             $1.13 |       $0.29 |         75% less |

Average cost of a whole conversation, at API prices. Both sides get the same messages in the same app, and
hidden tests check every step. “No clear difference” means that the prices of both sides overlap, or that
the gap is too small for so few runs. For the list, Claude Code alone runs one session for each piece, and
Relais grouped them into two tickets.

[Each use explained](https://moukrea.github.io/ClaudeRelais/en/#savings) · [Method and data](docs/benchmarks/README.md) · [Run the trials](bench/README.md)

## Install

Relais runs on Linux x86_64. You need Git, curl and [Claude Code](https://code.claude.com/docs/en/setup),
signed in. Bubblewrap isolates the tests of each ticket. tmux is for background agents and reviews, unless
you use Jaunt.

```sh
sudo apt install bubblewrap tmux   # Fedora: sudo dnf install bubblewrap tmux
curl -fsSL https://github.com/moukrea/ClaudeRelais/releases/latest/download/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"
claude-relais doctor
```

`doctor` must show `compatible · yes` and `sandbox · yes`. If the command is not found next time, add
`~/.local/bin` to the `PATH` of your shell. The installer checks the checksum of the
[release](https://github.com/moukrea/ClaudeRelais/releases/latest), installs for your user only and leaves
your Claude configuration alone. On another architecture, [build from source](docs/development.md).

It also brings `claude-relais-app`, the dashboard in its own window. The window needs WebKitGTK 4.1
(`libwebkit2gtk-4.1-0` on Debian and Ubuntu).

**Update** with `claude-relais update --apply`, once active jobs are finished. **Uninstall** with the
install command, adding `-s -- --uninstall` after `bash`: your tickets and copies stay.

## Your first ticket

**1. Link the project.** Go to a Git repository with at least one commit and run `claude-relais`. Then ask:

> Set up this folder. Suggest the checks to run and limit each ticket to $2.

Check the folder, branch, tests and budget. Reply **Confirm this folder** within five minutes, then ask
“Verify the project before making changes.” The tests must work offline, in a clean copy.

**2. Ask for a change**, in the same conversation:

> Fix src/price.js so a zero price stays zero and a missing price returns null.
> Run the existing tests without changing them.

```mermaid
flowchart TD
    T["Ticket in a copy of the project"] --> C["Same conversation, by default"]
    T --> A["Separate agent, if you ask for background work"]
    C --> V{"Do the checks pass?"}
    A --> V
    V -->|No| F["The failure goes back to the same ticket"]
    F --> V
    V -->|Yes| R["You review the change"]
    R -->|Approve| B["Integration branch, on your computer"]
```

**3. Approve.** The terminal shows a one-line change, or opens a longer one in your browser. The answer is
**No** until you choose **Yes**. Without a desktop, the change appears under the reply and Relais shows the
words to answer. The commit reaches `relais/shop/integration`, a branch on your computer. `main` does not
move and nothing is pushed, unless you set the project up for it.
[Choose where the work goes](https://moukrea.github.io/ClaudeRelais/en/#review).

On another day, just run `claude-relais` again. From a folder that holds several linked repositories, the
same command opens [their workspace](https://moukrea.github.io/ClaudeRelais/en/#space). In Jaunt, each
running agent has its own tab.

## Four ways to use it

### On one computer

This is the default. There is no account to create and no server: the tickets live in
`~/.local/state/claude-relais`.

```sh
claude-relais dashboard --open
claude-relais store backup ~/relais.sqlite --profile local
```

[What stays on your computer](https://moukrea.github.io/ClaudeRelais/en/#local)

### Without you, in autonomous mode

Launched tickets start by themselves, in order, even when no conversation is open.

```sh
claude-relais setup --dedicated --accept
claude-relais init --check 'npm test' --auto-start --day-budget 20 --budget 6
claude-relais verify
claude-relais service install
loginctl enable-linger    # keeps the service running after you log out
```

> Turn this list into tickets and launch them.

Each delivery waits for your approval, unless the project lets its tests approve:
`claude-relais admin update-project shop --approval checks`. A ticket nobody launched never starts, and
nothing starts once the daily budget is taken. `claude-relais status --plan` shows what waits, and for what.

`--dedicated` lets **every** Relais session on this computer act without asking for permission. Keep it for
a machine or an account set aside for this. `claude-relais setup --standard` goes back.

[Set it up step by step](https://moukrea.github.io/ClaudeRelais/en/#auto) · [Every rule](docs/guide.md#6-let-a-project-run-on-its-own)

### On several computers, with Cloudflare

One person deploys the service, once, on their Cloudflare account. The free plan covers the services it
uses, within daily limits.

```sh
git clone https://github.com/moukrea/ClaudeRelais.git && cd ClaudeRelais
npm ci --include=dev
npx wrangler login
npm run deploy
```

The script then shows the command that connects your computer. The service holds the tickets, answers and
accounts. The code stays on the computers and with your Git host.

[Deploy step by step](https://moukrea.github.io/ClaudeRelais/en/#cloud) · [Operations and limits](docs/cloudflare.md)

### With other people

Everyone signs in from their own computer and links their own clone.

```sh
claude-relais admin invite lea --profile team              # prints a code valid for 15 minutes
claude-relais admin grant lea shop member --profile team   # or reader, or manager
claude-relais login URL --profile team                     # on Lea’s computer
```

Assign a ticket to someone, or offer a whole list to everyone: the first free computer takes the next one.
A code request opened by Relais is merged by a person on GitHub or GitLab.

[Invite and set roles](https://moukrea.github.io/ClaudeRelais/en/#access) · [Share a list](https://moukrea.github.io/ClaudeRelais/en/#team)

## What you can say

Once a project is linked, the only command you need is **`claude-relais`**.

| You can say                                                 | What Relais does                                    |
| ----------------------------------------------------------- | --------------------------------------------------- |
| “Pick up the cart topic from the handoff note and tickets.” | Retrieves the context saved for this folder         |
| “Draft the price fix. Don’t start it yet.” Then “Start it.” | Keeps the same ticket and runs its checks           |
| “Do this in the background: …”                              | Hands the ticket to a separate agent                |
| “Show me what needs a decision. Open the dashboard.”        | Finds pending items and opens the private dashboard |
| “Fix the API, then the shop. Test them together.”           | Proposes an ordered plan and its total budget       |
| “Offer these three tickets to everyone and launch them.”    | Starts each one in its turn, on a free computer     |
| “What is in the queue?”                                     | Lists what runs, what waits and for what            |
| “Show my usage by role over the past week.”                 | Separates conversation, implementation and review   |
| “Invite lea as a reader on shop.”                           | Previews access and asks for a named confirmation   |

[Daily use](https://moukrea.github.io/ClaudeRelais/en/#chat) · [Optional commands](https://moukrea.github.io/ClaudeRelais/en/#commands)

## Questions

- **When should I ask for a separate agent?** When you want to go on talking, or a second opinion. For
  related changes, keep the same conversation: it already knows the code and costs less.
- **What does the budget cover?** The work of separate agents and reviews. What the conversation does counts
  as its own usage. A request in progress can go slightly over.
- **How do I measure my usage?** Run `claude-relais usage --relais --days 7`. It calls no model.
- **How do I change the language or theme?** They follow the system. Use `--lang fr` or `--lang en` in the
  terminal and the selectors on the web.
- **A check fails.** Ask Relais to check the project settings and baseline. [Local dependencies](docs/guide.md#read-only-local-dependencies)
  can be mounted read-only. [Troubleshooting](https://moukrea.github.io/ClaudeRelais/en/#help).

[Technical guide](docs/guide.md) · [HTTP API](docs/api.md) · [Cloudflare operations](docs/cloudflare.md) ·
[Design decisions](docs/proposal.md) · [Development and tests](docs/development.md) ·
[Font licences](docs/licenses) · [MIT licence](LICENSE)
