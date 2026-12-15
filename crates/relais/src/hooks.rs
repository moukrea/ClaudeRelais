use crate::{common::*, git};
fn guard(data: &V) -> Result<()> {
    let base = PathBuf::from(envvar("RELAIS_WORKDIR"));
    check!(
        base.is_absolute() && base.canonicalize()? == base,
        403,
        "Outside worktree scope"
    );
    let name = data.s("tool_name");
    if name.starts_with("mcp__relais__") {
        return Ok(());
    }
    check!(
        matches!(name, "Read" | "Write" | "Edit" | "Glob" | "Grep"),
        403,
        "Tool unavailable in this session"
    );
    let input = &data["tool_input"];
    check!(input.is_object());
    let file = input["file_path"]
        .as_str()
        .or_else(|| input["path"].as_str())
        .unwrap_or(".");
    let path = base.join(file);
    let rel = path
        .strip_prefix(&base)
        .map_err(|_| fault(403, "Outside worktree scope"))?;
    let file = rel.to_str().context("Outside worktree scope")?;
    check!(
        !git::secret_file(file)
            && !file
                .split('/')
                .any(|p| matches!(p, ".." | ".git" | ".claude" | ".codex" | ".github-local")),
        403,
        "Outside worktree scope"
    );
    if name == "Glob" {
        let pattern = input.s("pattern");
        check!(
            !pattern.starts_with('/') && !pattern.split('/').any(|p| p == ".."),
            403,
            "Pattern outside scope"
        )
    }
    let mut parent = base.clone();
    for p in rel.components() {
        let next = parent.join(p);
        check!(!next.is_symlink(), 403, "Symlink not allowed");
        if !next.try_exists()? {
            break;
        }
        parent = next
    }
    check!(
        parent.canonicalize()? == parent && parent.starts_with(&base),
        403,
        "Symlink not allowed"
    );
    if matches!(name, "Write" | "Edit") {
        check!(envvar("RELAIS_CHILD") == "worker", 403, "Read-only role");
        let list = |k| -> Result<V> {
            Ok(serde_json::from_str(
                &env::var(k).unwrap_or_else(|_| "[]".into()),
            )?)
        };
        let scope = list("RELAIS_WRITE_SCOPE")?;
        check!(
            scope.list().is_empty() || in_scope(file, &scope),
            403,
            "Write outside ticket scope. Report what you need instead of editing this file."
        );
        if env::var_os("RELAIS_PROTECTED_TESTS").is_some() {
            check!(
                !git::is_test(file, &json!({"tests":list("RELAIS_PROTECTED_TESTS")?})),
                403,
                "Tests are read-only for this ticket."
            );
        }
        let frozen = list("RELAIS_FROZEN")?;
        let red = if let Some(path) = env::var_os("RELAIS_RED_FILE") {
            read_json(path, json!([]))?
        } else {
            V::Null
        };
        check!(
            !frozen.strings().contains(&file) && !red.strings().contains(&file),
            403,
            "This test was frozen by red"
        );
    }
    Ok(())
}
pub(crate) fn hook(kind: &str) -> Result<()> {
    let data: V = serde_json::from_str(&stdin(16 * 1024 * 1024)?)?;
    match kind{
        "guard"=>guard(&data)?,
        "precompact"=>println!("Keep acceptance criteria, decisions, assumptions, pointers, tickets, tests and next steps. Avoid long excerpts."),
        "work-compact"=>{
            if let Some(path)=env::var_os("RELAIS_CONTEXT"){
                if let Ok(text)=fs::read_to_string(path){println!("Ticket state to retrieve after compaction\n{}",excerpt(&text,3500))}
            }
        }
        "prompt"|"compact"=>topic_hook(kind,&data)?,
        _=>{}
    }
    Ok(())
}
fn topic_hook(kind: &str, data: &V) -> Result<()> {
    use crate::{alerts, config::State, intent, short, topics};
    let topic = envvar("RELAIS_TOPIC");
    if topic.is_empty() {
        return Ok(());
    }
    let state = State::here()?;
    let cwd = env::var_os("RELAIS_CWD").map_or(env::current_dir()?, PathBuf::from);
    let path = topics::dir(&state, &cwd, &topic)?;
    let session = data.s("session_id");
    let last = topics::prompt(&path, session);
    let seen = read_json(&last, V::Null)?;
    if kind == "compact" {
        let note = topics::note(&path)?;
        let text = seen.s("text");
        let tail = text
            .char_indices()
            .rev()
            .nth(1199)
            .map_or(text, |(i, _)| &text[i..]);
        println!(
            "Relais topic · {topic}\n{}\n{tail}",
            excerpt(note.s("text"), 3200)
        );
        return Ok(());
    }
    let text = data.s("prompt");
    let mut record = intent::flags(text)
        .with(json!({"at":now(),"session":session,"nonce":uid(),"previous":seen["nonce"]}))
        .compact();
    if envvar("RELAIS_JOURNAL") == "1" {
        record["text"] = json!(text)
    }
    let mut extra = String::new();
    if !envvar("RELAIS_PREVIEW").is_empty() && record.b("canStart") && units(text) <= 640 {
        if let Ok((hint, context)) = short::shortcut(&state, &path, &cwd, text, &record) {
            record["snapshot"] = hint;
            extra = context;
        }
    }
    write_json(&last, &record)?;
    record.without(&["snapshot"]);
    append(path.join("messages.jsonl"), &record)?;
    if envvar("RELAIS_DIRECT") != "1" {
        if let Ok(text) = alerts::digest_for_prompt(&state, &path, session) {
            if !text.is_empty() {
                println!("{text}")
            }
        }
    }
    if !extra.is_empty() {
        println!("{extra}")
    }
    Ok(())
}
