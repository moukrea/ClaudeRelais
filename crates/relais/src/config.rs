//! Profile selection lives outside repositories. A stale preference cannot
//! silently send work to another account, even after a logout or a move.
use crate::common::*;
use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;

pub(crate) fn home() -> Result<PathBuf> {
    if let Some(p) = env::var_os("RELAIS_HOME") {
        return absolute(p);
    }
    let base = env::var_os("XDG_STATE_HOME")
        .filter(|x| !x.is_empty())
        .map(PathBuf::from)
        .unwrap_or(env_home()?.join(".local/state"));
    absolute(base.join("claude-relais"))
}
pub(crate) fn machine() -> Result<V> {
    let saved = read_settings(home()?.join("machine.json"), json!({}))?;
    let name = if saved.has("label") {
        saved.s("label").to_owned()
    } else {
        let text = fs::read_to_string("/etc/hostname").unwrap_or_else(|_| envvar("HOSTNAME"));
        if text.trim().is_empty() {
            "Desktop".into()
        } else {
            cut(text.trim(), 64).into()
        }
    };
    Ok(json!({"dedicated":saved.b("dedicated"),"label":name}))
}
pub(crate) fn label() -> Result<String> {
    let value = env::var("RELAIS_DEVICE").unwrap_or(machine()?.s("label").into());
    Ok(validate(&value, 64, 1)?.into())
}
pub(crate) fn clean_id(input: &str, fallback: &str) -> String {
    let id = re!("[^a-z0-9._-]+")
        .replace_all(&input.to_lowercase(), "-")
        .into_owned();
    let value = cut(
        id.trim_start_matches(|c: char| !c.is_ascii_alphanumeric()),
        48,
    );
    if value.is_empty() {
        fallback.to_owned()
    } else {
        value.to_owned()
    }
}
pub(crate) fn user() -> String {
    let login = Command::new("id")
        .arg("-un")
        .output()
        .ok()
        .filter(|x| x.status.success())
        .map(|x| String::from_utf8_lossy(&x.stdout).trim().to_owned())
        .unwrap_or_else(|| envvar("USER"));
    clean_id(&login, "owner")
}
pub(crate) fn origin(value: &str) -> Result<String> {
    let u = url::Url::parse(value)?;
    check!(
        (u.scheme() == "https"
            || (u.scheme() == "http"
                && matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))))
            && u.username().is_empty()
            && u.password().is_none()
            && u.path() == "/"
            && u.fragment().is_none()
            && u.query().is_none()
            && u.host_str().is_some(),
        400,
        "Use an HTTPS origin (HTTP allowed on localhost)"
    );
    Ok(u.origin().ascii_serialization())
}
pub(crate) fn default_profile() -> Result<String> {
    Ok(
        slug(read_settings(home()?.join("active.json"), json!({"name":"local"}))?.s("name"))?
            .to_owned(),
    )
}
pub(crate) fn select(name: &str) -> Result<()> {
    let state = State::named(name)?;
    check!(
        name == "local" || state.profile_path().is_file(),
        404,
        "Unknown profile"
    );
    write_kept(state.home.join("active.json"), &json!({"name":name}))
}

