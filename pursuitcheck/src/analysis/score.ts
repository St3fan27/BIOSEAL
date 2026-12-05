// Transformă feature-urile în scoruri 0–1 și apoi într-un verdict.

import { CONFIG, type FeatureKey } from '../config';
import type { Features } from './features';
import { band, mean, sigmoid } from './signal';

export type Verdict = 'HUMAN' | 'UNSURE' | 'BOT';

export interface ScoreResult {
  total: number;
  verdict: Verdict;
  scores: Record<FeatureKey, number>;
  weights: Record<FeatureKey, number>;
  insufficient: boolean;
  /** mișcarea pare umană, dar lipsește efectul iluziei */
  illusionGateFailed: boolean;
}

export function featureScores(f: Features): Record<FeatureKey, number> {
  const S = CONFIG.scoring;

  const lagScore = (() => {
    const c = S.lag;
    if (f.lag.mean === null) return 0;
    const range = band(f.lag.mean, c.lo, c.hi, c.soft);
    const varOk = f.lag.windowStd === null ? 0.5 : sigmoid((f.lag.windowStd - c.stdMid) / c.stdSoft);
    return range * (c.stdFloor + (1 - c.stdFloor) * varOk);
  })();

  const jumpScore = (() => {
    const c = S.jumpReaction;
    const per = f.jumps
      .filter((j) => j.reaction !== null)
      .map((j) => {
        const r = band(j.reaction!, c.lo, c.hi, c.soft);
        const d = j.duration === null ? 0.5 : sigmoid((j.duration - c.durMid) / c.durSoft);
        return r * d;
      });
    return per.length ? mean(per) : c.neutral;
  })();

  const subScore = (() => {
    const c = S.submovements;
    const r = band(f.submovements.rate, c.lo, c.hi, c.soft);
    const irr = f.submovements.intervalCV === null ? 0 : sigmoid((f.submovements.intervalCV - c.cvMid) / c.cvSoft);
    return r * (c.cvFloor + (1 - c.cvFloor) * irr);
  })();

  const profScore = (() => {
    const c = S.velocityProfile;
    if (f.velocityProfile.meanCorr === null || f.velocityProfile.n < c.minCount) return c.fewScore;
    return sigmoid((f.velocityProfile.meanCorr - c.mid) / c.soft);
  })();

  const tremorScore = (() => {
    const c = S.tremorPower;
    if (f.tremor.ratio === null) return 0;
    return sigmoid((f.tremor.ratio - c.ratioMid) / c.ratioSoft) * sigmoid((f.tremor.bandRms - c.rmsMid) / c.rmsSoft);
  })();

  const illusionScore = (() => {
    const c = S.illusionBias;
    if (f.illusion.bias === null || f.illusion.z === null) return 0;
    return sigmoid((f.illusion.bias - c.biasMid) / c.biasSoft) * sigmoid((f.illusion.z - c.zMid) / c.zSoft);
  })();

  const varScore =
    f.variability.value === null ? 0.3 : sigmoid((f.variability.value - S.variability.mid) / S.variability.soft);

  const rmsScore = f.rmsError === null ? 0.5 : sigmoid((f.rmsError - S.rmsError.mid) / S.rmsError.soft);

  return {
    illusionBias: illusionScore,
    lag: lagScore,
    jumpReaction: jumpScore,
    submovements: subScore,
    velocityProfile: profScore,
    tremorPower: tremorScore,
    variability: varScore,
    rmsError: rmsScore,
  };
}

export function scoreFeatures(f: Features, pointerType: string): ScoreResult {
  const scores = featureScores(f);
  const weights = { ...CONFIG.weights } as Record<FeatureKey, number>;
  if (pointerType === 'mouse' || pointerType === 'pen') weights.tremorPower *= CONFIG.mouseTremorFactor;
  const wsum = Object.values(weights).reduce((a, b) => a + b, 0);
  for (const k of Object.keys(weights) as FeatureKey[]) weights[k] /= wsum;

  let total = 0;
  for (const k of Object.keys(weights) as FeatureKey[]) total += weights[k] * scores[k];

  const V = CONFIG.verdict;
  const insufficient = f.coverage < V.minCoverage;
  const illusionGateFailed = scores.illusionBias < V.illusionRequired;
  let verdict: Verdict;
  if (insufficient) verdict = 'UNSURE';
  else if (total < V.bot) verdict = 'BOT';
  else if (total >= V.human && !illusionGateFailed) verdict = 'HUMAN';
  else if (total >= V.human && illusionGateFailed) verdict = V.illusionGateVerdict;
  else verdict = illusionGateFailed && V.illusionGateVerdict === 'BOT' ? 'BOT' : 'UNSURE';

  return { total, verdict, scores, weights, insufficient, illusionGateFailed };
}
