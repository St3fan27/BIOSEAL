// „Atinge cercul”: o atingere reală produce, pe lângă evenimentul de touch, un mic șoc în accelerometru
// și o micro-rotație în giroscop. O atingere injectată din software nu are șocul fizic.
// Funcții pure.

import { CONFIG } from '../config';
import type { MotionSample, TapTrial } from '../types';
import type { CommandStatus } from './phoneTremor';
import { mean, std } from './signal';

export interface TapFeatures {
  index: number;
  hit: boolean;
  pointerType: string | null;
  /** de la apariția cercului la atingere: doar informativ, NU penalizăm viteza */
  reactionTime: number | null;
  joltDetected: boolean | null;
  joltLatency: number | null;
  joltPeak: number | null;
  joltBaseline: number | null;
  gyroTilt: boolean | null;
  contactAreaDynamics: boolean | null;
  coherent: boolean;
}

export interface TapTrace {
  /** ms relativ la pointerdown */
  t: number[];
  accel: number[];
  gyro: number[];
}

export interface TapAnalysis {
  status: CommandStatus;
  score: number | null;
  message: string;
  taps: TapFeatures[];
  joltLatencyConsistency: boolean | null;
  traces: (TapTrace | null)[];
}

type Mag = (s: MotionSample) => number | null;
const accelMag: Mag = (s) => (s.ax === null || s.ay === null || s.az === null ? null : Math.hypot(s.ax, s.ay, s.az));
const gyroMag: Mag = (s) => (s.ra === null || s.rb === null || s.rg === null ? null : Math.hypot(s.ra, s.rb, s.rg));

/** high-pass: valoarea minus media locală pe ±halfWidth ms */
function highPass(pts: { t: number; v: number }[], halfWidth: number): { t: number; v: number }[] {
  return pts.map((p) => {
    let s = 0;
    let c = 0;
    for (const q of pts) {
      if (Math.abs(q.t - p.t) <= halfWidth) {
        s += q.v;
        c++;
      }
    }
    return { t: p.t, v: p.v - s / c };
  });
}

interface ShockResult {
  detected: boolean | null;
  peak: number | null;
  baseline: number | null;
  latency: number | null;
  trace: { t: number; v: number }[];
}

function detectShock(motion: MotionSample[], down: number, mag: Mag, k: number, absMin: number): ShockResult {
  const c = CONFIG.phone.tapTarget;
  const raw = motion
    .filter((s) => s.t >= down + c.windowMs[0] - c.hpHalfWidthMs && s.t <= down + c.windowMs[1] + c.hpHalfWidthMs)
    .map((s) => ({ t: s.t, v: mag(s) }))
    .filter((p): p is { t: number; v: number } => p.v !== null);
  const hp = highPass(raw, c.hpHalfWidthMs).filter((p) => p.t >= down + c.windowMs[0] && p.t <= down + c.windowMs[1]);
  const trace = hp.map((p) => ({ t: p.t - down, v: p.v }));
  const base = hp.filter((p) => p.t >= down + c.baselineMs[0] && p.t <= down + c.baselineMs[1]).map((p) => p.v);
  const search = hp.filter((p) => p.t >= down + c.searchMs[0] && p.t <= down + c.searchMs[1]);
  if (base.length < 3 || !search.length) return { detected: null, peak: null, baseline: null, latency: null, trace };
  const baseline = Math.sqrt(base.reduce((s, v) => s + v * v, 0) / base.length);
  let best = search[0];
  for (const p of search) if (Math.abs(p.v) > Math.abs(best.v)) best = p;
  const peak = Math.abs(best.v);
  return { detected: peak > k * baseline && peak > absMin, peak, baseline, latency: best.t - down, trace };
}