#[derive(Clone, Debug)]
pub(crate) struct State {
    pub name: String,
    pub root: PathBuf,
    pub home: PathBuf,
}
pub(crate) type Links = BTreeMap<String, PathBuf>;
impl State {
    pub fn named(name: &str) -> Result<Self> {
        let name = slug(name)?.to_owned();
        let home = home()?;
        Ok(Self {
            root: home.join("profiles").join(&name),
            home,
            name,
        })
    }
    pub fn here() -> Result<Self> {
        let e = envvar("RELAIS_PROFILE");
        if !e.is_empty() {
            return Self::named(&e);
        }
        let pin = pinned(&env::current_dir()?)?;
        if pin.is_object() {
            return Self::named(pin.s("profile"));
        }
        Self::named(&default_profile()?)
    }
    pub fn protect(&self) -> Result<()> {
        private_dir(&self.home)?;
        fs::set_permissions(&self.home, fs::Permissions::from_mode(0o700))?;
        private_dir(&self.root)?;
        check!(
            self.root.symlink_metadata()?.is_dir(),
            403,
            "Invalid profile directory"
        );
        fs::set_permissions(&self.root, fs::Permissions::from_mode(0o700))?;
        Ok(())
    }
    pub fn profile_path(&self) -> PathBuf {
        self.root.join("profile.json")
    }
    pub fn db(&self) -> PathBuf {
        self.root.join("store.sqlite")
    }
    pub fn links(&self) -> Result<Links> {
        Ok(serde_json::from_value(read_settings(
            self.root.join("projects.json"),
            json!({}),
        )?)?)
    }
    pub fn spaces(&self) -> Result<Vec<V>> {
        let mut rows: Vec<V> =
            serde_json::from_value(read_settings(self.root.join("spaces.json"), json!([]))?)?;
        rows.sort_by_key(|s| std::cmp::Reverse(s.s("path").len()));
        Ok(rows)
    }
    pub fn space_at(&self, cwd: &Path) -> Result<V> {
        Ok(self
            .spaces()?
            .into_iter()
            .find(|s| cwd.starts_with(s.s("path")))
            .unwrap_or_default())
    }
    pub fn project_at(&self, cwd: &Path) -> Result<Option<String>> {
        Ok(self
            .links()?
            .into_iter()
            .filter(|(_, path)| cwd.starts_with(path))
            .max_by_key(|(_, p)| p.as_os_str().len())
            .map(|(id, _)| id))
    }
    /// Why nothing can be done in a linked project: its folder is gone.
    pub fn astray(&self, id: &str) -> Result<Option<String>> {
        let links = self.links()?;
        let old = links.get(slug(id)?).filter(|path| !path.exists());
        let text = tr(", which is not there. If it has moved, run in its new folder: claude-relais init --project ");
        Ok(old.map(|old| format!("{id}{}{}{text}{id}", tr(" is linked to "), old.display())))
    }
    pub fn project_path(&self, id: &str) -> Result<PathBuf> {
        if let Some(text) = self.astray(id)? {
            return Err(fault(404, text));
        }
        let p = self
            .links()?
            .get(slug(id)?)
            .and_then(|p| p.canonicalize().ok());
        p.ok_or_else(|| {
            fault(
                404,
                format!(
                    "{}{id}",
                    tr("Link the project with claude-relais init --project ")
                ),
            )
        })
    }
    pub fn topic_root(&self, cwd: &Path) -> Result<PathBuf> {
        if let Some(id) = self.project_at(cwd)? {
            return self.project_path(&id);
        }
        Ok(self.space_at(cwd)?["path"]
            .as_str()
            .map_or_else(|| cwd.to_owned(), PathBuf::from))
    }
    pub fn bind(&self, id: &str, path: &Path, apply: bool) -> Result<()> {
        let path = path.canonicalize()?;
        check!(
            !path.starts_with(&self.home) && !self.home.starts_with(&path),
            400,
            "Store data outside the project"
        );
        check!(
            !self
                .spaces()?
                .iter()
                .any(|s| Path::new(s.s("path")).starts_with(&path)),
            409,
            "A project cannot contain a linked workspace."
        );
        let mut links = self.links()?;
        for (k, v) in &links {
            check!(
                k == id || *v != path,
                400,
                format!("{}{k}", tr("This folder is already linked to "))
            )
        }
        links.insert(slug(id)?.into(), path);
        if apply {
            write_kept(self.root.join("projects.json"), &json!(links))?
        }
        Ok(())
    }
    pub fn bind_space(&self, path: &Path, name: &str, apply: bool) -> Result<V> {
        let name = validate(name, 60, 1)?;
        check!(
            !name.contains([',', '\r', '\n']),
            400,
            "Use a workspace name without commas or line breaks."
        );
        let path = path.canonicalize()?;
        check!(
            !path.starts_with(&self.home) && !self.home.starts_with(&path),
            400,
            "Store data outside the workspace folder."
        );
        check!(
            self.project_at(&path)?.is_none(),
            409,
            "A linked project already contains this folder."
        );
        let entry = json!({"name":name,"path":path});
        let mut all = self.spaces()?;
        if let Some(curr) = all.iter().find(|s| s["path"] == entry["path"]) {
            check!(
                curr["name"] == name,
                409,
                format!(
                    "{}{}{}",
                    tr("This folder is already bound to workspace "),
                    curr.s("name"),
                    tr(". Choose another folder or detach this root.")
                )
            );
        } else if apply {
            all.push(entry.clone());
            write_kept(self.root.join("spaces.json"), &json!(all))?
        }
        Ok(entry)
    }
    pub fn detach_space(&self, path: &Path, name: &str, apply: bool) -> Result<V> {
        let mut rows = self.spaces()?;
        let i = rows
            .iter()
            .position(|s| s["name"] == name && Path::new(s.s("path")) == path)
            .ok_or_else(|| fault(404, "Open the workspace root and specify its exact name."))?;
        let entry = rows.remove(i);
        if apply {
            let file = pin_file(path)?;
            if read_settings(&file, V::Null)?["profile"] == self.name {
                fs::remove_file(file)?
            }
            write_kept(self.root.join("spaces.json"), &json!(rows))?
        }
        Ok(entry.with(json!({"detached":apply,"notice":tr(if apply{"Folder detached. Projects and tickets are preserved."}else{"Add --apply to detach this folder from the local profile."})})))
    }
    pub fn recipe_path(&self, id: &str) -> Result<PathBuf> {
        Ok(self
            .root
            .join("recipes")
            .join(format!("{}.json", slug(id)?)))
    }
    pub fn recipe(&self, id: &str) -> Result<V> {
        let specific = if id.is_empty() {
            json!({})
        } else {
            read_settings(self.recipe_path(id)?, json!({}))?
        };
        self.propose(specific)
    }
    pub fn propose(&self, overrides: V) -> Result<V> {
        let global = read_settings(self.root.join("defaults.json"), json!({}))?;
        let mut r = defaults();
        for src in [global, overrides] {
            for k in src
                .as_object()
                .ok_or_else(|| fault(400, "Invalid request"))?
                .keys()
            {
                check!(r.has(k), 400, format!("{}{k}", tr("Unknown setting ")));
            }
            r.merge(src);
        }
        for k in [
            "check",
            "regression",
            "prepare",
            "mcpConfig",
            "base",
            "instructions",
        ] {
            field(&r[k], 3000, 0)?;
        }
        for k in ["commitSubject", "branchName"] {
            let text = field(&r[k], 200, 0)?;
            check!(
                !text.chars().any(char::is_control),
                400,
                "Use a single line for delivery names."
            );
        }
        choice(r.s("agents"), &["open", "full", "sealed"])?;
        // Empty, they are the ones of the conversation, or of Claude Code.
        field(&r["model"], 128, 0)?;
        if !r.s("effort").is_empty() {
            choice(r.s("effort"), EFFORTS)?;
        }
        // Empty, the review runs with the model and effort of the work.
        field(&r["reviewModel"], 128, 0)?;
        if !r.s("reviewEffort").is_empty() {
            choice(r.s("reviewEffort"), EFFORTS)?;
        }
        choice(r.s("flow"), &["plain", "guided"])?;
        choice(r.s("review"), &["auto", "always", "never"])?;
        for k in ["sessionTTL", "agentTTL", "subagentTTL"] {
            // Left out, it is the one of Claude Code.
            if k == "agentTTL" || !r[k].is_null() {
                choice(r.s(k), &["5m", "1h"])?;
            }
        }
        choice(r.s("sandbox"), &["linux", "trusted"])?;
        choice(r.s("delivery"), &["integration", "github", "gitlab"])?;
        choice(
            r.s("merge"),
            &["person", "push", "squash", "merge", "rebase"],
        )?;
        check!(
            r["merge"] == "person"
                || (r["merge"] == "push") == (r["delivery"] == "integration"),
            400,
            "--merge push goes with a local delivery. A request is merged with squash, merge or rebase."
        );
        field(&r["deploy"], 3000, 0)?;
        field(&r["mergeCommand"], 3000, 0)?;
        check!(
            r.s("mergeCommand").is_empty() || r["merge"] != "person",
            400,
            "A merge command needs --merge push, squash, merge or rebase."
        );
        check!(
            r.s("deploy").is_empty() || r["delivery"] != "integration" || r["merge"] == "push",
            400,
            "A deployment follows a merge. Add --merge push."
        );
        number(&r["dayBudget"], 0., 100_000.)?;
        check!(
            !r.b("autoStart") || r.n("dayBudget") > 0.,
            400,
            "Tickets that start alone need a limit: add --day-budget USD."
        );
        for k in [
            "autoLand",
            "codeMode",
            "expressPatch",
            "autoStart",
            "takeOffered",
        ] {
            check!(r[k].is_boolean())
        }
        for k in [
            "sensitive",
            "tests",
            "keepPlugins",
            "keepTools",
            "generated",
        ] {
            array(&r[k], 100, 300)?;
        }
        for dep in array(&r["deps"], 2, 20)? {
            choice(&dep, &["node_modules", "vendor"])?;
        }
        check!(
            r["deps"].list().is_empty() || r["sandbox"] == "linux",
            400,
            "Read-only dependencies require Bubblewrap. Use --no-deps to disable the mount."
        );
        check!(
            !crate::gates::targeted(r.s("regression"))
                && (!crate::gates::targeted(r.s("check")) || !r.s("regression").is_empty()),
            400,
            "{tests} belongs to the check, with a regression command for the whole suite."
        );
        number(&r["budget"], 0.01, 1000.)?;
        for (k, min, max) in [
            ("timeoutSeconds", 1, 7200),
            ("deploySeconds", 1, 43_200),
            ("maxTurns", 1, 500),
            ("maxDecisions", 1, 500),
            ("maxRuns", 1, 16),
            ("maxPressure", 0, 100),
            ("tidyAfter", 0, 8760),
            ("chain", 0, 5),
            ("reviewLines", 1, 100_000),
            ("reviewTurns", 1, 500),
            ("dossierChars", 1000, 94000),
            ("leadWindow", 100000, 1000000),
            ("workerWindow", 100000, 1000000),
            ("leadOutput", 1000, 150000),
            ("workerOutput", 1000, 150000),
        ] {
            // Left out, Relais decides: by who wrote the change, by the model, or
            // by the time of a check.
            let open = matches!(
                k,
                "reviewLines" | "leadWindow" | "workerWindow" | "deploySeconds"
            );
            if !open || !r[k].is_null() {
                integer(&r[k], min, max)?;
            }
        }
        Ok(r)
    }
}
pub(crate) fn defaults() -> V {
    json!({"base":"","model":"","effort":"","check":"","regression":"","prepare":"","deps":[],"sensitive":[],
        "tests":["test","tests","__tests__","spec"],"timeoutSeconds":600,"maxTurns":300,"budget":12,"dossierChars":56000,
        "sessionTTL":null,"agentTTL":"5m","subagentTTL":null,"flow":"plain","review":"auto","reviewLines":null,"reviewTurns":15,"generated":[],"delivery":"integration","expressPatch":true,"autoLand":false,"sandbox":"linux",
        "codeMode":false,"leadWindow":null,"workerWindow":null,"leadOutput":30000,"workerOutput":30000,"mcpConfig":"","keepPlugins":[],"keepTools":[],
        "agents":"open","commitSubject":"","branchName":"","maxDecisions":5,"maxRuns":3,"reviewModel":"","reviewEffort":"","instructions":""})
    .with(json!({"merge":"person","mergeCommand":"","deploy":"","deploySeconds":null,"autoStart":false,"takeOffered":false,"dayBudget":0,"maxPressure":60,"tidyAfter":24,"chain":0}))
}
fn pin_file(path: &Path) -> Result<PathBuf> {
    Ok(home()?.join("folder-profiles").join(format!(
        "{}.json",
        digest(path.as_os_str().as_encoded_bytes())
    )))
}
fn registered(path: &Path, name: &str) -> Result<V> {
    let state = State::named(name)?;
    if let Some((id, _)) = state.links()?.iter().find(|(_, p)| *p == path) {
        return Ok(json!({"profile":name,"path":path,"project":id}));
    }
    if let Some(space) = state
        .spaces()?
        .into_iter()
        .find(|s| Path::new(s.s("path")) == path)
    {
        return Ok(json!({"profile":name,"path":path,"space":space["name"]}));
    }
    Ok(V::Null)
}
pub(crate) fn pinned(cwd: &Path) -> Result<V> {
    for path in cwd
        .canonicalize()?
        .ancestors()
        .take_while(|p| p.parent().is_some())
    {
        let pin = read_settings(pin_file(path)?, V::Null)?;
        if pin.is_null() {
            continue;
        }
        let bound = registered(path, pin.s("profile"))?;
        check!(bound==pin,409,format!("{}{}",tr("The saved profile no longer matches this folder. Run claude-relais profile unpin at "),path.display()));
        return Ok(pin);
    }
    Ok(V::Null)
}
/// A folder that has moved keeps the profile that was chosen for it.
pub(crate) fn repin(name: &str, old: &Path, new: &Path) -> Result<()> {
    let (before, after) = (pin_file(old)?, pin_file(new)?);
    let pin = read_settings(&before, V::Null)?;
    if pin["profile"] != name || Path::new(pin.s("path")) != old {
        return Ok(());
    }
    if !after.exists() {
        write_kept(after, &registered(new, name)?)?
    }
    Ok(fs::remove_file(before)?)
}
pub(crate) fn pin_plan(cwd: &Path, name: Option<&str>) -> Result<V> {
    let path = cwd.canonicalize()?;
    let current = read_settings(pin_file(&path)?, V::Null)?;
    let next = if let Some(name) = name {
        let target = registered(&path, name)?;
        check!(
            !target.is_null(),
            409,
            "Choose a linked workspace or project root in this profile."
        );
        check!(
            name == "local" || State::named(name)?.profile_path().is_file(),
            401,
            "Run login for this profile"
        );
        target
    } else {
        check!(
            current.is_object(),
            404,
            "No profile is pinned to this exact folder."
        );
        V::Null
    };
    let inherited = pinned(path.parent().context("Invalid root")?)?;
    let effective = next["profile"]
        .as_str()
        .or(inherited["profile"].as_str())
        .map(str::to_owned)
        .unwrap_or(default_profile()?);
    Ok(json!({"path":path,"current":current,"next":next,"effective":effective}).compact())
}
pub(crate) fn apply_pin(plan: &V) -> Result<V> {
    let path = Path::new(plan.s("path"));
    let next = &plan["next"];
    check!(
        *plan == pin_plan(path, next["profile"].as_str())?,
        409,
        "The folder or its saved profile changed. Review it again."
    );
    let file = pin_file(path)?;
    if next.is_object() {
        write_kept(file, next)?
    } else {
        fs::remove_file(file)?
    }
    Ok(json!({"path":path,"pinned":next.is_object(),"profile":plan["effective"]}))
}
