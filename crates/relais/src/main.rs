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
mod backlog;
mod chain;
mod chat;
mod client;
mod commands;
mod common;
mod config;
mod continuation;
mod desk;
mod dossier;
mod elsewhere;
mod express;
mod failures;
mod forge;
mod gates;
mod git;
mod halt;
mod handover;
mod hooks;
mod intent;
mod ipc;
mod jobs;
mod lead;
mod mcp;
mod moved;
mod notify;
mod peers;
mod process;
mod scope;
mod session;
mod short;
mod store;
mod strain;
mod tidy;
mod topics;
mod usage;
mod views;
mod web;
use common::*;

/// Set when the reader of our output left before the end (`… | head`).
static READER_LEFT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn main() {
    // Inherited by all processes, including helpers created before authentication.
    unsafe {
        libc::umask(0o077);
    }
    // Printing into a closed pipe is not a defect: end quietly, as a command
    // killed by SIGPIPE would, and still unwind so that helpers are stopped.
    let report = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let text = info.payload_as_str().unwrap_or_default();
        if text.starts_with("failed printing to std") && text.ends_with("(os error 32)") {
            READER_LEFT.store(true, std::sync::atomic::Ordering::Release)
        } else {
            report(info)
        }
    }));
    let done = std::panic::catch_unwind(|| {
        if let Err(e) = run() {
            let message = if envvar("RELAIS_DEBUG").is_empty() {
                local_error(&e.to_string())
            } else {
                format!("{e:#}")
            };
            eprintln!("Relais · {message}");
            std::process::exit(1)
        }
    });
    if done.is_err() {
        let left = READER_LEFT.load(std::sync::atomic::Ordering::Acquire);
        std::process::exit(if left { 141 } else { 101 })
    }
}
fn run() -> Result<()> {
    commands::run(env::args().skip(1).collect())
}
#[cfg(test)]
mod tests;
