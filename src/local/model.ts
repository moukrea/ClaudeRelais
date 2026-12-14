import { ui } from './i18n.js';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { obj, ensure } from '../core/foundation.js';
import { emptyUsage, type Usage } from '../core/types.js';
import { counts, transcript } from './usage.js';
import { machine, type Recipe } from './config.js';
import { quote } from './hooks.js';
import { installDir } from './store.js';
import { mcp, type Tool, type Args } from './mcp.js';
export const program = () => process.env.RELAIS_CLAUDE || 'claude';
export const bin = join(installDir, 'bin/claude-relais.mjs');
export type Role = 'lead' | 'worker' | 'review' | 'plan' | 'consult' | 'patch';
export function support() {
  const result = spawnSync(program(), ['--help'], { encoding: 'utf8', timeout: 12000 });
  if (result.error || result.status !== 0)
    throw new Error(ui('Claude Code not found. Install claude and check claude --version.'));
  const missing = [
    '--restricted',
    '--max-budget-usd',
    '--mcp-config',
    '--permission-mode',
    '--strict-mcp-config',
    '--settings',
    '--session-id',
    '--tools',
    '--effort',
  ].filter((k) => !result.stdout.includes(k));
  if (missing.length) throw new Error(ui('Update Claude Code. Missing options ') + missing.join(', '));
  return true;
}
export function environment(r: Recipe, role: Role) {
  const lead = role === 'lead';
  const env: NodeJS.ProcessEnv = { ...process.env };
  const profile: Record<string, string> = {
    CLAUDE_CODE_PROMPT_CACHE_TTL: r.sessionTTL,
    CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL: r.subagentTTL,
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(lead ? r.leadWindow : r.workerWindow),
    CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: lead && r.codeMode ? '1' : '0',
    BASH_MAX_OUTPUT_LENGTH: String(lead ? r.leadOutput : r.workerOutput),
  };
  for (const [key, value] of Object.entries(profile)) if (!lead || !env[key]) env[key] = value;
  if (!lead) {
    delete env.CLAUDE_CODE_EFFORT_LEVEL;
    delete env.CLAUDE_CODE_PLUGIN_DIRS;
    const config = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json');
    if (existsSync(config)) {
      const user = JSON.parse(readFileSync(config, 'utf8'));
      for (const [key, value] of Object.entries(user.env ?? {})) {
        if (
          /^(ANTHROPIC_|_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL|CLAUDE_CODE_GATEWAY_HINT_HEADERS)/.test(
            key,
          ) &&
          typeof value === 'string'
        )
          env[key] ??= value;
      }
    }
    env.CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION = 'false';
    env.CLAUDE_CODE_DISABLE_CLAUDE_MDS = '1';
    env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1';
    for (const k of Object.keys(env))
      if (/^(?:RELAIS_|CLOUDFLARE_|GH_|GITHUB_|GITLAB_|AWS_SECRET|KUBE|CF_API_)/.test(k)) delete env[k];
  }
  env.RELAIS_CHILD = role;
  return env;
}
export function mutedPlugins(keep: string[]) {
  const file = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json');
  if (!existsSync(file)) return {};
  try {
    const keys = Object.keys(JSON.parse(readFileSync(file, 'utf8')).enabledPlugins ?? {});
    return Object.fromEntries(keys.filter((k) => !keep.includes(k)).map((k) => [k, false]));
  } catch {
    return {};
  }
}
export function canResume(last: number | undefined, peak: number | undefined, ttl: string) {
  if (!last || peak === undefined) return false;
  return (peak > 0 && peak < 100000) || Date.now() - last < (ttl === '1h' ? 3300 : 250) * 1000;
}
export function resumeHere(
  id: string | undefined,
  last: number | undefined,
  peak: number | undefined,
  ttl: string,
) {
  if (!id || !canResume(last, peak, ttl)) return false;
  return !!transcript(id);
}
export type RunOptions = {
  role: Exclude<Role, 'lead'>;
  session: string;
  resume?: boolean;
  fork?: boolean;
  name: string;
  prompt: string;
  cwd: string;
  r: Recipe;
  tools?: Tool[];
  budget: number;
  signal: AbortSignal;
  baseline?: boolean;
  maxTurns?: number;
  context?: string;
  frozen?: string[];
  writeScope?: string[];
  keepTests?: boolean;
  redFile?: string;
};
export type RunResult = {
  response: string;
  session: string;
  usage: Usage;
  error?: string;
  partial?: boolean;
};
export function parseAnswer(text: string) {
  const json = text
    .trim()
    .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
    .replace(/\s*\x60\x60\x60\s*$/, '');
  try {
    return obj(JSON.parse(json));
  } catch {
    throw new Error(ui('Unstructured response. Inspect the local session and resume the ticket.'));
  }
}
export function baseArgs(r: Recipe, role: Role) {
  const args = ['--model', r.model, '--effort', r.effort];
  if (machine().dedicated) args.push('--dangerously-skip-permissions');
  else if (role !== 'lead') args.push('--restricted', '--permission-mode', 'dontAsk');
  return args;
}
export async function runModel(o: RunOptions): Promise<RunResult> {
  const { role, r } = o,
    started = Date.now(),
    worker = role === 'worker';
  ensure(o.budget >= 0.01, 409, ui('Session budget exhausted'));
  const rpc = o.tools?.length ? await mcp(o.tools) : undefined;
  const allowed =
    role === 'patch'
      ? []
      : ['Read', 'Grep', 'Glob', ...(worker ? ['Edit', 'Write'] : []), ...(rpc?.names ?? [])];
  const hook = (name: string) => ({
    type: 'command',
    command: [process.execPath, bin, '__hook', name].map(quote).join(' '),
    timeout: 8,
    onFailure: 'block',
  });
  const hooks = {
    PreToolUse: [{ matcher: 'Read|Glob|Grep|Edit|Write', hooks: [hook('guard')] }],
    PreCompact: [{ hooks: [hook('precompact')] }],
    SessionStart: [{ matcher: 'compact', hooks: [hook('work-compact')] }],
  };
  const args = [
    ...baseArgs(r, role),
    '-p',
    '--output-format',
    'json',
    '--strict-mcp-config',
    '--setting-sources',
    '',
    '--no-chrome',
    '--tools',
    allowed.join(','),
    ...(allowed.length ? ['--allowedTools', allowed.join(',')] : []),
    '--disable-slash-commands',
    '--max-budget-usd',
    String(Math.floor(o.budget * 10000) / 10000),
    '--max-turns',
    String(o.maxTurns ?? r.maxTurns),
    '--settings',
    JSON.stringify({
      hooks,
      autoMemoryEnabled: false,
      attribution: { commit: '', pr: '' },
      enableAllProjectMcpServers: false,
    }),
    '--name',
    o.name,
    ...(o.resume
      ? ['--resume', o.session, ...(o.fork ? ['--fork-session'] : [])]
      : ['--session-id', o.session]),
  ];
  if (rpc) args.push('--mcp-config', JSON.stringify({ mcpServers: { relais: rpc.config } }));
  const env = environment(r, role);
  if (o.baseline) {
    for (const name of [
      'CLAUDE_CODE_PROMPT_CACHE_TTL',
      'CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL',
      'CLAUDE_CODE_AUTO_COMPACT_WINDOW',
      'BASH_MAX_OUTPUT_LENGTH',
    ])
      delete env[name];
  }
  env.RELAIS_WORKDIR = o.cwd;
  env.RELAIS_CONTEXT = o.context;
  env.RELAIS_FROZEN = JSON.stringify(o.frozen ?? []);
  env.RELAIS_WRITE_SCOPE = JSON.stringify(o.writeScope ?? []);
  if (o.keepTests) env.RELAIS_PROTECTED_TESTS = JSON.stringify(r.tests);
  env.RELAIS_RED_FILE = o.redFile;
  try {
    const output = await new Promise<{
      stdout: string;
      stderr: string;
      status: number | null;
      killed: boolean;
    }>((resolve, reject) => {
      const child = spawn(program(), args, {
        cwd: o.cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: true,
      });
      let stdout = '',
        stderr = '',
        killed = false,
        force: NodeJS.Timeout | undefined;
      const stop = () => {
        if (!child.pid || killed) return;
        killed = true;
        try {
          process.kill(-child.pid, 'SIGTERM');
        } catch {
          /* process already exited */
        }
        force = setTimeout(() => {
          try {
            if (child.pid) process.kill(-child.pid, 'SIGKILL');
          } catch {
            /* done */
          }
        }, 4000);
      };
      const timer = setTimeout(stop, Math.max(300000, r.timeoutSeconds * 3000));
      o.signal.addEventListener('abort', stop, { once: true });
      if (o.signal.aborted) stop();
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (x) => {
        stdout += x;
        if (stdout.length > 4000000) stop();
      });
      child.stderr.on('data', (x) => {
        stderr = (stderr + x).slice(-2000);
      });
      child.stdin.on('error', () => {});
      child.on('error', reject);
      child.on('close', (status) => {
        clearTimeout(timer);
        clearTimeout(force);
        o.signal.removeEventListener('abort', stop);
        resolve({ stdout, stderr, status, killed });
      });
      child.stdin.end(o.prompt);
    });
    let raw: Args;
    try {
      raw = obj(JSON.parse(output.stdout));
    } catch {
      return {
        session: o.session,
        response: '',
        partial: true,
        usage: { ...emptyUsage(), seconds: (Date.now() - started) / 1000 },
        error: output.killed
          ? ui('Session interrupted or timed out.')
          : ui('Claude Code failed · ') + (output.stderr || output.stdout).slice(-400),
      };
    }
    const u = raw.usage ? counts(raw.usage) : emptyUsage();
    u.requests = typeof raw.num_turns === 'number' ? raw.num_turns : 1;
    u.seconds = (Date.now() - started) / 1000;
    u.usd = typeof raw.total_cost_usd === 'number' ? raw.total_cost_usd : 0;
    u.peak = 0; // The JSON summary is cumulative, not the peak context.
    const response = typeof raw.result === 'string' ? raw.result : '';
    const session = typeof raw.session_id === 'string' ? raw.session_id : o.session;
    const failed =
      output.killed ||
      output.status !== 0 ||
      raw.is_error === true ||
      (raw.subtype && raw.subtype !== 'success');
    const limited =
      failed &&
      /hit your (?:weekly |daily |session )?limit|rate.limit|quota (?:has been )?exceeded|usage limit/i.test(
        response,
      );
    if (limited && !u.input && !u.output && !u.read && !u.usd) u.requests = 0;
    if (typeof raw.total_cost_usd !== 'number' && !limited)
      return {
        session,
        response,
        usage: u,
        partial: true,
        error: ui('Missing Claude Code cost. Check the session before resuming.'),
      };
    return {
      session,
      response,
      usage: u,
      ...(failed
        ? {
            error:
              (limited
                ? ui('Claude quota exhausted. Resume once it resets. ')
                : 'Claude Code · ' +
                  String(raw.subtype === 'success' ? ui('failure') : (raw.subtype ?? output.status)) +
                  ' ') + response.slice(-350),
          }
        : {}),
    };
  } finally {
    await rpc?.close();
  }
}
