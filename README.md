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

Claude Relais lets you **work across projects from one Claude Code conversation**.
Run **`claude-relais`** in a project or its workspace and describe what you need.
Relais gives each agent a focused ticket without forwarding the whole conversation.

- **Small fixes** can reuse an edit from chat. When a fix needs tools, an agent picks up
  the same ticket with the remaining budget.
- **Agent questions** trigger a desktop or terminal alert. A counter stays in view.
  The agent stops and the orchestrator uses no tokens to wait.
- **Linked projects** exchange a short contract or a request. Run a joint check against
  the delivered commits. [Try the two-project demo](https://moukrea.github.io/ClaudeRelais/en/#cross-project).
- **Independent work** runs in a separate Git worktree. The ticket keeps the diff, test
  results and exact commit together.
- **One read-only dashboard** shows tickets and measured usage. Run it locally or share
  it across devices with project roles.

<p align="center">
  <a href="README.fr.md">Français</a> · <a href="https://moukrea.github.io/ClaudeRelais/en/">Illustrated guide</a> · <a href="https://moukrea.github.io/ClaudeRelais/en/#demo">Interactive demo</a> · <a href="#install">Install</a> · <a href="#first-steps">First steps</a>
</p>

## Install

On **Linux** you need Git, Node.js 22.19 or later, npm and Bubblewrap (`bwrap`) with user namespaces.
Install and sign in to [Claude Code](https://code.claude.com/docs/en/setup) for real conversations.

```sh
git clone https://github.com/moukrea/ClaudeRelais.git
cd ClaudeRelais
./install.sh
export PATH="$HOME/.local/bin:$PATH"
claude-relais doctor
```

Press **Enter** for standard permissions on a new installation. Only opt in on a dedicated
computer you trust. This adds `--dangerously-skip-permissions` to **every** Relais session on
that computer, including direct chats and reviews. Ordinary `claude` keeps its own settings.
Run `claude-relais setup --standard` to turn the bypass off.

## First steps

**Try it without spending Claude quota.** Run `claude-relais demo --lang en --open`, select
**Inbox** and open **Check the unsubscribe link**. Stop the demo with Ctrl+C. Run `claude-relais lab`
to reproduce a bug, verify its fix and integrate the exact commit in a temporary Git repository.

**Link once, from chat.** In a trusted clone with a commit on your preferred base branch, run

```sh
claude-relais
```

> Set up this project as shop. Run node --test for checks and regression. Limit each ticket to $2.

Review the folder, profile, branch, commands and budget. Reply **Confirm this folder**. Then ask
“Verify the project before making changes.” Use checks that work offline in a fresh checkout.
To link several repositories, start in their parent and name the folders you want.
[Set up a workspace or join a team](https://moukrea.github.io/ClaudeRelais/en/#space).

## Your first ticket

Continue in the same conversation. On another day just run `claude-relais` again.

> Fix src/price.js so a zero price stays zero and a missing price returns null.
> Run the existing tests without changing them.

The orchestrator can create the ticket, run it and show the result. No launch flag or special
prefix is needed. Ask for a draft if you only want a plan on file. A question alone stays in chat.

**If the agent needs a decision**, the alert reaches you without another message.
Ask “What needs my input?” and reply to the question in chat. Your next message on that topic
also gets a short update. The read-only **Inbox** refreshes while you have it open.
[See how questions reach you](https://moukrea.github.io/ClaudeRelais/en/#questions).

**Read the diff, checks and target.** For a one-line fix you may see **Integrate commit** in the terminal.
Select **Yes** and accept, or leave it pending. In chat, reply **yes** to the individual delivery
to integrate the shown commit into `relais/shop/integration`. A sensitive plan has its own approval.
For a large change, ask Relais to open the full local review. You decide when to merge into `main`.
[Try the fix and choose the missing price label](https://moukrea.github.io/ClaudeRelais/en/#demo).

| Where you start                    | What `claude-relais` opens                                     |
| ---------------------------------- | -------------------------------------------------------------- |
| `~/Code/Studio`                    | The workspace orchestrator for accessible projects linked here |
| `~/Code/Studio/shop` or `shop/src` | The shop orchestrator and its topics                           |

If some folders use a shared server, ask **“Remember this profile for this folder.”** Review the destination and reply **Confirm this profile**. [Switch by folder](https://moukrea.github.io/ClaudeRelais/en/#storage).

Once setup is complete, the only command you need is **`claude-relais`**. Keep talking to it.

| You can say                                                 | What Relais does                                    |
| ----------------------------------------------------------- | --------------------------------------------------- |
| “Pick up the cart topic from the handoff note and tickets.” | Retrieves the context saved for this folder         |
| “Draft the price fix. Don’t start it yet.” Then “Start it.” | Keeps the same ticket and runs its checks           |
| “Show me what needs a decision. Open the dashboard.”        | Finds pending items and opens the private dashboard |
| “Link the API change to the client work.”                   | Records dependencies across your workspace          |
| “Ask the API team to return prices in cents.”               | Previews a request for a project manager to triage  |
| “Fix the API, then the shop. Test them together.”           | Proposes an ordered plan and its total budget       |
| “Show my usage by role over the past week.”                 | Separates conversation, implementation and review   |
| “Invite lea as a reader on shop.”                           | Previews access and asks for a named confirmation   |

[Daily use](https://moukrea.github.io/ClaudeRelais/en/#chat) · [Collaborate](https://moukrea.github.io/ClaudeRelais/en/#team) · [Optional commands](https://moukrea.github.io/ClaudeRelais/en/#commands)

Direct tools can edit your current checkout. A requested job can spend the project budget.
Budgets use API-equivalent US dollars, exclude your conversation and can overshoot on the last
response. [Review the controls](https://moukrea.github.io/ClaudeRelais/en/#review).

## Work together

Start with local SQLite. To see the same tickets on several computers, deploy a
[Cloudflare Worker and D1](https://moukrea.github.io/ClaudeRelais/en/#cloud) with Wrangler.
[Invite members, grant project roles or remove access](https://moukrea.github.io/ClaudeRelais/en/#access).
Browsers sign in with a single-use code valid for five minutes. Each device keeps its own
clone, settings and Claude conversations.

## Questions

- **How much can I save?** In [three paired trials of one synthetic fix](docs/benchmarks/README.md),
  Relais used **35.5% fewer tokens** and **15.1% less API-equivalent cost** in paired medians
  against Claude Code alone, including chat and the compact approval. Both produced identical code.
  Extra chat turns can reverse that saving. Your projects, cache and subscription will differ.
- **How do I measure it?** Ask Relais to compare local sessions and ticket usage. [Explore the numbers](https://moukrea.github.io/ClaudeRelais/en/#savings).
- **How do I change the language or theme?** By default the system decides. The fallbacks
  are English and dark. Use `--lang fr` or `--lang en` in the CLI and the selectors on the web.
- **A check failed.** Ask Relais to check the project settings and baseline. [Local dependencies](docs/guide.md#read-only-local-dependencies)
  can be mounted read-only. [Troubleshooting](https://moukrea.github.io/ClaudeRelais/en/#help).
- **How do I update or uninstall?** Finish active jobs. In the installation directory, run
  `git pull --ff-only` then `npm ci --include=dev`. To remove the command link while keeping your
  profiles, databases and worktrees, run `./install.sh --uninstall`.

[Technical guide](docs/guide.md) · [Cloudflare operations](docs/cloudflare.md) ·
[Design decisions](docs/proposal.md) · [Development and tests](docs/development.md) ·
[Font licences](docs/licenses) · [MIT licence](LICENSE)