export function analyzeTaps(trials: TapTrial[], motion: MotionSample[]): TapAnalysis {
  const c = CONFIG.phone.tapTarget;
  const taps: TapFeatures[] = [];
  const traces: (TapTrace | null)[] = [];
  let anyMotion = false;

  trials.forEach((tr, index) => {
    const down = tr.downAt;
    const downEv = tr.events.find((e) => e.type === 'down');
    if (down === null || !downEv) {
      taps.push({
        index,
        hit: false,
        pointerType: null,
        reactionTime: null,
        joltDetected: null,
        joltLatency: null,
        joltPeak: null,
        joltBaseline: null,
        gyroTilt: null,
        contactAreaDynamics: null,
        coherent: false,
      });
      traces.push(null);
      return;
    }
    const jolt = detectShock(motion, down, accelMag, c.joltK, c.joltAbsMin);
    const gyro = detectShock(motion, down, gyroMag, c.gyroK, c.gyroAbsMin);
    if (jolt.detected !== null || gyro.detected !== null) anyMotion = true;

    // suprafața de contact: un deget real se turtește și apoi se ridică
    const areas = tr.events
      .filter((e) => e.type !== 'up' && e.width > 1 && e.height > 1)
      .map((e) => e.width * e.height);
    let contactAreaDynamics: boolean | null = null;
    if (areas.length >= 2) {
      const mx = Math.max(...areas);
      contactAreaDynamics = (mx - Math.min(...areas)) / mx > c.areaMinChange;
    }

    taps.push({
      index,
      hit: true,
      pointerType: downEv.pointerType,
      reactionTime: down - tr.appearAt,
      joltDetected: jolt.detected,
      joltLatency: jolt.detected ? jolt.latency : null,
      joltPeak: jolt.peak,
      joltBaseline: jolt.baseline,
      gyroTilt: gyro.detected,
      contactAreaDynamics,
      // giroscopul confirmă; un șoc foarte clar e suficient și fără el
      coherent:
        jolt.detected === true &&
        (gyro.detected !== false || (jolt.peak ?? 0) > 2 * c.joltK * (jolt.baseline ?? Infinity)),
    });
    const tt = jolt.trace.map((p) => p.t);
    traces.push({
      t: tt,
      accel: jolt.trace.map((p) => p.v),
      gyro: tt.map((t) => gyro.trace.find((g) => g.t === t)?.v ?? NaN),
    });
  });

  const hits = taps.filter((t) => t.hit);
  const lat = taps.filter((t) => t.joltLatency !== null).map((t) => t.joltLatency!);
  const joltLatencyConsistency = lat.length >= 2 ? std(lat) > c.latencyMinStdMs : null;
  const base = { taps, traces, joltLatencyConsistency };

  if (!hits.length) return { ...base, status: 'UNSURE', score: null, message: 'Nicio atingere pe cerc.' };
  if (!anyMotion) return { ...base, status: 'SKIPPED', score: null, message: 'Nu am primit date de la senzori.' };
  const wrong = hits.find((t) => t.pointerType !== 'touch');
  if (wrong)
    return {
      ...base,
      status: 'BOT',
      score: 0,
      message: `Atingerile nu vin de la un ecran tactil (pointerType = ${wrong.pointerType}).`,
    };

  const coherent = hits.filter((t) => t.coherent).length;
  const jolts = hits.filter((t) => t.joltDetected).length;
  let score = coherent / trials.length;
  if (joltLatencyConsistency === false) score *= 0.8;

  if (coherent >= c.minCoherent)
    return {
      ...base,
      status: 'HUMAN',
      score,
      message: `${coherent} din ${trials.length} atingeri au produs un șoc fizic coerent (latență medie ${Math.round(mean(lat))} ms).`,
    };
  if (jolts === 0 && hits.length >= 2)
    return {
      ...base,
      status: 'BOT',
      score: 0,
      message: 'Atingerile nu au produs niciun șoc în accelerometru. Par injectate din software.',
    };
  return {
    ...base,
    status: 'UNSURE',
    score,
    message: 'Semnal slab (poate telefonul e pe o suprafață moale). Mai încearcă o dată.',
  };
}
