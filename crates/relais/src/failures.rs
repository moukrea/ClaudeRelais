//! Which tests a check says have failed. A check that already fails on the
//! base is compared with the work by these names: only a new one is the
//! ticket's business.
use crate::common::*;
use std::collections::BTreeMap;

/// Names kept from one run. A run that fails everywhere says nothing more
/// with the next thousand.
const MOST: usize = 2000;

/// What the output of a failed check says.
#[derive(Default)]
pub(crate) struct Report {
    /// The failures it names, each under a form that does not change from one
    /// run to the next, with how many times it is printed.
    pub names: BTreeMap<String, usize>,
    /// The file that holds each one, where the runner says it.
    pub files: BTreeMap<String, String>,
    /// The run went to its end. One that was killed or stalled names only a
    /// part of its failures, and is never compared.
    pub complete: bool,
}
pub(crate) fn report(output: &str) -> Report {
    let plain = re!(r"\x1b\[[0-9;?]*[ -/]*[@-~]").replace_all(output, "");
    let mut found = Report::default();
    let (mut summary, mut tests) = (false, false);
    let mut place = None;
    for line in plain.lines() {
        let line = line.trim();
        if line.len() > 1000 {
            continue;
        }
        summary |= end(line);
        // Node gives the place of a failure on the line before its name.
        if let Some(at) = re!(r"^test at (.+?):\d+:\d+$").captures(line) {
            place = Some(at[1].to_owned());
            continue;
        }
        let before = place.take();
        if found.names.len() >= MOST || !failure(line) {
            continue;
        }
        let key = stable(line);
        if key.is_empty() {
            continue;
        }
        tests |= !diagnostic(line);
        if let Some(file) = before.or_else(|| file(line)) {
            found.files.insert(key.clone(), file);
        }
        *found.names.entry(key).or_default() += 1
    }
    // A compiler prints no summary: its lines are all it has to say.
    found.complete = summary || (!tests && !found.names.is_empty());
    found
}
/// The line a runner ends on, with the count of what has failed.
fn end(line: &str) -> bool {
    re!(r"^(?:ℹ|#) fail \d+$|^Tests?:?\s+.*\b\d+ (?:failed|passed)|^=+ .*\b\d+ (?:failed|passed|errors?)\b.* =+$|^\d+ (?:failed|failing)\b|^test result: FAILED|^FAILED \((?:failures|errors)=|^FAIL(?:\s+\S+\s+[\d.]+s)?$|^Tests: \d+|^\d+ examples?, \d+ failures?")
        .is_match(line)
}
fn file(line: &str) -> Option<String> {
    re!(r"(?:^|\s)((?:[\w@.+-]+/)*[\w@.+-]+\.(?:[cm]?[jt]sx?|py|rb|php|dart|exs?))(?:::|:|\s|$|\()")
        .captures(line)
        .map(|m| m[1].to_owned())
}
/// The failures of the work the base does not have. A name printed more often
/// than on the base is another test that bears it.
pub(crate) fn added(work: &BTreeMap<String, usize>, base: &V) -> Vec<String> {
    work.iter()
        .filter(|(name, n)| **n as i64 > base.i(name))
        .map(|(name, _)| name.clone())
        .collect()
}
/// A line of a compiler or a linter, which names a place and not a test.
fn diagnostic(line: &str) -> bool {
    re!(r"^\S+\.[A-Za-z]{1,5}(?:\(\d+,\d+\)|:\d+(?::\d+)?):?\s.*\b(?:error|warning)\b|^error(?:\[\w+\])?:\s+\S")
        .is_match(line)
}
fn failure(line: &str) -> bool {
    // A heading, or what a tool adds once its tests have failed.
    if re!(r"^\S\s+failing tests:?$|^error: (?:test failed|aborting|could not compile|\d+ target)")
        .is_match(line)
    {
        return false;
    }
    // A count is no name: it changes with every other test.
    if re!(r"(?i)^(?:\S+\s+)?(?:tests?|suites?|files?|test files|test suites|snapshots|fail(?:ed|ures?)?|errors?)?:?\s*\d+\s*(?:tests?|suites?|files?|passed|passing|failed|failing|failures?|errors?)?\b[\s,|·()\d]*(?:(?:passed|failed|skipped|total|todo)[\s,|·()\d]*)*$").is_match(line) {
        return false;
    }
    // TAP, node, mocha, jest, vitest, playwright, pytest, cargo, go, phpunit,
    // rspec, then compilers and linters, which name a place in a file.
    re!(r"^not ok \d+\s+\S|^[✖✕×✗✘]\s+\S|^●\s+\S|^(?:FAIL|FAILED|ERROR)\s+\S*[./:]\S*|^--- FAIL: \S|^(?:FAIL|ERROR): \S|^test .+ \.\.\. FAILED$|^\d+\)\s+\S|^rspec \S+")
        .is_match(line)
        || diagnostic(line)
}
/// Durations, positions and ranks move without the failure being another one.
fn stable(line: &str) -> String {
    let line = re!(r"^(?:not ok \d+|\d+\))\s+(?:-\s+)?").replace(line, "");
    let line = re!(r"^[✖✕×✗✘●]\s+").replace(&line, "");
    let line = re!(r"[(\[]?\b\d+(?:[.,]\d+)?\s?(?:ms|s|m|min)\b[)\]]?").replace_all(&line, "");
    let line = re!(r"\(\d+,\d+\)|:\d+(?::\d+)?\b").replace_all(&line, "");
    let line = re!(r"0x[0-9a-fA-F]+|/tmp/\S+").replace_all(&line, "");
    line.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    fn keys(text: &str) -> Vec<String> {
        report(text).names.into_keys().collect()
    }
    #[test]
    fn every_runner_names_its_failures() {
        for (text, name) in [
            ("not ok 12 - adds two numbers", "adds two numbers"),
            ("  ✖ adds two numbers (12.33ms)", "adds two numbers"),
            (
                "\u{1b}[31m  ✕ adds two numbers (5 ms)\u{1b}[39m",
                "adds two numbers",
            ),
            (
                "   × src/a.test.ts > adds two numbers 8ms",
                "src/a.test.ts > adds two numbers",
            ),
            (
                " FAIL  src/a.test.ts > adds two numbers",
                "FAIL src/a.test.ts > adds two numbers",
            ),
            (
                "FAILED tests/test_a.py::test_add - assert 1 == 2",
                "FAILED tests/test_a.py::test_add - assert 1 == 2",
            ),
            ("test sums::adds ... FAILED", "test sums::adds ... FAILED"),
            (
                "FAIL: test_x (guard.Guard.test_x)",
                "FAIL: test_x (guard.Guard.test_x)",
            ),
            ("--- FAIL: TestAdd (0.01s)", "--- FAIL: TestAdd"),
            (
                "  1) [chromium] › a.spec.ts:12:3 › adds",
                "[chromium] › a.spec.ts › adds",
            ),
            (
                "src/a.ts(12,3): error TS2322: Not a number",
                "src/a.ts: error TS2322: Not a number",
            ),
            (
                "src/a.rs:12:5: error: expected one of",
                "src/a.rs: error: expected one of",
            ),
        ] {
            assert_eq!(keys(text), [name], "{text}")
        }
    }
    #[test]
    fn counts_and_passing_lines_name_nothing() {
        for text in [
            "ℹ fail 3",
            "✔ adds two numbers (1ms)",
            "Tests: 3 failed, 10 passed, 13 total",
            "3 failed, 10 passed",
            "# fail 3",
            "✖ failing tests:",
            "error: test failed, to rerun pass `--lib`",
            "ok 1 - adds",
            "test sums::adds ... ok",
            "",
        ] {
            assert!(keys(text).is_empty(), "{text}: {:?}", keys(text))
        }
    }
    #[test]
    fn a_run_is_whole_once_its_runner_has_said_so() {
        for text in [
            "✖ adds (1ms)\nℹ tests 2\nℹ fail 1",
            "not ok 1 - adds\n# fail 1",
            "FAIL src/a.test.ts\nTests:       1 failed, 2 passed, 3 total",
            " FAIL  src/a.test.ts > adds\n      Tests  1 failed | 2 passed (3)",
            "FAILED tests/a.py::adds\n===== 1 failed, 2 passed in 0.12s =====",
            "test adds ... FAILED\ntest result: FAILED. 0 passed; 1 failed",
            "FAIL: test_x (a.B.test_x)\nFAILED (failures=1)",
            "--- FAIL: TestAdd (0.01s)\nFAIL",
            "src/a.ts(12,3): error TS1: Bad",
        ] {
            assert!(report(text).complete, "{text}")
        }
        for text in [
            "✖ adds (1ms)\n✔ takes",
            "test adds ... FAILED",
            "Killed",
            "",
        ] {
            assert!(!report(text).complete, "{text}")
        }
    }
    #[test]
    fn a_failure_comes_with_its_file_where_the_runner_gives_it() {
        let node = report("✖ adds (1ms)\n✖ failing tests:\n\ntest at test/a.test.mjs:12:1\n✖ adds (1ms)\n  Error: no");
        assert_eq!(node.files["adds"], "test/a.test.mjs");
        for (text, file) in [
            (" FAIL  src/a.test.ts > adds", "src/a.test.ts"),
            ("FAILED tests/test_a.py::test_add - no", "tests/test_a.py"),
            (
                "  1) [chromium] › e2e/a.spec.ts:12:3 › adds",
                "e2e/a.spec.ts",
            ),
        ] {
            assert_eq!(report(text).files.into_values().collect::<Vec<_>>(), [file])
        }
        assert!(report("test sums::adds ... FAILED").files.is_empty());
    }
    #[test]
    fn a_failure_keeps_its_name_when_it_moves() {
        let before = keys("✖ adds (1.2ms)\nsrc/a.ts(12,3): error TS1: Bad");
        let after = keys("✖ adds (31ms)\nsrc/a.ts(48,9): error TS1: Bad");
        assert_eq!(before, after);
    }
}
