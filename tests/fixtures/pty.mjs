import { spawn, spawnSync } from 'node:child_process';

// Both terminal suites must keep real TTY semantics on minimal Linux systems.
// command is a fixed fixture command, never chat or ticket content.
export function terminal(command, options, python = false) {
  const available = (program) =>
    spawnSync(program, ['--version'], { env: options.env, stdio: 'ignore' }).status === 0;
  if (!python && available('script')) return spawn('script', ['-qefc', command, '/dev/null'], options);
  if (!available('python3'))
    throw Error('Install script (util-linux) or Python 3 to run the interactive test.');
  return spawn(
    'python3',
    [
      '-I',
      '-c',
      'import os,pty,sys; sys.exit(os.waitstatus_to_exitcode(pty.spawn(["/bin/bash","-c",sys.argv[1]])))',
      command,
    ],
    options,
  );
}
