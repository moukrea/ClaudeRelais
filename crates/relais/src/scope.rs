use crate::{client::Client, common::*, moved};
use std::collections::BTreeSet;

pub(crate) fn resolve(c: &Client, cwd: &Path) -> Result<V> {
    let cwd = cwd.canonicalize()?;
    let spaces = c.spaces()?;
    let within = |p: &Path| spaces.iter().find(|s| p.starts_with(s.s("path")));
    let current = within(&cwd);
    let links = c.links()?;
    let root = c.topic_root(&cwd)?;
    let base = json!({"root":root,"profile":c.name,"projects":[]});
    if let Some(id) = c.project_at(&cwd)? {
        let me = c.me()?;
        let projects = me["projects"]
            .list()
            .iter()
            .filter(|p| p["id"] == id)
            .collect::<Vec<_>>();
        let names = projects
            .first()
            .map_or_else(Vec::new, |p| p["spaces"].strings());
        let space = current
            .map(|s| s.s("name"))
            .filter(|s| names.contains(s))
            .or_else(|| {
                if names.len() == 1 {
                    Some(names[0])
                } else {
                    None
                }
            });
        let mut s = base.with(
            json!({"kind":"project","project":id,"projects":projects,"space":space}).compact(),
        );
        if projects.is_empty() {
            s["hint"]=json!(tr("Project unavailable. Check your profile and permissions with claude-relais whoami."))
        }
        return Ok(s);
    }
    // Never collect all projects below an unlinked ancestor. Only direct
    // children sharing one unambiguous workspace qualify for inference.
    let local = links
        .iter()
        .filter(|(_, path)| {
            let relevant = if current.is_some() {
                path.starts_with(&root)
            } else {
                path.parent() == Some(&cwd)
            };
            relevant && within(path) == current && path.canonicalize().ok().as_ref() == Some(*path)
        })
        .map(|(k, _)| k.as_str())
        .collect::<BTreeSet<_>>();
    let me = if !local.is_empty() { c.me()? } else { V::Null };
    let mut list = me["projects"]
        .list()
        .iter()
        .filter(|p| local.contains(p.s("id")))
        .collect::<Vec<_>>();
    if let Some(cur) = current {
        list.retain(|p| p["spaces"].list().contains(&cur["name"]));
        let mut scope = base.with(json!({"kind":"space","space":cur["name"],"projects":list}));
        if list.is_empty() {
            scope["hint"]=json!(tr("No accessible project linked in this workspace. Run claude-relais init inside a repository here."))
        }
        return Ok(scope);
    }
    if list.is_empty() {
        if let Some(hint) = moved::hint(c, &cwd) {
            return Ok(base.with(json!({"kind":"unbound","moved":true,"hint":hint})));
        }
        return Ok(base.with(json!({"kind":"unbound","hint":tr("No project linked here. Enter a project or run claude-relais init --space Studio in its parent folder.")})));
    }
    let common = list[0]["spaces"]
        .list()
        .iter()
        .filter(|name| list.iter().all(|p| p["spaces"].list().contains(name)))
        .collect::<Vec<_>>();
    if common.len() != 1 {
        return Ok(base.with(json!({"kind":"ambiguous","hint":tr("Multiple possible workspaces. Enter a project or link this folder with claude-relais init --space NAME.")})));
    }
    Ok(base.with(json!({"kind":"space","space":common[0],"inferred":true,"projects":list})))
}
pub(crate) fn describe(c: &Client, scope: &V) -> Result<V> {
    let links = c.links()?;
    let projects=scope["projects"].list().iter().map(|p|json!({"id":p["id"],"role":p["role"],"spaces":p["spaces"],"path":links.get(p.s("id"))})).collect::<Vec<_>>();
    Ok(scope.clone().with(json!({"projects":projects})))
}
pub(crate) fn label(scope: &V) -> String {
    let title = if scope.has("project") {
        format!("{}{}", tr("Project "), scope.s("project"))
    } else if scope.has("space") {
        format!("{}{}", tr("Workspace "), scope.s("space"))
    } else {
        tr("Unlinked folder").to_owned()
    };
    format!(
        "Relais · {}{}{}{}",
        title,
        tr(" · profile "),
        scope.s("profile"),
        if scope.b("inferred") {
            tr(" · inferred workspace")
        } else {
            ""
        }
    )
}
pub(crate) fn human(s: &V) -> String {
    let mut rows = vec![label(s), s.s("root").into()];
    if s.has("space") && s.has("project") {
        rows.push(format!("{}{}", tr("Workspace · "), s.s("space")))
    }
    for p in s["projects"].list() {
        rows.push(format!(
            "  {} · {} · {}",
            p.s("id"),
            crate::commands::output::label("role", p.s("role")),
            p.s("path")
        ))
    }
    if s.has("hint") {
        rows.push(s.s("hint").into())
    }
    rows.join("\n")
}
