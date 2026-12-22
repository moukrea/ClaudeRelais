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
/// Completes a message with what it answers, and names the kind of decision
/// shown just before it, if any.
pub(crate) fn heard(folder: &Path, session: &str, turn: &mut V) -> Result<String> {
    let before = |v: &V| turn["previous"].is_string() && v["turn"] == turn["previous"];
    let p = read_json(beside(folder, session, "decision"), V::Null)?;
    let shown = before(&p) && !p.s("id").is_empty();
    let end = read_json(ended(folder, session), V::Null)?;
    let offered = before(&end) && end.b("offers");
    let kind = if shown { p.s("kind") } else { "" }.to_owned();
    let yes = if turn.b("go") {
        json!({"decision":"approve"})
    } else {
        turn["more"].clone()
    };
    let approves = decision_fresh(&p) && settles(&p, &turn.clone().with(yes));
    intent::place(turn, &kind, approves, offered);
    if offered {
        turn["offered"] = json!(true)
    }
    Ok(kind)
}
/// Claude Code opened a turn by itself: the reply to the person is over, even
/// when they cut it short.
pub(crate) fn woken(folder: &Path, session: &str, nonce: &V) -> Result<()> {
    let path = ended(folder, session);
    let end = read_json(&path, json!({}))?;
    if end["woken"] == *nonce {
        return Ok(());
    }
    write_json(path, &end.with(json!({"woken":nonce})))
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
/// Whether a reply leaves something for after the approval, past the
/// integration itself, which Relais does.
pub(super) fn leaves(said: &str) -> bool {
    let text = re!(r"(?s)```.*?(?:```|$)|`[^`\n]*`").replace_all(said, "x");
    let ours = |part: &str| re!(r"(?i)integrat|int[èe]gr|commit|merge|fusionn|land").is_match(part);
    let theirs = |part: &str| !ours(part) && re!(r"(?i)\b(?:I|we|je|on)\b|\bj['’]").is_match(part);
    let all = text
        .split(['.', '!', '?', '\n', ';'])
        .filter(|s| !s.trim().is_empty())
        .collect::<Vec<_>>();
    all.iter().enumerate().any(|(n, s)| {
        // "Once you approve this commit" names it, and says nothing of what follows.
        intent::tied(s).is_some_and(|rest| {
            // "After approval: nothing."
            !re!(r"(?i)^[\s,:–—*-]*(?:(?:nothing|none|rien|aucune?|n/a)\b.*)?$").is_match(&rest)
                && (intent::past_commit(&rest)
                    || !ours(&rest)
                    // "Relais integrates it, and I restart the server."
                    || re!(r"(?i)[,:()]|\b(?:and|then|et|puis)\b").split(&rest).any(theirs)
                    // "I will then restart it", in the next sentence.
                    || all.get(n + 1).is_some_and(|next| {
                        theirs(next)
                            && re!(r"(?i)\b(?:then|next|afterwards?|ensuite|puis|apr[èe]s)\b")
                                .is_match(next)
                    }))
        })
    })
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
    if p["kind"] != "delivery"
        || p.s("id").is_empty()
        || p["turn"] != turn["previous"]
        || turn.has("decision")
        || !turn.b("changes")
    {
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
/// conversation reads does not hold it. Nothing before a first delivery.
pub(crate) fn delivered(state: &crate::config::State, folder: &Path, cwd: &Path) -> Result<String> {
    let mut branches = vec![];
    for (id, path) in places(state, folder, cwd)? {
        let Ok(branch) = git::integration(&id) else {
            continue;
        };
        let sha = git::rev(&path, &branch).unwrap_or_default();
        if !sha.is_empty() && !git::carried(&path, &sha, "HEAD").unwrap_or(true) {
            branches.push(branch)
        }
    }
    if branches.is_empty() {
        return Ok(String::new());
    }
    Ok(format!(
        "Relais · Delivered work is on {}, not in the project folder. Read it with git show BRANCH:path.",
        branches.join(", ")
    ))
}
impl Conversation {
    /// Whether the reply to this message is still being written. Only the end
    /// that Claude Code reports tells.
    pub(super) fn running(&self, turn: &V) -> bool {
        self.at_end
            && read_json(ended(&self.folder, &self.session), V::Null)
                .is_ok_and(|end| end["turn"] != turn["nonce"] && end["woken"] != turn["nonce"])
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
}
