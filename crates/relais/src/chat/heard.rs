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
pub(super) fn starts(turn: &V) -> bool {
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
    if p["kind"] != "delivery"
        || p.s("id").is_empty()
        || p["turn"] != turn["previous"]
        || turn.has("decision")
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
}
