// FFT radix-2 și densitate spectrală de putere (metoda Welch). Funcții pure.

export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export interface Psd {
  f: Float64Array;
  p: Float64Array;
  df: number;
  segments: number;
}

/** PSD unilaterală, însumată pe două axe, din ferestre Hann cu suprapunere 50%,
 *  folosind doar ferestrele complet valide. */
export function welchPsd(
  x: Float64Array,
  y: Float64Array,
  mask: ArrayLike<number>,
  fs: number,
  size: number,
): Psd | null {
  const half = size / 2;
  const w = new Float64Array(size);
  let w2 = 0;
  for (let i = 0; i < size; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
    w2 += w[i] * w[i];
  }
  const p = new Float64Array(half + 1);
  let segs = 0;
  for (let s = 0; s + size <= x.length; s += half) {
    let ok = true;
    for (let i = s; i < s + size; i++) if (!mask[i]) { ok = false; break; }
    if (!ok) continue;
    for (const sig of [x, y]) {
      let m = 0;
      for (let i = 0; i < size; i++) m += sig[s + i];
      m /= size;
      const re = new Float64Array(size);
      const im = new Float64Array(size);
      for (let i = 0; i < size; i++) re[i] = (sig[s + i] - m) * w[i];
      fftInPlace(re, im);
      for (let k = 0; k <= half; k++) {
        const scale = k === 0 || k === half ? 1 : 2;
        p[k] += (scale * (re[k] * re[k] + im[k] * im[k])) / (fs * w2);
      }
    }
    segs++;
  }
  if (!segs) return null;
  for (let k = 0; k <= half; k++) p[k] /= segs;
  const f = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) f[k] = (k * fs) / size;
  return { f, p, df: fs / size, segments: segs };
}

export function bandMean(psd: Psd, lo: number, hi: number): number {
  let s = 0;
  let c = 0;
  for (let k = 0; k < psd.f.length; k++) {
    if (psd.f[k] >= lo && psd.f[k] <= hi) {
      s += psd.p[k];
      c++;
    }
  }
  return c ? s / c : 0;
}

export function bandPower(psd: Psd, lo: number, hi: number): number {
  let s = 0;
  for (let k = 0; k < psd.f.length; k++) if (psd.f[k] >= lo && psd.f[k] <= hi) s += psd.p[k];
  return s * psd.df;
}
