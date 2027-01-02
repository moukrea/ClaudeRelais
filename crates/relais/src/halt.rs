//! What stops every ticket of a project at the same step. None can start while
//! its remote is away or wants a sign-in, while its agents have no terminal, or
//! while Claude Code asks something before each of their sessions.
//! Nor can finished work go out to a Git host that takes nothing from this
//! machine, though it may show the base to anyone. Each ticket keeps its turn,
//! and one launch at a time finds out whether it is over.
use crate::{common::*, config::State, ipc, jobs};

/// How long that launch holds back the others at most.
const PROBE: i64 = 600_000;

#[derive(Clone, Copy)]
pub(crate) enum Step {
    Start,
    Opening,
    Delivery,
}
impl Step {
    fn folder(self, c: &State) -> PathBuf {
        c.root.join("halted").join(match self {
            Self::Start => "starts",
            Self::Opening => "openings",
            Self::Delivery => "deliveries",
        })
    }
    fn place(self, c: &State, project: &str) -> Result<PathBuf> {
        Ok(self.folder(c).join(format!("{}.json", slug(project)?)))
    }
}
/// The steps that the launch of a ticket goes through. What is left of a cut
/// delivery needs the host to take it, and opens no session. Nor do checks that are
/// played again.
fn steps(t: &V, checks: bool) -> &'static [Step] {
    if finished(t) {
        &[Step::Start, Step::Delivery]
    } else if checks {
        &[Step::Start]
    } else {
        &[Step::Start, Step::Opening]
    }
}
/// Whether a ticket was cut with only its delivery left to do, on the remote or
/// on this machine.
pub(crate) fn finished(t: &V) -> bool {
    t["state"] == "paused" && t["point"]["step"] == "landing" && !intermediate(t)
}
/// One of them. Said by a clock that was ahead, it would hold for hours.
fn read(file: &Path) -> V {
    let one = read_json(file, V::Null).unwrap_or_default();
    if one.i("said") > now() {
        return V::Null;
    }
    one
}
/// Whether a launch is finding out if it is over.
fn asks(one: &V) -> bool {
    let probe = &one["probe"];
    now() - probe.i("at") < PROBE && jobs::alive(probe)
}
/// What the next launch of a ticket waits for, if anything: the time of the next
/// try, or the end of the one that is being made.
pub(crate) fn wait(c: &State, t: &V, checks: bool) -> Result<V> {
    for step in steps(t, checks) {
        let one = read(&step.place(c, t.s("project"))?);
        if one.i("at") > now() || asks(&one) {
            return Ok(one);
        }
    }
    Ok(V::Null)
}
/// This launch tells whether it is over.
pub(crate) fn probe(c: &State, t: &V, checks: bool, launch: &V) -> Result<()> {
    for step in steps(t, checks) {
        let file = step.place(c, t.s("project"))?;
        let one = read(&file);
        if one.is_object() {
            write_json(file, &one.with(json!({"probe":launch})))?
        }
    }
    Ok(())
}
/// A launch that began then has stopped there.
pub(crate) fn note(c: &State, project: &str, step: Step, why: &str, began: i64) -> Result<()> {
    let file = step.place(c, project)?;
    let before = read(&file);
    // Launches that run side by side fail together, and count once.
    if began < before.i("said") {
        return Ok(());
    }
    // An old one was about something else.
    let recent = now() - before.i("said") < 3_600_000;
    let tries = before.i("tries") * i64::from(recent) + 1;
    // Close to each other at first: it may only last a moment.
    let wait = match tries {
        1 => jobs::pause() / 4,
        2 => jobs::pause() / 2,
        3..=10 => jobs::pause(),
        _ => jobs::pause() * 5,
    };
    let (why, now) = (one_line(why, 300), now());
    let mut one = json!({"project":project,"why":why,"tries":tries,"said":now,"at":now+wait});
    if matches!(step, Step::Opening) {
        // This job has yet to say it on its ticket, which then holds the others for
        // as long as nobody has answered.
        let me = std::process::id() as i64;
        one["probe"] = json!({"pid":me,"stamp":jobs::stamp(me),"at":now})
    }
    write_json(file, &one)
}
/// A launch of this project has gone past that step.
pub(crate) fn over(c: &State, project: &str, step: Step) -> Result<()> {
    let file = step.place(c, project)?;
    if file.exists() {
        ipc::forget(&file);
        // The others wait for that.
        ipc::signal(&c.home.join("capacity.changed"))
    }
    Ok(())
}
/// What waits for its next try, with the file that says so. What Claude Code asks
/// waits for a person, and is said with the ticket that it stopped.
pub(crate) fn waiting(c: &State) -> Result<Vec<(PathBuf, V)>> {
    let mut all = files(Step::Start.folder(c))?;
    all.extend(files(Step::Delivery.folder(c))?);
    let all = all.into_iter().map(|file| (read(&file), file));
    let later = all.filter(|(one, _)| one.i("at") > now());
    Ok(later.map(|(one, file)| (file, one)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    const WHY: &str = "Git fetch · fatal: could not read Username for 'https://git.example.test': terminal prompts disabled";

    fn due(c: &State, step: Step, more: V) -> Result<()> {
        let file = step.place(c, "a")?;
        let one = read(&file).with(json!({"at":now() - 1}));
        write_json(file, &one.with(more))
    }
    #[test]
    fn a_project_tries_again_less_and_less_often() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let file = Step::Start.place(&c, "a")?;
        let delay = |one: &V| (one.i("at") - one.i("said")) / 1000;
        let mut delays = vec![];
        for _ in 0..12 {
            note(&c, "a", Step::Start, WHY, now())?;
            delays.push(delay(&read(&file)));
            // One that had begun before it counts with it.
            note(&c, "a", Step::Start, WHY, now() - 1000)?;
            assert_eq!(read(&file)["tries"], delays.len());
        }
        assert_eq!(delays, [15, 30, 60, 60, 60, 60, 60, 60, 60, 60, 300, 300]);
        // An hour later, it is about something else.
        let old = read(&file).with(json!({"said":now() - 3_600_000}));
        write_json(&file, &old)?;
        note(&c, "a", Step::Start, WHY, now())?;
        assert_eq!(delay(&read(&file)), 15);
        Ok(())
    }
    #[test]
    fn a_host_that_takes_nothing_holds_finished_work_alone() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let open = json!({"project":"a","state":"open"});
        let cut = json!({"project":"a","state":"paused","point":{"step":"landing"}});
        let part = cut.clone().with(json!({"step":1,"steps":2}));
        let other = cut.clone().with(json!({"project":"b"}));
        let all = [&open, &cut, &part, &other];
        let held = || -> Result<Vec<bool>> {
            let held = all.iter().map(|t| Ok(wait(&c, t, false)?.is_object()));
            held.collect()
        };
        assert_eq!(held()?, [false; 4]);
        note(&c, "a", Step::Delivery, WHY, now())?;
        assert_eq!(held()?, [false, true, false, false]);
        // What keeps a ticket from starting also keeps finished work here.
        note(&c, "a", Step::Start, WHY, now())?;
        assert_eq!(held()?, [true, true, true, false]);
        assert_eq!(waiting(&c)?.len(), 2);
        over(&c, "a", Step::Start)?;
        assert_eq!(held()?, [false, true, false, false]);
        over(&c, "a", Step::Delivery)?;
        assert_eq!(held()?, [false; 4]);
        // It opens no session, and would find out nothing for the others.
        note(&c, "a", Step::Opening, "Claude Code startup", now())?;
        assert_eq!(held()?, [true, false, true, false]);
        // Nor do the checks of a finished work, which ask the host for its base.
        assert!(wait(&c, &part, true)?.is_null());
        note(&c, "a", Step::Start, WHY, now())?;
        assert!(wait(&c, &part, true)?.is_object());
        Ok(())
    }
    #[test]
    fn one_launch_at_a_time_finds_out_whether_it_is_over() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let t = json!({"project":"a","state":"open"});
        let me = std::process::id() as i64;
        let launch = json!({"pid":me,"stamp":jobs::stamp(me),"at":now()});
        // Nothing to find out.
        probe(&c, &t, false, &launch)?;
        assert!(wait(&c, &t, false)?.is_null());
        note(&c, "a", Step::Start, WHY, now())?;
        assert!(wait(&c, &t, false)?.is_object());
        due(&c, Step::Start, json!({}))?;
        assert!(wait(&c, &t, false)?.is_null());
        probe(&c, &t, false, &launch)?;
        assert!(wait(&c, &t, false)?.is_object());
        // A try that is gone, or that lasts for too long, holds back nobody.
        for other in [json!({"stamp":"another"}), json!({"at":now() - PROBE})] {
            let probe = launch.clone().with(other);
            due(&c, Step::Start, json!({"probe":probe}))?;
            assert!(wait(&c, &t, false)?.is_null());
        }
        Ok(())
    }
    #[test]
    fn a_question_holds_the_others_until_the_job_that_met_it_has_ended() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let t = json!({"project":"a","state":"open"});
        note(&c, "a", Step::Opening, "Claude Code startup", now())?;
        // However long it takes to say so on its ticket.
        due(&c, Step::Opening, json!({}))?;
        assert!(wait(&c, &t, false)?.is_object());
        let probe = read(&Step::Opening.place(&c, "a")?)["probe"].clone();
        let gone = probe.with(json!({"stamp":"another"}));
        due(&c, Step::Opening, json!({"probe":gone}))?;
        assert!(wait(&c, &t, false)?.is_null());
        Ok(())
    }
    #[test]
    fn a_file_cut_short_or_from_a_clock_ahead_holds_back_nobody() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let t = json!({"project":"a","state":"open"});
        let ahead = now() + 7_200_000;
        for text in ["", &json!({"tries":1,"said":ahead,"at":ahead}).to_string()] {
            atomic(Step::Start.place(&c, "a")?, text)?;
            assert!(wait(&c, &t, false)?.is_null() && waiting(&c)?.is_empty());
            // The next failure counts all the same.
            note(&c, "a", Step::Start, WHY, now())?;
            assert!(wait(&c, &t, false)?.is_object());
        }
        Ok(())
    }
}
