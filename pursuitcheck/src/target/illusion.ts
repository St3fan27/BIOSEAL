// Programarea segmentelor (viteză + iluzie) și fundalul care alunecă.
// Iluzia de mișcare indusă (Duncker / Roelofs): când fundalul alunecă într-o direcție,
// creierul percepe ținta deplasându-se ușor în direcția OPUSĂ, iar mâna urmărește poziția percepută.

import { CONFIG } from '../config';
import type { Segment, SpeedLevel, TestPlan, Vec } from '../types';
import { type Rng, shuffle, uniform } from '../util/rng';

const SPEEDS: SpeedLevel[] = ['slow', 'medium', 'fast'];

export function scheduleSegments(rng: Rng, duration: number): Segment[] {
  const m = CONFIG.motion;
  const c = CONFIG.illusion;

  // 1. împărțim testul în segmente de durate aleatoare
  const segs: Segment[] = [];
  let t = 0;
  while (t < duration - 1e-9) {
    let d = uniform(rng, m.segmentMin, m.segmentMax);
    if (duration - (t + d) < m.segmentMin) d = duration - t;
    segs.push({ start: t, end: t + d, speed: 'medium', illusion: null });
    t += d;
  }

  // 2. alegem segmentele cu iluzie: niciodată primul (atunci omul abia prinde cercul),
  //    de preferat neadiacente, ca să rămână segmente de control între ele
  const want = Math.min(c.segments, segs.length - 3);
  const candidates = shuffle(
    rng,
    segs.map((_, i) => i).filter((i) => i > 0),
  );
  const chosen: number[] = [];
  for (const i of candidates) {
    if (chosen.length >= want) break;
    if (chosen.every((j) => Math.abs(j - i) > 1)) chosen.push(i);
  }
  for (const i of candidates) {
    if (chosen.length >= want) break;
    if (!chosen.includes(i)) chosen.push(i);
  }

  // 3. vitezele: iluzia e mai puternică pe ținte lente
  segs.forEach((s, i) => {
    if (chosen.includes(i)) {
      s.speed = rng() < c.slowProbability ? 'slow' : 'medium';
      const ang = rng() * Math.PI * 2;
      s.illusion = {
        dir: { x: Math.cos(ang), y: Math.sin(ang) },
        speed: uniform(rng, c.bgSpeedMin, c.bgSpeedMax),
      };
    } else if (i === 0) {
      s.speed = rng() < 0.5 ? 'slow' : 'medium';
    } else {
      s.speed = SPEEDS[Math.floor(rng() * 3)];
    }
  });
  // măcar un segment rapid de control
  const controls = segs.map((s, i) => ({ s, i })).filter(({ s, i }) => i > 0 && !s.illusion);
  if (controls.length && !controls.some(({ s }) => s.speed === 'fast')) {
    controls[Math.floor(rng() * controls.length)].s.speed = 'fast';
  }
  return segs;
}

export interface Background {
  /** deplasarea totală a fundalului până la momentul t (minSide) */
  offset(t: number): Vec;
  velocity(t: number): Vec;
  /** segmentul cu iluzie activ la momentul t, dacă există */
  activeIllusion(t: number): Segment | null;
}

const STEP = 0.001;

const ease = (u: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, u)))) / 2;

function bgVelocity(plan: TestPlan, t: number): Vec {
  for (const s of plan.segments) {
    if (!s.illusion || t < s.start || t > s.end) continue;
    const r = CONFIG.illusion.rampSec;
    const k = Math.min(ease((t - s.start) / r), ease((s.end - t) / r));
    return { x: s.illusion.dir.x * s.illusion.speed * k, y: s.illusion.dir.y * s.illusion.speed * k };
  }
  return { x: 0, y: 0 };
}

function interpArr(arr: Float64Array, t: number): number {
  const k = Math.min(arr.length - 1.000001, Math.max(0, t / STEP));
  const i = Math.floor(k);
  const f = k - i;
  return arr[i] * (1 - f) + arr[i + 1] * f;
}

export function createBackground(plan: TestPlan): Background {
  const n = Math.ceil((plan.duration + 1) / STEP) + 2;
  const ox = new Float64Array(n);
  const oy = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const v = bgVelocity(plan, (i - 1) * STEP);
    ox[i] = ox[i - 1] + v.x * STEP;
    oy[i] = oy[i - 1] + v.y * STEP;
  }
  return {
    offset: (t) => ({ x: interpArr(ox, t), y: interpArr(oy, t) }),
    velocity: (t) => bgVelocity(plan, t),
    activeIllusion: (t) =>
      plan.segments.find((s) => s.illusion && t >= s.start && t <= s.end) ?? null,
  };
}

export interface IllusionModel {
  /** cât de deplasată ar trebui să pară ținta pentru un om (model simplificat) */
  offset(t: number): Vec;
}

/** Model de percepție: integrator cu pierderi al vitezei fundalului, cu semn opus.
 *  Îl folosim doar pentru vizualizare (debug) și pentru botul de calibrare `simhuman`. */
export function createIllusionModel(plan: TestPlan, bg: Background): IllusionModel {
  const { gain, tau } = CONFIG.illusion.model;
  const n = Math.ceil((plan.duration + 1) / STEP) + 2;
  const ox = new Float64Array(n);
  const oy = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const v = bg.velocity((i - 1) * STEP);
    ox[i] = ox[i - 1] + STEP * (-gain * v.x - ox[i - 1] / tau);
    oy[i] = oy[i - 1] + STEP * (-gain * v.y - oy[i - 1] / tau);
  }
  return { offset: (t) => ({ x: interpArr(ox, t), y: interpArr(oy, t) }) };
}
