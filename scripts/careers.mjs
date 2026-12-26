// Plays whole careers with the automated players: node scripts/careers.mjs [careers] [runs] [player]
import { build } from 'vite';
const [seeds = 6, runs = 20] = process.argv.slice(2, 4).map(Number), who = process.argv[4];
const { output } = await build({ configFile: false, logLevel: 'error', build: { ssr: 'scripts/careers.ts', write: false } });
const { report } = await import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString('base64')}`);
console.log(report(who ? [who] : ['newcomer', 'casual', 'skilled'], seeds, runs));
