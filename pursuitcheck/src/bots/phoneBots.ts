// Date de senzori simulate pentru modulul telefon. Permit testarea pe laptop, fără senzori reali.
//
//  still       – telefon pe masă / suport fix: doar zgomotul senzorului. Pică la „Ține-l nemișcat”.
//  shaker      – sinusoidă pură de 10 Hz + zgomot (motor, shaker). Pică din cauza entropiei mici.
//  injectedTap – mână reală (tremor prezent), dar atingerile sunt injectate din software,
//                fără șoc în accelerometru. Pică la „Atinge cercul”.
//
// Profilul 'hand' cu șocuri (`addJolt`) e un „om sintetic”, folosit doar în evaluarea offline.

import type { MotionSample, PhoneBotKind } from '../types';
import { gaussian, mulberry32, uniform } from '../util/rng';

export type MotionProfile = 'table' | 'shaker' | 'hand';

export const PHONE_BOT_LABELS: Record<PhoneBotKind, string> = {
  still: 'still: telefon pus pe masă, atingeri injectate',
  shaker: 'shaker: vibrație mecanică de 10 Hz, atingeri injectate',
  injectedTap: 'injectedTap: tremor de mână real, dar atingeri fără șoc fizic',
};

export const PHONE_BOT_PROFILE: Record<PhoneBotKind, MotionProfile> = {
  still: 'table',
  shaker: 'shaker',
  injectedTap: 'hand',
};

export interface MotionGenerator {
  next(tMs: number): MotionSample;
  /** un șoc fizic de atingere la momentul tMs (doar pentru omul sintetic) */
  addJolt(tMs: number): void;
}

/** Rezonator AR(2): zgomot de bandă îngustă în jurul lui f0, ca tremorul fiziologic. */
function resonator(f0: number, fs: number, r: number) {
  const a1 = 2 * r * Math.cos((2 * Math.PI * f0) / fs);
  const a2 = -r * r;
  let y1 = 0;
  let y2 = 0;
  return (e: number) => {
    const y = a1 * y1 + a2 * y2 + e;
    y2 = y1;
    y1 = y;
    return y;
  };
}

export function createMotionGenerator(profile: MotionProfile, seed: number, rateHz: number): MotionGenerator {
  const rng = mulberry32((seed ^ 0x7f4a7c15) >>> 0);
  const g = () => gaussian(rng);
  const res = [0, 1, 2].map(() => resonator(uniform(rng, 8.5, 10.5), rateHz, 0.9));
  const drift = [0, 1, 2].map(() => ({ f: uniform(rng, 0.3, 1.0), ph: rng() * 6.28, a: uniform(rng, 0.6, 1.6) }));
  const shakePh = [0, 1, 2].map(() => rng() * 6.28);
  const pink = [0, 0, 0];
  const grav = profile === 'table' ? [0, 0, 9.81] : [0.4, 4.2, 8.85];
  const jolts: { t: number; lat: number; amp: number; gyroAmp: number; axis: number }[] = [];

  return {
    addJolt(tMs: number) {
      jolts.push({
        t: tMs,
        lat: uniform(rng, 5, 35),
        amp: uniform(rng, 0.35, 1.2),
        gyroAmp: uniform(rng, 3, 9),
        axis: Math.floor(rng() * 3),
      });
    },
    next(tMs: number): MotionSample {
      const t = tMs / 1000;
      const gyro = [0, 0, 0];
      const acc = [0, 0, 0];
      for (let i = 0; i < 3; i++) {
        if (profile === 'table') {
          gyro[i] = 0.04 * g();
          acc[i] = 0.012 * g();
        } else if (profile === 'shaker') {
          const s = Math.sin(2 * Math.PI * 10 * t + shakePh[i]);
          gyro[i] = 3 * s + 0.04 * g();
          acc[i] = 0.12 * s + 0.012 * g();
        } else {
          const trem = res[i](0.22 * g());
          pink[i] = 0.9 * pink[i] + 0.12 * g();
          const d = drift[i];
          gyro[i] = d.a * Math.sin(2 * Math.PI * d.f * t + d.ph) + trem + pink[i] + 0.04 * g();
          acc[i] = 0.03 * trem + 0.02 * pink[i] + 0.012 * g();
        }
      }
      for (const j of jolts) {
        const dt = tMs - (j.t + j.lat);
        if (dt < 0 || dt > 150) continue;
        // oscilație amortizată ~15 Hz: telefonul ținut în mână „sună” scurt după impact
        acc[2] += j.amp * Math.exp(-dt / 25) * Math.cos((2 * Math.PI * dt) / 65);
        acc[1] += 0.4 * j.amp * Math.exp(-dt / 25) * Math.cos((2 * Math.PI * dt) / 65 + 1);
        gyro[j.axis] += j.gyroAmp * Math.exp(-dt / 50);
      }
      return {
        t: tMs,
        ax: grav[0] + acc[0],
        ay: grav[1] + acc[1],
        az: grav[2] + acc[2],
        ra: gyro[0],
        rb: gyro[1],
        rg: gyro[2],
      };
    },
  };
}

/** Eșantioane offline cu jitter de timp realist (pentru evaluare). */
export function synthMotion(gen: MotionGenerator, t0: number, durMs: number, rateHz: number, seed: number): MotionSample[] {
  const rng = mulberry32(seed);
  const out: MotionSample[] = [];
  for (let t = t0; t <= t0 + durMs; t += 1000 / rateHz) out.push(gen.next(t + gaussian(rng) * 1.5));
  return out;
}
