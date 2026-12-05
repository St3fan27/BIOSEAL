// Extragerea feature-urilor dintr-o înregistrare. Funcții pure și deterministe.
// Unități: distanțe în minSide, timpi în secunde.

import { CONFIG } from '../config';
import type { Recording, Vec } from '../types';
import { bandMean, bandPower, type Psd, welchPsd } from './fft';
import { jumpOffset } from '../target/motion';
import { type Grid, interpTarget, resample } from './resample';
import { derivative, findPeaks, leastSquares, mean, movingAverage, pearson, runIds, std } from './signal';
import { velocityXcorr, type XcorrResult } from './xcorr';

export interface JumpResult {
  t: number;
  dist: number;
  /** timpul până la începutul corecției */
  reaction: number | null;
  /** cât durează corecția (până acoperă o fracțiune din salt) */
  duration: number | null;
}

export interface IllusionSegmentResult {
  start: number;
  end: number;
  dir: Vec;
  /** eroarea medie pe direcția opusă fundalului, minus baza de control */
  bias: number | null;
}

export interface Features {
  coverage: number;
  lag: { mean: number | null; peak: number | null; windows: number[]; windowStd: number | null };
  jumps: JumpResult[];
  submovements: { count: number; rate: number; intervalCV: number | null };
  velocityProfile: { meanCorr: number | null; n: number };
  tremor: { ratio: number | null; bandRms: number };
  illusion: {
    bias: number | null;
    z: number | null;
    sigma: number;
    consistency: number;
    segments: IllusionSegmentResult[];
  };
  variability: { value: number | null; parts: Record<string, number> };
  rmsError: number | null;
}

export interface Analysis {
  features: Features;
  debug: {
    grid: Grid;
    /** eroarea reziduală proiectată pe direcția opusă fundalului (NaN în afara ferestrelor de iluzie) */
    projErr: Float64Array;
    xcorr: XcorrResult | null;
    psd: Psd | null;
  };
}

