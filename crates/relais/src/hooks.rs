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
        "prompt"|"compact"|"scheduled"|"astray"=>topic_hook(kind,&data,rpc)?,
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
    let said = data.s("last_assistant_message");
    let tasks = data["background_tasks"].list();
    let params = json!({"session_id":data["session_id"],"stop_hook_active":data["stop_hook_active"],
        "background_tasks":tasks.iter().map(|t|&t["id"]).collect::<Vec<_>>(),
        "last_assistant_message":excerpt(said,12000),"asks":crate::chat::asks(said)});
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
                "You are doing {id} {}\nEdit only in {} via absolute paths.\n",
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
/// Whether such a change is still there: in this project, or in any of them
/// when the conversation works on several.
fn apart(folder: &Path, session: &str, root: Option<&Path>) -> Result<bool> {
    let places = read_json(aside(folder, session), json!([]))?;
    Ok(places
        .list()
        .iter()
        .any(|p| !p["files"].list().is_empty() && root.is_none_or(|root| p["root"] == json!(root))))
}
/// Work on a project belongs to a ticket, with its checks and an approval. A
/// model that goes straight to the person's folder hears it once per message.
/// Trying again is its own choice: they may have asked for just that.
fn astray(
    state: &crate::config::State,
    folder: &Path,
    data: &V,
    seen: &V,
) -> Result<Option<String>> {
    let input = &data["tool_input"];
    let file = input["file_path"]
        .as_str()
        .or_else(|| input["notebook_path"].as_str())
        .unwrap_or_default();
    if envvar("RELAIS_TICKET_HINTS") != "1"
        || data.has("agent_id")
        || !seen["nonce"].is_string()
        || seen.b("live")
        || !Path::new(file).is_absolute()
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
        place = "Call mcp__relais__draft now, through ToolSearch if it is not loaded, then edit in the worktree it returns.".into()
    }
    Ok(Some(format!(
        "Relais · Project work goes in a ticket: its own worktree, the project checks, then a commit they approve. {} A request to change the project is not one to change this folder: only if their message says so, make this edit again and it will pass.",
        place.trim().replace('\n', ". ")
    )))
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
    if kind == "astray" {
        if let Some(reason) = astray(&state, &path, data, &seen)? {
            println!(
                "{}",
                json!({"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":reason}})
            )
        }
        return Ok(());
    }
    if kind == "compact" {
        crate::ipc::forget(&crate::chat::drafted(&path, session));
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
        return crate::chat::woken(&path, session, &seen["nonce"]);
    }
    // As the message arrives: reading its words takes time too.
    let (at, unread) = (now(), crate::chat::unread(&path, session));
    let mut record = intent::flags(text)
        .with(json!({"at":at,"session":session,"nonce":uid(),"previous":seen["nonce"]}))
        .compact();
    if unread {
        record.without(&["decision", "reviewed", "approvalFor", "more"]);
    }
    let pending = crate::chat::heard(&path, session, &mut record).unwrap_or_default();
    if unread {
        record.without(&["fixes", "nearly"])
    }
    // Typed while the model still works on the message before, this one adds to
    // it. Cut short instead, only what that one forbids stands.
    if rpc.is_some() && crate::chat::underway(&path, session, &seen) {
        let order = crate::chat::unspent(&path, session, &seen)
            && !crate::usage::interrupted(Path::new(data.s("transcript_path")));
        intent::carry(&mut record, &seen, text, order)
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
    // correction over without the model writing it again.
    if !pending.is_empty() || record.b("canStart") || record.b("canCorrect") {
        let plain = |c: &char| !c.is_control() || matches!(c, '\n' | '\r' | '\t');
        record["said"] = json!(text.chars().filter(plain).collect::<String>())
    }
    write_json(&last, &record)?;
    record.without(&["snapshot", "said"]);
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
            && (!record.has("decision") || record.b("next"))
            && !record.b("asks")
            && (pending.is_empty() || !record.b("canCorrect"))
            && !record.has("addressed")
            && record["refs"].list().is_empty()
            && !apart(&path, session, root).unwrap_or(false)
            && !project
                .as_ref()
                .is_some_and(|(id, root)| !ticketed(&state, id, root).unwrap_or(true));
        lines.extend(crate::chat::spoke(&path, session, unread, &record));
        lines.extend(alerts::digest_for_prompt(&state, &path, session, new_work));
        if record.b("next") {
            lines.push("Relais · This message approves the delivery and asks for more. Call respond first, then draft the rest.".into())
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
        let ticket = new_work && rpc.is_some();
        if hints && pending.is_empty() && record.b("asks") || ticket {
            lines.extend(crate::chat::delivered(&state, &path, &cwd))
        }
        if ticket {
            let tree = crate::git::alias(&state, record.s("nonce"));
            let what = match crate::chat::beside_shown(&path, session, &record)? {
                Some(id) => format!("What corrects or completes {id} goes to respond, with that id. For a separate job, which starts without that change"),
                None => "For a new ticket here".into(),
            };
            // Loaded alone, the tool costs a request on the whole conversation.
            let load = if crate::chat::drafted(&path, session).exists() {
                ""
            } else {
                " If draft is not loaded, load only it (ToolSearch select:mcp__relais__draft), with reads of the project folder in the same message."
            };
            lines.push(format!("Relais · {what}, send draft in one message with your first reads, or with the change itself (by a shell command) if you know the code. Start them with cd {} (its worktree, which draft creates).{load}", tree.display()))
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
