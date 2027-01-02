//! What the person's last message answers, and how long it stands. Their words
//! are weighed as they arrive, against the decision or the reply just before.
use super::*;

fn beside(folder: &Path, session: &str, name: &str) -> PathBuf {
    folder.join(format!("{}.{name}.json", key_for(session)))
}
/// How the last reply ended, as Claude Code told it.
pub(super) fn ended(folder: &Path, session: &str) -> PathBuf {
    beside(folder, session, "ended")
}
/// The ticket whose opening failed halfway, and the place it was told.
pub(super) fn missed(folder: &Path, session: &str) -> PathBuf {
    beside(folder, session, "missed")
}
/// The tickets for which a reply kept something for after the approval. It
/// stands through a failed check, a correction or a question on the change.
pub(super) fn promised(folder: &Path, session: &str) -> Vec<String> {
    let all = read_json(beside(folder, session, "after"), V::Null).unwrap_or_default();
    all.strings().into_iter().map(str::to_owned).collect()
}
pub(super) fn promise(folder: &Path, session: &str, ids: &[String]) -> Result<()> {
    let mut all = promised(folder, session);
    let known = all.len();
    for id in ids {
        if !id.is_empty() && !all.contains(id) {
            all.push(id.clone())
        }
    }
    if all.len() == known {
        return Ok(());
    }
    let last = all.split_off(all.len().saturating_sub(20));
    write_json(beside(folder, session, "after"), &json!(last))
}
/// Completes a message with what it answers, and names the kind of decision
/// shown just before it, if any.
pub(crate) fn heard(folder: &Path, session: &str, turn: &mut V, text: &str) -> Result<String> {
    let before = |v: &V| turn["previous"].is_string() && v["turn"] == turn["previous"];
    let p = read_json(beside(folder, session, "decision"), V::Null)?;
    let shown = before(&p) && !p.s("id").is_empty();
    let end = read_json(ended(folder, session), V::Null)?;
    let offered = before(&end) && end.b("offers");
    let kind = if shown { aim(&p) } else { "" }.to_owned();
    intent::aims(turn, &kind);
    if shown && p.has("verb") {
        answers_share(turn, p.s("verb"), text)
    }
    let (batch, jobs) = (p["batch"].list(), p.i("jobs"));
    let refs = turn["refs"].strings();
    if shown && !refs.is_empty() {
        // "Oui pour R-…" is for that ticket, and for no other.
        let of = |id: &str| p["id"] == id || batch.iter().any(|t| t["id"] == id);
        let all = batch.iter().all(|t| refs.contains(&t.s("id")));
        let other = refs.iter().find(|id| !of(id)).map(|id| id.to_string());
        let count = refs.len();
        if !all || other.is_some() {
            turn.without(&["consents", "welcome", "warm", "grants", "go"]);
            turn.merge(match other {
                Some(id) => json!({ "other": id }),
                None => json!({ "counted": count }),
            })
        } else if turn.has("consents") {
            turn["consents"] = json!(0)
        }
    }
    let granted = turn.b("grants") && kind == "delivery";
    // "Oui pour les trois" speaks of three jobs, neither of one nor of two. A
    // ticket done in steps is one job as well as several.
    let one = batch.is_empty() && (jobs == 0 || kind == "start");
    let others = |n: &i64| *n != 0 && *n != jobs && *n != batch.len() as i64 && !(one && *n == 1);
    if let Some(n) = turn["consents"].as_i64().filter(others) {
        turn.without(&["consents", "welcome", "warm"]);
        turn["counted"] = json!(n)
    }
    let yes = if turn.b("go") || granted || turn.has("consents") {
        json!({"decision":"approve"})
    } else {
        turn["more"].clone()
    };
    // Everyday words approve a commit that stays here, or a report. What leaves
    // this machine wants the exact ones.
    let stays = p.b("localCommit") || p.b("report");
    let approves =
        decision_fresh(&p) && settles(&p, &turn.clone().with(yes)) && (stays || !granted);
    let welcome = turn.b("welcome");
    intent::place(turn, &kind, approves, offered);
    if offered {
        turn["offered"] = json!(true);
        let about = end.s("about");
        let agreed = turn.b("agreed");
        if turn.b("quits") && intent::chooses(text, about) {
            turn.without(&["quits", "halts", "canStart"])
        }
        if agreed
            || turn.has("replies")
            || !(turn.b("canStart") && turn.b("changes"))
            || intent::echoes(text, about)
        {
            turn["answers"] = json!(true)
        }
        let accepts = agreed
            || welcome
            || turn.b("onwards")
            || turn["replies"] != "no" && intent::takes(text);
        if accepts && intent::whole(text, about) && intent::frees_tests(about) {
            turn["frees"] = json!(true)
        }
    }
    Ok(kind)
}
/// What a sharing does, in a verb of its own, says no more than a yes to it.
fn answers_share(turn: &mut V, verb: &str, text: &str) {
    let withdraws = verb == "retire";
    if turn["approvalFor"] == verb || withdraws && turn["approvalFor"] == "unshare" {
        turn.without(&["approvalFor"])
    } else if withdraws && turn["approvalFor"] == "share" {
        // "Partage-le" is the opposite.
        turn["approvalFor"] = json!("publish")
    }
    // "Publie la PR" is for another thing.
    let request = re!(r"(?i)\b[pm]r\b").is_match(text);
    if verb == "publish" && turn["decision"] == "publish" && !request {
        turn["decision"] = json!("approve")
    }
}
/// Whether the reply to a message was still being written at that moment. Only
/// the end that Claude Code reports tells.
fn unended(folder: &Path, session: &str, turn: &V) -> bool {
    read_json(ended(folder, session), V::Null)
        .is_ok_and(|end| end["turn"] != turn["nonce"] && end["woken"] != turn["nonce"])
}
/// The same, when another message comes. An hour later, the conversation was
/// rather closed before that end.
pub(crate) fn underway(folder: &Path, session: &str, turn: &V) -> bool {
    turn["nonce"].is_string()
        && now() - turn.i("at") < 60 * 60_000
        && unended(folder, session, turn)
}
/// Whether the reply that proposes something is over. Claude Code may have
/// opened it by itself, after the end of another one for the same message.
pub(super) fn shown_whole(folder: &Path, session: &str, p: &V) -> bool {
    let end = read_json(ended(folder, session), V::Null).unwrap_or_default();
    let since = |turn: &str, at: &str| end[turn] == p["turn"] && end.i(at) >= p.i("at");
    p.b("read") || since("turn", "at") || since("woken", "since")
}
/// Whether a yes came before the end of the reply that shows what it would start,
/// change, approve or publish: it may be for what was there before. Said again, it
/// stands, whatever tells that this reply is over. Claude Code may have `held` it
/// until that end.
pub(crate) fn hasty(folder: &Path, session: &str, turn: &V, held: impl Fn(i64) -> bool) -> bool {
    let p = read_json(beside(folder, session, "decision"), V::Null).unwrap_or_default();
    let end = read_json(ended(folder, session), V::Null).unwrap_or_default();
    let waited = || !p.b("read") && end["turn"] == p["turn"] && held(end.i("whole"));
    let yes = turn["decision"] == "approve" || turn["decision"] == "publish" && p.b("remote");
    // Who says that they reviewed the commit has read it, once it was there.
    let known = || turn.b("reviewed") && !held(p.i("at"));
    let commit = || matches!(p.s("kind"), "delivery" | "human-review") && !known();
    yes && p["turn"] == turn["previous"]
        && (intent::proposed(p.s("kind")) || commit())
        && (!shown_whole(folder, session, &p) || waited())
}
/// The job a message started, if any.
pub(super) fn grant(folder: &Path, session: &str, turn: &V) -> PathBuf {
    let yes = if turn.b("yes") { ":yes" } else { "" };
    let key = key_for(&format!("{session}:{}{yes}", turn.s("nonce")));
    folder.join(format!("grant-{key}"))
}
/// Whether a message asked for work that nothing has started yet.
pub(crate) fn unspent(folder: &Path, session: &str, turn: &V) -> bool {
    starts(turn) && !grant(folder, session, turn).exists()
}
/// A message starts a job by its own words, or by those of the one before when
/// it came while the model was still looking into it.
pub(crate) fn starts(turn: &V) -> bool {
    turn.b("canStart") || turn.b("standing")
}
/// Claude Code opened a turn by itself: the reply to the person is over, even
/// when they cut it short.
pub(crate) fn woken(folder: &Path, session: &str, nonce: &V) -> Result<()> {
    let path = ended(folder, session);
    let end = read_json(&path, json!({}))?;
    if end["woken"] == *nonce {
        return Ok(());
    }
    write_json(path, &end.with(json!({"woken":nonce,"since":now()})))
}
/// Relais answered in place of the model: no Stop hook tells that this turn
/// is over. It leaves what a reply that proposes nothing would have left.
pub(crate) fn over(folder: &Path, session: &str, nonce: &V) -> Result<()> {
    write_json(
        ended(folder, session),
        &json!({"turn":nonce,"at":now(),"offers":false}),
    )
}
/// Whether a reply proposes something a plain yes can accept.
pub(super) fn offers(said: &str) -> bool {
    let text = re!(r"(?s)```.*?(?:```|$)|`[^`\n]*`").replace_all(said, "x");
    // Polite endings and findings propose nothing.
    let text = re!(r"(?i)\b(?:let me know|tell me|say so|dis[- ](?:le|moi)|fais[- ]moi signe) (?:if|si) (?:you(?:['’]d| would)? (?:need|have|like|want|run|hit|see|notice) (?:any|some|more|further|other|help|questions?|into)\w*|anything|something|there|besoin|(?:autre|quelque) chose|tu (?:as|vois|veux) (?:besoin|d['’]autres?|autre|des questions?|une question|quelque chose))|\bas far as I (?:can|could)\b|\bI (?:can|could) (?:see|confirm|tell|reproduce|only|not)\b|\b(?:je peux|on peut) (?:confirmer|voir|dire|constater|reproduire)\b").replace_all(&text, "x");
    asks(said)
        || re!(r"(?i)\b(?:I (?:can|could|would|suggest|recommend|propose|plan to)|I['’]d|let me know|say so|tell me|want me to|would you like|shall I|should I|options? \d|je (?:peux|pourrais|propose|sugg[èe]re|recommande|conseille)|dis[- ]le|dis[- ]moi|veux-tu|souhaites-tu|tu veux que|on (?:peut|pourrait)|il faudrait)\b").is_match(&text)
}
/// The sentences of a reply that ask or propose something, with the options it
/// lists: what a short answer speaks of.
pub(super) fn proposal(said: &str) -> String {
    let text = re!(r"(?s)```.*?(?:```|$)").replace_all(said, "\n");
    let mut all = vec![];
    for line in text.lines().map(str::trim) {
        // The mark of an option, "1.", ends no sentence.
        if re!(r"^(?:[-*•+]|\d{1,2}[.)]|[A-Za-z][.)])\s+\S").is_match(line) {
            all.push(line);
            continue;
        }
        let mut from = 0;
        for end in re!(r"[.!?？]+[)*_»”]*(?:\s+|$)|$").find_iter(line) {
            let part = line[from..end.end()].trim();
            from = end.end();
            if offers(part) {
                all.push(part)
            }
        }
    }
    excerpt(&all.join("\n"), 2000).to_owned()
}
/// The title a reply gives to its commit, on a line made for it at its very end,
/// and the reply without that line. What waits for the approval may come after.
pub(crate) fn signed(said: &str) -> (String, Option<String>) {
    let said = said.trim_end();
    let line = re!(
        r#"(?im)^([ \t*_>#-]*)([`"“«]?)(?:commit(?: title)?|titre du commit)([ \t\x{a0}\x{202f}*_]*)[:：]([ \t\x{a0}\x{202f}*_]*)(\S.*)$"#
    );
    let after = re!(
        r"(?i)^[\s*_>#-]*(?:after (?:your )?approval|apr[èe]s (?:ton |votre )?(?:approbation|accord|validation))\b"
    );
    let found = line.captures_iter(said).last().filter(|m| {
        let below = said[m.get(0).unwrap().end()..].trim();
        below.is_empty() || after.is_match(below)
    });
    let Some(m) = found else {
        return (said.to_owned(), None);
    };
    let mut title = m[5].trim_end().to_owned();
    // The whole line may stand between quotes, or its first word alone.
    let close = match &m[2] {
        "" => None,
        "“" => Some('”'),
        "«" => Some('»'),
        mark => mark.chars().next(),
    };
    if let Some(close) = close {
        let whole = title.trim_end_matches(['.', ' ']);
        title = title
            .strip_prefix(close)
            .or_else(|| whole.strip_suffix(close))
            .unwrap_or(&title)
            .trim()
            .to_owned()
    }
    // The marks of an emphasis open or close on either side of the colon.
    for mark in ['*', '_'] {
        let count = |n: usize| m[n].matches(mark).count();
        let (open, closed) = (count(1) + count(3), count(4));
        if open > closed {
            let end = title.trim_end_matches(['.', ' ']);
            title = end.trim_end_matches(mark).to_owned()
        } else if closed > open {
            title = title.replacen(&mark.to_string().repeat(closed - open), "", 1)
        }
    }
    let title = bare(&title);
    // Some languages put no space between words.
    let one = !title.contains(' ') && title.chars().all(|c| c < '\u{e00}');
    let line = m.get(0).unwrap();
    // The last item of a list of labels, "Send: greyed out", describes the work.
    let label = re!(r"^\s*(?:[-*•+–]|\d{1,2}[.)])\s+[\W_]*\w[^:：\n]{0,40}[:：]");
    let above = said[..line.start()].lines().next_back().unwrap_or_default();
    let listed = label.is_match(line.as_str()) && label.is_match(above);
    // "Commit: 1fd43f6a" tells which one was made, "Commit: none yet" that there
    // is none, and a question waits for its answer.
    if one
        || listed
        || title.ends_with(['?', '？'])
        || re!(r"(?i)^`?[0-9a-f]{7,40}\b|^(?:none|nothing|no commit|not (?:yet|made|needed)|aucun|rien|pas encore|pas de commit|(?:pending|waiting for|after|once) (?:your|the|you)|en attente (?:de|d['’])|une fois)\b|^(?:same|unchanged)(?: (?:title|name|as)\b.*)?$|^(?:titre |nom )?inchangé$|^à venir$").is_match(title)
        || re!(r"(?i)^\(?(?:(?:no|aucune?|sans|pas de) (?:new |other |further |code |file |autre )?(?:commit|change|changement|modification)s?(?: (?:is |was )?(?:needed|required|necessary|made|nécessaire))?|(?:same|unchanged|même) (?:commit|title|name|titre|nom)\b.*)\)?$").is_match(title)
    {
        return (said.to_owned(), None);
    }
    let rest = [&said[..line.start()], &said[line.end()..]].map(str::trim);
    let rest = rest.into_iter().filter(|part| !part.is_empty());
    (
        rest.collect::<Vec<_>>().join("\n\n"),
        Some(title.to_owned()),
    )
}
/// A title without the quotes around it.
pub(crate) fn bare(text: &str) -> &str {
    fn tidy(text: &str) -> &str {
        text.trim().trim_end_matches('.').trim_end()
    }
    let mut text = tidy(text);
    for (open, close) in [("`", "`"), ("“", "”"), ("\"", "\""), ("«", "»"), ("<", ">")] {
        let inner = text.strip_prefix(open).and_then(|t| t.strip_suffix(close));
        if let Some(inner) = inner.filter(|t| !t.contains(open)) {
            text = tidy(inner)
        }
    }
    text
}
/// What a reply says first, short enough for a title. Nothing when it speaks of
/// the ticket and not of the change, or says too little.
pub(super) fn gist(said: &str) -> Option<String> {
    let text = re!(r"(?s)```.*?(?:```|\z)").replace_all(said, "");
    // A heading or a table names the parts of a reply, "I made two changes:" the
    // list below it, and a line for the commit says that it has no title.
    let line = text
        .lines()
        .filter(|line| !line.trim_start().starts_with(['#', '|']))
        .map(|line| {
            let mark = re!(r"^(?:[\s>*•+–-]|\d{1,2}[.)]\s)+");
            one_line(&mark.replace(line, "").replace("**", ""), 300)
        })
        .find(|line| {
            units(line) > 20
                && !line.ends_with([':', '：'])
                && !re!(r"(?i)^\W*(?:commit(?: title)?|titre du commit)\s*[:：]").is_match(line)
        })?;
    // "No, that is a bug." says too little on its own.
    let line = re!(r"[.!?:;](?:\s|$)")
        .find_iter(&line)
        .map(|m| &line[..m.start()])
        .find(|part| units(part) >= 25)
        .unwrap_or(&line)
        .trim();
    if units(line) < 20 || re!(r"\bR-[0-9A-F]{10}\b|\bworktree\b").is_match(line) {
        return None;
    }
    if units(line) <= 100 {
        return Some(line.to_owned());
    }
    let part = cut(line, 98);
    let part = part.rsplit_once(' ').map_or(part, |(head, _)| head);
    Some(format!("{}…", part.trim_end_matches([',', ':', ' '])))
}
/// Whether a reply leaves something for after the approval, past the
/// integration itself, which Relais does.
pub(super) fn leaves(said: &str) -> bool {
    let text = re!(r"(?s)```.*?(?:```|$)|`[^`\n]*`").replace_all(said, "x");
    // A list after a colon goes on with its sentence.
    let list = re!(r":\W*\n\s*(?:[-*•+–]|\d{1,2}[.)])\s+");
    let item = re!(r"[.;,]?\s*\n\s*(?:[-*•+–]|\d{1,2}[.)])\s+");
    let text = item
        .replace_all(&list.replace_all(&text, ": "), ", ")
        .into_owned();
    let nothing = |part: &str| {
        re!(r"(?i)^(?:(?:and|then|et|puis|for|there(?:['’]s| is)|il n['’]y a) )*(?:nothing|none|no|not|without|sans|rien|aucune?|pas|n/a)\b|^(?:\S+ ){0,3}(?:wait(?:s|ing)?|stays?|remains?|unchanged|untouched)\b|^(?:(?:il|elle|tout|(?:le|la|ce|cette) \S+) )?reste(?:nt|ra)?\b|^(?:j['’])?attend").is_match(part)
    };
    // "Relais integrates it", "it gets merged": the approval does it.
    let ours = |part: &str| {
        re!(r"(?ix)^(?:relais|claude-relais)\b|^(?:
            (?:it|this|that|they|everything|tout|i|we|je|on|il|elle|ça|(?:the|this|that|your|le|la|ce|cette|ton)\ (?:\w+\ )?(?:commit|change|work|ticket|branch|delivery|changement|livraison|branche|modification)s?
            |will|then|is|are|gets?|can|be|sera|seront|est|va|vont|peut|être|alors|puis|only|the|le|la|les|automatically|automatiquement)\ |(?:i|we|it|they)['’]ll\ |l['’]\ ?)*
            (?:(?:local\ )?integrat|int[èée]gr|commit|merg|fusionn|land(?:s|ed)?\b)").is_match(part)
    };
    // Words to the person: they answer before any of it.
    let asked = |part: &str| {
        re!(r"(?i)^(?:or|ou)\b|^(?:just )?(?:tell me|let me know|say so|reply|answer|dis[- ](?:le|moi)|r[ée]ponds)\b")
            .is_match(part)
            // "Reply to Marc", "say so in the channel" are for someone else.
            && !re!(r"(?i)^(?:reply|answer|r[ée]ponds) (?:to|à|au|aux) |\b(?:issue|ticket|thread|channel|canal|comment\w*|review|customer|client|reporter|team|[ée]quipe)\b|^dis[- ]le (?:à|au|aux) ").is_match(part)
    };
    let left = |part: &str| {
        let part = part.trim_matches(|c: char| !c.is_alphanumeric());
        !part.is_empty()
            && !nothing(part)
            && !asked(part)
            && (!ours(part) || intent::past_commit(part))
    };
    let parts = |text: &str| {
        re!(r"(?i)[,:()]|\b(?:and|then|et|puis)\b")
            .split(text)
            .map(str::to_owned)
            .collect::<Vec<_>>()
    };
    let all = text
        .split(['.', '!', '?', '\n', ';'])
        .filter(|s| s.contains(char::is_alphanumeric))
        .collect::<Vec<_>>();
    all.iter().enumerate().any(|(n, s)| {
        let Some(at) = intent::approved().find(s) else {
            return false;
        };
        let next = all.get(n + 1).copied().unwrap_or_default();
        let (before, after) = (parts(&s[..at.start()]), &s[at.end()..]);
        let said = |part: &&String| part.contains(char::is_alphanumeric);
        if !before.iter().any(|part| said(&part)) && !after.contains(char::is_alphanumeric) {
            // A title of its own: what follows says it.
            return parts(next).iter().any(|part| left(part));
        }
        // "I push it once you approve". What comes before "and once you
        // approve, I push it" is a sentence of its own.
        let close = if after.contains(char::is_alphanumeric) {
            before.last().filter(said)
        } else {
            before.iter().rev().find(said)
        };
        close.is_some_and(|part| left(part))
            || parts(after).iter().any(|part| left(part))
            // "I will then restart it", in the next sentence.
            || re!(r"(?i)\b(?:I|we|je|on)\b|\bj['’]").is_match(next)
                && re!(r"(?i)\b(?:then|next|afterwards?|ensuite|puis|apr[èe]s)\b").is_match(next)
                && parts(next).iter().any(|part| left(part))
    }) || re!(r"(?i)\b(?:push|release|deploy\w*|pull request|PR|tag|publication)\b[^.!?\n;]{0,20}\b(?:wait(?:s|ing)?|attend(?:ra)?|follows?)\b[^.!?\n;]{0,12}\b(?:your|ton|votre)\b").is_match(&text)
}
/// "Show me the delivery" is for `ticket`: a change read with Git cannot be
/// approved in the next message.
pub(crate) fn waits(folder: &Path, session: &str, turn: &V) -> Result<String> {
    let p = read_json(beside(folder, session, "decision"), V::Null)?;
    let id = turn["refs"][0].as_str().unwrap_or(p.s("id"));
    if id.is_empty() || !turn["refs"][0].is_string() && p["kind"] != "delivery" {
        return Ok(String::new());
    }
    // "The other delivery" is not the last one shown.
    let named = if turn.b("another") && !turn["refs"][0].is_string() {
        String::new()
    } else {
        format!(", {id}")
    };
    Ok(format!(
        "Relais · Show it with the ticket tool{named}: read with Git, it cannot be approved next."
    ))
}
/// A message that may ask for another job while a delivery waits for an answer:
/// the model hears of both at once, so `draft` has no reason to ask again.
pub(crate) fn beside_shown(folder: &Path, session: &str, turn: &V) -> Result<Option<String>> {
    let file = beside(folder, session, "decision");
    let p = read_json(&file, V::Null)?;
    // A yes that came too soon has just kept it on the table.
    let shown = p["turn"] == turn["previous"] || p["turn"] == turn["nonce"];
    if p["kind"] != "delivery" || p.s("id").is_empty() || !shown || turn.has("decision") {
        return Ok(None);
    }
    let told = json!({"warned":{"turn":turn["nonce"],"at":0}});
    write_json(file, &p.clone().with(told))?;
    Ok(Some(p.s("id").to_owned()))
}
/// The projects a conversation works on: the one its folder belongs to, or
/// those bound to it.
pub(crate) fn places(
    state: &crate::config::State,
    folder: &Path,
    cwd: &Path,
) -> Result<Vec<(String, PathBuf)>> {
    let ids = match state.project_at(cwd)? {
        Some(id) => vec![id],
        None => {
            let scope = read_json(folder.join("scope.json"), V::Null)?;
            let ids = scope["writable"].strings().into_iter().take(6);
            ids.map(str::to_owned).collect()
        }
    };
    let path = |id: String| state.project_path(&id).ok().map(|path| (id, path));
    Ok(ids.into_iter().filter_map(path).collect())
}
/// Where the delivered work is, for a question about the code: the folder the
/// conversation reads does not hold it. Nothing before a first delivery. The
/// worktree of the last one, where the shell often still is, can be searched
/// and run. Through Git, each file is a command of its own.
pub(crate) fn delivered(
    state: &crate::config::State,
    folder: &Path,
    cwd: &Path,
    shell: &Path,
) -> Result<String> {
    let (mut folders, mut branches) = (vec![], vec![]);
    for (id, path) in places(state, folder, cwd)? {
        let Ok(branch) = git::integration(&id) else {
            continue;
        };
        let sha = git::rev(&path, &branch).unwrap_or_default();
        if sha.is_empty() || git::carried(&path, &sha, "HEAD").unwrap_or(true) {
            continue;
        }
        match git::holder(state, &path, &sha, shell) {
            Ok(Some(tree)) if tree == shell => folders.push("the folder your shell is in".into()),
            Ok(Some(tree)) => folders.push(tree.display().to_string()),
            _ => branches.push(branch),
        }
    }
    let mut lines = vec![];
    for (names, link, how) in [
        (folders, "in", "Read and run it there, and change nothing."),
        (branches, "on", "Read it with git show BRANCH:path."),
    ] {
        if !names.is_empty() {
            let names = names.join(", ");
            lines.push(format!(
                "Relais · Delivered work is {link} {names}, not in the project folder. {how}"
            ))
        }
    }
    Ok(lines.join("\n"))
}
/// Whether a ticket of this project waits for someone to take it up, other than
/// the ones this conversation is doing.
pub(crate) fn left(
    state: &crate::config::State,
    folder: &Path,
    session: &str,
    project: &str,
) -> Result<bool> {
    let c = crate::client::Client::connect(state.clone(), None)?;
    let page = c.list(json!({"project":project,"state":"active","limit":60}))?;
    Ok(page["tickets"].list().iter().any(|t| {
        !matches!(t.s("state"), "approval" | "landing")
            && !super::unfinished(folder, session, t.s("id"))
    }))
}
impl Conversation {
    /// Whether the reply to this message is still being written.
    pub(super) fn running(&self, turn: &V) -> bool {
        self.at_end && unended(&self.folder, &self.session, turn)
    }
    /// What dates from this message, or just before it, stands until the end
    /// of the reply. After that, fifteen minutes.
    pub(super) fn stands(&self, at: i64, turn: &V) -> bool {
        fresh(at) || turn.i("at") - at < 15 * 60_000 && self.running(turn)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_yes_is_for_what_it_names_and_for_nothing_else() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let dir = dir.path();
        let [a, b, c, d] = [
            "R-0000000001",
            "R-0000000002",
            "R-0000000003",
            "R-0000000009",
        ];
        let hear = |p: &V, text: &str| -> Result<String> {
            let shown = json!({"id":a,"turn":"t1","kind":"start","at":now()});
            write_json(beside(dir, "s", "decision"), &shown.with(p.clone()))?;
            let mut turn = intent::flags(text).with(json!({"previous":"t1","at":now()}));
            heard(dir, "s", &mut turn, text)?;
            Ok(if turn["decision"] == "approve" {
                "yes".into()
            } else if turn.has("counted") {
                format!("for {}", turn["counted"])
            } else if turn.has("other") {
                format!("names {}", turn.s("other"))
            } else if turn.b("nearly") {
                "waits".into()
            } else {
                "nothing".into()
            })
        };
        let three = json!({"jobs":3,"batch":[json!({"id":a}),json!({"id":b}),json!({"id":c})]});
        let two = json!({"jobs":2,"batch":[json!({"id":a}),json!({"id":b})]});
        let steps = json!({"jobs":2});
        let retire = json!({"kind":"retire"});
        let commit = json!({"kind":"delivery","localCommit":true});
        let share = |verb: &str| json!({"id":"key","kind":"share","verb":verb});
        let (publish, withdraw) = (share("publish"), share("retire"));
        for (p, text, expected) in [
            (&three, "Oui", "yes"),
            (&three, "Oui pour les trois", "yes"),
            (&three, &format!("Oui, lance {a}, {b} et {c}"), "yes"),
            (&three, &format!("Yes, start {a}, {b} and {c}"), "yes"),
            (&three, &format!("Oui, lance {a}"), "for 1"),
            (&three, &format!("Oui, lance {a} et {b}"), "for 2"),
            (&three, "Oui, lance ce ticket", "for 1"),
            (
                &three,
                &format!("Oui, lance {a}, {b}, {c} et {d}"),
                &format!("names {d}"),
            ),
            (&two, &format!("Yes, start {a} and {b}"), "yes"),
            // They go side by side.
            (&two, &format!("Oui, lance {a} puis {b}"), "nothing"),
            (&two, &format!("start {a} then {b}"), "nothing"),
            // The steps that are left of one ticket.
            (&steps, "Oui, lance ce ticket", "yes"),
            (&steps, &format!("Oui, lance {a}"), "yes"),
            (&steps, "Oui, lance les deux", "yes"),
            (&steps, "Lance les trois", "for 3"),
            (&retire, &format!("Oui, retire {a}"), "yes"),
            (&retire, &format!("Oui, retire {b}"), &format!("names {b}")),
            (&retire, "Oui, annule le retrait", "nothing"),
            (&retire, "Retire le partage", "nothing"),
            (&commit, &format!("Merge {a}"), "yes"),
            (&commit, &format!("Oui pour {a}"), "yes"),
            (&commit, &format!("Merge {b}"), &format!("names {b}")),
            (&commit, "Ok...", "waits"),
            (&commit, "Ok…", "waits"),
            (&commit, "Fusionné, merci", "nothing"),
            (&retire, "Retiré, merci", "nothing"),
            (&retire, "This one is fine", "waits"),
            (&publish, "Oui, publie le contrat", "yes"),
            (&publish, "Yes, publish the contract", "yes"),
            (&publish, "Share it", "yes"),
            (&publish, "Publie la PR", "nothing"),
            (&publish, "Publié !", "nothing"),
            (&publish, "Annule le partage", "nothing"),
            (&withdraw, "Oui, retire le partage", "yes"),
            (&withdraw, "Yes, withdraw it", "yes"),
            (&withdraw, "Partage-la", "nothing"),
            (&withdraw, "Oui, partage", "nothing"),
        ] {
            assert_eq!(hear(p, text)?, expected, "{text}");
        }
        Ok(())
    }
    #[test]
    fn nobody_says_yes_to_what_they_could_not_read_yet() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let dir = dir.path();
        let at = now();
        let shows = |kind: &str| {
            let p = json!({"id":"R-0000000001","turn":"t1","kind":kind,"at":at});
            write_json(beside(dir, "s", "decision"), &p)
        };
        let ends = |end: V| write_json(ended(dir, "s"), &end);
        let yes = json!({"decision":"approve","previous":"t1"});
        let reviewed = yes.clone().with(json!({"reviewed":true}));
        let publish = json!({"decision":"publish","previous":"t1"});
        // Claude Code held the message typed then, until the end of the reply.
        let hasty = |turn: &V, typed: i64| hasty(dir, "s", turn, |end| (1..end).contains(&typed));
        let (before, during, over) = (at - 5000, at + 5000, at + 9000);
        for kind in ["start", "retire", "share", "delivery"] {
            shows(kind)?;
            // The end of the reply before it.
            ends(json!({"turn":"t0","at":at}))?;
            assert!(hasty(&yes, 0), "{kind}");
            ends(json!({"turn":"t1","at":over,"whole":over}))?;
            assert!(!hasty(&yes, 0) && hasty(&yes, during), "{kind}");
        }
        // Who says that they reviewed the commit has read it, once it was there.
        for kind in ["delivery", "human-review"] {
            shows(kind)?;
            assert!(
                !hasty(&reviewed, during) && hasty(&reviewed, before),
                "{kind}"
            );
        }
        // "Publish" is a yes to what leaves this machine.
        shows("delivery")?;
        assert!(!hasty(&publish, during));
        let p = json!({"id":"R-0000000001","turn":"t1","kind":"delivery","remote":true,"at":at});
        write_json(beside(dir, "s", "decision"), &p)?;
        assert!(!hasty(&publish, 0) && hasty(&publish, during));
        shows("question")?;
        assert!(!hasty(&yes, during));
        Ok(())
    }
    #[test]
    fn a_reply_can_leave_something_for_after_the_approval() {
        for said in [
            "Nothing is pushed yet. The push comes after your approval.",
            "Once you approve, I’ll import the old data.",
            "Le push viendra après ton accord.",
            "Dès que tu valides, je relance l’import.",
            "Once you approve this commit, I’ll restart the server.",
            "Once you approve, Relais integrates it and I restart the server.",
            "Une fois validé, Relais l’intègre et je lance `bin/reload`.",
            "Once you approve, Relais integrates it and I go ahead with the release.",
            "Once you approve, Relais integrates the commit. I will then restart the server.",
            // What the instruction of a ticket asks for.
            "The header is fixed.\n\nAfter approval: push to origin.",
            "L’en-tête est corrigé.\n\n**Après accord :** vider le cache.",
            "C’est corrigé.\n\nAprès approbation :\n- vider le cache\n- prévenir Marc",
            "Fixed.\n\n**After approval:**\n\n1. Clear the cache.\n2. Tell Marc.",
            "Fixed.\n\n## After approval\n\nRestart the server.",
            "Fixed.\n\nAfter approval:\n- Relais integrates the commit\n- I push it",
            // It may name the commit, or what follows its integration.
            "After approval: restart the server once the commit is integrated.",
            "After approval: send Marc the commit link.",
            "After approval: tag the commit v1.4.2.",
            "After approval: update the landing page copy in the CMS.",
            "Après approbation : relancer le serveur une fois le commit intégré.",
            "Après approbation : je pousse.",
            "The header is fixed, and I’ll push it once you approve.",
            "I’ll restart the server after your approval, nothing else.",
            "Des que tu valides, je préviens Marc.",
            // Other ways to name their approval.
            "Fixed. After your OK I’ll push.",
            "Corrigé. Après ton ok, je pousse.",
            "Fixed. Once you say yes, I’ll push it to origin.",
            "Corrigé. Si tu valides, je pousse.",
            "Fixed. Approve it and I’ll restart the server.",
            "Corrigé. Valide-le et je pousse.",
            "Fixed. The push waits for your approval.",
            "Corrigé. Le push attend ton accord.",
            // Sentences in a list, and an answer to someone else.
            "Fixed.\n\nAfter approval:\n1. Relais integrates it.\n2. I push to origin.",
            "Fixed.\n\nAfter approval: reply to Marc.",
            "Corrigé.\n\nAprès approbation : réponds à Marc sur l’issue.",
        ] {
            assert!(leaves(said), "{said}")
        }
        for said in [
            "Once you approve, Relais integrates it.",
            "Once you approve this commit, Relais integrates it.",
            "Relais commits it after your approval.",
            "Members are charged once the loan ends.",
            "Une fois validé, Relais l’intègre.",
            "The header is fixed.\n\nAfter approval: nothing.",
            "L’en-tête est corrigé. Après accord : rien de plus.",
            "Once you approve, Relais integrates it. I kept the old name.",
            "After approval:\n- nothing",
            "After approval: Relais integrates the commit, nothing else.",
            "Once you approve, Relais integrates it and nothing is pushed.",
            "The commit stays local until you approve.",
            "I’ll wait until you approve.",
            "It will be integrated once you approve.",
            "Il sera intégré dès que tu valides.",
            "Je l’intègre après ton accord.",
            "Après accord : intégration locale, rien de plus.",
            "Tell me when you approve.",
            "I’ll bring you the full diff, the commit and where it would land, and nothing gets delivered until you approve.",
            "The header is fixed, and Relais integrates it once you approve.",
            "The header is fixed, and once you approve, Relais integrates it.",
            "It stays here until you approve or correct it.",
            "Je l’intègre après ton accord, sans rien pousser.",
            "La purge des approbations supprime maintenant les demandes de plus de 7 jours.",
            "Nothing is integrated until you approve.",
            "Approve it and Relais integrates it.",
            "Après ton ok, Relais l’intègre.",
            "Once you say yes, it is integrated.",
            "Once you have read it, reply “yes”.",
        ] {
            assert!(!leaves(said), "{said}")
        }
    }
    #[test]
    fn a_reply_that_proposes_or_asks_can_be_accepted() {
        for said in [
            "Shall I fix it?",
            "The total ignores the discount. I can fix it in cart.js.",
            "I'd round up instead. Say so and I do it.",
            "Je peux corriger l’arrondi.",
            "Je propose deux options.\n\nDis-moi laquelle.",
            "Let me know if you want me to fix it.",
        ] {
            assert!(offers(said), "{said}")
        }
        for said in [
            "",
            "Done.",
            "The total is 42.",
            "Le total vaut 42.",
            "`I can`",
            "R-0123456789 is open. Let me know if you need anything else.",
            "As far as I can tell, the total is right.",
            "I can confirm the total is right.",
            "C’est fait. Dis-moi si tu as besoin d’autre chose.",
        ] {
            assert!(!offers(said), "{said}")
        }
    }
    #[test]
    fn a_proposal_keeps_the_options_and_what_is_asked() {
        for (one, two) in [("1.", "2."), ("1)", "2)"), ("A.", "B."), ("-", "-")] {
            let options = format!("{one} A toggle. It stays.\n{two} A dropdown");
            let said = format!("Two ways. Both work:\n\n{options}\n\nIt is late. Which one?");
            assert_eq!(proposal(&said), format!("{options}\nWhich one?"))
        }
    }
    #[test]
    fn the_last_line_of_a_reply_can_name_its_commit() {
        for (last, title) in [
            ("Commit: fix the total", "fix the total"),
            ("**Commit:** `fix: round the total`", "fix: round the total"),
            ("**Commit: fix the total.**", "fix the total"),
            ("**Commit: fix the total**.", "fix the total"),
            ("- Commit : corrige le total.", "corrige le total"),
            ("Titre du commit : « corrige le total »", "corrige le total"),
            ("Commit: fix `null` in `total`", "fix `null` in `total`"),
            ("Commit: <fix the total>", "fix the total"),
            ("*Commit: fix the total*", "fix the total"),
            ("_Commit: fix the total_", "fix the total"),
            ("- *Commit:* fix the glob src/*", "fix the glob src/*"),
            ("Commit: **fix: round** (cart)", "fix: round (cart)"),
            (
                "Commit: fix: match src/** in globs",
                "fix: match src/** in globs",
            ),
            ("Commit: escape <Header>", "escape <Header>"),
            ("Commit: no longer round twice", "no longer round twice"),
            (
                "Commit: no change to an empty cart",
                "no change to an empty cart",
            ),
            ("Commit\u{a0}: corrige le total", "corrige le total"),
            ("Commit\u{202f}:\u{a0}corrige le total", "corrige le total"),
            ("`Commit: fix the total`", "fix the total"),
            ("“Commit: fix the total.”", "fix the total"),
            ("`Commit:` `fix: round the total`", "fix: round the total"),
            (
                "`Commit: fix `null` in the total`",
                "fix `null` in the total",
            ),
            (
                "Commit：修复购物车的总价计算错误",
                "修复购物车的总价计算错误",
            ),
            (
                "Commit: same total on both pages",
                "same total on both pages",
            ),
            ("Commit: after a refund, show it", "after a refund, show it"),
        ] {
            let reply = format!("The total is right.\n\n{last}\n");
            let title = Some(title.to_owned());
            let rest = "The total is right.".to_owned();
            assert_eq!(signed(&reply), (rest, title), "{last}");
        }
        // Only what they asked for after the commit may follow it.
        assert_eq!(
            signed("Rounded.\n\nCommit: fix: round the total\n\n**After approval:** push it."),
            (
                "Rounded.\n\n**After approval:** push it.".into(),
                Some("fix: round the total".into())
            )
        );
        for reply in [
            "Commit: 1fd43f6a on main",
            "Commit: `1fd43f6a12` on `relais/shop/integration`",
            "Commit: <title>",
            "The commit: it is on main",
            "Commit: fix the total\nIt is on main.",
            "Commit: do you want one commit or two?",
            "Commit : pas encore, j’attends ta réponse.",
            "Commit: none yet, two tests still fail.",
            "Commit: pending your answer",
            "Commit : en attente de ta réponse.",
            "Commit: once the checks pass",
            "Commit: same title as before",
            "Commit: unchanged",
            "Commit: no change needed",
            "Commit: (no commit)",
            "Commit : aucune modification",
            "Commit: same commit as before",
            "Commit : inchangé",
            "The buttons:\n- Send: blue\n- Commit: greyed out until a message is typed",
        ] {
            assert_eq!(signed(reply), (reply.to_owned(), None));
        }
    }
    #[test]
    fn the_first_words_of_a_reply_say_what_changed() {
        let gist = |said| gist(said).unwrap_or_default();
        assert_eq!(
            gist("## Done\n\nThe loans list shows the name of each member. Tests pass."),
            "The loans list shows the name of each member"
        );
        assert_eq!(
            gist("No, that is a bug. It says Member."),
            "No, that is a bug. It says Member"
        );
        assert_eq!(
            gist("| File | What changed |\n| - | - |\n\n## Summary of the changes\n\nThe total is rounded once."),
            "The total is rounded once"
        );
        assert_eq!(
            gist("Here’s what I changed:\n\n1. The total is rounded once.\n2. A test."),
            "The total is rounded once"
        );
        assert_eq!(
            gist("Voici ce que j’ai changé :\n\n- **Le total** est arrondi une fois."),
            "Le total est arrondi une fois"
        );
        for said in [
            "Done.",
            "I made two changes:\n1. round once\n2. test it",
            "C’est corrigé.\n\n`Commit: total`",
            "C’est corrigé.",
            "## Résumé des changements",
            "Fixed: 3 of 4.",
        ] {
            assert_eq!(gist(said), "", "{said}")
        }
        assert_eq!(
            gist("All of it is in ticket R-0123456789, in its worktree."),
            ""
        );
        let long = gist(&"The total of each line is rounded ".repeat(9));
        assert!(long.ends_with('…') && long.chars().count() <= 100, "{long}");
    }
}
