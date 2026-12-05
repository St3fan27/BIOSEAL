// Tipuri comune. Toate pozițiile sunt normalizate: originea e centrul ecranului,
// unitatea e latura mică a ecranului (minSide). Timpul e în secunde de la startul testului.

export interface Vec {
  x: number;
  y: number;
}

export interface Sample {
  t: number;
  x: number;
  y: number;
}

export type SpeedLevel = 'slow' | 'medium' | 'fast';

export interface IllusionParams {
  /** direcția (unitară) în care alunecă fundalul */
  dir: Vec;
  /** viteza fundalului, în minSide/s */
  speed: number;
}

export interface Segment {
  start: number;
  end: number;
  speed: SpeedLevel;
  illusion: IllusionParams | null;
}

export interface Wave {
  f: number;
  a: number;
  phase: number;
}

export interface Jump {
  t: number;
  dx: number;
  dy: number;
}

export interface Bounds {
  x: number;
  y: number;
}

export interface TestPlan {
  seed: number;
  duration: number;
  bounds: Bounds;
  segments: Segment[];
  waves: { x: Wave[]; y: Wave[] };
  jumps: Jump[];
}

export interface Viewport {
  w: number;
  h: number;
  minSide: number;
}

export type BotKind = 'perfect' | 'delayed' | 'humanlike' | 'simhuman';

/** boți pentru modulul telefon („Simon spune”) */
export type PhoneBotKind = 'still' | 'shaker' | 'injectedTap';

/** un eveniment devicemotion; t în ms, pe ceasul performance (ca la pointer events) */
export interface MotionSample {
  t: number;
  /** accelerationIncludingGravity, m/s² */
  ax: number | null;
  ay: number | null;
  az: number | null;
  /** rotationRate alpha/beta/gamma, grade/s */
  ra: number | null;
  rb: number | null;
  rg: number | null;
}

export interface TapPointerSample {
  t: number;
  type: 'down' | 'move' | 'up';
  x: number;
  y: number;
  pointerType: string;
  width: number;
  height: number;
  pressure: number;
}

/** o rundă din „Atinge cercul” */
export interface TapTrial {
  appearAt: number;
  target: { x: number; y: number; r: number };
  downAt: number | null;
  events: TapPointerSample[];
}

export interface Recording {
  version: 1;
  createdAt: string;
  /** 'human' sau 'bot:<tip>' */
  source: string;
  pointerType: string;
  viewport: Viewport;
  plan: TestPlan;
  cursor: Sample[];
  target: Sample[];
  /** intervale în care degetul a fost ridicat / cursorul a ieșit din fereastră */
  gaps: [number, number][];
}
