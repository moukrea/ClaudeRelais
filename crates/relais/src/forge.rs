use crate::{
    common::*,
    config::State,
    git,
    process::{capture, Cancel},
};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};
fn remote(w: &V, cli: &str, args: &[&str]) -> Result<String> {
    let out = capture(
        Command::new(cli)
            .current_dir(git::source(w))
            .env("GH_PROMPT_DISABLED", "1")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env_remove("GH_REPO")
            .env_remove("GITLAB_REPO")
            .args(args),
        45,
        2 * 1024 * 1024,
    )
    // Which tool: a service may not find the one that a terminal does.
    .map_err(|e| anyhow!("{cli} · {e}"))?;
    ensure!(
        out.ok && !out.truncated,
        "{cli} · {}",
        one_line(&out.err, 600)
    );
    Ok(out.out.trim().into())
}
/// How long a host is left before it is asked again.
pub(crate) fn pace() -> Duration {
    Duration::from_millis(envvar("RELAIS_TEST_FORGE_MS").parse().unwrap_or(15_000))
}
pub(crate) fn rest(stop: &Cancel, time: Duration) -> Result<()> {
    let wait = Instant::now();
    while wait.elapsed() < time {
        check!(!stop.stopped(), 409, "Stopped");
        std::thread::sleep(Duration::from_millis(100).min(time));
    }
    Ok(())
}
/// A single printable line, or nothing. Used for names a session proposes.
pub(crate) fn line(text: &str) -> Option<String> {
    let text = text.trim();
    (!text.is_empty() && units(text) <= 200 && !text.chars().any(char::is_control))
        .then(|| text.to_owned())
}
/// A title as a branch segment: accents fold to their letter (« zéro » gives
/// « zero »), everything else that is not a letter or a digit becomes a dash.
fn words(title: &str) -> String {
    let folded = title
        .to_lowercase()
        .nfkd()
        .filter(|c| !is_combining_mark(*c))
        .map(|c| match c {
            'œ' => "oe".into(),
            'æ' => "ae".into(),
            'ß' => "ss".into(),
            'ø' => "o".into(),
            'ł' => "l".into(),
            'đ' | 'ð' => "d".into(),
            'þ' => "th".into(),
            other => other.to_string(),
        })
        .collect::<String>();
    re!("[^a-z0-9]+")
        .replace_all(&folded, "-")
        .trim_matches('-')
        .to_owned()
}
/// What a title says after the kind of change it begins with, as in "fix: ".
pub(crate) fn untyped(title: &str) -> Option<&str> {
    let kind = re!(
        r"(?i)^(?:feat|fix|docs?|chore|refactor|tests?|perf|style|build|ci|revert)(?:\([^)]*\))?!?: +"
    );
    kind.find(title).map(|m| &title[m.end()..])
}
fn fill(template: &str, w: &V, t: &V) -> String {
    let title = w["proposal"]["title"].as_str().unwrap_or(t.s("title"));
    let title = one_line(title, 200);
    // The template may say the kind of change itself, or a folder of branches.
    let plain = untyped(&title).unwrap_or(&title);
    let typed = re!(r"^[\w-]+(?:\([^)]*\))?!?: ").is_match(template);
    let slug = words(if template.contains('/') {
        plain
    } else {
        &title
    });
    template
        .replace("{id}", t.s("id"))
        .replace("{project}", w.s("project"))
        .replace("{external}", t.s("external"))
        .replace("{slug}", cut(&slug, 48).trim_end_matches('-'))
        .replace("{title}", if typed { plain } else { &title })
}
/// A request holds every commit of its ticket. Once a correction gave its own
/// name to the last one, the request keeps the name of the whole.
fn whole(w: &V) -> V {
    let name = json!({"commit":w["proposal"]["whole"],"title":w["proposal"]["whole"]}).compact();
    let mut w = w.clone();
    w["proposal"].merge(name);
    w
}
/// The branch is about to get a commit of another name: the one it has is kept
/// for the request.
pub(crate) fn keep(w: &mut V, t: &V) {
    let names = &w["proposal"];
    let name = ["whole", "title", "commit"]
        .iter()
        .find_map(|key| names[*key].as_str())
        .unwrap_or(t.s("title"))
        .to_owned();
    w["proposal"]["whole"] = json!(name)
}
/// The recipe template wins, then the name the session derived from the
/// project's rules, then the ticket title.
pub(crate) fn subject(w: &V, t: &V, r: &V) -> String {
    [
        fill(r.s("commitSubject"), w, t),
        w["proposal"].s("commit").to_owned(),
        t.s("title").to_owned(),
    ]
    .iter()
    .find_map(|s| line(&one_line(s, 200)))
    .unwrap_or_else(|| t.s("id").to_owned())
}
/// The branch a request lives on: the one it has, whatever its new commit is
/// called. The ticket branch is the fallback whenever a chosen name is malformed,
/// is the delivery base or already belongs to something else on the remote.
fn remote_branch(w: &V, t: &V, r: &V, base: &str, head: &str) -> Result<String> {
    let dir = git::source(w);
    for name in [
        w["delivery"].s("branch").to_owned(),
        fill(r.s("branchName"), w, t),
        w["proposal"].s("branch").to_owned(),
    ] {
        let Some(name) = line(&name) else { continue };
        if name == base
            || name.starts_with('-')
            || git::try_git(dir, &["check-ref-format", "--branch", &name])?.is_empty()
        {
            continue;
        }
        let listed = git::git(
            dir,
            &[
                "ls-remote",
                "--heads",
                "origin",
                &format!("refs/heads/{name}"),
            ],
        )?;
        let live = listed.split_whitespace().next().unwrap_or_default();
        if live.is_empty() || live == head || w["delivery"]["branch"] == name {
            return Ok(name);
        }
    }
    Ok(w.s("branch").to_owned())
}
pub(crate) fn info(w: &V, r: &V) -> Option<V> {
    let branch = w["delivery"]["branch"]
        .as_str()
        .unwrap_or_else(|| w.s("branch"));
    match r.s("delivery") {
        "github" => {
            let out = remote(
                w,
                "gh",
                &[
                    "pr",
                    "view",
                    branch,
                    "--json",
                    "url,state,headRefOid,baseRefName,mergeCommit,statusCheckRollup",
                ],
            )
            .ok()?;
            let v: V = serde_json::from_str(&out).ok()?;
            let statuses = v["statusCheckRollup"]
                .list()
                .iter()
                .map(|row| {
                    ["conclusion", "state", "status"]
                        .into_iter()
                        .map(|k| row.s(k))
                        .find(|x| !x.is_empty())
                        .unwrap_or_default()
                })
                .collect::<Vec<_>>();
            Some(json!({"url":v["url"],"sha":v["headRefOid"],"base":v["baseRefName"],"merged":v["state"]=="MERGED","closed":v["state"]=="CLOSED","mergeCommit":v["mergeCommit"]["oid"],"pipeline":statuses}).compact())
        }
        "gitlab" => {
            let v: V = serde_json::from_str(
                &remote(w, "glab", &["mr", "view", branch, "--output", "json"]).ok()?,
            )
            .ok()?;
            Some(json!({"url":v["web_url"],"sha":v["sha"],"base":v["target_branch"],"merged":v["state"]=="merged","closed":v["state"]=="closed","mergeCommit":v["merge_commit_sha"],"pipeline":v["head_pipeline"]["status"]}).compact())
        }
        _ => None,
    }
}
/// Where the pipeline of a request stands. Nothing is said of a host that
/// reports none: it may only be late.
#[derive(Debug, PartialEq)]
pub(crate) enum Pipeline {
    Silent,
    Running,
    Green,
    Failed,
}
pub(crate) fn pipeline(info: &V) -> Pipeline {
    let states = info["pipeline"]
        .strings()
        .into_iter()
        .chain(info["pipeline"].as_str())
        .map(str::to_lowercase)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>();
    let any = |list: &[&str]| states.iter().any(|s| list.contains(&s.as_str()));
    if any(&[
        "failure",
        "failed",
        "timed_out",
        "error",
        "action_required",
        "startup_failure",
        "cancelled",
        "canceled",
    ]) {
        Pipeline::Failed
    } else if states.is_empty() {
        Pipeline::Silent
    } else if states
        .iter()
        .all(|s| matches!(s.as_str(), "success" | "neutral" | "skipped"))
    {
        Pipeline::Green
    } else {
        Pipeline::Running
    }
}
/// Merge a request whose checks have passed, for the commit that was verified
/// and no other.
pub(crate) fn merge(w: &V, r: &V) -> Result<()> {
    let delivery = &w["delivery"];
    let (branch, head) = (delivery.s("branch"), sha(delivery.s("sha"))?);
    let how = format!("--{}", r.s("merge"));
    if r["delivery"] == "github" {
        remote(
            w,
            "gh",
            &["pr", "merge", branch, &how, "--match-head-commit", head],
        )?;
    } else {
        let mut args = vec![
            "mr",
            "merge",
            branch,
            "--sha",
            head,
            "--yes",
            "--auto-merge=false",
        ];
        if r["merge"] != "merge" {
            args.push(&how)
        }
        remote(w, "glab", &args)?;
    }
    Ok(())
}
/// The commit that goes out for a verified one.
fn outgoing(w: &V, t: &V, r: &V) -> Result<String> {
    let commit = sha(t["evidence"].s("sha"))?;
    if w.has("bundle") {
        return Ok(commit.to_owned());
    }
    // On the base that its checks ran on: it undoes nothing of what landed
    // since, and is the same commit each time it is sent.
    let dir = git::source(w);
    let tip = git::tip(dir, w.s("baseRef"), w)?;
    let parent = git::git(dir, &["merge-base", &tip, commit])?;
    git::delivery_commit(dir, commit, &parent, &subject(w, t, r))
}
/// The request of a branch, unless it has none. A host that gives no answer
/// says neither: it is asked for what it always has.
pub(crate) fn known(w: &V, r: &V) -> Result<Option<V>> {
    let found = info(w, r);
    if found.is_some() {
        return Ok(found);
    }
    match r.s("delivery") {
        "github" => remote(w, "gh", &["pr", "list", "--limit", "1"]),
        _ => remote(w, "glab", &["mr", "list", "--per-page", "1"]),
    }?;
    Ok(info(w, r))
}
/// The request of a delivery that went out before it was cut short, once
/// someone has merged that very commit.
pub(crate) fn merged(record: &V, t: &V, r: &V) -> Result<Option<V>> {
    let w = &whole(record);
    let sent = &w["delivery"]["sha"];
    if sent.is_null() || *sent != outgoing(w, t, r)? {
        return Ok(None);
    }
    let ours = |v: &V| {
        v.b("merged")
            && v["sha"] == *sent
            && format!("refs/heads/{}", v.s("base")) == w.s("baseRef")
    };
    Ok(known(w, r)?.filter(ours))
}
/// Publish the verified tree as one commit that follows the project's
/// conventions. Bundles keep their step history. Returns the request, which may
/// be merged already, and keeps with the worktree what was pushed.
pub(crate) fn publish(c: &State, record: &mut V, t: &V, r: &V, stop: &Cancel) -> Result<V> {
    let w = &whole(record);
    let base = w
        .s("baseRef")
        .strip_prefix("refs/heads/")
        .context("Delivery target changed")?;
    let github = r["delivery"] == "github";
    check!(
        github || r["delivery"] == "gitlab",
        409,
        "Git host not configured"
    );
    let cli = if github { "gh" } else { "glab" };
    remote(w, cli, &["--version"])?;
    let commit = sha(t["evidence"].s("sha"))?;
    let dir = git::source(w);
    let title = subject(w, t, r);
    let head = outgoing(w, t, r)?;
    let branch = remote_branch(w, t, r, base, &head)?;
    let delivery = json!({"sha":head,"branch":branch});
    let body = format!(
        "{}\n\n{}\n\nCommit {commit}\n{}",
        t.s("id"),
        t["evidence"].s("summary"),
        t["evidence"]["gates"].strings().join(" · ")
    );
    // A corrected delivery replaces the previous one on its own branch. The
    // lease names the commit Relais published, so nothing else can be lost.
    let previous = w["delivery"].s("sha");
    let lease = format!("--force-with-lease=refs/heads/{branch}:{previous}");
    let target = format!("{head}:refs/heads/{branch}");
    let mut push = vec!["push"];
    if w["delivery"]["branch"] == branch && !previous.is_empty() && previous != head {
        push.push(&lease)
    }
    push.extend(["origin", &target]);
    git::git(dir, &push)?;
    // Even if the host then opens no request: the next try replaces it.
    record["delivery"] = delivery.clone();
    git::save(c, record)?;
    let known = w.clone().with(json!({"delivery":delivery}));
    // Closed, or merged with another commit, a request does not carry this one.
    let over = |v: &V| v.b("closed") || v.b("merged") && v["sha"] != head;
    let late = |v: &V| !over(v) && v["sha"] != head;
    let mut request = info(&known, r);
    // A host takes a moment to show the commit that a branch has just received.
    for wait in [1, 2, 4, 8, 15, 30] {
        if request.as_ref().is_some_and(late) {
            rest(stop, pace() * wait / 15)?;
            request = info(&known, r).or(request)
        }
    }
    if let Some(existing) = request.filter(|v| !over(v)) {
        check!(
            existing["sha"] == head && existing["base"] == base,
            409,
            "The existing request does not match the expected commit or base."
        );
        return Ok(existing);
    }
    let mut args = vec![if github { "pr" } else { "mr" }, "create"];
    if t["risk"] == "high" && r["merge"] == "person" {
        args.push("--draft")
    }
    if github {
        args.extend([
            "--base", base, "--head", &branch, "--title", &title, "--body", &body,
        ])
    } else {
        args.extend([
            "--source-branch",
            &branch,
            "--target-branch",
            base,
            "--title",
            &title,
            "--description",
            &body,
            "--yes",
        ])
    }
    let result = remote(w, cli, &args)?;
    let link = re!(r"https://\S+/(?:pull|merge_requests)/[0-9]+").find(&result);
    link.map(|m| json!({"url":m.as_str()})).ok_or_else(|| {
        fault(
            409,
            "Pull or merge request URL unavailable. Check your Git host.",
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slug_keeps_accented_letters() {
        assert_eq!(words("Garder le prix zéro"), "garder-le-prix-zero");
        assert_eq!(
            words("  Œuvre : façade Straße, ÉTÉ n°2 "),
            "oeuvre-facade-strasse-ete-n-2"
        );
        let t = json!({"id":"R-0123456789","title":"Garder le prix zéro","external":""});
        assert_eq!(
            fill("fix/{slug}", &json!({"project":"demo"}), &t),
            "fix/garder-le-prix-zero"
        );
    }
    #[test]
    fn the_kind_of_change_is_said_once() {
        let t = json!({"id":"R-0123456789","title":"feat: export the cart","external":"SHOP-12"});
        let mut w = json!({"project":"demo"});
        for (template, name) in [
            ("fix: {external} {title}", "fix: SHOP-12 export the cart"),
            ("{external} {title}", "SHOP-12 feat: export the cart"),
            (
                "feature/{external}-{slug}",
                "feature/SHOP-12-export-the-cart",
            ),
            ("{slug}", "feat-export-the-cart"),
        ] {
            assert_eq!(fill(template, &w, &t), name)
        }
        // A correction names its own commit, and the request stays what it was.
        let plain = json!({});
        w["proposal"] = json!({"commit":"fix: say Download","title":"fix: say Download","whole":"feat: export the cart"});
        assert_eq!(subject(&w, &t, &plain), "fix: say Download");
        assert_eq!(subject(&whole(&w), &t, &plain), "feat: export the cart");
        assert_eq!(fill("{slug}", &whole(&w), &t), "feat-export-the-cart");
        w["proposal"] = json!({"commit":"fix: say Download"});
        assert_eq!(whole(&w), w);
    }
}
