use super::*;
use crate::{
    backlog,
    config::{self, State},
    git, ipc, moved, process,
};
use std::collections::BTreeSet;

pub(crate) fn patch(o: &Opts) -> Result<V> {
    let mut changes = json!({});
    for (flag, k) in [
        ("check", "check"),
        ("regression", "regression"),
        ("base", "base"),
        ("model", "model"),
        ("effort", "effort"),
        ("review-model", "reviewModel"),
        ("review-effort", "reviewEffort"),
        ("delivery", "delivery"),
        ("prepare", "prepare"),
        ("ttl", "sessionTTL"),
        ("agent-ttl", "agentTTL"),
        ("flow", "flow"),
        ("review", "review"),
        ("merge", "merge"),
        ("merge-command", "mergeCommand"),
        ("deploy", "deploy"),
        ("subagent-ttl", "subagentTTL"),
        ("mcp", "mcpConfig"),
        ("agents", "agents"),
        ("commit-subject", "commitSubject"),
        ("branch-name", "branchName"),
    ] {
        if let Some(v) = o.get(flag) {
            changes[k] = match v {
                // Leaves it to Claude Code again.
                "default" if flag.ends_with("ttl") => config::defaults()[k].clone(),
                _ => json!(v),
            }
        }
    }
    // The file is named once, from the folder where the command runs.
    if let Some(path) = o.get("instructions") {
        changes["instructions"] = json!(if path.is_empty() {
            String::new()
        } else {
            let file = env::current_dir()?
                .join(path)
                .canonicalize()
                .map_err(|_| fault(400, "The instructions file cannot be read."))?;
            let file = file.to_string_lossy().into_owned();
            crate::session::instructions(&json!({"instructions":file}))?;
            file
        })
    }
    for (flag, k) in [
        ("sensitive", "sensitive"),
        ("test-paths", "tests"),
        ("generated", "generated"),
        ("plugins", "keepPlugins"),
        ("tools", "keepTools"),
        ("deps", "deps"),
    ] {
        if o.has(flag) {
            changes[k] = o.list(flag);
            check!(
                !matches!(flag, "sensitive" | "test-paths")
                    || o.many(flag).iter().all(|p| {
                        !p.starts_with('/') && !p.contains('\\') && !p.split('/').any(|s| s == "..")
                    }),
                400,
                "Paths are relative to the repository. A pattern such as src/**/auth or *.sql also works."
            )
        }
    }
    for (flag, k) in [
        ("turns", "maxTurns"),
        ("max-decisions", "maxDecisions"),
        ("max-runs", "maxRuns"),
        ("max-pressure", "maxPressure"),
        ("tidy-after", "tidyAfter"),
        ("chain", "chain"),
        ("review-lines", "reviewLines"),
        ("review-turns", "reviewTurns"),
        ("timeout", "timeoutSeconds"),
        ("deploy-timeout", "deploySeconds"),
        ("max-chars", "dossierChars"),
        ("lead-window", "leadWindow"),
        ("worker-window", "workerWindow"),
        ("lead-output", "leadOutput"),
        ("worker-output", "workerOutput"),
    ] {
        if o.has(flag) {
            changes[k] = match o.s(flag) {
                // Leaves it to Relais again.
                "" | "default" => crate::config::defaults()[k].clone(),
                _ => json!(o.int(flag, 0, 0, i64::MAX)?),
            }
        }
    }
    if o.has("budget") {
        changes["budget"] = json!(o.num("budget", 0., 0.01, 1000.)?)
    }
    if o.has("day-budget") {
        changes["dayBudget"] = json!(o.num("day-budget", 0., 0.01, 100_000.)?)
    }
    if o.has("no-deps") {
        changes["deps"] = json!([])
    }
    if o.has("trusted") {
        check!(
            o.has("accept"),
            400,
            "--trusted runs checks outside the sandbox. Confirm with --accept."
        );
        changes["sandbox"] = json!("trusted")
    }
    if !o.s("deploy").is_empty() || !o.s("merge-command").is_empty() {
        check!(
            o.has("accept"),
            400,
            "--deploy and --merge-command run a command outside the sandbox, with your own access. Confirm with --accept."
        )
    }
    check!(
        !o.has("take-offered") || o.has("accept"),
        400,
        "--take-offered runs tickets that others wrote here, with your own access. Confirm with --accept."
    );
    if o.has("sandbox") {
        changes["sandbox"] = json!("linux")
    }
    for (flag, k, value) in [
        ("auto-land", "autoLand", true),
        ("review-all", "autoLand", false),
        ("auto-start", "autoStart", true),
        ("no-auto-start", "autoStart", false),
        ("take-offered", "takeOffered", true),
        ("no-take-offered", "takeOffered", false),
        ("experimental", "codeMode", true),
        ("no-experimental", "codeMode", false),
        ("no-patch", "expressPatch", false),
        ("patch", "expressPatch", true),
    ] {
        if o.has(flag) {
            changes[k] = json!(value)
        }
    }
    Ok(changes)
}
pub(super) fn tune(o: &Opts) -> Result<V> {
    let fields = [
        "model",
        "effort",
        "reviewModel",
        "reviewEffort",
        "instructions",
        "flow",
        "review",
        "reviewLines",
        "reviewTurns",
        "sessionTTL",
        "agentTTL",
        "subagentTTL",
        "maxTurns",
        "budget",
        "dossierChars",
        "leadWindow",
        "workerWindow",
        "leadOutput",
        "workerOutput",
        "codeMode",
        "expressPatch",
        "keepPlugins",
        "keepTools",
        "mcpConfig",
        "agents",
        "commitSubject",
        "branchName",
        "maxDecisions",
        "maxRuns",
        "maxPressure",
        "tidyAfter",
    ];
    let diff = patch(o)?;
    let keys = diff.as_object().unwrap();
    check!(
        keys.keys().all(|k| fields.contains(&k.as_str())),
        400,
        "Use init for repository-specific settings."
    );
    let s = State::here()?;
    let file = s.root.join("defaults.json");
    let r = s.propose(diff.clone())?;
    if !keys.is_empty() {
        write_kept(&file, &read_settings(&file, json!({}))?.with(diff))?;
        // The service goes by them from now on.
        ipc::signal(&s.home.join("capacity.changed"))
    }
    let mut summary = json!({"profile":s.name});
    for k in fields {
        summary[k] = r[k].clone()
    }
    Ok(summary)
}
pub(crate) fn identify(c: &State, o: &Opts) -> Result<String> {
    let here = env::current_dir()?;
    let id = o
        .get("project")
        .map(str::to_owned)
        .or(c.project_at(&here)?)
        .unwrap_or_default();
    if id.is_empty() {
        let text = moved::hint(c, &here);
        let text = text.unwrap_or_else(|| "Open a linked project or add --project ID".into());
        return Err(fault(400, text));
    }
    Ok(slug(&id)?.to_owned())
}
/// Whether a change of this project can land before anyone has seen it.
pub(crate) fn unattended(me: impl FnOnce() -> Result<V>, project: &str, r: &V) -> Result<bool> {
    Ok(automatic(r) || by_checks(&me()?, project))
}
/// Whether the checks of a project approve what they let through.
pub(crate) fn by_checks(me: &V, project: &str) -> bool {
    let mut all = me["projects"].list().iter();
    all.any(|p| p["id"] == project && p["approval"] == "checks")
}
pub(crate) fn automatic(r: &V) -> bool {
    r.b("autoLand")
        && !r.s("regression").is_empty()
        && !r["sensitive"].list().is_empty()
        && r["delivery"] == "integration"
}
pub(crate) fn init(c: &Client, o: &Opts, validate_only: bool) -> Result<V> {
    let cwd = Path::new(o.args.first().map_or(".", String::as_str)).canonicalize()?;
    let requested = o.many("space");
    check!(
        !o.has("space") || !requested.is_empty(),
        400,
        "Enter a workspace name."
    );
    let discover = o.has("discover");
    check!(
        !discover || !o.has("project"),
        400,
        "Choose --discover or use --project for a single repository."
    );
    let space_root =
        !discover && !requested.is_empty() && !o.has("project") && git::project(&cwd)?.is_none();
    let changes = patch(o)?;
    check!(
        !changes.has("maxRuns"),
        400,
        "The run limit belongs to the machine. Set it with tune --max-runs."
    );
    check!(
        !changes.has("maxPressure"),
        400,
        "The pressure limit belongs to the machine. Set it with tune --max-pressure."
    );
    check!(
        !changes.has("tidyAfter"),
        400,
        "How long a worktree stays belongs to the machine. Set it with tune --tidy-after."
    );
    if space_root || (discover && !requested.is_empty()) {
        check!(
            requested.len() == 1,
            400,
            "A root folder maps to a single workspace."
        );
        if space_root {
            check!(
                changes == json!({}),
                400,
                "Configure the checks on each project with init --project ID."
            );
            let entry = c.bind_space(&cwd, requested[0], !validate_only)?;
            return Ok(
                json!({"space":entry["name"],"path":entry["path"],"profile":c.name,"next":tr("In each repository, run claude-relais init with its check command.")}),
            );
        }
        c.bind_space(&cwd, requested[0], false)?;
    }
    let me = c.me()?;
    let dirs = if discover {
        files(&cwd)?
            .into_iter()
            .filter(|p| {
                p.is_dir()
                    && !p.is_symlink()
                    && !p
                        .file_name()
                        .unwrap_or_default()
                        .as_encoded_bytes()
                        .starts_with(b".")
                    && p.join(".git").exists()
            })
            .collect()
    } else {
        vec![git::project(&cwd)?.unwrap_or_else(|| cwd.clone())]
    };
    check!(!dirs.is_empty(), 404, "No repositories found");
    let mut ids = BTreeSet::new();
    let links = c.links()?;
    let preview = discover && !o.has("apply");
    let here = env::current_dir()?;
    let mut plans = vec![];
    // Check the whole selection before persisting a workspace mapping. In
    // particular never register an agent's temporary linked worktree.
    for path in &dirs {
        let git = git::repo(path)?.as_ref() == Some(path);
        let worktree = git
            && Path::new(&git::git(
                path,
                &["rev-parse", "--path-format=absolute", "--git-common-dir"],
            )?)
            .canonicalize()?
                != path.join(".git");
        let linked = links.iter().find(|(_, p)| *p == path);
        let basename = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("project");
        let fallback = config::clean_id(basename, "project");
        let clone = moved::projects(c, path)?.seen(&me);
        let known = &clone.known;
        let came = |id: &str| known.iter().any(|(k, _)| k == id);
        let named = o.get("project");
        let ask = clone.told(path).and_then(|text| match named {
            // Nothing tells which one it is, or whether it is a copy.
            None => (known.len() != 1).then_some(text),
            Some(id) if known.is_empty() || came(id) => None,
            // A second project would begin there, and the tickets would stay with
            // the first one.
            Some(id) if !links.contains_key(id) => {
                let copy = tr(". If this folder is a copy, run that in the original first.");
                Some(text + copy)
            }
            Some(_) if o.has("apply") => None,
            Some(id) => {
                let way = tr(" to this folder instead, add --apply.");
                Some(format!("{text}{}{id}{way}", tr(". To link ")))
            }
        });
        let say = |text: String| moved::from_here(&here, path, text);
        if let Some(text) = ask.map(say) {
            check!(discover, 409, text);
            // The other repositories do not wait for the answer on this one.
            plans.push((json!({"path":path,"linked":false,"notice":text}), None));
            continue;
        }
        let id = slug(
            named
                .or_else(|| linked.map(|(k, _)| k.as_str()))
                .or(known.first().map(|(k, _)| k.as_str()))
                .unwrap_or(&fallback),
        )?;
        let came = came(id);
        let old = links.get(id).filter(|p| *p != path);
        let old = old.filter(|p| came || moved::gone(p, path));
        let found = me["projects"].list().iter().find(|p| p["id"] == id);
        let inherited = c.space_at(path)?;
        let target = if !requested.is_empty() {
            json!(requested)
        } else {
            json!([inherited["name"].as_str().unwrap_or("Main")])
        };
        let spaces = found.map_or(&target, |p| &p["spaces"]);
        let mut row = json!({"id":id,"path":path,"spaces":spaces,"was":old}).compact();
        if !(discover && worktree) {
            check!(
                ids.insert(id.to_owned()),
                409,
                format!(
                    "{}{id}{}",
                    tr("Ambiguous ID · "),
                    tr(". Link each repository separately with --project.")
                )
            )
        }
        if preview || (discover && worktree) {
            row.merge(json!({"linked":found.is_some(),"worktree":worktree}));
            plans.push((row, None));
            continue;
        }
        // Chosen for the folder this one comes from, a profile is not there yet.
        if linked.is_none() && known.is_empty() && envvar("RELAIS_PROFILE").is_empty() {
            if let Some(text) = moved::elsewhere(c, path)? {
                return Err(fault(409, say(text)));
            }
        }
        if let Some(at) = links.get(id).filter(|p| old.is_none() && *p != path) {
            return Err(fault(409, say(moved::stays(id, at))));
        }
        if let Some(old) = old {
            // Without any ticket to know it by, another repository may bear that
            // name.
            let text = tr(", which is not there. If this is the same repository, confirm with claude-relais init --project ");
            check!(
                came || named.is_some() || o.has("apply"),
                409,
                format!("{id}{}{}{text}{id}", tr(" is linked to "), old.display())
            )
        }
        let moving = moved::Move::plan(c, id, old.map(PathBuf::as_path), path)?;
        if let Some(from) = &moving.from {
            row["was"] = json!(from)
        }
        c.bind(id, path, false)?;
        if found.is_none() {
            check!(
                me["actor"].b("admin"),
                403,
                format!("{}{id}", tr("An administrator must first create project "))
            )
        } else if linked.is_none()
            && !came
            && !c.local()
            && git
            && !git::try_git(path, &["remote", "get-url", "origin"])?.is_empty()
        {
            check!(
                o.has("project") || o.has("apply"),
                409,
                format!("{}{id}", tr("Confirm this remote binding with --project "))
            )
        }
        let name = if dirs.len() == 1 {
            o.get("name").unwrap_or(basename)
        } else {
            basename
        };
        let file = c.recipe_path(id)?;
        let base = if git {
            git::git(path, &["branch", "--show-current"])?
        } else {
            String::new()
        };
        let next = json!({"base":base})
            .with(read_settings(&file, json!({}))?)
            .with(changes.clone());
        let r = c.propose(next.clone())?;
        check!(
            !r.b("takeOffered") || backlog::reaches(c, &r),
            400,
            "Tickets offered to a team must reach its repository: add --merge push, or --delivery github."
        );
        if git && !r.s("base").is_empty() {
            let branch = format!("refs/heads/{}", r.s("base"));
            check!(
                !git::rev(path, &branch)?.is_empty() || git::rev(path, "HEAD")?.is_empty(),
                400,
                "Unknown base branch"
            );
        }
        let mode = if !git {
            "direct"
        } else if r.s("check").is_empty() && r.s("regression").is_empty() {
            "set a check command"
        } else if automatic(&r) {
            "automatic integration for low-risk changes"
        } else if found.is_some_and(|p| p["approval"] == "checks") {
            "approved by its checks"
        } else {
            "human approval"
        };
        row.merge(json!({"mode":tr(mode),"recipe":file,"sandbox":r["sandbox"]}));
        let body = found
            .is_none()
            .then(|| json!({"project":id,"name":name,"spaces":target,"summary":o.s("summary")}));
        if let Some(data) = &body {
            field(&data["name"], 100, 1)?;
            array(&target, 12, 60)?;
            field(&data["summary"], 400, 0)?;
        }
        plans.push((row, Some((body, next, moving))))
    }
    if discover && !requested.is_empty() && !preview && !validate_only {
        c.bind_space(&cwd, requested[0], true)?;
    }
    let mut rows = vec![];
    for (mut row, plan) in plans {
        if let Some((body, next, mut moving)) = plan {
            let path = Path::new(row.s("path"));
            let inherited = c.space_at(path)?;
            let mut notices = vec![];
            notices.extend(backlog::untrusted(row.s("id"), path, &next));
            if let Some(from) = &moving.from {
                notices.push(tr("Its tickets and its notes follow it to this folder.").into());
                if moved::named(&next, from) {
                    let text = tr("Its settings still name the former folder: ");
                    notices.push(format!("{text}{}", row.s("recipe")))
                }
            }
            if !validate_only {
                if let Some(data) = body {
                    c.admin("project", data)?;
                }
                write_kept(row.s("recipe"), &next)?;
                moving.start(c, path)?;
                c.bind(row.s("id"), path, true)?;
                moving.end(c, path)?;
                // The service goes by them from now on.
                ipc::signal(&c.home.join("capacity.changed"))
            }
            // A sensitive path that matches nothing protects nothing.
            let files = git::git(path, &["ls-files", "-z"]).unwrap_or_default();
            let idle = o
                .many("sensitive")
                .into_iter()
                .filter(|p| !files.split('\0').any(|f| in_scope(f, &json!([p]))))
                .collect::<Vec<_>>();
            if !idle.is_empty() && !files.is_empty() {
                notices.push(format!(
                    "{}{}",
                    tr("No file matches these sensitive paths yet: "),
                    idle.join(", ")
                ))
            }
            if inherited.is_object() && !row["spaces"].list().contains(&inherited["name"]) {
                notices.push(format!(
                    "{}{}{}",
                    tr("Outside workspace "),
                    inherited.s("name"),
                    tr(". Check workspaces with projects and admin update-project.")
                ))
            }
            if !notices.is_empty() {
                row["notice"] = json!(notices.join("\n"))
            }
        }
        rows.push(row)
    }
    Ok(V::Array(rows))
}
pub(super) fn doctor(o: &Opts) -> Result<V> {
    let c = State::here()?;
    let here = env::current_dir()?;
    let id = o
        .get("project")
        .map(str::to_owned)
        .or(c.project_at(&here)?)
        .unwrap_or_default();
    // Where a conversation opened from here would work.
    let folder = if !id.is_empty() {
        c.project_path(&id)?
    } else if c.space_at(&here)?.is_null() {
        git::project(&here)?.unwrap_or(here)
    } else {
        c.topic_root(&here)?
    };
    let r = crate::session::lasting(c.recipe(&id)?, &folder)?;
    let tmux = process::version("tmux", "-V");
    let in_jaunt = process::jaunt().is_some();
    let mut data = json!({"version":env!("CARGO_PKG_VERSION"),"git":process::version("git","--version"),"claude":process::version(&process::claude(),"--version"),
        "compatible":process::supports_claude().is_ok(),"profile":c.name,"jaunt":in_jaunt,"tmux":tmux,
        "permissions":if config::machine()?.b("dedicated"){tr("bypass on dedicated machine")}else{"standard"},
        "sandbox":if r["sandbox"]!="linux"{json!(tr("outside sandbox"))}else{process::sandbox().map_or_else(|e|json!(local_error(&e.to_string())),|ok|json!(ok))},
        "model":r["model"],"effort":r["effort"],"flow":r["flow"],"review":r["review"],"sessionTTL":r["sessionTTL"],"agentTTL":r["agentTTL"],"subagentTTL":r["subagentTTL"],"agents":r["agents"],"saturation":crate::strain::limit(&c)?,"worktrees":crate::tidy::kept(&c)?});
    for k in ["reviewModel", "reviewEffort", "instructions"] {
        if !r.s(k).is_empty() {
            data[k] = r[k].clone()
        }
    }
    if id.is_empty() {
        if let Some(text) = moved::hint(&c, &env::current_dir()?) {
            data["notice"] = json!(text)
        }
    } else {
        let path = c.project_path(&id)?;
        data.merge(json!({"project":id,"path":path,"recipe":c.recipe_path(&id)?,
        "proof":!r.s("check").is_empty()||!r.s("regression").is_empty(),"dependencies":r["deps"],"delivery":r["delivery"],"automatic":automatic(&r)}));
        if let Some(text) = backlog::untrusted(&id, &path, &r) {
            data["notice"] = json!(text)
        }
    }
    Ok(data)
}
