// Simulatoare de boți pentru demo. Toți „citesc” poziția REALĂ a țintei (ca un AI care citește
// pixelii sau DOM-ul), deci niciunul nu e păcălit de fundal.
// Fiecare bot folosește doar poziții din trecut (cauzal), așa că putem precalcula întreaga traiectorie.
//
//  perfect   – urmărește ținta exact
//  delayed   – întârziere fixă + zgomot gaussian
//  humanlike – întârziere variabilă, corecții minimum-jerk, tremor sintetic, DAR fără iluzie
//  simhuman  – ca humanlike, plus un model al iluziei. NU e un bot de demo: e un „om sintetic”
//              folosit doar ca să verificăm că pipeline-ul de analiză detectează efectul.

import { CONFIG } from '../config';
import type { IllusionModel } from '../target/illusion';
import type { Trajectory } from '../target/motion';
import type { BotKind, Sample, Vec } from '../types';
import { clamp, gaussian, mulberry32, type Rng, uniform } from '../util/rng';

export const BOT_LABELS: Record<BotKind, string> = {
  perfect: 'perfect: urmărește ținta exact',
  delayed: 'delayed: întârziere fixă + zgomot',
  humanlike: 'humanlike: întârziere variabilă, corecții, tremor, dar fără iluzie',
  simhuman: 'simhuman: om sintetic cu model de iluzie (calibrare)',
};

export function runBot(kind: BotKind, traj: Trajectory, model: IllusionModel, seed: number): Sample[] {
  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  switch (kind) {
    case 'perfect':
      return sampleTimes(traj).map((t) => ({ t, ...traj.pos(t) }));
    case 'delayed': {
      const c = CONFIG.bots.delayed;
      return sampleTimes(traj).map((t) => {
        const p = traj.pos(t - c.lag);
        return { t, x: p.x + gaussian(rng) * c.noise, y: p.y + gaussian(rng) * c.noise };
      });
    }
    case 'humanlike':
      return intermittentTracker(traj, rng, null);
    case 'simhuman':
      return intermittentTracker(traj, rng, model);
  }
}

function sampleTimes(traj: Trajectory): number[] {
  const dt = 1 / CONFIG.bots.eventRate;
  const out: number[] = [];
  for (let t = 0; t <= traj.plan.duration + 1e-9; t += dt) out.push(t);
  return out;
}

/** coeficienții polinomului de grad 5 cu poziție/viteză/accelerație date la capete */
function quintic(p0: number, v0: number, a0: number, pf: number, vf: number, T: number): number[] {
  const af = 0;
  return [
    p0,
    v0,
    a0 / 2,
    (20 * (pf - p0) - (8 * vf + 12 * v0) * T - (3 * a0 - af) * T * T) / (2 * T ** 3),
    (30 * (p0 - pf) + (14 * vf + 16 * v0) * T + (3 * a0 - 2 * af) * T * T) / (2 * T ** 4),
    (12 * (pf - p0) - 6 * (vf + v0) * T - (a0 - af) * T * T) / (2 * T ** 5),
  ];
}

interface Move {
  cx: number[];
  cy: number[];
  T: number;
  pf: Vec;
  vf: Vec;
}

function evalMove(m: Move, tau: number): { p: Vec; v: Vec; a: Vec } {
  if (tau >= m.T) {
    const d = tau - m.T;
    return { p: { x: m.pf.x + m.vf.x * d, y: m.pf.y + m.vf.y * d }, v: m.vf, a: { x: 0, y: 0 } };
  }
  const ev = (c: number[]) => {
    const p = c[0] + tau * (c[1] + tau * (c[2] + tau * (c[3] + tau * (c[4] + tau * c[5]))));
    const v = c[1] + tau * (2 * c[2] + tau * (3 * c[3] + tau * (4 * c[4] + tau * 5 * c[5])));
    const a = 2 * c[2] + tau * (6 * c[3] + tau * (12 * c[4] + tau * 20 * c[5]));
    return { p, v, a };
  };
  const X = ev(m.cx);
  const Y = ev(m.cy);
  return { p: { x: X.p, y: Y.p }, v: { x: X.v, y: Y.v }, a: { x: X.a, y: Y.a } };
}

