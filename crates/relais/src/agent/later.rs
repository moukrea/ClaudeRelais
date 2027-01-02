//! A command of the project that gives no answer is played again later, by the
//! same job and without a model: what it needs was away, or this machine too busy
//! for it. Until then the ticket stays at work, and leaves its place to others.
use super::*;

/// How many minutes go by before each new try. The last wait comes again.
const WAITS: [i64; 5] = [5, 10, 20, 40, 60];
/// How many times a command that asks for it is played again: for a day.
const DAY: usize = 27;
/// The same for one that was cut: the work may be what hangs it.
const CUT: usize = 2;
/// How much longer than it needs the store is told to count on this job, so that
/// its history does not hold every wait.
const AHEAD: i64 = 4 * 3600;

/// How many times the commands of one step were played again.
#[derive(Default)]
pub(super) struct Tries {
    asked: usize,
    cut: usize,
}
impl Tries {
    /// How many minutes to wait before the next one, if there is one left.
    fn next(&mut self, asked: bool) -> Option<i64> {
        let (done, most) = if asked {
            (&mut self.asked, DAY)
        } else {
            (&mut self.cut, CUT)
        };
        let wait = WAITS[(*done).min(WAITS.len() - 1)];
        *done += 1;
        (*done <= most).then_some(wait)
    }
    fn all(&self) -> usize {
        self.asked.min(DAY) + self.cut.min(CUT) + 1
    }
}
impl Runner<'_> {
    /// Whether this job waits for an answer. Someone who waits for the job itself is
    /// told at once that there is none.
    pub(super) fn stays(&self) -> bool {
        self.agent || !self.by_hand && envvar("RELAIS_MANAGED") == "1"
    }
    /// Does a step that plays commands of the project, and again later as long as one
    /// of them gives no answer.
    pub(super) fn answered<T>(
        &mut self,
        mut step: impl FnMut(&mut Self) -> Result<T>,
    ) -> Result<T> {
        let mut tries = Tries::default();
        loop {
            match step(self) {
                Err(e) => self.later(&mut tries, e)?,
                done => return done,
            }
        }
    }
    /// Waits for the time to play again a command that gave no answer. What stopped
    /// the step comes back when it is something else, or when nothing is left to try.
    pub(super) fn later(&mut self, tries: &mut Tries, e: anyhow::Error) -> Result<()> {
        let mut said = e.downcast::<gates::Silence>()?;
        let (mut clean, mut also) = (true, String::new());
        if let Some(commit) = &said.saved {
            // Whoever hands in their own work may have written some of what is there.
            if !self.by_hand {
                also = swept(self.c, &self.w)?
            }
            clean = git::holds(&self.w, commit)?;
            also += &strays(&said, &self.w)
        }
        let wait = (clean && self.stays()).then(|| tries.next(said.asked));
        let Some(wait) = wait.flatten() else {
            said.text += &(self.left_with(tries, &said) + &also);
            return Err(said.into());
        };
        let wait = wait * jobs::pause();
        let (c, id, at) = (self.c, self.t.s("id").to_owned(), now() + wait);
        // In a conversation, the screen is the one of Claude Code.
        if session::LEAD_PORTAL.get().is_none() {
            let text = format!("{}{}", said.text, tr(" · tried again at "));
            let _ = writeln!(io::stderr(), "Relais · {text}{}{also}", backlog::clock(at));
        }
        let _shown = gates::awaits(c, &id, &said, at)?;
        self.holds(at)?;
        // Another ticket may have the place of this one and its turn to deliver.
        let (lane, seated) = (self.lane.take().is_some(), jobs::seated(c, &id)?);
        if seated {
            jobs::leave(c, &id)?
        }
        let timer = Instant::now();
        // The clock may be set, and the time of this process stops with the machine.
        while now() < at && timer.elapsed() < Duration::from_millis(wait as u64) {
            let step = (at - now()).clamp(1, jobs::pause());
            forge::rest(&self.stop, Duration::from_millis(step as u64))?;
            // A shared store is asked by the pulse of this job.
            if c.local() {
                self.still()?
            }
        }
        if seated {
            jobs::back(c, &id, &self.stop)?
        }
        if lane {
            self.lane = Some(self.turn()?)
        }
        self.still()?;
        // Nobody works there meanwhile: what has changed is for a person to look at.
        if let Some(commit) = &said.saved {
            git::assert_clean(self.c, &self.w, commit)?
        }
        Ok(())
    }
    /// A work that was handed in is whole in its last commit: what its checks have left
    /// beside it, stopped in the middle, is no part of it.
    pub(super) fn clears(&self) {
        if self.by_hand || !handed_in(&self.w) {
            return;
        }
        if let Ok(text) = swept(self.c, &self.w) {
            let quiet = text.is_empty() || session::LEAD_PORTAL.get().is_some();
            if !quiet {
                let _ = writeln!(io::stderr(), "Relais · {}", text.trim());
            }
        }
    }
    /// What whoever is told that there was no answer reads after it: how many times
    /// it was asked, and how to ask again.
    fn left_with(&self, tries: &Tries, said: &gates::Silence) -> String {
        let mut text = String::new();
        if self.stays() {
            text = format!("{}{}", tr(" · tries: "), tries.all())
        }
        // Their own work is still in their hands.
        if !self.keeps(said) {
            // Work that is not as it was handed in is not checked again.
            let same = self.t["state"] != "working" || git::stands(&self.w).unwrap_or(false);
            let (way, hand) = match self.t.s("state") {
                "approval" => ("sync", ""),
                _ if self.w.has("handed") && same => ("recheck", ""),
                // Once approved, it is the delivery that goes on.
                "working" if self.t["claim"].b("manual") => ("go", " --manual"),
                _ => ("go", ""),
            };
            text += &format!(" · claude-relais {way} {}{hand}", self.t.s("id"))
        }
        text
    }
    /// Whether work done by hand stays with whoever hands it in: a command of the
    /// project only asked for another time.
    pub(super) fn keeps(&self, said: &gates::Silence) -> bool {
        self.by_hand && said.asked && self.t["state"] == "working"
    }
    /// Whether the ticket is still for this job, read again.
    fn still(&mut self) -> Result<()> {
        if self.t["state"] != "approval" {
            return self.ownership();
        }
        let awaited = self.surely(Self::awaited)?;
        check!(awaited, 409, "Ticket changed. Stopping execution.");
        Ok(())
    }
    /// The store knows until when this delivery asks nothing of anyone. This wait
    /// may outlast that time.
    fn holds(&mut self, at: i64) -> Result<()> {
        let point = &self.t["point"];
        let needs = at + self.patience() * 1000;
        if point["kind"] != "forge" || !point.has("until") || point.i("until") >= needs {
            return Ok(());
        }
        let lasts = ((needs - now()) / 1000 + AHEAD).min(172_800);
        let body = json!({"sha":self.t["evidence"]["sha"],"text":point["text"],"lasts":lasts});
        let step = if self.t["state"] == "landing" {
            "rest"
        } else {
            "note"
        };
        // Without the store, it asks for someone a little early.
        or_away(self.set(step, body), ())
    }
}

