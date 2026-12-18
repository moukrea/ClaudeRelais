import http from 'node:http';
import { parseArgs, UsageError } from './cli/args.mjs';
import { loadConfig } from './config.mjs';
import { createApp } from './http/app.mjs';

// The HTTP server of the desk application.
//
//   node src/server.mjs --port <port> --data <file>
//
// Prints "listening on <port>" on stdout once it accepts requests. With
// --port 0 the system picks a free port, and that is the one printed.

const USAGE = 'usage: node src/server.mjs --port <port> --data <file>';

function readOptions(argv) {
  const { positionals, flags } = parseArgs(argv, { port: 'value', data: 'value' });
  if (positionals.length > 0) throw new UsageError(`unexpected argument ${positionals[0]}`);
  if (flags.data === undefined) throw new UsageError('--data <file> is required');
  const port = flags.port === undefined ? 8080 : Number(flags.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new UsageError(`--port must be a number between 0 and 65535, not ${flags.port}`);
  }
  return { port, dataFile: flags.data };
}

function main(argv) {
  let options;
  try {
    options = readOptions(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`${error.message}\n${USAGE}`);
    process.exit(2);
  }

  const app = createApp({ dataFile: options.dataFile, config: loadConfig() });
  const server = http.createServer(app);

  const stop = () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  server.listen(options.port, '127.0.0.1', () => {
    console.log(`listening on ${server.address().port}`);
  });
}

main(process.argv.slice(2));
