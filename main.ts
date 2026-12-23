/**
 * BotArena entry point (Node 22+, type stripping — no build step).
 *
 * Copies game/ and screenshots/ and writes dossier.json into the
 * output directory (default /output, override with $OUTPUT_DIR or
 * the first CLI argument). Run:  node main.ts [outputDir]
 */
import { cpSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { SCREENSHOTS } from './screenshots.ts';

interface BotInfo { id: string; name: string; tagline: string }
interface MatchLog {
  seed: string; bots: string[]; totals: Record<string, number>;
  winnerBotId: string | null; hash: string;
}
interface ArenaApi {
  BOTS: BotInfo[];
  playMatch(seed: string, a: string, b: string): MatchLog;
  leaderboard(seed: string): { rows: Array<Record<string, unknown>> };
}

const root: string = dirname(fileURLToPath(import.meta.url));
const outDir: string = process.argv[2] ?? process.env.OUTPUT_DIR ?? '/output';

const require = createRequire(import.meta.url);
const arena = require('./game/arena.js') as ArenaApi;

// Example duel used across the README / screenshots / dossier.
const exampleSeed = 'arena-42';
const example: MatchLog = arena.playMatch(exampleSeed, 'taktik', 'sprint');
const league = arena.leaderboard('league-2026');

const dossier = {
  title: 'BotArena — deterministic bot bidding duels',
  bounty: 'Build BotArena: a replayable duel arena for autonomous bots',
  summary:
    'Two bot strategies bid for 30 delivery orders per leg; lowest valid bid wins, ' +
    'capacity is scarce, seats swap for leg 2, and every duel replays bit-for-bit from its seed. ' +
    'Static browser app (no network, opens from a local file) with Arena, Replay, Leaderboard, ' +
    'Version comparison and Developer views.',
  howToOpen: 'Open game/index.html in desktop Chrome (double-click works; no server, no build).',
  rules: {
    ordersPerLeg: 30,
    orderSizeUnits: '1-5',
    priceCapCents: '8-28',
    costPerUnitCents: 3,
    startCapacity: 24,
    bid: 'hidden integer cents or pass; valid iff > cost, <= cap, capacity sufficient',
    winner: 'lowest valid bid; ties go to Seat A; winner scores bid - cost',
    match: 'same order sequence twice with seats swapped; higher total wins, equal is a draw',
  },
  bots: arena.BOTS.map((b: BotInfo) => ({ id: b.id, name: b.name, tagline: b.tagline })),
  exampleMatch: {
    seed: example.seed,
    bots: example.bots,
    totals: example.totals,
    winnerBotId: example.winnerBotId,
    logHash: example.hash,
    replay: `game/index.html?view=replay&seed=${example.seed}&a=${example.bots[0]}&b=${example.bots[1]}&replayStep=17`,
  },
  leaderboardSeed: 'league-2026',
  leaderboard: league.rows,
  files: [
    'game/index.html', 'game/arena.js',
    'screenshots/01-arena-live.png', 'screenshots/02-replay.png',
    'screenshots/03-leaderboard.png', 'screenshots/04-version-comparison.png',
    'README.md', 'LICENSE', 'main.ts', 'dossier.json',
  ],
  determinism: 'Same seed + same bots => identical match log and 16-hex log hash (shown in the UI).',
  license: 'MIT',
};

mkdirSync(outDir, { recursive: true });
cpSync(join(root, 'game'), join(outDir, 'game'), { recursive: true });
// Screenshots ship embedded in screenshots.ts (base64) so the repo is pure
// text; prefer on-disk copies when present, else decode the embedded ones.
if (existsSync(join(root, 'screenshots'))) {
  cpSync(join(root, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
} else {
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });
  for (const [name, b64] of Object.entries(SCREENSHOTS)) {
    writeFileSync(join(outDir, 'screenshots', name), Buffer.from(b64, 'base64'));
  }
}
writeFileSync(join(outDir, 'dossier.json'), JSON.stringify(dossier, null, 2) + '\n');

console.log(`BotArena written to ${outDir}`);
console.log(`example seed=${example.seed} hash=${example.hash} totals=${JSON.stringify(example.totals)}`);