function makeMove(p: Vec, v: Vec, a: Vec, pf: Vec, vf: Vec, T: number): Move {
  return { cx: quintic(p.x, v.x, a.x, pf.x, vf.x, T), cy: quintic(p.y, v.y, a.y, pf.y, vf.y, T), T, pf, vf };
}

/** Control intermitent: la fiecare ~90–220 ms „se uită” la țintă (cu întârziere variabilă)
 *  și planifică o corecție lină (minimum-jerk) spre unde crede că va fi ținta. */
function intermittentTracker(traj: Trajectory, rng: Rng, model: IllusionModel | null): Sample[] {
  const c = CONFIG.bots.humanlike;
  const look = (t: number): Vec => {
    const p = traj.pos(t);
    if (!model) return p;
    const o = model.offset(t);
    return { x: p.x + o.x, y: p.y + o.y };
  };
  const velAt = (t: number): Vec => {
    // două estimări pe ferestre alăturate; o păstrăm pe cea mai mică (ignoră salturile)
    const a = look(t);
    const b = look(t - 0.05);
    const d = look(t - 0.1);
    const v1 = { x: (a.x - b.x) / 0.05, y: (a.y - b.y) / 0.05 };
    const v2 = { x: (b.x - d.x) / 0.05, y: (b.y - d.y) / 0.05 };
    const v = Math.hypot(v1.x, v1.y) <= Math.hypot(v2.x, v2.y) ? v1 : v2;
    const s = Math.hypot(v.x, v.y);
    return s > c.maxSpeed ? { x: (v.x / s) * c.maxSpeed, y: (v.y / s) * c.maxSpeed } : v;
  };

  const p0 = traj.pos(0);
  let move = makeMove(p0, { x: 0, y: 0 }, { x: 0, y: 0 }, p0, { x: 0, y: 0 }, 0.2);
  let moveStart = 0;
  let nextReplan = 0;
  let L = c.lagMean;
  let fx = c.tremorFreq;
  let phx = rng() * 6.28;
  let phy = rng() * 6.28;
  let ampMod = 1;

  const out: Sample[] = [];
  const dt = 1 / CONFIG.bots.eventRate;
  for (let t = 0; t <= traj.plan.duration + 1e-9; t += dt) {
    while (nextReplan <= t) {
      const tr = nextReplan;
      const s = evalMove(move, tr - moveStart);
      const gap = uniform(rng, c.replanMin, c.replanMax);
      L = clamp(
        L + c.lagTheta * (c.lagMean - L) * gap + c.lagSd * Math.sqrt(2 * c.lagTheta * gap) * gaussian(rng),
        c.lagMin,
        c.lagMax,
      );
      const seen = look(tr - L);
      const vel = velAt(tr - L);
      const T = uniform(rng, c.moveMin, c.moveMax);
      const lead = T + L * c.predict;
      const gain = 1 + gaussian(rng) * c.gainSd;
      const goal = {
        x: s.p.x + (seen.x + vel.x * lead - s.p.x) * gain,
        y: s.p.y + (seen.y + vel.y * lead - s.p.y) * gain,
      };
      const vf = { x: vel.x * (1 + gaussian(rng) * 0.1), y: vel.y * (1 + gaussian(rng) * 0.1) };
      move = makeMove(s.p, s.v, s.a, goal, vf, T);
      moveStart = tr;
      nextReplan = tr + gap;
    }
    const s = evalMove(move, t - moveStart);
    // tremor sintetic ~8–12 Hz cu frecvență și amplitudine care derivă
    fx = clamp(fx + gaussian(rng) * 0.05, 8.2, 11.5);
    phx += 2 * Math.PI * fx * dt;
    phy += 2 * Math.PI * (fx * 1.03) * dt;
    ampMod = clamp(ampMod + gaussian(rng) * 0.03, 0.5, 1.5);
    const tr = c.tremorAmp * ampMod;
    out.push({
      t,
      x: s.p.x + tr * Math.cos(phx) + gaussian(rng) * c.noise,
      y: s.p.y + tr * Math.sin(phy) + gaussian(rng) * c.noise,
    });
  }
  return out;
}
