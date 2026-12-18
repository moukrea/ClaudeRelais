import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../src/cli.mjs';

// Shared by the tests: temporary data files, a server in a child process, and
// the command line run in this process.

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// A path for a data file in a fresh directory, removed when the test ends.
export function tempDataFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toolshed-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'toolshed.json');
}

function request(port, method, url, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = payload === undefined ? {} : { 'content-type': 'application/json' };
    const req = http.request(
      { host: '127.0.0.1', port, method, path: url, headers, agent: false },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () =>
          resolve({ status: res.statusCode, body: text === '' ? null : JSON.parse(text) }),
        );
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

// Starts the server on a free port, with the clock set to `now`. The server is
// stopped when the test ends, or earlier with stop().
export async function startServer(t, { data, now }) {
  const child = spawn(process.execPath, ['src/server.mjs', '--port', '0', '--data', data], {
    cwd: ROOT,
    env: { ...process.env, TOOLSHED_NOW: now },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const port = await new Promise((resolve, reject) => {
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const found = /listening on (\d+)/.exec(output);
      if (found !== null) resolve(Number(found[1]));
    });
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`the server stopped early (exit code ${code})`)));
  });
  const stop = () =>
    new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve();
        return;
      }
      child.once('exit', resolve);
      child.kill();
    });
  t.after(stop);
  return {
    get: (url) => request(port, 'GET', url),
    post: (url, body) => request(port, 'POST', url, body),
    send: (method, url, body) => request(port, method, url, body),
    stop,
  };
}

// Runs the command line in this process and collects what it prints.
export function cli(args, { data, now }) {
  const out = [];
  const err = [];
  const code = run([...args, '--data', data], {
    env: { TOOLSHED_NOW: now },
    out: (text) => out.push(text),
    err: (text) => err.push(text),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
