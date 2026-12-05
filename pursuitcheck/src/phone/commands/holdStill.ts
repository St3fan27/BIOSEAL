// Comanda 1: „Ține-l nemișcat”. Măsoară tremorul fiziologic (~8–12 Hz), involuntar, prezent la orice om.

import type { CommandResult } from '../../analysis/combine';
import { analyzeHoldStill, type HoldStillAnalysis } from '../../analysis/phoneTremor';
import { CONFIG } from '../../config';
import type { MotionSample } from '../../types';
import { loadCalibration } from '../calibration';
import { renderPrompt, setProgress, setSub, sleep, timed, waitForMotion } from '../ui';
import type { CommandEnv, SimonCommand } from './types';

export class HoldStillCommand implements SimonCommand {
  readonly id = 'holdStill';
  readonly title = 'ține telefonul nemișcat';
  private samples: MotionSample[] = [];
  private result: HoldStillAnalysis | null = null;
  private noData = false;
  private stopped = false;

  async start(env: CommandEnv): Promise<void> {
    const c = CONFIG.phone.holdStill;
    for (let attempt = 0; attempt < c.maxAttempts && !this.stopped; attempt++) {
      renderPrompt(
        env.layer,
        this.title,
        attempt === 0 ? 'Ține-l normal, în mână, cât timp se umple bara.' : 'Ține-l mai nemișcat.',
        0,
      );
      await sleep(c.settleMs);
      const t0 = performance.now();
      const progress = timed(c.durationMs, (f) => setProgress(env.layer, f), () => this.stopped);
      if (!(await waitForMotion(env.motion, t0))) {
        this.noData = true;
        setSub(env.layer, 'Nu primesc date de la senzori. Trecem mai departe.');
        await sleep(900);
        return;
      }
      await progress;
      this.samples = env.motion.window(t0, t0 + c.durationMs);
      this.result = analyzeHoldStill(this.samples, loadCalibration());
      if (this.result.status !== 'RETRY') return;
      setSub(env.layer, this.result.message);
      await sleep(900);
    }
  }

  stop(): void {
    this.stopped = true;
  }

  analyze(): CommandResult {
    const base = { id: this.id, title: 'Ține-l nemișcat' };
    if (this.noData || !this.result)
      return { ...base, status: 'SKIPPED', score: null, message: 'Nu am primit date de la senzori.', detail: null };
    const r = this.result;
    // după încercările permise, „prea multă mișcare” devine UNSURE
    const status = r.status === 'RETRY' ? 'UNSURE' : r.status;
    return { ...base, status, score: r.score, message: r.message, detail: r };
  }

  recording(): unknown {
    return { samples: this.samples };
  }
}
