# Using Claude Relais

[Français](guide.fr.md) · [Illustrated guide](https://moukrea.github.io/ClaudeRelais/en/) · [Install](../README.md#install) · [Teams](cloudflare.md) · [Design](proposal.md) · [Benchmarks](benchmarks/README.md)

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

The terminal and browser follow your system language with an English fallback. The theme follows the system with a dark fallback. Open settings to change the language, theme or accent colour.

## 2. Daily use

- [A ticket in the conversation](https://moukrea.github.io/ClaudeRelais/en/#in-chat) follows a failed check through correction and local approval. [The delegated walkthrough](https://moukrea.github.io/ClaudeRelais/en/#start) shows an agent working separately while you keep your draft.
- [The other walkthroughs](https://moukrea.github.io/ClaudeRelais/en/#demo) cover [a sensitive file with a plan and a review](https://moukrea.github.io/ClaudeRelais/en/#protected), [a typo](https://moukrea.github.io/ClaudeRelais/en/#express), [an agent's question](https://moukrea.github.io/ClaudeRelais/en/#remote-reply), [an approval from the dashboard](https://moukrea.github.io/ClaudeRelais/en/#review), [a ticket without code](https://moukrea.github.io/ClaudeRelais/en/#report-ticket), [two linked projects](https://moukrea.github.io/ClaudeRelais/en/#cross-project) and [a team](https://moukrea.github.io/ClaudeRelais/en/#team).
- [Eight related tickets](https://moukrea.github.io/ClaudeRelais/en/#measured-cost) shows the cost with and without Relais in the latest trial. See the savings or extra cost for each ticket. The [archive](benchmarks/README.md) keeps older versions and simulated pauses.

A walkthrough plays once by itself and waits while the pointer rests on it. **Next** and **Previous**, the marks between them or ← and → move one step at a time. Without motion or without JavaScript, the same steps read as a numbered list. You can also [compare two checkouts](https://moukrea.github.io/ClaudeRelais/en/#checkout), [see where a question reaches you](https://moukrea.github.io/ClaudeRelais/en/#question-routes) and [set up the joint check](https://moukrea.github.io/ClaudeRelais/en/#joint-check).

From the workspace

```sh
cd ~/Code/Studio
claude-relais
```

> Which projects need a decision from me? Don't start anything.

From a project or a subdirectory

```sh
cd ~/Code/Studio/shop/src
claude-relais
```

> Fix src/price.js so a zero price stays zero and a missing price returns null. Run the existing tests without changing them.

The orchestrator can answer, save a draft or create and run a ticket. It interprets your request. The launcher also rejects common instructions to avoid starting work. Use `--no-delegate` to disable dispatch through conversation tools. No prefix or `--delegate` flag is required.

A message can start one job or confirm a group while its reply runs, or within 15 minutes. A plain “yes, go ahead” starts what the previous reply proposed. Its draft must be new, unchanged and created from that message in the same session. Any other job in the message is saved as a draft for you to start next. Say “Start it” after seeing a draft, or refer to its subject. For example, “Find the price fix and resume it.” Relais looks up the number. For independent projects, it can propose two or three parallel jobs with their combined budget for confirmation. The project budget covers its ticket work. The conversation costs extra.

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
| Open the illustrated guide                                   | `claude-relais guide --open`    |

The default mode loads the Relais plugin, ticket tools and explicitly configured MCP servers. It limits user plugins that can be disabled to the configured keep list. The local journal normally records prompt hashes and metadata. Your last message is kept on this device until the next one, so that a correction reaches the agent word for word. So is a reply that proposes work. A local ticket opened by the conversation keeps the words that asked for it. Claude Code manages its own transcripts independently.

### What an agent can do

An agent that implements, reviews, plans or answers a consultation is an ordinary Claude Code session opened in the ticket worktree. It has the shell, skills, the project's rules (`CLAUDE.md`, `AGENTS.md`, `.claude/`) and the repository memory. It loads the same plugins and MCP servers as the orchestrator: those of `--plugins` and `--mcp`. Relais gives it the ticket and the working folder. It does not replace the Claude Code harness.

A new session first pays for the description of its tools, so it starts without those a ticket has no use for: `Artifact`, `AskUserQuestion`, `ListAgents`, `ReportFindings`, `ScheduleWakeup` and `Workflow`. `Artifact` alone is half of that description. A ticket that mentions an artifact gets that tool back. `--tools Artifact` keeps it for a whole project, `--tools '*'` keeps them all. A reviewer gets the reading tools and the shell, without skills.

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

**What the agent reads.** By default an agent receives the ticket as you would have typed it: the title, the criteria, the expected files, what was said on the ticket, and the closing messages of up to three tickets delivered before it on the same subject. Relais adds three sentences: stay on this branch without pushing, how to ask you a question, and how to close. No plan, no test to write first, no format for the answer, no extra tool. Its last message is the summary of the delivery, and what the next ticket on the subject will read.

**What runs without a model.** Once the session has ended, Relais commits the work, runs the checks and reads a failure before it calls anyone. A test that already failed on the base, or that passes twice when its file is played again alone, is noted on the ticket and stops nothing. Only a new failure goes back to the agent, in the same session. Comparing requires a runner that prints the name of each failed test and ends on its count, as Node, Jest, Vitest, Playwright, pytest, unittest and cargo do.

A suite that stops before that count, killed or stuck, says nothing sure about the work. Relais plays it once more, then plays the files of the failures it printed. With no new failure confirmed, the ticket stops for you with the last line and the path of the log, and no agent is called. `claude-relais recheck ID` plays the checks again without a model once the machine is free.

**Who reviews.** The launcher decides from the change itself: a second agent reads it when it touches a sensitive path, or when an agent changed more than 400 lines of code. Tests, documentation, lock files and files marked `linguist-generated` do not count, and the reviewer gets only the names of the generated ones, unless they are sensitive. What the conversation wrote itself is shown to you before you approve it, whatever its length: a second reading costs as much as a small ticket, and Claude Code alone makes none. `--review-lines 400` has those changes read as well, and `--review-lines default` goes back. Where the checks approve on their own, nobody would see the change: there the 400 lines apply to all of them, and a sensitive change is read even with `--review never`. A reviewed delivery waits for your approval. When you correct a change made in the conversation and its sensitive files stay as they were, the review they had is kept, with the commit it was given on.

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

A long ticket, above 9,000 characters, goes through a file the agent reads itself: Claude Code truncates what a hook supplies at 10,000 characters. The six latest entries of the thread are quoted, 500 characters each, and the file that holds the whole thread is named. A session that resumes receives your answer and the notes added while it was stopped, nothing else.

On the guided path an answer is read wherever the session wrote it in its last message. A session that ends without it is asked once, in the same conversation. A plan or a review above 1,600 characters, or a summary above 2,000, is cut with a closing note that says so. None of these stops a ticket whose work is done.

**Direct tools can change the current checkout**, including with `--no-delegate`. When the conversation starts to edit the files of a project there without a ticket, Relais reminds it once per message to open one. It can repeat the edit when that is what you asked for. Only runner-managed tickets get separate worktrees and delivery checks. On a dedicated device that opted in, every Relais session uses `--dangerously-skip-permissions`. Run `claude-relais setup --standard` to restore standard permissions for future sessions on this device. Test command isolation has its own setting.

### Work in the agent terminal

With Jaunt’s rich view enabled, open it on the orchestrator or a running agent just as you would with `claude`. Start in a fresh Jaunt shell. A session already running under an older Relais binary keeps that version until it exits. No extra launch flag is needed.

Start `claude-relais` directly in a Jaunt terminal. A delegated job opens its own Claude Code tab, labelled with the ticket number and role. A small edit supplied in chat needs no extra session. When you need the actual agent, switch to its tab while it is running. You can type a correction there. Follow-up turns use the same job budget.

Outside Jaunt, Relais creates interactive sessions on a separate tmux server. Say “Open the agent terminal.” Relais opens a desktop terminal when possible or prints the exact command. `tmux -L claude-relais list-sessions` lists active agents. Detach with **Ctrl+B**, then **D**. Closing an agent terminal interrupts the work. On completion or a blocking question, the agent exits. Answer the ticket in [Questions](#5-answer-review-and-deliver).

- **Standard permissions** keep Claude Code tool prompts. A notification and status line point to the tool and terminal. Check the request in the agent’s terminal and accept or deny it there. Silence never grants access.
- **Dedicated mode** adds the local bypass to every Relais session. Jaunt still controls who can open tabs. A refusal pauses the launch. Fix that permission in Jaunt or start a new session from a regular terminal.
- **Backend selection** is automatic. `RELAIS_TERMINAL=tmux` forces tmux. `RELAIS_TERMINAL=jaunt` requires an active Jaunt conversation. Keep tmux available if you want to resume after closing the original Jaunt session.

### What the budget controls

Every role runs interactively. Claude Code’s [CLI reference](https://code.claude.com/docs/en/cli-reference) limits its built-in request and dollar caps to print mode. Relais uses local transcript events and reported cumulative cost. It counts only new requests after a resume and stops on a missing final cost. A tool call or response in flight can exceed the threshold. Neither a ticket cap nor the benchmark threshold is a hard billing ceiling.

The budget covers ticket execution. A conversation and any explicitly confirmed read-only consultation are separate. The dollar figures are API equivalents. They do not predict your subscription quota. Inspect `claude-relais runs ID` and `claude-relais usage --relais` if the client stopped unexpectedly.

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

**Use a different profile in each folder.** In a linked project or registered workspace, ask “Remember this profile for this folder.” Verify the path, active profile and destination. Reply **Confirm this profile** within five minutes. Ask to forget the preference to reverse it. These choices are stored under `$RELAIS_HOME/folder-profiles` on this device. They do not travel with the repository or change open sessions.

For terminal setup, use `claude-relais profile pin team` at the exact linked root and `claude-relais profile unpin` there to remove it. `--profile NAME` takes precedence over `RELAIS_PROFILE`, then the closest saved root, then the device default (`profile use NAME`). A signed-out pin needs a new login or explicit removal. `profiles` lists the effective profile, device default and matching root. [See the examples](https://moukrea.github.io/ClaudeRelais/en/#storage).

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

Discovery looks at direct children and skips linked Git worktrees. For different commands or deeper repositories, run `init` in each clone. New projects inherit the nearest registered workspace. An existing shared project keeps its stored workspaces. An administrator can replace the list with `admin update-project catalog --space Product,Studio`.

The closest root wins. A project conversation follows you into subdirectories. A workspace conversation sees accessible projects in this workspace linked under its folder, excluding nested workspaces. A legacy parent can be inferred when its directly linked children have exactly one workspace in common. Bind an ambiguous parent explicitly. Preview detaching a local root with `space detach Studio`, then use `space detach Studio --apply`. Projects and tickets are retained.

`status`, `inbox`, `stats`, `triage` and `dashboard --open` filter by project or workspace. Add `--global` for the entire profile or `--project catalog` for a specific project. You can change filters in the dashboard. For a run without a ticket number from a workspace, specify the project.

A project session follows its own tickets. A workspace session can follow all accessible projects linked here. Ask “Follow the Exports topic too” to get those updates in this chat. For optional terminal control, use `--name Exports` for a conversation and `--topic Exports` for a ticket. On-screen alerts and model summaries are independent.

| Option for `init`        | Effect                                                                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--check`                | Fast command. `{tests}` stands for the test files the change touches: `node --test {tests}`                                                                                                       |
| `--regression`           | Full check, required for bundles, automatic delivery and a check with `{tests}`                                                                                                                   |
| `--prepare`              | Offline setup. Leave tracked files unchanged and create no unignored files                                                                                                                        |
| `--test-paths`           | Additional test directories, alongside common conventions                                                                                                                                         |
| `--sensitive`            | Comma-separated paths always reviewed, then approved by you. A folder covers all it holds, and patterns work: `src/**/auth`, `*.sql`. CI, infrastructure, `auth` and dependency files already are |
| `--budget` and `--turns` | Cumulative ticket budget in API-equivalent USD and request threshold per agent session. Defaults are $12 and 300: the budget is what holds a long ticket back. Start lower                        |
| `--timeout`              | Seconds per check                                                                                                                                                                                 |
| `--max-decisions`        | Pending decisions for your account before this project pauses new starts. Default 5                                                                                                               |
| `--review-all`           | Require human delivery approval, the default                                                                                                                                                      |
| `--auto-land`            | Permit low-risk local integration with regression checks, sensitive paths, no assumptions and no visual requirement                                                                               |
| `--delivery integration` | Local integration branch. Use `github` or `gitlab` for explicit publication after approval                                                                                                        |
| `--no-patch` / `--patch` | Disable or enable the one-request express attempt                                                                                                                                                 |
| `--sandbox`              | Run checks with Bubblewrap in `/work` without network or home access. `localhost` resolves there, for a test that starts its own server                                                           |
| `--trusted --accept`     | Run the recipe outside the sandbox. Reserve this for code you control                                                                                                                             |

**A long suite.** Give the suite to `--regression` and aim `--check` at the touched tests. The agent hears of a first failure within seconds, while its cache is warm, and the suite runs only once these pass.

```sh
claude-relais init --project catalog \
  --check 'node --test {tests}' --regression 'node --test'
```

**A session that hangs.** An agent may work for hours: only its budget and `--turns` bound it, and twelve hours in any case. After half an hour without a sign, or three times `--timeout` if that is longer, Relais stops the session and resumes it once where it was. If it hangs again, the ticket waits for `go ID`.

**A long command of the agent.** A cache of five minutes would expire during it, and the whole conversation would be written again. After 3 min 45, the command goes on in the background. While it runs, a one-word turn every 3 min 45 keeps the cache, eight times at most. A server left running does not hold the result back: after half an hour, Relais takes the last message as the answer. The ticket shows how many of these turns it needed. None happens while a ticket waits for a person.

A failure in the suite is then checked on its own files: played twice alone, then once on the base. The whole suite never runs on the base when the runner names the file of each failure.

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

The conversation can handle a single ticket with project checks itself (`route=here`, `proof=command`). Relais claims the ticket and prepares an isolated Git worktree. The same conversation edits files there, and its shell stays in that folder. It can reuse what it already read. You can ask for this in plain language without naming a route, model or effort.

On a local profile, in the folder of one project, the ticket opens without a tool call. Relais names the place of the coming worktree under your message, and the first command that mentions it creates the ticket and the folder before it runs. Your words are its criteria. When your message answers a proposal, that proposal is added. The title given with the command names the commit. Without it, or for a correction, the reply ends with a “Commit: …” line. Ask for another title and only the name of the commit changes: its checks are not run again. In plan mode the ticket opens once the plan is accepted. The conversation writes the ticket with the `draft` tool when your message names a model, an agent, a review or several tickets. It also does so on the shared service, where other people read it, for guided or sealed projects, for a project without checks or whose commit and branch names use `{external}`, in a conversation started with `--full`, and in a folder that holds several projects.

When the conversation ends its reply, Relais runs the configured checks on that worktree. A failure returns its output and the same worktree to the conversation for correction. After the checks pass, Relais records the commit, arranges any required review and shows the diff, checks, commit and target under the reply. This takes no further model request. A new review session can still incur costs. The conversation’s requests count towards conversation usage, outside the ticket execution budget.

A question in the last paragraph of a reply waits for your answer before anything is checked or committed. When the change left background work running, the conversation decides once whether to wait for it. Interrupt with Escape to stop the checks and go on with the same worktree. Changes that are not delivered yet are delivered at the end of a later reply. A long change shows a link to its full review instead of the diff. A message you send before the change appears approves nothing. Say “don’t commit” and no ticket opens: the change is made in the project folder. Said during a ticket, it keeps the change in its worktree until you ask for the commit. Projects whose checks approve on their own keep an explicit step: the conversation calls `manage finish`, because finishing also integrates.

For an independent task you want to leave running, ask for background work. Relais can start a separate session in its own worktree. A different model, an independent investigation or a series of steps can also justify a separate session. For effort alone, use `/effort` in the conversation.

For several pieces of one job to be done in parallel, just ask. The conversation opens one ticket and hands the pieces to Claude Code’s own subagents. Their copies start from the ticket worktree, so they include what Relais has already delivered. The result is one change, one set of checks and one approval.

### A small independent fix

```sh
claude-relais quick "Keep zero" --scope src/value.js \
  --criteria "Return 0 for zero and null for a missing value" \
  --budget 0.50 --dry-run
```

The preview creates no ticket or worktree. Remove `--dry-run` to run, or use `--no-run` to save a draft. Give exact paths. Without `--criteria` the title becomes the acceptance criterion.

**Reuse a small edit from chat.** On a dedicated machine, a short request naming one source file may send that file to the orchestrator at prompt time. Use `shop/src/price.js` at the workspace root or `src/price.js` in the project. The file must be clean, tracked, at most 1,800 bytes, outside sensitive and test paths and identical to the ticket base. Ambiguous names, likely credentials, overlapping tickets or applicable `CLAUDE.md` and `AGENTS.md` files skip this shortcut. These filters cannot identify every secret. Use `init --no-patch` to disable both shortcuts, or standard permissions to disable automatic file hints.

Relais keeps the proposed edit off the ticket service. It checks the commit and the exact original fragment again in the worktree and runs the normal project checks. If the base changed or a check fails, the same ticket can use its remaining budget to try a separate patch or tools. This step does not reduce the conversation to zero tokens.

The one-request path receives up to five short tracked files and applicable conventions. Each replacement must match exactly once. If the input or response is unsuitable, the implementer with tools can take over the same ticket with its remaining budget and checks. `--proof tests` uses tools directly to write a failing test.

### A larger change

```sh
claude-relais ticket "Filter results" \
  --criteria "Keep the list on empty input and ignore accents" \
  --scope src/search.js --scope tests/search.test.js \
  --proof tests --topic Search --priority 1
claude-relais go ID --dry-run
claude-relais go ID --budget 2
```

Replace `ID` with the returned `R-…` number. Add `--start` at creation for immediate execution. `--background` returns control and prints the log location. `--scope src/file.js:80-120` selects an excerpt. It does not impose a line-level Git restriction. It is optional: without it the agent finds the place itself.

- `command` requires a configured local check. `regression` requires the regression command.
- `report` is for work whose outcome is a text: an analysis, an investigation, a comparison, a decision to prepare. The session works as usual and changes no file. Its report, up to 12,000 characters, is read in chat, in the dashboard or in the local file Relais names. Your approval closes the ticket: nothing is committed, checked or delivered, and the project needs no check command. A session that changed a file is refused: open a ticket with checks for that change.
- `tests` requires a failing test before the fix and freezes those test files for subsequent work. It takes the guided path and costs more. Agents write the tests a change calls for without it.
- `visual` keeps available automated evidence and requires human inspection.
- `--risk high` requires an independent review and commit approval, and a plan approval on the guided path.
- `--depends ID1,ID2` waits for deliveries. A same-project local integration must be available on this device. `--external` records a reference without syncing.
- A manager can assign with `--assignee account` or [offer the ticket to everyone](#one-list-for-several-people) with `--assignee '*'`. Priority 1 precedes 2 and 3.

### Multiple tickets

```sh
claude-relais launch ID1 ID2     # or launch --all: yours, and those offered to everyone if you manage the project
claude-relais status --plan      # what runs, what starts next and what each of the others waits for
claude-relais launch ID --off    # changed your mind, as long as nothing has begun
claude-relais go
claude-relais queue --project catalog --limit 3 --budget 2
```

In chat, say “Launch these tickets” or “What is in the queue?”.

`launch` asks for the start of a ticket, or of a whole bundle. If the project [starts its tickets alone](#let-a-project-run-on-its-own), your device then takes each one when its turn comes. Otherwise you do: `go` without an ID starts the next one, and `queue` several in a row with a shared budget. It stops at a decision, at the batch limit or when nothing can start. Both take your own tickets first, then those offered to everyone if [their result reaches the others](#one-list-for-several-people).

Changing what a ticket asks for withdraws its start: ask for it again with `launch`. Claude does so by itself when it corrects a ticket it has just written and launched for you.

**Whose turn is it?** The same rules hold for the service, `go` and `queue`:

- What an outage or a crash has cut comes first, and goes on in its own session.
- Priority comes next, then age. A ticket lends its priority to those it waits for: what an urgent one needs is done first.
- A ticket that depends on others starts once they are delivered, on whichever device that happens.
- Two tickets that change the same files do not start side by side. Relais compares what they name with `--scope`, a file with the folder that holds it included. Without `--scope` there is nothing to compare: the conflict, if any, is settled at delivery.
- At first, one ticket of a project runs at a time. `claude-relais admin update-project ID --parallel 3` opens three places, for everyone together.

These rules hold nothing back when you name a ticket: `go ID` starts it at once, unless a dependency or a place is missing.

**One ticket or several?** Each of these tickets is a session of its own, which reads the project again. What touches the same files, or comes one after the other, costs less in one ticket, even a long one: it takes 24,000 characters and 64 files. Make several when they can run side by side, go to different people or be delivered apart. The conversation groups what you ask it to leave running in that way, unless you want one ticket for each subject. [In our measurements](benchmarks/README.md#a-list-left-to-two-devices), a release of thirteen changes shared by two devices cost $7.52 and $8.26 as thirteen tickets, $5.23 and $5.52 as four, $3.87 as three and $3.41 as two. Done in a single conversation, it cost $2.48 and $2.87. Every criterion was met each time.

For a single delivery, adapt the [sample bundle](../examples/bundle.json) to your project, save it as `bundle.json` and run the following commands. You can use `go ID --manual` on an individual step.

```sh
claude-relais bundle ./bundle.json --project catalog
claude-relais bundle ID --start --budget 3
claude-relais bundle ID
```

A bundle creates two to twelve tickets together. Its ID is the last ticket's number. Steps advance in order on one device and a local bundle branch. An assembled step is available to the next step. Only the final ticket can be an external dependency. It carries the complete diff, assumptions, regression check and delivery. Resume with `bundle ID --start` after a decision. Use dependent tickets across repositories.

### One list for several people

On a [shared store](cloudflare.md), a ticket belongs to one person, or is offered to everyone. A manager offers it with `--assignee '*'` and asks for its start with `launch`. In chat, say “Offer it to everyone and launch it”.

```sh
claude-relais init --auto-start --day-budget 20 --merge push --take-offered --accept
```

A device set up this way takes the offered tickets too, after those of its own person. The ticket then carries their name, and the other devices go on with the next one: no ticket is done twice. `release ID` gives it back to everyone.

- **Your access, your quota.** `--take-offered` runs here what others wrote, which is why `--accept` is required. For the same reason only its assignee or a manager can ask for the start of a ticket.
- **The result must reach the others.** The setting is refused if this device keeps its deliveries to itself: add `--merge push`, or `--delivery github` or `gitlab`.
- **Your unpushed commits stay yours.** An offered ticket starts from what the remote has, not from what this device adds to it.
- **Questions** go to whoever holds the ticket. Its author can answer them too, or send a delivery back with what to fix, and the work goes on where it is.
- **A day has a limit on each device.** Two devices with `--day-budget 20` can spend 40 USD together.
- **A device goes silent?** Its place is freed after ten minutes. Its ticket stays with it, since the work is there: `status --plan` says so, and that device takes it up again when it comes back.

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

**A question comes to you.** The agent saves its work and exits. On a desktop, [Questions](https://moukrea.github.io/ClaudeRelais/en/#question-window) opens in your browser. Select a ticket, read the recommendation and choose an option or write a reply. Nothing is selected initially. Each question keeps its own draft in that window. **Reply and resume** requests a single restart. **Send answer** only records the decision.

**Images and a sound.** A question can show up to six images and one sound of 1 MB each: PNG, JPEG, WebP or GIF, and MP3, OGG or WAV. They appear in the Questions window and on the dashboard. In chat and at the terminal Relais names the files, and `claude-relais media ID` saves them to a folder. They stay with the ticket until the question is answered. On a shared store they are sent to it, unlike your code.

**You can send some back.** Attach up to seven images or sounds to an answer or a correction on the dashboard, or with `--image` and `--sound` on `answer`, `correct` and `note`. The dashboard shrinks a photo that is too large. The agent opens them with your text, and they stay in the history of the ticket.

| Where                                                                              | What happens                                                                                                                                                         |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Jaunt or desktop](https://moukrea.github.io/ClaudeRelais/en/#question-background) | An alert points to the ticket. On Linux, Relais can use `notify-send`. A terminal alert is the fallback.                                                             |
| [Terminal](https://moukrea.github.io/ClaudeRelais/en/#question-chat)               | The status line keeps your usual information. Without a connected window, it shows the pending question and numbered choices.                                        |
| Chat                                                                               | Say “Reopen Questions” or “Reply 2 to the question about exports”. The topic must identify one visible question. Your next prompt can carry up to ten short updates. |
| [Inbox](https://moukrea.github.io/ClaudeRelais/en/#question-inbox)                 | The dashboard updates by event. Review questions, plans, checks and deliveries by topic and project, then answer, approve or send back from the ticket.              |

**While you are away.** The conversation can present a new decision in one turn. With a one-hour cache it watches for 53 minutes after each turn. It can then reply “Waiting” to refresh the cache: up to four times per message of yours while a job you follow really runs, once for a decision it has just shown you. A stopped ticket, an open pull request or an old question refreshes nothing. Each turn uses quota even if you never return. It cannot grant approval or extend an approval window. With a five-minute cache it watches for 3 minutes 45 seconds with no refresh. If you disable caching with `DISABLE_PROMPT_CACHING=1`, the status line and your next message can still carry updates.

**From the dashboard**, open the ticket, in the browser or in `claude-relais-app`. Pick a choice or write your answer, approve or refuse a plan, approve a delivery or send it back with what to fix. The page shows the commit and the number of files, never the diff: read it with `claude-relais diff ID` on the working device before you approve. Your account keeps the rights it has in a session, and the same single-use sign-in code opens the page. Once approved, the delivery runs on the working device as soon as Relais is open there with delegation, otherwise with `claude-relais land ID`. Sent back, a ticket that the [service](#let-a-project-run-on-its-own) had started goes on there by itself with your words. Any other waits for `go ID`, or for your order in its conversation. Start the page with `claude-relais dashboard --read-only` to show decisions without taking them.

**[Another device](https://moukrea.github.io/ClaudeRelais/en/#question-device)** can answer from a Relais session linked to the same store and account. The implementation always stays on the original device. Technical questions go to the holder. A project manager can settle a product decision. After an answer from another account, the holder decides when to go on. A ticket that was offered to everyone goes on by itself.

**What wakes the agent?** One local helper per profile and device receives a file event with SQLite or an authenticated WebSocket signal with Cloudflare. A managed wait can survive closing the chat. The helper checks the ticket revision, device, permissions, worktree, project checks, budget and available slots before starting work. The local helper makes no model calls. Chat turns and the resumed agent use quota. Delivery still requires its own checks and any configured approval.

If you shut down the device, lose the session or change the configuration, reopen `claude-relais` there. Relais checks pending decisions and deliveries missed in the past seven days. The saved answer stays on the ticket if automatic resumption is unavailable. You can also answer by number with `claude-relais inbox`. Enter leaves the item pending.

**Privacy settings** apply to future launches. Titles can appear in system alerts. `RELAIS_QUESTIONS=terminal` keeps choices in the terminal. `RELAIS_QUESTIONS=window` requests a local window. `RELAIS_QUESTIONS=off` disables the question preview. `RELAIS_NOTIFY=terminal` keeps alerts local to the terminal. `RELAIS_NOTIFY=off` mutes alerts and automatic opening unless you explicitly requested the window. `RELAIS_STATUS_LINE=off` preserves your original status line. The one-time link belongs to the local device. Do not share it.

**Local approval in the terminal.** For a low-risk one-line fix, Claude Code can show both lines, the file, checks and target in a form for the exact commit. For a longer text change made in the conversation, Relais can open a private read-only sheet in the local browser. Read the entire diff, checks and review there. Match the commit and destination to the form before you confirm.

The switch starts at **No**. Select **Yes** and accept to integrate locally. Relais checks the session, ticket revision, commit, worktree, settings and base again. A refusal, cancellation or timeout leaves the ticket pending. The form waits up to two minutes. You can return to the ticket in chat. Sensitive changes, binary files and publications stay outside this shortcut.

Use `RELAIS_REVIEW=chat` or `--full` for chat approvals. `RELAIS_NOTIFY=off` and `RELAIS_NOTIFY=terminal` prevent the automatic browser opening. Without a compatible form or an available browser for longer changes, review in chat. Claude Code elicitation hooks can answer forms. Use only a trusted configuration. See [MCP elicitation](https://code.claude.com/docs/en/mcp#respond-to-mcp-elicitation-requests).

**In chat**, ask to see the ticket. Answer a question with the option number or your exact reply. For a sensitive plan or a local delivery, read the single proposal and reply **yes**. For a delivery, review the complete diff, checks, commit and target. A remote pull or merge request requires **publish**. If the project uses `--merge push`, approving the integration also pushes to the remote base. A plan approval never approves delivery.

Approve in your next message in the same session. You have **one hour** from the presentation to integrate a commit on the local branch without publishing it. For a plan, report, separate human review or publication (including `--merge push`), you have **15 minutes**. After that, ask to see the ticket again. You can request a correction at any time. Describe it in one message: the agent receives your exact words, whatever their length. “Yes, and also …” approves the commit, then starts the rest. “Yes, but …” is a correction. When the conversation did the change itself, a clear correction reopens the ticket as your message arrives. “LGTM”, “ship it” or “yes, go ahead” approves a commit that stays on this machine, as “yes” does. Praise alone, such as “looks good”, does not. A short “do it” or “go” confirms the start or the action just proposed, not a commit. Review and delivery require the working device. A revised ticket or another decision can invalidate the presentation. Ask to see it again. When the base moved under a commit that stays local, Relais merges it, runs the checks again without a model and shows the new commit, which needs its own approval. For large changes, ask “Open the full review.” Inspect the private read-only sheet, including the files in the listed checkout for any binary changes. Reply “I reviewed and approve” after inspection, with a thank you or a 👍 if you like. When the commit stays local, Relais integrates it as this message arrives. With nothing else to do or to tell you, the turn ends there with one line and no model request. If you had also asked for a push, or if the reply kept something for after your approval, the conversation goes on with that. When manual review is required, delivery approval follows separately.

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
| Delivery waiting  | Inspect evidence and `diff ID` on the working device, then `approve ID --commit SHA`                                                            |
| Approved          | `land ID` on the device holding the claim                                                                                                       |
| Pause             | `stop ID`, inspect, then `go ID`. `edit ID --criteria "…"` invalidates outdated work                                                            |
| Process crashed   | The holding device notices at the next start and frees the place, or at once with `recover ID`. Edits are kept. Inspect, then `go ID`           |
| Base moved        | Ask to see it again, or stop and run `recheck ID`: the new base is taken in and the checks run again without inference. A new review may be due |
| Conflict          | `go ID`: the session of the ticket settles it. An agent whose delivery needs no approval of yours does so by itself                             |
| Hand off          | Once stopped, `release ID`. Transfer Git changes separately. Check that the previous process has stopped                                        |
| Cancelled         | `retire ID --reason "…"`. `reopen ID` restores it without starting work                                                                         |
| Repeated failure  | Read `show ID` and local logs. Fix settings or criteria. `go ID --retry` resets the red check counter, keeping cumulative usage                 |
| Quota exhausted   | Run `go ID` once Claude reports that capacity is available. The service waits, then resumes what it had started itself                          |

A question releases the project while keeping the named claim. A ticket may ask two questions, or the number set with `claude-relais admin update-project ID --questions 10`, up to 100. One more requests a rewrite. Two failed reviews stop automatic correction. Eight red checks require human intervention. With five decisions pending for your account, no other agent starts: clear the inbox, or raise the threshold with `--max-decisions` on a project or in `tune`. One agent ticket at a time works or is reviewed in a project. A ticket that waits for you holds no place, and an approved commit needs none to be delivered. Neither limit applies to a ticket that a conversation, or you with `go ID --manual`, does by hand. A store administrator opens more places with `claude-relais admin update-project ID --parallel 3`, up to 8: each ticket keeps its own worktree, and a delivery that finds the base moved takes it in and runs its checks again. A state directory allows three simultaneous ticket runs across all profiles, or the number set with `claude-relais tune --max-runs`, up to 16. Dead processes release capacity without transferring their claim.

`consult ID "Why this approach?"` starts a separately billed read-only consultation, $0.75 by default and $3 maximum. It uses a session fork when possible, otherwise the note and code. `show`, `runs`, `diff` and `note ID "…"` do not start a model. A note takes 12,000 characters, from the command line or with `note ID --file notes.md`, and also goes on a delivered or retired ticket.

**General pause.** `claude-relais admin pause` holds every launch and resumption of the store, on every device, and `admin pause --off` lifts it. It is for the administrator. Answers, notes and corrections are still recorded, and the work they free starts when the pause ends. A session already running goes on to its end, then its ticket waits. `status` and the dashboard show the pause.

### Review a large change

`review ID` explicitly starts a read-only Claude reviewer. It receives the request, the author's closing message and the change, in its first message when they fit and in a file otherwise. On the guided path it fetches the change in chunks of up to 5,500 characters, a positive verdict is accepted only after the last one was sent, and binary or oversized changes require human review. An incomplete review stays in the inbox.

After checking all files, the full diff and the evidence, choose one command on the working device. The decision is logged. Ask another reviewer where the repository requires it.

```sh
claude-relais review ID --manual --commit SHA --summary "Checked compatibility with both formats"
claude-relais review ID --manual --commit SHA --reason "Missing test for zero"
```

Manual review uses no quota. A rejection asks for a correction. A sensitive change still needs delivery approval for its hash. An intermediate bundle step can be assembled. Use `stop ID` to release project capacity when the review must wait.

### Local integration

`land` advances `relais/PROJECT/integration`. It leaves the base branch and checkout in place. Adjust these branch names as needed.

```sh
git log --oneline main..relais/catalog/integration
git diff main...relais/catalog/integration
```

A delivered commit is named like the one of a request below: by the `--commit-subject` template, else by the name the agent derived from the project's rules, else by the ticket title. Its `Relais-Ticket` line gives the ticket number. Relais does not sign its commits, even when `commit.gpgsign` is set. Where signatures are required, sign when you merge.

Merge according to your repository policy. Avoid checking out the integration branch because Relais will refuse to move it. Share Git commits separately between devices. Prefer a shared forge for dependent changes across machines.

### Findings outside the scope

The implementer can report unrelated issues. In manual mode use repeated `--finding "Precise finding"` arguments with `finish`. Findings appear in ticket details and at delivery. Anything blocking acceptance still blocks the ticket.

```sh
claude-relais status --findings
claude-relais show ID
claude-relais follow ID 1 --scope src --criteria "Show the second reminder date"
```

`follow` turns a delivered ticket's finding into one draft in the same project. A bundle follow-up depends on the final ticket. Optionally add `--title` or `--proof`. Start it separately.

### Pull and merge requests

Set `init --project catalog --delivery github` or `--delivery gitlab`. Install and sign in to [GitHub CLI](https://cli.github.com/manual/gh_pr_create) or [GitLab CLI](https://docs.gitlab.com/cli/mr/create/). Check `origin`, the local base and your permission to push a branch. Approve the exact commit before publishing.

`land ID` publishes the verified content as one commit on top of the base, under your Git identity, opens a request and records the URL. The commit subject is also the request title. It comes, in this order, from the `--commit-subject` template, from the name the agent derived from the project's rules, then from the ticket title. The published branch follows the same rule with `--branch-name`. Without a convention it is the ticket branch. A malformed name, the base itself or a name already taken on the remote is set aside. Example: `tune --commit-subject "fix: {external} {title}" --branch-name "fix/{external}-{slug}"`. `{slug}` is the title in lower case with its accents folded: “Garder le prix zéro” gives `garder-le-prix-zero`. Working commits stay on the local ticket branch. A corrected delivery replaces the previous one on its branch, only while that branch still holds the commit Relais published. A bundle keeps the history of its steps.

The repository's Git hooks do not run on Relais commits. Put their checks in the `--check` command. Sensitive changes start as drafts. `sync ID` checks for a merge of the correct commit into the intended base. By default Relais never merges a request: [`--merge`](#let-a-project-run-on-its-own) changes that. If CI or a reviewer needs a change, use `sync ID --retry --reason "Fix requested"` then `go ID`. The correction goes through checks and approval again. There is no continuous polling.

### Let a project run on its own

Four settings take the person out of one step each. All are off by default, and each stands alone.

| Step    | Setting                                                                     | What Relais then does                                                                          |
| ------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Start   | `init --auto-start --day-budget 20`, and `service install` once per machine | Starts the tickets you asked for as soon as they are ready, up to 20 USD a day for the project |
| Approve | `admin update-project shop --approval checks`                               | Approves a delivery whose checks have passed, and a sensitive one once its review agrees       |
| Merge   | `init --merge push`, or `squash`, `merge` or `rebase` for a request         | Moves the base forward on `origin`, or merges the request once its checks have passed          |
| Deploy  | `init --deploy 'npm run deploy' --accept`                                   | Runs your command after the merge, on a clean copy of the base as `origin` has it              |

A question, an assumption on the guided path and a `visual` proof still wait for you. The history says which rule approved, never your name.

All at once, for a project that pushes straight to its base:

```sh
claude-relais init --check 'npm test' --auto-start --day-budget 20 --budget 6 --merge push
claude-relais admin update-project shop --approval checks --parallel 3
claude-relais service install
```

Then ask for the start of your tickets with `launch`, or in the conversation: “Launch them”. In a team, each device can also take [what is offered to everyone](#one-list-for-several-people).

**Start.** The service works on tickets marked with `launch`, or created with `--start` for a later time, [each in its turn](#multiple-tickets). `status --plan` shows the list as it sees it. It wakes on an event, follows a changed setting at once and costs nothing while it waits. When the quota runs out or Claude stops answering, it starts nothing until the reset time, or tries again after 5 minutes, then up to an hour. It then resumes the interrupted ticket in its own session. Any session that gets an answer ends the wait. `--not-before 02:00` (or `+3h`, or `2026-12-31T02:00`) keeps a ticket for later. Each start sets aside the most its ticket may cost, 12 USD unless `--budget` says otherwise: with 20 USD a day two run at once, and `--budget 6` makes room for three. What is left of the day must cover a quarter of a usual ticket budget, or a quarter of the day if it has less. Otherwise tickets wait until what runs has ended, or until tomorrow once the day is spent. A start refused before any work, because the network was down for instance, is tried again after 1 minute, then 5, then 30, and its reason is shown.

```sh
claude-relais service install   # a systemd user service, restarted with your session
claude-relais service status    # what it may do for each project, and what is missing
claude-relais ticket "Nightly cleanup" --criteria "..." --not-before 02:00 --start
```

The device must be dedicated: otherwise an agent stops at its first permission. `admin pause` holds everything at once. An update restarts the service on the new version, and the tickets it has started go on.

**Merge.** `--merge push` goes with local delivery and only ever moves the base forward. If someone has pushed in between, their work is taken in, the project is prepared again and the checks run again. A conflict goes back to the session of the ticket. Commits you have not pushed yet leave with your own tickets, as long as the remote has none that you lack. For `--delivery github` or `gitlab`, the request goes out on the base its checks ran on, and Relais watches it for two hours. A failed pipeline pauses the ticket. A request still open after that waits for you. With `--merge person`, the service looks now and then at the requests you merge yourself, so that the tickets that follow them go on. A merge that the host refuses, or a deployment that fails after it, reaches you at once with its reason and is not tried again alone: settle the cause, then run `sync ID`.

A project that only merges through its own script adds `--merge-command 'tools/merge.sh' --accept`. Relais runs it in place of its own merge, then checks that the base really holds the work, squashed or not.

**Deploy.** The command runs outside the sandbox with your own access, which is why `--accept` is required. Like the merge command, it receives `RELAIS_TICKET`, `RELAIS_COMMIT`, `RELAIS_BASE`, `RELAIS_BRANCH`, `RELAIS_REQUEST` and `RELAIS_REPO`. One deployment runs at a time for a project, always the latest state of the base, never an older one. When it fails, the ticket stops with the end of the log: fix the cause, then `recheck ID` deploys again without working on the ticket a second time.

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

A report ticket ends with its text, after its plan on the guided path: `finish ID "Summary" --report "Text"` or `--file report.md`. `show ID` then prints the report to approve. With a text over 12,000 characters, or without that plan, `finish` refuses and leaves the ticket as it is. An agent's report that is too long is cut, and its last line says so. `ask ID "Which layout?" --choice "Two columns" --choice "One column" --image before.png` puts a question to a person, with up to six `--image` and one `--sound`.

A script can do the same through the store: see the [HTTP API](api.md).

Use `red` only with `tests`. When the frozen test itself is wrong, correct it in the worktree, commit, then run `red ID --commit SHA`: the ticket keeps its plan, its session and the proof of the first failure. Only the holder can, while no session is running. For a sensitive plan run `approve ID` then `go ID --manual`. If a review is required, `review ID` explicitly starts Claude. The manual steps above require no inference. Recipe commands still execute code.

## 6. Measure, tune and back up

Ask “How many tickets needed a reply this week? How many tokens did resumes use, including cache reads?” The dashboard under **Usage → Questions and resumes** counts blocking questions, stops for too many questions and tickets delivered after a question. Cross-project requests and workspace plan steps have separate counts.

A measured resume is the first implementation or planning run after a reply to a blocking question. It can include several requests and work on the code. These tokens and the API equivalent are already included in the ticket total. Earlier runs have no retrospective resume measurement. Date filters use the ticket creation time.

```sh
claude-relais usage --days 30
claude-relais usage --audit --days 7
claude-relais usage --audit --session UUID
claude-relais usage --session UUID
claude-relais usage ID
claude-relais usage --relais --days 7
claude-relais stats --space Product --days 30
claude-relais triage --project catalog
claude-relais tune
claude-relais tune --ttl 1h --subagent-ttl 5m --lead-output 30000
claude-relais store backup ./relais-local.sqlite --profile local
```

Choose one view per question. Their scopes overlap.

- **`usage`** reads available local transcripts, deduplicates request IDs and separates the main conversation from subcontexts. `usage ID` limits it to a ticket.
- **`usage --audit`** reports volume at or above 100,000 tokens, returns after an hour, tool families, text outputs above 8,000 characters and exact repeats of at least 1,024 characters per family and session file. It compares hashes in memory and excludes non-text parts. The ranking sends no contents, paths, server names or commands to the store. A reread may be necessary after changes or compaction.
- **`usage --relais`** groups completed calls by start time on this device and profile. It includes conversations, direct sessions, subcontexts, express, plans, implementers, reviews and consultations. It reads conversation close counters and `runs.jsonl`. Resumes exclude earlier launches. Subcontexts follow their parent. Interrupted sessions or unconfirmed prices can be missing. A dash indicates missing cost. `--project catalog` excludes workspace conversations. Conversation counters stay local. `--json` excludes prompts.
- **`stats`** groups ticket work by ticket creation date. Costs are API equivalents reported by Claude Code. A launch budget cannot guarantee the final billed amount.

**Suggested replies.** After each reply from the second one on, Claude Code can read the whole conversation again to suggest your next message in grey. In one measured run of eight tickets this added about $0.67, 8% of the conversation. Relais turns it off in its conversations, except with `--direct`. To keep it, set `"promptSuggestionEnabled": true` in your Claude Code settings or launch with `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=true`.

**On this device** in the local dashboard shows token totals by role, including the current conversation when opened from that chat and its transcript is available. The filter uses the session start date. Only a browser signed in from the local owner's device sees these totals. The Worker has no access to them. Counts on this device and ticket totals overlap. Never add them together.

In `stats --json` and **Usage**, `inline` counts verified edits supplied in chat without another implementation call. `tried` counts tickets with a patch attempt. `fallback` counts those that also needed tools, including retries. The rate is `fallback / tried`. `single` counts delivered tickets with one request and complete measurements. A ticket sent straight to tools does not count as a fallback. Compare periods with similar pending work.

`partial` counts tickets with a run whose final cost is not known. Relais reads the cost from the status line of Claude Code, then from the total Claude Code writes when the session closes. Without either, it estimates the requests left out from the cost of the others and marks the run as incomplete. Finished work goes on to its checks. A crash or network failure can also leave a cost unknown: inspect `runs ID` and local logs before retrying. The server receives no transcripts.

The suggested cache duration is the one that would have cost less. An hour costs more to write. With five minutes, the whole context is written again after each longer break. `measure` means the two are too close to call, `insufficient` fewer than 30 intervals. Breaks over an hour benefit from neither. When the other duration would have cost less, `usage` names the setting of Claude Code to change.

The default window for automatic compaction is 300,000 tokens in the conversation and 250,000 for agents. On Haiku 5.5 it is 130,000: past 100,000 tokens, that model charges five times as much. A shorter window you chose with `/autocompact` is kept, model by model. A longer window can postpone a summary on related tickets. It also leaves more context to read on later turns. Check the effective value with `claude-relais --dry-run`: `window` is the one of your current model, `windows` lists the others. Compare total usage over the same work.

`tune` applies to the selected profile. Project settings override it. Existing Claude environment variables can take precedence in chat. Check `--dry-run`. Without `--ttl` or `--subagent-ttl`, the cache durations chosen in the settings of Claude Code apply, with `promptCacheTtl` and `subagentPromptCacheTtl` or their variables in `env`. With no choice there either, the cache of the conversation lasts an hour. The one of its subagents lasts five minutes, or an hour if the last ones of this folder waited for builds or other agents enough for it to cost less: Relais compares both prices when it opens, from the end of their transcripts. A subagent whose file asks for five minutes keeps them. Adjust `--lead-window`, `--worker-window`, `--worker-output` and `--max-chars` one at a time. `default` in place of a number or a duration leaves it to Relais again. See [Claude Code variables](https://code.claude.com/docs/en/env-vars) and the [CLI reference](https://code.claude.com/docs/en/cli-reference).

Local state uses `$RELAIS_HOME` or `$XDG_STATE_HOME/claude-relais`, defaulting to `~/.local/state/claude-relais`. Under `profiles/NAME/` look for `recipes/`, `projects.json`, `spaces.json`, `topics/`, `jobs/ID/` and `trees/PROJECT/ID/`. Logs, diffs and worktrees can contain private code. Keep them out of source control. Worktrees remain for inspection. Check their state and commits before removing them.

SQLite backup creates a new private file and checks integrity. It includes credential hashes. Git branches, recipes and plaintext local secrets are separate. Encrypt backups and restrict access. Stop processes for restoration. Test in a separate `RELAIS_HOME` at `profiles/local/store.sqlite` without an old WAL. Verify with `status --global --all`. For a team, see [copying local tickets](cloudflare.md#4-link-clones-and-copy-local-tickets).
