/**
 * BotArena entry point (Node 22+, type stripping — no build step).
 *
 * Copies game/ and screenshots/ beside this file into the output
 * directory and writes dossier.json there with buildDossier from the
 * vendored make.fun game library (vendor/makefun-game.ts, unchanged
 * from the kit starter), the same way the kit starter's main.ts does.
 *
 * Output directory: first CLI argument if given, else
 * $MAKEFUN_OUTPUT_DIR, else $OUTPUT_DIR, else /output.
 * Run:  node main.ts [outputDir]
 *   or: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
 */
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

interface MatchLog {
  seed: string; bots: string[]; totals: Record<string, number>;
  winnerBotId: string | null; hash: string;
}
interface ArenaApi {
  playMatch(seed: string, a: string, b: string): MatchLog;
}

const here: string = fileURLToPath(new URL('.', import.meta.url));
const out: string =
  process.argv[2] ?? process.env.MAKEFUN_OUTPUT_DIR ?? process.env.OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps, as in the kit starter's main.ts: only
// text_max_bytes shapes the dossier bytes; the others refuse an entry
// the scorer would refuse (more than 4 screenshots or one over
// 256 KiB; more than 993 files in game/ or 48 MiB of game files in
// all, or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}

// Example duel used across the README and screenshots, printed so a
// local run shows the deterministic seed/hash the screenshots carry.
const require = createRequire(import.meta.url);
const arena = require('./game/arena.js') as ArenaApi;
const example: MatchLog = arena.playMatch('arena-42', 'taktik', 'sprint');

console.log(`BotArena written to ${out}`);
console.log(`example seed=${example.seed} hash=${example.hash} totals=${JSON.stringify(example.totals)}`);
