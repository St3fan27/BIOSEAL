// Înregistrarea pointer-ului (mouse, touchpad, deget, stylus) cu Pointer Events.
// Folosim getCoalescedEvents() pentru o rată de eșantionare mai mare decât rata de cadre.
// Datele rămân în memorie, local. Nu se trimit nicăieri.

import type { Sample, Vec } from '../types';

export class PointerRecorder {
  samples: Sample[] = [];
  gaps: [number, number][] = [];
  pointerType = 'unknown';
  /** ultima poziție cunoscută (normalizată), sau null dacă degetul e ridicat */
  last: Vec | null = null;

  private t0 = 0;
  private active = false;
  private gapStart: number | null = null;

  constructor(
    private el: HTMLElement,
    private toNorm: (clientX: number, clientY: number) => Vec,
  ) {}

  attach(): void {
    this.el.addEventListener('pointermove', this.onMove);
    this.el.addEventListener('pointerdown', this.onDown);
    this.el.addEventListener('pointerup', this.onUp);
    this.el.addEventListener('pointercancel', this.onUp);
    this.el.addEventListener('pointerleave', this.onLeave);
  }

  detach(): void {
    this.el.removeEventListener('pointermove', this.onMove);
    this.el.removeEventListener('pointerdown', this.onDown);
    this.el.removeEventListener('pointerup', this.onUp);
    this.el.removeEventListener('pointercancel', this.onUp);
    this.el.removeEventListener('pointerleave', this.onLeave);
  }

  /** trackGaps = false pentru boți, care scriu direct în `samples` */
  start(t0: number, trackGaps = true): void {
    this.t0 = t0;
    this.active = true;
    this.samples = [];
    this.gaps = [];
    this.gapStart = trackGaps && this.last === null ? 0 : null;
  }

  stop(tEnd: number): void {
    if (this.gapStart !== null) this.gaps.push([this.gapStart, tEnd]);
    this.gapStart = null;
    this.active = false;
    this.samples.sort((a, b) => a.t - b.t);
  }

  private rel(ts: number): number {
    return ((ts > 0 ? ts : performance.now()) - this.t0) / 1000;
  }

  private record(ev: PointerEvent): void {
    const p = this.toNorm(ev.clientX, ev.clientY);
    this.last = p;
    if (!this.active) return;
    const t = this.rel(ev.timeStamp);
    if (t < 0) return;
    this.samples.push({ t, x: p.x, y: p.y });
    if (this.gapStart !== null) {
      this.gaps.push([this.gapStart, t]);
      this.gapStart = null;
    }
  }

  private onDown = (e: PointerEvent) => {
    this.pointerType = e.pointerType;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* unele browsere refuză captura; nu e critic */
    }
    this.record(e);
  };

  private onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.buttons === 0) return; // deget/stylus ridicat
    this.pointerType = e.pointerType;
    const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ev of list.length ? list : [e]) this.record(ev);
  };

  private onUp = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    this.last = null;
    if (this.active && this.gapStart === null) this.gapStart = this.rel(e.timeStamp);
  };

  private onLeave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    this.last = null;
    if (this.active && this.gapStart === null) this.gapStart = this.rel(e.timeStamp);
  };
}
