// Scorul modulului telefon și combinarea lui cu scorul testului cu cercul. Funcții pure.

import { CONFIG } from '../config';
import type { CommandStatus } from './phoneTremor';
import type { ScoreResult, Verdict } from './score';
import { mean } from './signal';

export type PartVerdict = Verdict | 'SKIPPED';

export interface CommandResult {
  id: string;
  title: string;
  status: CommandStatus;
  score: number | null;
  message: string;
  /** rezultatul complet al analizei (pentru debug / export) */
  detail: unknown;
}

export interface PhoneScore {
  score: number | null;
  verdict: PartVerdict;
}

export function scorePhone(results: CommandResult[]): PhoneScore {
  const active = results.filter((r) => r.status !== 'SKIPPED');
  if (!active.length) return { score: null, verdict: 'SKIPPED' };
  const score = mean(active.map((r) => r.score ?? 0.3));
  if (active.some((r) => r.status === 'BOT')) return { score, verdict: 'BOT' };
  if (active.every((r) => r.status === 'HUMAN')) return { score, verdict: 'HUMAN' };
  return { score, verdict: 'UNSURE' };
}

export interface FinalResult {
  total: number | null;
  verdict: Verdict;
  circle: PhoneScore | null;
  phone: PhoneScore | null;
}

export function combine(circle: ScoreResult | null, phone: PhoneScore | null): FinalResult {
  const parts: { score: number; verdict: PartVerdict; w: number }[] = [];
  const c = circle ? { score: circle.total, verdict: circle.verdict as PartVerdict } : null;
  if (c) parts.push({ ...c, w: CONFIG.combine.circle });
  if (phone && phone.verdict !== 'SKIPPED' && phone.score !== null)
    parts.push({ score: phone.score, verdict: phone.verdict, w: CONFIG.combine.phone });
  if (!parts.length) return { total: null, verdict: 'UNSURE', circle: c, phone };
  const wsum = parts.reduce((s, p) => s + p.w, 0);
  const total = parts.reduce((s, p) => s + p.w * p.score, 0) / wsum;
  let verdict: Verdict;
  if (parts.some((p) => p.verdict === 'BOT')) verdict = 'BOT';
  else if (parts.every((p) => p.verdict === 'HUMAN')) verdict = 'HUMAN';
  else verdict = 'UNSURE';
  return { total, verdict, circle: c, phone };
}
