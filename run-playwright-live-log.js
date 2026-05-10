const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const logFile = process.argv[2];
if (!logFile) {
  console.error('Usage: node run-playwright-live-log.js <log-file>');
  process.exit(1);
}

const child = spawn('npx', ['playwright', 'test', '--headed', '--reporter=list'], {
  shell: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});

const stream = fs.createWriteStream(logFile, { flags: 'a' });
child.stdout.on('data', data => {
  process.stdout.write(data);
  stream.write(data);
});
child.stderr.on('data', data => {
  process.stderr.write(data);
  stream.write(data);
});
child.on('close', code => {
  stream.end(() => process.exit(code));
});
