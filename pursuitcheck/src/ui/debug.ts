// Panoul de debug (?debug): grafice simple desenate pe <canvas>.

import type { Analysis } from '../analysis/features';
import type { TapAnalysis } from '../analysis/phoneTap';
import type { HoldStillAnalysis } from '../analysis/phoneTremor';
import { CONFIG } from '../config';
import type { SimonResult } from '../phone/simon';
import type { Recording } from '../types';

interface Series {
  x: ArrayLike<number>;
  y: ArrayLike<number>;
  color: string;
  width?: number;
}

interface ChartOpts {
  xLabel: string;
  yLabel: string;
  shades?: { from: number; to: number; color: string }[];
  vlines?: { x: number; color: string }[];
  hline?: number;
  equalAspect?: boolean;
  logY?: boolean;
}

const C = {
  target: '#ffc94a',
  cursor: '#5fb8ff',
  illusion: 'rgba(120, 220, 255, 0.14)',
  axis: 'rgba(255,255,255,0.25)',
  text: 'rgba(230,235,245,0.75)',
  accent: '#ff5d73',
};

function chart(parent: HTMLElement, title: string, series: Series[], o: ChartOpts): void {
  const wrap = document.createElement('figure');
  wrap.className = 'chart';
  const cap = document.createElement('figcaption');
  cap.textContent = title;
  const cv = document.createElement('canvas');
  wrap.append(cap, cv);
  parent.append(wrap);
  const w = Math.max(260, wrap.clientWidth || 320);
  let h = o.equalAspect ? Math.round(w * 0.7) : 170;
  const dpr = window.devicePixelRatio || 1;
  cv.width = w * dpr;
  cv.height = h * dpr;
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  const ctx = cv.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const ty = (v: number) => (o.logY ? Math.log10(Math.max(v, 1e-14)) : v);
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const s of series) {
    for (let i = 0; i < s.x.length; i++) {
      const y = ty(s.y[i]);
      if (!Number.isFinite(s.x[i]) || !Number.isFinite(y)) continue;
      xMin = Math.min(xMin, s.x[i]);
      xMax = Math.max(xMax, s.x[i]);
      yMin = Math.min(yMin, y);
      yMax = Math.max(yMax, y);
    }
  }
  if (!Number.isFinite(xMin)) return;
  if (o.hline !== undefined) {
    yMin = Math.min(yMin, o.hline);
    yMax = Math.max(yMax, o.hline);
  }
  if (yMax - yMin < 1e-12) {
    yMax += 1;
    yMin -= 1;
  }
  const pad = { l: 44, r: 10, t: 8, b: 26 };
  let pw = w - pad.l - pad.r;
  let ph = h - pad.t - pad.b;
  if (o.equalAspect) {
    // aceeași scară pe ambele axe, ca să vezi traiectoria nedeformată
    const sx = pw / (xMax - xMin);
    const sy = ph / (yMax - yMin);
    const s = Math.min(sx, sy);
    pw = (xMax - xMin) * s;
    ph = (yMax - yMin) * s;
    const hh = Math.round(ph + pad.t + pad.b);
    h = hh;
    cv.height = hh * dpr;
    cv.style.height = `${hh}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const X = (v: number) => pad.l + ((v - xMin) / (xMax - xMin)) * pw;
  const Y = (v: number) => pad.t + (1 - (ty(v) - yMin) / (yMax - yMin)) * ph;
  const Yraw = (v: number) => pad.t + (1 - (v - yMin) / (yMax - yMin)) * ph;

  for (const s of o.shades ?? []) {
    ctx.fillStyle = s.color;
    ctx.fillRect(X(s.from), pad.t, X(s.to) - X(s.from), ph);
  }
  ctx.strokeStyle = C.axis;
  ctx.lineWidth = 1;
  ctx.strokeRect(pad.l, pad.t, pw, ph);
  if (o.hline !== undefined) {
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.l, Yraw(o.hline));
    ctx.lineTo(pad.l + pw, Yraw(o.hline));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const v of o.vlines ?? []) {
    ctx.strokeStyle = v.color;
    ctx.beginPath();
    ctx.moveTo(X(v.x), pad.t);
    ctx.lineTo(X(v.x), pad.t + ph);
    ctx.stroke();
  }
  for (const s of series) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width ?? 1.4;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i < s.x.length; i++) {
      const yv = s.y[i];
      if (!Number.isFinite(yv) || !Number.isFinite(ty(yv))) {
        pen = false;
        continue;
      }
      if (pen) ctx.lineTo(X(s.x[i]), Y(yv));
      else ctx.moveTo(X(s.x[i]), Y(yv));
      pen = true;
    }
    ctx.stroke();
  }
  ctx.fillStyle = C.text;
  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.fillText(o.xLabel, pad.l, h - 6);
  const fmt = (v: number) => (o.logY ? `1e${v.toFixed(0)}` : Math.abs(v) < 0.1 ? v.toFixed(3) : v.toFixed(2));
  ctx.fillText(fmt(yMax), 2, pad.t + 10);
  ctx.fillText(fmt(yMin), 2, pad.t + ph);
  ctx.save();
  ctx.translate(12, pad.t + ph / 2 + 20);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(o.yLabel, 0, 0);
  ctx.restore();
}

export function renderDebug(parent: HTMLElement, a: Analysis, rec: Recording): void {
  const box = document.createElement('section');
  box.className = 'debug';
  box.innerHTML = '<h3>Debug</h3>';
  const grid = document.createElement('div');
  grid.className = 'charts';
  box.append(grid);
  parent.append(box);

  const g = a.debug.grid;
  const illShades = rec.plan.segments
    .filter((s) => s.illusion)
    .map((s) => ({ from: s.start, to: s.end, color: C.illusion }));
  const jumps = rec.plan.jumps.map((j) => ({ x: j.t, color: C.accent }));

  const cy = Array.from(g.cy, (v, i) => (g.valid[i] ? -v : NaN));
  chart(
    grid,
    'Traiectorie: țintă (galben) vs cursor (albastru)',
    [
      { x: g.tx, y: Array.from(g.ty, (v) => -v), color: C.target },
      { x: g.cx, y: cy, color: C.cursor, width: 1 },
    ],
    { xLabel: 'x (minSide)', yLabel: 'y', equalAspect: true },
  );

  const ex = Array.from(g.t, (_, i) => (g.valid[i] ? Math.hypot(g.cx[i] - g.tx[i], g.cy[i] - g.ty[i]) : NaN));
  chart(grid, 'Eroarea brută |cursor − țintă| (albastru = iluzie, roșu = salt)', [{ x: g.t, y: ex, color: C.cursor }], {
    xLabel: 't (s)',
    yLabel: 'eroare',
    shades: illShades,
    vlines: jumps,
  });

  chart(
    grid,
    'Eroarea pe direcția opusă fundalului, în ferestrele de iluzie (după regresie)',
    [{ x: g.t, y: a.debug.projErr, color: C.target }],
    { xLabel: 't (s)', yLabel: 'bias', shades: illShades, hline: 0 },
  );

  if (a.debug.xcorr) {
    chart(
      grid,
      `Corelația vitezelor țintă–cursor (lag = ${(a.debug.xcorr.lag * 1000).toFixed(0)} ms)`,
      [{ x: a.debug.xcorr.lags, y: a.debug.xcorr.corr, color: C.cursor }],
      { xLabel: 'lag (s)', yLabel: 'corelație', vlines: [{ x: a.debug.xcorr.lag, color: C.accent }] },
    );
  }

  if (a.debug.psd) {
    const f = Array.from(a.debug.psd.f).filter((v) => v > 0.5 && v <= 40);
    const p = Array.from(a.debug.psd.p).slice(a.debug.psd.f.findIndex((v) => v > 0.5)).slice(0, f.length);
    chart(grid, 'Spectrul erorii reziduale (umbrit: banda de tremor 8–12 Hz)', [{ x: f, y: p, color: C.target }], {
      xLabel: 'Hz',
      yLabel: 'putere',
      logY: true,
      shades: [{ from: 8, to: 12, color: 'rgba(255,93,115,0.15)' }],
    });
  }

  const pre = document.createElement('pre');
  pre.className = 'raw';
  pre.textContent = JSON.stringify(
    a.features,
    (_, v) => (typeof v === 'number' ? Number(v.toPrecision(4)) : v),
    2,
  );
  box.append(pre);
}

export function renderPhoneDebug(parent: HTMLElement, simon: SimonResult): void {
  const box = document.createElement('section');
  box.className = 'debug';
  box.innerHTML = '<h3>Debug: modulul telefon</h3>';
  const grid = document.createElement('div');
  grid.className = 'charts';
  box.append(grid);
  parent.append(box);

  for (const cmd of simon.commands) {
    if (cmd.id === 'holdStill' && cmd.detail) {
      const d = cmd.detail as HoldStillAnalysis;
      if (d.spectrum) {
        const idx = d.spectrum.f.map((f, i) => (f >= 0.5 && f <= 30 ? i : -1)).filter((i) => i >= 0);
        chart(
          grid,
          `„Ține-l nemișcat”: spectrul ${d.features?.sensor === 'gyro' ? 'giroscopului' : 'accelerometrului'} (umbrit: 8–12 Hz; roșu: vârful)`,
          [{ x: idx.map((i) => d.spectrum!.f[i]), y: idx.map((i) => d.spectrum!.p[i]), color: C.target }],
          {
            xLabel: 'Hz',
            yLabel: 'putere',
            logY: true,
            shades: [{ from: 8, to: 12, color: 'rgba(255,93,115,0.15)' }],
            vlines: d.features ? [{ x: d.features.peakFreq, color: C.accent }] : [],
          },
        );
      }
    }
    if (cmd.id === 'tapTarget' && cmd.detail) {
      const d = cmd.detail as TapAnalysis;
      const s = CONFIG.phone.tapTarget.searchMs;
      d.traces.forEach((tr, i) => {
        if (!tr) return;
        const tap = d.taps[i];
        chart(
          grid,
          `Atingerea ${i + 1}: accelerometru (galben) / giroscop ÷10 (albastru), high-pass, 0 = pointerdown. Șoc: ${
            tap.joltDetected === null ? '–' : tap.joltDetected ? `DA, la ${Math.round(tap.joltLatency!)} ms` : 'NU'
          }`,
          [
            { x: tr.t, y: tr.accel, color: C.target },
            { x: tr.t, y: tr.gyro.map((v) => v / 10), color: C.cursor, width: 1 },
          ],
          { xLabel: 'ms', yLabel: 'HP', shades: [{ from: s[0], to: s[1], color: C.illusion }], vlines: [{ x: 0, color: C.accent }], hline: 0 },
        );
      });
    }
  }

  const pre = document.createElement('pre');
  pre.className = 'raw';
  pre.textContent = JSON.stringify(
    simon.commands.map((c) => {
      const d = c.detail as { features?: unknown; taps?: unknown; joltLatencyConsistency?: unknown } | null;
      return { id: c.id, status: c.status, score: c.score, features: d?.features ?? d?.taps ?? null, latencyConsistency: d?.joltLatencyConsistency };
    }),
    (_, v) => (typeof v === 'number' ? Number(v.toPrecision(4)) : v),
    2,
  );
  box.append(pre);
}
