//! Native entry point. No external runtime is needed to open a workspace.
macro_rules! re {
    ($expression:literal) => {{
        static RE: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
        // Compiled once per call site even inside loops.
        #[allow(clippy::regex_creation_in_loops)]
        RE.get_or_init(|| regex::Regex::new($expression).expect("constant pattern"))
    }};
}
mod agent;
mod alerts;
mod chat;
mod client;
mod commands;
mod common;
mod config;
mod continuation;
mod desk;
mod dossier;
mod express;
mod forge;
mod gates;
mod git;
mod hooks;
mod intent;
mod ipc;
mod jobs;
mod lead;
mod mcp;
mod notify;
mod peers;
mod process;
mod scope;
mod session;
mod short;
mod store;
mod topics;
mod usage;
mod views;
mod web;
use common::*;

fn main() {
    // Inherited by all processes, including helpers created before authentication.
    unsafe {
        libc::umask(0o077);
    }
    if let Err(e) = run() {
        let message = if envvar("RELAIS_DEBUG").is_empty() {
            local_error(&e.to_string())
        } else {
            format!("{e:#}")
        };
        eprintln!("Relais · {message}");
        std::process::exit(1)
    }
}
fn run() -> Result<()> {
    commands::run(env::args().skip(1).collect())
}
#[cfg(test)]
mod tests;
