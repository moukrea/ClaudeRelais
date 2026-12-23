//! A session advertises only the methods for its role. Claude's stdio helper
//! forwards frames to a private socket. State and approvals stay in the CLI.
use crate::{
    common::*,
    ipc::{self, Socket},
    process::Cancel,
    session,
};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Condvar, Mutex, TryLockError};
type Ready = Arc<(Mutex<Option<Instant>>, Condvar)>;

pub(crate) fn tool(name: &str, description: &str, properties: V, required: &[&str]) -> V {
    json!({"name":name,"description":description,"inputSchema":{"type":"object","properties":properties,"required":required,"additionalProperties":false}})
}

/// A connection is written to by its own thread, and by a form opened at the
/// end of a turn. One line at a time.
type Output = Arc<Mutex<Socket>>;
fn write(output: &Output, data: &V) -> Result<()> {
    ipc::send(&mut output.lock().unwrap(), data)
}
/// How long a form stays open without an answer.
const FORM_LIMIT: Duration = Duration::from_secs(120);
/// What the person chose, or nothing when the client could not ask them.
fn choice_made(frame: &V, field: &str) -> Option<&'static str> {
    if frame.has("error") || !frame["result"].is_object() {
        return None;
    }
    Some(
        if frame["result"]["action"] == "accept" && frame["result"]["content"].b(field) {
            "approved"
        } else {
            "later"
        },
    )
}
fn closed(socket: &Socket) -> bool {
    use std::os::fd::AsRawFd;
    let mut byte = 0u8;
    let read = unsafe {
        libc::recv(
            socket.as_raw_fd(),
            (&raw mut byte).cast(),
            1,
            libc::MSG_PEEK | libc::MSG_DONTWAIT,
        )
    };
    read == 0
}
/// Claude's own connection. A form opened at the end of a turn belongs to no
/// tool call: its answer comes back here, read by the thread of that
/// connection.
#[derive(Default)]
struct Front {
    output: Mutex<Option<Output>>,
    answer: Mutex<V>,
    heard: Condvar,
    asking: AtomicBool,
}
impl Front {
    /// `left` tells that nobody waits for the answer any more.
    fn ask(
        &self,
        request: &V,
        field: &str,
        limit: Duration,
        left: impl Fn() -> bool,
    ) -> Result<&'static str> {
        let Some(output) = self.output.lock().unwrap().clone() else {
            return Ok("unavailable");
        };
        write(&output, request)?;
        let current = || {
            let now = self.output.lock().unwrap();
            now.as_ref().is_some_and(|now| Arc::ptr_eq(now, &output))
        };
        let end = Instant::now() + limit;
        let mut answer = self.answer.lock().unwrap();
        while answer["id"] != request["id"] {
            let rest = end.saturating_duration_since(Instant::now());
            if rest.is_zero() || left() || !current() {
                drop(answer);
                // Without a tool call to end, the client would leave the form open.
                write(
                    &output,
                    &json!({"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":request["id"],"reason":"timeout"}}),
                )?;
                return Ok("unavailable");
            }
            let pause = rest.min(Duration::from_millis(500));
            answer = self.heard.wait_timeout(answer, pause).unwrap().0;
        }
        Ok(choice_made(&answer.take(), field).unwrap_or("unavailable"))
    }
}
pub(crate) struct Form {
    allowed: bool,
    input: BufReader<Socket>,
    output: Output,
    pending: VecDeque<V>,
    request: V,
    front: Option<Arc<Front>>,
}
impl Form {
    pub(crate) fn available(&self) -> bool {
        self.allowed && !self.request.is_null()
    }
    /// Whether it opens as a reply ends, outside any tool call.
    pub(crate) fn at_end(&self) -> bool {
        self.front.is_some()
    }
    /// Whether the process that asked has left, interrupted by the person.
    pub(crate) fn gone(&self) -> bool {
        closed(self.input.get_ref())
    }
    /// Stops the work it asked for as soon as that process leaves. Drop the
    /// result once the work is over.
    pub(crate) fn watch(&self, stop: &Cancel) -> Result<mpsc::Sender<()>> {
        let socket = self.input.get_ref().try_clone()?;
        let stop = stop.clone();
        let (end, over) = mpsc::channel();
        std::thread::spawn(move || {
            while let Err(mpsc::RecvTimeoutError::Timeout) =
                over.recv_timeout(Duration::from_millis(500))
            {
                if closed(&socket) {
                    stop.stop();
                    break;
                }
            }
        });
        Ok(end)
    }
    fn ask_inner(&mut self, message: &str, approve: &str) -> Result<&'static str> {
        let id = format!("review-{}", uid());
        let field = format!("integrate_{}", &id[id.len() - 12..]);
        let params = json!({"message":message,"mode":"form","requestedSchema":{"type":"object","properties":{(&field):{"title":approve,"type":"boolean","default":false}},"required":[&field]}});
        let request =
            json!({"jsonrpc":"2.0","id":id,"method":"elicitation/create","params":params});
        if let Some(front) = &self.front {
            front.asking.store(true, Ordering::Release);
            let answer = front.ask(&request, &field, FORM_LIMIT, || self.gone());
            front.asking.store(false, Ordering::Release);
            return answer;
        }
        write(&self.output, &request)?;
        let start = Instant::now();
        while start.elapsed() < FORM_LIMIT && self.pending.len() < 128 {
            self.input.get_ref().set_read_timeout(Some(
                FORM_LIMIT
                    .saturating_sub(start.elapsed())
                    .max(Duration::from_millis(1)),
            ))?;
            let frame = ipc::frame(&mut self.input, 120000)?;
            if frame["method"] == "notifications/cancelled"
                && frame["params"]["requestId"] == self.request
            {
                break;
            }
            if frame.has("method") {
                self.pending.push_back(frame);
                continue;
            }
            // A reply is valid only on this connection, during this request.
            if frame["jsonrpc"] != "2.0" || frame["id"] != id {
                continue;
            }
            return Ok(choice_made(&frame, &field).unwrap_or("unavailable"));
        }
        Ok("unavailable")
    }
    pub fn ask(&mut self, message: &str, approve: &str) -> &'static str {
        if !self.available() {
            return "unavailable";
        }
        let result = self.ask_inner(message, approve);
        let _ = self.input.get_ref().set_read_timeout(None);
        result.unwrap_or("unavailable")
    }
}
/// The calls under way, and whom to tell when none is left.
#[derive(Default)]
struct Calls {
    running: AtomicUsize,
    idle: Mutex<Option<Box<dyn Fn() + Send>>>,
}
/// Longer than any check a project may configure. Without it, Claude Code
/// gives up on a call that stays silent for thirty minutes.
pub(crate) const CALL_LIMIT: u64 = 5 * 3600 * 1000;
/// Private to the Stop hook of the conversation. Claude never sees it: it is
/// not a tool, and only this user can reach the socket.
pub(crate) const TURN_END: &str = "relais/turn-end";
/// Private to the hook of the person's messages, like the one above.
pub(crate) const AT_ONCE: &str = "relais/at-once";
/// Private to the hook of the tool calls: the first one that names the worktree
/// a message was told of opens its ticket.
pub(crate) const OPEN: &str = "relais/open";
type Handler = Box<dyn FnMut(&str, &V, &mut Form) -> Result<V> + Send>;
struct Service {
    tools: Vec<V>,
    interactive: bool,
    ready: Ready,
    calls: Arc<Calls>,
    call: Mutex<Handler>,
    front: Arc<Front>,
}
impl Service {
    fn run(&self, name: &str, args: &V, id: &V, form: &mut Form) -> Result<V> {
        self.calls.running.fetch_add(1, Ordering::AcqRel);
        let result = (|| -> Result<V> {
            check!(
                matches!(name, TURN_END | AT_ONCE | OPEN)
                    || self.tools.iter().any(|t| t["name"] == name),
                403,
                "Tool outside this role"
            );
            check!(args.is_object());
            let start = Instant::now();
            let mut caller = loop {
                match self.call.try_lock() {
                    Ok(caller) => break caller,
                    Err(TryLockError::Poisoned(_)) => bail!("Tool unavailable in this session"),
                    // The thread that waits here is the one that reads the answer.
                    Err(TryLockError::WouldBlock) => check!(
                        !self.front.asking.load(Ordering::Acquire),
                        409,
                        "The person is answering a review. Call this again after it."
                    ),
                }
                // Behind a long call, their message goes to the model as usual.
                check!(
                    name != AT_ONCE || start.elapsed() < Duration::from_secs(2),
                    409
                );
                std::thread::sleep(Duration::from_millis(50));
            };
            form.request = id.clone();
            let value = caller(name, args, form);
            form.request = V::Null;
            value
        })();
        if self.calls.running.fetch_sub(1, Ordering::AcqRel) == 1 {
            if let Some(tell) = self.calls.idle.lock().unwrap().as_ref() {
                tell()
            }
        }
        result
    }
    fn dispatch(&self, msg: &V, form: &mut Form) -> V {
        let mut reply = json!({"jsonrpc":"2.0","id":msg["id"]});
        let p = &msg["params"];
        let result = match msg.s("method") {
            "initialize" => {
                let cap = &p["capabilities"]["elicitation"];
                form.allowed =
                    self.interactive && cap.is_object() && (cap.has("form") || *cap == json!({}));
                if form.allowed {
                    *self.front.output.lock().unwrap() = Some(form.output.clone());
                }
                json!({"protocolVersion":p["protocolVersion"].as_str().unwrap_or("2025-03-26"),"capabilities":{"tools":{}},"serverInfo":{"name":"claude-relais","version":env!("CARGO_PKG_VERSION")}})
            }
            "ping" => json!({}),
            "tools/list" => json!({"tools":self.tools}),
            "tools/call" => {
                let name = p.s("name");
                let empty = json!({});
                let args = p.get("arguments").unwrap_or(&empty);
                let result = self.run(name, args, &msg["id"], form);
                let error = result.is_err();
                let text = match result {
                    Err(e) => local_error(&e.to_string()),
                    Ok(V::String(s)) => s,
                    Ok(v) => v.to_string(),
                };
                json!({"content":[{"type":"text","text":excerpt(&text,6000)}],"isError":error})
            }
            AT_ONCE => self.run(AT_ONCE, p, &msg["id"], form).unwrap_or(json!({})),
            OPEN => self
                .run(OPEN, p, &msg["id"], form)
                .unwrap_or_else(|e| json!({"refused":local_error(&e.to_string())})),
            TURN_END => {
                form.allowed = self.front.output.lock().unwrap().is_some();
                form.front = Some(self.front.clone());
                match self.run(TURN_END, p, &msg["id"], form) {
                    Ok(v) => v,
                    Err(e) => {
                        json!({"systemMessage":format!("Relais · {}",one_line(&local_error(&e.to_string()),800))})
                    }
                }
            }
            _ => {
                reply["error"] = json!({"code":-32601,"message":tr("Unknown MCP method")});
                return reply;
            }
        };
        reply["result"] = result;
        reply
    }
    fn connection(&self, socket: Socket) -> Result<()> {
        socket.set_write_timeout(Some(Duration::from_secs(10)))?;
        let mut form = Form {
            allowed: false,
            input: BufReader::new(socket.try_clone()?),
            output: Arc::new(Mutex::new(socket)),
            pending: VecDeque::new(),
            request: V::Null,
            front: None,
        };
        let end = self.converse(&mut form);
        let mut front = self.front.output.lock().unwrap();
        if front
            .as_ref()
            .is_some_and(|output| Arc::ptr_eq(output, &form.output))
        {
            *front = None
        }
        end
    }
    fn converse(&self, form: &mut Form) -> Result<()> {
        loop {
            let msg = if let Some(v) = form.pending.pop_front() {
                v
            } else {
                ipc::frame(&mut form.input, 120000)?
            };
            if !msg.has("method") && form.allowed && msg["jsonrpc"] == "2.0" {
                *self.front.answer.lock().unwrap() = msg;
                self.front.heard.notify_all();
                continue;
            }
            if !msg.has("method") || !msg.has("id") {
                continue;
            }
            let response = self.dispatch(&msg, form);
            write(&form.output, &response)?;
            if msg["method"] == "tools/list" {
                *self.ready.0.lock().unwrap() = Some(Instant::now());
                self.ready.1.notify_all()
            }
        }
    }
}
pub(crate) struct Mcp {
    pub config: V,
    pub names: Vec<String>,
    pub portal: PathBuf,
    ready: Ready,
    calls: Arc<Calls>,
    _server: ipc::Server,
    _dir: tempfile::TempDir,
}
impl Mcp {
    /// On cold starts Claude can construct the first tool list before the
    /// stdio handshake finishes. Wait for discovery, then allow one UI turn
    /// for the client to mount the tools. No inference or polling.
    pub fn wait_ready(&self, max: Duration) -> bool {
        let (ready, _) = self
            .ready
            .1
            .wait_timeout_while(self.ready.0.lock().unwrap(), max, |at| at.is_none())
            .unwrap();
        let Some(at) = *ready else { return false };
        drop(ready);
        let remaining = Duration::from_millis(95).saturating_sub(at.elapsed());
        if !remaining.is_zero() {
            std::thread::sleep(remaining)
        }
        true
    }
    /// A tool the session called has not answered yet.
    pub fn busy(&self) -> bool {
        self.calls.running.load(Ordering::Acquire) > 0
    }
    /// Who to tell when the last call under way ends. One session listens at a time.
    pub fn on_idle(&self, tell: impl Fn() + Send + 'static) {
        *self.calls.idle.lock().unwrap() = Some(Box::new(tell))
    }
    pub fn start(
        tools: Vec<V>,
        interactive: bool,
        call: impl FnMut(&str, &V, &mut Form) -> Result<V> + Send + 'static,
    ) -> Result<Self> {
        let dir = ipc::temp("cr-mcp-")?;
        let path = dir.path().join("rpc.sock");
        let names = tools
            .iter()
            .map(|t| format!("mcp__relais__{}", t.s("name")))
            .collect();
        let config = json!({"type":"stdio","command":current_exe()?,"args":["__mcp",path],"timeout":CALL_LIMIT});
        let ready = Ready::default();
        let calls = Arc::<Calls>::default();
        let service = Arc::new(Service {
            tools,
            interactive,
            ready: ready.clone(),
            calls: calls.clone(),
            call: Mutex::new(Box::new(call)),
            front: Arc::default(),
        });
        let server = ipc::Server::bind(&path, move |socket| service.connection(socket))?;
        Ok(Self {
            config,
            names,
            ready,
            calls,
            portal: dir.path().join("terminals.sock"),
            _server: server,
            _dir: dir,
        })
    }
}
pub(crate) fn pipe(path: &Path) -> Result<()> {
    check!(
        ipc::trusted(path) && path.file_name().is_some_and(|s| s == "rpc.sock"),
        403
    );
    let mut socket = Socket::connect(path)?;
    let _portal = session::terminals::portal(path)?;
    let mut tx = socket.try_clone()?;
    std::thread::spawn(move || {
        let _ = io::copy(&mut io::stdin().lock(), &mut tx);
        let _ = tx.shutdown(std::net::Shutdown::Write);
    });
    let mut out = io::stdout().lock();
    let mut buf = [0; 65536];
    loop {
        let n = socket.read(&mut buf)?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n])?;
        out.flush()?
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_form_left_open_at_the_end_of_a_turn_is_withdrawn() -> Result<()> {
        let (ours, claude) = Socket::pair()?;
        claude.set_read_timeout(Some(Duration::from_secs(5)))?;
        let mut claude = BufReader::new(claude);
        let front = Front::default();
        let request = json!({"jsonrpc":"2.0","id":"review-1","method":"elicitation/create"});
        let limit = Duration::from_millis(50);
        assert_eq!(
            front.ask(&request, "integrate", limit, || false)?,
            "unavailable"
        );
        *front.output.lock().unwrap() = Some(Arc::new(Mutex::new(ours)));
        // An answer to an earlier form decides nothing.
        *front.answer.lock().unwrap() =
            json!({"id":"review-0","result":{"action":"accept","content":{"integrate":true}}});
        assert_eq!(
            front.ask(&request, "integrate", limit, || false)?,
            "unavailable"
        );
        assert_eq!(ipc::frame(&mut claude, 9000)?, request);
        let withdrawn = ipc::frame(&mut claude, 9000)?;
        assert_eq!(withdrawn["method"], "notifications/cancelled");
        assert_eq!(withdrawn["params"]["requestId"], "review-1");
        *front.answer.lock().unwrap() =
            json!({"id":"review-1","result":{"action":"accept","content":{"integrate":true}}});
        assert_eq!(
            front.ask(&request, "integrate", limit, || false)?,
            "approved"
        );
        *front.answer.lock().unwrap() = json!({"id":"review-1","result":{"action":"decline"}});
        assert_eq!(front.ask(&request, "integrate", limit, || false)?, "later");
        // Nobody waits for the answer any more: the form does not stay either.
        let (asked, long) = (Instant::now(), Duration::from_secs(60));
        assert_eq!(
            front.ask(&request, "integrate", long, || true)?,
            "unavailable"
        );
        assert!(asked.elapsed() < Duration::from_secs(10));
        Ok(())
    }
}
