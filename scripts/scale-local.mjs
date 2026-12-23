#!/usr/bin/env node
/**
 * Runs the built API as several instances behind nginx, without Docker, for the load test and
 * for trying multi-instance sync locally. Same nginx.conf as docker compose, with the upstream
 * pointed at 127.0.0.1.
 *
 *   npm run build -w shared && npm run build -w server
 *   node scripts/scale-local.mjs --instances 2 --nginx D:/dev-tools/nginx-dl/nginx-1.30.9 [--nginx-port 8088]
 *
 * Reads secrets from server/.env (never printed). Ctrl+C stops everything it started.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const instances = Number(arg('instances', '2'));
const nginxDir = resolve(arg('nginx', 'D:/dev-tools/nginx-dl/nginx-1.30.9'));
const firstPort = Number(arg('port', '4001'));
// 8080 as in docker compose, unless that port is taken on this machine.
const nginxPort = Number(arg('nginx-port', '8080'));
const root = resolve(import.meta.dirname, '..');

// Upstream hosts become local ports; Windows nginx does its work in one worker.
const ports = Array.from({ length: instances }, (_, i) => firstPort + i);
const conf = readFileSync(join(root, 'deploy/nginx.conf'), 'utf8')
  .replace(
    /upstream api \{[^}]*\}/,
    `upstream api {\n${ports.map((p) => `    server 127.0.0.1:${p};`).join('\n')}\n  }`,
  )
  .replace('listen 8080;', `listen ${nginxPort};`)
  .replace('worker_processes auto;', 'worker_processes 1;')
  .replace('worker_connections 4096;', 'worker_connections 1024;');
mkdirSync(join(nginxDir, 'logs'), { recursive: true });
mkdirSync(join(nginxDir, 'temp'), { recursive: true });
writeFileSync(join(nginxDir, 'conf/atelier.conf'), conf);

const children = ports.map((port, i) => {
  const child = spawn(process.execPath, ['--env-file=server/.env', 'server/dist/index.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      INSTANCE_ID: `api${i + 1}`,
      COLLAB_REDIS: 'true',
      LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
    },
    stdio: 'inherit',
  });
  console.log(`api${i + 1} pid ${child.pid} on :${port}`);
  return child;
});
const nginx = spawn(join(nginxDir, 'nginx.exe'), ['-p', nginxDir, '-c', 'conf/atelier.conf'], {
  cwd: nginxDir,
  stdio: 'inherit',
});
console.log(`nginx pid ${nginx.pid} on :${nginxPort} -> ${ports.join(', ')}`);
// For the load test's CPU and memory sampling.
mkdirSync(join(root, 'loadtest'), { recursive: true });
writeFileSync(
  join(root, 'loadtest/.pids.json'),
  JSON.stringify(children.map((c, i) => ({ name: `api${i + 1}`, pid: c.pid }))),
);

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  spawnSync(
    join(nginxDir, 'nginx.exe'),
    ['-p', nginxDir, '-c', 'conf/atelier.conf', '-s', 'stop'],
    { cwd: nginxDir },
  );
  for (const c of children) c.kill('SIGINT');
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const c of children)
  c.on('exit', (code) => code && console.error(`instance exited with ${code}`));
