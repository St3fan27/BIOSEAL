// Senzorii de mișcare ai telefonului (devicemotion): permisiune, buffer circular, detectarea lipsei de date.
// Datele rămân local, în memorie.

import { CONFIG } from '../config';
import type { MotionSample } from '../types';

export type MotionPermission = 'granted' | 'denied' | 'unavailable' | 'insecure';

/** Trebuie apelată DIRECT din handler-ul unui click (cerință iOS). */
export function requestMotionPermission(): Promise<MotionPermission> {
  const DME = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } })
    .DeviceMotionEvent;
  if (!DME) return Promise.resolve('unavailable');
  if (!window.isSecureContext) return Promise.resolve('insecure');
  if (typeof DME.requestPermission === 'function') {
    return DME.requestPermission()
      .then((r) => (r === 'granted' ? 'granted' : 'denied') as MotionPermission)
      .catch(() => 'denied' as MotionPermission);
  }
  return Promise.resolve('granted');
}

export const PERMISSION_MESSAGES: Record<Exclude<MotionPermission, 'granted'>, string> = {
  denied: 'Permisiunea pentru senzorii de mișcare a fost refuzată.',
  unavailable: 'Dispozitivul sau browserul nu oferă senzori de mișcare.',
  insecure: 'Senzorii de mișcare merg doar pe HTTPS. Deschide pagina prin https://.',
};

/** Ține ecranul aprins în timpul testului (unde e suportat). */
export async function acquireWakeLock(): Promise<() => void> {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } })
      .wakeLock;
    if (!wl) return () => {};
    const lock = await wl.request('screen');
    return () => void lock.release().catch(() => {});
  } catch {
    return () => {};
  }
}

export interface MotionSource {
  readonly kind: 'device' | 'simulated';
  start(): void;
  stop(): void;
  /** eșantioanele cu t în [t0, t1] (ms, ceasul performance) */
  window(t0: number, t1: number): MotionSample[];
  /** momentul ultimului eveniment primit, sau null */
  lastEventAt(): number | null;
}

/** Normalizează un timeStamp de eveniment la ceasul performance. */
export function eventTime(ts: number): number {
  const now = performance.now();
  return ts > 0 && Math.abs(ts - now) < 5000 ? ts : now;
}

class RingBuffer {
  private data: MotionSample[] = [];
  constructor(private capacity: number) {}
  push(s: MotionSample) {
    this.data.push(s);
    if (this.data.length > this.capacity * 1.25) this.data.splice(0, this.data.length - this.capacity);
  }
  window(t0: number, t1: number) {
    return this.data.filter((s) => s.t >= t0 && s.t <= t1);
  }
  last(): MotionSample | undefined {
    return this.data[this.data.length - 1];
  }
}

const num = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export class DeviceMotionSource implements MotionSource {
  readonly kind = 'device' as const;
  private buf = new RingBuffer(CONFIG.phone.bufferSec * 200);

  start(): void {
    window.addEventListener('devicemotion', this.onMotion);
  }

  stop(): void {
    window.removeEventListener('devicemotion', this.onMotion);
  }

  window(t0: number, t1: number) {
    return this.buf.window(t0, t1);
  }

  lastEventAt() {
    return this.buf.last()?.t ?? null;
  }

  private onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    const r = e.rotationRate;
    this.buf.push({
      t: eventTime(e.timeStamp),
      ax: num(a?.x),
      ay: num(a?.y),
      az: num(a?.z),
      ra: num(r?.alpha),
      rb: num(r?.beta),
      rg: num(r?.gamma),
    });
  };
}

/** Sursă simulată (pentru boții de telefon și pentru testarea pe laptop). */
export class SimulatedMotionSource implements MotionSource {
  readonly kind = 'simulated' as const;
  private buf = new RingBuffer(CONFIG.phone.bufferSec * 200);
  private timer = 0;

  constructor(
    private next: (tMs: number) => MotionSample,
    private rateHz: number,
  ) {}

  start(): void {
    this.timer = window.setInterval(() => this.buf.push(this.next(performance.now())), 1000 / this.rateHz);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  window(t0: number, t1: number) {
    return this.buf.window(t0, t1);
  }

  lastEventAt() {
    return this.buf.last()?.t ?? null;
  }
}
