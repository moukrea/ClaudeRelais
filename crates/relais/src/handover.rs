//! A ticket on the plain path, as a person would have typed it. Nothing is
//! said about how to work: Claude Code knows. What is added is what a new
//! session cannot find by itself: the thread of the ticket, and what the
//! tickets delivered before it on the same subject have left.
use crate::{client::Client, common::*, dossier::Change, git};

/// Earlier deliveries quoted, and the room they share.
const KEPT: usize = 3;
const ROOM: usize = 6000;
/// The longest closing message a delivery keeps, as the store counts it.
pub(crate) const NOTE: usize = 4000;

const RULES: &str = r#"Stay on this branch. Do not push or open a request. Once you stop, Relais runs the project checks including the full suite, then commits and delivers. Run only the targeted tests you need. Read related files or sections together to avoid repeated requests. Trace the effect of your change through to the user. Wait for any tests you started to finish and stop your background servers before replying."#;
const QUESTION: &str = r#"If you cannot go on without a decision from the person, stop and end your message with {"question":"context and question","choices":["option and effect","other option and effect"],"recommendation":"option and reason"}. Only when they must see or hear something to decide, add "images":["/absolute/path.png"] (up to 6) or "sound":"/absolute/path.mp3", 1 MB each, saved outside this folder."#;
const CLOSING: &str = r#"Close with a message for whoever takes the subject up next, under 1,800 characters and entirely in the language of the request above: first what is left to do, then what is done and decided, what you tried that did not work, and where it is in the code."#;
const AGAIN: &str = "Take it into account and finish the ticket. Then write your closing message in full, even if you had closed already: only your last message is kept.";
const REPORT_AGAIN: &str = "Take it into account, then write your report in full, even if you had written it already: only your last message is kept.";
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
/// How a session ends once it was told more about its ticket. It may have
/// closed its work before: its last message is all it hands over.
pub(crate) fn again(t: &V) -> &'static str {
    if t["proof"] == "report" {
        REPORT_AGAIN
    } else {
        AGAIN
    }
}
/// The bytes of a change that a reviewer reads before choosing anything, about
/// 45,000 tokens.
const WHOLE: usize = 150_000;
/// Whatever the limit it is given, Claude Code returns a longer output as a
/// file and a short preview.
const SHOWN: i64 = 30_000;
/// The opening message of a review. The change goes with it when it fits.
pub(crate) fn review(
    t: &V,
    request: &str,
    base: &str,
    change: &Change,
    shown: i64,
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
    if !change.sensitive.is_empty() {
        text.push_str(&format!(
            " This project is sensitive about these files, so read them first: {}",
            few(&change.sensitive, 12)
        ))
    }
    let mut aside = String::new();
    if !change.made.is_empty() {
        aside.push_str(&format!(
            " Generated files changed too and are left out: {}",
            few(&change.made, 8)
        ))
    }
    if !change.long.is_empty() {
        aside.push_str(&format!(
            " Sensitive but too long to be shown, look for what matters in them with `git diff {base} HEAD -- <file>`: {}",
            few(&change.long, 8)
        ))
    }
    let whole = format!(
        "\n\nThe complete diff follows. Use this copy.{aside}\n{}",
        change.diff
    );
    if units(&text) + units(&whole) <= room {
        return text + &whole;
    }
    let part = (shown.min(SHOWN) - 1000).max(1000) as usize;
    text.push_str(&format!(
        "\n\nThe change is in {} ({} lines): the same as `git diff {base} HEAD`, with more context.",
        change.file.display(),
        change.copy.lines().count()
    ));
    text.push_str(&if change.copy.len() <= WHOLE {
        format!(
            " First read all of it, in one message: sed -n {}. Then open only what it does not show. It touches {}",
            ranges(&change.copy, 1, part).join(", "),
            few(&change.files, 12)
        )
    } else {
        let files = sections(&change.copy)
            .into_iter()
            .map(|(name, first, text)| format!("{name} {}", ranges(text, first, part).join(" ")))
            .collect::<Vec<_>>();
        format!(
            " It is too long to be read whole. Print the files that matter from it with sed -n, several in one message: {}",
            few(&files, 60)
        )
    });
    text + &aside
}
/// The first of these names, and how many are left.
fn few(names: &[String], most: usize) -> String {
    let shown = names[..names.len().min(most)].join(", ");
    match names.len().saturating_sub(most) {
        0 => format!("{shown}."),
        left => format!("{shown} and {left} more."),
    }
}
/// The files of a diff, each with the line it starts at and its text.
fn sections(diff: &str) -> Vec<(&str, usize, &str)> {
    let (mut found, mut at) = (vec![], 0);
    for (n, line) in diff.split_inclusive('\n').enumerate() {
        if let Some(names) = line.trim_end().strip_prefix("diff --git ") {
            let name = names.rsplit_once(" b/").map_or(names, |(_, name)| name);
            found.push((name, n + 1, at))
        }
        at += line.len()
    }
    let ends = found.iter().skip(1).map(|f| f.2).chain([diff.len()]);
    let ends = ends.collect::<Vec<_>>();
    found
        .into_iter()
        .zip(ends)
        .map(|((name, first, from), to)| (name, first, &diff[from..to]))
        .collect()
}
/// The lines to print at once for a long text to come whole, the first of them
/// being that one. The room is in bytes, line ends included.
fn ranges(text: &str, first: usize, room: usize) -> Vec<String> {
    let (mut found, mut from, mut next, mut held) = (vec![], first, first, 0);
    for line in text.split_inclusive('\n') {
        if held > 0 && held + line.len() > room {
            found.push(format!("{from},{}p", next - 1));
            (from, held) = (next, 0)
        }
        held += line.len();
        next += 1
    }
    if next > from {
        found.push(format!("{from},{}p", next - 1))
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
/// Among these files, the ones nobody writes by hand: lock files, builds,
/// snapshots, and what the project or its repository declares as generated.
pub(crate) fn made(dir: &Path, files: &[String], r: &V) -> Result<Vec<String>> {
    let declared = r["generated"].strings();
    let (mut made, rest): (Vec<_>, Vec<_>) = files.iter().cloned().partition(|f| {
        declared.iter().any(|p| in_scope(f, &json!([p])))
            || re!(r"(?i)\.(?:snap|map|lock)$|\.min\.(?:js|css)$|(^|/)(?:dist|vendor|generated|__snapshots__)/|(^|/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|go\.sum)$").is_match(f)
    });
    if rest.is_empty() {
        return Ok(made);
    }
    let mut args = vec!["check-attr", "-z", "linguist-generated", "--"];
    args.extend(rest.iter().map(String::as_str));
    let marked = git::git(dir, &args)?;
    let marked = marked.split('\0').collect::<Vec<_>>();
    made.extend(
        marked
            .chunks(3)
            .filter(|row| matches!(row, [_, _, "set" | "true"]))
            .map(|row| row[0].to_owned()),
    );
    Ok(made)
}
/// Lines of code a delivery adds and removes, which is what a reviewer has to
/// weigh: tests, documentation and generated files are left out. A renamed
/// file counts for what changed in it.
pub(crate) fn weight(dir: &Path, base: &str, files: &[String], r: &V) -> Result<i64> {
    let made = made(dir, files, r)?;
    let files = files
        .iter()
        .filter(|f| {
            !made.contains(f)
                && !git::is_test(f, r)
                && !re!(r"(?i)\.(?:mdx?|rst|adoc|txt|svg)$|(^|/)docs?/").is_match(f)
        })
        .map(String::as_str)
        .collect::<Vec<_>>();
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
/// rules. Relais delivers one commit: it takes this name for it. Its own say
/// which ticket they are from, or start with its number.
pub(crate) fn subject(dir: &Path, base: &str, id: &str) -> Result<Option<String>> {
    Ok(git::git(
        dir,
        &[
            "log",
            "--reverse",
            "--no-merges",
            "--first-parent",
            "--format=%s",
            "--fixed-strings",
            "--invert-grep",
            &format!("--grep={}{id}", git::TICKET),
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
        let change = Change {
            diff: "+let a = 1".into(),
            copy: "a\nb".into(),
            file: "change.diff".into(),
            files: vec!["a.ts".into()],
            made: vec![],
            sensitive: vec![],
            long: vec![],
        };
        let prompt = |room| review(&t, "Define a", "base", &change, 30000, room);
        let inline = prompt(9000);
        assert!(inline.contains("old failure"));
        assert!(inline.ends_with(&change.diff));
        assert!(!inline.contains("change.diff"));
        let large = prompt(units(&inline) - 1);
        assert!(large.contains("change.diff"));
        assert!(large.contains("git diff base HEAD"));
        assert!(large.contains("(2 lines)"));
        assert!(large.contains("sed -n 1,2p."));
        assert!(large.ends_with("It touches a.ts."));
        assert!(!large.contains(&change.diff));
        assert!(!large.contains("sensitive"));
        // The reason for the reading is told, whatever is shown of it.
        let change = Change {
            sensitive: vec!["a.ts".into(), "Cargo.lock".into()],
            long: vec!["Cargo.lock".into()],
            ..change
        };
        let text = review(&t, "Define a", "base", &change, 30000, 9000);
        assert!(text.contains("read them first: a.ts, Cargo.lock."));
        assert!(text.contains("`git diff base HEAD -- <file>`: Cargo.lock.\n+let a"));
    }
    #[test]
    fn a_change_too_long_to_be_read_whole_is_offered_file_by_file() {
        let part = |name: &str, lines: usize| {
            format!(
                "diff --git a/{name} b/{name}\n{}",
                "+// a line\n".repeat(lines)
            )
        };
        let copy = part("src/a.ts", 4000) + &part("b c.ts", 12000);
        let change = Change {
            diff: copy.clone(),
            copy,
            file: "change.diff".into(),
            files: vec!["src/a.ts".into(), "b c.ts".into()],
            made: (0..10).map(|n| format!("dist/{n}.js")).collect(),
            sensitive: vec![],
            long: vec![],
        };
        // A limit above what Claude Code returns whole changes nothing.
        let text = review(
            &json!({"evidence":{}}),
            "Define a",
            "base",
            &change,
            50000,
            9000,
        );
        assert!(
            text.contains("src/a.ts 1,2634p 2635,4001p, b c.ts 4002,"),
            "{text}"
        );
        assert!(text.ends_with("dist/6.js, dist/7.js and 2 more."), "{text}");
        assert!(!text.contains("First read all of it"));
    }
    #[test]
    fn a_long_change_is_read_in_parts_that_fit() {
        let parts = |text, room| ranges(text, 1, room);
        assert_eq!(parts("ab\ncd\nef\ngh\nij", 6), ["1,2p", "3,4p", "5,5p"]);
        // A line longer than a part still has its own.
        assert_eq!(parts("a\nlonger than six\nb", 6), ["1,1p", "2,2p", "3,3p"]);
        // What counts is what is printed: bytes, with the ends of the lines.
        assert_eq!(parts("a\r\nb\r\nc\r\n", 6), ["1,2p", "3,3p"]);
        assert_eq!(parts("é\né\né\n", 6), ["1,2p", "3,3p"]);
        assert!(parts("", 6).is_empty());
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
    fn only_the_session_names_its_commits() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let (dir, id) = (tmp.path(), "R-0123456789");
        let commit = |message: &str| git::git(dir, &["commit", "--allow-empty", "-m", message]);
        git::git(dir, &["init", "-b", "main"])?;
        git::git(dir, &["config", "user.name", "Test"])?;
        git::git(dir, &["config", "user.email", "test@localhost"])?;
        commit("Initial")?;
        let base = git::at(dir, "HEAD")?;
        // The names Relais gives, those of its older releases included.
        commit(&format!("{id} · Work to verify"))?;
        commit(&format!("Sort by name\n\n{}{id}", git::TICKET))?;
        assert_eq!(subject(dir, &base, id)?, None);
        let own = "feat(list): sort by name";
        commit(own)?;
        assert_eq!(subject(dir, &base, id)?.as_deref(), Some(own));
        Ok(())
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
