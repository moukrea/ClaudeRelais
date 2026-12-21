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

Claude Relais adds **tickets, checks and notifications to Claude Code**.
Run **`claude-relais`** in a project or workspace. It opens an interactive Claude Code
session where you can work across projects. Describe what you need in chat.
Relais gives each agent a focused ticket without forwarding the whole conversation.

- **Small fixes** can reuse an edit from chat. When a fix needs tools, an agent picks up
  the same ticket with the remaining budget.
- **Agents** run in their own Claude Code terminals in Jaunt or tmux.
  A **Questions** window opens when an agent needs you. Waiting costs no tokens.
- **Linked projects** exchange a short contract or a request. Run a joint check against
  the delivered commits. [Watch two projects work together](https://moukrea.github.io/ClaudeRelais/en/#cross-project).
- **Independent work** runs in a separate Git worktree. The ticket keeps the diff, test
  results and exact commit together.
- **One dashboard** shows tickets and measured usage, and takes your answers and approvals.
  Run it locally or share it across devices with project roles.

<p align="center">
  <a href="README.fr.md">Français</a> · <a href="https://moukrea.github.io/ClaudeRelais/en/">Illustrated guide</a> · <a href="https://moukrea.github.io/ClaudeRelais/en/#demo">Animated walkthrough</a> · <a href="#install">Install</a> · <a href="#your-first-ticket">First ticket</a>
</p>

## Install

The [Linux x86_64 release](https://github.com/moukrea/ClaudeRelais/releases/latest) is a Rust binary
with SQLite and the local dashboard built in. Install Git, curl, Bubblewrap (`bwrap`) with user namespaces
and tmux for sessions outside Jaunt. Sign in to [Claude Code](https://code.claude.com/docs/en/setup).
The installer checks the release checksum. [Build from source](docs/development.md) on other Linux architectures.

```sh
curl -fsSL https://github.com/moukrea/ClaudeRelais/releases/latest/download/install.sh | bash
```

The same command updates Claude Relais. It installs for your user only, in `~/.local/bin`, and leaves
your Claude configuration alone. Then run `claude-relais doctor`. If the command is not found, add
`~/.local/bin` to your `PATH`.

The release also brings `claude-relais-app`: the dashboard in its own window, for the local store or
a team server. It joins your applications menu when WebKitGTK 4.1 is installed (`libwebkit2gtk-4.1-0`
on Debian and Ubuntu). The window looks for a new version every hour and installs it from its update
button. From a terminal, `claude-relais update` compares your build with the newest release and
`claude-relais update --apply` installs it.

Permissions stay standard. Only opt in to the bypass on a dedicated computer you trust, with
`claude-relais setup --dedicated`. This adds `--dangerously-skip-permissions` to **every** Relais
session on that computer, including direct chats and reviews. Ordinary `claude` keeps its own
settings. Run `claude-relais setup --standard` to turn the bypass off.

## First steps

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

For a change you follow here, the conversation can edit a separate Git worktree itself.
Relais runs the checks, hands back any failure for correction and prepares the commit for review.
Ask for background work to start a separate session, or for a draft to save an idea.
You can leave the model and effort to Relais.

**If the agent needs a decision**, the Questions window opens on your desktop. Choose an option or
write your answer. **Reply and resume** wakes the right job on its original device. Without a desktop
the question and choices appear in your terminal. You can also answer in chat.
[Follow a question](https://moukrea.github.io/ClaudeRelais/en/#questions).

**In Jaunt**, run `claude-relais` in a fresh shell. Open the rich view as you would for
`claude`. When Jaunt has rich view enabled, the orchestrator and each running agent
use their own Claude Code tab.

**To talk to a running agent**, switch to its Jaunt tab or say “Open the agent terminal.”
In standard mode, approve tool requests there. Jaunt controls tab creation separately.

**Read the diff, checks and target.** For a low-risk local change, a terminal form can show a one-line fix
or point to the full review in your browser. The default **No** leaves the ticket pending.
Choose **Yes** and accept to integrate the displayed commit into `relais/shop/integration`.
In chat, answer the single proposal in your next message within one hour.
Sensitive plans and publications have separate rules. [Review and delivery](docs/guide.md#5-answer-review-and-deliver).

[Follow a fix from your message to delivery](https://moukrea.github.io/ClaudeRelais/en/#start) · [Watch the other walkthroughs](https://moukrea.github.io/ClaudeRelais/en/#demo) · [Follow two linked projects](https://moukrea.github.io/ClaudeRelais/en/#cross-project)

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

Direct tools can edit your checkout. Work on tickets uses the project budget in API-equivalent
dollars. Chat and requested consultations are separate. Relais checks reported usage during a session.
A request in progress can exceed the remaining budget. [Review the controls](https://moukrea.github.io/ClaudeRelais/en/#review).

## Work together

Start with local SQLite. To see the same tickets on several computers, deploy a
[Cloudflare Worker with D1 and a Durable Object](https://moukrea.github.io/ClaudeRelais/en/#cloud) with Wrangler.
[Invite members, grant project roles or remove access](https://moukrea.github.io/ClaudeRelais/en/#access).
Browsers sign in with a single-use code valid for five minutes. Each device keeps its own
clone, settings and Claude conversations.

## Questions

- **How much can I save?** In [three paired trials on version 0.1](docs/benchmarks/README.md),
  the same small fix used **35.5% fewer tokens** and **15.1% less API-equivalent cost** in paired
  medians, including chat and compact approval. Extra conversation can reverse the gain. These trials
  predate interactive agents. Measure your projects separately.
- **How do I measure it?** Ask Relais to compare local sessions and ticket usage. [Explore the numbers](https://moukrea.github.io/ClaudeRelais/en/#savings).
- **How do I change the language or theme?** By default the system decides. The fallbacks
  are English and dark. Use `--lang fr` or `--lang en` in the CLI and the selectors on the web.
- **A check failed.** Ask Relais to check the project settings and baseline. [Local dependencies](docs/guide.md#read-only-local-dependencies)
  can be mounted read-only. [Troubleshooting](https://moukrea.github.io/ClaudeRelais/en/#help).
- **How do I update or uninstall?** Finish active jobs, then run the install command again: it keeps
  your permission choice. To remove the command link while keeping your profiles, databases and
  worktrees, add `-s -- --uninstall` after `bash`.

[Technical guide](docs/guide.md) · [HTTP API](docs/api.md) · [Cloudflare operations](docs/cloudflare.md) ·
[Design decisions](docs/proposal.md) · [Development and tests](docs/development.md) ·
[Font licences](docs/licenses) · [MIT licence](LICENSE)