export function analyze(rec: Recording): Analysis {
  const A = CONFIG.analysis;
  const fs = A.sampleRate;
  const plan = rec.plan;
  const g = resample(rec, fs, A.start, plan.duration, A.linearGap, A.holdGap);
  const n = g.n;
  const idx = (t: number) => Math.round((t - A.start) * fs);

  let validCount = 0;
  for (let i = 0; i < n; i++) validCount += g.valid[i];
  const coverage = n ? validCount / n : 0;

  // viteze (cursor netezit ușor)
  const cxs = movingAverage(g.cx, A.smoothWin);
  const cys = movingAverage(g.cy, A.smoothWin);
  const vcx = derivative(cxs, fs);
  const vcy = derivative(cys, fs);
  const vtx = derivative(g.tx, fs);
  const vty = derivative(g.ty, fs);

  // mască în jurul salturilor (vârfurile de viteză ar strica restul analizei)
  const jumpMask = new Uint8Array(n);
  for (const j of plan.jumps) {
    for (let i = Math.max(0, idx(j.t - A.jumpMaskBefore)); i <= Math.min(n - 1, idx(j.t + A.jumpMaskAfter)); i++)
      jumpMask[i] = 1;
  }
  const usable = new Uint8Array(n);
  for (let i = 0; i < n; i++) usable[i] = g.valid[i] && !jumpMask[i] ? 1 : 0;

  // ── lag ────────────────────────────────────────────────────────────
  const kMin = Math.round(A.lagMin * fs);
  const kMax = Math.round(A.lagMax * fs);
  const xc = velocityXcorr(vtx, vty, vcx, vcy, usable, 0, n, kMin, kMax, fs);
  const winN = Math.round(A.lagWindowSec * fs);
  const stepN = Math.round(A.lagWindowStep * fs);
  const windows: number[] = [];
  for (let s = 0; s + winN <= n; s += stepN) {
    let c = 0;
    for (let i = s; i < s + winN; i++) c += usable[i];
    if (c < 0.6 * winN) continue;
    const r = velocityXcorr(vtx, vty, vcx, vcy, usable, s, s + winN, kMin, kMax, fs);
    if (r && r.peak >= A.lagWindowMinCorr) windows.push(r.lag);
  }
  const L = xc ? xc.lag : 0;

  // ținta decalată cu lag-ul estimat → eroarea reziduală „cu întârzierea scoasă”
  const lagged = interpTarget(
    rec.target,
    g.t.map((t) => t - L),
  );
  const rx = new Float64Array(n);
  const ry = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    rx[i] = g.cx[i] - lagged.x[i];
    ry[i] = g.cy[i] - lagged.y[i];
  }
  const vlx = derivative(lagged.x, fs);
  const vly = derivative(lagged.y, fs);

  // ── rmsError (doar sanity check) ───────────────────────────────────
  let se = 0;
  for (let i = 0; i < n; i++) if (g.valid[i]) se += (g.cx[i] - g.tx[i]) ** 2 + (g.cy[i] - g.ty[i]) ** 2;
  const rmsError = validCount ? Math.sqrt(se / validCount) : null;

  // ── reacția la salturi ─────────────────────────────────────────────
  // viteza țintei fără salturi, decalată cu lag-ul: o scădem ca să rămână doar corecția
  const smx = new Float64Array(n);
  const smy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = jumpOffset(plan.jumps, g.t[i] - L);
    smx[i] = lagged.x[i] - o.x;
    smy[i] = lagged.y[i] - o.y;
  }
  const vsx = derivative(smx, fs);
  const vsy = derivative(smy, fs);
  const jumps: JumpResult[] = [];
  for (const j of plan.jumps) {
    const dist = Math.hypot(j.dx, j.dy);
    const res: JumpResult = { t: j.t, dist, reaction: null, duration: null };
    jumps.push(res);
    const ux = j.dx / dist;
    const uy = j.dy / dist;
    const i0 = idx(j.t);
    const iB = i0 - Math.round(A.jumpBaselineSec * fs);
    const iE = i0 + Math.round(A.jumpSearchSec * fs);
    if (iB < 0 || iE >= n) continue;
    let vc = 0;
    for (let i = iB; i <= iE; i++) vc += g.valid[i];
    if (vc < 0.9 * (iE - iB + 1)) continue;
    const vp = (i: number) => (vcx[i] - vsx[i]) * ux + (vcy[i] - vsy[i]) * uy;
    let base = 0;
    for (let i = iB; i < i0 - 3; i++) base += vp(i);
    base /= Math.max(1, i0 - 3 - iB);
    let peak = -Infinity;
    for (let i = i0; i <= iE; i++) peak = Math.max(peak, vp(i));
    if (peak - base < A.jumpMinPeakSpeed) continue;
    const thr = base + A.jumpOnsetFrac * (peak - base);
    let onset = -1;
    for (let i = i0; i <= iE; i++) {
      if (vp(i) > thr) {
        onset = i;
        break;
      }
    }
    if (onset < 0) continue;
    res.reaction = g.t[onset] - j.t;
    let covered = 0;
    for (let i = onset; i <= iE; i++) {
      covered += (vp(i) - base) / fs;
      if (covered >= A.jumpCoverFrac * dist) {
        res.duration = (i - onset) / fs;
        break;
      }
    }
  }

  // ── submișcări (corecții) pe viteza relativă cursor − țintă ─────────
  const sp = new Float64Array(n);
  for (let i = 0; i < n; i++) sp[i] = Math.hypot(vcx[i] - vlx[i], vcy[i] - vly[i]);
  const sps = movingAverage(sp, A.submoveSmoothWin);
  const peaks = findPeaks(sps, usable, A.submoveMinProminence);
  const runs = runIds(usable);
  let usableCount = 0;
  for (let i = 0; i < n; i++) usableCount += usable[i];
  const usableDur = usableCount / fs;
  const intervals: number[] = [];
  for (let k = 1; k < peaks.length; k++) {
    if (runs[peaks[k].i] === runs[peaks[k - 1].i]) intervals.push((peaks[k].i - peaks[k - 1].i) / fs);
  }
  const intervalCV = intervals.length >= 3 ? std(intervals) / mean(intervals) : null;

  // ── profilul de viteză al fiecărei corecții vs. clopotul minimum-jerk ──
  const bell: number[] = [];
  for (let k = 0; k <= 20; k++) {
    const u = k / 20;
    bell.push(30 * u * u * (1 - u) * (1 - u));
  }
  const corrs: number[] = [];
  for (let k = 0; k < peaks.length; k++) {
    const p = peaks[k];
    const prev = k > 0 && runs[peaks[k - 1].i] === runs[p.i] ? peaks[k - 1] : null;
    const next = k < peaks.length - 1 && runs[peaks[k + 1].i] === runs[p.i] ? peaks[k + 1] : null;
    const argmin = (a: number, b: number) => {
      let m = a;
      for (let i = a; i <= b; i++) if (sps[i] < sps[m]) m = i;
      return m;
    };
    const left = prev ? argmin(prev.i, p.i) : p.left;
    const right = next ? argmin(p.i, next.i) : p.right;
    const dur = (right - left) / fs;
    if (dur < A.submoveMinDur || dur > A.submoveMaxDur) continue;
    const seg: number[] = [];
    for (let q = 0; q <= 20; q++) {
      const x = left + ((right - left) * q) / 20;
      const i = Math.floor(x);
      const f = x - i;
      seg.push(sps[i] * (1 - f) + sps[Math.min(i + 1, n - 1)] * f);
    }
    corrs.push(pearson(seg, bell));
  }

  // ── tremor fiziologic: puterea 8–12 Hz a erorii reziduale ──────────
  const hpW = Math.round(A.tremorHighpassSec * fs) | 1;
  const lowx = movingAverage(rx, hpW);
  const lowy = movingAverage(ry, hpW);
  const hx = new Float64Array(n);
  const hy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    hx[i] = rx[i] - lowx[i];
    hy[i] = ry[i] - lowy[i];
  }
  const psd = welchPsd(hx, hy, g.valid, fs, A.welchSize);
  let ratio: number | null = null;
  let bandRms = 0;
  if (psd) {
    const b = bandMean(psd, A.tremorBand[0], A.tremorBand[1]);
    const r = bandMean(psd, A.tremorRefBand[0], A.tremorRefBand[1]);
    ratio = r > 1e-16 ? b / r : null;
    bandRms = Math.sqrt(bandPower(psd, A.tremorBand[0], A.tremorBand[1]));
  }

  // ── iluzia: eroarea pe direcția opusă fundalului, iluzie vs control ──
  // Regresie pe toate datele: reziduul = constantă + termeni de viteză/accelerație ai țintei
  // (erorile normale de urmărire) + câte un offset pe fiecare fereastră de iluzie,
  // pe direcția opusă fundalului (∥) și perpendicular pe ea (⊥, martor: aici nu ar trebui să fie efect).
  const avx = derivative(movingAverage(vlx, 9), fs);
  const avy = derivative(movingAverage(vly, 9), fs);
  const illSegs = plan.segments.filter((s) => s.illusion);
  const segResults: IllusionSegmentResult[] = illSegs.map((s) => ({
    start: s.start,
    end: s.end,
    dir: s.illusion!.dir,
    bias: null,
  }));
  /** zone de tranziție (efectul abia începe / se stinge): nu le folosim deloc */
  const excluded = new Uint8Array(n);
  const winOf = new Int32Array(n).fill(-1);
  const wins: { k: number; a: number; b: number }[] = [];
  illSegs.forEach((s, k) => {
    for (let i = Math.max(0, idx(s.start)); i <= Math.min(n - 1, idx(s.end + A.illusionTail + 0.3)); i++)
      excluded[i] = 1;
    const a = Math.max(0, idx(s.start + A.illusionDelay));
    const b = Math.min(n - 1, idx(s.end + A.illusionTail));
    let c = 0;
    for (let i = a; i <= b; i++) c += usable[i];
    if (b > a && c >= A.illusionMinValidFrac * (b - a + 1)) wins.push({ k, a, b });
  });
  for (const w of wins) for (let i = w.a; i <= w.b; i++) {
    excluded[i] = 0;
    winOf[i] = wins.indexOf(w);
  }
  const K = wins.length;
  const P = 6 + 2 * K;
  const rows: number[][] = [];
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!usable[i] || excluded[i]) continue;
    const rx_ = new Array(P).fill(0);
    const ry_ = new Array(P).fill(0);
    rx_[0] = 1;
    ry_[1] = 1;
    rx_[2] = vlx[i];
    ry_[3] = vly[i];
    rx_[4] = avx[i];
    ry_[5] = avy[i];
    const w = winOf[i];
    if (w >= 0) {
      const d = segResults[wins[w].k].dir;
      rx_[6 + w] = -d.x;
      ry_[6 + w] = -d.y;
      rx_[6 + K + w] = -d.y;
      ry_[6 + K + w] = d.x;
    }
    rows.push(rx_, ry_);
    ys.push(rx[i], ry[i]);
  }
  const beta = K ? leastSquares(rows, ys) : null;

  const projErr = new Float64Array(n).fill(NaN);
  const nullVals: number[] = [];
  if (beta) {
    // reziduul după scoaterea erorilor normale de urmărire
    const ex = new Float64Array(n);
    const ey = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      ex[i] = rx[i] - (beta[0] + beta[2] * vlx[i] + beta[4] * avx[i]);
      ey[i] = ry[i] - (beta[1] + beta[3] * vly[i] + beta[5] * avy[i]);
    }
    wins.forEach((w, j) => {
      segResults[w.k].bias = beta[6 + j];
      nullVals.push(beta[6 + K + j]);
      const d = segResults[w.k].dir;
      for (let i = w.a; i <= w.b; i++) if (usable[i]) projErr[i] = -(ex[i] * d.x + ey[i] * d.y);
    });
    // ferestre de control de aceeași lungime, proiectate pe direcțiile iluziilor
    const chunk = Math.round(wins.reduce((s, w) => s + w.b - w.a + 1, 0) / K);
    const ctrl = usable.map((u, i) => (u && !excluded[i] && winOf[i] < 0 ? 1 : 0));
    const ctrlRuns = runIds(ctrl);
    let start = -1;
    for (let i = 0; i <= n; i++) {
      const r = i < n ? ctrlRuns[i] : -1;
      if (start >= 0 && (r !== ctrlRuns[start] || i - start >= chunk)) {
        if (i - start >= chunk) {
          let mx = 0;
          let my = 0;
          for (let q = start; q < i; q++) {
            mx += ex[q];
            my += ey[q];
          }
          mx /= i - start;
          my /= i - start;
          for (const w of wins) {
            const d = segResults[w.k].dir;
            nullVals.push(-(mx * d.x + my * d.y));
          }
        }
        start = r >= 0 ? i : -1;
      } else if (start < 0 && r >= 0) start = i;
    }
  }
  const biasVals = segResults.filter((s) => s.bias !== null).map((s) => s.bias!);
  const bias = biasVals.length ? mean(biasVals) : null;
  const sigma = Math.max(
    A.illusionMinSigma,
    nullVals.length ? Math.sqrt(nullVals.reduce((s, v) => s + v * v, 0) / nullVals.length) : 0,
  );
  const z = bias !== null ? bias / (sigma / Math.sqrt(biasVals.length)) : null;
  const consistency = biasVals.length ? biasVals.filter((v) => v > 0).length / biasVals.length : 0;

  // ── variabilitate ──────────────────────────────────────────────────
  const windowStd = windows.length >= 3 ? std(windows) : null;
  const reactions = jumps.map((j) => j.reaction).filter((r): r is number => r !== null);
  const parts: Record<string, number> = {};
  if (windowStd !== null) parts.lag = Math.min(1, windowStd / 0.03);
  if (reactions.length >= 2) parts.jump = Math.min(1, std(reactions) / 0.04);
  if (intervalCV !== null) parts.intervals = Math.min(1, intervalCV / 0.4);
  const pv = Object.values(parts);

  return {
    features: {
      coverage,
      lag: { mean: xc ? xc.lag : null, peak: xc ? xc.peak : null, windows, windowStd },
      jumps,
      submovements: { count: peaks.length, rate: usableDur > 0 ? peaks.length / usableDur : 0, intervalCV },
      velocityProfile: { meanCorr: corrs.length ? mean(corrs) : null, n: corrs.length },
      tremor: { ratio, bandRms },
      illusion: { bias, z, sigma, consistency, segments: segResults },
      variability: { value: pv.length ? mean(pv) : null, parts },
      rmsError,
    },
    debug: { grid: g, projErr, xcorr: xc, psd },
  };
}
