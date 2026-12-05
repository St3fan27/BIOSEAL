// Mici utilitare de interfață pentru comenzile „Simon spune”.

import { CONFIG } from '../config';
import type { MotionSource } from '../input/motion';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function renderPrompt(layer: HTMLElement, title: string, sub = '', progress: number | null = null): void {
  layer.innerHTML = `
    <div class="simon-prompt">
      <p class="simon-says">Simon spune:</p>
      <h2 class="simon-title">${title}</h2>
      <p class="simon-sub">${sub}</p>
      ${progress !== null ? '<div class="simon-progress"><span></span></div>' : ''}
    </div>`;
  if (progress !== null) setProgress(layer, progress);
}

export function setSub(layer: HTMLElement, sub: string): void {
  const el = layer.querySelector('.simon-sub');
  if (el) el.textContent = sub;
}

export function setProgress(layer: HTMLElement, f: number): void {
  const el = layer.querySelector<HTMLElement>('.simon-progress span');
  if (el) el.style.width = `${Math.round(Math.min(1, Math.max(0, f)) * 100)}%`;
}

/** Așteaptă primul eveniment de la senzori. false = nu a venit nimic în noDataMs. */
export async function waitForMotion(motion: MotionSource, since: number): Promise<boolean> {
  const deadline = performance.now() + CONFIG.phone.noDataMs;
  while (performance.now() < deadline) {
    const last = motion.lastEventAt();
    if (last !== null && last >= since - 50) return true;
    await sleep(50);
  }
  const last = motion.lastEventAt();
  return last !== null && last >= since - 50;
}

/** Rulează o bară de progres timp de `ms`, apelând `tick` la fiecare cadru. */
export function timed(ms: number, tick: (f: number) => void, isStopped: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const step = () => {
      const f = (performance.now() - t0) / ms;
      tick(f);
      if (f >= 1 || isStopped()) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
