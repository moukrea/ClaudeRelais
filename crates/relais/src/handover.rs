//! A ticket on the plain path, as a person would have typed it. Nothing is
//! said about how to work: Claude Code knows. What is added is what a new
//! session cannot find by itself: the thread of the ticket, and what the
//! tickets delivered before it on the same subject have left.
use crate::{client::Client, common::*, git};

/// Earlier deliveries quoted, and the room they share.
const KEPT: usize = 3;
const ROOM: usize = 6000;
/// The longest closing message a delivery keeps, as the store counts it.
pub(crate) const NOTE: usize = 4000;

const RULES: &str = r#"Stay on this branch. Do not push or open a request. Once you stop, Relais runs the project checks including the full suite, then commits and delivers. Run only the targeted tests you need. Read related files or sections together to avoid repeated requests. Trace the effect of your change through to the user. Wait for any tests you started to finish and stop your background servers before replying."#;
const QUESTION: &str = r#"If you cannot go on without a decision from the person, stop and end your message with {"question":"context and question","choices":["option and effect","other option and effect"],"recommendation":"option and reason"}. Only when they must see or hear something to decide, add "images":["/absolute/path.png"] (up to 6) or "sound":"/absolute/path.mp3", 1 MB each, saved outside this folder."#;
const CLOSING: &str = r#"Close with a message for whoever takes the subject up next, under 1,800 characters and entirely in the language of the request above: first what is left to do, then what is done and decided, what you tried that did not work, and where it is in the code."#;
const REPORT: &str = r#"This asks for a written result, not a change: leave every file as you found it. Your last message is the report the person reads, in Markdown, up to 10,000 characters. It must stand alone, with what you checked and how."#;
const REVIEW: &str = r#"Review this delivery independently. Check the entire diff against the criteria, trace what could break and look for tests that prove nothing. Read any context you need together. Change no file. Skip rerunning a full suite that already passed. End with only {"ok":true,"text":"what you checked, or the blocking defects"}, under 1,500 characters in the language of the request. Use false only for a defect that must be fixed before delivery."#;

