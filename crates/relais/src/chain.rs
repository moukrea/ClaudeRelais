//! Tickets that change the same files, each built on the one before. The next
//! one starts as soon as the work of a ticket is reviewed, and the last one lands
//! them all: one full check and one delivery, where each would wait for its own.
use crate::{
    agent,
    backlog::{self, shares},
    client::Client,
    commands::init,
    common::*,
    config::State,
    desk::service,
    dossier::unheard,
    forge,
    git::{self, Under},
    jobs,
};

/// What a ticket says while it waits for another one to land with, then once
/// that one takes it along.
pub(crate) const WAITS: &str =
    "Ready. It lands together with another ticket that changes the same files.";
pub(crate) const LEAVES: &str = "On its way with another ticket, which holds its work.";
/// For how long it says so, in seconds. Its device says it again if it has to.
pub(crate) const LASTS: i64 = 24 * 3600;
/// The latest full checks that tell how often they fail, and the fewest that do.
const LATEST: usize = 20;
const ENOUGH: usize = 10;

/// Whether a ticket waits for another one to land with. It keeps its files then.
pub(crate) fn holds(t: &V) -> bool {
    backlog::rests(t) && t["point"].b("holds") && t["point"].i("until") > now()
}
/// The same, or another one already takes it along.
pub(crate) fn linked(t: &V) -> bool {
    backlog::rests(t) && (t["point"].b("holds") || t["point"].has("with"))
}
fn ends(c: &State, project: &str) -> PathBuf {
    c.root.join("checks").join(project)
}
/// Keeps how a full check of a project ended here: one character for each.
pub(crate) fn checked(c: &State, project: &str, passed: bool) {
    let file = ends(c, project);
    let keep = || -> Result<()> {
        private_dir(file.parent().context("Missing directory")?)?;
        let mut file = fs::OpenOptions::new()
            .append(true)
            .create(true)
            .open(&file)?;
        Ok(file.write_all(if passed { b"." } else { b"F" })?)
    };
    // A chain is only shorter for lack of it.
    let _ = keep();
}
/// How many tickets may land together. Left to Relais, three where the full
/// check rarely fails, and two elsewhere: one that fails holds them all.
pub(crate) fn most(c: &State, project: &str, r: &V) -> usize {
    let asked = r.i("chain");
    if asked > 0 {
        return asked as usize;
    }
    let all = fs::read(ends(c, project)).unwrap_or_default();
    let latest = &all[all.len().saturating_sub(LATEST)..];
    let failed = latest.iter().filter(|end| **end == b'F').count();
    if latest.len() >= ENOUGH && failed * 10 <= latest.len() {
        3
    } else {
        2
    }
}
/// Whether the tickets of a project land together on this device: its service
/// starts them, the checks approve them, and the full check is not the one that
/// each of them runs.
pub(crate) fn may(
    c: &Client,
    project: &str,
    r: &V,
    me: impl FnOnce() -> Result<V>,
) -> Result<bool> {
    let (check, full) = (r.s("check"), r.s("regression"));
    let apart = !check.is_empty() && !full.is_empty() && check != full;
    if !apart || !r.b("autoStart") || most(c, project, r) < 2 || !service::runs(c) {
        return Ok(false);
    }
    let me = me()?;
    // Where its setting alone lets a change land, the store keeps no approval,
    // and nothing would take up again what was left at rest.
    let ruled = init::by_checks(&me, project) && backlog::lands(&me, project, r);
    Ok(me.b("chains") && ruled)
}
/// Whether the work of a ticket can land with that of another one: an agent does
/// it on the plain path, and its checks are enough to judge it.
pub(crate) fn joins(t: &V, r: &V) -> bool {
    agent::plain(t, r)
        && matches!(t.s("proof"), "command" | "regression")
        && !t.has("bundle")
        && !t.has("workspacePlan")
}
/// The tickets that one was built on and that had not landed then, the nearest
/// first. Its worktree knows of what was withdrawn since, and the store does not.
pub(crate) fn below(c: &State, t: &V) -> Result<Vec<String>> {
    let w = git::read(c, t.s("id"))?;
    Ok(strings(if w.is_object() {
        &w["on"]["ids"]
    } else {
        &t["on"]
    }))
}
/// How the tickets that another one was built on stand now.
#[derive(Default)]
pub(crate) struct Footing {
    /// The nearest of them that has not landed, and those under it.
    pub under: Under,
    /// That one is still at work, or has to do it again on what is left under it:
    /// whatever is built on it waits.
    pub waits: bool,
    /// The nearest of them that has landed, and with it those under it.
    pub landed: Option<V>,
}
/// Whether a ticket was withdrawn, or is no longer for this device to do, as one
/// that is delivered: what it changed is not to land with another one.
pub(crate) fn given_back(c: &Client, t: &V) -> bool {
    matches!(t.s("state"), "open" | "retired") || t["claim"]["device"] != c.device()
}
/// How these tickets stand for the one built on them, that `own` names.
pub(crate) fn footing(
    c: &Client,
    own: &str,
    ids: &[String],
    look: &dyn Fn(&str) -> Result<V>,
) -> Result<Footing> {
    let mut on = Footing::default();
    for id in ids {
        let one = look(id)?;
        if one["state"] == "delivered" {
            on.landed = Some(one);
            break;
        }
        if given_back(c, &one) {
            on.under.gone.push(id.clone());
            continue;
        }
        let (w, mut under) = (git::read(c, id)?, below(c, &one)?);
        let rest = footing(c, own, &under, look)?;
        // It may be on its way with this very ticket.
        let still = holds(&one) || linked(&one) && one["point"]["with"] == own;
        on.waits = !still || rest.waits || stale(&w, &rest);
        under.insert(0, id.clone());
        on.under.sha = one["evidence"].s("sha").into();
        on.under.ids = under;
        break;
    }
    Ok(on)
}
/// The ticket that a finished one is built on and waits for, when that one does
/// not go on by itself: a person has stopped it, or is awaited.
pub(crate) fn held<'a>(c: &Client, t: &V, tickets: &'a [V]) -> Result<Option<&'a V>> {
    if !holds(t) && (t["state"] != "approval" || t["point"]["kind"] != "forge") {
        return Ok(None);
    }
    let under = below(c, t)?;
    let stopped = |one: &&V| {
        under.iter().any(|id| one["id"] == **id)
            && one["state"] != "open"
            && !linked(one)
            && !active(one)
    };
    Ok(tickets.iter().find(stopped))
}
/// Whether all that a work was built on has landed, as this work has it. In any
/// other form, what was taken out of it since would come back with this one.
pub(crate) fn landed(w: &V, on: &Footing) -> bool {
    let same = |one: &V| one["evidence"]["sha"] == w["on"]["sha"];
    on.under.gone.is_empty() && on.landed.as_ref().is_some_and(same)
}
/// Whether work has to go on from what is left of what it was built on. What has
/// landed comes with the base.
pub(crate) fn stale(w: &V, on: &Footing) -> bool {
    !on.waits && !landed(w, on) && w["on"].s("sha") != on.under.sha
}
/// Whether a ticket gets to its delivery with no word from a person, or has its
/// request open: the host says what becomes of it.
fn goes_on(c: &Client, t: &V) -> Result<bool> {
    let alone = matches!(t["point"].s("kind"), "" | "forge");
    Ok(alone && (active(t) || t["state"] == "approval") || jobs::taken(c, t.s("id"))?)
}
/// Whether the work of a ticket stopped here is on its base already: only its
/// deployment is left, and nobody runs that again unasked.
fn there(c: &Client, t: &V) -> Result<bool> {
    // Its host has merged it: this clone may not know that base yet.
    if t["point"]["text"] == forge::DEPLOYS {
        return Ok(true);
    }
    let (w, sha) = (git::read(c, t.s("id"))?, t["evidence"].s("sha"));
    if !w.is_object() || sha.is_empty() {
        return Ok(false);
    }
    let dir = git::source(&w);
    git::carried(dir, sha, &git::tip(dir, w.s("baseRef"), &w)?)
}
/// Whether another ticket of this list, built on this one, is still to come. One
/// that has just been launched from it has not told the store.
pub(crate) fn carried(c: &Client, own: &V, tickets: &[V]) -> Result<bool> {
    let id = own.s("id");
    for t in tickets.iter().filter(|t| t["id"] != own["id"]) {
        let on = if t.has("claim") {
            below(c, t)?.iter().any(|on| on == id)
        } else {
            t["state"] == "open" && shares(t, own)
        };
        if on && goes_on(c, t)? {
            return Ok(true);
        }
    }
    Ok(false)
}
/// The ticket at rest that a new one may start from: it has all that the new one
/// would change beside it, and nothing is built on it yet.
pub(crate) fn top<'a>(c: &Client, r: &V, t: &V, tickets: &'a [V]) -> Result<Option<&'a V>> {
    let resting = tickets.iter().filter(|x| holds(x)).collect::<Vec<_>>();
    let met = resting.iter().filter(|x| shares(t, x)).collect::<Vec<_>>();
    if met.is_empty() || !joins(t, r) || !git::read(c, t.s("id"))?.is_null() {
        return Ok(None);
    }
    for one in resting
        .iter()
        .filter(|x| x["claim"]["device"] == c.device())
    {
        let under = below(c, one)?;
        let has = |x: &V| x["id"] == one["id"] || under.iter().any(|id| x["id"] == **id);
        let whole = under
            .iter()
            .all(|id| resting.iter().any(|x| x["id"] == **id));
        if whole
            && met.iter().all(|x| has(x))
            && under.len() + 2 <= most(c, t.s("project"), r)
            && !carried(c, one, tickets)?
        {
            return Ok(Some(one));
        }
    }
    Ok(None)
}
/// Whether someone has added a note that the session of a ticket at rest did not
/// read. Its thread is only asked for once the ticket has changed.
fn noted(c: &Client, t: &V) -> Result<bool> {
    let mut w = git::read(c, t.s("id"))?;
    if w["rested"] == t["rev"] {
        return Ok(false);
    }
    if unheard(&c.get(t.s("id"))?, w["told"].as_i64()) > 0 {
        return Ok(true);
    }
    if w.is_object() {
        w["rested"] = t["rev"].clone();
        git::save(c, &w)?
    }
    Ok(false)
}
/// Whether a ticket at rest has nothing left to wait for. Then it is delivered
/// by itself, closed with the one that took it along, or done again on what is
/// left under it. One that Git cannot tell, as when its clone has moved, waits:
/// it holds up no other.
pub(crate) fn due(c: &Client, t: &V, tickets: &[V]) -> Result<bool> {
    free(c, t, tickets).or_else(|e| if agent::away(&e) { Err(e) } else { Ok(false) })
}
fn free(c: &Client, t: &V, tickets: &[V]) -> Result<bool> {
    let point = &t["point"];
    let listed = |id: &str| tickets.iter().find(|one| one["id"] == id);
    let along = match point.s("with") {
        "" if point.i("until") <= now() || noted(c, t)? => return Ok(true),
        "" => None,
        with => match listed(with) {
            Some(one) if goes_on(c, one)? => Some(one),
            Some(one) => return Ok(!there(c, one)?),
            // Out of the list, that one has landed or was given up.
            None => return Ok(true),
        },
    };
    let look = |id: &str| listed(id).map_or_else(|| c.ticket(id), |one| Ok(one.clone()));
    let on = footing(c, t.s("id"), &below(c, t)?, &look)?;
    let again = stale(&git::read(c, t.s("id"))?, &on);
    Ok(!on.waits
        && match along {
            // The one that takes it along waits until it has gone on from what is
            // left under it, unless the base already has them both.
            Some(one) => again && !there(c, one)?,
            None => again || !carried(c, t, tickets)?,
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    const A: &str = "R-AAAAAAAAAA";
    const B: &str = "R-BBBBBBBBBB";
    const C: &str = "R-CCCCCCCCCC";
    const D: &str = "R-DDDDDDDDDD";
    /// A ticket that was launched, as the store lists it.
    fn ticket(id: &str, scope: &[&str], more: V) -> V {
        let own = json!({"id":id,"project":"shop","state":"open","rev":1,"started":true});
        own.with(json!({"scope":scope,"proof":"command"}))
            .with(more)
    }
    /// The same at work on this device, on what those have done.
    fn working(c: &Client, id: &str, scope: &[&str], on: &[&str]) -> Result<V> {
        let under = on.first().copied().unwrap_or_default();
        private_dir(&c.root.join("jobs").join(id))?;
        let w = json!({"id":id,"rested":1,"on":{"ids":on,"sha":under}});
        git::save(c, &w)?;
        let claim = json!({"device":c.device()});
        Ok(ticket(id, scope, json!({"state":"working","claim":claim})))
    }
    /// The same at rest. Its name also stands for its commit.
    fn resting(c: &Client, id: &str, scope: &[&str], on: &[&str]) -> Result<V> {
        let point = json!({"kind":"forge","holds":true,"until":now()+60_000});
        let more = json!({"state":"landing","point":point,"evidence":{"sha":id}});
        Ok(working(c, id, scope, on)?.with(more))
    }
    fn client() -> Result<(tempfile::TempDir, Client)> {
        let (tmp, state) = crate::tests::isolated()?;
        Ok((tmp, Client::connect(state, None)?))
    }
    #[test]
    fn work_goes_on_from_what_is_left_of_what_it_was_built_on() -> Result<()> {
        let (_tmp, c) = client()?;
        let own = json!({"on":{"sha":B}});
        let (a, b) = (
            resting(&c, A, &["a.txt"], &[])?,
            resting(&c, B, &["a.txt"], &[A])?,
        );
        let seen = |a: V, b: V| -> Result<(bool, bool, Vec<String>, Vec<String>)> {
            let look = |id: &str| Ok(if id == A { a.clone() } else { b.clone() });
            let on = footing(&c, C, &[B.into(), A.into()], &look)?;
            Ok((on.waits, stale(&own, &on), on.under.ids, on.under.gone))
        };
        let with = |t: &V, more: V| t.clone().with(more);
        let is = |state: &str| json!({ "state": state });
        let names = |ids: &[&str]| ids.iter().map(|id| id.to_string()).collect::<Vec<_>>();
        let both = names(&[B, A]);
        let still = (false, false, both.clone(), vec![]);
        let waits = (true, false, both, vec![]);
        assert_eq!(seen(a.clone(), b.clone())?, still);
        // The one below has landed, and the nearest one is as it was.
        assert_eq!(seen(with(&a, is("delivered")), b.clone())?, still);
        // At work again, corrected or withdrawn: the nearest one goes on first.
        for below in [
            is("working"),
            json!({"evidence":{"sha":"1"}}),
            is("retired"),
        ] {
            assert_eq!(seen(with(&a, below.clone()), b.clone())?, waits, "{below}");
        }
        // Once the nearest one is withdrawn, the one below it is what is left.
        for near in [is("retired"), is("open"), json!({"claim":{"device":"1"}})] {
            let left = (false, true, names(&[A]), names(&[B]));
            assert_eq!(seen(a.clone(), with(&b, near.clone()))?, left, "{near}");
        }
        let landed = (false, false, vec![], vec![]);
        assert_eq!(seen(a.clone(), with(&b, is("delivered")))?, landed);
        // Landed in another form, it is not what this work has of it.
        let other = json!({"state":"delivered","evidence":{"sha":"1"}});
        let again = (false, true, vec![], vec![]);
        assert_eq!(seen(a.clone(), with(&b, other.clone()))?, again);
        assert_eq!(seen(with(&a, other), b.clone())?, waits);
        let left = (false, true, vec![], names(&[B]));
        let first = with(&a, is("delivered"));
        assert_eq!(seen(first, with(&b, is("retired")))?, left);
        // On its way with this very ticket, it changes no more.
        let goes = |with: &str| json!({"point":{"kind":"forge","with":with}});
        assert_eq!(seen(a.clone(), with(&b, goes(C)))?, still);
        assert_eq!(seen(a, with(&b, goes(D)))?, waits);
        Ok(())
    }
    #[test]
    fn a_ticket_starts_from_the_last_one_that_has_all_it_changes() -> Result<()> {
        let (_tmp, c) = client()?;
        let from = |t: &V, chain: i64, tickets: &[&V]| -> Result<Option<String>> {
            let all = tickets.iter().map(|t| (*t).clone()).collect::<Vec<_>>();
            let one = top(&c, &json!({ "chain": chain }), t, &all)?;
            Ok(one.map(|one| one.s("id").to_owned()))
        };
        let (a, b) = (
            resting(&c, A, &["a.txt"], &[])?,
            resting(&c, B, &["a.txt"], &[A])?,
        );
        let next = ticket(C, &["a.txt"], json!({}));
        assert_eq!(from(&next, 3, &[&a, &next])?.as_deref(), Some(A));
        assert_eq!(from(&next, 3, &[&a, &b, &next])?.as_deref(), Some(B));
        // That would make three of them.
        assert_eq!(from(&next, 2, &[&a, &b, &next])?, None);
        // Nor does it start beside another one that has some of its files.
        let other = resting(&c, D, &["d.txt"], &[])?;
        let wide = ticket(C, &["a.txt", "d.txt"], json!({}));
        assert_eq!(from(&wide, 3, &[&a, &other])?, None);
        // What has its own tests to show first lands by itself.
        let tests = next.clone().with(json!({"proof":"tests"}));
        assert_eq!(from(&tests, 3, &[&a])?, None);
        let far = a.clone().with(json!({"claim":{"device":"1"}}));
        assert_eq!(from(&next, 3, &[&far])?, None);
        // Another one goes on from it, unless it waits for a person.
        let taken = working(&c, B, &["a.txt"], &[A])?;
        assert_eq!(from(&next, 3, &[&a, &taken])?, None);
        let asks = taken.with(json!({"state":"paused","point":{"kind":"question"}}));
        assert_eq!(from(&next, 3, &[&a, &asks])?.as_deref(), Some(A));
        // Work that has begun stays where it began.
        working(&c, C, &["a.txt"], &[])?;
        assert_eq!(from(&next, 3, &[&a])?, None);
        Ok(())
    }
    #[test]
    fn a_ticket_at_rest_is_taken_up_once_nothing_is_to_come() -> Result<()> {
        let (_tmp, c) = client()?;
        let a = resting(&c, A, &["a.txt"], &[])?;
        let due = |t: &V, others: &[&V]| {
            let all = others.iter().map(|t| (*t).clone()).collect::<Vec<_>>();
            due(&c, t, &[vec![t.clone()], all].concat())
        };
        let next = working(&c, B, &["a.txt"], &[A])?;
        assert!(!due(&a, &[&next])?);
        assert!(due(&a, &[])?);
        // Launched and not started, it is not built on it yet.
        assert!(due(&a, &[&ticket(C, &["a.txt"], json!({}))])?);
        let stopped = json!({"state":"paused","point":{"kind":"question"}});
        assert!(due(&a, &[&next.clone().with(stopped.clone())])?);
        let late = json!({"point":{"kind":"forge","holds":true,"until":now()-1}});
        assert!(due(&a.clone().with(late), &[&next])?);
        // Taken along, it waits for that one, as long as it is on its way.
        let along = json!({"kind":"forge","with":C,"until":now()+60_000});
        let along = a.with(json!({ "point": along }));
        let last = ticket(C, &["a.txt"], json!({"state":"landing"}));
        assert!(!due(&along, &[&last])?);
        assert!(due(&along, &[&last.clone().with(stopped.clone())])?);
        assert!(due(&along, &[])?);
        // That one waits for it to go on without what was withdrawn under it.
        let two = resting(&c, D, &["a.txt"], &[A])?;
        let two = two.with(json!({ "point": along["point"] }));
        assert!(!due(&two, &[&along, &last])?);
        assert!(!due(&two, &[&along.clone().with(stopped), &last])?);
        let gone = along.with(json!({"state":"retired"}));
        assert!(due(&two, &[&gone, &last])?);
        // Once it has landed, nothing is taken out any more.
        let lands = json!({"point":{"kind":"forge","text":forge::DEPLOYS}});
        assert!(!due(&two, &[&gone, &last.with(lands)])?);
        // What is built on it waits for it, and then for nothing else.
        let top = resting(&c, B, &["a.txt"], &[A])?;
        let low = resting(&c, A, &["a.txt"], &[])?;
        assert!(due(&top, &[&low])?);
        let again = low.clone().with(json!({"state":"working"}));
        assert!(!due(&top, &[&again])?);
        // Only whoever has stopped that one can tell what becomes of both.
        let stopped = low.with(json!({"state":"paused","point":{"kind":"pause"}}));
        assert!(!due(&top, &[&stopped])?);
        let all = [top.clone(), stopped];
        assert_eq!(held(&c, &top, &all)?.map(|one| one.s("id")), Some(A));
        assert!(held(&c, &top, &[top.clone(), again])?.is_none());
        Ok(())
    }
    #[test]
    fn a_ticket_whose_clone_is_gone_holds_up_no_other() -> Result<()> {
        let (_tmp, c) = client()?;
        let along = json!({"kind":"forge","with":B,"until":now()+60_000});
        let own = resting(&c, A, &["a.txt"], &[])?.with(json!({ "point": along }));
        let mut last = working(&c, B, &["a.txt"], &[A])?;
        last.merge(json!({"state":"paused","point":{"kind":"return"},"evidence":{"sha":B}}));
        let w = git::read(&c, B)?.with(json!({"repo":"/nowhere","baseRef":"refs/heads/main"}));
        git::save(&c, &w)?;
        assert!(there(&c, &last).is_err());
        assert!(!due(&c, &own, &[own.clone(), last])?);
        Ok(())
    }
    #[test]
    fn a_chain_is_longer_where_the_full_check_rarely_fails() -> Result<()> {
        let (_tmp, c) = crate::tests::isolated()?;
        let (auto, set) = (json!({"chain":0}), json!({"chain":4}));
        let most = |r: &V| most(&c, "shop", r);
        assert_eq!((most(&auto), most(&set)), (2, 4));
        for _ in 0..9 {
            checked(&c, "shop", true)
        }
        // Too few to tell.
        assert_eq!(most(&auto), 2);
        checked(&c, "shop", false);
        assert_eq!(most(&auto), 3);
        checked(&c, "shop", false);
        assert_eq!(most(&auto), 2);
        // Only the latest ones count.
        for _ in 0..20 {
            checked(&c, "shop", true)
        }
        assert_eq!((most(&auto), most(&json!({"chain":1}))), (3, 1));
        Ok(())
    }
}
