//! All delegates are full Claude Code terminal sessions, including Express,
//! planning, review and consultation. No task text is put in the process list.
mod controller;
mod foreground;
pub(crate) use foreground::Interactive;
pub(crate) mod host;
mod meter;
pub(crate) mod tabs;
pub(crate) mod terminals;
use crate::{
    common::*,
    config::{self, State},
    git,
    mcp::Mcp,
    process::{self, Cancel},
    usage,
};

pub(crate) static LEAD_PORTAL: OnceLock<PathBuf> = OnceLock::new();
/// The code of a session that got no terminal: nothing has begun, and the next
/// one may open.
pub(crate) const UNOPENED: u16 = 425;
pub(crate) fn portal_path() -> PathBuf {
    LEAD_PORTAL
        .get()
        .cloned()
        .unwrap_or_else(|| PathBuf::from(envvar("RELAIS_PORTAL")))
}
/// Open delegates are ordinary Claude Code sessions in the ticket worktree:
/// shell, skills, project rules and the plugins and servers of the recipe.
/// The exact-replacement patch role never has tools, whatever the recipe says.
pub(crate) fn open(r: &V, role: &str) -> bool {
    !matches!(role, "lead" | "patch") && r["agents"] != "sealed"
}
pub(crate) const WINDOW: &str = "CLAUDE_CODE_AUTO_COMPACT_WINDOW";
fn window_key(lead: bool) -> &'static str {
    if lead {
        "leadWindow"
    } else {
        "workerWindow"
    }
}
const HAIKU: &str = "claude-haiku-5-5";
/// The settings that say where Claude Code sums a session up, model by model,
/// when the recipe leaves it to Relais. A shorter window the person chose in
/// Claude Code stays. Haiku 5.5 charges five times as much for a request past
/// 100,000 tokens: a few of those cost more than a summary.
pub(crate) fn windows(r: &V, lead: bool) -> Result<V> {
    if !r[window_key(lead)].is_null() {
        return Ok(V::Null);
    }
    let usual = if lead { 300_000 } else { 250_000 };
    let most = |model: &str| if model == HAIKU { 130_000 } else { usual };
    let own = read_json(usage::claude_root()?.join("settings.json"), V::Null)?;
    // Claude Code ignores a window below 100,000.
    let chosen = |v: &V| v["autoCompactWindow"].as_i64().filter(|n| *n >= 100_000);
    let every = chosen(&own).unwrap_or(usual).min(usual);
    let mut each = json!({HAIKU:{"autoCompactWindow":every.min(most(HAIKU))}});
    for (model, v) in own["modelSettings"].as_object().into_iter().flatten() {
        // "auto" leaves this model to Claude Code, whatever the others have.
        let auto = v["autoCompactWindow"] == "auto";
        if let Some(n) = chosen(v).or(auto.then_some(usual)) {
            each[model] = json!({"autoCompactWindow":n.min(most(model))})
        }
    }
    Ok(json!({"autoCompactWindow":every,"modelSettings":each}))
}
/// The one that applies to a model, by its name or by its alias, which stands
/// for its last version.
pub(crate) fn window(set: &V, model: &str) -> i64 {
    let model = model.trim_end_matches("[1m]");
    let family = format!("claude-{model}-");
    let (mut last, mut found) = ("", set);
    for (name, v) in set["modelSettings"].as_object().into_iter().flatten() {
        if name == model {
            return v.i("autoCompactWindow");
        }
        if name.starts_with(&family) && name.as_str() > last {
            (last, found) = (name, v)
        }
    }
    found.i("autoCompactWindow")
}
const TTL: &str = "CLAUDE_CODE_PROMPT_CACHE_TTL";
const SUBAGENT_TTL: &str = "CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL";
/// An hour for all the requests nothing else was chosen for.
const HOUR: &str = "ENABLE_PROMPT_CACHING_1H";
/// The settings Claude Code reads in a folder, those that win first. Linked
/// worktrees share the local file of the main checkout.
fn settings(folder: &Path) -> Result<[V; 5]> {
    let managed = if cfg!(target_os = "macos") {
        "/Library/Application Support/ClaudeCode"
    } else {
        "/etc/claude-code"
    };
    let shared = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
    let main = match git::try_git(folder, &shared).unwrap_or_default() {
        s if s.is_empty() => folder.join(".git"),
        s => PathBuf::from(s),
    };
    let near = folder.join(".claude");
    Ok([
        Path::new(managed).join("managed-settings.json"),
        main.with_file_name(".claude").join("settings.local.json"),
        near.join("settings.local.json"),
        near.join("settings.json"),
        usage::claude_root()?.join("settings.json"),
    ]
    .map(|file| read_json(file, V::Null).unwrap_or_default()))
}
/// How long the caches of a conversation last, and in `asks` the variables that
/// get it from Claude Code. A variable wins over the settings: what was chosen
/// there needs none. With no choice at all the conversation keeps its cache an
/// hour, and its subagents theirs as well where the last ones waited enough for
/// it to cost less. An agent that wants five minutes still gets them.
pub(crate) fn lasting(mut r: V, folder: &Path) -> Result<V> {
    let files = settings(folder)?;
    let known = |v: &&str| matches!(*v, "5m" | "1h");
    let mut asks = json!({});
    for (key, variable, name) in [
        ("sessionTTL", TTL, "promptCacheTtl"),
        ("subagentTTL", SUBAGENT_TTL, "subagentPromptCacheTtl"),
    ] {
        // Claude Code puts the variables of its settings over those of the shell.
        let shell = envvar(variable);
        let mut set = files.iter().map(|v| v["env"].s(variable));
        let mut own = files.iter().map(|v| v.s(name));
        r[key] = if let Some(v) = set.find(known).or(Some(&*shell).filter(known)) {
            json!(v)
        } else if r[key].is_string() {
            asks[variable] = r[key].clone();
            continue;
        } else if let Some(v) = own.find(known) {
            json!(v)
        } else if key == "sessionTTL" {
            asks[variable] = json!("1h");
            json!("1h")
        } else if envvar(HOUR) == "1" || usage::subagents_wait(folder) {
            asks[HOUR] = json!("1");
            json!("1h")
        } else {
            json!("5m")
        }
    }
    r["asks"] = asks;
    Ok(r)
}
pub(crate) fn environment(r: &V, role: &str) -> Result<V> {
    let lead = role == "lead";
    let mut vars = json!({});
    for (k, v) in env::vars_os() {
        if let (Ok(k), Ok(v)) = (k.into_string(), v.into_string()) {
            vars[&k] = json!(v)
        }
    }
    let caches = if lead {
        r["asks"].clone()
    } else {
        json!({TTL:r["agentTTL"],SUBAGENT_TTL:r["subagentTTL"]})
    };
    for (k, v) in [
        (TTL, caches.s(TTL).to_owned()),
        (SUBAGENT_TTL, caches.s(SUBAGENT_TTL).to_owned()),
        (HOUR, caches.s(HOUR).to_owned()),
        (
            "CLAUDE_CODE_EXPERIMENTAL_CODE_MODE",
            if lead && r.b("codeMode") { "1" } else { "0" }.to_owned(),
        ),
        (
            "BASH_MAX_OUTPUT_LENGTH",
            r.i(if lead { "leadOutput" } else { "workerOutput" })
                .to_string(),
        ),
    ] {
        if lead && !vars.s(k).is_empty() {
            continue;
        }
        // Unset, Claude Code decides, not the conversation that launched this.
        if v.is_empty() {
            vars.without(&[k])
        } else {
            vars[k] = json!(v)
        }
    }
    // The variable wins over every setting, whatever the model.
    let key = window_key(lead);
    if !lead {
        vars.without(&[WINDOW])
    }
    if !r[key].is_null() && vars.s(WINDOW).is_empty() {
        vars[WINDOW] = json!(r.i(key).to_string())
    }
    if !lead {
        vars.without(&["CLAUDE_CODE_PLUGIN_DIRS"]);
        // It would win over the effort this session is started with.
        if !r.s("effort").is_empty() {
            vars.without(&["CLAUDE_CODE_EFFORT_LEVEL"]);
        }
        let settings = read_json(usage::claude_root()?.join("settings.json"), V::Null)?;
        if let Some(map) = settings["env"].as_object() {
            for (k, v) in map {
                if re!(r"^(ANTHROPIC_|_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL|CLAUDE_CODE_GATEWAY_HINT_HEADERS)").is_match(k)&&v.is_string()&&!vars.has(k){vars[k]=v.clone()}
            }
        }
        vars["CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION"] = json!("false");
        if open(r, role) {
            // Keep the person's own tooling reachable. Only drop what would
            // tie the session to the launcher or to another agent runtime.
            vars.as_object_mut().unwrap().retain(|k, _| {
                !re!(r"^(?:RELAIS_|JAUNT_|jaunt_|TMUX|CLAUDECODE|CODEX_)").is_match(k)
            });
        } else {
            vars.merge(
                json!({"CLAUDE_CODE_DISABLE_CLAUDE_MDS":"1","CLAUDE_CODE_DISABLE_AUTO_MEMORY":"1"}),
            );
            vars.as_object_mut().unwrap().retain(|k,_|!re!(r"^(?:RELAIS_|CLOUDFLARE_|GH_|GITHUB_|GITLAB_|AWS_SECRET|KUBE|CF_API_|JAUNT_|jaunt_|TMUX|CLAUDECODE|CODEX_)").is_match(k));
        }
    }
    vars["RELAIS_CHILD"] = json!(role);
    Ok(vars)
}
pub(crate) fn muted_plugins(keep: &V) -> V {
    let mut result = json!({});
    if keep.strings().contains(&"*") {
        return result;
    }
    if let Ok(settings) =
        usage::claude_root().and_then(|d| read_json(d.join("settings.json"), V::Null))
    {
        if let Some(list) = settings["enabledPlugins"].as_object() {
            for k in list.keys() {
                if !keep.strings().contains(&k.as_str()) {
                    result[k] = json!(false)
                }
            }
        }
    }
    result
}
/// Built-in tools a ticket has no use for, or that would wait for a person who
/// is not there. Their descriptions are most of what a new session pays for.
/// `keepTools` gives them back.
const IDLE_TOOLS: &[&str] = &[
    "Artifact",
    "AskUserQuestion",
    "ListAgents",
    "ReportFindings",
    "ScheduleWakeup",
    "Workflow",
];
/// A reviewer reads the change, its surroundings, and runs a test.
const REVIEW_TOOLS: &str = "Read,Grep,Glob,Bash";
/// Skills that set Claude Code up or drive it over time. They stay available,
/// by name alone.
const IDLE_SKILLS: &[&str] = &[
    "claude-approvals",
    "eval-builder",
    "fewer-permission-prompts",
    "keybindings-help",
    "loop",
    "plugin-authoring",
    "schedule",
    "ship-local",
    "steward",
    "update-config",
    "workflow-authoring",
];
/// Whether a session is worth taking up again: its cache still holds, or its
/// context is small enough to be written a second time.
pub(crate) fn can_resume(last: i64, size: Option<i64>, ttl: &str, small: i64) -> bool {
    last > 0
        && size.is_some_and(|n| {
            (1..small).contains(&n) || now() - last < if ttl == "1h" { 3300000 } else { 250000 }
        })
}
/// The same for the last session of a worktree. A new one starts from the
/// changes already there. With none, it would have everything to find again,
/// and a larger context is still the cheaper one.
pub(crate) fn resume_here(w: &V, r: &V) -> bool {
    let tree = git::tree(w);
    let changed = git::dirty(tree).unwrap_or(true)
        || git::at(tree, "HEAD").map_or(true, |h| h != w.s("base"));
    resumes(w, r, changed)
}
/// The same for one question, which finds little again: `changed` holds the
/// context to what its small budget can write a second time.
pub(crate) fn resumes(w: &V, r: &V, changed: bool) -> bool {
    let Some(file) = usage::transcript(w.s("session")) else {
        return false;
    };
    let ttl = r.s("agentTTL");
    let small = match (changed, ttl == "1h") {
        (true, false) => 100_000,
        (true, true) => 80_000,
        (false, false) => 150_000,
        (false, true) => 125_000,
    };
    let size = usage::size(&file).or(w["peak"].as_i64());
    can_resume(w.i("lastRequest"), size, ttl, small)
}
/// The last JSON object written in a message. A session often says a word
/// before its answer, or adds one after: the answer is still there.
fn last_object(text: &str) -> Option<V> {
    // An answer closes its message: the end is enough, and bounds the search.
    let mut from = text.len().saturating_sub(400_000);
    while !text.is_char_boundary(from) {
        from += 1
    }
    let (mut named, mut any, mut tries) = (None, None, 0);
    while let Some(i) = text[from..].find('{') {
        let start = from + i;
        tries += 1;
        if tries > 4000 {
            break;
        }
        let mut stream = serde_json::Deserializer::from_str(&text[start..]).into_iter::<V>();
        match stream.next() {
            Some(Ok(v)) if v.is_object() => {
                from = start + stream.byte_offset();
                // An example quoted in passing has none of the fields an answer carries.
                if [
                    "question", "plan", "summary", "ok", "text", "report", "answer", "changes",
                ]
                .iter()
                .any(|k| v.has(k))
                {
                    named = Some(v.clone())
                }
                any = Some(v)
            }
            _ => from = start + 1,
        }
    }
    named.or(any)
}
pub(crate) fn parse_answer(text: &str) -> Result<V> {
    let head = re!(r"(?i)^```(?:json)?\s*").replace(text.trim(), "");
    let value = head.strip_suffix("```").unwrap_or(&head).trim();
    let data = serde_json::from_str::<V>(value)
        .ok()
        .filter(V::is_object)
        .or_else(|| last_object(text));
    data.ok_or_else(|| {
        fault(
            409,
            "Unstructured response. Inspect the local session and resume the ticket.",
        )
    })
}
/// The longest instructions a project may hand over.
pub(crate) const INSTRUCTION_CHARS: usize = 24000;
/// What the project asks of every agent. A ticket is worked in a worktree
/// kept under the state of Relais, so a `CLAUDE.md` placed above the
/// repository is out of the reach of Claude Code: its text goes with the
/// launch instead.
pub(crate) fn instructions(r: &V) -> Result<Option<String>> {
    let path = r.s("instructions");
    if path.is_empty() {
        return Ok(None);
    }
    let text = fs::read_to_string(path).map_err(|_| {
        fault(
            409,
            format!("{}{path}", tr("The project instructions cannot be read · ")),
        )
    })?;
    let text = text.trim();
    check!(
        units(text) <= INSTRUCTION_CHARS,
        409,
        format!(
            "{}{path}",
            tr("The project instructions exceed 24,000 characters · ")
        )
    );
    Ok((!text.is_empty()).then(|| {
        format!("Instructions of the project, read from {path}. Follow them as you follow the rules of the repository.\n\n{text}")
    }))
}
/// The model and effort of a delegate, only when there is one to name:
/// Claude Code then applies the person's own settings, as it does alone.
fn pair(r: &V, role: &str) -> Result<Vec<String>> {
    let (mut model, mut effort) = (r.s("model").to_owned(), r.s("effort").to_owned());
    if !open(r, role) {
        // These sessions read no settings file.
        let own = read_json(usage::claude_root()?.join("settings.json"), V::Null)?;
        let usual = |v: &mut String, var: &str, key: &str| {
            if v.is_empty() && envvar(var).is_empty() {
                let set = [own["env"].s(var), own.s(key)];
                *v = set.into_iter().find(|s| !s.is_empty()).unwrap_or("").into()
            }
        };
        usual(&mut model, "ANTHROPIC_MODEL", "model");
        usual(&mut effort, "CLAUDE_CODE_EFFORT_LEVEL", "effortLevel");
    }
    Ok([("--model", model), ("--effort", effort)]
        .into_iter()
        .filter(|(_, v)| !v.is_empty())
        .flat_map(|(k, v)| [k.to_owned(), v])
        .collect())
}
pub(crate) fn base_args(r: &V, role: &str) -> Result<Vec<String>> {
    // The conversation belongs to the person. Its model and effort come from
    // Claude Code, from what they type here, or from the session resumed.
    let mut args = if role == "lead" {
        vec![]
    } else {
        pair(r, role)?
    };
    if config::machine()?.b("dedicated") {
        args.push("--dangerously-skip-permissions".into())
    } else if role != "lead" {
        // Restricted mode removes the shell and ignores every settings file.
        if !open(r, role) {
            args.push("--restricted".into())
        }
        args.extend(["--permission-mode".into(), "default".into()])
    }
    Ok(args)
}
pub(crate) fn hook(kind: &str, block: bool) -> Result<V> {
    let command = format!(
        "{} __hook {kind}",
        process::quote(&current_exe()?.to_string_lossy())
    );
    // Past its time Claude Code drops a hook and goes on without it. The one
    // that records the person's message gets longer: on a disk that stalls,
    // a wait is better than an approval Relais never heard.
    let timeout = if kind == "prompt" { 60 } else { 8 };
    Ok(json!({"type":"command","command":command,"timeout":timeout,"onFailure":block.then_some("block")}).compact())
}