/// What earlier deliveries on the same subject have left, latest first: those
/// this ticket depends on, then its topic, then those that touched its files.
pub(crate) fn before(c: &Client, t: &V, parents: &[V]) -> Result<Vec<V>> {
    let mut found: Vec<V> = vec![];
    let mut add = |rows: &[V], keep: &dyn Fn(&V) -> bool| {
        for row in rows {
            if found.len() < KEPT
                && row["id"] != t["id"]
                && !row["evidence"].s("summary").is_empty()
                && !found.iter().any(|v| v["id"] == row["id"])
                && keep(row)
            {
                found.push(row.clone())
            }
        }
    };
    add(parents, &|_| true);
    let page = c.list(json!({"project":t["project"],"state":"delivered","limit":60}))?;
    let rows = page["tickets"].list();
    // Every ticket without a topic is under the same one: it says nothing.
    let topic = t.s("topic");
    if !topic.is_empty() && topic != "General" {
        add(rows, &|v| v["topic"] == topic)
    }
    add(rows, &|v| {
        v["evidence"]["files"]
            .strings()
            .iter()
            .any(|f| in_scope(f, &t["scope"]))
    });
    Ok(found)
}
fn quoted(rows: &[V]) -> String {
    let mut text = String::new();
    let mut left = ROOM;
    for (k, v) in rows.iter().enumerate() {
        let e = &v["evidence"];
        // What a short message does not use goes to the next ones.
        let note = excerpt(e.s("summary"), left / (rows.len() - k));
        left -= units(note);
        let files = e["files"].strings();
        let mut named = files
            .iter()
            .take(12)
            .copied()
            .collect::<Vec<_>>()
            .join(", ");
        if files.len() > 12 {
            named.push_str(&format!(" and {} more", files.len() - 12))
        }
        text.push_str(&format!(
            "\n\n{} · {} (commit {})\n{}",
            v.s("id"),
            v.s("title"),
            cut(e.s("sha"), 12),
            note
        ));
        if !named.is_empty() {
            text.push_str(&format!("\nFiles: {named}"))
        }
    }
    text
}
pub(crate) struct Around<'a> {
    pub before: &'a [V],
    pub cards: &'a [V],
    /// The latest entries of the thread, oldest first, and the file that holds it whole.
    pub said: &'a [String],
    pub thread: Option<&'a Path>,
}
/// What was asked, without a word on how to do it.
pub(crate) fn request(t: &V, around: &Around) -> String {
    let mut text = format!("{}\n\n{}", t.s("title"), t.s("criteria"));
    let mut add = |s: String| text.push_str(&format!("\n\n{s}"));
    if !t.s("design").is_empty() {
        add(t.s("design").into())
    }
    if !t["scope"].list().is_empty() {
        add(format!("Expected in: {}", t["scope"].strings().join(", ")))
    }
    if t.b("keepTests") {
        add("Leave the test files as they are.".into())
    }
    if !around.cards.is_empty() {
        let cards = around
            .cards
            .iter()
            .map(|v| {
                format!(
                    "{} (version {}): {}",
                    v.s("provider"),
                    v["version"],
                    v.s("contract")
                )
            })
            .collect::<Vec<_>>();
        add(format!("Interfaces this relies on:\n{}", cards.join("\n")))
    }
    if t.b("planOK") && !t.s("plan").is_empty() {
        add(format!("Plan the person approved: {}", t.s("plan")))
    }
    if !around.said.is_empty() {
        add(format!(
            "Said on this ticket, oldest first:\n{}",
            around.said.join("\n")
        ))
    }
    if let Some(file) = around.thread.filter(|_| !around.said.is_empty()) {
        add(format!("Its whole thread is in {}", file.display()))
    }
    if !around.before.is_empty() {
        add(format!(
            "Left by the tickets delivered before this one on the same subject, to spare you the search:{}",
            quoted(around.before)
        ))
    }
    text
}
/// The opening message of a session that works on the ticket.
pub(crate) fn opening(t: &V, request: &str, started: bool, said: &str) -> String {
    let mut text = request.to_owned();
    if started {
        text.push_str("\n\nWork on this ticket has begun in this folder: look at what is there before going on.");
        if !said.is_empty() {
            text.push_str(&format!(" The session that did it closed with:\n{said}"))
        }
    }
    let end = if t["proof"] == "report" {
        format!("{REPORT} {QUESTION}")
    } else {
        format!("{RULES} {QUESTION}\n{CLOSING}")
    };
    format!("{text}\n\n---\n{end}")
}
/// The opening message of a review. The change goes with it when it fits.
pub(crate) fn review(
    t: &V,
    request: &str,
    base: &str,
    diff: &str,
    (file, copy, shown): (&Path, &str, i64),
    room: usize,
) -> String {
    let e = &t["evidence"];
    let mut text = format!(
        "{REVIEW}\n\n---\nAsked for:\n{request}\n\nThe author's closing message:\n{}\n\nThe checks have passed ({}).",
        e.s("summary"),
        e["gates"].strings().join(", ")
    );
    if !e["known"].list().is_empty() {
        text.push_str(&format!(
            " These failed before the change and still do: {}",
            e["known"].strings().join("; ")
        ))
    }
    let whole = format!("\n\nThe complete diff follows. Use this copy.\n{diff}");
    let files = e["files"].strings();
    if units(&text) + units(&whole) <= room {
        text.push_str(&whole)
    } else {
        text.push_str(&format!(
            "\n\nThe change is in {} ({} lines): the same as `git diff {base} HEAD`, with more context. First read all of it, in one message: sed -n {}. Then open only what it does not show. It touches {}{}",
            file.display(),
            copy.lines().count(),
            ranges(copy, (shown - 1000).max(1000) as usize).join(", "),
            files[..files.len().min(12)].join(", "),
            if files.len() > 12 { " and others." } else { "." }
        ))
    }
    text
}
/// The lines to print at once for a long text to come whole.
fn ranges(text: &str, room: usize) -> Vec<String> {
    let (mut found, mut from, mut held, mut last) = (vec![], 1, 0, 0);
    for (n, line) in text.lines().enumerate() {
        let size = units(line) + 1;
        if held > 0 && held + size > room {
            found.push(format!("{from},{n}p"));
            (from, held) = (n + 1, 0)
        }
        held += size;
        last = n + 1
    }
    if last >= from {
        found.push(format!("{from},{last}p"))
    }
    found
}
/// What a session on the plain path has answered: a question to the person,
/// or its closing message.
pub(crate) fn heard(text: &str) -> V {
    if let Ok(v) = crate::session::parse_answer(text) {
        if !v.s("question").trim().is_empty()
            && v["choices"].list().len() >= 2
            && !v.s("recommendation").trim().is_empty()
        {
            return v;
        }
    }
    json!({"said":text.trim()})
}
/// The first words of a report, for the lists that show one line of it.
pub(crate) fn headline(report: &str) -> String {
    let line = report
        .lines()
        .map(|l| {
            l.trim()
                .trim_start_matches(['#', '-', '*', '>', ' '])
                .trim()
        })
        .find(|l| units(l) > 20)
        .unwrap_or_else(|| report.trim());
    one_line(line, 300)
}
/// Lines of code a delivery adds and removes, which is what a reviewer has to
/// weigh: tests, documentation and generated files are left out. A renamed
/// file counts for what changed in it.
pub(crate) fn weight(dir: &Path, base: &str, files: &[String], r: &V) -> Result<i64> {
    let mut files = files
        .iter()
        .filter(|f| {
            !git::is_test(f, r)
                && !r["generated"].strings().iter().any(|p| in_scope(f, &json!([p])))
                && !re!(r"(?i)\.(?:mdx?|rst|adoc|txt|snap|map|svg|lock)$|\.min\.(?:js|css)$|(^|/)(?:docs?|dist|vendor|generated|__snapshots__)/|(^|/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|go\.sum)$").is_match(f)
        })
        .map(String::as_str)
        .collect::<Vec<_>>();
    if files.is_empty() {
        return Ok(0);
    }
    // What the repository itself declares as generated.
    let mut args = vec!["check-attr", "-z", "linguist-generated", "--"];
    args.extend(&files);
    let marked = git::git(dir, &args)?;
    let marked = marked.split('\0').collect::<Vec<_>>();
    let made = marked
        .chunks(3)
        .filter(|row| matches!(row, [_, _, "set" | "true"]))
        .map(|row| row[0])
        .collect::<Vec<_>>();
    files.retain(|f| !made.contains(f));
    if files.is_empty() {
        return Ok(0);
    }
    let mut args = vec!["diff", "-M", "--numstat", base, "HEAD", "--"];
    args.extend(&files);
    Ok(git::git(dir, &args)?
        .lines()
        .flat_map(|l| l.split('\t').take(2).collect::<Vec<_>>())
        .filter_map(|n| n.parse::<i64>().ok())
        .sum())
}
/// The subject of the first commit the session made by the project's own
/// rules. Relais delivers one commit: it takes this name for it.
pub(crate) fn subject(dir: &Path, base: &str, id: &str) -> Result<Option<String>> {
    Ok(git::git(
        dir,
        &[
            "log",
            "--reverse",
            "--no-merges",
            "--first-parent",
            "--format=%s",
            &format!("{base}..HEAD"),
        ],
    )?
    .lines()
    .find(|s| !s.trim().is_empty() && !s.starts_with(id))
    .map(str::to_owned))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_ticket_reads_as_a_person_wrote_it() {
        let t = json!({"title":"Sort by name","criteria":"The list is sorted.","scope":["src/list.ts"],"proof":"command"});
        let around = Around {
            before: &[],
            cards: &[],
            said: &[],
            thread: None,
        };
        let text = opening(&t, &request(&t, &around), false, "");
        assert!(text.starts_with("Sort by name\n\nThe list is sorted.\n\nExpected in: src/list.ts"));
        assert!(units(&text) < 1600, "{}", units(&text));
        assert!(!text.contains("has begun"));
        assert!(text.contains("Wait for any tests you started to finish"));
    }
    #[test]
    fn a_reviewer_only_fetches_a_diff_that_did_not_fit() {
        let t =
            json!({"evidence":{"files":["a.ts"],"gates":["regression"],"known":["old failure"]}});
        let file = Path::new("change.diff");
        let diff = "+let a = 1";
        let prompt = |room| review(&t, "Define a", "base", diff, (file, "a\nb", 30000), room);
        let inline = prompt(9000);
        assert!(inline.contains("old failure"));
        assert!(inline.ends_with(diff));
        assert!(!inline.contains("change.diff"));
        let large = prompt(units(&inline) - 1);
        assert!(large.contains("change.diff"));
        assert!(large.contains("git diff base HEAD"));
        assert!(large.contains("(2 lines)"));
        assert!(large.contains("sed -n 1,2p."));
        assert!(!large.contains(diff));
    }
    #[test]
    fn a_long_change_is_read_in_parts_that_fit() {
        assert_eq!(ranges("ab\ncd\nef\ngh\nij", 6), ["1,2p", "3,4p", "5,5p"]);
        // A line longer than a part still has its own.
        assert_eq!(ranges("a\nlonger than six\nb", 6), ["1,1p", "2,2p", "3,3p"]);
        assert!(ranges("", 6).is_empty());
    }
    #[test]
    fn a_question_is_told_from_a_closing_message() {
        let asked = heard("I need a word.\n{\"question\":\"Which?\",\"choices\":[\"a\",\"b\"],\"recommendation\":\"a\"}");
        assert_eq!(asked["question"], "Which?");
        for text in [
            "Done. The answer is `{\"question\":\"x\"}` in the test.",
            "Done, see src/list.ts.",
            "{\"summary\":\"Done\"}",
        ] {
            assert_eq!(heard(text)["said"], text)
        }
    }
    #[test]
    fn earlier_deliveries_share_one_room() {
        let rows = (0..3)
            .map(|i| json!({"id":format!("R-{i}"),"title":"t","evidence":{"summary":"x".repeat(if i==0{100}else{4000}),"files":["a.ts"]}}))
            .collect::<Vec<_>>();
        let text = quoted(&rows);
        assert!(units(&text) < ROOM + 200);
        assert_eq!(text.matches('x').count(), ROOM);
    }
}
