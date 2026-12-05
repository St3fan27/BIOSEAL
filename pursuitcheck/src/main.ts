// Flow-ul aplicației: start → test cu cercul → (pe telefon) „Simon spune” → rezultat.

import './style.css';
import { combine } from './analysis/combine';
import { analyze } from './analysis/features';
import { scoreFeatures } from './analysis/score';
import { createMotionGenerator, PHONE_BOT_PROFILE } from './bots/phoneBots';
import { CONFIG } from './config';
import {
  acquireWakeLock,
  DeviceMotionSource,
  type MotionPermission,
  PERMISSION_MESSAGES,
  requestMotionPermission,
  SimulatedMotionSource,
} from './input/motion';
import { runSimon, type SimonResult, skippedSimon } from './phone/simon';
import type { Recording } from './types';
import { readMode, shouldRunSimon } from './ui/mode';
import { renderResult, renderStart } from './ui/screens';
import { drawIdle, TestRunner } from './ui/testScreen';
import { randomSeed } from './util/rng';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const overlay = document.getElementById('overlay') as HTMLDivElement;
const simonLayer = document.getElementById('simon') as HTMLDivElement;
const mode = readMode();
let runner: TestRunner | null = null;
let running = false;

function showOverlay(): void {
  overlay.hidden = false;
  drawIdle(canvas);
}

function showStart(message: string | null = null): void {
  showOverlay();
  renderStart(overlay, mode, message, startTest);
}

/** Testul cu cercul, ca Promise. null = oprit înainte de final. */
function runCircle(): Promise<Recording | null> {
  return new Promise((resolve) => {
    runner = new TestRunner(canvas, mode, {
      onDone: (rec) => resolve(rec),
      onAbort: (msg) => {
        resolve(null);
        showStart(msg);
      },
    });
    runner.begin();
  });
}

function startTest(): void {
  if (running) return;
  running = true;
  // ATENȚIE: permisiunea iOS și wake lock-ul trebuie cerute sincron, direct din click
  const withSimon = shouldRunSimon(mode);
  const permission: Promise<MotionPermission> =
    withSimon && !mode.phoneBot ? requestMotionPermission() : Promise.resolve('granted');
  const wake = acquireWakeLock();
  void flow(withSimon, permission, wake).finally(() => {
    running = false;
  });
}

async function flow(withSimon: boolean, permission: Promise<MotionPermission>, wake: Promise<() => void>) {
  overlay.hidden = true;
  overlay.innerHTML = '';
  const seed = randomSeed();

  let circle = null;
  if (!mode.phoneBot) {
    const rec = await runCircle();
    runner = null;
    if (!rec) {
      (await wake)();
      return;
    }
    const analysis = analyze(rec);
    circle = { rec, analysis, score: scoreFeatures(analysis.features, rec.pointerType) };
  }

  let simon: SimonResult | null = null;
  if (withSimon) {
    const perm = await permission;
    if (perm !== 'granted') simon = skippedSimon(PERMISSION_MESSAGES[perm]);
    else {
      drawIdle(canvas);
      const source = mode.phoneBot
        ? new SimulatedMotionSource(
            createMotionGenerator(PHONE_BOT_PROFILE[mode.phoneBot], seed, CONFIG.phone.bots.rateHz).next,
            CONFIG.phone.bots.rateHz,
          )
        : new DeviceMotionSource();
      simon = await runSimon(simonLayer, source, seed, mode.phoneBot);
    }
  }
  (await wake)();

  const final = combine(circle?.score ?? null, simon);
  showOverlay();
  renderResult(overlay, { circle, simon, final, mode, onRetry: startTest });
}

window.addEventListener('resize', () => {
  if (!overlay.hidden) drawIdle(canvas);
});

showStart();
