//! What the person's last message answers. Their words are weighed as they
//! arrive, against the decision or the reply just before.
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
    let approves = decision_fresh(&p) && settles(&p, &turn.clone().with(turn["more"].clone()));
    intent::place(turn, &kind, approves, offered);
    Ok(kind)
}
/// Whether a reply proposes something a plain yes can accept.
pub(super) fn offers(said: &str) -> bool {
    let text = re!(r"(?s)```.*?(?:```|$)|`[^`\n]*`").replace_all(said, "x");
    asks(said)
        || re!(r"(?i)\b(?:I (?:can|could|would|suggest|recommend|propose|plan to)|I['’]d|let me know|say so|tell me|want me to|would you like|shall I|should I|options? \d|je (?:peux|pourrais|propose|sugg[èe]re|recommande|conseille)|dis[- ]le|dis[- ]moi|veux-tu|souhaites-tu|tu veux que|on (?:peut|pourrait)|il faudrait)\b").is_match(&text)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_reply_that_proposes_or_asks_can_be_accepted() {
        for said in [
            "Shall I fix it?",
            "The total ignores the discount. I can fix it in cart.js.",
            "I'd round up instead. Say so and I do it.",
            "Je peux corriger l’arrondi.",
            "Je propose deux options.\n\nDis-moi laquelle.",
        ] {
            assert!(offers(said), "{said}")
        }
        for said in [
            "",
            "Done.",
            "The total is 42.",
            "Le total vaut 42.",
            "`I can`",
        ] {
            assert!(!offers(said), "{said}")
        }
    }
}
