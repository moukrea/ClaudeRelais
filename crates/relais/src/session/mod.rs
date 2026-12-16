//! All delegates are full Claude Code terminal sessions, including Express,
//! planning, review and consultation. No task text is put in the process list.
mod controller;
mod foreground;
pub(crate) use foreground::Interactive;
pub(crate) mod host;
mod meter;
pub(crate) mod terminals;
use crate::{
    common::*,
    config::{self, State},
    mcp::Mcp,
    process::{self, Cancel},
    usage,
};

pub(crate) static LEAD_PORTAL: OnceLock<PathBuf> = OnceLock::new();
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
pub(crate) fn environment(r: &V, role: &str) -> Result<V> {
    let lead = role == "lead";
    let mut vars = json!({});
    for (k, v) in env::vars_os() {
        if let (Ok(k), Ok(v)) = (k.into_string(), v.into_string()) {
            vars[&k] = json!(v)
        }
    }
    for (k, v) in [
        ("CLAUDE_CODE_PROMPT_CACHE_TTL", r.s("sessionTTL").to_owned()),
        (
            "CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL",
            r.s("subagentTTL").to_owned(),
        ),
        (
            "CLAUDE_CODE_AUTO_COMPACT_WINDOW",
            r.i(if lead { "leadWindow" } else { "workerWindow" })
                .to_string(),
        ),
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
        if !lead || vars.s(k).is_empty() {
            vars[k] = json!(v)
        }
    }
    if !lead {
        vars.without(&["CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_CODE_PLUGIN_DIRS"]);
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
pub(crate) fn can_resume(last: i64, peak: Option<i64>, ttl: &str) -> bool {
    last > 0
        && peak.is_some_and(|p| {
            (1..100000).contains(&p) || now() - last < if ttl == "1h" { 3300000 } else { 250000 }
        })
}
pub(crate) fn resume_here(w: &V, r: &V) -> bool {
    can_resume(w.i("lastRequest"), w["peak"].as_i64(), r.s("sessionTTL"))
        && usage::transcript(w.s("session")).is_some()
}
pub(crate) fn parse_answer(text: &str) -> Result<V> {
    let head = re!(r"(?i)^```(?:json)?\s*").replace(text.trim(), "");
    let value = head.strip_suffix("```").unwrap_or(&head).trim();
    let data = serde_json::from_str::<V>(value).ok().filter(V::is_object);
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
pub(crate) fn base_args(r: &V, role: &str) -> Result<Vec<String>> {
    let mut args = vec![
        "--model".into(),
        r.s("model").into(),
        "--effort".into(),
        r.s("effort").into(),
    ];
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
    Ok(json!({"type":"command","command":command,"timeout":8,"onFailure":block.then_some("block")}).compact())
}

pub(crate) struct Run {
    pub state: State,
    pub project: Option<String>,
    pub role: &'static str,
    pub session: String,
    pub resume: bool,
    pub fork: bool,
    pub name: String,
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
            fork: false,
            name: "Relais".into(),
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
        let mut settings = json!({
            "hooks":{
                "PreToolUse":[{"matcher":guarded,"hooks":[hook("guard",true)?]},event],
                "UserPromptSubmit":[event],"Stop":[event],"StopFailure":[event],"PermissionRequest":[event],
                "Notification":[event],"PostToolUse":[event],"PostToolUseFailure":[event],
                "PreCompact":[{"hooks":[hook("precompact",true)?]}],
                "SessionStart":[event,{"matcher":"compact","hooks":[hook("work-compact",true)?]}]
            },
            "statusLine":{"type":"command","command":pulse},
            "autoContinueAtUsageLimit":false,"attribution":{"commit":"","pr":""},"enableAllProjectMcpServers":false
        });
        if open {
            if !full {
                settings["enabledPlugins"] = muted_plugins(&self.r["keepPlugins"])
            }
            if let Some(mcp) = &self.rpc {
                settings["permissions"] = json!({"allow":mcp.names})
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
            servers = read_json(self.r.s("mcpConfig"), V::Null)?["mcpServers"].take();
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
            vars.without(&[
                "CLAUDE_CODE_PROMPT_CACHE_TTL",
                "CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL",
                "CLAUDE_CODE_AUTO_COMPACT_WINDOW",
                "BASH_MAX_OUTPUT_LENGTH",
            ])
        }
        vars.merge(json!({"RELAIS_WORKDIR":self.cwd,"RELAIS_CONTEXT":self.context,"RELAIS_FROZEN":self.frozen.to_string(),"RELAIS_WRITE_SCOPE":self.scope.to_string(),
            "RELAIS_PROTECTED_TESTS":self.keep_tests.then(||self.r["tests"].to_string()),"RELAIS_RED_FILE":self.red_file,
            "RELAIS_AGENTS":open(&self.r,self.role).then_some("open"),"RELAIS_SOURCE":self.source}).compact());
        let start = json!({"type":"start","command":process::claude(),"args":self.args()?,"env":vars,"cwd":self.cwd});
        controller::execute(self, start)
    }
}
