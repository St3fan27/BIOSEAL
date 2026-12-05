// Interfața comună a comenzilor „Simon spune”. O comandă nouă = o clasă nouă care o implementează.

import type { CommandResult } from '../../analysis/combine';
import type { MotionSource } from '../../input/motion';
import type { PhoneBotKind } from '../../types';
import type { Rng } from '../../util/rng';

export interface CommandEnv {
  /** stratul HTML în care comanda își desenează interfața */
  layer: HTMLElement;
  motion: MotionSource;
  rng: Rng;
  /** dacă e setat, un bot „apasă” în locul utilizatorului (atingeri injectate) */
  bot: PhoneBotKind | null;
}

export interface SimonCommand {
  readonly id: string;
  readonly title: string;
  /** rulează comanda până la capăt (inclusiv interfața) */
  start(env: CommandEnv): Promise<void>;
  /** oprește comanda înainte de final */
  stop(): void;
  analyze(): CommandResult;
  /** datele brute, pentru ?collect */
  recording(): unknown;
}
