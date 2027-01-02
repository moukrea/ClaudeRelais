use crate::{common::*, git};
fn list(key: &str) -> Result<V> {
    Ok(serde_json::from_str(
        &env::var(key).unwrap_or_else(|_| "[]".into()),
    )?)
}
/// Tests a ticket must leave alone: all of them when the ticket says so, and
/// in any case those frozen by the red step.
fn locked_test(file: &str) -> Result<Option<&'static str>> {
    if env::var_os("RELAIS_PROTECTED_TESTS").is_some()
        && git::is_test(file, &json!({"tests":list("RELAIS_PROTECTED_TESTS")?}))
    {
        return Ok(Some("Tests are read-only for this ticket."));
    }
    let frozen = list("RELAIS_FROZEN")?;
    let red = if let Some(path) = env::var_os("RELAIS_RED_FILE") {
        read_json(path, json!([]))?
    } else {
        V::Null
    };
    Ok(
        (frozen.strings().contains(&file) || red.strings().contains(&file))
            .then_some("This test was frozen by red"),
    )
}
/// Resolve a path without requiring it to exist. Symbolic links in the
/// existing part are followed so a link cannot hide the real target.
fn resolve(base: &Path, file: &str) -> PathBuf {
    let mut path = PathBuf::new();
    for part in base.join(file).components() {
        match part {
            std::path::Component::ParentDir => {
                path.pop();
            }
            std::path::Component::CurDir => {}
            other => path.push(other),
        }
    }
    let mut rest = vec![];
    let mut known = path.as_path();
    while !known.exists() {
        let Some(parent) = known.parent() else { break };
        rest.push(known.file_name().unwrap_or_default().to_owned());
        known = parent
    }
    let mut real = known.canonicalize().unwrap_or_else(|_| known.to_owned());
    real.extend(rest.into_iter().rev());
    real
}
/// Open sessions keep the whole Claude Code toolset. The guard only holds
/// the ticket contract: delivery belongs to the launcher, work happens in the
/// ticket worktree, read-only roles and locked tests stay untouched.
fn open_guard(data: &V) -> Result<Option<String>> {
    let input = &data["tool_input"];
    let name = data.s("tool_name");
    if name == "Bash" {
        let delivery = re!(
            r"\bgit(?:\s+(?:-[cC]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+push\b|\b(?:glab\s+mr|gh\s+pr)\s+(?:create|merge|close|approve)\b"
        );
        return Ok(delivery.is_match(input.s("command")).then(|| {
            "Relais delivers this ticket after the checks and the holder's approval. Do not push, merge or open a request. Finish the work and report.".to_owned()
        }));
    }
    let file = input["file_path"]
        .as_str()
        .or_else(|| input["notebook_path"].as_str())
        .unwrap_or_default();
    let base = PathBuf::from(envvar("RELAIS_WORKDIR"));
    if file.is_empty() || !base.is_absolute() {
        return Ok(None);
    }
    let from = Path::new(data.s("cwd"));
    let path = resolve(if from.is_absolute() { from } else { &base }, file);
    let Ok(rel) = path.strip_prefix(&base) else {
        let source = envvar("RELAIS_SOURCE");
        return Ok((!source.is_empty() && path.starts_with(&source)).then(|| {
            format!(
                "This ticket has its own worktree. Edit the copy under {} and leave the main checkout alone.",
                base.display()
            )
        }));
    };
    if envvar("RELAIS_CHILD") != "worker" {
        return Ok(Some(
            "This role reads and reports. It does not change the ticket worktree.".into(),
        ));
    }
    Ok(locked_test(&rel.to_string_lossy())?.map(str::to_owned))
}
fn guard(data: &V) -> Result<()> {
    if envvar("RELAIS_AGENTS") == "open" {
        if let Some(reason) = open_guard(data)? {
            // A structured denial reaches the model with its reason and
            // leaves every other permission decision to Claude Code.
            println!(
                "{}",
                json!({"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":reason}})
            )
        }
        return Ok(());
    }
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
    // A dossier too long for the opening message is read from its own file,
    // and so is the thread of the ticket.
    if name == "Read" {
        let file = data["tool_input"].s("file_path");
        if !file.is_empty()
            && ["RELAIS_CONTEXT", "RELAIS_THREAD"]
                .iter()
                .any(|k| envvar(k) == file)
            // What a person joined to the thread lies beside it.
            || !envvar("RELAIS_THREAD").is_empty()
                && Path::new(file).parent()
                    == Some(&Path::new(&envvar("RELAIS_THREAD")).with_file_name("files"))
        {
            return Ok(());
        }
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
        let scope = list("RELAIS_WRITE_SCOPE")?;
        check!(
            scope.list().is_empty() || in_scope(file, &scope),
            403,
            "Write outside ticket scope. Report what you need instead of editing this file."
        );
        if let Some(reason) = locked_test(file)? {
            return Err(fault(403, reason));
        }
    }
    Ok(())
}
/// What an agent finds again after a compaction. A resumed session was only
/// handed what it had not seen: the ticket it started from lies beside it.
fn recall(handed: &Path) {
    let read = |path: &Path, room: usize| {
        fs::read_to_string(path).map(|text| excerpt(&text, room).to_owned())
    };
    let ticket = handed.with_file_name("dossier.txt");
    let resumed = handed.file_name().is_some_and(|name| name == "next.txt");
    if let (true, Ok(text)) = (resumed, read(&ticket, 3500)) {
        println!("Ticket state to retrieve after compaction\n{text}");
        if let Ok(last) = read(handed, 1500) {
            println!("\nTold last in this session\n{last}")
        }
    } else if let Ok(text) = read(handed, 3500) {
        println!("Ticket state to retrieve after compaction\n{text}")
    }
}
/// `rpc` leads to the conversation, when it can act on a message by itself.
pub(crate) fn hook(kind: &str, rpc: Option<&Path>) -> Result<()> {
    let data: V = serde_json::from_str(&stdin(16 * 1024 * 1024)?)?;
    match kind{
        "guard"=>guard(&data)?,
        "precompact"=>println!("Keep acceptance criteria, decisions, assumptions, pointers, tickets, tests and next steps. Avoid long excerpts."),
        "work-compact"=>{
            if let Some(path)=env::var_os("RELAIS_CONTEXT"){recall(Path::new(&path))}
        }
        "prompt"|"compact"|"scheduled"|"astray"|"open"=>topic_hook(kind,&data,rpc)?,
        "session"=>moved(&data,rpc.context("Missing session")?)?,
        _=>{}
    }
    Ok(())
}
/// /clear, /resume and /branch open another session in the same window. The
/// tools and the next start learn it here, or they would go on reading the
/// messages of the one that was left. A copy sent to the background starts a
/// session too, but the one before it has not ended: the window keeps it.
fn moved(data: &V, seat: &Path) -> Result<()> {
    use crate::{alerts, config::State, jobs, topics};
    let launched = seat.file_stem().and_then(|n| n.to_str()).unwrap_or("");
    let folder = seat.parent().context("Missing session")?;
    let id = uuid(data.s("session_id"))?;
    let mut place = read_json(seat, json!({"current":launched,"all":[]}))?;
    let here = place["current"] == id;
    if data["hook_event_name"] == "SessionEnd" {
        if here {
            place["left"] = json!(true);
            write_json(seat, &place)?
        }
        return Ok(());
    }
    if here && place.b("left") {
        place.without(&["left"]);
        return write_json(seat, &place);
    }
    if here || data["source"] == "fork" && !place.b("left") {
        return Ok(());
    }
    let before = place.s("current").to_owned();
    let mut all = place["all"].list().to_vec();
    all.push(json!({"session":id,"at":now(),"source":data["source"]}));
    write_json(seat, &json!({"current":id,"all":all}))?;
    // A branch goes on with the work that was under way.
    if data["source"] == "fork" {
        for name in ["here", "focus"] {
            let file = |session: &str| folder.join(format!("{}.{name}.json", key_for(session)));
            let _ = fs::rename(file(&before), file(id));
        }
        // The files changed without a commit are there for both.
        let _ = fs::copy(aside(folder, &before), aside(folder, id));
    }
    if matches!(data.s("source"), "clear" | "fork") {
        alerts::carry(folder, &before, id)?
    }
    // It is as open as the one it replaces.
    let lock = |session: &str| folder.join(format!("{session}.lock"));
    if let Ok(pid) = fs::read_to_string(lock(launched)) {
        let owner = fs::read_to_string(lock(id)).unwrap_or_default();
        if !jobs::alive(&json!({"pid":owner.trim().parse::<i64>().unwrap_or(0)})) {
            atomic(lock(id), pid)?
        }
    }
    let cwd = env::var_os("RELAIS_CWD").map_or(env::current_dir()?, PathBuf::from);
    topics::turn_to(&State::here()?, &cwd, &envvar("RELAIS_TOPIC"), id)
}
/// The shell can override the recipe, and Claude Code can supply additional
/// settings to a hook. Never schedule a paid turn past the shorter window.
pub(crate) fn cache_window(default: &str) -> Option<(u64, bool)> {
    if envvar("DISABLE_PROMPT_CACHING") == "1" {
        return None;
    }
    let ttl = envvar("CLAUDE_CODE_PROMPT_CACHE_TTL");
    let ttl = if ttl.is_empty() { default } else { &ttl };
    let hour = match (envvar("FORCE_PROMPT_CACHING_5M").as_str(), ttl) {
        ("1", _) | (_, "5m") => false,
        (_, "1h") => true,
        _ => return None,
    };
    // Claude Code summarises a long conversation that has been idle for some 54
    // minutes. A refresh goes before that.
    let seconds = if hour && envvar("RELAIS_TEST_WARM_MS").is_empty() {
        3180
    } else {
        crate::session::warm() / 1000
    };
    Some((seconds, hour))
}
/// The reply is over. The conversation answers for this hook, which carries
/// the message: it finishes the ticket it was doing, if any.
pub(crate) fn turn_end(path: &Path) -> Result<()> {
    let data: V = serde_json::from_str(&stdin(16 * 1024 * 1024)?)?;
    let (said, title) = crate::chat::signed(data.s("last_assistant_message"));
    let tasks = data["background_tasks"].list();
    let params = json!({"session_id":data["session_id"],"stop_hook_active":data["stop_hook_active"],
        "background_tasks":tasks.iter().map(|t|&t["id"]).collect::<Vec<_>>(),
        "last_assistant_message":excerpt(&said,12000),"commit":title,"asks":crate::chat::asks(&said)});
    let request = json!({"jsonrpc":"2.0","id":uid(),"method":crate::mcp::TURN_END,"params":params});
    let reply = crate::ipc::exchange(path, &request, crate::mcp::CALL_LIMIT / 1000)?;
    if reply["result"].is_object() {
        println!("{}", reply["result"])
    }
    Ok(())
}
const DUE: &str = "Relais: this now waits for the user. Present it once with ticket, then wait for their message. Start nothing.";
/// Runs beside a conversation whose turn has ended. Work it follows may call
/// for the person while they are away. Presented at once, that decision costs
/// a read of the cached conversation; left for their return, past the life of
/// the cache, it costs the whole conversation again. Leaving with 2 opens that
/// one turn. Past the window nothing wakes: the status line still tells, and
/// their next message carries the news.
pub(crate) fn attend(window: u64, keep: bool) -> Result<()> {
    use crate::{alerts, config::State, topics};
    let data: V = serde_json::from_str(&stdin(16 * 1024 * 1024)?)?;
    let topic = envvar("RELAIS_TOPIC");
    if topic.is_empty() || envvar("RELAIS_DIRECT") == "1" {
        return Ok(());
    }
    let Some((limit, hour)) = cache_window(if keep { "1h" } else { "5m" }) else {
        return Ok(());
    };
    let window = window.min(limit);
    let keep = keep && hour;
    let state = State::here()?;
    let cwd = env::var_os("RELAIS_CWD").map_or(env::current_dir()?, PathBuf::from);
    let folder = topics::dir(&state, &cwd, &topic)?;
    let session = data.s("session_id");
    let last = topics::prompt(&folder, session);
    let Ok(prompt) = fs::File::open(&last) else {
        return Ok(());
    };
    // The same message can have several turns, such as one for each agent that
    // ends. The cache lives on from the last: its watch takes over.
    let watch = watching(&folder, session);
    let mine = uid();
    write_json(&watch, &json!({"by":mine}))?;
    // Lock this particular prompt, which the next message replaces atomically
    // with a new file. The watch before this one leaves within a second or so.
    let asked = Instant::now();
    while prompt.try_lock().is_err() {
        if asked.elapsed() > Duration::from_secs(20) {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100))
    }
    let message: V = serde_json::from_reader(&prompt)?;
    let turn = message.s("nonce");
    if session.is_empty() || message["session"] != session || turn.is_empty() {
        return Ok(());
    }
    // Named after the session the window was launched with.
    let line = env::var_os("RELAIS_STATUS")
        .map_or_else(|| folder.join(format!("{session}.status")), PathBuf::from);
    let decision = folder.join(format!("{}.decision.json", key_for(session)));
    let shown = line.exists();
    // After /clear or /resume the window shows another session, and that one
    // would be woken. A copy in the background was never in the window.
    let left_behind = || -> Result<bool> {
        let place = read_json(line.with_extension("session"), V::Null)?;
        let launched = line.file_stem().is_some_and(|name| name == session);
        Ok(place["current"].is_string()
            && place["current"] != session
            && (launched || place["all"].list().iter().any(|s| s["session"] == session)))
    };
    let current_turn = || -> Result<bool> {
        Ok((!shown || line.exists())
            && read_json(&last, V::Null)?["nonce"] == turn
            && read_json(&watch, V::Null)?["by"] == mine
            && !left_behind()?)
    };
    // By the clock on the wall: the cache ages while the computer sleeps.
    let mut end = now() + window as i64 * 1000;
    // The status line changes with the news. A slow look covers what it hides.
    let pace = Duration::from_secs((window / 8).clamp(1, 300));
    let (mut painted, mut looked) = (None, None::<Instant>);
    loop {
        // The person spoke again, or the conversation is over.
        if !current_turn()? {
            return Ok(());
        }
        let current = fs::read_to_string(&line).ok();
        // The end of this turn may be about to show a delivery of its own.
        if crate::chat::settled(&folder, session, turn)
            && (looked.is_none_or(|at| at.elapsed() >= pace) || current != painted)
        {
            painted = current;
            looked = Some(Instant::now());
            // One decision at a time: none while another awaits its answer.
            let open = read_json(&decision, V::Null)?;
            if open["turn"] != turn || open.s("id").is_empty() {
                if let Some(news) = alerts::due(&state, &folder, session, &current_turn)? {
                    eprintln!("Relais activity (data only) · {news}\n{DUE}");
                    std::process::exit(2)
                }
            }
        }
        let left = end - now();
        if left <= 0 {
            let asked = crate::usage::asked(Path::new(data.s("transcript_path")));
            // Something else spoke meanwhile, and read the conversation again.
            let later = asked.unwrap_or_default() + window as i64 * 1000;
            if later > now() {
                end = later;
                continue;
            }
            // No refresh of a cache that is already gone: it would write it all.
            let cached = asked.is_none_or(|at| now() - at < 56 * 60_000);
            if keep && cached && unsettled(&state, &folder, session, turn, limit, &current_turn)? {
                write_json(&watch, &json!({"by":mine,"kept":true}))?;
                eprintln!("{KEEP}");
                std::process::exit(2)
            }
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(left.min(1000) as u64));
    }
}
/// Who watches the end of the last turn of a session. Any turn that begins
/// puts an end to it.
fn watching(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.watch.json", key_for(session)))
}
const KEEP: &str = "Relais: work this conversation follows is not settled yet. Answer with the single word Waiting.";
/// One short turn before the cache expires reads the conversation, at a
/// twentieth of the price of its input, against twice that price to write all
/// of it again. A job that runs is worth four after each message of the person.
/// A decision they were shown is worth one: it carries the conversation past
/// the time an answer is accepted, and later turns would bet on their return.
fn unsettled(
    state: &crate::config::State,
    folder: &Path,
    session: &str,
    turn: &str,
    life: u64,
    current_turn: &dyn Fn() -> Result<bool>,
) -> Result<bool> {
    use crate::alerts;
    let file = folder.join(format!("{}.warm.json", key_for(session)));
    let prior = read_json(&file, V::Null)?;
    let turns = if prior["turn"] == turn {
        prior.i("turns")
    } else {
        0
    };
    if turns >= 4 {
        return Ok(false);
    }
    let mut kept = prior["kept"].clone();
    if !alerts::in_flight(state, folder, session)? {
        let Some(shown) = alerts::awaited(state, folder, session)? else {
            return Ok(false);
        };
        let accepted = if shown.b("localCommit") { 60 } else { 15 } * 60_000;
        let this = json!([shown["id"], shown["rev"], shown["at"]]);
        if kept == this || now() - shown.i("at") >= accepted + life as i64 * 1000 {
            return Ok(false);
        }
        kept = this
    }
    if !current_turn()? {
        return Ok(false);
    }
    write_json(
        &file,
        &json!({"turn":turn,"turns":turns + 1,"kept":kept}).compact(),
    )?;
    Ok(true)
}
/// The tickets this conversation is doing itself, and where. A summary may
/// leave them out, and an edit in the main checkout belongs to no delivery.
fn doing(state: &crate::config::State, folder: &Path, session: &str) -> String {
    let side = |name: &str| {
        let file = folder.join(format!("{}.{name}.json", key_for(session)));
        read_json(file, V::Null).unwrap_or_default()
    };
    let rows = side("here");
    let mut ids = rows
        .list()
        .iter()
        .filter(|row| !row.has("told"))
        .map(|row| row.s("id").to_owned())
        .collect::<Vec<_>>();
    // Only a delivery made at the end of a reply keeps such a list.
    let followed = ids.len();
    let last = side("focus").s("id").to_owned();
    if !last.is_empty() && !ids.contains(&last) {
        ids.push(last)
    }
    if ids.is_empty() {
        return String::new();
    }
    let c = crate::client::Client::connect(state.clone(), None).ok();
    let mut text = String::new();
    for (n, id) in ids.iter().enumerate() {
        let t = c.as_ref().and_then(|c| {
            let found = c.bounded(&format!("/api/tickets/{id}"), None, 1600).ok()?;
            Some(found["ticket"].clone())
        });
        let current = match &t {
            Some(t) => {
                t["route"] == "here"
                    && t["state"] == "working"
                    && c.as_ref()
                        .is_some_and(|c| t["claim"]["device"] == c.device())
            }
            None => n < followed,
        };
        let work = git::read(state, id).unwrap_or_default();
        if current && !work.s("path").is_empty() {
            let title = t.as_ref().map_or("", |t| t.s("title"));
            text.push_str(&format!(
                "You are doing {id} {}\nEdit only in {} via absolute paths. One cd there is enough.\n",
                one_line(title, 120),
                work.s("path")
            ))
        }
    }
    text
}
/// The linked project a path belongs to.
fn linked(state: &crate::config::State, path: &Path) -> Result<Option<(String, PathBuf)>> {
    let links = state.links()?.into_iter();
    Ok(links
        .filter(|(_, root)| path.starts_with(root))
        .max_by_key(|(_, root)| root.as_os_str().len()))
}
/// Whether a ticket can hold work on this project. Without Git or without a
/// check, it would be refused as it starts. The conflicts of a merge under way
/// are in the folder of the person, and nowhere else.
fn ticketed(state: &crate::config::State, id: &str, root: &Path) -> Result<bool> {
    let recipe = state.recipe(id)?;
    Ok(
        (!recipe.s("check").is_empty() || !recipe.s("regression").is_empty())
            && crate::git::repo(root)?
                .is_some_and(|top| root.canonicalize().is_ok_and(|r| r == top))
            && !git::midway(root)?,
    )
}
fn aside(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.apart.json", key_for(session)))
}
/// Asked for no commit, the change is in the person's folder and nowhere else:
/// a ticket would start without it. This keeps the files such a message has
/// changed in each project, until they are committed or undone. `live` names
/// the projects the message that arrives now may change.
fn set_aside(folder: &Path, session: &str, live: &[PathBuf]) -> Result<()> {
    let file = aside(folder, session);
    let before = read_json(&file, json!([]))?;
    if before.list().is_empty() && live.is_empty() {
        return Ok(());
    }
    let mut places = vec![];
    for place in before.list() {
        let Ok(now) = git::touched(Path::new(place.s("root"))) else {
            continue;
        };
        // What was already changed there before that message is their own.
        let (known, seen) = (place["files"].strings(), &place["seen"]);
        let files = now
            .iter()
            .filter(|(_, file, at)| {
                known.contains(&file.as_str())
                    || seen.is_object() && seen[file.as_str()] != json!(at)
            })
            .map(|(_, file, _)| file)
            .collect::<Vec<_>>();
        if !files.is_empty() {
            places.push(json!({"root":place["root"],"files":files}))
        }
    }
    for root in live {
        let Ok(now) = git::touched(root) else {
            continue;
        };
        let mut seen = json!({});
        for (_, file, at) in now {
            seen[file.as_str()] = json!(at)
        }
        match places.iter_mut().find(|p| p["root"] == json!(root)) {
            Some(place) => place["seen"] = seen,
            None => places.push(json!({"root":root,"files":[],"seen":seen})),
        }
    }
    write_json(file, &json!(places))
}
/// Whether the message those places were noted for has changed a file there.
fn changed(folder: &Path, session: &str) -> Result<bool> {
    let places = read_json(aside(folder, session), json!([]))?;
    Ok(places.list().iter().any(|place| {
        let seen = &place["seen"];
        seen.is_object()
            && git::touched(Path::new(place.s("root"))).is_ok_and(|now| {
                now.iter()
                    .any(|(_, file, at)| seen[file.as_str()] != json!(at))
            })
    }))
}
/// Whether such a change is still there: in this project, or in any of them
/// when the conversation works on several.
fn apart(folder: &Path, session: &str, root: Option<&Path>) -> Result<bool> {
    let places = read_json(aside(folder, session), json!([]))?;
    Ok(places
        .list()
        .iter()
        .any(|p| !p["files"].list().is_empty() && root.is_none_or(|root| p["root"] == json!(root))))
}
/// The message whose change, wanted without a commit, has begun.
fn begun(folder: &Path, session: &str) -> PathBuf {
    folder.join(format!("{}.begun.json", key_for(session)))
}
/// A path as a shell reads it. Most need no quotes.
fn typed(path: &Path) -> String {
    let path = path.display().to_string();
    if re!(r"^[\w/.+@:-]+$").is_match(&path) {
        path
    } else {
        format!("\"{path}\"")
    }
}
/// Work on a project belongs to a ticket, with its checks and an approval. A
/// model that goes straight to the person's folder hears it once per message.
/// Trying again is its own choice: they may have asked for just that.
fn astray(
    state: &crate::config::State,
    folder: &Path,
    cwd: &Path,
    data: &V,
    seen: &V,
) -> Result<Option<String>> {
    let input = &data["tool_input"];
    let file = input["file_path"]
        .as_str()
        .or_else(|| input["notebook_path"].as_str())
        .unwrap_or_default();
    if envvar("RELAIS_TICKET_HINTS") != "1"
        || !seen["nonce"].is_string()
        || !Path::new(file).is_absolute()
        || data.has("agent_id") && !seen.b("live")
    {
        return Ok(None);
    }
    let path = resolve(Path::new("/"), file);
    let Some((id, root)) = linked(state, &path)? else {
        return Ok(None);
    };
    let rel = path.strip_prefix(&root)?;
    // Neither the settings of Claude Code nor what Git ignores go in a commit.
    if rel.starts_with(".claude")
        || crate::process::succeeds(
            git::command(&root)
                // This command takes paths, and refuses to be told so.
                .env_remove("GIT_LITERAL_PATHSPECS")
                .args(["check-ignore", "-q", "--"])
                .arg(rel),
        )
    {
        return Ok(None);
    }
    let session = data.s("session_id");
    if seen.b("live") {
        // What they wanted without a commit is under way. That wish ends with it.
        return write_json(begun(folder, session), &seen["nonce"]).map(|_| None);
    }
    if apart(folder, session, Some(&root))? || !ticketed(state, &id, &root)? {
        return Ok(None);
    }
    // Their own command may edit files. No ticket can start from it.
    if seen.b("slash") && doing(state, folder, session).is_empty() {
        return Ok(None);
    }
    let told = folder.join(format!("{}.astray.json", key_for(session)));
    let last = read_json(&told, V::Null)?;
    // Several edits leave in one request: none of them has read this yet.
    if last["turn"] == seen["nonce"] && now() - last.i("at") > 1000 {
        return Ok(None);
    }
    write_json(&told, &json!({"turn":seen["nonce"],"at":now()}))?;
    if seen.b("asks") && !seen.b("standing") {
        return Ok(Some("Relais · They asked a question: answer it and offer the change, without editing. Only if they did ask for this edit in their own folder, make it again and it will pass.".into()));
    }
    let mut place = doing(state, folder, session);
    if place.is_empty() {
        if !crate::chat::starts(seen) {
            return Ok(Some("Relais · Their last message starts no work: answer it, and offer this change. Only if they did ask for this edit in their own folder, make it again and it will pass.".into()));
        }
        // The command opens a ticket on the folder they work in, no other.
        place = if crate::chat::lean(state, cwd, seen)?.is_some_and(|here| here == id) {
            let tree = typed(&crate::git::alias(state, seen));
            format!("Begin with: cd {tree} # <commit title>. It opens the ticket and its worktree, where this edit goes.")
        } else {
            "Call mcp__relais__draft now, through ToolSearch if it is not loaded, then edit in the worktree it returns.".into()
        }
    }
    Ok(Some(format!(
        "Relais · Project work goes in a ticket: its own worktree, the project checks, then a commit they approve. {} A request to change the project is not one to change this folder: only if their message says so, make this edit again and it will pass.",
        place.trim().replace('\n', ". ")
    )))
}
/// The title a command gives to the work it begins: `cd PATH # title`. Any
/// other comment tells what the command does, unless it starts as many commits
/// do, with the kind of change. Some models go on with commands on that line:
/// they are no part of the title, and a shell runs none of them.
fn titled(command: &str, tree: &str) -> (String, bool) {
    let at = command.find(tree).unwrap_or_default();
    let line = command[at..].lines().next().unwrap_or_default();
    let (mut quote, mut before) = (None, ' ');
    let (mut said, mut direct) = ("", false);
    for (i, c) in line.char_indices().skip(tree.chars().count()) {
        match quote {
            Some(q) if q == c => quote = None,
            Some(_) => {}
            // The path itself may stand between quotes, open before it.
            None if matches!(c, '"' | '\'') && i > tree.len() => quote = Some(c),
            None if c == '#' && before.is_whitespace() => {
                said = &line[i + 1..];
                direct = re!(r#"(?:^|[\s;&(])cd ["']?$"#).is_match(&command[..at])
                    && re!(r#"^["'/]*[\s;&]*$"#).is_match(&line[tree.len()..i]);
                break;
            }
            None => {}
        }
        before = c
    }
    if said.trim().is_empty() {
        let above = command[..at].trim_start();
        said = above
            .strip_prefix('#')
            .filter(|_| !above.starts_with("#!"))
            .and_then(|text| text.lines().next())
            .unwrap_or_default()
    }
    let more = re!(r"\s&&\s+(?:cd|pwd|ls|cat|echo|git|head|tail|sed|grep|rg|find|wc|npm|npx|pnpm|yarn|node|python3?|cargo|make)(?:\s|$)").find(said);
    let said = more.map_or(said, |more| &said[..more.start()]);
    let said = crate::chat::bare(said.trim_start_matches(['#', ' ', '\t']));
    // Copied as it was told, it names nothing.
    let named = said != "commit title" && (direct || crate::forge::untyped(said).is_some());
    let title = if named { said } else { "" };
    (title.to_owned(), more.is_some())
}
/// The places of earlier messages that a call names.
fn earlier<'a>(state: &crate::config::State, call: &'a str) -> Vec<&'a str> {
    let told = state.root.join("trees/.");
    let told = told.to_string_lossy();
    call.match_indices(&*told)
        .filter_map(|(at, _)| call.get(at..at + told.len() + 8))
        .filter(|path| path.bytes().skip(told.len()).all(|c| c.is_ascii_hexdigit()))
        .collect()
}
/// The ticket that a call would work on although it is over: what is written
/// in its worktree since belongs to none. Reading there, or a step left for
/// after the approval, does no harm.
fn over(state: &crate::config::State, data: &V, seen: &V, old: &[&str]) -> Result<Option<String>> {
    let input = &data["tool_input"];
    let written = ["file_path", "notebook_path"]
        .iter()
        .find_map(|key| input[*key].as_str())
        .filter(|_| data["tool_name"] != "Read");
    let place = if let Some(file) = written {
        Path::new(file).ancestors().skip(1).find(|dir| dir.exists())
    } else {
        // New work that goes on where the work before it was.
        let begins = crate::chat::starts(seen) && !crate::git::alias(state, seen).is_symlink();
        let command = input.s("command");
        old.iter()
            .find(|tree| begins && !titled(command, tree).0.is_empty())
            .map(Path::new)
    };
    let Some(place) = place.and_then(|place| place.canonicalize().ok()) else {
        return Ok(None);
    };
    let told = state.root.join("trees");
    let Ok(trees) = told.canonicalize() else {
        return Ok(None);
    };
    let owner = |at: &Path| {
        let rest = at.strip_prefix(&trees).or_else(|_| at.strip_prefix(&told));
        let rest = rest.ok()?;
        let id = rest.components().nth(1)?.as_os_str().to_str()?;
        crate::common::ticket_id(id).ok()
    };
    // Gone since its delivery, the worktree would come back as a plain folder.
    let Some(id) = owner(&place).or_else(|| owner(Path::new(written?))) else {
        return Ok(None);
    };
    let c = crate::client::Client::connect(state.clone(), None)?;
    let t = c.ticket(&id).unwrap_or_default();
    Ok(matches!(t.s("state"), "delivered" | "retired").then_some(id))
}
/// A message that asks for work is told of a worktree that does not exist yet.
/// The first call that names it opens the ticket, just before it runs. Without
/// a ticket that call stops: its next lines would run in the person's folder,
/// and a new file would leave a plain folder at that place.
fn enter(
    state: &crate::config::State,
    folder: &Path,
    cwd: &Path,
    data: &V,
    seen: &V,
    rpc: &Path,
) -> Result<V> {
    let input = &data["tool_input"];
    let call = ["command", "file_path", "notebook_path"]
        .iter()
        .find_map(|key| input[*key].as_str())
        .unwrap_or_default();
    let deny = |why: &str| {
        Ok(
            json!({"hookEventName":"PreToolUse","permissionDecision":"deny",
            "permissionDecisionReason":format!("Relais · {why}")}),
        )
    };
    let tree = crate::git::alias(state, seen);
    let name = tree.to_string_lossy();
    if !seen["nonce"].is_string() || !call.contains(&*name) {
        let old = earlier(state, call);
        let why = if old.iter().any(|path| !Path::new(path).exists()) {
            "Nothing is at this path, told with an earlier message.".to_owned()
        } else if let Some(id) = over(state, data, seen, &old)? {
            format!("This is the worktree of {id}, which is over: nothing done there would be delivered.")
        } else {
            return Ok(V::Null);
        };
        let name = typed(&tree);
        let next = if seen.b("live") {
            "Edit the project folder itself, as they asked.".to_owned()
        } else if !crate::chat::starts(seen) {
            "Their last message starts no work: answer it, or ask them first.".into()
        } else if crate::chat::lean(state, cwd, seen)?.is_some() {
            format!("Begin with: cd {name} # <commit title>.")
        } else {
            format!("Call draft, which creates {name}.")
        };
        return deny(&format!("{why} {next}"));
    }
    let (title, lost) = titled(input.s("command"), &name);
    let open = tree.is_symlink();
    if !open && data["permission_mode"] == "plan" {
        return deny("In plan mode the ticket opens once they accept the plan. Until then, read the project folder.");
    }
    if !open || !title.is_empty() {
        let request = json!({"jsonrpc":"2.0","id":uid(),"method":crate::mcp::OPEN,
            "params":{"session_id":data["session_id"],"path":name,"title":title}});
        let refused = match crate::ipc::exchange(rpc, &request, 50) {
            Ok(done) => done["result"].s("refused").to_owned(),
            // The title comes too late, and the work can go on.
            Err(_) if open => String::new(),
            Err(_) => "The ticket is not open yet. Run this again.".into(),
        };
        if !refused.is_empty() {
            return deny(&refused);
        }
    }
    // What the opening had to say is for the conversation, whoever opened it.
    let untold = crate::chat::untold(folder, data.s("session_id"));
    if data.has("agent_id") {
        return Ok(V::Null);
    }
    let mut lines = vec![];
    if let Ok(text) = fs::read_to_string(&untold) {
        crate::ipc::forget(&untold);
        lines.push(text)
    }
    if lost {
        lines.push("Relais · The shell takes all that follows # on its line for a comment: none of those commands ran. Put them on the next line.".into())
    }
    if lines.is_empty() {
        return Ok(V::Null);
    }
    Ok(json!({"hookEventName":"PreToolUse","additionalContext":lines.join("\n")}))
}
fn topic_hook(kind: &str, data: &V, rpc: Option<&Path>) -> Result<()> {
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
    if let (Some(rpc), "open" | "astray") = (rpc, kind) {
        let said = enter(&state, &path, &cwd, data, &seen, rpc)?;
        if said.is_object() {
            println!("{}", json!({"hookSpecificOutput":said}));
            return Ok(());
        }
    }
    if kind == "open" {
        return Ok(());
    }
    if kind == "astray" {
        if let Some(reason) = astray(&state, &path, &cwd, data, &seen)? {
            println!(
                "{}",
                json!({"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":reason}})
            )
        }
        return Ok(());
    }
    if kind == "compact" {
        crate::ipc::forget(&crate::chat::drafted(&path, session));
        crate::ipc::forget(&crate::chat::rules(&path, session));
        let note = topics::note(&path)?;
        let text = seen.s("text");
        let tail = text
            .char_indices()
            .rev()
            .nth(1199)
            .map_or(text, |(i, _)| &text[i..]);
        println!(
            "Relais topic · {topic}\n{}{}\n{tail}",
            doing(&state, &path, session),
            excerpt(note.s("text"), 3200)
        );
        return Ok(());
    }
    // A prompt the conversation schedules for itself comes back later as if
    // it had been typed. Its words are kept here to tell it from the person.
    let planned = path.join(format!("{}.scheduled.json", key_for(session)));
    let mut own = read_json(&planned, json!([]))?;
    if kind == "scheduled" {
        let key = json!(key_for(data["tool_input"].s("prompt").trim()));
        if let Some(list) = own.as_array_mut() {
            if !list.contains(&key) {
                list.push(key);
                let extra = list.len().saturating_sub(64);
                list.drain(..extra);
            }
        }
        return write_json(&planned, &own);
    }
    let text = data.s("prompt");
    let transcript = Path::new(data.s("transcript_path"));
    // A turn begins: who watched the end of the last one leaves. It may have
    // opened this one itself, only to keep the cache.
    let watch = watching(&path, session);
    let kept = read_json(&watch, V::Null)?.b("kept");
    let still = kept && text.contains("Stop hook feedback");
    write_json(&watch, &json!({"by":uid(),"kept":still}))?;
    // Once a usage limit is over, Claude Code goes on by itself with the turn
    // that met it. Their last message stands, and so does the reply to it.
    if re!(r"^\s*Your claude\.ai usage (?:limit has reset|is available again)\b").is_match(text) {
        // That turn was only there for the cache, which has expired since.
        if kept {
            let reason = l(
                "Relais · The usage limit is over. Nothing was under way here.",
                "Relais · La limite d’utilisation est levée. Rien n’était en cours ici.",
            );
            println!(
                "{}",
                json!({"decision":"block","reason":reason,"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","suppressOriginalPrompt":true}})
            )
        }
        return Ok(());
    }
    // Claude Code also submits what it tells itself: the end of a background
    // task, a word from another session. None of it is the person's, and
    // their last message keeps standing.
    if re!(r"^\s*(?:<task-notification>|Another Claude session sent a message\b|\[Cross-session \w+ notice\])").is_match(text)
        || own
            .as_array()
            .is_some_and(|list| list.contains(&json!(key_for(text.trim()))))
    {
        // It may also come in the middle of a reply, which goes on.
        let goes_on = crate::chat::underway(&path, session, &seen)
            && !crate::usage::interrupted(transcript)
            && !crate::usage::failed(transcript);
        return if goes_on {
            Ok(())
        } else {
            crate::chat::woken(&path, session, &seen["nonce"])
        };
    }
    // As the message arrives: reading its words takes time too.
    let (at, unread) = (now(), crate::chat::unread(&path, session));
    let mut record = intent::flags(text)
        .with(json!({"at":at,"session":session,"nonce":uid(),"previous":seen["nonce"]}))
        .compact();
    if unread {
        record.without(&["decision", "reviewed", "approvalFor", "more", "grants"]);
    }
    let pending = crate::chat::heard(&path, session, &mut record, text).unwrap_or_default();
    if unread {
        record.without(&["fixes", "nearly"])
    }
    // Typed while the model still works on the message before, this one adds to
    // it. Cut short instead, only what that one forbids stands. The answer to a
    // question that came before the work leaves that work to do as well. An
    // order of its own is another job, under the same rules.
    let under = crate::chat::underway(&path, session, &seen);
    let asked = !under && record.b("offered");
    let cut = || crate::usage::interrupted(transcript);
    let held = |end| crate::usage::held(transcript, seen.i("at"), end);
    if rpc.is_some()
        && crate::chat::hasty(&path, session, &record, held)
        && !cut()
        && !crate::usage::failed(transcript)
    {
        // What they order past this yes is an order all the same.
        if !record.b("next") {
            record.without(&["canStart", "changes", "resume"])
        }
        record.without(&["decision", "approvalFor", "next", "canCorrect"]);
        record.merge(json!({"nearly":true,"early":true}))
    }
    if rpc.is_some() && (under || asked) {
        let order = crate::chat::unspent(&path, session, &seen) && !cut();
        let mut before = seen.clone();
        // What they wanted without a commit is done: the next job has one.
        if asked
            && before.b("live")
            && (read_json(begun(&path, session), V::Null)? == before["nonce"]
                || changed(&path, session)?)
        {
            before.without(&["live"])
        }
        intent::carry(&mut record, &before, text, order, asked);
        let adds = under || record.b("answers") && crate::chat::starts(&record);
        if order && adds && !record.b("quits") {
            // One ticket holds both, in the worktree named with the first.
            let first = [seen.s("order"), seen.s("said")].join("\n\n");
            record["order"] = json!(excerpt(first.trim(), REQUEST_CHARS));
            record["tree"] = json!(seen["tree"].as_str().unwrap_or(seen.s("nonce")));
            for key in ["special", "delegate"] {
                if seen.b(key) {
                    record[key] = json!(true)
                }
            }
        }
    }
    if envvar("RELAIS_JOURNAL") == "1" {
        record["text"] = json!(text)
    }
    let mut extra = String::new();
    if !envvar("RELAIS_PREVIEW").is_empty()
        && record.b("canStart")
        && !record.b("asks")
        && units(text) <= 640
    {
        if let Ok((hint, context)) = short::shortcut(&state, &path, &cwd, text, &record) {
            record["snapshot"] = hint;
            extra = context;
        }
    }
    // Kept here until the next message, and nowhere else: `respond` hands a
    // correction over without the model writing it again, and a ticket opens on
    // the words that ask for it.
    if !pending.is_empty() || crate::chat::starts(&record) || record.b("canCorrect") {
        let plain = |c: &char| !c.is_control() || matches!(c, '\n' | '\r' | '\t');
        record["said"] = json!(text.chars().filter(plain).collect::<String>())
    }
    write_json(&last, &record)?;
    record.without(&["snapshot", "said", "order"]);
    append(path.join("messages.jsonl"), &record)?;
    if envvar("RELAIS_DIRECT") != "1" {
        let hints = envvar("RELAIS_TICKET_HINTS") == "1";
        let mut lines = vec![];
        let (mut opened, mut done) = (false, String::new());
        if let (Some(rpc), true) = (
            rpc,
            record.b("fixes")
                || record.b("nearly")
                || record.b("reviewed") && intent::full_review(text),
        ) {
            // This hook has a minute. Past its share, the model hears the
            // result from `respond`.
            let request = json!({"jsonrpc":"2.0","id":uid(),"method":crate::mcp::AT_ONCE,"params":{"session_id":session}});
            if let Ok(reply) = crate::ipc::exchange(rpc, &request, 50) {
                lines.push(reply["result"].s("text").to_owned());
                done = reply["result"].s("done").to_owned();
                opened = record.b("fixes") && !lines[0].is_empty()
            }
        }
        let project = linked(&state, &cwd)?;
        let root = project.as_ref().map(|(_, root)| root.as_path());
        let shown = matches!(pending.as_str(), "delivery" | "human-review");
        let live = hints && record.b("live") && !shown && !crate::chat::busy(&path, session);
        if hints {
            let places = match (live, root) {
                (false, _) => vec![],
                (_, Some(root)) => vec![root.to_owned()],
                _ => crate::chat::places(&state, &path, &cwd)?
                    .into_iter()
                    .map(|(_, root)| root)
                    .collect(),
            };
            set_aside(&path, session, &places)?
        }
        let new_work = hints
            && extra.is_empty()
            && !opened
            && record.b("canStart")
            && (!record.has("decision")
                || record.b("next")
                || record.b("agreed") && !crate::chat::busy(&path, session))
            && !record.b("asks")
            && (pending.is_empty() || !record.b("canCorrect"))
            && !record.has("addressed")
            && record["refs"].list().is_empty()
            && !apart(&path, session, root).unwrap_or(false)
            && !project
                .as_ref()
                .is_some_and(|(id, root)| !ticketed(&state, id, root).unwrap_or(true));
        let ticket = new_work && rpc.is_some();
        // The command that opens a ticket needs no look at the others.
        let lean = ticket && crate::chat::lean(&state, &cwd, &record)?.is_some();
        let alone = new_work && !lean;
        lines.extend(crate::chat::spoke(&path, session, unread, &record));
        lines.extend(alerts::digest_for_prompt(&state, &path, session, alone));
        if record.b("next") {
            lines.push("Relais · This message approves the delivery and asks for more. Call respond first, then begin the rest.".into())
        }
        if live {
            lines.push(
                "Relais · Open no ticket: edit the project folder itself, as they asked.".into(),
            )
        } else if hints && shown && record.b("live") && !record.b("changes") {
            lines.push(
                "Relais · They hold the commit back: it waits as it is, nothing to call.".into(),
            )
        }
        if hints && record.b("shows") {
            lines.extend(crate::chat::waits(&path, session, &record))
        }
        if hints && pending.is_empty() && record.b("asks") || ticket {
            let shell = Path::new(data.s("cwd"));
            lines.extend(crate::chat::delivered(&state, &path, &cwd, shell))
        }
        if ticket {
            let tree = typed(&crate::git::alias(&state, &record));
            let beside = match crate::chat::beside_shown(&path, session, &record)? {
                Some(id) => Some(format!("What corrects or completes {id} goes to respond, with that id. For a separate job, which starts without that change")),
                None if crate::chat::busy(&path, session) => Some("What completes the work under way goes in its worktree. For a separate job, which starts without that change".into()),
                None => None,
            };
            // In plan mode nothing begins before they accept the plan.
            let planning = data["permission_mode"] == "plan";
            let beside = match beside {
                Some(text) if planning => Some(format!("{text}, once they accept the plan")),
                None if planning => Some("Once they accept the plan".into()),
                other => other,
            };
            let id = project.as_ref().map_or("", |(id, _)| id);
            if lean
                && (record.b("resume") || record.b("kept"))
                && crate::chat::left(&state, &path, session, id)?
            {
                lines.push("Relais · Tickets left open here: if this is about one of them, find it with status and use dispatch.".into())
            }
            lines.push(if lean {
                let known = crate::chat::briefed(&path, session, id);
                let what = beside.unwrap_or_else(|| "For new work here".into());
                let how = if known {
                    ""
                } else if planning {
                    " It opens the ticket and its worktree."
                } else {
                    " It opens the ticket and its worktree. Send it with your first reads, or with the change itself if you know the code."
                };
                format!("Relais · {what}, begin with: cd {tree} # <commit title>.{how}")
            } else {
                let what = beside.unwrap_or_else(|| "For a new ticket here".into());
                // Loaded alone, the tool costs a request on the whole conversation.
                let load = if crate::chat::drafted(&path, session).exists() {
                    ""
                } else {
                    " If draft is not loaded, load only it (ToolSearch select:mcp__relais__draft), with reads of the project folder in the same message."
                };
                format!("Relais · {what}, send draft in one message with your first reads, or with the change itself (by a shell command) if you know the code. Start them with cd {tree} (its worktree, which draft creates).{load}")
            })
        }
        lines.retain(|line| !line.is_empty());
        // An approval with nothing else to say needs no reply. Stopped here, the
        // turn calls no model, and the person reads this one line. No Stop hook
        // follows: nothing may be left for the end of a reply to do.
        if !done.is_empty()
            && lines.len() == 1
            && extra.is_empty()
            && !crate::chat::holding(&path, session)
            && alerts::quiet(&state, &path, session).unwrap_or(false)
        {
            crate::chat::over(&path, session, &record["nonce"])?;
            println!("{}", json!({"continue":false,"stopReason":done}));
            return Ok(());
        }
        for line in lines {
            println!("{line}")
        }
    }
    if !extra.is_empty() {
        println!("{extra}")
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::titled;
    #[test]
    fn a_command_gives_its_title_to_the_work_it_begins() {
        let tree = "/state/trees/.a1b2c3d4";
        for (command, title) in [
            (
                "cd TREE # fix: round the total\ncat a.js",
                "fix: round the total",
            ),
            ("cd TREE  #  Fix the total. ", "Fix the total"),
            ("cd \"TREE\" # fix: total && more", "fix: total && more"),
            (
                "cd TREE # fix: total && git status --short && ls",
                "fix: total",
            ),
            (
                "cd TREE # Fix total; update docs && pwd",
                "Fix total; update docs",
            ),
            ("cd TREE # <commit title> && cat a.js", ""),
            ("cd 'TREE' && ls # fix: total", "fix: total"),
            (
                "cd TREE && grep -n '#include' a.c # fix: header",
                "fix: header",
            ),
            ("cd TREE && echo \"a # b\" # docs: note", "docs: note"),
            ("# fix: total\ncd TREE && ls", "fix: total"),
            ("cd TREE # <corrige le prix>", "corrige le prix"),
            ("cd TREE # <commit title>.", ""),
            (
                "cd TREE # fix: handle null in `total`",
                "fix: handle null in `total`",
            ),
            ("cd TREE # fix: escape <Header>", "fix: escape <Header>"),
            ("cd TREE # .gitignore: add dist", ".gitignore: add dist"),
            ("cd TREE # feat: support C#", "feat: support C#"),
            (
                "cd TREE && # corrige le total\ncat a.js",
                "corrige le total",
            ),
            // Nothing there names the work.
            ("cd TREE && grep -rn total src # find the total", ""),
            (
                "# Look at how the total is computed\ncd TREE && cat a.js",
                "",
            ),
            ("ls TREE # list the files", ""),
            ("cd TREE && cat a.js#L3", ""),
            ("cd TREE\n# read the rest\ncat a.js", ""),
            ("#!/bin/sh\ncd TREE", ""),
            ("cat a.js", ""),
        ] {
            assert_eq!(
                titled(&command.replace("TREE", tree), tree).0,
                title,
                "{command}"
            );
        }
    }
}
