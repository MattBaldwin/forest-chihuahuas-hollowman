import { execFileSync } from 'node:child_process';

/**
 * Whether anything already answers on these ports of this machine (#393). Playwright, told to reuse
 * a server, takes whatever answers there: a game server and client build left over from another
 * checkout ran a whole local gate against code many hours old. Checked synchronously, before the
 * config is used, by a short child process that tries to connect to each port.
 */
export function portsInUse(ports: readonly number[]): number[] {
  const script = `
    const net = require('node:net');
    const ports = ${JSON.stringify(ports)};
    const hosts = ['127.0.0.1', '::1'];
    const tries = ports.flatMap((port) => hosts.map((host) => new Promise((done) => {
      const socket = net.connect({ port, host });
      const end = (open) => { socket.destroy(); done(open ? port : null); };
      socket.setTimeout(1000, () => end(false));
      socket.once('connect', () => end(true));
      socket.once('error', () => end(false));
    })));
    Promise.all(tries).then((open) => {
      process.stdout.write(JSON.stringify([...new Set(open.filter((p) => p !== null))]));
    });
  `;
  const out = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });
  return JSON.parse(out) as number[];
}
