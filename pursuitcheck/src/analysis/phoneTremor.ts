// „Ține-l nemișcat”: tremorul fiziologic al mâinii (~8–12 Hz), din giroscop (principal) sau accelerometru.
// Funcții pure: primesc eșantioanele și calibrarea, întorc feature-uri și verdict.

import { CONFIG } from '../config';
import type { MotionSample } from '../types';
import { fftInPlace } from './fft';
import { sigmoid } from './signal';

export type CommandStatus = 'HUMAN' | 'UNSURE' | 'BOT' | 'SKIPPED' | 'RETRY';

export interface Calibration {
  gyroNoise?: number;
  accelNoise?: number;
}

export interface HoldStillFeatures {
  sensor: 'gyro' | 'accel';
  fs: number;
  n: number;
  /** energia în 2–20 Hz */
  microMotion: number;
  microRms: number;
  /** energia 8–12 Hz / energia 2–20 Hz */
  tremorRatio: number;
  /** energia 6–14 Hz / energia 2–20 Hz */
  tremorWideRatio: number;
  /** entropia spectrului în 3–20 Hz, normalizată 0–1 */
  spectralEntropy: number;
  /** energia în 0.5–3 Hz */
  voluntaryMotion: number;
  voluntaryRms: number;
  peakFreq: number;
  noiseFloor: number;
}

export interface HoldStillAnalysis {
  status: CommandStatus;
  score: number | null;
  message: string;
  features: HoldStillFeatures | null;
  spectrum: { f: number[]; p: number[] } | null;
}

type Axis = 'ax' | 'ay' | 'az' | 'ra' | 'rb' | 'rg';
const GYRO: Axis[] = ['ra', 'rb', 'rg'];
const ACCEL: Axis[] = ['ax', 'ay', 'az'];

function hasChannel(samples: MotionSample[], axes: Axis[]): boolean {
  const ok = samples.filter((s) => axes.every((a) => s[a] !== null)).length;
  return ok >= 0.7 * samples.length;
}

function median(a: number[]): number {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
}

/** Spectrul de putere (unilateral, însumat pe axe), după resampling uniform și detrend liniar. */
export function motionSpectrum(
  samples: MotionSample[],
  axes: Axis[],
): { f: Float64Array; p: Float64Array; df: number; fs: number; n: number } | null {
  const pts = samples.filter((s) => axes.every((a) => s[a] !== null)).sort((a, b) => a.t - b.t);
  if (pts.length < 8) return null;
  const dts: number[] = [];
  for (let i = 1; i < pts.length; i++) if (pts[i].t > pts[i - 1].t) dts.push(pts[i].t - pts[i - 1].t);
  const fs = 1000 / median(dts);
  if (!Number.isFinite(fs)) return null;
  const t0 = pts[0].t;
  const n = Math.floor(((pts[pts.length - 1].t - t0) / 1000) * fs) + 1;
  let size = 256;
  while (size < n) size *= 2;
  const w = new Float64Array(n);
  let w2 = 0;
  for (let i = 0; i < n; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, n - 1));
    w2 += w[i] * w[i];
  }
  const half = size / 2;
  const p = new Float64Array(half + 1);
  for (const ax of axes) {
    // resampling liniar la rata estimată
    const x = new Float64Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const t = t0 + (i * 1000) / fs;
      while (j < pts.length - 2 && pts[j + 1].t <= t) j++;
      const a = pts[j];
      const b = pts[Math.min(j + 1, pts.length - 1)];
      const f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
      x[i] = (a[ax] as number) + ((b[ax] as number) - (a[ax] as number)) * f;
    }
    // detrend liniar (scoate gravitația și deriva lentă)
    let st = 0;
    let sx = 0;
    let stt = 0;
    let stx = 0;
    for (let i = 0; i < n; i++) {
      st += i;
      sx += x[i];
      stt += i * i;
      stx += i * x[i];
    }
    const den = n * stt - st * st;
    const slope = den ? (n * stx - st * sx) / den : 0;
    const icpt = (sx - slope * st) / n;
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let i = 0; i < n; i++) re[i] = (x[i] - (icpt + slope * i)) * w[i];
    fftInPlace(re, im);
    for (let k = 0; k <= half; k++) {
      const scale = k === 0 || k === half ? 1 : 2;
      p[k] += (scale * (re[k] * re[k] + im[k] * im[k])) / (fs * w2);
    }
  }
  const f = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) f[k] = (k * fs) / size;
  return { f, p, df: fs / size, fs, n };
}

function bandEnergy(s: { f: Float64Array; p: Float64Array; df: number }, lo: number, hi: number): number {
  let e = 0;
  for (let k = 0; k < s.f.length; k++) if (s.f[k] >= lo && s.f[k] <= hi) e += s.p[k];
  return e * s.df;
}

/** RMS în banda micro: folosit și la calibrare (telefonul pe masă). */
export function measureNoise(samples: MotionSample[]): Calibration {
  const [lo, hi] = CONFIG.phone.holdStill.bands.micro;
  const out: Calibration = {};
  for (const [key, axes] of [
    ['gyroNoise', GYRO],
    ['accelNoise', ACCEL],
  ] as const) {
    if (!hasChannel(samples, axes)) continue;
    const s = motionSpectrum(samples, axes);
    if (s) out[key] = Math.sqrt(bandEnergy(s, lo, Math.min(hi, s.fs / 2)));
  }
  return out;
}

