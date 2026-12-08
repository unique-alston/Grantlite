// Runs a Python script with whichever Python command this computer has
// (python3 on Mac/Linux, python or py on Windows). Used by the npm scripts.
'use strict';
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
for (const cmd of ['python3', 'python', 'py']) {
  const probe = spawnSync(cmd, ['--version'], { encoding: 'utf8' });
  if (probe.status === 0 && /Python 3\.(1\d|[2-9]\d)/.test((probe.stdout || '') + (probe.stderr || ''))) {
    const r = spawnSync(cmd, args, { stdio: 'inherit' });
    process.exit(r.status ?? 1);
  }
}
console.error('Python 3.10 or newer was not found. Install it from https://www.python.org/downloads (on Windows, tick "Add Python to PATH").');
process.exit(1);
