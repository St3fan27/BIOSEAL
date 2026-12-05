// Ecranul de test: desenează fundalul, cercul și (în debug) ținta percepută, pe un singur <canvas>.

import { runBot } from '../bots/bots';
import { CONFIG } from '../config';
import { PointerRecorder } from '../input/recorder';
import {
  type Background,
  createBackground,
  createIllusionModel,
  type IllusionModel,
} from '../target/illusion';
import { boundsFor, createTrajectory, generatePlan, type Trajectory } from '../target/motion';
import type { Recording, Sample, TestPlan, Vec, Viewport } from '../types';
import { mulberry32, randomSeed } from '../util/rng';
import type { Mode } from './mode';

interface Dot {
  x: number;
  y: number;
  s: number;
  light: boolean;
}

const COLORS = {
  bg: '#0d1017',
  dotLight: 'rgba(160, 172, 196, 0.55)',
  dotDark: 'rgba(96, 108, 134, 0.6)',
  target: '#ffc94a',
  targetRing: 'rgba(255, 201, 74, 0.35)',
  bot: '#ff5d73',
  ghost: 'rgba(120, 220, 255, 0.9)',
  text: 'rgba(230, 235, 245, 0.92)',
};

export function currentViewport(): Viewport {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return { w, h, minSide: Math.min(w, h) };
}

export interface RunnerCallbacks {
  onDone(rec: Recording): void;
  onAbort(message: string): void;
}