/// Whether the last commit of a worktree is the work that was handed in.
pub(super) fn handed_in(w: &V) -> bool {
    let sha = git::handed(w);
    !sha.is_empty() && git::at(tree(w), "HEAD").is_ok_and(|head| head == sha)
}
/// A command that is cut, or that gives up, leaves files that it takes away when it ends
/// well. The next commit would save them as a part of the work. Says where they are now.
pub(super) fn swept(c: &State, w: &V) -> Result<String> {
    let text = tr("Files left in the worktree were taken out of it. To see them: git show ");
    let left = git::sweep(c, w)?;
    Ok(left.map_or_else(String::new, |sha| format!("\n{text}{}", cut(&sha, 12))))
}
/// What stopped a command, with the names of what it has left in the worktree: whoever
/// has the work in hand would hand that in with the rest.
pub(crate) fn beside(e: anyhow::Error, w: &V) -> anyhow::Error {
    match e.downcast::<gates::Silence>() {
        Ok(mut said) => {
            said.text += &strays(&said, w);
            said.into()
        }
        Err(e) => e,
    }
}
/// What is in a worktree since its work was saved.
fn strays(said: &gates::Silence, w: &V) -> String {
    let files = said.saved.as_ref().map(|_| git::touched(tree(w)));
    let files = files.and_then(Result::ok).unwrap_or_default().into_iter();
    let names = files.map(|(_, name, _)| name).collect::<Vec<_>>();
    if names.is_empty() {
        return String::new();
    }
    let text = tr("In the worktree since then: ");
    let then = tr(". Remove what is not part of your change.");
    format!("\n{text}{}{then}", listed(&names))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_command_is_played_again_for_a_day_and_less_when_it_was_cut() {
        let mut tries = Tries::default();
        let waits = std::iter::from_fn(|| tries.next(true)).collect::<Vec<_>>();
        assert_eq!(waits[..6], [5, 10, 20, 40, 60, 60]);
        let hours = waits.iter().sum::<i64>() / 60;
        assert!((24..26).contains(&hours), "{hours}");
        // What was cut has its own tries.
        let cut = std::iter::from_fn(|| tries.next(false)).collect::<Vec<_>>();
        assert_eq!(cut, [5, 10]);
        assert_eq!(tries.all(), waits.len() + cut.len() + 1);
    }
}
