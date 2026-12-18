// Command-line parsing, shared by the server and the command line.

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

// Splits arguments into positionals and flags. `spec` maps each accepted flag
// (without its dashes) to 'value' (takes the next argument) or 'switch'
// (present or not). Anything else starting with "--" is a usage error.
export function parseArgs(argv, spec) {
  const positionals = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const name = arg.slice(2);
    const kind = spec[name];
    if (kind === undefined) throw new UsageError(`unknown flag ${arg}`);
    if (kind === 'switch') {
      flags[name] = true;
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${arg} needs a value`);
    flags[name] = value;
    index += 1;
  }
  return { positionals, flags };
}
