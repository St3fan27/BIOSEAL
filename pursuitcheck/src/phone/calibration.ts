// Calibrarea zgomotului senzorilor (telefonul pe masă 3 s). Se păstrează doar local, în localStorage.

import type { Calibration } from '../analysis/phoneTremor';

const KEY = 'pursuitcheck.calibration';

export function loadCalibration(): Calibration | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Calibration) : null;
  } catch {
    return null;
  }
}

export function saveCalibration(c: Calibration): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* modul privat: ignorăm */
  }
}

export function clearCalibration(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignorăm */
  }
}