/** Fundal static, desenat cât timp suntem pe ecranele de start / rezultat. */
export function drawIdle(canvas: HTMLCanvasElement): void {
  const vp = currentViewport();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(vp.w * dpr);
  canvas.height = Math.round(vp.h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, vp.w, vp.h);
  const dots = makeDots(12345, vp);
  for (const d of dots) {
    ctx.fillStyle = d.light ? COLORS.dotLight : COLORS.dotDark;
    const s = d.s * vp.minSide;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(d.x * vp.w - s / 2, d.y * vp.h - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
}

function makeDots(seed: number, vp: Viewport): Dot[] {
  const c = CONFIG.illusion;
  const rng = mulberry32(seed ^ 0x5bd1e995);
  const count = Math.round((c.dotDensity * vp.w * vp.h) / (vp.minSide * vp.minSide));
  return Array.from({ length: count }, () => ({
    x: rng(),
    y: rng(),
    s: c.dotSizeMin + rng() * (c.dotSizeMax - c.dotSizeMin),
    light: rng() < 0.5,
  }));
}

export class TestRunner {
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private vp: Viewport;
  private startVp: Viewport;
  private plan!: TestPlan;
  private traj!: Trajectory;
  private bg!: Background;
  private model!: IllusionModel;
  private dots: Dot[] = [];
  private recorder: PointerRecorder;
  private phase: 'acquire' | 'running' | 'done' = 'acquire';
  private t0 = 0;
  private acquireStart = 0;
  private holdStart: number | null = null;
  private targetLog: Sample[] = [];
  private botSamples: Sample[] | null = null;
  private botIdx = 0;
  private raf = 0;
  private coarse = window.matchMedia('(pointer: coarse)').matches;

  constructor(
    private canvas: HTMLCanvasElement,
    private mode: Mode,
    private cb: RunnerCallbacks,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.vp = currentViewport();
    this.startVp = this.vp;
    this.recorder = new PointerRecorder(canvas, (cx, cy) => this.toNorm(cx, cy));
  }

  begin(): void {
    this.resize();
    this.startVp = this.vp;
    const seed = randomSeed();
    this.plan = generatePlan(seed, boundsFor(this.vp.w, this.vp.h));
    this.traj = createTrajectory(this.plan);
    this.bg = createBackground(this.plan);
    this.model = createIllusionModel(this.plan, this.bg);
    this.dots = makeDots(seed, this.vp);
    if (!this.mode.bot) this.recorder.attach();
    window.addEventListener('resize', this.onResize);
    this.acquireStart = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  cancel(): void {
    cancelAnimationFrame(this.raf);
    this.recorder.detach();
    window.removeEventListener('resize', this.onResize);
    this.phase = 'done';
  }

  private toNorm(cx: number, cy: number): Vec {
    return { x: (cx - this.vp.w / 2) / this.vp.minSide, y: (cy - this.vp.h / 2) / this.vp.minSide };
  }

  private toPx(p: Vec): Vec {
    return { x: this.vp.w / 2 + p.x * this.vp.minSide, y: this.vp.h / 2 + p.y * this.vp.minSide };
  }

  private resize(): void {
    this.vp = currentViewport();
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.vp.w * this.dpr);
    this.canvas.height = Math.round(this.vp.h * this.dpr);
  }

  private onResize = () => {
    this.resize();
    // totul e normalizat, deci schimbările mici (bara de adresă pe mobil) nu contează;
    // dacă ecranul se micșorează mult, cercul ar putea ieși din ecran → oprim testul
    if (this.phase === 'running' && this.vp.minSide < this.startVp.minSide * (1 - CONFIG.test.maxShrink)) {
      this.cancel();
      this.cb.onAbort('Fereastra s-a micșorat în timpul testului. Încearcă din nou fără să o redimensionezi.');
    }
  };

  private frame = () => {
    if (this.phase === 'done') return;
    const now = performance.now();

    if (this.phase === 'acquire') {
      const p0 = this.traj.pos(0);
      let progress = 0;
      if (this.mode.bot) {
        progress = Math.min(1, (now - this.acquireStart) / CONFIG.test.botAcquireMs);
        if (progress >= 1) this.startRun(now);
      } else {
        const last = this.recorder.last;
        const near =
          last !== null &&
          Math.hypot(last.x - p0.x, last.y - p0.y) <= CONFIG.test.radius * CONFIG.test.acquireRadiusFactor;
        if (near) {
          this.holdStart ??= now;
          progress = Math.min(1, (now - this.holdStart) / CONFIG.test.acquireHoldMs);
          if (progress >= 1) this.startRun(now);
        } else this.holdStart = null;
      }
      if (this.phase === 'acquire') this.draw(0, p0, progress);
    }

    if (this.phase === 'running') {
      const t = (now - this.t0) / 1000;
      if (t >= this.plan.duration) {
        this.finish();
        return;
      }
      const p = this.traj.pos(t);
      this.targetLog.push({ t, x: p.x, y: p.y });
      if (this.botSamples) {
        while (this.botIdx < this.botSamples.length && this.botSamples[this.botIdx].t <= t) {
          this.recorder.samples.push(this.botSamples[this.botIdx++]);
        }
      }
      this.draw(t, p, 1);
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  private startRun(now: number): void {
    this.phase = 'running';
    this.t0 = now;
    this.targetLog = [{ t: 0, ...this.traj.pos(0) }];
    this.recorder.start(now, !this.mode.bot);
    if (this.mode.bot) {
      this.recorder.pointerType = 'bot';
      this.botSamples = runBot(this.mode.bot, this.traj, this.model, this.plan.seed);
      this.botIdx = 0;
    }
  }

  private finish(): void {
    const tEnd = this.plan.duration;
    this.targetLog.push({ t: tEnd, ...this.traj.pos(tEnd) });
    if (this.botSamples) {
      while (this.botIdx < this.botSamples.length) this.recorder.samples.push(this.botSamples[this.botIdx++]);
    }
    this.recorder.stop(tEnd);
    this.cancel();
    const rec: Recording = {
      version: 1,
      createdAt: new Date().toISOString(),
      source: this.mode.bot ? `bot:${this.mode.bot}` : 'human',
      pointerType: this.recorder.pointerType,
      viewport: this.startVp,
      plan: this.plan,
      cursor: this.recorder.samples,
      target: this.targetLog,
      gaps: this.recorder.gaps,
    };
    this.cb.onDone(rec);
  }

  private draw(t: number, target: Vec, acquireProgress: number): void {
    const { ctx, vp } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, vp.w, vp.h);

    // fundalul: puncte care alunecă în segmentele cu iluzie
    const off = this.phase === 'running' ? this.bg.offset(t) : { x: 0, y: 0 };
    const ox = off.x * vp.minSide;
    const oy = off.y * vp.minSide;
    const mod = (a: number, m: number) => ((a % m) + m) % m;
    for (const d of this.dots) {
      const s = d.s * vp.minSide;
      ctx.fillStyle = d.light ? COLORS.dotLight : COLORS.dotDark;
      ctx.fillRect(mod(d.x * vp.w + ox, vp.w) - s / 2, mod(d.y * vp.h + oy, vp.h) - s / 2, s, s);
    }

    const r = CONFIG.test.radius * vp.minSide;
    const tp = this.toPx(target);

    // cercul-țintă
    ctx.fillStyle = COLORS.target;
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = COLORS.targetRing;
    ctx.lineWidth = Math.max(3, r * 0.18);
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, r + ctx.lineWidth, 0, Math.PI * 2);
    ctx.stroke();

    // debug: ținta așa cum ar percepe-o un om (model) + direcția fundalului
    if (this.mode.debug && this.phase === 'running') {
      const o = this.model.offset(t);
      const gp = this.toPx({ x: target.x + o.x, y: target.y + o.y });
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = COLORS.ghost;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(gp.x, gp.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      const seg = this.bg.activeIllusion(t);
      const hud = [
        `t = ${t.toFixed(2)} s`,
        `viteză: ${this.plan.segments.find((s) => t >= s.start && t < s.end)?.speed ?? '-'}`,
        seg ? `iluzie: fundal → (${seg.illusion!.dir.x.toFixed(2)}, ${seg.illusion!.dir.y.toFixed(2)})` : 'control (fundal static)',
        `eșantioane: ${this.recorder.samples.length}`,
        `pointer: ${this.recorder.pointerType}`,
      ];
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(10, 14, 250, hud.length * 18 + 10);
      ctx.fillStyle = COLORS.text;
      ctx.font = '12px ui-monospace, Menlo, monospace';
      hud.forEach((line, i) => ctx.fillText(line, 18, 32 + i * 18));
      if (seg) {
        const cx = vp.w / 2;
        const cy = 40;
        const d = seg.illusion!.dir;
        ctx.strokeStyle = COLORS.ghost;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - d.x * 22, cy - d.y * 22);
        ctx.lineTo(cx + d.x * 22, cy + d.y * 22);
        ctx.lineTo(cx + d.x * 22 - (d.x * 8 - d.y * 6), cy + d.y * 22 - (d.y * 8 + d.x * 6));
        ctx.moveTo(cx + d.x * 22, cy + d.y * 22);
        ctx.lineTo(cx + d.x * 22 - (d.x * 8 + d.y * 6), cy + d.y * 22 - (d.y * 8 - d.x * 6));
        ctx.stroke();
      }
    }

    if (this.phase === 'acquire') {
      // inel de progres + instrucțiune
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, r * 1.55, -Math.PI / 2, -Math.PI / 2 + acquireProgress * Math.PI * 2);
      ctx.stroke();
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
      ctx.strokeStyle = `rgba(255,201,74,${0.2 + 0.3 * pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, r * (1.8 + 0.15 * pulse), 0, Math.PI * 2);
      ctx.stroke();
      const msg = this.mode.bot
        ? `Botul „${this.mode.bot}” preia controlul…`
        : this.coarse
          ? 'Pune degetul pe cerc și ține-l acolo'
          : 'Du cursorul pe cerc și ține-l acolo';
      ctx.fillStyle = COLORS.text;
      ctx.font = '600 16px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      const ty = tp.y + r * 2.4 + 10 < vp.h - 20 ? tp.y + r * 2.4 + 10 : tp.y - r * 2.4;
      ctx.fillText(msg, tp.x, ty);
      ctx.textAlign = 'start';
    }

    // cursorul botului
    if (this.botSamples && this.recorder.samples.length) {
      const last = this.recorder.samples[this.recorder.samples.length - 1];
      const bp = this.toPx(last);
      ctx.strokeStyle = COLORS.bot;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bp.x - 10, bp.y);
      ctx.lineTo(bp.x + 10, bp.y);
      ctx.moveTo(bp.x, bp.y - 10);
      ctx.lineTo(bp.x, bp.y + 10);
      ctx.stroke();
      ctx.fillStyle = COLORS.bot;
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(`BOT: ${this.mode.bot}`, bp.x + 12, bp.y - 12);
    }

    // bara de progres
    if (this.phase === 'running') {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0, 0, vp.w, 4);
      ctx.fillStyle = COLORS.target;
      ctx.fillRect(0, 0, (vp.w * t) / this.plan.duration, 4);
    }
  }
}
