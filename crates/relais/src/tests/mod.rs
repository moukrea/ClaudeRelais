mod worktrees;
use crate::{common::*, config::State};
pub(crate) fn isolated() -> Result<(tempfile::TempDir, State)> {
    let dir = tempfile::tempdir()?;
    let home = dir.path().join("State folder");
    let state = State {
        name: "local".into(),
        root: home.join("profiles/local"),
        home,
    };
    state.protect()?;
    Ok((dir, state))
}
mod bridge;
mod sessions;
