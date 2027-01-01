//! Folder proposals are re-evaluated just before applying them. Checkout
//! identity, tip, local checks and the target account are part of the preview.
use super::*;
use crate::{commands::init, config, gates, moved, process, scope};

fn name(path: &Path) -> &str {
    path.file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("project")
}
fn suggestion(path: &Path) -> Option<&'static str> {
    let has = |file: &str| {
        path.join(file)
            .symlink_metadata()
            .is_ok_and(|m| m.is_file())
    };
    let package = path.join("package.json");
    if has("package.json") && package.symlink_metadata().is_ok_and(|m| m.len() < 256_000) {
        let data = read_json(&package, V::Null).unwrap_or_default();
        let test = data["scripts"].s("test");
        if !test.is_empty() && !test.contains("no test specified") {
            return Some(if has("pnpm-lock.yaml") {
                "pnpm test"
            } else if has("yarn.lock") {
                "yarn test"
            } else {
                "npm test"
            });
        }
    }
    [
        ("Cargo.toml", "cargo test --offline"),
        ("go.mod", "go test ./..."),
        ("pytest.ini", "python3 -m pytest"),
    ]
    .into_iter()
    .find(|(file, _)| has(file))
    .map(|(_, cmd)| cmd)
}
fn command<'a>(item: &'a V, local: &'a V, k: &str) -> Result<Option<&'a str>> {
    if item.has(k) {
        let text = field(&item[k], 300, 1)?;
        check!(
            !text.contains(['\r', '\n', '\t'])
                && !re!(r"[\u202a-\u202e\u2066-\u2069]").is_match(text),
            400,
            "Choose a single visible line for the check."
        );
        Ok(Some(text))
    } else {
        Ok(local[k].as_str().filter(|s| !s.is_empty()))
    }
}
fn checkout(path: &Path) -> Result<bool> {
    Ok(path.canonicalize()? == path
        && git::repo(path)?.as_deref() == Some(path)
        && Path::new(&git::git(
            path,
            &["rev-parse", "--path-format=absolute", "--git-common-dir"],
        )?)
        .canonicalize()?
            == path.join(".git"))
}
fn identity<'a>(links: &'a config::Links, path: &Path) -> Option<&'a str> {
    links
        .iter()
        .find(|(_, p)| *p == path)
        .map(|(id, _)| id.as_str())
}
impl Conversation {
    pub(crate) fn can_link(&self) -> Result<bool> {
        if !self.projects.is_empty() && self.projects.iter().all(|p| p["role"] == "reader") {
            return Ok(false);
        }
        match self.scope.s("kind") {
            "project" => {
                let r = self.c.recipe(self.scope.s("project"))?;
                Ok(r.s("check").is_empty() && r.s("regression").is_empty())
            }
            "space" | "unbound" => Ok(true),
            _ => Ok(false),
        }
    }
    fn location(&self) -> Result<(PathBuf, bool)> {
        let project = git::project(&self.cwd)?;
        let single = project.is_some();
        let root = project.unwrap_or_else(|| {
            if self.scope["kind"] == "space" {
                self.root().to_path_buf()
            } else {
                self.cwd.clone()
            }
        });
        check!(
            root.canonicalize()? == root,
            409,
            "The current folder changed."
        );
        Ok((root, single))
    }
    fn inspect_folder(&self, b: &V) -> Result<V> {
        let (root, single) = self.location()?;
        let offset = if b.has("offset") {
            integer(&b["offset"], 0, 10_000_000)? as usize
        } else {
            0
        };
        let dirs = if single {
            vec![root.clone()]
        } else {
            files(&root)?
                .into_iter()
                .filter(|p| {
                    !name(p).starts_with('.')
                        && p.symlink_metadata().is_ok_and(|m| m.is_dir())
                        && p.join(".git").symlink_metadata().is_ok_and(|m| m.is_dir())
                })
                .collect()
        };
        let links = self.c.links()?;
        let told = |path: &Path| {
            let text = moved::hint(&self.c, path)?;
            Some(moved::from_here(&self.cwd, path, text))
        };
        let entries=dirs.iter().skip(offset).take(12).map(|path|{
            let linked=identity(&links,path);
            let default=config::clean_id(name(path),"project");
            json!({"folder":if single{"."}else{name(path)},"linked":linked,"project":linked.unwrap_or(&default),"suggestion":suggestion(path),
                "moved":told(path)}).compact()
        }).collect::<Vec<_>>();
        Ok(json!({"root":root,"space":self.scope["space"],"profile":self.c.name,"shared":!self.c.local(),"total":dirs.len(),"projects":entries}).compact())
    }
    fn plan_folder(&self, b: &V) -> Result<(V, Vec<Opts>)> {
        let (root, single) = self.location()?;
        let space = if b.has("space") {
            Some(field(&b["space"], 60, 1)?)
        } else if self.scope.has("space") {
            self.scope["space"].as_str()
        } else if !single {
            Some(validate(name(&root), 60, 1)?)
        } else {
            None
        };
        check!(
            !self.scope.has("space") || space == self.scope["space"].as_str(),
            409,
            "Use the current workspace."
        );
        if !single {
            self.c.bind_space(&root, space.unwrap_or_default(), false)?;
        }
        let default = if single { json!([{}]) } else { json!([]) };
        let items = b.get("projects").unwrap_or(&default);
        check!(
            items.is_array() && items.list().len() <= 12,
            400,
            "Preview up to twelve projects together."
        );
        check!(
            !single || items.list().len() == 1,
            409,
            "This conversation is inside a single repository."
        );
        let (mut paths, mut ids) = (BTreeSet::new(), BTreeSet::new());
        let links = self.c.links()?;
        let me = self.c.me()?;
        // Said once, however many projects use the same program.
        let (sandbox, mut warnings) = (process::sandbox()?, BTreeSet::new());
        let mut options = Vec::new();
        let mut projects = Vec::new();
        for item in items.list() {
            check!(item.is_object(), 400, "Invalid project");
            let child = if item.has("folder") {
                field(&item["folder"], 220, 1)?
            } else {
                "."
            };
            check!(
                if single {
                    child == "."
                } else {
                    !child.starts_with('.') && !child.contains(['/', '\\'])
                },
                400,
                "Choose this repository or one of the listed subfolders."
            );
            let path = if single {
                root.clone()
            } else {
                root.join(child)
            };
            check!(
                checkout(&path)?,
                409,
                "Select a primary Git checkout without symlinks."
            );
            let inherited = self.c.space_at(&path)?;
            check!(
                !inherited.is_object()
                    || Path::new(inherited.s("path")) == root
                    || single && inherited["name"].as_str() == space,
                409,
                "A nested workspace owns this repository."
            );
            let linked = identity(&links, &path);
            let say = |text: String| moved::from_here(&self.cwd, &path, text);
            // Its tickets follow and its settings stay: nothing is to be chosen.
            if let Some(text) = moved::hint(&self.c, &path) {
                return Err(fault(409, say(text)));
            }
            let default = config::clean_id(name(&path), "project");
            let id = slug(item["project"].as_str().or(linked).unwrap_or(&default))?;
            if let Some(at) = links.get(id).filter(|p| **p != path) {
                let gone = self.c.astray(id)?;
                let stays = || say(moved::stays(id, at));
                return Err(fault(409, gone.unwrap_or_else(stays)));
            }
            check!(
                paths.insert(path.clone()) && ids.insert(id.to_owned()),
                409,
                "Select each folder and ID once."
            );
            let found = me["projects"].list().iter().find(|p| p["id"] == id);
            if let (Some(space), Some(found)) = (space, found) {
                check!(
                    found["spaces"].strings().contains(&space),
                    409,
                    "This project belongs to a different workspace."
                );
            }
            let local = self.c.recipe(id)?;
            check!(
                linked.is_none() || local.s("check").is_empty() && local.s("regression").is_empty(),
                409,
                "This checkout already has local checks. Keep its configuration."
            );
            let check = command(item, &local, "check")?.or_else(|| suggestion(&path));
            let regression = command(item, &local, "regression")?;
            let mut deps = local["deps"].clone();
            if sandbox {
                // Without them, the checks miss their tools there. A prepare
                // command installs its own.
                if deps.list().is_empty() && local.s("prepare").is_empty() {
                    deps = json!(gates::mountable(&path))
                }
                let commands = [check, regression].into_iter().flatten();
                warnings.extend(commands.filter_map(gates::hidden))
            }
            let mounted = deps.strings().join(",");
            let budget = number(item.get("budget").unwrap_or(&local["budget"]), 0.01, 1000.)?;
            let branch = if local.s("base").is_empty() {
                git::git(&path, &["branch", "--show-current"])?
            } else {
                local.s("base").into()
            };
            let sha = git::rev(&path, &format!("refs/heads/{branch}"))?;
            check!(
                !branch.is_empty() && !sha.is_empty(),
                409,
                "Choose a checkout on a branch with at least one commit."
            );
            let mut o = Opts::parse(vec![
                "--sandbox".into(),
                "--review-all".into(),
                "--".into(),
                path.display().to_string(),
            ])?;
            let cost = budget.to_string();
            for (key, value) in [
                ("project", Some(id)),
                ("space", space),
                ("check", check),
                ("regression", regression),
                ("deps", (!mounted.is_empty()).then_some(mounted.as_str())),
                ("base", Some(branch.as_str())),
                ("budget", Some(&cost)),
            ] {
                if let Some(v) = value {
                    o.fields.insert(key.into(), vec![v.into()]);
                }
            }
            init::init(&self.c, &o, true)?;
            options.push(o);
            projects.push(json!({"folder":child,"project":id,"create":found.is_none(),"branch":branch,"sha":sha,"check":check,"regression":regression,
                "prepare":local["prepare"].as_str().filter(|s|!s.is_empty()),"dependencies":deps,"budget":budget,"delivery":local["delivery"],
                "spaces":found.map(|p|p["spaces"].clone()).unwrap_or_else(||json!([space.unwrap_or("Main")]))}).compact())
        }
        let preview=json!({"root":root,"profile":self.c.name,"server":if self.c.local(){"SQLite"}else{self.c.url()},
            "account":me["actor"]["account"],"space":space,"bindWorkspace":!single,"projects":projects,"warnings":(!warnings.is_empty()).then_some(warnings),"sandbox":"linux","approval":"required"}).compact();
        check!(
            units(&preview.to_string()) < 4800,
            400,
            "Preview fewer projects so the full configuration is visible."
        );
        Ok((preview, options))
    }
    pub(super) fn link(&mut self, b: &V) -> Result<V> {
        let turn = self.latest()?;
        let action = b.s("action");
        if action == "inspect" {
            return self.inspect_folder(b);
        }
        self.check(&turn)?;
        let p = &self.pending_link;
        if action == "preview" {
            check!(
                !turn.b("confirmFolder") || p.is_null(),
                409,
                "Use confirm without changing the preview."
            );
            let (preview, _) = self.plan_folder(b)?;
            self.check(&turn)?;
            check!(
                p["turn"] != turn["nonce"] || p["snapshot"] == preview,
                409,
                "Only one folder proposal per message."
            );
            self.pending_link =
                json!({"request":b,"at":now(),"turn":turn["nonce"],"snapshot":preview});
            return Ok(preview.with(json!({"reply":"Show the folder, profile, projects, branches, checks, mounted dependencies, limits and warnings. Identify any shared project creation. Ask for “Confirm this folder” or “Je confirme ce dossier”. Wait for the next message and call link with only action=confirm. No commands run at setup."})));
        }
        check!(
            action == "confirm"
                && p.is_object()
                && turn.b("confirmFolder")
                && p["turn"] == turn["previous"]
                && (0..300000).contains(&(now() - p.i("at"))),
            409,
            "Preview this folder and wait for confirmation naming the folder."
        );
        check!(
            b.as_object().is_some_and(|o| o
                .iter()
                .all(|(k, v)| k == "action" || p["request"].get(k) == Some(v))),
            400,
            "The confirmation cannot change the approved settings."
        );
        let (preview, options) = self.plan_folder(&p["request"])?;
        check!(
            preview == p["snapshot"],
            409,
            "The proposed folder, branch or settings changed. Preview again."
        );
        self.consume(&turn, "link")?;
        self.pending_link = V::Null;
        if preview.b("bindWorkspace") {
            self.c
                .bind_space(Path::new(preview.s("root")), preview.s("space"), true)?;
        }
        let mut linked = vec![];
        let result = options.iter().try_for_each(|o| -> Result<()> {
            init::init(&self.c, o, false)?;
            linked.push(o.s("project"));
            Ok(())
        });
        self.scope = scope::resolve(&self.c, &self.cwd)?;
        self.projects = self.scope["projects"].list().to_vec();
        let space = if self.scope["kind"] == "space" {
            self.scope["space"].as_str()
        } else {
            None
        };
        topics::scope(
            &self.folder,
            &self.topic,
            &self.projects,
            self.c.profile.s("device"),
            space,
        )?;
        result?;
        Ok(json!({"kind":self.scope["kind"],"space":self.scope["space"],"project":self.scope["project"],"linked":linked,
            "reply":"The folder is ready in this conversation. Offer to verify each baseline in chat. Wait for a new request to run work."}).compact())
    }
}
