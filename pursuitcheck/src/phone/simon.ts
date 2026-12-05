// Secvența „Simon spune”: comenzile în ordine aleatoare (din seed), apoi scorul modulului.
// Comenzile sunt doar „scena”. Dovada vine din ce măsoară senzorii în timpul lor.

import { type CommandResult, type PhoneScore, scorePhone } from '../analysis/combine';
import { CONFIG } from '../config';
import type { MotionSource } from '../input/motion';
import type { PhoneBotKind } from '../types';
import { mulberry32, shuffle } from '../util/rng';
import { HoldStillCommand } from './commands/holdStill';
import { TapTargetCommand } from './commands/tapTarget';
import type { SimonCommand } from './commands/types';
import { renderPrompt, sleep } from './ui';

export interface SimonResult extends PhoneScore {
  commands: CommandResult[];
  recordings: Record<string, unknown>;
  /** motivul pentru care tot modulul a fost sărit (permisiune, HTTPS etc.) */
  skippedReason?: string;
}

/** Comenzile disponibile. Pentru o comandă nouă, adaug-o aici. */
const COMMANDS: (() => SimonCommand)[] = [() => new HoldStillCommand(), () => new TapTargetCommand()];

export async function runSimon(
  layer: HTMLElement,
  motion: MotionSource,
  seed: number,
  bot: PhoneBotKind | null,
): Promise<SimonResult> {
  const rng = mulberry32((seed ^ 0x51a0c0de) >>> 0);
  const commands = shuffle(rng, COMMANDS.map((make) => make()));
  layer.hidden = false;
  motion.start();
  try {
    renderPrompt(layer, 'fă exact ce îți spun', 'Două comenzi scurte. Ține telefonul în mână.');
    await sleep(CONFIG.phone.introMs);
    for (const cmd of commands) await cmd.start({ layer, motion, rng, bot });
  } finally {
    motion.stop();
    layer.hidden = true;
    layer.innerHTML = '';
  }
  const results = commands.map((c) => c.analyze());
  const recordings: Record<string, unknown> = {};
  for (const c of commands) recordings[c.id] = c.recording();
  return { ...scorePhone(results), commands: results, recordings };
}

/** Modulul nu poate rula deloc: toate comenzile primesc SKIPPED, nu BOT. */
export function skippedSimon(reason: string): SimonResult {
  const commands: CommandResult[] = COMMANDS.map((make) => {
    const c = make();
    return { ...c.analyze(), message: reason };
  });
  return { score: null, verdict: 'SKIPPED', commands, recordings: {}, skippedReason: reason };
}
