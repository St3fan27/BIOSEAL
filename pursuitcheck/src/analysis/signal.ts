// Utilitare de procesare de semnal. Funcții pure, fără DOM.

export function movingAverage(a: ArrayLike<number>, win: number): Float64Array {
  const n = a.length;
  const out = new Float64Array(n);
  if (win <= 1) {
    for (let i = 0; i < n; i++) out[i] = a[i];
    return out;
  }
  const h = Math.floor(win / 2);
  const ps = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) ps[i + 1] = ps[i] + a[i];
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - h);
    const hi = Math.min(n - 1, i + h);
    out[i] = (ps[hi + 1] - ps[lo]) / (hi - lo + 1);
  }
  return out;
}

export function derivative(a: ArrayLike<number>, fs: number): Float64Array {
  const n = a.length;
  const out = new Float64Array(n);
  if (n < 2) return out;
  out[0] = (a[1] - a[0]) * fs;
  out[n - 1] = (a[n - 1] - a[n - 2]) * fs;
  for (let i = 1; i < n - 1; i++) out[i] = ((a[i + 1] - a[i - 1]) * fs) / 2;
  return out;
}

export function mean(a: number[]): number {
  return a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
}

export function std(a: number[]): number {
  if (a.length < 2) return NaN;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1));
}

export function pearson(a: number[], b: number[]): number {
  const ma = mean(a);
  const mb = mean(b);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** Id-ul secvenței continue de mask=1 din care face parte fiecare index (-1 dacă mask=0). */
export function runIds(mask: ArrayLike<number>): Int32Array {
  const out = new Int32Array(mask.length);
  let id = -1;
  let inRun = false;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) {
      if (!inRun) {
        id++;
        inRun = true;
      }
      out[i] = id;
    } else {
      out[i] = -1;
      inRun = false;
    }
  }
  return out;
}

export interface Peak {
  i: number;
  prominence: number;
  left: number;
  right: number;
}

/** Vârfuri locale cu proeminență minimă, căutate doar în interiorul secvențelor valide. */
export function findPeaks(y: ArrayLike<number>, mask: ArrayLike<number>, minProm: number): Peak[] {
  const runs = runIds(mask);
  const peaks: Peak[] = [];
  const n = y.length;
  for (let i = 1; i < n - 1; i++) {
    const r = runs[i];
    if (r < 0 || runs[i - 1] !== r || runs[i + 1] !== r) continue;
    if (!(y[i] > y[i - 1] && y[i] >= y[i + 1])) continue;
    let lmin = y[i];
    let li = i;
    for (let j = i - 1; j >= 0 && runs[j] === r && y[j] <= y[i]; j--) {
      if (y[j] < lmin) {
        lmin = y[j];
        li = j;
      }
    }
    let rmin = y[i];
    let ri = i;
    for (let j = i + 1; j < n && runs[j] === r && y[j] <= y[i]; j++) {
      if (y[j] < rmin) {
        rmin = y[j];
        ri = j;
      }
    }
    const prominence = y[i] - Math.max(lmin, rmin);
    if (prominence >= minProm) peaks.push({ i, prominence, left: li, right: ri });
  }
  return peaks;
}

export const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

/** ~1 în interiorul [lo, hi], cu margini moi. */
export const band = (v: number, lo: number, hi: number, soft: number): number =>
  sigmoid((v - lo) / soft) * sigmoid((hi - v) / soft);

/** Cele mai mici pătrate: rezolvă (XᵀX + λI) β = Xᵀy, cu X dat ca rânduri. */
export function leastSquares(rows: number[][], y: number[], ridge = 1e-9): number[] | null {
  const p = rows[0]?.length ?? 0;
  if (!p || rows.length <= p) return null;
  const M: number[][] = Array.from({ length: p }, () => new Array(p + 1).fill(0));
  for (let r = 0; r < rows.length; r++) {
    const x = rows[r];
    for (let i = 0; i < p; i++) {
      if (x[i] === 0) continue;
      for (let j = 0; j < p; j++) M[i][j] += x[i] * x[j];
      M[i][p] += x[i] * y[r];
    }
  }
  for (let i = 0; i < p; i++) M[i][i] += ridge * (1 + M[i][i]);
  for (let c = 0; c < p; c++) {
    let piv = c;
    for (let r = c + 1; r < p; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-14) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < p; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= p; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[p] / row[i]);
}
