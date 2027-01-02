# Using Claude Relais

[Français](guide.fr.md) · [Illustrated guide](https://moukrea.github.io/ClaudeRelais/en/) · [Install](../README.md#install) · [First ticket](../README.md#your-first-ticket) · [Teams](cloudflare.md) · [Design](proposal.md) · [Benchmarks](benchmarks/README.md)

## 1. Open your project

[Install Relais on Linux](../README.md#install) and sign in to Claude Code. Open a trusted repository on your preferred base branch with at least one commit. Run

```sh
claude-relais
```

The command opens an interactive Claude Code session. Relais adds tickets, checks and notifications. You can set up the project directly in chat.

> Set up this project as shop. Suggest the checks to run and limit each ticket to $2.

Review the folder, branch, checks and budget before confirming. When `node_modules` or `vendor` is installed there with its lock file, the checks can use it, and the preview says so. It also warns when the program of a check is out of their reach. For several repositories, start in the [parent folder](#link-multiple-repositories). For a shared project, sign in to your [team store](cloudflare.md) first.

Relais recognises the project or workspace from the current folder on each launch. Ask “Open the dashboard.” Choose your workspace under **Projects**. **Inbox** groups decisions by topic. **Usage** compares execution paths and resumptions.

[Projects](screenshots/projects.png) · [Usage](screenshots/usage.png) · [Tickets](https://moukrea.github.io/ClaudeRelais/en/#tickets)

The terminal and the dashboard follow your system language, or use English if they do not have it. `claude-relais --lang fr`, or `RELAIS_LANG=fr`, chooses another one. The theme follows the system too, or stays dark. Open the settings to change the language, the theme or the accent colour, among eight.

### Use it on one machine only

This is how Relais starts. You need no Relais account and no server, only Claude Code signed in. The first command creates a profile named `local`, and you are its administrator.

**What is kept, and where.** Everything is in `~/.local/state/claude-relais`, which only your account on this computer can read. Set `RELAIS_HOME` to choose another folder. Your tickets and settings are in its `profiles/local/` folder.

| File or folder                    | What it holds                                           |
| --------------------------------- | ------------------------------------------------------- |
| `store.sqlite`                    | Your tickets, their history, the answers and the images |
| `recipes/` and `defaults.json`    | Your settings: checks, budgets, delivery                |
| `projects.json` and `spaces.json` | Where your clones and your workspaces are               |
| `topics/`                         | The notes of your conversations                         |
| `jobs/` and `trees/`              | The logs and the worktrees of your tickets              |
| `profile.json`                    | The key that opens this store                           |

**What leaves the machine.** Relais sends your tickets nowhere. Three things use the network:

- Claude Code, for its own requests.
- Your Git host, if you choose `--delivery github` or `gitlab`, or a `--merge` other than `person`.
- GitHub, to look for a new version of Relais. This happens when you run `claude-relais update`, and every hour while `claude-relais-app` is open. You can turn “Look for updates” off in the settings of that window.

**The dashboard opens on this computer only.** Ask “Open the dashboard”, or run `claude-relais dashboard --open`. The command also prints the address, `http://127.0.0.1:8788`, and a single-use code for signing in. It runs until you press Ctrl+C. The same page is refused under the name `localhost`, and a phone or another computer cannot reach it. `--port 9000` chooses another port.

**Back up.** Relais may keep running meanwhile.

```sh
claude-relais store backup ./relais.sqlite --profile local
```

The copy holds your tickets and their history. It does not hold the settings, the notes, the worktrees or your Git branches. Relais checks the copy and never overwrites a file that exists. Keep it private: your tickets are readable in it.

**Restore, or move to another computer**

1. Finish the tickets in progress, or give them back with `claude-relais release ID`. Their unfinished work is not in the copy.
2. On the other computer, before any `claude-relais` command, put the copy in place as `~/.local/state/claude-relais/profiles/local/store.sqlite`.
3. In each clone, link the project again with its settings: `claude-relais init --project shop --check 'npm test'`.
4. Look at the result with `claude-relais status --global --all`.

If Relais has already run on that computer, the copy replaces the tickets that are there. Before step 2, remove `profile.json` and every file whose name starts with `store.sqlite` from that folder. Otherwise, each command answers “Session expired or revoked”.

To keep the settings and the notes as well, stop Relais and copy the whole `profiles/local` folder instead. If the clones are not in the same place on the other computer, link them again as below.

**You moved a clone?** Run `claude-relais init` in its new folder. Relais recognizes it by its tickets, even under another name. They go on in the same worktrees and sessions, and the notes and the [pinned profile](#link-multiple-repositories) follow.

- Relais only waits for tickets that are at work. Let them end, or stop them with `claude-relais stop ID`.
- Name the project if none of its tickets has started, if the clone is new, or if the folder is a linked worktree (`git worktree add`): `claude-relais init --project shop`.
- Relais cannot tell a clone from its copy. If you made one, link the original before the copy. If some of the work is missing from a clone, `init` asks which project it has.
- A new clone does not have the unfinished work of the old one. Link the old one, or give its tickets back first with `claude-relais release ID`.
- Past conversations stay with the former folder, as in Claude Code. If a setting names that folder, `init` tells you in which file.

For a workspace folder, run `claude-relais init --space Studio` at its new place.

**Later, a second computer or other people?** You need a [shared store](cloudflare.md). Your local tickets can be [copied there](cloudflare.md#4-link-clones-and-copy-local-tickets).

## 2. Daily use

- [A fix, from your message to delivery](https://moukrea.github.io/ClaudeRelais/en/#start) shows the whole way in one conversation. [When a test fails](https://moukrea.github.io/ClaudeRelais/en/#in-chat) follows a failed check through its correction and your approval.
- [The other walkthroughs](https://moukrea.github.io/ClaudeRelais/en/#demo) show [a typo](https://moukrea.github.io/ClaudeRelais/en/#express), [a sensitive file with a second review](https://moukrea.github.io/ClaudeRelais/en/#protected), [an agent’s question](https://moukrea.github.io/ClaudeRelais/en/#remote-reply), [an approval from the dashboard](https://moukrea.github.io/ClaudeRelais/en/#review), [a ticket without code](https://moukrea.github.io/ClaudeRelais/en/#report-ticket), [two linked projects](https://moukrea.github.io/ClaudeRelais/en/#cross-project), [a list that goes on without you](https://moukrea.github.io/ClaudeRelais/en/#auto), [a ticket for a colleague](https://moukrea.github.io/ClaudeRelais/en/#team) and [one list for a team](https://moukrea.github.io/ClaudeRelais/en/#list).
- [Compare costs](https://moukrea.github.io/ClaudeRelais/en/#savings) shows each use with and without Relais. [The benchmarks](benchmarks/README.md) say how it was measured.

A walkthrough plays once by itself and waits while the pointer rests on it. **Next** and **Previous**, the marks between them or ← and → move one step at a time. It does not start by itself if your system asks for less motion. Without JavaScript, the steps read as a list. You can also [compare two checkouts](https://moukrea.github.io/ClaudeRelais/en/#checkout), [see where a question reaches you](https://moukrea.github.io/ClaudeRelais/en/#question-routes) and [set up the joint check](https://moukrea.github.io/ClaudeRelais/en/#joint-check).

From the workspace

```sh
cd ~/Code/Studio
claude-relais
```

> Which projects need a decision from me? Don’t start anything.

From a project or a subdirectory

```sh
cd ~/Code/Studio/shop/src
claude-relais
```

> Fix src/price.js so a zero price stays zero and a missing price returns null. Run the existing tests without changing them.

**A change you ask for in chat is made by that same conversation**, in a separate copy of the project. It then shows you the change, its checks and its commit, and you approve it. No other agent starts. [See how it works](#a-change-you-follow-in-the-conversation).

Another Claude session does the work in three cases:

- you ask to leave it running in the background, or for another model
- you [launch tickets](#multiple-tickets)
- the project [runs on its own](#6-let-a-project-run-on-its-own)

That session has the budget of its ticket. The conversation costs extra.

**You decide when work starts.** Relais tells a question, a draft and a request for work apart. It starts nothing when your message says not to, and nothing at all from a conversation opened with `--no-delegate`. One message starts one piece of work, while its reply runs or within 15 minutes. The others stay drafts, or join the list if the project starts its tickets alone. For independent projects, Relais can propose two or three jobs side by side. You confirm their combined budget.

**You need no ticket number.** A plain “yes, go ahead” starts what the previous reply proposed, if its draft has not changed since. So do “Yes, I confirm” and, for three tickets, “Yes to all three”. An answer that settles nothing starts nothing, and Claude says why. After thanks alone, a “yes” is still enough. If you want only a part of it, Claude proposes that part first. Say “Start it” for a draft you have just seen, or name its subject: “Find the price fix and resume it.”

Ask Relais directly about work, usage or the dashboard. For example, “Save a handoff note for the cart” followed in a new conversation by “Pick up the cart from the note and tickets.” To ask a previous implementer a question, Relais proposes a separate consultation with its own budget.

### Optional terminal controls

| I want to…                                                   | Command                         |
| ------------------------------------------------------------ | ------------------------------- |
| Check the location, profile and roles for free               | `claude-relais where`           |
| Start in this workspace or project                           | `claude-relais`                 |
| Resume the most recent topic here                            | `claude-relais -c`              |
| Name a conversation                                          | `claude-relais --name search`   |
| Discuss and draft without launching through the ticket tools | `claude-relais --no-delegate`   |
| Omit the Relais ticket tools and plugin                      | `claude-relais --direct`        |
| Keep my usual integrations                                   | `claude-relais --full --chrome` |
| Save prompt text in the local journal                        | `claude-relais --journal`       |
| Read Relais in another language                              | `claude-relais --lang fr`       |
| Open the illustrated guide                                   | `claude-relais guide --open`    |

The default mode loads the Relais plugin, ticket tools and explicitly configured MCP servers. It limits user plugins that can be disabled to the configured keep list. The local journal normally records prompt hashes and metadata. Your last message is kept on this device until the next one, so that a correction reaches the agent word for word. So is a reply that proposes work. A local ticket opened by the conversation keeps the words that asked for it. Claude Code manages its own transcripts independently.

**Direct tools can change the current checkout**, including with `--no-delegate`. When the conversation starts to edit the files of a project there without a ticket, Relais reminds it once per message to open one. It can repeat the edit when that is what you asked for. Only a ticket has a separate worktree and delivery checks. On a dedicated device that opted in, every Relais session uses `--dangerously-skip-permissions`. Run `claude-relais setup --standard` to restore standard permissions for future sessions on this device. Test command isolation has its own setting.

### What an agent can do

An agent that implements, reviews, plans or answers a consultation is an ordinary Claude Code session opened in the ticket worktree. It has the shell, skills, the project’s rules (`CLAUDE.md`, `AGENTS.md`, `.claude/`) and the repository memory. It loads the same plugins and MCP servers as the orchestrator: those of `--plugins` and `--mcp`. Relais gives it the ticket and the working folder. It does not replace the Claude Code harness.

A new session first pays for the description of its tools, so it starts without those a ticket has no use for: `Artifact`, `AskUserQuestion`, `ListAgents`, `ReportFindings`, `ScheduleWakeup` and `Workflow`. `Artifact` alone is a large part of that description. A ticket that mentions an artifact gets that tool back. `--tools Artifact` keeps it for a whole project, `--tools '*'` keeps them all. A reviewer gets the reading tools and the shell, without skills.

| Setting                             | Effect                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--agents open`                     | Default. Full session, plugins from `--plugins`, servers from `--mcp`                                                                                                                                                                                                                                                                                                                                           |
| `--agents full`                     | Full session with all your usual plugins and MCP servers, like `claude-relais --full`                                                                                                                                                                                                                                                                                                                           |
| `--agents sealed`                   | Read and edit tools only, without shell, project rules or settings. Writes are limited to the declared scope                                                                                                                                                                                                                                                                                                    |
| `--plugins '*'`                     | Keep every plugin, for the orchestrator and for agents                                                                                                                                                                                                                                                                                                                                                          |
| `--model`, `--effort`               | Model and effort of the ticket agents. Without them, agents take those of the conversation that asked, or your Claude Code settings. The conversation itself always keeps your own choice: `/model`, `/effort`, or flags at launch. In chat, the orchestrator gives each ticket the effort it needs, and the model you name. By hand: `ticket … --model opus --effort high`, or `edit ID --model ''` to drop it |
| `--review-model`, `--review-effort` | Model and effort of the review alone, whatever the ticket names. Without its own, a review never gets less effort than the project asks                                                                                                                                                                                                                                                                         |
| `--instructions FILE`               | Instructions handed to every ticket agent, 24,000 characters at most. `--instructions ''` removes them                                                                                                                                                                                                                                                                                                          |

Set these with `tune` for the profile or `init` for one repository.

A worktree lives under the state of Relais, outside your folders. A `CLAUDE.md` kept in a folder above the repository is therefore not read there. Name that file with `--instructions`: each agent receives its text with its role, and the file is read again at every session. A file that is missing or too long stops the launch before the ticket is taken.

Four guards remain in open mode because they hold the ticket contract:

- delivery belongs to Relais: `git push`, creating and merging a request are refused to the agent
- work happens in the ticket worktree: an edit of the main checkout is refused
- a review, plan or consultation role does not change the worktree
- a test frozen by the red step, or every test when the ticket says so, stays untouched

These refusals remind the agent. They are not a sandbox: an open session has a shell. The runner then rechecks what matters on the exact commit: frozen tests and sensitive files. The scope says where the change is expected. On the guided path, a change outside it sends the delivery to review. On a device that is not dedicated, Claude Code asks for its usual permissions in the agent terminal. For a repository never opened in Claude Code, the first session also asks whether you trust the folder: answer once in that terminal.

**What the agent reads.** By default an agent receives the ticket as you would have typed it: the title, the criteria, the expected files, what was said on the ticket, and the closing messages of up to three tickets delivered before it on the same subject. Relais adds a few rules. The agent stays on its branch and does not push. It runs only the tests it needs, because Relais runs the whole suite afterwards. It follows the effect of its change through to the user, waits for its tests and stops its servers. It is also told how to ask you a question and how to close. No plan, no test to write first, no format for the answer, no extra tool. Its last message is the summary of the delivery, and what the next ticket on the subject will read.

**What runs without a model.** Once the session has ended, Relais commits the work, runs the checks and reads a failure before it calls anyone. A test that already failed on the base, or that passes twice when its file is played again alone, is noted on the ticket and stops nothing. Only a new failure goes back to the agent, in the same session. Comparing requires a runner that prints the name of each failed test and ends on its count, as Node, Jest, Vitest, Playwright, pytest, unittest and cargo do.

A suite that stops before that count, killed or stuck, says nothing sure about the work. Relais plays it once more, then plays the files of the failures it printed. With no new failure confirmed, there is no answer yet, and no agent is called.

**A check without an answer** is played again later, without a model. The ticket stays at work meanwhile, and leaves its place on the machine to others.

| What happened                                                    | When it is played again                                          |
| ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| The command ends with the code 75: “not now, ask me again later” | After 5, 10, 20 and 40 minutes, then every hour, for about a day |
| It reached `--timeout`, or was cut with no new failure confirmed | Twice: after 5 minutes, then after 10                            |

Before each new try, Relais takes out of the worktree what the check has left there, except the files that Git ignores: none of it goes into the delivery. When you hand in work that you did by hand, it names those files and leaves them to you.

The code 75 is for a check that lacks something for a while, such as a test database: put `tools/database-is-up || exit 75` at the top of its script. A merge command and a deployment can end with it too. The list says when the next try comes. After the last one, the ticket stops for you with the last line and the path of the log, and `claude-relais recheck ID` plays the checks again. That command does not wait: it says at once that there is still no answer, and so does a conversation. If the service had started the ticket, it then plays the checks again by itself. Otherwise, it is for you to ask again.

**Who reviews.** The launcher decides from the change itself: a second agent reads it when it touches a sensitive path, or when an agent changed more than 400 lines of code. Tests, documentation, lock files and files marked `linguist-generated` do not count, and the reviewer gets only the names of the generated ones, unless they are sensitive. What the conversation wrote itself is shown to you before you approve it, whatever its length: a second reading costs as much as a small ticket, and Claude Code alone makes none. `--review-lines 400` has those changes read as well, and `--review-lines default` goes back. Where the checks approve on their own, nobody would see the change: there the 400 lines apply to all of them, and a sensitive change is read even with `--review never`. A reviewed delivery then waits for your approval, unless the project [lets its checks approve](#who-approves-and-who-merges). When you correct a change made in the conversation and its sensitive files stay as they were, the review they had is kept, with the commit it was given on.

| Setting                    | Effect                                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `--flow plain`             | Default. The ticket as you typed it, as described above                                                                       |
| `--flow guided`            | Adds a plan to approve for a sensitive ticket, quoted files, a check tool and an answer with fields                           |
| `--review auto`            | Default. `always` reviews every change, `never` none, except with `--risk high` or a sensitive one where checks approve alone |
| `--review-lines 400`       | Changed lines of code above which any change is reviewed. Unset, 400 for the work of an agent, and where checks approve alone |
| `--review-turns 15`        | Requests a reviewer may make. Raise it for changes of several thousand lines                                                  |
| `--generated 'src/api/**'` | Paths left out of that count, besides those Git marks as generated                                                            |
| `--agent-ttl 5m`           | Default, and Relais keeps that cache during a long command. `1h` costs more to write                                          |

A ticket with `--proof tests`, or a project with `--agents sealed`, always takes the guided path.

A long ticket, above 9,000 characters, goes through a file the agent reads itself: Claude Code truncates what a hook supplies at 10,000 characters. The six latest entries of the thread are quoted, 500 characters each, and the file that holds the whole thread is named. A session that resumes receives your answer and the notes added since it last read the ticket, nothing else.

On the guided path an answer is read wherever the session wrote it in its last message. A session that ends without it is asked once, in the same conversation. A plan or a review above 1,600 characters, or a summary above 2,000, is cut with a closing note that says so. None of these stops a ticket whose work is done.

### Work in the agent terminal

With Jaunt’s rich view enabled, open it on the orchestrator or a running agent just as you would with `claude`. Start in a fresh Jaunt shell. A session that is already open keeps the version it started with until you close it. No extra option is needed.

Start `claude-relais` directly in a Jaunt terminal. A delegated job opens its own Claude Code tab, labelled with the ticket number and role. A change that the conversation makes itself opens none. When you need the actual agent, switch to its tab while it is running. You can type a correction there. Follow-up turns use the same job budget.

Outside Jaunt, Relais creates interactive sessions on a separate tmux server. Say “Open the agent terminal.” Relais opens a desktop terminal when possible or prints the exact command. `tmux -L claude-relais list-sessions` lists active agents. Detach with **Ctrl+B**, then **D**. Closing an agent terminal interrupts the work. On completion or a blocking question, the agent exits. Answer the ticket in [Questions](#5-answer-review-and-deliver).

**The agents that no conversation opens** can have Jaunt tabs too: those of the [service](#6-let-a-project-run-on-its-own), and those you start by hand outside Jaunt. On the machine where they work, with jaunt 0.48.21 or later, type:

```sh
claude-relais service tabs
```

Jaunt then asks you two things on your devices: whether Claude Relais may link to it, and whether it may open its own tabs. Trust the second one always, or Jaunt asks again for each tab. From then on, each agent opens in a tab named `Relais · title of the ticket · role`, and the tab goes when its work ends. If you close that tab, the agent goes on in the background. Whenever Jaunt gives no tab, because it does not run or has too many of them, the agent opens in tmux as before. Should Jaunt itself stop, its agents go on in tmux from where they were. `service status` says where this stands, and `service tabs off` takes it back.

- **Standard permissions** keep Claude Code tool prompts. A notification and status line point to the tool and terminal. Check the request in the agent’s terminal and accept or deny it there. Silence never grants access.
- **Dedicated mode** adds the local bypass to every Relais session. Jaunt still controls who can open tabs. From a conversation, a refusal pauses the launch. Fix that permission in Jaunt or start a new session from a regular terminal.
- **Backend selection** is automatic. `RELAIS_TERMINAL=tmux` forces tmux. `RELAIS_TERMINAL=jaunt` requires an active Jaunt conversation. Keep tmux available if you want to resume after closing the original Jaunt session, and for the times when Jaunt gives no tab.

### What the budget controls

Every role runs interactively. Claude Code’s [CLI reference](https://code.claude.com/docs/en/cli-reference) limits its built-in request and dollar caps to print mode. Relais uses local transcript events and reported cumulative cost. It counts only new requests after a resume and stops on a missing final cost. A tool call or response in flight can exceed the threshold. The budget of a ticket is not a hard billing ceiling.

The budget covers what agent sessions do on a ticket. A change that the conversation makes itself counts in the conversation. A read-only consultation that you confirm is separate too. The dollar figures are API equivalents. They do not predict your subscription quota. Inspect `claude-relais runs ID` and `claude-relais usage --relais` if the client stopped unexpectedly.

### Return to a long conversation

```sh
claude-relais topics
claude-relais topics search
claude-relais --name search -c --dry-run
claude-relais topics search --save "UTC approved. See src/date.js. Test the DST boundary next."
claude-relais --name search --fresh
```

Only the last command starts Claude. Use `claude-relais topics search --stdin < note.txt` to avoid recording the text in shell history. Each profile, project or workspace root and topic has its own note. Each save replaces the previous note. Keep it within 3,800 characters and 60 lines. Record decisions, files, ticket IDs and remaining work. Omit secrets.

Resumes are offered under 100,000 tokens or while a warm cache seems likely. Cache availability depends on the provider. For a large cold transcript choose `--fresh` with a note or `--resume-explicit` for full context. `-c --dry-run` shows `hasNote` and `needsChoice`. A missing transcript stops the resume. With a cold context and no note, the prompt offers to keep the whole conversation. `--name search --from-session UUID` selects a specific previous conversation with its full cost. A note or session ID does not move transcripts between devices.

`/clear`, `/resume` and `/branch` open another session in the same window. Relais follows you there: its tools read what you write in that session, and `claude-relais -c` takes that one up next time. A change shown before the switch has to be shown again before you approve it.

## 3. Link a project and define its checks

For guided setup, run `claude-relais` in the checkout or its parent. Ask “Set up the shop and api projects in Studio with a $2 budget per ticket.” You can specify different checks for each project. Review every proposed folder, branch, profile and command. On a shared store, an administrator can create missing projects. Reply **Confirm this folder** within five minutes and ask Relais to verify the baseline. You can start work in the same conversation.

Guided setup uses the Linux sandbox and requires delivery approval. It can select up to twelve immediate child repositories per preview, ignoring linked worktrees and symlinks. It keeps existing check configurations. The terminal controls below also work offline on a local profile. Use them to change a configured recipe or link a custom layout.

Use a trusted repository with at least one commit. Start on its intended base branch. This example assumes a small Node project without external dependencies. Substitute commands that work in a fresh offline checkout.

```sh
claude-relais init --project catalog --name Catalog --space Product \
  --check 'node --test tests/*.test.js' \
  --regression 'node --test' \
  --sensitive 'src/auth,infra,migrations' \
  --budget 2 --timeout 120
claude-relais doctor
claude-relais projects
claude-relais verify
```

`verify` creates a detached copy of the current integration base. It runs preparation and checks without calling a model, deduplicates identical commands, removes the copy and keeps local logs. Fix any red baseline before paying for a run.

A project needs a check before an agent can change it. Without one, only [`report` tickets](#a-larger-change) start.

The lowercase ID identifies the shared project. The path, commands and base branch live on this device. The first `init` records your current branch. Repeating it updates only the supplied settings, e.g. `init --project catalog --base main`. A shared store requires an administrator to create the project. Each member then uses the same `--project` ID in their clone.

### Link multiple repositories

Register a parent folder outside Git. When its repositories use the same commands, preview and apply discovery there.

```sh
cd ~/Code/Studio
claude-relais init --space Studio
claude-relais init --discover
# Check the paths, IDs and commands before applying.
claude-relais init --discover --apply --check 'node --test' --regression 'node --test'
claude-relais where
claude-relais space list
```

Discovery looks at direct children and skips linked Git worktrees. A clone that may be the one of a project that has moved is left out, with its question. For different commands or deeper repositories, run `init` in each clone. New projects inherit the nearest registered workspace. An existing shared project keeps its stored workspaces. An administrator can replace the list with `admin update-project catalog --space Product,Studio`.

The closest root wins. A project conversation follows you into subdirectories. A workspace conversation sees accessible projects in this workspace linked under its folder, excluding nested workspaces. A parent folder that you have not registered still works when the projects directly under it have exactly one workspace in common. Otherwise, register it. Preview detaching a local root with `space detach Studio`, then use `space detach Studio --apply`. Projects and tickets are retained.

**Keep a profile for each folder.** In a linked project or registered workspace, ask “Remember this profile for this folder.” Verify the path, active profile and destination. Reply **Confirm this profile** within five minutes. Ask to forget the preference to reverse it. These choices are stored under `$RELAIS_HOME/folder-profiles` on this device. They do not travel with the repository or change open sessions.

For terminal setup, use `claude-relais profile pin team` at the exact linked root and `claude-relais profile unpin` there to remove it. `--profile NAME` takes precedence over `RELAIS_PROFILE`, then the closest saved root, then the device default (`profile use NAME`). A signed-out pin needs a new login or explicit removal. `profiles` lists the effective profile, device default and matching root. [See the examples](https://moukrea.github.io/ClaudeRelais/en/#storage).

`status`, `inbox`, `stats`, `triage` and `dashboard --open` filter by project or workspace. Add `--global` for the entire profile or `--project catalog` for a specific project. You can change filters in the dashboard. For a run without a ticket number from a workspace, specify the project.

`status` has more filters, and you can combine them.

| Filter                   | What it shows                                                                     |
| ------------------------ | --------------------------------------------------------------------------------- |
| `--mine`                 | Your tickets                                                                      |
| `--ready`                | Launched tickets that could start now                                             |
| `--q "price zero"`       | Tickets with all these words in their number, title, criteria, reference or topic |
| `--topic Search`         | One topic                                                                         |
| `--state waiting,paused` | These states only. `--all` also shows what is delivered or retired                |
| `--risk high`            | Sensitive tickets                                                                 |
| `--route here`           | Tickets done by a conversation. `delegated` and `express` are the two others      |
| `--order priority`       | The most urgent first                                                             |
| `--limit 20 --offset 20` | The next 20 tickets. A page shows 40 unless you say otherwise, and 100 at most    |

A project session follows its own tickets. A workspace session can follow all accessible projects linked here. Ask “Follow the Exports topic too” to get those updates in this chat. For optional terminal control, use `--name Exports` for a conversation and `--topic Exports` for a ticket. On-screen alerts and model summaries are independent.

| Option for `init`        | Effect                                                                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--check`                | Fast command. `{tests}` stands for the test files the change touches, without the data and pages they read: `node --test {tests}`                                                                 |
| `--regression`           | Full check, required for bundles, automatic delivery and a `--check` with `{tests}`                                                                                                               |
| `--prepare`              | Offline setup. Leave tracked files unchanged and create no unignored files                                                                                                                        |
| `--test-paths`           | Additional test directories, alongside common conventions. A pattern also names tests that look like data: `*_test.yaml`                                                                          |
| `--sensitive`            | Comma-separated paths always reviewed, then approved by you. A folder covers all it holds, and patterns work: `src/**/auth`, `*.sql`. CI, infrastructure, `auth` and dependency files already are |
| `--budget` and `--turns` | Cumulative ticket budget in API-equivalent USD and request threshold per agent session. Defaults are $12 and 300: the budget is what holds a long ticket back. Start lower                        |
| `--timeout`              | Seconds allowed for each check. Default 600, at most 7,200                                                                                                                                        |
| `--max-decisions`        | Pending decisions for your account before this project pauses new starts. Default 5                                                                                                               |
| `--review-all`           | Require human delivery approval, the default                                                                                                                                                      |
| `--auto-land`            | Integrate low-risk changes on the local branch without your approval. Needs `--regression` and `--sensitive`. [Compared with `--approval checks`](#who-approves-and-who-merges)                   |
| `--delivery integration` | Default. Local integration branch. `github` or `gitlab` opens a request once you have approved                                                                                                    |
| `--no-patch` / `--patch` | Disable or enable the one-request express attempt                                                                                                                                                 |
| `--sandbox`              | Run checks with Bubblewrap in `/work` without network or home access. `localhost` resolves there, for a test that starts its own server                                                           |
| `--trusted --accept`     | Run the recipe outside the sandbox. Reserve this for code you control                                                                                                                             |

The options that let a project run without you are in [chapter 6](#6-let-a-project-run-on-its-own).

**A long suite.** Give the suite to `--regression` and aim `--check` at the touched tests. The agent hears of a first failure within seconds, while its cache is warm, and the suite runs only once these pass.

```sh
claude-relais init --project catalog \
  --check 'node --test {tests}' --regression 'node --test'
```

When the suite fails in eight files or fewer, Relais plays only those files again: twice alone, then once on the base. With more files, or without `{tests}` in `--check`, the whole command runs once on the base. Only a failure that the base does not have goes back to the agent.

**A session that hangs.** An agent may work for hours: only its budget and `--turns` bound it, and twelve hours in any case. After half an hour without a sign, or three times `--timeout` if that is longer, Relais stops the session and resumes it once where it was. If it hangs again, the ticket waits for `go ID`.

**A long command of the agent.** A cache of five minutes would expire during it, and the whole conversation would be written again. After 3 min 45, the command goes on in the background. While it runs, a one-word turn every 3 min 45 keeps the cache, eight times at most. A server left running does not hold the result back: after half an hour, Relais takes the last message as the answer. The ticket shows how many of these turns it needed. None happens while a ticket waits for a person.

### Read-only local dependencies

A fresh worktree excludes ignored dependencies. Bubblewrap does not expose your personal npm cache. Provision dependencies in the main checkout first, then select the directories you trust.

```sh
claude-relais init --project catalog --deps node_modules \
  --check 'npm test' --regression 'npm test'
claude-relais verify
```

On Linux, `--deps node_modules`, `--deps vendor` for Composer or `--deps node_modules,vendor` mount ignored top-level directories for sandboxed preparation and checks only. Their roots cannot be symlinks. The mount cannot hide existing worktree content: whoever does the work is told to remove what they installed there. Track manifests and at least one lockfile. Both checkouts must ask for the same packages. In `package.json`, a new script or version of the project does not count. For another dependency, the check stops until the project folder has it too, or `init --no-deps` removes the mounts. When a check finds no program to run in the sandbox, the error says whether these mounts or an installation for the whole machine would give it.

Scripts can read the mounted contents. Keep secrets out. The runner does not check installed packages against the lockfile or inspect every subproject manifest. Adapt monorepo commands, runtimes and caches that write under `node_modules`. For work requiring production credentials, prefer a supervised session with standard permissions.

## 4. Choose how work runs

### A change you follow in the conversation

> Fix the price calculation here. Add a test for zero and show me the result.

This is what happens by default when you ask for a change. The conversation does the work itself, on one ticket, with the checks of the project (`route=here`, `proof=command`). Relais claims the ticket and prepares an isolated Git worktree. The conversation edits the files there, and its shell stays in that folder. It can reuse what it has already read. You name no route, model or effort.

**How the ticket opens.** On a local profile, in the folder of one project, no tool call is needed. Relais names the place of the coming worktree under your message, and the first command that mentions it creates the ticket and the folder before it runs. Your words are its criteria. When your message answers a proposal, that proposal is added. In plan mode the ticket opens once the plan is accepted.

**How the commit is named.** The title given with that command names it. Without it, or for a correction, the reply ends with a “Commit: …” line. Ask for another title and only the name of the commit changes: its checks are not run again.

**In the other cases**, the conversation writes the ticket with the `draft` tool:

- your message names a model, an agent, a review or several tickets
- the ticket goes to the shared service, where other people read it
- the project is guided or sealed, has no check, or uses `{external}` in the names of its commits and branches
- the conversation was started with `--full`, or in a folder that holds several projects

When the conversation ends its reply, Relais runs the configured checks on that worktree. A failure returns its output and the same worktree to the conversation for correction. After the checks pass, Relais records the commit, arranges any required review and shows the diff, checks, commit and target under the reply. This takes no further model request. A new review session can still incur costs. The conversation’s requests count towards conversation usage, outside the ticket execution budget.

A question in the last paragraph of a reply waits for your answer before anything is checked or committed. When the change left background work running, the conversation decides once whether to wait for it. Interrupt with Escape to stop the checks and go on with the same worktree. Changes that are not delivered yet are delivered at the end of a later reply. A long change shows a link to its full review instead of the diff. A message you send before the change appears approves nothing. Say “don’t commit” and no ticket opens: the change is made in the project folder. Said during a ticket, it keeps the change in its worktree until you ask for the commit. Projects whose checks approve on their own keep an explicit step: the conversation calls `manage finish`, because finishing also integrates.

**When another session does the work.** Ask for background work to leave a task running. Relais starts a separate Claude session in its own worktree, with the budget of the ticket. It can also do so for another model, an independent investigation or a series of steps. For effort alone, use `/effort` in the conversation.

For several pieces of one job to be done in parallel, just ask. The conversation opens one ticket and hands the pieces to Claude Code’s own subagents. Their copies start from the ticket worktree, so they include what Relais has already delivered. The result is one change, one set of checks and one approval.

### A small independent fix

```sh
claude-relais quick "Keep zero" --scope src/value.js \
  --criteria "Return 0 for zero and null for a missing value" \
  --budget 0.50 --dry-run
```

The preview creates no ticket or worktree. Remove `--dry-run` to run, or use `--no-run` to save a draft. Give exact paths. Without `--criteria` the title becomes the acceptance criterion.

**Reuse a small edit from chat.** On a dedicated machine, a short request naming one source file may send that file to the orchestrator at prompt time. Use `shop/src/price.js` at the workspace root or `src/price.js` in the project. The file must be clean, tracked, at most 1,800 bytes, outside sensitive and test paths and identical to the ticket base. Ambiguous names, likely credentials, overlapping tickets or applicable `CLAUDE.md` and `AGENTS.md` files skip this shortcut. These filters cannot identify every secret. Use `init --no-patch` to disable both shortcuts, or standard permissions to disable automatic file hints.

Relais keeps the proposed edit off the ticket service. It checks the commit and the exact original fragment again in the worktree and runs the normal project checks. If the base changed or a check fails, the same ticket can use its remaining budget to try a separate patch or tools. The tokens of the conversation still count.

The one-request path receives up to five short tracked files and applicable conventions. Each replacement must match exactly once. If the input or response is unsuitable, the implementer with tools can take over the same ticket with its remaining budget and checks. `--proof tests` uses tools directly to write a failing test.

### A larger change

At the terminal, `ticket` writes the request and `go` starts an agent on it, in a session of its own.

```sh
claude-relais ticket "Filter results" \
  --criteria "Keep the list on empty input and ignore accents" \
  --scope src/search.js --scope tests/search.test.js \
  --proof tests --topic Search --priority 1
claude-relais go ID --dry-run
claude-relais go ID --budget 2
```

Replace `ID` with the returned `R-…` number. Add `--start` at creation for immediate execution. `--background` returns control and prints the log location. `--scope src/file.js:80-120` selects an excerpt. It does not impose a line-level Git restriction. It is optional: without it the agent finds the place itself.

`--proof` says what has to prove the work:

- `command` is the default: the `--check` command of the project passes. `regression` asks for its `--regression` command.
- `report` is for work whose outcome is a text: an analysis, an investigation, a comparison, a decision to prepare. The session works as usual and changes no file. Its report, up to 12,000 characters, is read in chat, in the dashboard or in the local file Relais names. Your approval closes the ticket: nothing is committed, checked or delivered, and the project needs no check command. A session that changed a file is refused: open a ticket with checks for that change.
- `tests` requires a failing test before the fix and freezes those test files for subsequent work. It takes the guided path and costs more. Agents write the tests a change calls for without it.
- `visual` keeps available automated evidence and requires human inspection.

Other options of a ticket:

- `--risk high` requires an independent review and commit approval, and a plan approval on the guided path.
- `--depends ID1,ID2` waits for deliveries. A same-project local integration must be available on this device. `--external` records a reference without syncing.
- A manager can assign with `--assignee account` or [offer the ticket to everyone](#one-list-for-several-people) with `--assignee '*'`. `--priority 1` goes before 2, then 3.

### Multiple tickets

```sh
claude-relais launch ID1 ID2     # or launch --all: yours, and those offered to everyone if you manage the project
claude-relais status --plan      # what runs, what starts next and what each of the others waits for
claude-relais launch ID --off    # changed your mind, as long as nothing has begun
claude-relais go
claude-relais queue --project catalog --limit 3 --budget 2
```

In chat, say “Launch these tickets” or “What is in the queue?”.

`launch` asks for the start of a ticket, or of a whole bundle. If the project [starts its tickets alone](#6-let-a-project-run-on-its-own), your device then takes each one when its turn comes. Otherwise you do: `go` without an ID starts the next one, and `queue` several in a row with a shared budget. It stops at a decision, at the batch limit or when nothing can start. Both take your own tickets first, then those offered to everyone if [their result reaches the others](#one-list-for-several-people).

**A ticket that has stopped goes on the same way.** From any of your devices, `launch ID` asks the one that has its work to go on. So does **Go on** in the dashboard, from your phone too with a [shared store](cloudflare.md). That device must start the tickets of this project alone. If it does not, type `go ID` there. To say something first, use `note ID "…"`. When the device cannot go on, for instance because the budget is used up, the ticket says why. With nothing done after a day, it waits for you again.

Changing what a ticket asks for withdraws its start: ask for it again with `launch`. Claude does so by itself when it corrects a ticket it has just written and launched for you.

**Whose turn is it?** The same rules hold for the service, `go` and `queue`:

- Work under way comes first: what an outage or a crash has cut, which goes on in its own session, a check to play again, a review to begin.
- Your own tickets go before those offered to everyone.
- Priority comes next, then age. A ticket lends its priority to those it waits for: what an urgent one needs is done first. At equal priority, a ticket that names the files of work not delivered yet goes after the others.
- A ticket that depends on others starts once they are delivered, on whichever device that happens.
- Two tickets that change the same files do not start side by side. Relais compares what they name with `--scope`, a file with the folder that holds it included. Without `--scope` there is nothing to compare: the conflict, if any, is settled at delivery. In a project that runs on its own, the second one can [start from the work of the first](#tickets-that-land-together), and both are delivered together.
- At first, one ticket of a project runs at a time. `claude-relais admin update-project ID --parallel 3` opens three places, for everyone together.
- The projects that start their tickets alone share the [places of a machine](#what-limits-the-spending) in this same order.

These rules hold nothing back when you name a ticket: `go ID` starts it at once, unless a dependency or a place is missing. Without a place, `recheck ID` and `review ID` say so. If the service had started the ticket, it does this by itself at the next place, before any new ticket.

**One ticket or several?** Each ticket is a session of its own, which reads the project again. The number of tickets is what weighs most on the cost.

- Put in one ticket what touches the same files, or comes one after the other. A ticket can be long: it takes 24,000 characters and 64 files.
- Make several when they can run side by side, go to different people or be delivered apart.

The conversation groups what you ask it to leave running in that way, unless you want one ticket for each subject. [The benchmarks](benchmarks/README.md) give the cost of a whole release asked for in one message, and of the same release left to two devices as a list.

For a single delivery, adapt the [sample bundle](../examples/bundle.json) to your project, save it as `bundle.json` and run the following commands. You can use `go ID --manual` on an individual step.

```sh
claude-relais bundle ./bundle.json --project catalog
claude-relais bundle ID --start --budget 3
claude-relais bundle ID
```

A bundle creates two to twelve tickets together. Its ID is the last ticket’s number. Steps advance in order on one device and a local bundle branch. An assembled step is available to the next step. Only the final ticket can be an external dependency. It carries the complete diff, assumptions, regression check and delivery. Resume with `bundle ID --start` after a decision. Use dependent tickets across repositories.

### One topic across projects

Open `claude-relais` at the workspace root. [Watch the API and shop walkthrough](https://moukrea.github.io/ClaudeRelais/en/#cross-project).

| What you need                      | What to say                                                                      |
| ---------------------------------- | -------------------------------------------------------------------------------- |
| Wait for delivery                  | “Make the client depend on the API ticket.”                                      |
| Require a version                  | “Wait for the API deployment before the client.”                                 |
| Ask for a change                   | “For this ticket, ask the API to return prices in cents. Resume after delivery.” |
| Avoid rereading another repository | “Give the worker the API interface card.”                                        |
| Test both together                 | “Plan and start the API change, then the shop. Test them together.”              |

**Order.** Local delivery or a confirmed merge normally satisfies a dependency. Specify merge, release or deployment when you need that stage. An open pull request does not qualify. Relais can verify a merge on sync with the Git host. For an external step, a manager can say “Attest deployment of the API ticket with reference prod-142.” Check the commit and reference before confirming. This records a human attestation. It never publishes or deploys anything.

**Interface.** A manager in the workspace can ask “Publish this API card for the shop and allow requests. GET /items returns price in cents. Zero is valid. null means unknown.” Check the recipient before confirming. The consumer may read the card of up to 1,200 characters. Only tickets requesting it receive it at startup. Say “Withdraw the API card shared with the shop” to revoke it. If either project leaves the workspace, sharing ends. Republish explicitly to restore it.

**Request.** An authorised consumer can request work from a draft or a blocking question. Relais previews the public brief, source project and requester identity. A receiving manager accepts the draft or declines it. Acceptance does not spend quota. Declining flags the blocker. Without read access to the receiving project, you can only track the status of the link.

**Workspace plan.** Two to twelve projects, each with a ticket, budget, checks and delivery. The topic and design note are shared. Review them before confirming the run. The next ticket starts after delivery if the checks, settings, destination and your copy of its base still match. What others push meanwhile does not stop it. After an interruption, ask “How is the workspace plan going?” on the original device.

The final project needs all commits and a regression command that uses `RELAIS_PROJECTS`. For example, if `test/contract.cjs` checks the shop against the API directory passed as an argument, use this setup.

```sh
claude-relais init --regression 'npm test && if [ -n "${RELAIS_PROJECTS:-}" ]; then node test/contract.cjs "$RELAIS_PROJECTS/api"; fi'
```

The check receives temporary snapshots without Git metadata, symlinks, submodules or recognised sensitive files. Bubblewrap mounts the snapshots read-only. The trusted command must check actual compatibility. A failure blocks the final delivery and leaves prior deliveries intact. Each agent works inside its own repository.

## 5. Answer, review and deliver

**A question comes to you.** The agent saves its work and exits. On a desktop, [Questions](https://moukrea.github.io/ClaudeRelais/en/#question-window) opens in your browser. Check the project and the ticket, then choose an option or write a reply. Nothing is selected at first. Each question keeps its own draft in that window. **Reply and resume** asks for a single restart. **Send answer** only records the decision.

**Images and a sound.** A question can show up to six images and one sound of 1 MB each: PNG, JPEG, WebP or GIF, and MP3, OGG or WAV. They appear in the Questions window and on the dashboard. In chat and at the terminal, Relais names the files, and `claude-relais media ID` saves them to a folder. They stay with the ticket until the question is answered. On a shared store they are sent to it, unlike your code.

**You can send some back.** Attach up to seven images or sounds to an answer or a correction on the dashboard, or with `--image` and `--sound` on `answer`, `correct` and `note`. The dashboard shrinks a photo that is too large. The agent opens them with your text, and they stay in the history of the ticket.

| Where                                                                              | What happens                                                                                                                                                         |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Jaunt or desktop](https://moukrea.github.io/ClaudeRelais/en/#question-background) | An alert points to the ticket. On Linux, Relais can use `notify-send`. A terminal alert is the fallback.                                                             |
| [Terminal](https://moukrea.github.io/ClaudeRelais/en/#question-chat)               | The status line keeps your usual information. Without a connected window, it shows the pending question and numbered choices.                                        |
| Chat                                                                               | Say “Reopen Questions” or “Reply 2 to the question about exports”. The topic must identify one visible question. Your next prompt can carry up to ten short updates. |
| [Inbox](https://moukrea.github.io/ClaudeRelais/en/#question-inbox)                 | The dashboard updates by event. Review questions, plans, checks and deliveries by topic and project, then answer, approve or send back from the ticket.              |

**While you are away.** The conversation can present a new decision in one turn. With a one-hour cache it watches for 53 minutes after each turn. It can then reply “Waiting” to refresh the cache: up to four times per message of yours while a job you follow really runs, once for a decision it has just shown you. A stopped ticket, an open pull request or an old question refreshes nothing. Each turn uses quota even if you never return. It cannot grant approval or extend an approval window. With a five-minute cache it watches for 3 minutes 45 seconds with no refresh. If you disable caching with `DISABLE_PROMPT_CACHING=1`, the status line and your next message can still carry updates.

**From the dashboard**, open the ticket, in the browser or in `claude-relais-app`. Pick a choice or write your answer, accept or refuse a plan, approve a delivery or send it back with what to fix, or have a stopped ticket go on. The page shows the commit and the number of files, never the diff: read it with `claude-relais diff ID` on the working device before you approve. Your account keeps the rights it has in a session, and the same single-use sign-in code opens the page.

Once approved, the delivery leaves from the working device by itself, if the [service](#6-let-a-project-run-on-its-own) runs there or if Relais is open there without `--no-delegate`. Otherwise, run `claude-relais land ID` there. Sent back, a ticket that the service had started goes on there by itself with your words. Any other waits for `go ID`, for **Go on** on that page, or for your order in its conversation. Start the page with `claude-relais dashboard --read-only` to show decisions without taking them.

**[Another device](https://moukrea.github.io/ClaudeRelais/en/#question-device)** can answer from a Relais session linked to the same store and account. The work resumes on the original device. Technical questions go to the holder. A project manager can settle a product decision. After an answer from another account, the holder decides when to go on. A ticket that was offered to everyone goes on by itself.

**What wakes the agent?** One local helper per profile and device receives a file event with SQLite, or an authenticated WebSocket signal with Cloudflare. It can still follow a pending question after you close the chat. Before starting work, it checks the ticket revision, device, permissions, worktree, project checks, budget and free places. The local helper makes no model calls. Chat turns and the resumed agent use quota. Delivery still requires its own checks and any configured approval.

If you shut down the device, lose the session or change the configuration, reopen `claude-relais` there. Relais checks pending decisions and deliveries missed in the past seven days. The saved answer stays on the ticket if automatic resumption is unavailable. You can also answer by number with `claude-relais inbox`. Enter leaves the item pending.

**Privacy settings** apply to future launches. Titles can appear in alerts.

| Variable                    | Effect                                                                |
| --------------------------- | --------------------------------------------------------------------- |
| `RELAIS_QUESTIONS=terminal` | Keeps the choices in the terminal                                     |
| `RELAIS_QUESTIONS=window`   | Asks for the local window                                             |
| `RELAIS_QUESTIONS=off`      | Turns the preview of questions off                                    |
| `RELAIS_NOTIFY=desktop`     | Uses the alerts of the desktop, even in Jaunt                         |
| `RELAIS_NOTIFY=terminal`    | Keeps alerts in the terminal                                          |
| `RELAIS_NOTIFY=off`         | Turns off alerts and automatic opening, unless you ask for the window |
| `RELAIS_STATUS_LINE=off`    | Keeps your own status line                                            |

The one-time link belongs to the local device. Do not share it.

**Local approval in the terminal.** For a low-risk one-line fix, Claude Code can show both lines, the file, checks and target in a form for the exact commit. For a longer text change made in the conversation, Relais can open a private read-only page in the local browser. Read the entire diff, checks and review there. Match the commit and destination to the form before you confirm.

The switch starts at **No**. Select **Yes** and accept to integrate locally. Relais checks the session, ticket revision, commit, worktree, settings and base again. A refusal, cancellation or timeout leaves the ticket pending. The form waits up to two minutes. You can return to the ticket in chat. Sensitive changes, binary files and publications stay outside this shortcut.

Use `RELAIS_REVIEW=chat` or `--full` for chat approvals. `RELAIS_NOTIFY=off` and `RELAIS_NOTIFY=terminal` prevent the automatic browser opening. Without a compatible form or an available browser for longer changes, review in chat. Claude Code elicitation hooks can answer forms. Use only a trusted configuration. See [MCP elicitation](https://code.claude.com/docs/en/mcp#respond-to-mcp-elicitation-requests).

**In chat**, ask to see the ticket. Read what Relais shows, then reply in your next message, in the same session.

| What Relais shows                              | What you reply                                                              | How long it holds |
| ---------------------------------------------- | --------------------------------------------------------------------------- | ----------------- |
| A question                                     | The number of the option, from 1 to 6, or your own words                    | 15 minutes        |
| A sensitive plan                               | **yes**. It approves the plan, never the delivery                           | 15 minutes        |
| A report                                       | **yes**                                                                     | 15 minutes        |
| A commit that stays on this machine            | **yes**, once you have read the diff, the checks, the commit and the target | One hour          |
| A commit in a project that uses `--merge push` | **yes**. It is also pushed to the remote base                               | 15 minutes        |
| A pull or merge request to open                | **publish**                                                                 | 15 minutes        |
| A long change, on its own page                 | **I reviewed and approve**, once you have read it all                       | As for its commit |

After that time, ask to see the ticket again. Do the same when the ticket has changed or when another decision came in between. A question can be answered at any time if you name its subject: “Reply 2 to the question about exports.” Review and delivery need the device that did the work.

**How your words are read.** For a commit that stays on this machine, “LGTM”, “ship it” or “yes, go ahead” approves as “yes” does. Praise alone, such as “looks good”, does not. A short “do it” or “go” confirms the start or the action just proposed, not a commit. “Yes to both” counts only when two were proposed. “Yes, and also …” approves the commit, then starts the rest. “Yes, but …” is a correction. A “yes” typed before the end of the reply that shows what it is for is asked for again, once.

**To correct a change**, describe everything in one message. You can do it at any time. The agent receives your exact words, whatever their length. When the conversation did the change itself, a clear correction reopens the ticket as your message arrives.

**For a large change**, ask “Open the full review.” That page is private and read-only. For any binary file, look in the checkout it names. Then reply “I reviewed and approve”, with a thank you or a 👍 if you like. When the commit stays local, Relais integrates it as this message arrives. With nothing else to do or to tell you, the turn ends there with one line and no model request. If you had also asked for a push, or if the reply kept something for after your approval, the conversation goes on with that. When a review by a person is required, the approval of the delivery follows separately.

**When the base has moved** under a commit that stays local, Relais merges it and runs the checks again without a model. It then shows the new commit, which needs its own approval.

**At the terminal**, use the ticket number for `ID` and the full verified hash for `SHA`.

```sh
claude-relais status --mine
claude-relais inbox
claude-relais show ID
claude-relais runs ID
claude-relais diff ID
```

| Situation         | Next step after `claude-relais`                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Question          | `answer ID 2 --start` or `answer ID "Keep the input"` then `go ID`                                                                              |
| Plan waiting      | `approve ID --start` or `answer ID "Keep the previous format"`                                                                                  |
| Correction needed | `correct ID "Keep accents too"` then `go ID`                                                                                                    |
| Request to fix    | `sync ID --retry --reason "Keep accents too"` then `go ID`                                                                                      |
| Delivery waiting  | Inspect the evidence and `diff ID` on the working device, then `approve ID --commit SHA`                                                        |
| Approved          | `land ID` on the device holding the claim                                                                                                       |
| Delivery stopped  | `go ID` takes it up where it stopped. A request that was merged meanwhile closes the ticket                                                     |
| Pause             | `stop ID`, inspect, then `go ID`. `edit ID --criteria "…"` invalidates outdated work                                                            |
| Paused elsewhere  | `launch ID`: the device that has the work goes on with it, in its turn                                                                          |
| Process crashed   | Seen within a minute by the service, else at the next start or with `recover ID`. The place is free, edits are kept. Inspect, then `go ID`      |
| Power cut         | The same, but the last minute may be lost. `show ID` names files found empty or cut short, or says that the worktree was made again             |
| Base moved        | Ask to see it again, or stop and run `recheck ID`: the new base is taken in and the checks run again without inference. A new review may be due |
| Conflict          | `go ID`: the session of the ticket settles it. An agent whose delivery needs no approval of yours does so by itself                             |
| Hand off          | Once stopped, `release ID`. Transfer Git changes separately. Check that the previous process has stopped                                        |
| Cancelled         | `retire ID --reason "…"`. `reopen ID` restores it without starting work                                                                         |
| Repeated failure  | Read `show ID` and local logs. Fix settings or criteria. `go ID --retry` resets the count of failed checks, not what the ticket has spent       |
| Quota exhausted   | Run `go ID` once Claude reports that capacity is available. The service waits, then resumes what it had started itself                          |

**After a power cut.** A worktree that was made again leaves the old one in `jobs/ID`. For work done by hand, `stop ID` repairs what Git lost, but may not name the files that came back empty: check your work with `diff ID`.

**When Relais stops and asks you.** A ticket may ask two questions. At the third, it stops and asks you to rewrite the request. A failed check goes back to the agent twice by itself. Two refused reviews, or eight failed checks in all, stop the ticket until you look at it. With five decisions waiting for you, no other agent starts: answer some first.

A ticket that waits for you holds no place, so the others go on, and an approved commit needs none to be delivered. The five decisions and the places do not count for a ticket done by hand, by a conversation or by you with `go ID --manual`. [All these limits can be changed](#what-limits-the-spending).

`consult ID "Why this approach?"` starts a separately billed read-only consultation, $0.75 by default and $3 maximum. It uses a session fork when possible, otherwise the note and code. `show`, `runs`, `diff` and `note ID "…"` do not start a model. A note takes 12,000 characters, from the command line or with `note ID --file notes.md`, and also goes on a delivered or retired ticket.

**A note added while an agent works** interrupts nothing: the same session reads it as soon as it stops, before it hands its work in. During a review, the note sends the work back to that session, unless you approve the delivery yourself: it is then in the history for you to read, and `correct ID "…"` sends the delivery back. Once the request is open, `sync ID --retry --reason "…"` does. A note added once the work is on its base comes too late: open another ticket.

**General pause.** `claude-relais admin pause` holds every start on every device, and `admin pause --off` lifts it. [What it stops, and what it does not](#stop-one-ticket-or-everything).

### Review a large change

`review ID` starts a read-only Claude reviewer on the working device. It receives the request, the author’s closing message and the change, in its first message when they fit and in a file otherwise. On the guided path it reads the change in chunks of up to 5,500 characters, and a positive verdict is accepted only after the last one was sent. There, a binary file or a diff too long for the turns it has requires a review by a person, and no model starts. An incomplete review leaves the ticket in `inbox`.

After checking all files, the full diff and the evidence, choose one command on the working device. The decision is logged. Ask another person to check the risk where the repository requires it.

```sh
claude-relais review ID --manual --commit SHA --summary "Checked compatibility with both formats"
claude-relais review ID --manual --commit SHA --reason "Missing test for zero"
```

Manual review uses no quota. A rejection asks for a correction. A sensitive change still needs delivery approval for its hash. An intermediate bundle step can be assembled. A ticket under review keeps its place in the project. Use `stop ID` to free it when the review must wait.

### Local integration

`land` advances `relais/PROJECT/integration`. It leaves the base branch and checkout in place. Adjust these branch names as needed.

```sh
git log --oneline main..relais/catalog/integration
git diff main...relais/catalog/integration
```

A delivered commit is named like the one of a request below: by the `--commit-subject` template, else by the name the agent derived from the project’s rules, else by the ticket title. Its `Relais-Ticket` line gives the ticket number. Relais does not sign its commits, even when `commit.gpgsign` is set. Where signatures are required, sign when you merge.

Merge according to your repository policy. Avoid checking out the integration branch because Relais will refuse to move it. A shared store does not carry commits: use `git fetch` and push between devices. Prefer a shared forge for dependent changes across machines.

### Findings outside the scope

The implementer can report unrelated issues. In manual mode use repeated `--finding "Precise finding"` arguments with `finish`. Findings appear in ticket details and at delivery. A finding changes neither the evidence nor the list of work. Anything blocking acceptance still blocks the ticket.

```sh
claude-relais status --findings
claude-relais show ID
claude-relais follow ID 1 --scope src --criteria "Show the second reminder date"
```

`follow` turns a delivered ticket’s finding into one draft in the same project. A bundle follow-up depends on the final ticket. Optionally add `--title` or `--proof`. Start it separately.

**For another project.** When this device has other projects in the same workspace, an agent is told their names. It ends its message with a line for each thing that one of them must change:

```text
→ website: Read the new field `amount` on the price page. The API drops `cost`.
→ R-3E37BCE79F: It can begin, the endpoint is there.
```

Once the ticket is delivered, or its report given, Relais hands these points over without a model:

- Those of one project make a single ticket there. It is only proposed: it starts when you launch it.
- If a ticket that nobody has begun, or that waits for an answer, already deals with a point, it gets a note instead. So does the one that the line names. A point that is there is not added again.
- Work that has begun is left alone: another ticket is proposed, which names it.
- If its work goes back to the agent, its points stand, unless it then says that there is nothing to change there.
- The ticket that said so keeps a note of where each point went. You read these lines in its message before you approve it. Those of a report, or of an agent that changed nothing, go out as soon as it ends.
- None of them appears in the request opened on your Git host.

A project that shares no workspace with this one, or that you can only read, is given nothing: the line stays in the message. A ticket done in a conversation hands nothing over, since you are there to ask for it.

### Pull and merge requests

Set `init --project catalog --delivery github` or `--delivery gitlab`. Install and sign in to [GitHub CLI](https://cli.github.com/manual/gh_pr_create) or [GitLab CLI](https://docs.gitlab.com/cli/mr/create/). Check `origin`, the local base and your permission to push a branch. Approve the exact commit before publishing.

`land ID` publishes the verified content as one commit on top of the base, under your Git identity, opens a request and records the URL. Working commits stay on the local ticket branch. A corrected delivery replaces the previous one on its branch, only while that branch still holds the commit Relais published. A bundle keeps the history of its steps.

**Names.** The subject of the commit is also the title of the request. It comes from the `--commit-subject` template, else from the name the agent derived from the project’s rules, else from the ticket title. The published branch follows the same rule with `--branch-name`, and is the ticket branch when there is no convention. A malformed name, the base itself or a name already taken on the remote is set aside.

```sh
claude-relais tune --commit-subject "fix: {external} {title}" --branch-name "fix/{external}-{slug}"
```

| In a template | What replaces it                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `{title}`     | The ticket title                                                                                                   |
| `{slug}`      | The title in lower case, without accents, 48 characters at most: “Keep the café price” gives `keep-the-cafe-price` |
| `{id}`        | The ticket number                                                                                                  |
| `{external}`  | The reference given with `--external`                                                                              |
| `{project}`   | The project ID                                                                                                     |

The repository’s Git hooks do not run on Relais commits. Put their checks in the `--check` command. Sensitive changes start as drafts.

**After the request is open.** By default Relais never merges it. [`--merge`](#who-approves-and-who-merges) changes that, and Relais then watches the request for two hours. A request that a person merges is looked at from time to time when the [service](#6-let-a-project-run-on-its-own) runs. Without the service, `sync ID` checks for a merge of the correct commit into the intended base. If CI or a reviewer needs a change, use `sync ID --retry --reason "Fix requested"` then `go ID`. The correction goes through checks and approval again.

### Manual work

```sh
claude-relais go ID --manual
claude-relais plan ID "Reproduce and fix the bug"   # guided path only
# Write the test in the worktree printed by go.
claude-relais red ID
# Edit the code in the same worktree.
claude-relais check ID
claude-relais finish ID "Fix verified"
```

A report ticket ends with its text, after its plan on the guided path: `finish ID "Summary" --report "Text"` or `--file report.md`. `show ID` then prints the report to approve. With a text over 12,000 characters, or without that plan, `finish` refuses and leaves the ticket as it is. An agent’s report that is too long is cut, and its last line says so. `ask ID "Which layout?" --choice "Two columns" --choice "One column" --image before.png` puts a question to a person, with up to six `--image` and one `--sound`.

A script can do the same through the store: see the [HTTP API](api.md).

Use `red` only with `tests`. When the frozen test itself is wrong, correct it in the worktree, commit, then run `red ID --commit SHA`: the ticket keeps its plan, its session and the proof of the first failure. Only the holder can, while no session is running. For a sensitive plan run `approve ID` then `go ID --manual`. If a review is required, `review ID` explicitly starts Claude. The manual steps above require no inference. Recipe commands still execute code.

## 6. Let a project run on its own

Write a list of tickets, launch it and leave. Relais starts each ticket in its turn and runs its checks. It can then approve the result, merge it and deploy it. You choose how far it goes without you. [Watch a list go on by itself](https://moukrea.github.io/ClaudeRelais/en/#auto).

### What it does, and what it never does alone

Everything is off at first. Each step has a setting of its own.

| Step    | At first                                                                  | What you can allow                                                | Setting                                                     |
| ------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------- |
| Start   | You start each ticket                                                     | This device starts the launched tickets, within a budget each day | `init --auto-start --day-budget 20`, then `service install` |
| Approve | A person approves each delivery                                           | The checks approve what passes them                               | `admin update-project shop --approval checks`               |
| Merge   | The work stays on a local branch, or its pull or merge request stays open | Relais pushes the work to the base branch, or merges the request  | `init --merge push`, or `squash`, `merge` or `rebase`       |
| Deploy  | Nothing is deployed                                                       | Relais runs your command after the merge                          | `init --deploy 'npm ci && npm run deploy' --accept`         |

You can allow one step without the others. Only the deployment needs another one: the merge.

Some things never happen by themselves:

- **A ticket that nobody has launched does not start.** Writing a ticket is not launching it.
- **Relais adds no work to the list.** What an agent notices beside its ticket stays a [finding](#findings-outside-the-scope) until you make a ticket of it.
- **The base branch only moves forward.** Relais never rewrites it.
- **Nothing is approved in your name.** The history says “Approved by the rule of the project: the checks have passed.”

### Set it up on one machine

You need

- Linux with systemd, for the service that starts the tickets
- Claude Code signed in, tmux, and Bubblewrap for the checks
- a clone on the branch that receives the work, called the base, with a remote named `origin` where you can push
- this clone trusted in Claude Code: open `claude` in it once and answer its question. Relais never answers it for you
- a command that checks the project. Without one, only [`report` tickets](#a-larger-change) start

This example pushes to the base whatever passes the checks.

1. Let the agents work without asking for permissions.

   ```sh
   claude-relais setup --dedicated
   ```

   Read the warning, then type `DEDICATED MACHINE`. Adding `--accept` to the command does the same. From then on, in **every** Relais session here, Claude changes files and uses the access of this machine without asking you. Keep a machine or an account for this, without sensitive access. In the standard mode, each agent stops at its first permission request and waits for you.

2. In the project, give the check, the budget and the destination.

   ```sh
   claude-relais init --check 'npm test' --auto-start --day-budget 20 --budget 6 --merge push
   ```

   This device may now start the launched tickets by itself. It spends at most 20 USD a day on this project, and 6 USD on each ticket. An approved change goes straight to the base on `origin`. The project takes the name of its folder, `shop` here.

3. Make sure that the checks pass before any change.

   ```sh
   claude-relais verify
   ```

   Relais runs them on a clean copy of the base. This is free: no model is called. If they fail here, they would fail for every ticket. If they cannot find the packages of the project, [let them read yours](#read-only-local-dependencies).

4. Let the checks approve, and let three tickets run side by side.

   ```sh
   claude-relais admin update-project shop --approval checks --parallel 3
   ```

   Without this, each delivery waits for you and one ticket runs at a time. With it, your checks decide: make sure that they cover what matters. Only an administrator can do this. On your own machine, you are one.

5. Install the service.

   ```sh
   claude-relais service install
   ```

   It starts the tickets, even with no conversation open, and costs nothing while it waits. Install it once per machine. It follows the profile that is active at that moment: to follow another one, install it again. With Jaunt, [`service tabs`](#work-in-the-agent-terminal) gives each of its agents a tab of its own.

6. Keep the service running when you log out, and after a restart.

   ```sh
   loginctl enable-linger
   ```

7. Read the result. The first line names the profile that this folder uses.

   ```sh
   claude-relais service status
   ```

   ```text
   profile · local
   installed · yes
   active · yes
   lingers · yes
   shop · each day here, at most 20 USD · at once, for everyone: 3 · approved by its checks · pushed to its base
   ```

**To begin with less**, skip step 4. Relais then starts the tickets and checks them, and each delivery waits for your approval.

### Launch a list and follow it

In chat, give your list and say “Turn this list into tickets and launch them.” At the terminal:

```sh
claude-relais ticket "Keep zero prices" --criteria "Return 0 for zero and null for a missing price" --scope src/price.js
claude-relais ticket "Say Free for a zero price" --criteria "Show Free instead of 0" --depends ID
claude-relais ticket "Nightly cleanup" --criteria "Remove old carts" --not-before 02:00
claude-relais launch --all
```

`--depends ID` waits for the ticket with that number, here the first one. `--not-before` takes a time, a delay such as `+3h`, or a date such as `2026-12-31T02:00`. `launch` asks for the start. `claude-relais status --plan` then shows the list as the service follows it, here with three more tickets.

```text
shop · places taken: 0/3
This device starts them automatically, in this order. Spent today: 0.00/20.00 USD
What passes its checks is delivered without waiting for anyone, unless it leaves something for a person to judge.
  R-3E37BCE79F · Next · Keep zero prices
  R-418397F21E · Next · Round the cart total
  R-680B564A0E · Waits · same files, after R-3E37BCE79F · Export the cart
  R-D27F842DEF · Next · Compare two payment services
  R-E3B98A7C9F · Waits · after R-3E37BCE79F · Say Free for a zero price
  R-AF2B8E6BA4 · Waits · not before 02:00 · Nightly cleanup
```

| What you read                         | What it means                                                                                                                       |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Runs`                                | An agent works on it. The line names the account and the device                                                                     |
| `Runs · … · waits for your answer: …` | Its agent asks for a permission, or Claude Code asks something before it starts. The line gives the command that opens its terminal |
| `Runs · … · check gave no answer · …` | A check could not answer. It is played again at the time given, without a model                                                     |
| `Next`                                | It starts when its turn comes. The word stays the same while the service is off or during a pause                                   |
| `Next · its review begins`            | An agent has to read its work. This goes before any new ticket                                                                      |
| `Waits · to read: …`                  | Nobody reads its work. The line gives the command that has an agent read it                                                         |
| `Waits · after …`                     | It depends on a ticket that is not delivered yet                                                                                    |
| `Waits · same files, after …`         | A ticket before it names the same files with `--scope`                                                                              |
| `Waits · Ready. It lands together …`  | Its work is done. The next ticket, which changes the same files, starts from it and delivers both                                   |
| `Waits · no free place`               | As many tickets run as the project allows                                                                                           |
| `Waits · not before …`                | You asked for a later time                                                                                                          |
| `Waits · Needs a reply`               | Its agent asked a question. `Needs approval` waits for you in the same way                                                          |

[Multiple tickets](#multiple-tickets) gives the rules of the order, and says when one ticket is better than several. If a list does not move, `status --plan` and `service status` say what is missing, with the command that sets it.

**When something fails around the tickets**, the service waits, then goes on by itself.

| What happens                                                       | What the service does                                                                                                                                                                                                               |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your quota is used up                                              | It starts nothing before the reset time, then resumes the interrupted ticket in its own session. If you sign in to another account meanwhile, it goes on within a minute                                                            |
| Claude does not answer                                             | It tries again after 5 minutes, then waits longer each time, up to an hour                                                                                                                                                          |
| Your Git host does not answer, or wants you to sign in             | It starts no ticket that needs the host, and each keeps its turn. One start per project tries again, after 15 seconds, then less often, up to every 5 minutes. Once the host answers, finished work goes out by itself, in its turn |
| A start fails before any work for another reason                   | It tries again after 1 minute, 5 minutes, then every 30 minutes. The list shows the reason                                                                                                                                          |
| A check, a merge command or a deployment has no answer yet         | It plays it again later, for about a day at most. The [code 75](#what-an-agent-can-do) asks for it                                                                                                                                  |
| The machine or a session stops                                     | It resumes the ticket where it was, three times at most                                                                                                                                                                             |
| No terminal opens for an agent, on a machine too busy for instance | The agent asks again after 15 seconds, 30 seconds, then a minute. Nothing is done twice. After that, the ticket waits for you                                                                                                       |
| You update Relais                                                  | It restarts on the new version. The tickets that run go on                                                                                                                                                                          |

### Who approves and who merges

**Approval.** A person approves each delivery unless you choose one of these settings.

|                                                  | `init --auto-land`                                     | `admin update-project shop --approval checks` |
| ------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------- |
| Where it applies                                 | This project, on this device                           | This project, on every device                 |
| Who can choose it                                | You                                                    | An administrator                              |
| What it approves                                 | Low-risk changes                                       | Whatever passes its checks                    |
| A sensitive file, or more than 400 lines changed | A second agent reads the change, then it waits for you | A second agent reads the change and decides   |
| What it needs                                    | Local delivery, `--regression` and `--sensitive`       | A check                                       |

`--approval checks` is the one for a project that runs on its own. With either of them, a question, a `visual` proof and an assumption on the guided path still wait for you. The second agent is paid from the budget of the ticket.

**Merge.** `--merge` says what becomes of an approved delivery.

| Setting                                                                | What Relais does                                                                                                            |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `--merge person`                                                       | Default. The work stays on the local branch `relais/PROJECT/integration`, or its request waits for a person to merge it     |
| `--merge push`                                                         | It pushes the commit to the base on `origin`. This goes with local delivery                                                 |
| `--merge squash`, `merge` or `rebase`                                  | It opens a request, waits for its checks and merges it in this way. Add `--delivery github` or `gitlab` to the same command |
| `--merge-command 'tools/merge.sh' --accept`, with one of the two above | It runs your script instead of its own merge, then checks that the base holds the work                                      |

With `--merge push`

- Work that others have pushed in between is taken in, and the checks run again. Relais does this five times at most, then the ticket waits for you.
- A conflict goes back to the session of the ticket, which settles it.
- Commits that you have not pushed yet leave with your own tickets, unless `origin` has some that you lack.

With a request

- Relais needs [`gh` or `glab`](#pull-and-merge-requests), signed in.
- It watches the request for two hours and merges only the commit it has checked. Red checks pause the ticket. After two hours, the open request waits for you. If the host wants you to sign in, you are told after five minutes, and the watch goes on.
- With `--merge person`, the service looks from time to time at the requests you merge yourself. The tickets that follow them then go on.

### Deploy after the merge

```sh
claude-relais init --deploy 'npm ci && npm run deploy' --accept
```

This adds to the settings you already have. Relais then runs the command once the work is on the base.

- **It needs a merge.** With local delivery, that is `--merge push`: without it, the command is refused. With a request, the deployment follows the merge, whoever makes it.
- **It runs on a clean copy of the base.** There is no `node_modules` and no `.env` in it: the command installs what it needs, like `npm ci` here.
- **It runs outside the sandbox, with your access.** That is why `--accept` is required.
- **It has the time of a check**, 600 seconds unless `--timeout` says otherwise. If it needs longer, give it its own limit: `--deploy-timeout 14400` allows four hours, and twelve is the most.
- **One deployment runs at a time** for a project on this device. It always takes the latest state of the base, never an older one.
- **Other tickets can start meanwhile.** It takes no agent’s place on this device, and its ticket no longer counts among those the project runs at once. The next one starts as soon as the work is merged, even if it changes the same files.

The command receives `RELAIS_TICKET`, `RELAIS_COMMIT`, `RELAIS_BASE`, `RELAIS_BRANCH`, `RELAIS_REQUEST` for the address of the request, and `RELAIS_REPO` for the folder of your clone. When [several tickets land together](#tickets-that-land-together), `RELAIS_WITH` names the others. A merge command receives the same.

When it fails, the ticket stops with the end of the log. With the [code 75](#what-an-agent-can-do), the deployment is played again later. Fix the cause, then deploy again without working on the ticket a second time: `claude-relais recheck ID` after a push, `claude-relais sync ID` after a request. `claude-relais stop ID` ends one that runs, and it starts again the same way.

### Tickets that land together

Tickets that change the same files go one after the other. In a project that runs on its own, the next one need not wait for the delivery: it starts from the work of the one before, as soon as that is ready. The last one then delivers them all.

- **One full check, one delivery.** Each ticket has its own session, its `--check` and, if it is due, its review. The `--regression` command, the merge and the deployment come once for all of them. A request holds one commit for each ticket, and names them all.
- **When something goes wrong.** If the full check still fails after two fixes, the last ticket stops and the ones under it are delivered without it, after another full check.
- **When you stop one of them,** those built on it wait for what you decide, and so does the request that holds it. They go on with `go ID`, or without its changes once you `retire ID`.
- **Two or three at a time.** Relais puts three together when at most one full check in ten has failed lately, and two otherwise. `claude-relais init --chain 4` sets the number, up to five, and `--chain 1` has each ticket land by itself.

This takes a `--check` and a `--regression` that differ, the service, a project whose [checks approve by rule](#who-approves-and-who-merges), and a merge that waits for nobody. The tickets ask for a `command` or `regression` proof, and are done on the same device. With a `regression` proof, a ticket runs the full check itself: it only comes last. On a shared store, [update it](cloudflare.md#update) first.

A ticket with no other one to follow it is delivered at once. So is one that you deliver yourself with `claude-relais land ID`. `show ID` says what a ticket is built on, and `status --plan` what it waits for.

### What waits for you

A ticket that needs you stops, keeps its work and frees its place. The others go on.

| Why it stops                                                                                                                           | What to do                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The agent asks a question                                                                                                              | Answer it                                                                                                     |
| The delivery needs a person: the rule is `person`, the proof is `visual`, or the agent has assumed something on the guided path        | Read it, then approve it or send it back                                                                      |
| The checks still fail after two automatic fixes, a second review refuses, the session changed nothing, or the checks of a request fail | Read `show ID`, say what to do with `note ID "…"`, then `go ID`                                               |
| A check still has no answer after its last try                                                                                         | Read the log that the ticket names, then `recheck ID`                                                         |
| The ticket has used up its budget                                                                                                      | Raise it with `init --budget 10`, then `go ID`                                                                |
| Its session was cut more than three times, or no terminal opened for it                                                                | `go ID`                                                                                                       |
| Claude Code asked something before it started, such as whether you trust the project, and nobody answered within 5 minutes             | Open `claude` once in the project and answer, then `go ID`. The next tickets of the project wait for this one |
| The host refuses the merge, the request is still open after two hours, or the deployment fails                                         | Fix the cause, then `sync ID`, or `recheck ID` after a push                                                   |

**Where you see it.** When only the service runs, nothing rings and no window opens. Look when you come back:

```sh
claude-relais status --plan   # the whole list
claude-relais inbox           # only what needs you
```

The **Inbox** of the dashboard shows the same, and so does the next message of a conversation.

**How to answer so that the work goes on**

| Where                 | What to do                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| The dashboard         | Answer, approve or send back. The device that holds the ticket goes on by itself                                                    |
| `claude-relais inbox` | Type the number of the option or your own words. The work resumes                                                                   |
| A conversation        | Say “Reply 2 to the question about exports”                                                                                         |
| The terminal          | `claude-relais answer ID 2 --start` on the device that holds the ticket. Without `--start`, the answer is saved and nothing resumes |

### What limits the spending

| Limit                       | At first                          | How to change it                           | What it covers                                         |
| --------------------------- | --------------------------------- | ------------------------------------------ | ------------------------------------------------------ |
| Budget of a ticket          | 12 USD                            | `init --budget 6`                          | One ticket, with its fixes and its reviews             |
| Budget of a day             | None. `--auto-start` requires one | `init --day-budget 20`                     | One project on one device, by the clock of that device |
| Tickets side by side        | 1, at most 8                      | `admin update-project shop --parallel 3`   | One project, all devices together                      |
| Tickets on a machine        | 3, at most 16                     | `tune --max-runs 5`                        | All projects and profiles of this machine              |
| A busy machine              | 60% of the time                   | `tune --max-pressure 90`, 0 for no limit   | This machine. Above it, nothing new starts alone       |
| Tickets that land together  | 2 or 3, at most 5                 | `init --chain 4`, 1 for none               | One project on one device                              |
| Decisions that wait for you | 5                                 | `init --max-decisions 10`, or with `tune`  | Your account. Beyond that, nothing new starts          |
| Questions of a ticket       | 2, at most 100                    | `admin update-project shop --questions 10` | One ticket                                             |
| Requests of a session       | 300, at most 500                  | `init --turns 200`                         | One agent session                                      |
| Length of a session         | 12 hours                          | Fixed                                      | One agent session                                      |

**How the day is shared.** The real cost of a ticket is known at its end, so each start sets its whole budget aside. With 20 USD a day and three places, two tickets run at once at 12 USD each, and three at `--budget 6`. A ticket needs at least a quarter of its budget to start. If less is left, it waits for a running one to end, or for tomorrow once the money is spent.

The amounts are API equivalents. A request already sent can go a little over: see [what the budget controls](#what-the-budget-controls).

**When the machine is saturated,** the service starts no new ticket. That is when work has waited for a free processor more than 60% of the last minute, whoever it belongs to, or for memory a quarter of that, 15%. The tickets under way go on, and the next ones start once there is room again. `status --plan` says so, and `doctor` says whether your system measures these waits. A ticket that you start yourself with `go ID` does not wait.

**A list frees your time. It is not the cheapest way to work.** Each ticket is a session that reads the project again. The same changes asked for in one conversation cost less.

### One list for several people

On a [shared store](cloudflare.md), several machines can work through the same list. Each free machine takes the next ticket. [Watch a team share a list](https://moukrea.github.io/ClaudeRelais/en/#list).

1. **An administrator, once,** lets the checks approve and opens the places.

   ```sh
   claude-relais admin update-project shop --approval checks --parallel 3 --profile team
   ```

   `team` is the name of the shared store on their device. Without `--parallel`, one ticket runs at a time for the whole team, and the other machines wait.

2. **Each person, on each device,** runs these commands in their own clone, once signed in to the store. They are those of the [set-up on one machine](#set-it-up-on-one-machine), with two additions. The first line makes the shared store the active one. With `--take-offered`, the device also takes the tickets offered to everyone.

   ```sh
   claude-relais profile use team
   claude-relais setup --dedicated
   claude-relais init --project shop --check 'npm test' --auto-start --day-budget 20 --merge push --take-offered --accept
   claude-relais verify
   claude-relais service install
   loginctl enable-linger
   ```

3. **A manager** of the project offers the tickets and launches them. In chat, say “Offer these tickets to everyone and launch them.” At the terminal, `--assignee '*'` offers a ticket, with `ticket` or `edit`, and `launch` asks for its start.

**Who takes what?** A device takes the tickets of its own person first, then those offered to everyone. Two devices never work on the same ticket: the first one gets it, and the other is refused before any work and goes on with the next. The ticket then carries the name of the person whose device took it. A ticket assigned to one person starts only on that person’s devices.

- **Your access, your quota.** `--take-offered` runs here what others wrote, which is why `--accept` is required. For the same reason, only its assignee or a manager can launch a ticket.
- **The result must reach the others.** The setting is refused if this device keeps its deliveries to itself: add `--merge push`, or `--delivery github` or `gitlab`.
- **Your unpushed commits stay yours.** An offered ticket starts from what the remote has, not from what this device adds to it.
- **Questions** go to whoever holds the ticket. Its author can answer them too, or send a delivery back with what to fix, and the work goes on where it is.
- **A delivery that waits for approval** alerts its author and whoever holds it. The managers get no alert: they find it in the **Inbox** of the dashboard.
- **A day has a limit on each device.** Two devices with `--day-budget 20` can spend 40 USD together.
- **Nobody has to be a second person.** Whoever did the work can also approve it. To require someone else, protect the branch on your Git host.

**A device goes silent.** After ten minutes its place is free for another ticket. Its own ticket stays with it, since the work is there, and `status --plan` says “no sign from its device”. The device takes it up again when it comes back. To hand the ticket over without waiting, a manager runs

```sh
claude-relais stop ID      # take the work away from the silent device
claude-relais release ID   # give the ticket back, no longer launched
claude-relais launch ID    # the next free device takes it
```

The work starts again from the base. What the silent device had not delivered stays on it. If the ticket was assigned to one person, add `claude-relais edit ID --assignee '*'` before `launch`.

**Give each device a clear name**, the one the others read in the list: add `--label "Office desktop"` to `login`. If your store uses a private certificate authority, set `RELAIS_CA_CERT` to its PEM file before `login` and `service install`. To stop taking the tickets offered to everyone, run `claude-relais init --no-take-offered`.

### Stop one ticket or everything

| What you want to stop                   | Command                | What happens                                                       |
| --------------------------------------- | ---------------------- | ------------------------------------------------------------------ |
| A ticket that has not started           | `launch ID --off`      | It stays written and no longer starts                              |
| A ticket that runs                      | `stop ID`              | Its session ends and its work is kept. `go ID` resumes it          |
| The starts of a project, on this device | `init --no-auto-start` | What runs goes on to its end                                       |
| All the starts of this device           | `service remove`       | What runs goes on to its end                                       |
| All the starts, on every device         | `admin pause`          | See below. `admin pause --off` lifts it. Only an administrator can |

**A pause is not an emergency stop.** It holds every start and every resumption. Answers, notes and corrections are still recorded, and the work they free starts when the pause ends. But a session that already runs goes on to its end. If its work passes the checks and needs no approval from a person, it is still pushed, merged and deployed. If it needs another session, for a fix or a review, that session is refused. The ticket then stays paused until you run `go ID`, after the pause.

To stop everything now, run `admin pause`, then `stop ID` for each ticket that `status --plan` shows as `Runs`. `status`, `status --plan` and the dashboard show the pause. `service status` does not.

### Turn it off

In each project, on each device:

```sh
claude-relais init --no-auto-start --no-take-offered --merge person --deploy ''
```

Keep these options in one command: a deployment without a merge is refused. If you had set a merge command, add `--merge-command ''`.

Then, for the project and for the machine:

```sh
claude-relais admin update-project shop --approval person   # a person approves again
claude-relais service remove                                # nothing starts here any more
claude-relais setup --standard                              # agents ask for permissions again
```

## 7. Measure, tune and back up

### See what was used

Ask “How many tickets needed a reply this week? How many tokens did resumes use, including cache reads?” The dashboard under **Usage → Questions and resumes** counts blocking questions, stops for too many questions and tickets delivered after a question. Requests between projects and the steps of a plan are counted separately.

A measured resume is the first implementation or planning run after a reply to a blocking question. It can include several requests and work on the code. These tokens and the API equivalent are already included in the ticket total. Date filters use the ticket creation time.

```sh
claude-relais usage --days 30
claude-relais usage ID
claude-relais usage --session UUID
claude-relais usage --audit --days 7
claude-relais usage --audit --session UUID
claude-relais usage --relais --days 7
claude-relais stats --space Product --days 30
```

Choose one view per question. Their scopes overlap: never add them together.

- **`usage`** reads the transcripts available on this device and counts each request once. It separates the main conversation from subcontexts and suggests the cache duration that would have cost less. `usage ID` limits it to a ticket.
- **`usage --audit`** gives the share of requests at or above 100,000 tokens and the number of returns after an hour. It ranks text outputs by tool family. It points out those above 8,000 characters, and exact repeats of at least 1,024 characters per family and session file. It compares hashes in memory and leaves non-text parts out. It shows and sends no content, path, server name or command. A second read may be necessary after a change or a compaction.
- **`usage --relais`** splits the use of this device and profile between conversations, direct sessions, subcontexts, express, plans, implementers, reviews and consultations. It counts completed calls by start date, from the counters written when each conversation closes and the `runs.jsonl` of the tickets. A resumed conversation does not count its earlier launches again. Subcontexts follow their parent. An interrupted conversation can be missing. A dash means that the price is not confirmed, so a sum can cover a part of the requests only. `--project catalog` keeps the tickets of that project and the conversations opened from it, without those opened from a parent folder. The counters stay on this device. `--json` gives the detail without the text of messages.
- **`stats`** groups the work of the tickets created during the period. Costs are API equivalents reported by Claude Code. A sudden stop can leave some out.

`claude-relais triage --project catalog` looks at the open tickets themselves: possible duplicates, tickets untouched for a week, devices that went silent.

**Suggested replies.** After each reply from the second one on, Claude Code can read the whole conversation again to suggest your next message in grey. These requests are paid like the others. Relais turns them off in its conversations, except with `--direct`. To keep them, set `"promptSuggestionEnabled": true` in your Claude Code settings or launch with `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=true`.

**On this device**, in the local dashboard, shows token totals by role. The filter uses the session start date. The conversation that opens the dashboard is included if its transcript is available. Only a browser signed in from the device of the local owner sees these totals. They are not sent to the shared store.

In `stats --json` and **Usage**, `inline` counts verified edits supplied in chat without another implementation call. `tried` counts tickets with a patch attempt. `fallback` counts those that also needed tools, including retries. The rate is `fallback / tried`. `single` counts delivered tickets with one request and complete measurements. A ticket sent straight to tools does not count as a fallback. Compare periods with similar pending work.

`partial` counts tickets with a run whose final cost is not known. Relais reads the cost from the status line of Claude Code, then from the total Claude Code writes when the session closes. Without either, it estimates the requests left out from the cost of the others and marks the run as incomplete. Finished work goes on to its checks. A crash or network failure can also leave a cost unknown: inspect `runs ID` and local logs before retrying. The server receives no transcripts.

### Tune the cache and the context

```sh
claude-relais tune   # the current settings
claude-relais tune --ttl 1h --subagent-ttl 5m --lead-output 30000
```

**Cache.** The duration that `usage` suggests is the one that would have cost less. An hour costs more to write. With five minutes, the whole context is written again after each longer break. `measure` means the two are too close to call, `insufficient` fewer than 30 intervals. Breaks over an hour benefit from neither. When the other duration would have cost less, `usage` names the setting of Claude Code to change.

**Context window.** The default window for automatic compaction is 300,000 tokens in the conversation and 250,000 for agents. On Haiku 5.5 it is 130,000, because that model charges a higher rate past 100,000 tokens. A shorter window you chose with `/autocompact` is kept, model by model. A longer window can postpone a summary on related tickets. It also leaves more context to read on later turns. Check the effective value with `claude-relais --dry-run`: `window` is the one of your current model, `windows` lists the others. Compare total usage over the same work.

**What wins.** `tune` applies to the selected profile, and the settings of a project replace it. Claude variables already exported can take precedence in chat: check `--dry-run`. Without `--ttl` or `--subagent-ttl`, the cache durations chosen in the settings of Claude Code apply, with `promptCacheTtl` and `subagentPromptCacheTtl` or their variables in `env`. With no choice there either, the cache of the conversation lasts an hour. The one of its subagents lasts five minutes, or an hour if the last ones of this folder waited for builds or other agents enough for it to cost less: Relais compares both prices when it opens, from the end of their transcripts. A subagent whose file asks for five minutes keeps them.

Adjust `--lead-window`, `--worker-window`, `--worker-output` and `--max-chars` one at a time. `default` in place of a number or a duration leaves it to Relais again. See [Claude Code variables](https://code.claude.com/docs/en/env-vars) and the [CLI reference](https://code.claude.com/docs/en/cli-reference).

### Files and backups

Relais keeps everything in `$RELAIS_HOME`, or `$XDG_STATE_HOME/claude-relais`, or else `~/.local/state/claude-relais`. Each profile has its own folder under `profiles/`. [What each file holds](#use-it-on-one-machine-only) is the same for all, but the tickets of a shared store are on its server.

Logs, diffs and worktrees can contain private code. Keep them out of source control.

**The worktree of a delivered ticket is deleted a day after its delivery.** It is only a whole copy of the project: the work is delivered already, and its branch stays in your clone. `diff ID` still shows the change, and `git switch relais/PROJECT/ID` opens it there. What Git ignores goes with the worktree, such as a build, a local `.env` or another repository cloned in an ignored folder.

| Command                              | What it does                                                          |
| ------------------------------------ | --------------------------------------------------------------------- |
| `claude-relais tidy --dry-run`       | Says which ones would go and the room they take, and why others stay  |
| `claude-relais tidy`                 | Deletes them now                                                      |
| `claude-relais tune --tidy-after 72` | How many hours before Relais does it by itself, 24 at first, 0: never |

Relais looks for them every six hours, from its service or when you open a conversation. A worktree stays when:

- it holds changes that no commit has, or is no longer on its branch
- Git cannot read all of it, or was told not to look at some of its files
- a program has its current folder there, or a disk is mounted in it
- another worktree is inside it, or the rest of its bundle is not delivered yet
- it shows the last delivery, and your project folder does not have it yet
- it has submodules that were fetched, or you locked it with Git

A ticket retired without being delivered always keeps its own. `claude-relais doctor` says how many there are, how many were deleted, and the room left on their disk.

For a local profile, `claude-relais store backup` copies the tickets while Relais runs. See [how to back up, restore and move](#use-it-on-one-machine-only). The copy also contains the fingerprints of your access keys: encrypt it and restrict who can read it. Try a restoration in a separate `RELAIS_HOME` first. A shared store has [its own backups](cloudflare.md#5-operations-and-backups).

### Environment variables

Set them in the shell that starts Relais.

| Variable                                                                   | Effect                                                                                                                    |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `RELAIS_HOME`                                                              | Folder where Relais keeps everything                                                                                      |
| `RELAIS_PROFILE`                                                           | Profile to use, unless `--profile` names another one                                                                      |
| `RELAIS_LANG`                                                              | Language: `en`, `fr` or `system`. `--lang` goes before it                                                                 |
| `RELAIS_DEVICE`                                                            | Name of this device when it signs in, unless `login --label` gives one                                                    |
| `RELAIS_CA_CERT`                                                           | PEM file of the certificate authority of your shared store, if it is a private one                                        |
| `RELAIS_BIN_DIR`                                                           | Folder where the installer puts the program, `~/.local/bin` unless you say otherwise. An update keeps the folder it finds |
| `RELAIS_TERMINAL`                                                          | [Where the agents open](#work-in-the-agent-terminal): `tmux` or `jaunt`                                                   |
| `RELAIS_QUESTIONS`, `RELAIS_NOTIFY`, `RELAIS_STATUS_LINE`, `RELAIS_REVIEW` | [Where questions, alerts and approvals appear](#5-answer-review-and-deliver)                                              |

The [service](#6-let-a-project-run-on-its-own) keeps the values that `PATH`, `LANG`, `CLAUDE_CONFIG_DIR`, `RELAIS_HOME`, `RELAIS_LANG` and `RELAIS_CA_CERT` had when it was installed. It does not see your other variables. After a change, run `claude-relais service install` again.
