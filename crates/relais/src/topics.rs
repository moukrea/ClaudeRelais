use crate::{commands::output, commands::Opts, common::*, config::State};
pub(crate) fn dir(c: &State, cwd: &Path, topic: &str) -> Result<PathBuf> {
    let d = c
        .root
        .join("topics")
        .join(key_for(&format!("{}\n{topic}", cwd.display())));
    private_dir(&d)?;
    Ok(d)
}
pub(crate) fn prompt(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.prompt.json", key_for(session)))
}
/// Which session the window of a conversation is in, kept beside the one it
/// was launched with: /clear, /resume and /branch open another one there.
pub(crate) fn seat(folder: &Path, launched: &str) -> PathBuf {
    folder.join(format!("{launched}.session"))
}
/// The topic goes on in this session, now and at the next start.
pub(crate) fn turn_to(c: &State, cwd: &Path, topic: &str, session: &str) -> Result<()> {
    let folder = dir(c, cwd, topic)?;
    let log = folder.join(format!("{session}.json"));
    let state =
        read_json(&log, json!({}))?.with(json!({"topic":topic,"session":session,"started":now()}));
    write_json(
        c.root
            .join("topics")
            .join(format!("{}.json", key_for(&cwd.to_string_lossy()))),
        &json!({"topic":topic,"session":session}),
    )?;
    write_json(folder.join("lead.json"), &state)?;
    write_json(log, &state)
}
pub(crate) fn note(folder: &Path) -> Result<V> {
    read_json(folder.join("note.json"), json!({"text":"","at":0}))
}
pub(crate) fn save(folder: &Path, topic: &str, value: &str) -> Result<()> {
    let text = validate(value, 3800, 1)?;
    check!(
        text.split('\n').count() <= 60,
        400,
        "Note too long. Keep at most 60 lines."
    );
    write_kept(
        folder.join("note.json"),
        &json!({"topic":topic,"text":text,"at":now()}),
    )
}
/// The notes of a folder that has moved go with it. Those written since in the
/// new one come first.
pub(crate) fn follow(c: &State, old: &Path, new: &Path) -> Result<()> {
    for folder in files(c.root.join("topics"))? {
        if !folder.is_dir() {
            continue;
        }
        let note = note(&folder)?;
        let state = read_json(folder.join("lead.json"), V::Null)?;
        let topic = state["topic"].as_str().unwrap_or(note.s("topic"));
        let own = key_for(&format!("{}\n{topic}", old.display()));
        if note.s("text").is_empty() || !folder.ends_with(own) {
            continue;
        }
        let file = dir(c, new, topic)?.join("note.json");
        if !file.exists() {
            write_kept(file, &note)?
        }
    }
    Ok(())
}
pub(crate) fn archived(folder: &Path, topic: &str, session: &str) -> Result<V> {
    check!(uuid(session).is_ok(), 400, "Invalid session ID");
    let last = read_json(folder.join(format!("{session}.json")), V::Null)?;
    check!(
        last["topic"] == topic && last["session"] == session,
        404,
        "This session does not belong to this topic in this folder."
    );
    Ok(last)
}
pub(crate) fn scope(
    folder: &Path,
    topic: &str,
    projects: &[V],
    device: &str,
    space: Option<&str>,
) -> Result<()> {
    let file = folder.join("scope.json");
    let prior = read_json(&file, V::Null)?;
    let since = if prior["device"] == device && prior.i("since") > 0 {
        prior.i("since")
    } else {
        now()
    };
    let ids = projects.iter().map(|p| p.s("id")).collect::<Vec<_>>();
    let writable = projects
        .iter()
        .filter(|p| p["role"] != "reader")
        .map(|p| p.s("id"))
        .collect::<Vec<_>>();
    write_json(file,&json!({"since":since,"device":device,"space":space,"topic":topic,"projects":ids,"writable":writable}).compact())
}
pub(crate) fn list(c: &State, cwd: &Path, name: Option<&str>, value: Option<&str>) -> Result<V> {
    let base = c.root.join("topics");
    let Some(name) = name else {
        check!(value.is_none(), 400, "Enter the topic name");
        let mut out = vec![];
        for folder in files(base)? {
            let Some(entry) = folder.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !folder.is_dir() || !re!("^[a-f0-9]{20}$").is_match(entry) {
                continue;
            }
            let state = read_json(folder.join("lead.json"), V::Null)?;
            let note = note(&folder)?;
            let topic = state["topic"].as_str().unwrap_or(note.s("topic"));
            if topic.is_empty() || key_for(&format!("{}\n{topic}", cwd.display())) != entry {
                continue;
            }
            out.push(json!({"topic":topic,"session":state["session"],"peak":state["peak"],"hasNote":!note.s("text").is_empty(),
                "updated":note.i("at").max(state["last"].as_i64().unwrap_or(state.i("started")))}))
        }
        out.sort_by_key(|v| std::cmp::Reverse(v.i("updated")));
        return Ok(V::Array(out));
    };
    let topic = validate(name, 100, 1)?;
    let folder = dir(c, cwd, topic)?;
    if let Some(value) = value {
        save(&folder, topic, value)?
    }
    let note = note(&folder)?;
    let latest = read_json(folder.join("lead.json"), V::Null)?;
    check!(
        !note.s("text").is_empty() || latest.is_object(),
        404,
        "Topic not found in this folder."
    );
    let mut sessions = vec![];
    for file in files(&folder)? {
        if let Some(id) = file
            .file_stem()
            .and_then(|n| n.to_str())
            .filter(|s| uuid(s).is_ok() && file.extension().is_some_and(|x| x == "json"))
        {
            sessions.push(archived(&folder, topic, id)?)
        }
    }
    if latest.is_object() && !sessions.iter().any(|s| s["session"] == latest["session"]) {
        sessions.push(latest.clone())
    }
    sessions.sort_by_key(|s| std::cmp::Reverse(s["last"].as_i64().unwrap_or(s.i("started"))));
    Ok(
        json!({"topic":topic,"latest":latest["session"],"note":note["text"],"noteAt":(note.i("at")>0).then(||note.i("at")),"sessions":sessions}),
    )
}
fn stamp(n: i64) -> String {
    chrono::DateTime::from_timestamp_millis(n)
        .filter(|_| n > 0)
        .map(|d| {
            d.with_timezone(&chrono::Local)
                .format(l("%Y-%m-%d %H:%M", "%d/%m/%Y %H:%M"))
                .to_string()
        })
        .unwrap_or_else(|| "—".into())
}
pub(crate) fn show(o: &Opts) -> Result<V> {
    check!(
        o.args.len() <= 1 && !(o.has("stdin") && o.has("save")),
        400,
        "Use topics [topic] [--save text | --stdin]"
    );
    check!(
        !o.has("stdin") || !io::stdin().is_terminal(),
        400,
        "Send a note through standard input."
    );
    let c = State::here()?;
    let value = if o.has("stdin") {
        Some(stdin(16000)?)
    } else {
        o.get("save").map(str::to_owned)
    };
    let view = list(
        &c,
        &c.topic_root(&env::current_dir()?)?,
        o.args.first().map(String::as_str),
        value.as_deref(),
    )?;
    if o.has("json") {
        return Ok(view);
    }
    if view.is_array() {
        return Ok(V::Array(view.list().iter().map(|v|json!({(tr("topic")):v["topic"],"session":v["session"],(tr("peak")):v["peak"],"note":if v.b("hasNote"){tr("yes")}else{"—"},(tr("activity")):stamp(v.i("updated"))})).collect()));
    }
    let at = if !view["noteAt"].is_null() {
        stamp(view.i("noteAt"))
    } else {
        tr("No note").into()
    };
    output::print(o, &json!(format!("{} · {at}", view.s("topic"))));
    output::print(o, &view["note"]);
    Ok(V::Array(view["sessions"].list().iter().map(|s|json!({"session":s["session"],(tr("current")):if s["session"]==view["latest"]{tr("yes")}else{""},(tr("peak")):s["peak"],(tr("activity")):stamp(s["last"].as_i64().unwrap_or(s.i("started")))})).collect()))
}
