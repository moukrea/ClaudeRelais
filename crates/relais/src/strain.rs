//! How hard this machine is pressed, as its kernel measures it: the share of
//! the time that some work has waited for a processor, or for memory. The load
//! average says less: what waits for a disk counts in it all the same.
use crate::{common::*, config::State};

/// A machine short of memory slows all it runs down long before it is as short
/// of processors: each percent of it counts for four.
const MEMORY: i64 = 4;

fn measured(what: &str) -> io::Result<String> {
    let test = env::var_os("RELAIS_TEST_PRESSURE").map(PathBuf::from);
    let folder = test.unwrap_or_else(|| "/proc/pressure".into());
    fs::read_to_string(folder.join(what))
}
/// The share of the last minute, in percent, that some work has waited. A
/// kernel that does not measure it holds nothing back.
fn waited(what: &str) -> f64 {
    share(&measured(what).unwrap_or_default())
}
fn share(text: &str) -> f64 {
    let some = text.lines().find_map(|line| line.strip_prefix("some "));
    let mut words = some.unwrap_or_default().split_whitespace();
    let minute = words.find_map(|word| word.strip_prefix("avg60="));
    minute.and_then(|share| share.parse().ok()).unwrap_or(0.)
}
/// What this machine is short of for a new ticket, as a person reads it, or
/// nothing while it has room.
pub(crate) fn short(c: &State) -> Result<Option<String>> {
    let most = c.recipe("")?.i("maxPressure");
    Ok(lacks(waited("cpu"), waited("memory"), most))
}
/// What holds new tickets back on this machine, if anything can.
pub(crate) fn limit(c: &State) -> Result<String> {
    let most = c.recipe("")?.i("maxPressure");
    Ok(if most == 0 {
        tr("holds no new ticket back").into()
    } else if measured("cpu").is_err() {
        tr("not measured by this kernel: holds no new ticket back").into()
    } else {
        format!(
            "{}{most}{}",
            tr("holds new tickets back above "),
            l("%", " %")
        )
    })
}
fn lacks(processors: f64, memory: f64, most: i64) -> Option<String> {
    let rows = [
        (
            " of the time without a free processor, limit ",
            processors,
            most,
        ),
        (
            " of the time short of memory, limit ",
            memory,
            most / MEMORY,
        ),
    ];
    let over = rows
        .into_iter()
        .filter(|(_, share, most)| *share > *most as f64);
    let sign = l("%", " %");
    let said = over.map(|(text, share, most)| format!("{share:.0}{sign}{}{most}{sign}", tr(text)));
    let said = said.collect::<Vec<_>>();
    (most > 0 && !said.is_empty()).then(|| said.join(", "))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_kernel_says_how_long_work_has_waited() {
        let text = "some avg10=1.00 avg60=35.27 avg300=49.56 total=12\nfull avg10=0.00 avg60=9.00 avg300=0.00 total=3\n";
        assert_eq!(share(text), 35.27);
        // No such file, or another form of it.
        for text in ["", "full avg60=90.00", "some avg60=much"] {
            assert_eq!(share(text), 0.)
        }
    }
    #[test]
    fn a_machine_lacks_processors_or_memory() {
        let lacks = |processors, memory, most| lacks(processors, memory, most).unwrap_or_default();
        assert_eq!(lacks(80., 20., 80), "");
        let busy = "95% of the time without a free processor, limit 80%";
        let full = "31% of the time short of memory, limit 20%";
        assert_eq!(lacks(95.4, 3., 80), busy);
        assert_eq!(lacks(20., 31., 80), full);
        assert_eq!(lacks(95.4, 31., 80), format!("{busy}, {full}"));
        // Told not to look at it.
        assert_eq!(lacks(100., 100., 0), "");
    }
}
