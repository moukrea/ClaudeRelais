//! A session advertises only the methods for its role. Claude's stdio helper
//! forwards frames to a private socket. State and approvals stay in the CLI.
use crate::{
    common::*,
    ipc::{self, Socket},
    session,
};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
type Ready = Arc<(Mutex<Option<Instant>>, Condvar)>;

pub(crate) fn tool(name: &str, description: &str, properties: V, required: &[&str]) -> V {
    json!({"name":name,"description":description,"inputSchema":{"type":"object","properties":properties,"required":required,"additionalProperties":false}})
}

pub(crate) struct Form {
    allowed: bool,
    input: BufReader<Socket>,
    output: Socket,
    pending: VecDeque<V>,
    request: V,
}
impl Form {
    #[cfg(test)]
    pub(crate) fn available(&self) -> bool {
        self.allowed
    }
    fn ask_inner(&mut self, message: &str, approve: &str) -> Result<&'static str> {
        let id = format!("review-{}", uid());
        let field = format!("integrate_{}", &id[id.len() - 12..]);
        let params = json!({"message":message,"mode":"form","requestedSchema":{"type":"object","properties":{(&field):{"title":approve,"type":"boolean","default":false}},"required":[&field]}});
        ipc::send(
            &mut self.output,
            &json!({"jsonrpc":"2.0","id":id,"method":"elicitation/create","params":params}),
        )?;
        let limit = Duration::from_secs(120);
        let start = Instant::now();
        while start.elapsed() < limit && self.pending.len() < 128 {
            self.input.get_ref().set_read_timeout(Some(
                limit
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
            if frame.has("error") || !frame["result"].is_object() {
                break;
            }
            return Ok(
                if frame["result"]["action"] == "accept" && frame["result"]["content"].b(&field) {
                    "approved"
                } else {
                    "later"
                },
            );
        }
        Ok("unavailable")
    }
    pub fn ask(&mut self, message: &str, approve: &str) -> &'static str {
        if !self.allowed || self.request.is_null() {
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
const CALL_LIMIT: u64 = 5 * 3600 * 1000;
type Handler = Box<dyn FnMut(&str, &V, &mut Form) -> Result<V> + Send>;
struct Service {
    tools: Vec<V>,
    interactive: bool,
    ready: Ready,
    calls: Arc<Calls>,
    call: Mutex<Handler>,
}
impl Service {
    fn dispatch(&self, msg: &V, form: &mut Form) -> V {
        let mut reply = json!({"jsonrpc":"2.0","id":msg["id"]});
        let p = &msg["params"];
        let result = match msg.s("method") {
            "initialize" => {
                let cap = &p["capabilities"]["elicitation"];
                form.allowed =
                    self.interactive && cap.is_object() && (cap.has("form") || *cap == json!({}));
                json!({"protocolVersion":p["protocolVersion"].as_str().unwrap_or("2025-03-26"),"capabilities":{"tools":{}},"serverInfo":{"name":"claude-relais","version":env!("CARGO_PKG_VERSION")}})
            }
            "ping" => json!({}),
            "tools/list" => json!({"tools":self.tools}),
            "tools/call" => {
                let name = p.s("name");
                let empty = json!({});
                let args = p.get("arguments").unwrap_or(&empty);
                self.calls.running.fetch_add(1, Ordering::AcqRel);
                let result = (|| -> Result<V> {
                    check!(
                        self.tools.iter().any(|t| t["name"] == name),
                        403,
                        "Tool outside this role"
                    );
                    check!(args.is_object());
                    let mut caller = self
                        .call
                        .lock()
                        .map_err(|_| anyhow!("Tool unavailable in this session"))?;
                    form.request = msg["id"].clone();
                    let value = caller(name, args, form);
                    form.request = V::Null;
                    value
                })();
                if self.calls.running.fetch_sub(1, Ordering::AcqRel) == 1 {
                    if let Some(tell) = self.calls.idle.lock().unwrap().as_ref() {
                        tell()
                    }
                }
                let error = result.is_err();
                let text = match result {
                    Err(e) => local_error(&e.to_string()),
                    Ok(V::String(s)) => s,
                    Ok(v) => v.to_string(),
                };
                json!({"content":[{"type":"text","text":excerpt(&text,6000)}],"isError":error})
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
            output: socket,
            pending: VecDeque::new(),
            request: V::Null,
        };
        loop {
            let msg = if let Some(v) = form.pending.pop_front() {
                v
            } else {
                ipc::frame(&mut form.input, 120000)?
            };
            if !msg.has("method") || !msg.has("id") {
                continue;
            }
            let response = self.dispatch(&msg, &mut form);
            ipc::send(&mut form.output, &response)?;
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
