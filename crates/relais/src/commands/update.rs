//! Self-update, as in Claude Passerelle and Claude Bascule: the newest
//! published release compared with this build. Looking never installs.
//! `--apply` runs the same install command a person would paste.
use super::Opts;
use crate::{client, common::*};

const REPO: &str = "moukrea/ClaudeRelais";
const CURRENT: &str = env!("CARGO_PKG_VERSION");

/// `v1.2.3` or `1.2.3`. A pre-release or build suffix is ignored.
fn parse(tag: &str) -> Option<(u64, u64, u64)> {
    let core = tag.trim().trim_start_matches('v');
    let mut parts = core.split(['-', '+']).next()?.split('.');
    let mut next = || parts.next()?.parse::<u64>().ok();
    Some((next()?, next()?, next()?))
}
fn newer(tag: &str, than: &str) -> bool {
    matches!((parse(tag), parse(than)), (Some(a), Some(b)) if a > b)
}
/// Published releases, newest version first. Drafts and pre-releases stay out.
fn releases() -> Result<Vec<V>> {
    // The override exists for the tests, which answer from a loopback port.
    let url = env::var("RELAIS_RELEASES")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("https://api.github.com/repos/{REPO}/releases?per_page=30"));
    let data = client::remote(&client::transport()?, &url, None, None, 20000).map_err(|e| {
        fault(
            502,
            format!(
                "{} · {e}",
                l(
                    "GitHub did not list the releases",
                    "GitHub n'a pas donné la liste des versions"
                )
            ),
        )
    })?;
    let mut list: Vec<V> = data
        .list()
        .iter()
        .filter(|r| {
            r["draft"] != true && r["prerelease"] != true && parse(r.s("tag_name")).is_some()
        })
        .cloned()
        .collect();
    list.sort_by_key(|r| std::cmp::Reverse(parse(r.s("tag_name"))));
    Ok(list)
}
/// What changed since `current`: each newer release under its version.
fn notes(list: &[V], current: &str) -> String {
    let mut out = String::new();
    for r in list
        .iter()
        .filter(|r| newer(r.s("tag_name"), current))
        .take(15)
    {
        out += &format!("# {}\n", r.s("tag_name").trim_start_matches('v'));
        for line in r
            .s("body")
            .lines()
            .filter(|line| !line.starts_with("Install or update"))
        {
            out += line.trim_end();
            out.push('\n');
        }
        out.push('\n');
    }
    out.trim_end().to_owned()
}
/// The folder the installer manages, when this build came from it. An update
/// then lands where the running command lives, whatever the default is.
pub(crate) fn managed() -> Option<PathBuf> {
    let exe = env::current_exe().ok()?.canonicalize().ok()?;
    let store = exe.parent()?.parent()?;
    (store.file_name()? == ".claude-relais").then(|| store.parent().map(Path::to_owned))?
}
pub(super) fn update(o: &Opts) -> Result<V> {
    let list = releases()?;
    let latest = list
        .first()
        .map(|r| r.s("tag_name").trim_start_matches('v'));
    let available = latest.is_some_and(|tag| newer(tag, CURRENT));
    let current = format!("Claude Relais {CURRENT} · {}", l("up to date", "à jour"));
    if !o.has("apply") {
        let notes = notes(&list, CURRENT);
        if o.has("json") {
            return Ok(json!({
                "current":CURRENT,"latest":latest,"available":available,"notes":notes,
                "url":list.first().map(|r|r.s("html_url")),
            })
            .compact());
        }
        if !available {
            return Ok(json!(current));
        }
        return Ok(json!(format!(
            "Claude Relais {} {} · {} {CURRENT}\n\n{notes}\n\n{} · claude-relais update --apply",
            latest.unwrap_or_default(),
            l("is available", "est disponible"),
            l("installed", "installée"),
            l("Install it", "L'installer"),
        )));
    }
    if !available && !o.has("force") {
        return Ok(json!(current));
    }
    let script = format!(
        "curl --proto '=https' --tlsv1.2 -fsSL https://github.com/{REPO}/releases/latest/download/install.sh | bash"
    );
    let mut installer = Command::new("bash");
    installer
        .args(["-o", "pipefail", "-c", &script])
        .stdin(Stdio::null());
    if env::var_os("RELAIS_BIN_DIR").is_none() {
        if let Some(dir) = managed() {
            installer.env("RELAIS_BIN_DIR", dir);
        }
    }
    let done = installer
        .status()
        .context(l("bash is required", "bash est requis"))?;
    check!(
        done.success(),
        502,
        l(
            "The update did not finish. The installed version is unchanged.",
            "La mise à jour n'a pas abouti. La version installée n'a pas changé."
        )
    );
    Ok(V::Null)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn versions_and_missed_notes() {
        assert_eq!(parse("v1.2.3"), Some((1, 2, 3)));
        assert_eq!(parse("0.4.0-rc.1"), Some((0, 4, 0)));
        assert_eq!(parse("nightly"), None);
        assert!(newer("v0.10.0", "0.9.12") && !newer("v0.3.0", "0.3.0"));
        let list = [
            json!({"tag_name":"v0.4.0","body":"## New\n- app\nInstall or update: see the README"}),
            json!({"tag_name":"v0.3.1","body":"## Fixes\n- x"}),
            json!({"tag_name":"v0.3.0","body":"## New\n- old"}),
        ];
        let text = notes(&list, "0.3.0");
        assert_eq!(text, "# 0.4.0\n## New\n- app\n\n# 0.3.1\n## Fixes\n- x");
    }
}
