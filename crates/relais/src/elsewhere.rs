//! What the agent of a ticket says that another project has to do. Once its work
//! is delivered, that becomes a proposed ticket there, or a note on the one that
//! already deals with it and that no session has begun. No model reads it, and
//! nothing starts before a person asks for it.
use crate::{
    agent, backlog,
    client::Client,
    commands::tickets::{alike, words},
    common::*,
    forge,
};
use std::collections::BTreeMap;

/// The characters of a point that are handed over.
const ROOM: usize = 1000;
/// The projects a session is told about.
const NAMED: usize = 40;

/// A text cut between two words, which says so.
fn short(text: &str, max: usize) -> String {
    if units(text) <= max {
        return text.to_owned();
    }
    let kept = excerpt(text, max - 1);
    let kept = kept.rsplit_once(' ').map_or(kept, |(start, _)| start);
    format!("{kept}…")
}
/// A line such as `→ website: what to change`, or `→ R-…: …` for a ticket there: whom
/// it is for, and what there is to do, if anything.
fn arrow(line: &str) -> Option<(String, Option<String>)> {
    let m = re!(r"^\s*(?:[-*+•]\s+)?[*_`]*(?:→|->|=>)\s*[*_`]*([A-Za-z0-9][A-Za-z0-9._-]*)[*_`]*(?:\s*\([^()]*\))?\s*:[*_`]*\s*(\S.*)$")
        .captures(line)?;
    let text = one_line(&m[2], usize::MAX);
    // Some say it of a project that has nothing to do.
    let nothing = re!(
        r"(?i)^(?:nothing(?: to (?:do|change))?|none|n/a|no changes?(?: (?:is |are )?(?:needed|required|necessary))?|rien(?: à (?:faire|changer|modifier|signaler))?|(?:aucun|pas de) changements?(?: (?:nécessaires?|requis|à faire))?)[ .!]*$"
    );
    let asks = !nothing.is_match(&text);
    Some((m[1].to_owned(), asks.then(|| short(&text, ROOM))))
}
fn point(line: &str) -> Option<(String, String)> {
    let (to, text) = arrow(line)?;
    Some((to, text?))
}
/// What a message says of those that are `known`, one line for each point with those
/// that are indented under it, and the rest of it.
fn parts(said: &str, known: impl Fn(&str) -> bool) -> (Vec<String>, String) {
    let (mut own, mut rest) = (Vec::<String>::new(), vec![]);
    let mut under = None;
    for line in said.lines() {
        let deep = line.len() - line.trim_start().len();
        let goes_on = !line.trim().is_empty() && under.is_some_and(|at| deep > at);
        if let Some((_, text)) = arrow(line).filter(|(to, _)| known(to)) {
            own.push(line.trim().to_owned());
            under = text.map(|_| deep)
        } else if let Some(last) = own.last_mut().filter(|_| goes_on) {
            last.push(' ');
            last.push_str(line.trim())
        } else {
            rest.push(line);
            under = None
        }
    }
    (own, rest.join("\n"))
}
fn points(said: &str) -> Vec<(String, String)> {
    let mut all = vec![];
    for point in parts(said, |_| true)
        .0
        .iter()
        .filter_map(|line| point(line))
    {
        if !all.contains(&point) {
            all.push(point)
        }
    }
    all
}
/// Whether a word names a ticket, or another project of this account than the one of
/// this ticket. Any word may, as long as the store does not say who they are.
fn named(me: Option<&V>, t: &V, to: &str) -> bool {
    let other = |p: &V| p["id"] != t["project"] && is(p, to);
    me.is_none_or(|me| ticket_id(to).is_ok() || me["projects"].list().iter().any(other))
}
/// What a ticket says, without what is for other projects: those who go on with the
/// work have nothing to do with it, and would say it again. In a conversation, the
/// person has read it, and nothing of it is handed over.
pub(crate) fn without(c: &Client, t: &V, said: &str) -> String {
    if t["route"] == "here" || points(said).is_empty() {
        return said.trim_end().to_owned();
    }
    let me = c.me().ok();
    let rest = parts(said, |to| named(me.as_ref(), t, to)).1;
    rest.trim_end().to_owned()
}
/// The same for the message that a ticket holds.
pub(crate) fn clear(c: &Client, t: &mut V) {
    let said = t["evidence"].s("summary");
    let rest = without(c, t, said);
    if rest != said {
        t["evidence"]["summary"] = json!(rest)
    }
}
/// The last message of a session, with what the one before it had said to other
/// projects. Told to mend something, a session seldom says all that again, and only its
/// last message is kept. What it now says of a project stands, even that there is
/// nothing to do there.
pub(crate) fn kept(c: &Client, t: &V, before: &str, now: &str) -> String {
    let mut left = points(before);
    if left.is_empty() {
        return now.to_owned();
    }
    let me = patiently(c, || c.me()).ok();
    // A project goes by its ID or by its name.
    let one = |to: &str| {
        let all = me.as_ref().map_or(&[][..], |me| me["projects"].list());
        let id = all.iter().find(|p| is(p, to)).map(|p| p.s("id"));
        id.unwrap_or(to).to_lowercase()
    };
    let said = now.lines().filter_map(arrow).map(|(to, _)| one(&to));
    let said = said.collect::<Vec<_>>();
    left.retain(|(to, _)| named(me.as_ref(), t, to) && !said.contains(&one(to)));
    if left.is_empty() {
        return now.to_owned();
    }
    let lines = left.iter().map(|(to, text)| format!("→ {to}: {text}"));
    let lines = lines.collect::<Vec<_>>().join("\n");
    format!("{}\n\n{lines}", now.trim_end())
}
/// A last message made to fit. What it says to other projects stands at its end,
/// where a cut would take it first.
pub(crate) fn fitted(
    said: &str,
    max: usize,
    fit: impl Fn(&str, usize) -> Result<String>,
) -> Result<String> {
    let (own, mut rest) = parts(said, |_| true);
    if units(said.trim()) <= max || own.is_empty() || rest.trim().is_empty() {
        return fit(said, max);
    }
    let mut kept = String::new();
    for line in own {
        let line = short(&one_line(&line, usize::MAX), ROOM);
        let list = if units(&kept) + units(&line) < max / 2 {
            &mut kept
        } else {
            &mut rest
        };
        list.push('\n');
        list.push_str(&line)
    }
    let rest = fit(&rest, max - units(&kept) - 1)?;
    Ok(format!("{rest}\n{kept}"))
}
/// The projects this account works on that share a workspace with this one: what
/// is said there stays among the people of both.
fn around<'a>(me: &'a V, from: &str) -> Vec<&'a V> {
    let all = me["projects"].list();
    let Some(own) = all.iter().find(|p| p["id"] == from) else {
        return vec![];
    };
    let spaces = own["spaces"].strings();
    let shares = |p: &V| p["spaces"].strings().iter().any(|s| spaces.contains(s));
    all.iter()
        .filter(|p| p["id"] != from && p["role"] != "reader" && shares(p))
        .collect()
}
/// Whether a line names this project.
fn is(p: &V, to: &str) -> bool {
    [p.s("id"), p.s("name")]
        .iter()
        .any(|name| name.eq_ignore_ascii_case(to))
}
/// The findings that are for other projects, each on one line, and those of the ticket
/// itself. What can be handed over to nobody stays among these.
pub(crate) fn sorted(c: &Client, t: &V, findings: Vec<String>) -> (Vec<String>, Vec<String>) {
    let flat = |s: &String| one_line(s, usize::MAX);
    if findings.iter().all(|s| arrow(&flat(s)).is_none()) {
        return (vec![], findings);
    }
    let me = patiently(c, || c.me()).unwrap_or_default();
    let there = around(&me, t.s("project"));
    let known = |to: &str| ticket_id(to).is_ok() || there.iter().any(|p| is(p, to));
    let (own, rest): (Vec<_>, Vec<_>) = findings
        .into_iter()
        .partition(|s| arrow(&flat(s)).is_some_and(|(to, _)| known(&to)));
    (own.iter().map(flat).collect(), rest)
}
/// What a session that has closed once is told of what it said then to other projects.
pub(crate) fn stands(said: &str) -> &'static str {
    if points(said).is_empty() {
        return "";
    }
    " What you told another project still stands, unless you now write `→ PROJECT: nothing to change`."
}
/// What a session is told of the other projects of this device. Nothing where
/// there is none, nor in a conversation, where the person is there to say. A short
/// fix on the guided path reports no finding.
pub(crate) fn asks(c: &Client, t: &V, plain: bool) -> String {
    let (links, from) = (c.links().unwrap_or_default(), t.s("project"));
    let silent = t["route"] == "here" || !plain && t["route"] == "express";
    if silent || !links.keys().any(|id| id != from) {
        return String::new();
    }
    // The work does not wait for a store that is out of reach.
    let me = c.me().unwrap_or_default();
    let mut names = around(&me, from)
        .into_iter()
        .map(|p| p.s("id"))
        .filter(|id| links.contains_key(*id))
        .collect::<Vec<_>>();
    if names.is_empty() {
        return String::new();
    }
    if names.len() > NAMED {
        names.truncate(NAMED);
        names.push("…")
    }
    let names = names.join(", ");
    let report = t["proof"] == "report";
    if !plain && !report {
        return format!(" Begin a finding that another project must act on with `→ PROJECT: `, or with `→ R-…: ` for a ticket you know there. Projects: {names}.");
    }
    let (end, once) = if report {
        ("end your report", "")
    } else {
        ("end that message", " once this is delivered")
    };
    format!("\nIf another project must change too, {end} with one line for each point: `→ PROJECT: what to change, where and why`, or `→ R-…: …` for a ticket you know there. Relais hands it over{once}. Projects: {names}.")
}
/// Whether this text holds these words, however they are spaced.
fn holds(text: &str, words: &str) -> bool {
    let flat = |s: &str| s.split_whitespace().collect::<Vec<_>>().join(" ");
    flat(text).contains(&flat(words))
}
/// The first sentence of a point, for the lists that show one line of it.
fn title(text: &str) -> String {
    let first = re!(r"[.!?;](?:\s|$)")
        .find_iter(text)
        .map(|m| &text[..m.start()])
        .find(|s| units(s) >= 20)
        .unwrap_or(text.trim_end_matches(['.', '!', ';']));
    short(first, 120)
}
/// Whether an open ticket already deals with a point: a title close to its first
/// sentence, or whose words are nearly all in it.
fn deals(t: &V, text: &str) -> bool {
    let own = words(t.s("title"));
    let found = own.intersection(&words(text)).count();
    units(text) >= 20 && holds(t.s("criteria"), text)
        || alike(&own, &words(&title(text)))
        || found >= 4 && 10 * found >= 8 * own.len()
}
/// Whether a session is still to read what a ticket is told: no one has begun it, or
/// it waits for an answer. Told later, work that goes on or is done would be taken up
/// again, and nobody has asked for that.
fn hears(t: &V) -> bool {
    matches!(t.s("state"), "open" | "waiting")
}
/// What the store said, or nothing when it refused: another person may hold that
/// ticket. Only a store out of reach is asked again.
fn settled<T>(answer: Result<T>) -> Result<Option<T>> {
    match answer {
        Err(e) if agent::away(&e) => Err(e),
        answer => Ok(answer.ok()),
    }
}
/// Asks for a while, when the store is out of reach.
fn patiently<T>(c: &Client, ask: impl Fn() -> Result<T>) -> Result<T> {
    let mut waits = [2, 10, 30].into_iter();
    loop {
        let e = match ask() {
            Err(e) if !c.local() && agent::away(&e) => e,
            answer => return answer,
        };
        let Some(wait) = waits.next() else {
            return Err(e);
        };
        std::thread::sleep(forge::pace() * wait / 15)
    }
}
/// Adds a text to a ticket that takes it, unless it is there, and gives this ticket
/// back. Nothing for one that does not say it and hears nothing more.
fn note(c: &Client, id: &str, text: &str, by: &str, takes: fn(&V) -> bool) -> Result<Option<V>> {
    let mut tries = 0;
    loop {
        let mut all = c.get(id)?;
        let noted = |e: &V| e["action"] == "note" && holds(e.s("detail"), text);
        let t = &all["ticket"];
        if holds(t.s("criteria"), text) || all["events"].list().iter().any(noted) {
            return Ok(Some(all["ticket"].take()));
        }
        if !takes(t) {
            return Ok(None);
        }
        match c.change(t, "note", json!({"text":format!("{text}{by}")})) {
            // It has just changed.
            Err(e) if status(&e) == 409 && tries < 3 => tries += 1,
            done => return done.map(Some),
        }
    }
}
/// Hands each point over: where they went, and what could go nowhere. Done again
/// after a lost answer, it repeats nothing.
fn pass(c: &Client, t: &V, points: &[(String, String)]) -> Result<(Vec<String>, Vec<String>)> {
    if points.is_empty() {
        return Ok(Default::default());
    }
    let (id, from) = (t.s("id"), t.s("project"));
    let me = c.me()?;
    let there = around(&me, from);
    let by = format!(
        "\n\n{}{id} ({from}). {}",
        l("Reported in ", "Signalé dans "),
        l("Nobody has reviewed it.", "Personne ne l’a relu.")
    );
    // Whether that ticket, which is not closed, deals with it from now on.
    let told = |id: &str, text: &str| -> Result<bool> {
        let t = settled(note(c, id, text, &by, hears))?.flatten();
        Ok(t.is_some_and(|t| !closed(&t)))
    };
    let add = |list: &mut Vec<String>, text: String| {
        if !list.contains(&text) {
            list.push(text)
        }
    };
    let (mut done, mut lost) = (vec![], vec![]);
    let went = |t: &V, what: &str| format!("{} ({}), {what}", t.s("id"), t.s("project"));
    let (noted, proposed) = (l("noted", "noté"), l("proposed", "proposé"));
    // The points of one project make one ticket. Each goes with the ticket that it
    // names, when that one could not take it.
    let mut left = BTreeMap::<&str, Vec<(&str, Option<String>)>>::new();
    for (to, text) in points {
        let named = ticket_id(to).ok();
        let mut project = to.to_owned();
        if let Some(other) = &named {
            let other = settled(c.ticket(other))?.unwrap_or_default();
            project = other.s("project").to_owned();
            if there.iter().any(|p| p["id"] == project.as_str()) && told(other.s("id"), text)? {
                add(&mut done, went(&other, noted));
                continue;
            }
        }
        if let Some(p) = there.iter().find(|p| is(p, &project)) {
            left.entry(p.s("id")).or_default().push((text, named))
        } else if named.is_some() || me["projects"].list().iter().any(|p| is(p, &project)) {
            add(&mut lost, to.to_owned())
        }
        // An arrow before any other word says nothing to a project.
    }
    let origin = format!("agent-{id}");
    for (project, texts) in left {
        let past = c.list(json!({"project":project,"q":id,"limit":100}))?;
        let past = past["tickets"].list().iter();
        let past = past.filter(|o| o["origin"] == origin).collect::<Vec<_>>();
        let all = backlog::open(c, &json!(project))?;
        let (mut first, mut new) = (None, vec![]);
        for (text, named) in texts {
            // Whatever has become of it since.
            if let Some(o) = past.iter().find(|o| holds(o.s("criteria"), text)) {
                add(&mut done, went(o, proposed));
                continue;
            }
            // Whoever reads it knows of the ticket that could not take it.
            let see = |id: &str| format!("{text} ({}{id})", l("see ", "voir "));
            let named = named.as_deref();
            let mut full = named.map_or_else(|| text.to_owned(), see);
            let same = all.iter().filter(|o| match named {
                Some(id) => o["id"] != id && (deals(o, text) || holds(o.s("criteria"), &full)),
                None => deals(o, text),
            });
            if let Some(o) = same.min_by_key(|o| !hears(o)) {
                if told(o.s("id"), &full)? {
                    add(&mut done, went(o, noted));
                    continue;
                }
                if named.is_none() {
                    full = see(o.s("id"))
                }
            }
            first = first.or(Some(text));
            new.push(full)
        }
        let Some(first) = first else { continue };
        let (title, wants) = if new.len() == 1 {
            (title(first), new.remove(0))
        } else {
            let title = format!("{} (+{})", title(first), new.len() - 1);
            (title, format!("- {}", new.join("\n- ")))
        };
        let body = json!({"project":project,"title":title,"criteria":format!("{wants}{by}"),"proof":"command","origin":origin});
        match settled(c.create(body))? {
            Some(o) => add(&mut done, went(&o, proposed)),
            None => add(&mut lost, project.to_owned()),
        }
    }
    Ok((done, lost))
}
/// Hands over what the last message of a ticket says to other projects, and says
/// what has become of it.
pub(crate) fn hand_over(c: &Client, t: &V, said: impl Fn() -> Result<String>) -> Option<String> {
    if t["route"] == "here" {
        return None;
    }
    let passed = patiently(c, || pass(c, t, &points(&said()?)));
    let refused = |e: &anyhow::Error| {
        let text = l(
            "What it says to other projects stays in its message",
            "Ce qu’il dit à d’autres projets reste dans son message",
        );
        tell(&format!("{text} · {}", local_error(&e.to_string())))
    };
    let (done, lost) = passed.inspect_err(refused).ok()?;
    let mut text = vec![];
    if !done.is_empty() {
        let to = l(
            "Handed over to other projects: ",
            "Remis à d’autres projets : ",
        );
        text.push(format!("{to}{}.", done.join(" · ")))
    }
    if !lost.is_empty() {
        let to = l("Left in its message: ", "Resté dans son message : ");
        text.push(format!("{to}{}.", lost.join(", ")))
    }
    (!text.is_empty()).then(|| text.join(" "))
}
/// Says it to whoever runs this command, or in the log of its job.
fn tell(text: &str) {
    let _ = writeln!(io::stderr(), "Relais · {text}");
}
/// The same once this device has delivered the ticket, or given its report. The
/// ticket then holds a note of it, and comes back as it is now.
pub(crate) fn on_change(c: &Client, t: &V, action: &str) -> Option<V> {
    let report = t["proof"] == "report";
    let ends = if report {
        action == "submit"
    } else {
        matches!(action, "land" | "merged") && t["state"] == "delivered" && !intermediate(t)
    };
    if !ends {
        return None;
    }
    let text = hand_over(c, t, || {
        let evidence = &t["evidence"];
        if report {
            return Ok(evidence.s("report").to_owned());
        }
        if !finale(t) {
            return Ok(evidence.s("summary").to_owned());
        }
        // Each step has said its own.
        let steps = c.list(json!({"bundle":t["bundle"]}))?;
        let steps = steps["tickets"].list().iter();
        let said = steps.map(|t| t["evidence"].s("summary"));
        Ok(said.collect::<Vec<_>>().join("\n\n"))
    })?;
    // Once delivered, the ticket of someone else takes no note from this account.
    let noted = patiently(c, || note(c, t.s("id"), &text, "", |_| true));
    noted.inspect_err(|_| tell(&text)).ok()?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_line_that_names_another_project_is_a_point() {
        let said = "Done: the field is there.\n\n→ website: Read `amount` (src/price.ts). `cost` goes away.\n- **→ docs :** Say so\n  -> R-0123456789 (docs): Mention the limit\n* => api.v2: Later\nA → b: no\n→ no colon here\n→ empty:\n→ docs: Say so\n→ docs: Nothing to change.\n→ docs: rien à faire\n";
        let found = points(said);
        let all = found.iter().map(|(to, text)| format!("{to}|{text}"));
        assert_eq!(
            all.collect::<Vec<_>>(),
            [
                "website|Read `amount` (src/price.ts). `cost` goes away.",
                "docs|Say so",
                "R-0123456789|Mention the limit",
                "api.v2|Later"
            ]
        );
        let rest = |known: fn(&str) -> bool| parts(said, known).1.trim_end().to_owned();
        assert_eq!(
            rest(|_| true),
            "Done: the field is there.\n\nA → b: no\n→ no colon here\n→ empty:"
        );
        // An arrow before any other word says nothing to a project.
        assert_eq!(rest(|_| false), said.trim_end());
        assert!(rest(|to| to != "api.v2").contains("\n* => api.v2: Later\n"));
        assert!(point("The page omits the deadline.").is_none());
        assert!(point("→ website: None of the pages reads it").is_some());
        for nothing in [
            "No change is needed.",
            "None",
            "Pas de changement",
            "rien à faire",
        ] {
            assert!(
                point(&format!("→ website: {nothing}")).is_none(),
                "{nothing}"
            );
        }
    }
    #[test]
    fn the_lines_indented_under_a_point_are_part_of_it() {
        let said = "- Done\n- → website: Two places:\n  - the price page\n\t- the cart\n- The tests pass\n  - all of them\n→ api: nothing to change\n  It has it.\n→ docs: Say so\n\n  Later";
        assert_eq!(
            points(said),
            [
                ("website", "Two places: - the price page - the cart"),
                ("docs", "Say so")
            ]
            .map(|(to, text)| (to.to_owned(), text.to_owned()))
        );
        assert_eq!(
            parts(said, |_| true).1,
            "- Done\n- The tests pass\n  - all of them\n  It has it.\n\n  Later"
        );
    }
    #[test]
    fn a_long_message_keeps_what_it_says_to_other_projects() -> Result<()> {
        let fit = |s: &str, n: usize| agent::fitted(&json!(s), n);
        let own = "→ website: Read the new field\n→ docs: Say so";
        let long = format!("{}\n{own}", "One more line of it.\n".repeat(300));
        let text = fitted(&long, 4000, fit)?;
        assert!(units(&text) <= 4000 && text.ends_with(own), "{text}");
        assert!(text.starts_with("One more line of it.\n"));
        assert_eq!(points(&text).len(), 2);
        let small = "Short \n→ docs: Say so";
        assert_eq!(fitted(small, 4000, fit)?, small);
        // However much of it there is, the work itself keeps its half.
        let much = (0..40).map(|n| format!("→ docs: {n} {}", "a ".repeat(900)));
        let much = much.collect::<Vec<_>>().join("\n");
        for said in [&format!("{long}\n{much}"), &much, &"Done. ".repeat(900)] {
            assert!(units(&fitted(said, 4000, fit)?) <= 4000)
        }
        let text = fitted(&format!("{long}\n{much}"), 4000, fit)?;
        let rest = parts(&text, |_| true).1;
        assert!(units(&rest) >= 1900 && points(&text).len() == 3);
        Ok(())
    }
    #[test]
    fn a_later_message_keeps_what_the_one_before_said_to_others() -> Result<()> {
        let (_tmp, state) = crate::tests::isolated()?;
        let c = Client::connect(state, None)?;
        for id in ["api", "website", "docs"] {
            c.admin("project", json!({"project":id}))?;
        }
        let t = json!({"project":"api","route":"delegated"});
        let before = "Done.\n\n→ website: Read the new field\n→ docs: Say so\n→ R-0123456789: Mention it\n→ Tests: 12 pass\n→ api: Later";
        let all = "→ website: Read the new field\n→ docs: Say so\n→ R-0123456789: Mention it";
        assert_eq!(kept(&c, &t, before, "Fixed.\n"), format!("Fixed.\n\n{all}"));
        // What it now says of one of them stands.
        let now = "Fixed.\n→ Website: Read `total`\n→ docs: nothing to change";
        let last = "→ R-0123456789: Mention it";
        assert_eq!(kept(&c, &t, before, now), format!("{now}\n\n{last}"));
        for (before, now) in [("Done.", "Fixed."), (before, before), ("", before)] {
            assert_eq!(kept(&c, &t, before, now), now);
        }
        assert_eq!(
            without(&c, &t, before),
            "Done.\n\n→ Tests: 12 pass\n→ api: Later"
        );
        // The person who reads it there is the one who passes it on.
        let here = json!({"project":"api","route":"here"});
        assert_eq!(without(&c, &here, before), before);
        Ok(())
    }
    #[test]
    fn a_point_is_known_by_its_first_sentence() {
        let long = "word ".repeat(60);
        assert_eq!(
            title("Read the field amount (src/v1.2/price.ts). It replaces cost."),
            "Read the field amount (src/v1.2/price.ts)"
        );
        assert_eq!(
            title("Fix it. Then say so in the help page."),
            "Fix it. Then say so in the help page"
        );
        assert!(title(&long).ends_with("word…") && units(&title(&long)) <= 120);
        let t = |title: &str| json!({"title":title,"criteria":"Done"});
        let text = "Read the new field `amount` on the price page. The API drops `cost`.";
        for same in [
            "Read the new field amount on the price page",
            "Price page: amount, no cost",
        ] {
            assert!(deals(&t(same), text), "{same}")
        }
        for other in ["Update the price page", "Show the price page in a new tab"] {
            assert!(!deals(&t(other), text), "{other}")
        }
        assert!(deals(
            &json!({"title":"Later","criteria":format!("- {text}\n- More")}),
            text
        ));
    }
    #[test]
    fn only_the_projects_of_the_same_people_are_told() {
        let p = |id: &str, role: &str, spaces: &[&str]| json!({"id":id,"name":id,"role":role,"spaces":spaces});
        let me = json!({"projects":[
            p("api", "member", &["shop", "tools"]),
            p("website", "member", &["shop"]),
            p("docs", "manager", &["tools", "other"]),
            p("read-only", "reader", &["shop"]),
            p("private", "manager", &["home"]),
        ]});
        let ids = |from: &str| {
            let all = around(&me, from);
            all.iter().map(|p| p.s("id").to_owned()).collect::<Vec<_>>()
        };
        assert_eq!(ids("api"), ["website", "docs"]);
        assert_eq!(ids("private"), [""; 0]);
        assert_eq!(ids("unknown"), [""; 0]);
    }
}
