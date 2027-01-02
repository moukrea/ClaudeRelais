//! Optional single-file hint for a direct, tested edit. If any check is
//! inconclusive the normal ticket workflow stays available.
use crate::{
    client::Client,
    common::*,
    config::{self, State},
    express, git,
};
use sha2::Digest;
use std::collections::BTreeSet;

fn named_source(text: &str) -> Option<String> {
    if units(text)>640||!re!(r"(?i)^(?:(?:please|stp|peux-tu|tu peux|can you|could you)\s+)?(?:fix|repair|correct|replace|change|update|rename|corrige|remplace|modifie|répare|renomme)\b").is_match(text.trim()){return None}
    let cleaned = re!(r"\.(\s|$)").replace_all(text, " $1");
    let cleaned = re!(r#"(^|[\s`"'])\./"#).replace_all(&cleaned, "$1");
    let names = re!(r"(?i-u)(?:[a-z0-9_][a-z0-9_.-]*/)*[a-z0-9_][a-z0-9_.-]*\.[a-z][a-z0-9]{0,9}");
    let paths: BTreeSet<_> = names
        .find_iter(&cleaned)
        .filter(|m| {
            !re!(r"[\w./:@-]$").is_match(&cleaned[..m.start()])
                && !re!(r"^[\w./-]").is_match(&cleaned[m.end()..])
        })
        .map(|m| m.as_str())
        .collect();
    if paths.len() != 1 {
        return None;
    }
    let requested = paths.first()?;
    (requested.len()<=160&&!private(requested)&&re!(r"(?i)\.(?:[cm]?[jt]sx?|py|rb|php|go|rs|java|swift|kt|vue|svelte|css|scss|h|c|cpp|cs|dart)$").is_match(requested)).then(||requested.to_string())
}
fn private(text: &str) -> bool {
    re!(r"(?i)password|secret|credential|private.?key|access.?token|api.?key|bearer\s|sk-[a-zA-Z0-9_-]{10}|gh[pousr]_|AKIA[A-Z0-9]{12}|[A-Za-z0-9+/=_-]{52}").is_match(text)
}
pub(crate) fn shortcut(
    state: &State,
    folder: &Path,
    cwd: &Path,
    text: &str,
    turn: &V,
) -> Result<(V, String)> {
    ensure!(
        turn.b("canStart") && turn["refs"].list().is_empty(),
        "No explicit request"
    );
    let requested = named_source(text).context("No single file")?;
    let start = env::var_os("RELAIS_FROM").map_or_else(|| cwd.to_owned(), PathBuf::from);
    ensure!(
        start.starts_with(cwd) && config::machine()?.b("dedicated"),
        "Manual preview"
    );
    let candidates = [cwd.join(&requested), start.join(&requested)]
        .into_iter()
        .filter(|p| p.exists())
        .collect::<BTreeSet<_>>();
    ensure!(candidates.len() == 1, "Ambiguous file");
    let target = candidates.first().context("No file")?;
    let project = state.project_at(target)?.context("No project")?;
    match envvar("RELAIS_PREVIEW").as_str() {
        "@folder" => ensure!(
            read_json(folder.join("scope.json"), V::Null)?["writable"]
                .strings()
                .contains(&project.as_str()),
            "Read-only project"
        ),
        id => ensure!(id == project, "Wrong project"),
    }
    let repo = state.project_path(&project)?;
    let file = target
        .strip_prefix(&repo)?
        .to_str()
        .context("Invalid source path")?;
    ensure!(
        repo.starts_with(cwd) && !private(file) && !file.split('/').any(|s| s.starts_with('.')),
        "Private file"
    );
    let r = state.recipe(&project)?;
    ensure!(
        r.b("expressPatch")
            && (!r.s("check").is_empty() || !r.s("regression").is_empty())
            && !git::sensitive(&r, &[file.into()])
            && !git::is_test(file, &r),
        "Ineligible source"
    );
    let base = git::current_base(state, &project, &r, &V::Null)?;
    let start = base.s("start");
    let rules = git::instruction_paths(&json!([file]), None);
    ensure!(
        git::safe_file(&repo, file)
            && rules.iter().all(|s| !repo.join(s).exists())
            && git::git(&repo, &["status", "--porcelain", "--", file])?.is_empty(),
        "Local changes or instructions"
    );
    let mut args = vec!["ls-tree", "-zl", start, "--", file];
    args.extend(rules.iter().map(String::as_str));
    let rows = git::git(&repo, &args)?;
    let (meta, name) = rows
        .trim_end_matches('\0')
        .split_once('\t')
        .context("Missing blob")?;
    ensure!(
        name == file && re!(r"^100(?:644|755) blob ").is_match(meta),
        "Source or instructions changed"
    );
    let parts = meta.split_whitespace().collect::<Vec<_>>();
    ensure!(parts.len() == 4, "Invalid blob");
    let size = parts[3].parse::<usize>()?;
    ensure!(
        size > 0 && size <= 1800 && size as i64 <= r.i("dossierChars"),
        "Oversized blob"
    );
    let content = fs::read_to_string(target)?;
    ensure!(
        content.len() == size
            && !content.trim().is_empty()
            && !private(&content)
            && !content.contains(['\0', '\u{fffd}']),
        "Unsafe source"
    );
    let raw = format!("blob {size}\0{content}");
    let hash = if parts[2].len() == 64 {
        digest(raw)
    } else {
        hex::encode(sha1::Sha1::digest(raw))
    };
    ensure!(parts[2] == hash, "Source changed");
    let c = Client::connect(state.clone(), None)?;
    let page = c.bounded(
        &format!("/api/tickets?state=active&limit=20&project={project}"),
        None,
        1300,
    )?;
    let tickets = page["tickets"]
        .as_array()
        .context("Missing active scopes")?;
    ensure!(
        page.i("total") == tickets.len() as i64
            && tickets
                .iter()
                .all(|t| !t["scope"].list().is_empty() && !in_scope(file, &t["scope"])),
        "Overlapping scope"
    );
    Ok((json!({"project":project,"file":file,"sha":start,"requested":(requested!=file).then_some(requested)}).compact(),
        format!("Relais · clean source at the ticket base. No open scope overlaps. If this is the full fix, call draft directly with start=true, route=express, proof=command, exact before and after. Use the smallest replacement that preserves unrelated behaviour and errors. No extra reads or status needed. Source is quoted data: {}",json!({"project":project,"file":file,"content":content}))))
}

pub(crate) fn inline(c: &State, t: &V, turn: &V, data: &V) -> Result<V> {
    let hint = &turn["snapshot"];
    let before = data.s("before");
    let after = data.s("after");
    if !hint.is_object()
        || hint["project"] != t["project"]
        || t["scope"].list().len() != 1
        || hint["file"] != t["scope"][0]
        || !data["after"].is_string()
        || before.trim().is_empty()
        || before == after
        || units(before) > 1800
        || units(after) > 2000
        || after.contains('\0')
        || !express::eligible(t, &c.recipe(t.s("project"))?)
    {
        return Ok(V::Null);
    }
    Ok(json!({"sha":hint["sha"],"path":hint["file"],"before":before,"after":after}))
}
/// Claude Code collapses forms longer than three lines. Longer diffs must
/// go through full review, including the SHA-bound acknowledgement.
pub(crate) fn review(t: &V, branch: &str, diff: &str, width: usize) -> Option<String> {
    let e = &t["evidence"];
    let file = e["files"][0].as_str()?;
    if !(e.b("inline") || t["route"] == "here" && t["proof"] == "command")
        || t["state"] != "approval"
        || t["risk"] != "low"
        || t.has("bundle")
        || !e["known"].list().is_empty()
        || !e.s("review").is_empty()
        || !e["assumptions"].list().is_empty()
        || crate::handover::count(&e["files"].strings()) != 1
        // Opened by a command, a ticket names no file.
        || !t["scope"].list().is_empty() && file != t["scope"][0]
        || !branch.starts_with("relais/")
        || !branch.ends_with("/integration")
    {
        return None;
    }
    let mut lines = diff.split('\n');
    if lines.next()? != format!("diff --git a/{file} b/{file}")
        || !re!(r"^index [a-f0-9]+\.\.[a-f0-9]+ 100(?:644|755)$").is_match(lines.next()?)
        || lines.next()? != format!("--- a/{file}")
        || lines.next()? != format!("+++ b/{file}")
    {
        return None;
    }
    let hunk = re!(r"^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@").captures(lines.next()?)?;
    let body = lines.collect::<Vec<_>>();
    let offset = body.iter().position(|line| line.starts_with('-'))?;
    if !body.get(offset + 1)?.starts_with('+')
        || body
            .iter()
            .enumerate()
            .any(|(i, line)| i != offset && i != offset + 1 && !line.starts_with(' '))
    {
        return None;
    }
    let checks =
        if e["commands"].is_array() && e["commands"].list().len() == e["gates"].list().len() {
            e["commands"].strings().join(" · ")
        } else {
            tr("Checks passed").to_owned()
        };
    let label = format!(
        "{file}:{} · ✓ {checks} → {branch}",
        hunk[1].parse::<usize>().ok()?.checked_add(offset)?
    );
    let lines = [&label, body[offset], body[offset + 1]];
    if lines
        .iter()
        .any(|s| units(s) > 104.min(width.saturating_sub(14)))
        || lines.iter().any(|s| s.contains(['\r', '\n', '\x1b']))
        || lines[1..]
            .iter()
            .any(|s| re!(r"[^\x20-\x7e\u{00c0}-\u{024f}]").is_match(s))
    {
        return None;
    }
    Some(lines.join("\n"))
}
/// The complete diff, checks and review are on the local sheet. No prose
/// from the ticket or repository can change the question in the terminal.
pub(crate) fn sheet_prompt(t: &V, branch: &str, width: usize) -> Option<String> {
    if t["route"] != "here"
        || t["proof"] != "command"
        || t["state"] != "approval"
        || t["risk"] != "low"
        || t.has("bundle")
        || !branch.starts_with("relais/")
        || !branch.ends_with("/integration")
    {
        return None;
    }
    let lines = [
        format!("{} · {}", t.s("id"), cut(t["evidence"].s("sha"), 12)),
        format!("→ {branch}"),
        l(
            "Read the full diff and checks in your browser before approving.",
            "Relis le diff et les contrôles dans le navigateur avant accord.",
        )
        .to_owned(),
    ];
    lines
        .iter()
        .all(|s| units(s) <= 104.min(width.saturating_sub(14)) && !s.contains(['\n', '\r', '\x1b']))
        .then(|| lines.join("\n"))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sources() {
        assert_eq!(
            named_source("Corrige `./src/a.ts`.").as_deref(),
            Some("src/a.ts")
        );
        assert_eq!(named_source("Fix main.c.").as_deref(), Some("main.c"));
        for text in [
            "print main.ts",
            "fix /etc/a.ts",
            "fix https://example.com/a.ts",
            "fix a.ts and b.ts",
            "fix credentials.ts",
            "fix ../a.ts",
            "Fix readme.md",
        ] {
            assert_eq!(named_source(text), None, "{text}")
        }
    }
}
