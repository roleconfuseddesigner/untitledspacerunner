// Sends automated players through the game and prints what they found.
// node scripts/playtest.mjs [runs for each player]
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { createServer } from 'vite';

const load = async () => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  return { server, bots: await server.ssrLoadModule('/tests/playtest.ts') };
};
if (process.send) {
  const { server, bots } = await load();
  process.on('message', async ({ jobs }) => {
    process.send(jobs.map(([player, seed]) => bots.session(player, seed)));
    await server.close();
    process.exit(0);
  });
  process.send('ready');
} else {
  const { server, bots } = await load(), runs = Number(process.argv[2] ?? 16), workers = Math.max(1, Math.min(3, availableParallelism() - 1));
  const jobs = Object.keys(bots.PLAYERS).filter((p) => !process.argv[3] || process.argv[3].split(',').includes(p)).flatMap((p) => Array.from({ length: runs }, (_, i) => [p, i + 1]));
  const parts = await Promise.all(Array.from({ length: workers }, (_, w) => new Promise((done, fail) => {
    const child = fork(process.argv[1]);
    child.on('message', (m) => (m === 'ready' ? child.send({ jobs: jobs.filter((_, i) => i % workers === w) }) : done(m)));
    child.on('exit', (code) => code && fail(new Error(`A player stopped with ${code}`)));
  })));
  console.log(bots.sum(parts.flat()));
  await server.close();
  process.exit(0);
}
