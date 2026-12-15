//! A terminal host identifies the foreground process group by its leader.
//! Keep the Relais supervisor alive for hooks, accounting and cleanup, but
//! let the actual Claude process own the Jaunt tab and keyboard signals.
use crate::{common::*, process};
use libc::{pid_t, STDIN_FILENO};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::process::{Child, ExitStatus};

fn foreground() -> pid_t {
    // SAFETY: this queries the controlling terminal of the current process.
    unsafe { libc::tcgetpgrp(STDIN_FILENO) }
}

fn give_terminal(group: pid_t) -> io::Result<()> {
    // Restoring the terminal from the background normally stops the caller.
    // Mask SIGTTOU locally for this ioctl only, leaving other threads and
    // the child with their original signal dispositions.
    unsafe {
        let mut mask = std::mem::zeroed();
        let mut prior = std::mem::zeroed();
        libc::sigemptyset(&mut mask);
        libc::sigaddset(&mut mask, libc::SIGTTOU);
        let code = libc::pthread_sigmask(libc::SIG_BLOCK, &mask, &mut prior);
        if code != 0 {
            return Err(io::Error::from_raw_os_error(code));
        }
        let changed = libc::tcsetpgrp(STDIN_FILENO, group);
        let error = (changed == -1).then(io::Error::last_os_error);
        libc::pthread_sigmask(libc::SIG_SETMASK, &prior, std::ptr::null_mut());
        error.map_or(Ok(()), Err)
    }
}

pub(crate) struct Interactive {
    child: Child,
    previous: Option<pid_t>,
}

impl Interactive {
    pub(crate) fn spawn(cmd: &mut Command) -> io::Result<Self> {
        let group = unsafe { libc::getpgrp() };
        let jaunt = process::jaunt().is_some()
            && io::stdin().is_terminal()
            && io::stdout().is_terminal()
            && foreground() == group;
        if jaunt {
            cmd.process_group(0);
            // Claude is no longer in the supervisor's process group. If the
            // supervisor dies, close this child just like a disconnected TTY.
            #[cfg(target_os = "linux")]
            unsafe {
                let parent = libc::getpid();
                cmd.pre_exec(move || {
                    if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGHUP, 0, 0, 0) < 0 {
                        return Err(io::Error::last_os_error());
                    }
                    if libc::getppid() != parent {
                        return Err(io::Error::from_raw_os_error(libc::ECHILD));
                    }
                    Ok(())
                });
            }
        }
        // Only transfer after a successful exec. A missing executable must
        // never leave the terminal attached to a process group that vanished.
        let mut child = cmd.spawn()?;
        if jaunt {
            if let Err(e) = give_terminal(child.id() as pid_t) {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e);
            }
        }
        Ok(Self {
            child,
            previous: jaunt.then_some(group),
        })
    }

    pub(crate) fn id(&self) -> pid_t {
        self.child.id() as pid_t
    }

    fn restore(&self) {
        if let Some(group) = self.previous {
            if foreground() == self.id() {
                let _ = give_terminal(group);
            }
        }
    }

    pub(crate) fn wait(mut self) -> io::Result<ExitStatus> {
        let Some(group) = self.previous else {
            return self.child.wait();
        };
        // The shell only waits for Relais. Propagate a real suspension so
        // Ctrl+Z and fg also work through the extra process group.
        loop {
            let mut status = 0;
            let pid = unsafe { libc::waitpid(self.id(), &mut status, libc::WUNTRACED) };
            if pid == -1 {
                let error = io::Error::last_os_error();
                if error.kind() == io::ErrorKind::Interrupted {
                    continue;
                }
                return Err(error);
            }
            if !libc::WIFSTOPPED(status) {
                return Ok(ExitStatus::from_raw(status));
            }
            // A fast child can read before tcsetpgrp and get SIGTTIN. Let
            // it retry now that it owns the terminal, without stopping us.
            if !matches!(libc::WSTOPSIG(status), libc::SIGTTIN | libc::SIGTTOU)
                || foreground() != pid
            {
                self.restore();
                unsafe { libc::raise(libc::SIGSTOP) };
                if foreground() == group {
                    give_terminal(pid)?;
                }
            }
            process::group_signal(self.child.id(), libc::SIGCONT);
        }
    }
}

impl Drop for Interactive {
    fn drop(&mut self) {
        self.restore();
    }
}
