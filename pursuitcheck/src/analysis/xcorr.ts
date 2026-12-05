// Cross-correlation între viteza țintei și viteza cursorului → întârzierea de urmărire.
// lag > 0 înseamnă că cursorul vine în urma țintei.

export interface XcorrResult {
  /** secunde, cu interpolare parabolică în jurul vârfului */
  lag: number;
  peak: number;
  lags: number[];
  corr: number[];
}

export function velocityXcorr(
  ax: ArrayLike<number>,
  ay: ArrayLike<number>,
  bx: ArrayLike<number>,
  by: ArrayLike<number>,
  mask: ArrayLike<number>,
  i0: number,
  i1: number,
  kMin: number,
  kMax: number,
  fs: number,
  minPairs = 50,
): XcorrResult | null {
  const lags: number[] = [];
  const corr: number[] = [];
  let best = -1;
  let bestVal = -Infinity;
  for (let k = kMin; k <= kMax; k++) {
    let num = 0;
    let da = 0;
    let db = 0;
    let pairs = 0;
    const lo = Math.max(i0, i0 - k);
    const hi = Math.min(i1, i1 - k);
    for (let i = lo; i < hi; i++) {
      const j = i + k;
      if (!mask[i] || !mask[j]) continue;
      num += ax[i] * bx[j] + ay[i] * by[j];
      da += ax[i] * ax[i] + ay[i] * ay[i];
      db += bx[j] * bx[j] + by[j] * by[j];
      pairs++;
    }
    const c = pairs >= minPairs && da > 0 && db > 0 ? num / Math.sqrt(da * db) : NaN;
    lags.push(k / fs);
    corr.push(c);
    if (!Number.isNaN(c) && c > bestVal) {
      bestVal = c;
      best = corr.length - 1;
    }
  }
  if (best < 0) return null;
  let delta = 0;
  if (best > 0 && best < corr.length - 1) {
    const a = corr[best - 1];
    const b = corr[best];
    const c = corr[best + 1];
    const den = a - 2 * b + c;
    if (!Number.isNaN(a) && !Number.isNaN(c) && den < 0) delta = (0.5 * (a - c)) / den;
  }
  return { lag: (kMin + best + delta) / fs, peak: bestVal, lags, corr };
}
