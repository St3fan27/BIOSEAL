// Comanda 2: „Atinge cercul”. O atingere reală = touch + șoc în accelerometru + micro-rotație.
// O atingere injectată din software are doar evenimentul de touch.

import type { CommandResult } from '../../analysis/combine';
import { analyzeTaps, type TapAnalysis } from '../../analysis/phoneTap';
import { CONFIG } from '../../config';
import { eventTime } from '../../input/motion';
import type { MotionSample, TapPointerSample, TapTrial } from '../../types';
import { uniform } from '../../util/rng';
import { renderPrompt, setSub, sleep, waitForMotion } from '../ui';
import type { CommandEnv, SimonCommand } from './types';

export class TapTargetCommand implements SimonCommand {
  readonly id = 'tapTarget';
  readonly title = 'atinge cercul';
  private trials: TapTrial[] = [];
  private motion: MotionSample[] = [];
  private result: TapAnalysis | null = null;
  private noData = false;
  private stopped = false;

  async start(env: CommandEnv): Promise<void> {
    const c = CONFIG.phone.tapTarget;
    renderPrompt(env.layer, this.title, 'De fiecare dată când apare.');
    const t0 = performance.now();
    if (!(await waitForMotion(env.motion, t0))) {
      this.noData = true;
      setSub(env.layer, 'Nu primesc date de la senzori. Trecem mai departe.');
      await sleep(900);
      return;
    }

    const circle = document.createElement('div');
    circle.className = 'simon-target';
    for (let round = 0; round < c.rounds && !this.stopped; round++) {
      setSub(env.layer, `${round + 1} din ${c.rounds}`);
      await sleep(uniform(env.rng, c.delayMinMs, c.delayMaxMs));
      const rect = env.layer.getBoundingClientRect();
      const r = c.radius * Math.min(rect.width, rect.height);
      const top = Math.min(rect.height * 0.3, 200);
      const x = uniform(env.rng, r * 1.3, rect.width - r * 1.3);
      const y = uniform(env.rng, top + r, rect.height - r * 1.3);
      circle.style.width = circle.style.height = `${2 * r}px`;
      circle.style.left = `${x - r}px`;
      circle.style.top = `${y - r}px`;
      env.layer.append(circle);
      const trial: TapTrial = { appearAt: performance.now(), target: { x, y, r }, downAt: null, events: [] };
      this.trials.push(trial);
      await this.waitTap(env, trial, rect);
      circle.remove();
      await sleep(c.afterTapMs);
    }
    const first = this.trials[0]?.appearAt ?? t0;
    this.motion = env.motion.window(first - 1000, performance.now());
    this.result = analyzeTaps(this.trials, this.motion);
  }

  /** Așteaptă o atingere pe cerc (sau timeout). În modul bot, injectează o atingere. */
  private waitTap(env: CommandEnv, trial: TapTrial, rect: DOMRect): Promise<void> {
    const c = CONFIG.phone.tapTarget;
    return new Promise((resolve) => {
      let done = false;
      const record = (e: PointerEvent, type: TapPointerSample['type']) => {
        const s: TapPointerSample = {
          t: eventTime(e.timeStamp),
          type,
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          pointerType: e.pointerType,
          width: e.width,
          height: e.height,
          pressure: e.pressure,
        };
        return s;
      };
      const finish = () => {
        if (done) return;
        done = true;
        env.layer.removeEventListener('pointerdown', onDown);
        env.layer.removeEventListener('pointermove', onMove);
        env.layer.removeEventListener('pointerup', onUp);
        clearTimeout(timeout);
        resolve();
      };
      const onDown = (e: PointerEvent) => {
        const s = record(e, 'down');
        const hit = Math.hypot(s.x - trial.target.x, s.y - trial.target.y) <= trial.target.r * c.hitFactor;
        if (!hit || trial.downAt !== null) return;
        trial.downAt = s.t;
        trial.events.push(s);
      };
      const onMove = (e: PointerEvent) => {
        if (trial.downAt !== null) trial.events.push(record(e, 'move'));
      };
      const onUp = (e: PointerEvent) => {
        if (trial.downAt === null) return;
        trial.events.push(record(e, 'up'));
        finish();
      };
      env.layer.addEventListener('pointerdown', onDown);
      env.layer.addEventListener('pointermove', onMove);
      env.layer.addEventListener('pointerup', onUp);
      const timeout = setTimeout(finish, c.timeoutMs);

      if (env.bot) {
        // atingere injectată din software: eveniment de touch „perfect”, fără niciun șoc fizic
        const b = CONFIG.phone.bots;
        const delay = uniform(env.rng, b.tapDelayMinMs, b.tapDelayMaxMs);
        const init = (): PointerEventInit => ({
          bubbles: true,
          pointerType: 'touch',
          clientX: rect.left + trial.target.x,
          clientY: rect.top + trial.target.y,
          width: 20,
          height: 20,
          pressure: 0.5,
          isPrimary: true,
          pointerId: 99,
        });
        setTimeout(() => env.layer.dispatchEvent(new PointerEvent('pointerdown', init())), delay);
        setTimeout(() => env.layer.dispatchEvent(new PointerEvent('pointerup', init())), delay + 80);
      }
    });
  }

  stop(): void {
    this.stopped = true;
  }

  analyze(): CommandResult {
    const base = { id: this.id, title: 'Atinge cercul' };
    if (this.noData || !this.result)
      return { ...base, status: 'SKIPPED', score: null, message: 'Nu am primit date de la senzori.', detail: null };
    return { ...base, status: this.result.status, score: this.result.score, message: this.result.message, detail: this.result };
  }

  recording(): unknown {
    return { trials: this.trials, motion: this.motion };
  }
}
