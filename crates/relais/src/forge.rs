use crate::{common::*, git, process::capture};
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
    )?;
    ensure!(
        out.ok && !out.truncated,
        "{cli} · {}",
        one_line(&out.err, 600)
    );
    Ok(out.out.trim().into())
}
pub(crate) fn info(w: &V, r: &V) -> Option<V> {
    let branch = w.s("branch");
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
pub(crate) fn publish(w: &V, t: &V, r: &V) -> Result<String> {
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
    let branch = w.s("branch");
    let body = format!(
        "{}\n\n{}\n\nCommit {commit}\n{}",
        t.s("id"),
        t["evidence"].s("summary"),
        t["evidence"]["gates"].strings().join(" · ")
    );
    git::git(
        git::source(w),
        &["push", "origin", &format!("{commit}:refs/heads/{branch}")],
    )?;
    if let Some(existing) = info(w, r).filter(|v| !v.b("closed") && !v.b("merged")) {
        check!(
            existing["sha"] == commit && existing["base"] == base,
            409,
            "The existing request does not match the expected commit or base."
        );
        return Ok(existing.s("url").into());
    }
    let mut args = vec![if github { "pr" } else { "mr" }, "create"];
    if t["risk"] == "high" {
        args.push("--draft")
    }
    if github {
        args.extend([
            "--base",
            base,
            "--head",
            branch,
            "--title",
            t.s("title"),
            "--body",
            &body,
        ])
    } else {
        args.extend([
            "--source-branch",
            branch,
            "--target-branch",
            base,
            "--title",
            t.s("title"),
            "--description",
            &body,
            "--yes",
        ])
    }
    let result = remote(w, cli, &args)?;
    let link = re!(r"https://\S+/(?:pull|merge_requests)/[0-9]+").find(&result);
    link.map(|m| m.as_str().into()).ok_or_else(|| {
        fault(
            409,
            "Pull or merge request URL unavailable. Check your Git host.",
        )
    })
}
