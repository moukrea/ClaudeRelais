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
Open `claude-relais` in a Git project and describe the result. A ticket keeps the request,
test results and exact commit. Your current checkout can still hold unfinished work.

- **Following a change?** Keep working in the same conversation. It edits an isolated copy
  and can reuse what it already read. [Watch a failed check get fixed](https://moukrea.github.io/ClaudeRelais/en/#in-chat).
- **Leaving a job running?** Ask for background work. A separate Claude Code session runs
  in Jaunt or tmux. If it needs a decision, the Questions window lets you reply and resume.
- **Leaving a whole list running?** Launch several tickets and step away. Each one starts in its turn,
  after those it depends on and never beside another that changes the same files. In a team, the first
  free device takes a ticket offered to everyone. [Let a list run](docs/guide.md#let-a-project-run-on-its-own).
- **Changing two projects?** Link the tickets and check the delivered commits together.
  [Follow the API and shop](https://moukrea.github.io/ClaudeRelais/en/#cross-project).

The dashboard shows progress, decisions and usage. Start locally with SQLite or share tickets
across devices and team members. You can leave the route to Relais. It keeps the model and effort
you chose in Claude Code.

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
The conversation keeps your model and effort from Claude Code, and agents start with the same.

```mermaid
flowchart TD
    T["Ticket in an isolated Git worktree"] --> C["Same conversation"]
    T --> A["Background session"]
    C --> V{"Project checks pass?"}
    A --> V
    V -->|No| F["Return the failure to the same ticket"]
    F --> V
    V -->|Yes| R["Review the diff, commit and target"]
    R -->|Approve| B["Local integration branch"]
```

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
| “Offer these three tickets to everyone and launch them.”    | Starts each one in its turn, on a free device       |
| “Show my usage by role over the past week.”                 | Separates conversation, implementation and review   |
| “Invite lea as a reader on shop.”                           | Previews access and asks for a named confirmation   |

[Daily use](https://moukrea.github.io/ClaudeRelais/en/#chat) · [Collaborate](https://moukrea.github.io/ClaudeRelais/en/#team) · [Optional commands](https://moukrea.github.io/ClaudeRelais/en/#commands)

Direct tools can edit your checkout. The ticket budget covers delegated execution and review.
Conversation usage, including work done here, and requested consultations count separately.
A request in progress can exceed the remaining budget. [Review the controls](https://moukrea.github.io/ClaudeRelais/en/#review).

## What eight tickets cost

On the same tool library project, at high effort, the saving depends on the model. Both sides completed all eight tickets in every trial.

- **Opus 5.6: 16.5% less with Relais 0.22.7.** $3.76 on average, against $4.50 with Claude Code alone, across four trials. Some prices overlap, but a statistical test against our six runs without Relais makes chance unlikely (Mann-Whitney, under 5%). Those six runs cost $3.92 to $5.13, $4.44 on average. Against that average, the difference is −15.2%.
- **Opus 5.5: 34.2% less with Relais 0.22.4**, across two trials. This model often sends its files one at a time, and each one reads the whole conversation again. A ticket asks it to send everything together. Opus 5.6 does so by itself.

| Eight tickets     | Model        | Trials | Claude Code alone | With Relais |    Cost with Relais |
| ----------------- | ------------ | -----: | ----------------: | ----------: | ------------------: |
| **Relais 0.22.7** | **Opus 5.6** |  **4** |         **$4.50** |   **$3.76** |      **16.5% less** |
| Relais 0.22.6     | Opus 5.6     |      2 |             $4.30 |       $4.32 | no clear difference |
| Relais 0.22.4     | Opus 5.5     |      2 |             $9.04 |       $5.95 |          34.2% less |
| Relais 0.22.2     | Opus 5.5     |      1 |             $8.97 |       $7.62 |          15.1% less |
| Relais 0.20.0     | Opus 5.5     |      1 |             $9.82 |       $6.18 |          37.1% less |
| Relais 0.18.3     | Opus 5.5     |      1 |             $9.90 |       $7.78 |          21.4% less |
| Relais 0.18.1     | Opus 5.5     |      1 |             $8.93 |       $8.32 | no clear difference |
| Relais 0.15.1     | Opus 5.5     |      2 |             $9.52 |       $8.36 |          12.2% less |

Cost varies a lot from one run to the next, even without Relais. With Opus 5.6, the eight tickets take 21 to 25 requests, against 23 to 32 without Relais. With Opus 5.5 and Relais 0.22.4 they took 63 and 55, against 95 and 85. Across the last eight trials with Opus 5.5 the saving is 21.7%. Amounts are API equivalents at session close, including chat approvals. These trials did not measure the form or automatic chat turns.

[See all eight tickets](https://moukrea.github.io/ClaudeRelais/en/#measured-cost) · [Method and archives](docs/benchmarks/README.md) · [Browse the scenarios](bench/README.md)

## What about other ways of working?

The same messages, sent on both sides with Opus 5.6 at high effort. No step failed.

| Use                            | Claude Code alone | With Relais |    Cost with Relais |
| ------------------------------ | ----------------: | ----------: | ------------------: |
| Short requests and questions   |             $1.47 |       $1.17 |            21% less |
| Work in parallel               |             $2.99 |       $2.47 | no clear difference |
| Thirteen pieces in one message |             $3.46 |       $3.24 | no clear difference |
| Conversation already heavy     |             $6.42 |       $6.19 | no clear difference |
| Long conversation              |             $9.20 |       $7.66 |            17% less |

One or two runs per side give an order of magnitude, not a proof. “No clear difference” means that the prices of both sides overlap, or that a single run per side shows a gap under 15%. On short requests, more than half of the saving comes from the replies suggested in grey, which Relais turns off. [Every model and effort](docs/benchmarks/README.md#other-ways-of-working)

## Work together

Start with local SQLite. To see the same tickets on several computers, deploy a
[Cloudflare Worker with D1 and a Durable Object](https://moukrea.github.io/ClaudeRelais/en/#cloud) with Wrangler.
[Invite members, grant project roles or remove access](https://moukrea.github.io/ClaudeRelais/en/#access).
Browsers sign in with a single-use code valid for five minutes. Each device keeps its own
clone, settings and Claude conversations.

## Questions

- **When does a ticket help?** For related changes, keep the same conversation. For a small exact edit,
  Relais can check a replacement directly. A background session buys independence and can cost more.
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
