import { parseArgs, UsageError } from './cli/args.mjs';
import { findCommand, helpText } from './cli/commands.mjs';
import { json } from './cli/format.mjs';
import { loadConfig } from './config.mjs';
import { describeError, ToolshedError } from './errors.mjs';
import { isMain } from './main.mjs';
import { closeSession, openSession } from './session.mjs';

// The command line of the volunteers. It works straight on the data file,
// with the same rules as the API.
//
//   node src/cli.mjs <command> [arguments] --data <file> [--json]
//
// Exit codes: 0 done, 1 refused (the reason is on stderr as
// "error: <code>: <message>"), 2 called the wrong way.

const GLOBAL_FLAGS = { data: 'value', json: 'switch' };

function readCommand(argv) {
  const command = findCommand(argv);
  if (command === undefined) {
    throw new UsageError(argv.length === 0 ? 'no command given' : `unknown command ${argv[0]}`);
  }
  const rest = argv.slice(command.words.length);
  const { positionals, flags } = parseArgs(rest, { ...GLOBAL_FLAGS, ...command.flags });
  if (positionals.length !== command.arguments.length) {
    throw new UsageError(`expected: ${command.usage}`);
  }
  if (flags.data === undefined) throw new UsageError('--data <file> is required');
  const args = {};
  command.arguments.forEach((name, index) => {
    args[name] = positionals[index];
  });
  return { command, args, flags };
}

// Runs one command. `io` carries the environment and the two output streams,
// so the whole command line can be driven from a test without a process.
export function run(argv, io) {
  if (argv[0] === 'help' || argv.includes('--help')) {
    io.out(helpText());
    return 0;
  }
  try {
    const { command, args, flags } = readCommand(argv);
    const config = loadConfig();
    if (command.onFile !== undefined) {
      const outcome = command.onFile({ dataFile: flags.data, config });
      io.out(flags.json ? json(outcome.result) : outcome.text);
      return 0;
    }
    const ctx = openSession({ dataFile: flags.data, config, env: io.env });
    const outcome = command.run(ctx, args, flags);
    if (outcome.changed) ctx.changed = true;
    closeSession(ctx);
    io.out(flags.json ? json(outcome.result) : outcome.text);
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(`${error.message}\n${helpText()}`);
      return 2;
    }
    if (!(error instanceof ToolshedError)) io.err(String(error.stack ?? error));
    const { code, message } = describeError(error);
    io.err(`error: ${code}: ${message}`);
    return 1;
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = run(process.argv.slice(2), {
    env: process.env,
    out: (text) => console.log(text),
    err: (text) => console.error(text),
  });
}