export function analyzeHoldStill(samples: MotionSample[], cal: Calibration | null): HoldStillAnalysis {
  const c = CONFIG.phone.holdStill;
  const none = (status: CommandStatus, message: string): HoldStillAnalysis => ({
    status,
    score: null,
    message,
    features: null,
    spectrum: null,
  });
  if (samples.length < c.minSamples) return none('SKIPPED', 'Prea puține date de la senzori.');
  const sensor = hasChannel(samples, GYRO) ? 'gyro' : hasChannel(samples, ACCEL) ? 'accel' : null;
  if (!sensor) return none('SKIPPED', 'Senzorii nu raportează valori.');
  const s = motionSpectrum(samples, sensor === 'gyro' ? GYRO : ACCEL);
  if (!s || s.fs < c.minRateHz) return none('SKIPPED', 'Rata senzorilor e prea mică pentru analiza tremorului.');

  const nyq = s.fs / 2;
  const B = c.bands;
  const microHi = Math.min(B.micro[1], nyq);
  const micro = bandEnergy(s, B.micro[0], microHi);
  const tremor = bandEnergy(s, B.tremor[0], B.tremor[1]);
  const tremorWide = bandEnergy(s, B.tremorWide[0], B.tremorWide[1]);
  const voluntary = bandEnergy(s, B.voluntary[0], B.voluntary[1]);

  // entropia spectrală în 3–20 Hz
  let tot = 0;
  let cnt = 0;
  let peakK = -1;
  for (let k = 0; k < s.f.length; k++) {
    if (s.f[k] >= B.entropy[0] && s.f[k] <= Math.min(B.entropy[1], nyq)) {
      tot += s.p[k];
      cnt++;
    }
    if (s.f[k] >= B.micro[0] && s.f[k] <= microHi && (peakK < 0 || s.p[k] > s.p[peakK])) peakK = k;
  }
  let H = 0;
  if (tot > 0) {
    for (let k = 0; k < s.f.length; k++) {
      if (s.f[k] >= B.entropy[0] && s.f[k] <= Math.min(B.entropy[1], nyq) && s.p[k] > 0) {
        const q = s.p[k] / tot;
        H -= q * Math.log(q);
      }
    }
    H /= Math.log(Math.max(2, cnt));
  }

  const calNoise = sensor === 'gyro' ? cal?.gyroNoise : cal?.accelNoise;
  const floor = calNoise ? Math.max(calNoise * c.calibratedFactor, c.defaultFloor[sensor] * 0.25) : c.defaultFloor[sensor];

  const features: HoldStillFeatures = {
    sensor,
    fs: s.fs,
    n: s.n,
    microMotion: micro,
    microRms: Math.sqrt(micro),
    tremorRatio: micro > 0 ? tremor / micro : 0,
    tremorWideRatio: micro > 0 ? tremorWide / micro : 0,
    spectralEntropy: H,
    voluntaryMotion: voluntary,
    voluntaryRms: Math.sqrt(voluntary),
    peakFreq: peakK >= 0 ? s.f[peakK] : 0,
    noiseFloor: floor,
  };
  const spectrum = { f: Array.from(s.f), p: Array.from(s.p) };
  const unit = sensor === 'gyro' ? '°/s' : 'm/s²';

  if (features.voluntaryRms > c.maxVoluntaryRms[sensor])
    return { status: 'RETRY', score: null, message: 'Te-ai mișcat prea mult. Ține-l mai nemișcat.', features, spectrum };
  if (features.microRms < floor)
    return {
      status: 'BOT',
      score: 0,
      message: `Mișcare la nivelul zgomotului senzorului (${features.microRms.toFixed(3)} ${unit}): telefonul pare pus pe masă sau pe un suport, nu ținut în mână.`,
      features,
      spectrum,
    };
  if (H < c.entropyMin)
    return {
      status: 'BOT',
      score: 0,
      message: `Vibrație mecanică regulată: vârf foarte îngust la ${features.peakFreq.toFixed(1)} Hz (entropie ${H.toFixed(2)}). Nu e tremor uman.`,
      features,
      spectrum,
    };

  const score =
    sigmoid(Math.log(features.microRms / floor) / 0.3) *
    sigmoid((H - c.entropyMin - 0.08) / c.entropySoft) *
    (0.5 + 0.5 * sigmoid((features.tremorWideRatio - c.tremorFracMin) / 0.04));
  return score >= c.humanScore
    ? {
        status: 'HUMAN',
        score,
        message: `Tremor fiziologic prezent (vârf la ${features.peakFreq.toFixed(1)} Hz, ${Math.round(features.tremorWideRatio * 100)}% din energie în 6–14 Hz).`,
        features,
        spectrum,
      }
    : { status: 'UNSURE', score, message: 'Semnal ambiguu. Mai încearcă o dată.', features, spectrum };
}