const WAIT_FOR_TOOLS: &str = "CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS";
const WAIT_FOR_COMMANDS: &str = "CLAUDE_CODE_AUTO_BACKGROUND_TIMEOUT_MS";
/// The longest silence of a session whose cache lasts five minutes. Counted
/// from the end of a request, when its cache has already aged a little.
pub(crate) fn warm() -> u64 {
    envvar("RELAIS_TEST_WARM_MS").parse().unwrap_or(225_000)
}

/// Why a session that nobody watches was closed before its first message. It
/// names nothing of the person: a shared store keeps it as it is.
pub(crate) const UNANSWERED: &str = "Claude Code asks something before it starts. Open claude once in this project, answer it, then resume this ticket.";
pub(crate) struct Run {
    pub state: State,
    pub project: Option<String>,
    pub role: &'static str,
    pub session: String,
    pub resume: bool,
    /// The session ends on a message in its own words: none of them tells an
    /// answer from a pause while something still runs.
    pub plain: bool,
    /// Nobody started it in person, and nobody watches its terminal.
    pub alone: bool,
    pub fork: bool,
    pub name: String,
    /// What the person called its ticket.
    pub title: String,
    pub prompt: String,
    pub cwd: PathBuf,
    pub r: V,
    pub rpc: Option<Mcp>,
    pub budget: f64,
    pub stop: Cancel,
    pub baseline: bool,
    pub turns: i64,
    pub timeout: Option<u64>,
    pub context: Option<PathBuf>,
    pub thread: Option<PathBuf>,
    pub frozen: V,
    pub scope: V,
    pub keep_tests: bool,
    pub red_file: Option<PathBuf>,
    pub source: Option<PathBuf>,
    pub portal: PathBuf,
}
impl Run {
    pub fn new(state: &State, role: &'static str, r: &V, cwd: &Path, stop: &Cancel) -> Self {
        Self {
            state: state.clone(),
            project: None,
            role,
            session: uid(),
            resume: false,
            plain: false,
            alone: false,
            fork: false,
            name: "Relais".into(),
            title: String::new(),
            prompt: String::new(),
            cwd: cwd.into(),
            r: r.clone(),
            rpc: None,
            budget: r.n("budget"),
            stop: stop.clone(),
            baseline: false,
            timeout: None,
            turns: r.i("maxTurns"),
            context: None,
            thread: None,
            frozen: json!([]),
            scope: json!([]),
            keep_tests: false,
            red_file: None,
            source: None,
            portal: portal_path(),
        }
    }
    fn args(&self) -> Result<Vec<String>> {
        let open = open(&self.r, self.role);
        let full = open && self.r["agents"] == "full";
        let mut allowed: Vec<String> = vec![];
        if self.role != "patch" {
            allowed.extend(["Read", "Grep", "Glob"].map(str::to_owned));
            if self.role == "worker" {
                allowed.extend(["Edit", "Write"].map(str::to_owned))
            }
            if let Some(mcp) = &self.rpc {
                allowed.extend(mcp.names.clone())
            }
        }
        let pulse = format!(
            "{} __pulse",
            process::quote(&current_exe()?.to_string_lossy())
        );
        let event = json!({"hooks":[{"type":"command","command":pulse,"timeout":10}]});
        // Sealed sessions pass every file tool through the guard. Open ones
        // only meet it where the ticket contract is at stake.
        let guarded = if open {
            "Edit|Write|MultiEdit|NotebookEdit|Bash"
        } else {
            "Read|Glob|Grep|Edit|Write"
        };
        let mut stop = vec![event.clone()];
        if self.keeps_warm() {
            let wake = format!(
                "{} __wake",
                process::quote(&current_exe()?.to_string_lossy())
            );
            stop.push(json!({"hooks":[{"type":"command","command":wake,"asyncRewake":true,"timeout":600}]}))
        }
        let mut settings = json!({
            "hooks":{
                "PreToolUse":[{"matcher":guarded,"hooks":[hook("guard",true)?]},event],
                "UserPromptSubmit":[event],"Stop":stop,"StopFailure":[event],"PermissionRequest":[event],
                "Notification":[event],"PostToolUse":[event],"PostToolUseFailure":[event],
                "PreCompact":[{"hooks":[hook("precompact",true)?]}],
                "SessionStart":[event,{"matcher":"compact","hooks":[hook("work-compact",true)?]}]
            },
            "statusLine":{"type":"command","command":pulse},
            "autoContinueAtUsageLimit":false,"attribution":{"commit":"","pr":""},"enableAllProjectMcpServers":false
        });
        if !self.baseline {
            settings.merge(windows(&self.r, false)?)
        }
        if open {
            if !full {
                settings["enabledPlugins"] = muted_plugins(&self.r["keepPlugins"]);
                settings["skillOverrides"] = IDLE_SKILLS
                    .iter()
                    .map(|name| ((*name).to_owned(), json!("name-only")))
                    .collect::<serde_json::Map<_, _>>()
                    .into()
            }
            // What Relais hands over lies outside the folder of the session:
            // on a device that asks, nobody has to allow reading it.
            let mut known = self.rpc.as_ref().map_or(vec![], |mcp| mcp.names.clone());
            for file in [&self.context, &self.thread].into_iter().flatten() {
                known.push(format!("Read(/{})", file.display()))
            }
            if let Some(file) = &self.thread {
                // What people joined to the thread lies beside it.
                let joined = file.with_file_name("files");
                known.push(format!("Read(/{}/**)", joined.display()))
            }
            if let Some(file) = self.context.as_ref().filter(|_| self.role == "review") {
                let change = file.with_file_name("change.diff");
                known.push(format!("Read(/{})", change.display()));
                // It is read in parts of that size. A lower limit in the
                // person's own settings would cut them again.
                settings["bashOutputMaxChars"] =
                    json!(self.r.i("workerOutput").clamp(4000, 128_000))
            }
            if !known.is_empty() {
                settings["permissions"] = json!({"allow":known})
            }
        } else {
            settings["autoMemoryEnabled"] = json!(false)
        }
        let mut args = base_args(&self.r, self.role)?;
        if let Some(text) = instructions(&self.r)? {
            args.extend(["--append-system-prompt".into(), text])
        }
        if args.iter().any(|a| a == "--dangerously-skip-permissions") {
            settings["skipDangerousModePermissionPrompt"] = json!(true)
        }
        let prefix = re!(r"^R-[A-F0-9]{10}")
            .find(&self.name)
            .map_or("Relais", |m| m.as_str());
        let title = terminals::role_title(self.role);
        if !full {
            args.push("--strict-mcp-config".into())
        }
        if open && !full {
            let keep = self.r["keepTools"].strings();
            let idle = IDLE_TOOLS
                .iter()
                .filter(|name| !keep.contains(name) && !keep.contains(&"*"))
                .copied()
                .collect::<Vec<_>>()
                .join(",");
            let lean: &[&str] = match (self.role, idle.as_str()) {
                ("review", _) => &[
                    "--tools",
                    REVIEW_TOOLS,
                    "--disable-slash-commands",
                    "--no-chrome",
                ],
                (_, "") => &[],
                _ => &["--disallowedTools", &idle],
            };
            args.extend(lean.iter().map(|s| (*s).to_owned()))
        }
        if !open {
            args.extend(
                [
                    "--setting-sources",
                    "",
                    "--no-chrome",
                    "--tools",
                    &allowed.join(","),
                    "--disable-slash-commands",
                ]
                .map(str::to_owned),
            )
        }
        args.extend(
            [
                "--settings",
                &settings.to_string(),
                "--name",
                &format!("{prefix} {title}"),
                if self.resume {
                    "--resume"
                } else {
                    "--session-id"
                },
                &self.session,
            ]
            .map(str::to_owned),
        );
        if self.resume && self.fork {
            args.push("--fork-session".into())
        }
        let mut servers = json!({});
        if open && !self.r.s("mcpConfig").is_empty() {
            servers = read_settings(self.r.s("mcpConfig"), V::Null)?["mcpServers"].take();
            check!(servers.is_object(), 400, "Invalid MCP configuration");
        }
        if let Some(rpc) = &self.rpc {
            servers["relais"] = rpc.config.clone()
        }
        if servers.as_object().is_some_and(|m| !m.is_empty()) {
            args.extend([
                "--mcp-config".into(),
                json!({"mcpServers":servers}).to_string(),
            ])
        }
        args.extend(["--".into(), format!("Relais · {prefix} · {title}")]);
        Ok(args)
    }
    fn keeps_warm(&self) -> bool {
        self.r["agentTTL"] != "1h" && !matches!(self.role, "lead" | "patch") && !self.baseline
    }
    pub fn execute(&self) -> Result<V> {
        check!(self.budget >= 0.01, 409, "Session budget exhausted");
        check!(
            matches!(
                self.role,
                "worker" | "review" | "consult" | "plan" | "patch"
            ) && self.cwd.is_absolute()
                && self.turns > 0
        );
        let mut vars = environment(&self.r, self.role)?;
        if self.baseline {
            vars.without(&[TTL, SUBAGENT_TTL, WINDOW, "BASH_MAX_OUTPUT_LENGTH"])
        }
        vars.merge(json!({"RELAIS_WORKDIR":self.cwd,"RELAIS_CONTEXT":self.context,"RELAIS_THREAD":self.thread,"RELAIS_FROZEN":self.frozen.to_string(),"RELAIS_WRITE_SCOPE":self.scope.to_string(),
            "RELAIS_PROTECTED_TESTS":self.keep_tests.then(||self.r["tests"].to_string()),"RELAIS_RED_FILE":self.red_file,
            "RELAIS_AGENTS":open(&self.r,self.role).then_some("open"),"RELAIS_SOURCE":self.source}).compact());
        // A long command or check goes on in the background before the cache
        // expires, and the session is kept warm until it ends. With an hour of
        // cache, the session simply waits for the check it asks for.
        let patience = if self.keeps_warm() { warm() } else { 0 };
        if self.rpc.is_some() && vars.s(WAIT_FOR_TOOLS).is_empty() {
            vars[WAIT_FOR_TOOLS] = json!(patience.to_string())
        }
        if patience > 0 && vars.s(WAIT_FOR_COMMANDS).is_empty() {
            vars[WAIT_FOR_COMMANDS] = json!(patience.to_string())
        }
        let start = json!({"type":"start","command":process::claude(),"args":self.args()?,"env":vars,"cwd":self.cwd});
        controller::execute(self, start)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_hook_that_hears_the_person_has_time() -> Result<()> {
        assert_eq!(hook("prompt", false)?["timeout"], 60);
        assert_eq!(hook("precompact", false)?["timeout"], 8);
        Ok(())
    }
    #[test]
    fn the_answer_is_read_where_the_session_wrote_it() {
        let plain = r#"{"summary":"Done","assumptions":[]}"#;
        assert_eq!(parse_answer(plain).unwrap()["summary"], "Done");
        assert_eq!(
            parse_answer(&format!("```json\n{plain}\n```")).unwrap()["summary"],
            "Done"
        );
        // A sentence before, a fence in the middle, a word after.
        let said =
            format!("The work is finished, here is my result:\n\n```json\n{plain}\n```\nThanks.");
        assert_eq!(parse_answer(&said).unwrap()["summary"], "Done");
        // Braces inside a text do not cut the object, and the last answer wins.
        let two = r#"First {"question":"Old {one}?"} then {"question":"Which {value}?","choices":["a","b"]}"#;
        assert_eq!(parse_answer(two).unwrap()["question"], "Which {value}?");
        // An example quoted after the answer is not taken for it.
        let quoted = r#"{"summary":"Kept","assumptions":[]} as in {"example":1}"#;
        assert_eq!(parse_answer(quoted).unwrap()["summary"], "Kept");
        for none in ["All done.", "{ not json", "[1,2]", ""] {
            assert!(parse_answer(none).is_err(), "{none}")
        }
    }
}
