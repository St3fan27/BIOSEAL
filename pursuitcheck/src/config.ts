// Toate pragurile, ponderile și duratele stau aici.
// ATENȚIE: valorile din `scoring` sunt estimări inițiale. Se calibrează pe date reale (?collect).
// Distanțele sunt în unități de minSide (latura mică a ecranului), timpii în secunde.

export const CONFIG = {
  test: {
    duration: 12,
    /** raza cercului, ca fracție din minSide */
    radius: 0.06,
    /** margine de siguranță față de marginea ecranului */
    margin: 0.035,
    /** cât de aproape trebuie să fie pointerul de cerc ca să pornească testul */
    acquireRadiusFactor: 1.4,
    acquireHoldMs: 600,
    botAcquireMs: 900,
    /** dacă ecranul se micșorează mai mult de atât în timpul testului, testul se oprește */
    maxShrink: 0.08,
  },

  motion: {
    componentsMin: 3,
    componentsMax: 4,
    freqMin: 0.1,
    freqMax: 0.8,
    /** raportul dintre două frecvențe trebuie să fie la cel puțin atâta distanță de un întreg */
    minHarmonicGap: 0.08,
    /** amplitudinea fiecărei sinusoide ~ f^exponent (frecvențele mari au amplitudini mai mici) */
    amplitudeExponent: -0.6,
    amplitudeFill: 0.92,
    /** viteza maximă a țintei (minSide/s); dacă e depășită, amplitudinile se micșorează */
    maxSpeed: 1.15,
    speedFactor: { slow: 0.4, medium: 0.85, fast: 1.3 },
    rampSec: 0.4,
    segmentMin: 1.3,
    segmentMax: 2.1,
  },

  jumps: {
    countMin: 2,
    countMax: 3,
    distMin: 0.08,
    distMax: 0.16,
    holdSec: 0.8,
    decaySec: 1.2,
    edgeGuard: 0.35,
    earliest: 1.0,
    latestBeforeEnd: 0.9,
  },

  illusion: {
    segments: 4,
    bgSpeedMin: 0.28,
    bgSpeedMax: 0.45,
    rampSec: 0.15,
    slowProbability: 0.8,
    /** puncte pe minSide² */
    dotDensity: 230,
    dotSizeMin: 0.004,
    dotSizeMax: 0.009,
    /** model simplu al percepției (pentru debug și pentru botul `simhuman`):
     *  dO/dt = -gain * vFundal - O / tau  → deplasarea percepută a țintei */
    model: { gain: 0.14, tau: 0.5 },
  },

  analysis: {
    sampleRate: 120,
    /** ignorăm începutul (prinderea cercului) */
    start: 0.6,
    /** între două evenimente mai apropiate de atât interpolăm liniar, altfel ținem poziția */
    linearGap: 0.04,
    /** o pauză mai lungă de atât fără evenimente = date lipsă */
    holdGap: 0.5,
    smoothWin: 5,
    lagMin: -0.2,
    lagMax: 0.6,
    lagWindowSec: 3,
    lagWindowStep: 1.5,
    lagWindowMinCorr: 0.3,
    jumpMaskBefore: 0.05,
    jumpMaskAfter: 0.8,
    jumpBaselineSec: 0.2,
    jumpSearchSec: 0.7,
    jumpOnsetFrac: 0.3,
    jumpCoverFrac: 0.6,
    jumpMinPeakSpeed: 0.1,
    submoveSmoothWin: 5,
    submoveMinProminence: 0.04,
    submoveMinDur: 0.06,
    submoveMaxDur: 0.8,
    tremorHighpassSec: 0.2,
    welchSize: 256,
    tremorBand: [8, 12] as [number, number],
    tremorRefBand: [15, 25] as [number, number],
    illusionDelay: 0.25,
    illusionTail: 0.3,
    illusionMinValidFrac: 0.4,
    /** prag minim pentru zgomotul mediilor pe fereastră (evită z uriaș la semnale ~0) */
    illusionMinSigma: 0.006,
  },

  /** Transformarea fiecărui feature într-un scor 0–1 („cât de compatibil e cu un om”). */
  scoring: {
    lag: { lo: 0.03, hi: 0.45, soft: 0.012, stdMid: 0.01, stdSoft: 0.003, stdFloor: 0.25 },
    jumpReaction: { lo: 0.09, hi: 0.5, soft: 0.02, durMid: 0.05, durSoft: 0.012, neutral: 0.5 },
    submovements: { lo: 1.0, hi: 9, soft: 0.3, cvMid: 0.2, cvSoft: 0.06, cvFloor: 0.3 },
    velocityProfile: { mid: 0.7, soft: 0.06, minCount: 3, fewScore: 0.2 },
    tremorPower: { ratioMid: 1.5, ratioSoft: 0.25, rmsMid: 0.0003, rmsSoft: 0.0001 },
    illusionBias: { biasMid: 0.009, biasSoft: 0.003, zMid: 2.6, zSoft: 0.35 },
    variability: { mid: 0.35, soft: 0.08 },
    /** penalizăm doar eroarea supra-umană de mică, nu pe cea mare */
    rmsError: { mid: 0.004, soft: 0.0012 },
  },

  weights: {
    illusionBias: 0.36,
    lag: 0.12,
    jumpReaction: 0.12,
    submovements: 0.1,
    velocityProfile: 0.08,
    tremorPower: 0.07,
    variability: 0.1,
    rmsError: 0.05,
  },
  /** pe mouse/touchpad sistemul netezește mișcarea, deci tremorul contează mai puțin */
  mouseTremorFactor: 0.3,

  verdict: {
    human: 0.65,
    bot: 0.45,
    /** fără iluzie nu poți fi declarat HUMAN */
    illusionRequired: 0.3,
    /** ce verdict primește cineva cu mișcare umană dar fără iluzie: 'UNSURE' (onest) sau 'BOT' (pentru scenă) */
    illusionGateVerdict: 'UNSURE' as 'UNSURE' | 'BOT',
    minCoverage: 0.6,
  },

  bots: {
    eventRate: 125,
    delayed: { lag: 0.12, noise: 0.0015 },
    humanlike: {
      lagMean: 0.18,
      lagSd: 0.04,
      lagTheta: 1.0,
      lagMin: 0.1,
      lagMax: 0.3,
      replanMin: 0.09,
      replanMax: 0.22,
      moveMin: 0.15,
      moveMax: 0.3,
      predict: 0.4,
      gainSd: 0.08,
      maxSpeed: 1.6,
      tremorFreq: 9.5,
      tremorAmp: 0.0015,
      noise: 0.0004,
    },
  },

  /** Modulul telefon „Simon spune”. Pragurile sunt estimări: se calibrează pe telefoane reale. */
  phone: {
    introMs: 1400,
    /** dacă nu vine niciun eveniment devicemotion în atâta timp → SKIPPED */
    noDataMs: 1000,
    bufferSec: 60,
    holdStill: {
      durationMs: 3000,
      settleMs: 600,
      maxAttempts: 2,
      minSamples: 64,
      minRateHz: 25,
      bands: {
        micro: [2, 20] as [number, number],
        tremor: [8, 12] as [number, number],
        tremorWide: [6, 14] as [number, number],
        entropy: [3, 20] as [number, number],
        voluntary: [0.5, 3] as [number, number],
      },
      /** pragul de zgomot al senzorului (RMS în banda micro), fără calibrare */
      defaultFloor: { gyro: 0.12, accel: 0.008 },
      /** cu calibrare: pragul = factor × zgomotul măsurat pe masă */
      calibratedFactor: 3,
      /** peste atât: „ține-l mai nemișcat” */
      maxVoluntaryRms: { gyro: 25, accel: 0.6 },
      /** sub atât: vârf prea îngust → vibrație mecanică */
      entropyMin: 0.55,
      entropySoft: 0.04,
      tremorFracMin: 0.1,
      humanScore: 0.5,
    },
    tapTarget: {
      rounds: 3,
      delayMinMs: 500,
      delayMaxMs: 2000,
      radius: 0.09,
      hitFactor: 1.4,
      timeoutMs: 5000,
      afterTapMs: 350,
      windowMs: [-150, 250] as [number, number],
      baselineMs: [-150, -40] as [number, number],
      /** spec: [0, +100] ms. Lărgit puțin, pentru că senzorul și ecranul tactil au întârzieri diferite. De calibrat. */
      searchMs: [-20, 120] as [number, number],
      hpHalfWidthMs: 50,
      joltK: 3,
      joltAbsMin: 0.08,
      gyroK: 3,
      gyroAbsMin: 1.0,
      areaMinChange: 0.05,
      latencyMinStdMs: 2,
      minCoherent: 2,
    },
    bots: { rateHz: 60, tapDelayMinMs: 250, tapDelayMaxMs: 600 },
  },

  /** cum se combină scorul cercului cu scorul modulului telefon */
  combine: { circle: 0.6, phone: 0.4 },
};

export type FeatureKey = keyof typeof CONFIG.weights;
