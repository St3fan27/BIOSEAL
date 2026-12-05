// Resampling uniform al înregistrării (evenimentele de pointer vin neregulat).

import type { Recording, Sample } from '../types';

export interface Grid {
  fs: number;
  n: number;
  t: Float64Array;
  cx: Float64Array;
  cy: Float64Array;
  valid: Uint8Array;
  tx: Float64Array;
  ty: Float64Array;
}

/** Interpolare liniară a țintei (care e mereu definită). */
export function interpTarget(samples: Sample[], times: ArrayLike<number>): { x: Float64Array; y: Float64Array } {
  const n = times.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  if (!samples.length) return { x, y };
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = times[i];
    while (j < samples.length - 2 && samples[j + 1].t <= t) j++;
    const a = samples[j];
    const b = samples[Math.min(j + 1, samples.length - 1)];
    if (t <= a.t || a === b) {
      x[i] = a.x;
      y[i] = a.y;
    } else if (t >= b.t) {
      x[i] = b.x;
      y[i] = b.y;
    } else {
      const f = (t - a.t) / (b.t - a.t);
      x[i] = a.x + (b.x - a.x) * f;
      y[i] = a.y + (b.y - a.y) * f;
    }
  }
  return { x, y };
}

/** Cursorul: interpolare liniară între evenimente apropiate; dacă nu vin evenimente,
 *  pointerul stă pe loc (așa funcționează pointermove). Peste holdGap = date lipsă. */
export function interpCursor(
  samples: Sample[],
  times: ArrayLike<number>,
  gaps: [number, number][],
  linearGap: number,
  holdGap: number,
): { x: Float64Array; y: Float64Array; valid: Uint8Array } {
  const n = times.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const valid = new Uint8Array(n);
  if (!samples.length) return { x, y, valid };
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = times[i];
    while (j < samples.length - 1 && samples[j + 1].t <= t) j++;
    const a = samples[j];
    if (t < a.t) {
      x[i] = a.x;
      y[i] = a.y;
      continue;
    }
    const b = j < samples.length - 1 ? samples[j + 1] : null;
    if (b && b.t - a.t <= linearGap) {
      const f = (t - a.t) / (b.t - a.t || 1);
      x[i] = a.x + (b.x - a.x) * f;
      y[i] = a.y + (b.y - a.y) * f;
      valid[i] = 1;
    } else {
      x[i] = a.x;
      y[i] = a.y;
      valid[i] = t - a.t <= holdGap ? 1 : 0;
    }
    for (const [g0, g1] of gaps) if (t >= g0 && t <= g1) valid[i] = 0;
  }
  return { x, y, valid };
}

export function resample(
  rec: Recording,
  fs: number,
  tStart: number,
  tEnd: number,
  linearGap: number,
  holdGap: number,
): Grid {
  const n = Math.max(0, Math.floor((tEnd - tStart) * fs));
  const t = new Float64Array(n);
  for (let i = 0; i < n; i++) t[i] = tStart + i / fs;
  const c = interpCursor(rec.cursor, t, rec.gaps, linearGap, holdGap);
  const g = interpTarget(rec.target, t);
  return { fs, n, t, cx: c.x, cy: c.y, valid: c.valid, tx: g.x, ty: g.y };
}
