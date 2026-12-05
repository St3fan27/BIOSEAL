// Traiectoria țintei, generată complet dintr-un seed.
// Pe fiecare axă: sumă de 3–4 sinusoide cu frecvențe care nu sunt multipli una alteia,
// cu timpul „deformat” de factorul de viteză al segmentului (lent / mediu / rapid),
// plus 2–3 salturi bruște (double-step).

import { CONFIG } from '../config';
import type { Bounds, Jump, Segment, TestPlan, Vec, Wave } from '../types';
import { clamp, mulberry32, randInt, type Rng, shuffle, uniform } from '../util/rng';
import { scheduleSegments } from './illusion';

export interface Trajectory {
  plan: TestPlan;
  /** poziția reală a țintei la momentul t */
  pos(t: number): Vec;
}

function makeWaves(rng: Rng, amplitude: number): Wave[] {
  const m = CONFIG.motion;
  const n = randInt(rng, m.componentsMin, m.componentsMax);
  const freqs: number[] = [];
  let guard = 0;
  while (freqs.length < n && guard++ < 1000) {
    const f = uniform(rng, m.freqMin, m.freqMax);
    const ok = freqs.every((g) => {
      const r = Math.max(f, g) / Math.min(f, g);
      return Math.abs(r - Math.round(r)) > m.minHarmonicGap;
    });
    if (ok) freqs.push(f);
  }
  const raw = freqs.map((f) => Math.pow(f, m.amplitudeExponent) * uniform(rng, 0.7, 1.3));
  const sum = raw.reduce((a, b) => a + b, 0);
  return freqs.map((f, i) => ({ f, a: (raw[i] / sum) * amplitude, phase: rng() * Math.PI * 2 }));
}

const ease = (u: number) => (1 - Math.cos(Math.PI * clamp(u, 0, 1))) / 2;

function speedAt(segs: Segment[], t: number): number {
  const sf = CONFIG.motion.speedFactor;
  const r = CONFIG.motion.rampSec;
  let i = segs.findIndex((s) => t < s.end);
  if (i < 0) i = segs.length - 1;
  const cur = sf[segs[i].speed];
  if (i > 0 && t - segs[i].start < r / 2) {
    const b = segs[i].start;
    return sf[segs[i - 1].speed] + (cur - sf[segs[i - 1].speed]) * ease((t - (b - r / 2)) / r);
  }
  if (i < segs.length - 1 && segs[i].end - t < r / 2) {
    const b = segs[i].end;
    return cur + (sf[segs[i + 1].speed] - cur) * ease((t - (b - r / 2)) / r);
  }
  return cur;
}

export function jumpOffset(jumps: Jump[], t: number): Vec {
  const { holdSec, decaySec } = CONFIG.jumps;
  let x = 0;
  let y = 0;
  for (const j of jumps) {
    if (t < j.t) continue;
    const u = t - j.t;
    let k = 0;
    if (u < holdSec) k = 1;
    else if (u < holdSec + decaySec) k = 0.5 * (1 + Math.cos((Math.PI * (u - holdSec)) / decaySec));
    x += j.dx * k;
    y += j.dy * k;
  }
  return { x, y };
}

const STEP = 0.001;

export function createTrajectory(plan: TestPlan): Trajectory {
  // timpul deformat tau(t) = ∫ speed(t) dt, precalculat la 1 ms
  const n = Math.ceil((plan.duration + 1) / STEP) + 2;
  const tau = new Float64Array(n);
  for (let i = 1; i < n; i++) tau[i] = tau[i - 1] + speedAt(plan.segments, (i - 1) * STEP) * STEP;

  const evalWaves = (ws: Wave[], tt: number) =>
    ws.reduce((acc, w) => acc + w.a * Math.sin(2 * Math.PI * w.f * tt + w.phase), 0);

  return {
    plan,
    pos(t: number): Vec {
      const k = clamp(t / STEP, 0, n - 1.000001);
      const i = Math.floor(k);
      const f = k - i;
      const tt = tau[i] * (1 - f) + tau[i + 1] * f;
      const tc = Math.max(0, t);
      const jo = jumpOffset(plan.jumps, tc);
      return {
        x: clamp(evalWaves(plan.waves.x, tt) + jo.x, -plan.bounds.x, plan.bounds.x),
        y: clamp(evalWaves(plan.waves.y, tt) + jo.y, -plan.bounds.y, plan.bounds.y),
      };
    },
  };
}

function placeJumps(rng: Rng, plan: TestPlan): Jump[] {
  const c = CONFIG.jumps;
  const base = createTrajectory({ ...plan, jumps: [] });
  const candidates = shuffle(
    rng,
    plan.segments.filter(
      (s) => !s.illusion && s.end - s.start > 2 * c.edgeGuard + 0.2,
    ),
  );
  const count = randInt(rng, c.countMin, c.countMax);
  const jumps: Jump[] = [];
  for (const s of candidates) {
    if (jumps.length >= count) break;
    const lo = Math.max(s.start + c.edgeGuard, c.earliest);
    const hi = Math.min(s.end - c.edgeGuard, plan.duration - c.latestBeforeEnd);
    if (hi <= lo) continue;
    const t = uniform(rng, lo, hi);
    const dist = uniform(rng, c.distMin, c.distMax);
    const p = base.pos(t);
    let d: Vec | null = null;
    for (let a = 0; a < 12 && !d; a++) {
      const ang = rng() * Math.PI * 2;
      const cand = { x: Math.cos(ang) * dist, y: Math.sin(ang) * dist };
      if (
        Math.abs(p.x + cand.x) <= plan.bounds.x * 0.95 &&
        Math.abs(p.y + cand.y) <= plan.bounds.y * 0.95
      )
        d = cand;
    }
    if (!d) {
      // spre centru
      const len = Math.hypot(p.x, p.y) || 1;
      d = { x: (-p.x / len) * dist, y: (-p.y / len) * dist };
    }
    jumps.push({ t, dx: d.x, dy: d.y });
  }
  return jumps.sort((a, b) => a.t - b.t);
}

export function boundsFor(w: number, h: number): Bounds {
  const minSide = Math.min(w, h);
  const r = CONFIG.test.radius + CONFIG.test.margin;
  return { x: w / 2 / minSide - r, y: h / 2 / minSide - r };
}

export function generatePlan(seed: number, bounds: Bounds): TestPlan {
  const rng = mulberry32(seed);
  const duration = CONFIG.test.duration;
  const segments = scheduleSegments(rng, duration);
  const fill = CONFIG.motion.amplitudeFill;
  const waves = { x: makeWaves(rng, bounds.x * fill), y: makeWaves(rng, bounds.y * fill) };
  const plan: TestPlan = { seed, duration, bounds, segments, waves, jumps: [] };
  // limităm viteza maximă: pe axa lungă a unui ecran lat amplitudinea (deci viteza) poate fi uriașă
  const probe = createTrajectory(plan);
  let peak = 0;
  for (let t = 0.01; t <= duration; t += 0.01) {
    const a = probe.pos(t - 0.01);
    const b = probe.pos(t);
    peak = Math.max(peak, Math.hypot(b.x - a.x, b.y - a.y) / 0.01);
  }
  if (peak > CONFIG.motion.maxSpeed) {
    const k = CONFIG.motion.maxSpeed / peak;
    for (const w of [...waves.x, ...waves.y]) w.a *= k;
  }
  plan.jumps = placeJumps(rng, plan);
  return plan;
}
