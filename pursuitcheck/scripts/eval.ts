// Evaluare offline: rulează boții pe multe seed-uri și arată scorurile.
// Rulare: npm run eval [-- <numărDeSeeduri>]

import { analyze } from '../src/analysis/features';
import { scoreFeatures } from '../src/analysis/score';
import { BOT_LABELS, runBot } from '../src/bots/bots';
import { createBackground, createIllusionModel } from '../src/target/illusion';
import { boundsFor, createTrajectory, generatePlan } from '../src/target/motion';
import type { BotKind, Recording, Sample } from '../src/types';

declare const process: { argv: string[] };

const N = Number(process.argv[2] ?? 40);
const kinds: BotKind[] = ['perfect', 'delayed', 'humanlike', 'simhuman'];
const viewports = [
  { w: 1440, h: 900 },
  { w: 390, h: 844 },
];

const fmt = (v: number) => v.toFixed(2).padStart(5);

for (const kind of kinds) {
  const totals: number[] = [];
  const verdicts: Record<string, number> = { HUMAN: 0, UNSURE: 0, BOT: 0 };
  const sums: Record<string, number> = {};
  const biases: number[] = [];
  for (let s = 1; s <= N; s++) {
    const vp = viewports[s % viewports.length];
    const minSide = Math.min(vp.w, vp.h);
    const plan = generatePlan(s * 7919, boundsFor(vp.w, vp.h));
    const traj = createTrajectory(plan);
    const model = createIllusionModel(plan, createBackground(plan));
    const target: Sample[] = [];
    for (let t = 0; t <= plan.duration; t += 1 / 60) target.push({ t, ...traj.pos(t) });
    const rec: Recording = {
      version: 1,
      createdAt: '',
      source: `bot:${kind}`,
      pointerType: s % 2 ? 'touch' : 'mouse',
      viewport: { ...vp, minSide },
      plan,
      cursor: runBot(kind, traj, model, plan.seed),
      target,
      gaps: [],
    };
    const a = analyze(rec);
    const sc = scoreFeatures(a.features, rec.pointerType);
    totals.push(sc.total);
    verdicts[sc.verdict]++;
    for (const [k, v] of Object.entries(sc.scores)) sums[k] = (sums[k] ?? 0) + v;
    if (a.features.illusion.bias !== null) biases.push(a.features.illusion.bias);
  }
  const avg = totals.reduce((a, b) => a + b, 0) / N;
  console.log(`\n${BOT_LABELS[kind]}`);
  console.log(
    `  scor mediu ${avg.toFixed(3)}  min ${Math.min(...totals).toFixed(3)}  max ${Math.max(...totals).toFixed(3)}  verdicte`,
    verdicts,
  );
  console.log(
    '  ' + Object.entries(sums).map(([k, v]) => `${k} ${fmt(v / N)}`).join(' | '),
  );
  const mb = biases.reduce((a, b) => a + b, 0) / (biases.length || 1);
  console.log(`  illusion bias mediu: ${mb.toFixed(4)} minSide`);
}

// ── modulul telefon ────────────────────────────────────────────────
import { analyzeTaps } from '../src/analysis/phoneTap';
import { analyzeHoldStill } from '../src/analysis/phoneTremor';
import { createMotionGenerator, type MotionProfile, synthMotion } from '../src/bots/phoneBots';
import type { TapTrial } from '../src/types';
import { mulberry32, uniform } from '../src/util/rng';

const phoneKinds: { name: string; profile: MotionProfile; realTaps: boolean }[] = [
  { name: 'still (masă, atingeri injectate)', profile: 'table', realTaps: false },
  { name: 'shaker (10 Hz, atingeri injectate)', profile: 'shaker', realTaps: false },
  { name: 'injectedTap (mână reală, atingeri fără șoc)', profile: 'hand', realTaps: false },
  { name: 'om sintetic (mână + șocuri la atingere)', profile: 'hand', realTaps: true },
];
console.log('\n══ Modulul telefon ══');
for (const k of phoneKinds) {
  const hold: Record<string, number> = {};
  const tap: Record<string, number> = {};
  for (let s = 1; s <= N; s++) {
    const rate = [60, 60, 100, 50][s % 4];
    const gen = createMotionGenerator(k.profile, s * 104729, rate);
    const holdRes = analyzeHoldStill(synthMotion(gen, 0, 3000, rate, s), null);
    hold[holdRes.status] = (hold[holdRes.status] ?? 0) + 1;

    const rng = mulberry32(s * 31);
    const trials: TapTrial[] = [];
    let t = 3500;
    for (let r = 0; r < 3; r++) {
      t += uniform(rng, 500, 2000);
      const appearAt = t;
      const down = t + uniform(rng, 250, 600);
      if (k.realTaps) gen.addJolt(down);
      const w = (q: number) => (k.realTaps ? 18 + q * 6 + rng() * 2 : 20);
      trials.push({
        appearAt,
        target: { x: 0, y: 0, r: 40 },
        downAt: down,
        events: [
          { t: down, type: 'down', x: 0, y: 0, pointerType: 'touch', width: w(0), height: w(0), pressure: 0.5 },
          { t: down + 40, type: 'move', x: 0, y: 0, pointerType: 'touch', width: w(1), height: w(1), pressure: 0.5 },
          { t: down + 90, type: 'up', x: 0, y: 0, pointerType: 'touch', width: w(0.3), height: w(0.3), pressure: 0 },
        ],
      });
      t = down + 400;
    }
    const tapRes = analyzeTaps(trials, synthMotion(gen, 3000, t - 3000 + 500, rate, s + 1));
    tap[tapRes.status] = (tap[tapRes.status] ?? 0) + 1;
  }
  console.log(`\n${k.name}\n  „Ține-l nemișcat”`, hold, '\n  „Atinge cercul”  ', tap);
}
