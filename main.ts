// main.ts — hand-in program for Turbo Island Kart GP.
// Copies game/ and screenshots/ into the output directory and writes
// dossier.json with the kit's buildDossier. Outside the grader,
// MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = import.meta.dirname;
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outDir, { recursive: true });
cpSync(join(repoRoot, 'game'), join(outDir, 'game'), { recursive: true });
cpSync(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });

// The scorer's caps for this bounty; text_max_bytes shapes the dossier bytes.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

let dossier: Uint8Array;
try {
  dossier = buildDossier(outDir, caps);
} catch (err) {
  console.error(`main.ts: buildDossier refused this entry: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log(`Turbo Island Kart GP handed in: game/, screenshots/ and dossier.json (${dossier.length} bytes) in ${outDir}`);
