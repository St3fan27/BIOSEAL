'use strict';

/* ============================================================
   RitmCheck — testul tactil cu ritm (pe telefon).
   1) Telefonul transmite un ritm: vibrație (Android), sunet (iPhone) sau puls vizual (rezervă).
   2) Faza 1: bați ODATĂ cu ritmul; la o bătaie aleatoare ritmul e perturbat (tempo sau decalaj).
   3) Faza 2: repeți din memorie ritmuri scurte cu proporții „ciudate”.
   Nu măsurăm cât de bine ții ritmul, ci CUM îl greșești: anticipare, corecție parțială după
   perturbare, simplificare spre proporții muzicale, eroare proporțională cu intervalul,
   plus șocul fizic al fiecărei atingeri în accelerometru.
   Captura (ritmul, atingerile, mișcarea) rulează aici; analiza și scorul rulează pe server (/api/score).
   Expune window.Ritm.
   ============================================================ */
(function (root) {
  // ---------- Configurare (durate și captură; pragurile și ponderile scorului sunt pe server) ----------
  const CONFIG = {
    sync: {
      ibiMin: 450, ibiMax: 700,          // intervalul de bază (ms)
      perturbMinBeat: 6, perturbMaxBeat: 8,
      afterPerturb: 6,                   // bătăi după perturbare
      tempoChange: [0.10, 0.15],         // ±10–15%
      phaseShift: [50, 80],              // ±50–80 ms (decalaj permanent al grilei)
      warmup: 2,                         // primele bătăi nu intră în analiză
      matchWindow: 0.45,                 // atingerea se potrivește cu bătaia în ±45% din interval
      sloppySd: 65,                      // peste atât (ms), α nu se mai poate estima sigur → neutru, nu penalizat
    },
    repro: {
      patterns: 2,                       // câte ritmuri de repetat
      intervalsMin: 4, intervalsMax: 5,
      totalMs: [2000, 2400],
      values: [1, 1.18, 1.32, 1.68, 1.82, 2.25, 2.7],   // proporții față de unitate
      simple: [1, 1.5, 2, 3],                           // grila proporțiilor „muzicale”
      minNonSimple: 2,
      gapBetweenPlays: 700,
      answerTimeoutMs: 5000,             // cât așteptăm prima atingere
      answerTailMs: 1600,                // după ultima atingere
      sloppyRelErr: 0.10,                // eroare relativă medie peste care tiparul nu se mai măsoară sigur (oameni reali 8–52%, boți ≤ 6,3%)
    },
    output: {
      vibPulseMs: 45,
      clickHz: 1500, clickMs: 28,
      probePulses: 3, probeGapMs: 420,
      probeMinDetected: 2,
    },
    vibDetect: { window: [-10, 170], k: 1.6, absMin: 0.15 },
    probeDelayMs: 1400,                  // după tap mâna încă se mișcă: așteptăm înainte de calibrarea vibrației
  };

  // ---------- Utilitare ----------
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h || 1;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const uni = (rng, a, b) => a + rng() * (b - a);
  const pick = (rng, a) => a[Math.floor(rng() * a.length)];
  function gauss(rng) { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  // ============================================================
  //  Generarea ritmurilor (din seed)
  // ============================================================
  function generate(seedStr) {
    const rng = mulberry32(hashSeed(seedStr));
    const c = CONFIG.sync;
    const ibi = Math.round(uni(rng, c.ibiMin, c.ibiMax));
    const p = c.perturbMinBeat + Math.floor(rng() * (c.perturbMaxBeat - c.perturbMinBeat + 1));
    const n = p + c.afterPerturb;
    const type = rng() < 0.5 ? 'tempo' : 'shift';
    const sign = rng() < 0.5 ? -1 : 1;
    const amount = type === 'tempo' ? sign * uni(rng, ...c.tempoChange) : sign * Math.round(uni(rng, ...c.phaseShift));
    const onsets = [];
    let t = 0;
    for (let i = 0; i < n; i++) {
      let o = t;
      if (type === 'shift' && i >= p) o += amount;
      onsets.push(Math.round(o));
      t += type === 'tempo' && i >= p - 1 ? ibi * (1 + amount) : ibi;
    }
    const sync = { ibi, n, perturbIdx: p, perturb: { type, amount }, onsets };

    const r = CONFIG.repro;
    const patterns = [];
    for (let k = 0; k < r.patterns; k++) {
      let vals;
      for (let guard = 0; guard < 50; guard++) {
        const m = r.intervalsMin + Math.floor(rng() * (r.intervalsMax - r.intervalsMin + 1));
        vals = Array.from({ length: m }, () => pick(rng, r.values));
        const nonSimple = vals.filter((v) => !r.simple.includes(v)).length;
        if (nonSimple >= r.minNonSimple && new Set(vals).size >= 3) break;
      }
      const total = uni(rng, ...r.totalMs);
      const sum = vals.reduce((a, b) => a + b, 0);
      const unit = total / sum;
      patterns.push({ ratios: vals, intervals: vals.map((v) => Math.round(v * unit)), template: vals.map((v) => snap(v)) });
    }
    return { seed: String(seedStr), sync, patterns };
  }
  const snap = (v) => CONFIG.repro.simple.reduce((best, s) => (Math.abs(Math.log(s / v)) < Math.abs(Math.log(best / v)) ? s : best), CONFIG.repro.simple[0]);

  // ============================================================
  //  Analiza (funcții pure)
  // ============================================================
  // Magnitudinea accelerației și a rotației, pe eșantioane.
  function motionSeries(motion) {
    return (motion || []).map((m) => ({
      t: m.t,
      a: Math.hypot(m.ax || 0, m.ay || 0, m.az || 0),
      g: Math.hypot(m.ra || 0, m.rb || 0, m.rg || 0),
      hasG: m.ra != null,
    }));
  }

  // Șocul fizic al unei atingeri: vârf în accelerometru (și micro-rotație în giroscop) imediat după touch.
  function detectVibration(ms, onsets) {
    const c = CONFIG.vibDetect;
    if (ms.length < 10 || !onsets.length) return { detected: 0, total: onsets.length, latency: null };
    const d = ms.map((s, i) => ({ t: s.t, d: i ? Math.abs(s.a - ms[i - 1].a) : 0 }));
    let base = d.filter((x) => x.t >= onsets[0] - 700 && x.t < onsets[0] - 30).map((x) => x.d);
    if (base.length < 6) base = d.filter((x) => onsets.every((o) => x.t < o - 150 || x.t > o + 300)).map((x) => x.d);
    const sorted = [...base].sort((x, y) => x - y);
    const p90 = sorted.length ? sorted[Math.floor(0.9 * (sorted.length - 1))] : 0;
    const thr = Math.max(c.k * p90, c.absMin);
    const lat = [];
    let detected = 0;
    for (const o of onsets) {
      const hit = d.find((x) => x.t >= o + c.window[0] && x.t <= o + c.window[1] && x.d > thr);
      if (hit) { detected++; lat.push(hit.t - o); }
    }
    return { detected, total: onsets.length, latency: lat.length ? median(lat) : null, thr };
  }

  // Potrivește atingerile cu bătăile: cea mai apropiată atingere, fiecare folosită o singură dată.
  // Analiza (sincronizare, reproducere din memorie, șocul atingerilor) și scorul rulează pe server: /api/score (kind "rhythm").


  // ============================================================
  //  Simulări (boți + om sintetic), fără telefon
  // ============================================================
  // Producem atingerile + datele de mișcare pentru o „persoană” sau un bot.
  function synthTaps(plan, kind, rng, ctx) {
    const taps = [];
    const sync = plan.sync;
    const beats = ctx.beats;
    // Faza 1
    if (kind === 'perfect') beats.forEach((b) => taps.push({ t: b, phase: 1 }));
    else if (kind === 'reactive') beats.forEach((b) => taps.push({ t: b + 185, phase: 1 }));
    else if (kind === 'noisy') beats.forEach((b) => taps.push({ t: b + 25 * gauss(rng), phase: 1 }));
    else {
      // om: anticipare, ceas intern, corecție de fază parțială (α), corecție de perioadă (β)
      const alpha = uni(rng, 0.35, 0.7), beta = 0.12, target = uni(rng, -45, -15);
      let T = sync.ibi + 8 * gauss(rng);
      let tap = beats[0] + target + 15 * gauss(rng);
      for (let i = 0; i < beats.length; i++) {
        if (i > 0) {
          const aPrev = tap - beats[i - 1];
          tap = tap + T - alpha * (aPrev - target) + 12 * gauss(rng);
          T = T - beta * (aPrev - target);
        }
        taps.push({ t: tap + 5 * gauss(rng), phase: 1 });
      }
    }
    // Faza 2
    plan.patterns.forEach((pat, k) => {
      let t = ctx.answerStart[k] + uni(rng, 250, 600);
      const s = pat.intervals;
      let prod;
      if (kind === 'perfect' || kind === 'reactive') prod = s.slice();
      else if (kind === 'noisy') prod = s.map((x) => x + 25 * gauss(rng));
      else {
        const pull = uni(rng, 0.25, 0.55);
        const tempo = 1 + 0.06 * gauss(rng);
        const ls = s.map((x) => Math.log(x)), lt = pat.template.map((x) => Math.log(x));
        const ms = ls.reduce((a, b) => a + b, 0) / ls.length, mt = lt.reduce((a, b) => a + b, 0) / lt.length;
        prod = s.map((x, i) => {
          const pulled = Math.exp(ms + (ls[i] - ms) + pull * ((lt[i] - mt) - (ls[i] - ms)));
          return pulled * tempo * (1 + 0.045 * gauss(rng));
        });
      }
      taps.push({ t, phase: 2, pattern: k });
      for (const x of prod) { t += x; taps.push({ t, phase: 2, pattern: k }); }
    });
    return taps;
  }
  // Mișcarea telefonului: zgomot de senzor + tremur; șoc la fiecare atingere reală; vibrația motorului.
  function synthMotion(t0, t1, taps, vibOnsets, physical, rng) {
    const out = [];
    const ph = rng() * 6, fq = uni(rng, 8, 11);
    for (let t = t0; t < t1; t += 16.7) {
      let ax = 0.015 * gauss(rng) + 0.02 * Math.sin(2 * Math.PI * fq * t / 1000 + ph);
      let ay = 0.015 * gauss(rng), az = 9.81 + 0.015 * gauss(rng);
      let ra = 0.25 * gauss(rng) + 0.6 * Math.sin(2 * Math.PI * fq * t / 1000), rb = 0.25 * gauss(rng), rg = 0.25 * gauss(rng);
      if (physical) {
        for (const tp of taps) {
          const d = t - (tp.t + 12);
          if (d >= 0 && d < 90) { const e = Math.exp(-d / 25) * Math.cos(2 * Math.PI * d / 45); az += 0.45 * e; ax += 0.12 * e; ra += 4 * e; rb += 2 * e; }
        }
      }
      for (const o of vibOnsets) {
        const d = t - (o + 30);
        if (d >= 0 && d < CONFIG.output.vibPulseMs) { ax += 0.4 * gauss(rng); ay += 0.4 * gauss(rng); az += 0.5 * gauss(rng); }
      }
      out.push({ t: Math.round(t * 10) / 10, ax, ay, az, ra, rb, rg });
    }
    return out;
  }
  // Un test complet sintetic (pentru admin pe laptop, evaluare și demo).
  function simulate(kind = 'simhuman', seedStr = 'sim-' + Math.random()) {
    const plan = generate(seedStr);
    const rng = mulberry32(hashSeed(seedStr + kind));
    const start = 1000;
    const beats = plan.sync.onsets.map((o) => start + o);
    const vibOnsets = beats.slice();
    let t = beats[beats.length - 1] + 1500;
    const answerStart = [];
    plan.patterns.forEach((pat) => {
      const dur = pat.intervals.reduce((a, b) => a + b, 0);
      let o = t; vibOnsets.push(o); for (const x of pat.intervals) { o += x; vibOnsets.push(o); }
      o = t + dur + CONFIG.repro.gapBetweenPlays; vibOnsets.push(o); for (const x of pat.intervals) { o += x; vibOnsets.push(o); }
      answerStart.push(t + 2 * dur + CONFIG.repro.gapBetweenPlays + 300);
      t = answerStart[answerStart.length - 1] + dur * 1.4 + 1500;
    });
    const taps = synthTaps(plan, kind, rng, { beats, answerStart }).map((tp) => ({
      ...tp, pointerType: 'touch', trusted: kind === 'simhuman', areaVar: kind === 'simhuman' ? 0.12 : 0,
    }));
    // perfect / reactive / noisy au și ei „deget” (șoc simulat), ca să pice DOAR la ritm
    const motion = synthMotion(0, t + 500, taps, vibOnsets, kind !== 'injectedTaps', rng);
    const vib = detectVibration(motionSeries(motion), beats);
    return {
      v: 1, plan, mode: 'vibration', bot: kind, hasMotion: true,
      p1: { beats, latencyMs: vib.latency || 0 }, vib, vibOnsets, taps, motion,
    };
  }

  // ============================================================
  //  Rularea pe telefon (UI + vibrație / sunet / puls vizual + senzori)
  // ============================================================
  const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && !isIOS();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Trebuie apelată SINCRON din handler-ul de tap („Începe testul”): permisiuni iOS, AudioContext, wake lock.
  function prepare() {
    const st = { audio: null, motionPerm: Promise.resolve('granted'), wake: null };
    try {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (AC) { st.audio = new AC(); st.audio.resume && st.audio.resume(); }
    } catch { /* fără sunet */ }
    const DME = root.DeviceMotionEvent;
    if (DME && typeof DME.requestPermission === 'function') {
      st.motionPerm = DME.requestPermission().catch(() => 'denied');
    } else if (!DME) st.motionPerm = Promise.resolve('unsupported');
    try { if (navigator.wakeLock) st.wake = navigator.wakeLock.request('screen').catch(() => null); } catch { /* ignorat */ }
    return st;
  }

  // Buffer de mișcare (devicemotion), pe același ceas cu atingerile (event.timeStamp).
  function motionRecorder() {
    const buf = [];
    const on = (e) => {
      const a = e.accelerationIncludingGravity || e.acceleration || {};
      const r = e.rotationRate || {};
      buf.push({ t: e.timeStamp, ax: a.x ?? 0, ay: a.y ?? 0, az: a.z ?? 0, ra: r.alpha ?? null, rb: r.beta ?? null, rg: r.gamma ?? null });
      if (buf.length > 6000) buf.splice(0, 1000);
    };
    return {
      buf,
      start() { root.addEventListener('devicemotion', on); },
      stop() { root.removeEventListener('devicemotion', on); },
    };
  }

  // Transmite o serie de momente (ms, relativ) pe canalul ales. Întoarce momentele în ceasul performance.now().
  function emit(ch, rel, ui) {
    const o = CONFIG.output;
    const lead = 350;
    if (ch.mode === 'vibration') {
      const pattern = [];
      let last = 0;
      rel.forEach((r, i) => {
        if (i > 0) pattern.push(Math.max(10, r - last - o.vibPulseMs));
        pattern.push(o.vibPulseMs);
        last = r;
      });
      const t0 = performance.now() + lead;
      setTimeout(() => navigator.vibrate(pattern), lead);
      return rel.map((r) => t0 + r);
    }
    if (ch.mode === 'audio' && ch.audio) {
      const ac = ch.audio;
      const base = ac.currentTime + lead / 1000;
      for (const r of rel) {
        const when = base + r / 1000;
        const osc = ac.createOscillator(), g = ac.createGain();
        osc.frequency.value = o.clickHz;
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.8, when + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, when + o.clickMs / 1000);
        osc.connect(g).connect(ac.destination);
        osc.start(when);
        osc.stop(when + o.clickMs / 1000 + 0.02);
      }
      // ceasul audio → ceasul performance (+ latența de ieșire)
      let perf0;
      const ts = ac.getOutputTimestamp ? ac.getOutputTimestamp() : null;
      if (ts && ts.performanceTime) perf0 = ts.performanceTime + (base - ts.contextTime) * 1000;
      else perf0 = performance.now() + (base - ac.currentTime) * 1000;
      const outLat = ((ac.outputLatency || 0) + (ac.baseLatency || 0)) * 1000;
      ch.audioLatencyMs = outLat;
      return rel.map((r) => perf0 + r + outLat);
    }
    // puls vizual (rezervă)
    const t0 = performance.now() + lead;
    rel.forEach((r) => setTimeout(() => ui.pulse(), lead + r));
    return rel.map((r) => t0 + r);
  }

  /**
   * Rulează testul. opts = { ui, nonce, prep (din prepare), bot, onStatus }
   * ui = { pad, setTitle(t), setSub(t), setStep(i, n), showAlt(label, fn) | hideAlt(), pulse(), dots(n, filled) }
   * Întoarce { promise → { rec } | { error }, cancel() }.
   */
  function run(opts) {
    let cancelled = false;
    const cancelFns = [];
    const cancel = () => { cancelled = true; cancelFns.forEach((f) => { try { f(); } catch { /* ignorat */ } }); if (navigator.vibrate) try { navigator.vibrate(0); } catch { /* ignorat */ } };
    const promise = (async () => {
      const { ui, prep } = opts;
      const plan = generate(opts.nonce || 'ritm-' + Math.random());
      const bot = opts.bot || null;
      const rng = mulberry32(hashSeed(plan.seed + (bot || '')));
      // Pe calculator: ritmul vine prin sunet, bătăile prin mouse / touchpad / ecran tactil / tasta Space; fără accelerometru.
      const desktop = opts.device === 'desktop';
      const motion = motionRecorder();
      const perm = await prep.motionPerm;
      let hasMotion = perm === 'granted' && !bot && !desktop;
      if (hasMotion) { motion.start(); cancelFns.push(() => motion.stop()); }
      const ch = { mode: !desktop && canVibrate() ? 'vibration' : (prep.audio ? 'audio' : 'visual'), audio: prep.audio, switchedFrom: [] };
      const taps = [];
      const vibOnsets = [];
      let phase = 0, pattern = -1;
      let pressStart = new Map();
      // ---------- atingeri ----------
      const onDown = (e) => {
        if (!phase) return;
        e.preventDefault();
        const tap = { t: e.timeStamp, phase, pattern: phase === 2 ? pattern : undefined, pointerType: e.pointerType, trusted: e.isTrusted,
          w: e.width || 0, h: e.height || 0, pressure: e.pressure || 0, areaVar: null };
        pressStart.set(e.pointerId, { tap, a0: (e.width || 0) * (e.height || 0), aMax: (e.width || 0) * (e.height || 0) });
        taps.push(tap);
        ui.ripple(e);
        if (phase === 2) ui.dots(plan.patterns[pattern].intervals.length + 1, taps.filter((x) => x.phase === 2 && x.pattern === pattern).length);
      };
      const onMove = (e) => { const p = pressStart.get(e.pointerId); if (p) p.aMax = Math.max(p.aMax, (e.width || 0) * (e.height || 0)); };
      const onUp = (e) => {
        const p = pressStart.get(e.pointerId);
        if (!p) return;
        pressStart.delete(e.pointerId);
        p.tap.dur = e.timeStamp - p.tap.t;
        if (p.a0 > 1) p.tap.areaVar = (p.aMax - p.a0) / p.a0;
      };
      ui.pad.addEventListener('pointerdown', onDown);
      ui.pad.addEventListener('pointermove', onMove);
      ui.pad.addEventListener('pointerup', onUp);
      cancelFns.push(() => { ui.pad.removeEventListener('pointerdown', onDown); ui.pad.removeEventListener('pointermove', onMove); ui.pad.removeEventListener('pointerup', onUp); });
      if (desktop) {
        // Tasta Space (sau Enter) bate ca un click pe cerc. Repetarea automată a tastei ținute apăsat e ignorată.
        const keyDown = new Map();
        const onKey = (e) => {
          if (!phase || e.repeat || (e.code !== 'Space' && e.key !== 'Enter')) return;
          e.preventDefault();
          const r = ui.pad.getBoundingClientRect();
          const tap = { t: e.timeStamp, phase, pattern: phase === 2 ? pattern : undefined, pointerType: 'keyboard', trusted: e.isTrusted,
            w: 0, h: 0, pressure: 0, areaVar: null };
          keyDown.set(e.code, tap);
          taps.push(tap);
          ui.ripple({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
          if (phase === 2) ui.dots(plan.patterns[pattern].intervals.length + 1, taps.filter((x) => x.phase === 2 && x.pattern === pattern).length);
        };
        const onKeyUp = (e) => { const tp = keyDown.get(e.code); if (tp) { tp.dur = e.timeStamp - tp.t; keyDown.delete(e.code); } };
        root.addEventListener('keydown', onKey);
        root.addEventListener('keyup', onKeyUp);
        cancelFns.push(() => { root.removeEventListener('keydown', onKey); root.removeEventListener('keyup', onKeyUp); });
      }

      // ---------- simulare bot: atingeri injectate + senzori sintetici ----------
      const botMotion = [];
      const injectAt = (perfT, ph, pat) => {
        const d = perfT - performance.now();
        setTimeout(() => {
          if (cancelled) return;
          const r = ui.pad.getBoundingClientRect();
          const init = { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, width: 20, height: 20, pressure: 0.5 };
          ui.pad.dispatchEvent(new PointerEvent('pointerdown', init));
          setTimeout(() => ui.pad.dispatchEvent(new PointerEvent('pointerup', init)), 70);
        }, Math.max(0, d));
      };

      const waitFor = async (ms) => { const t = performance.now() + ms; while (performance.now() < t) { if (cancelled) throw new Error('cancelled'); await sleep(Math.min(50, t - performance.now())); } };
      // „N-am simțit / n-am auzit nimic” → următorul canal
      let switchReq = false;
      const altLabel = () => (ch.mode === 'vibration' ? 'N-am simțit nimic' : ch.mode === 'audio' ? 'N-am auzit nimic' : null);
      const showAlt = () => { const l = altLabel(); if (l) ui.showAlt(l, () => { switchReq = true; }); else ui.hideAlt(); };
      const nextChannel = (why) => {
        ch.switchedFrom.push({ from: ch.mode, why });
        ch.mode = ch.mode === 'vibration' ? (prep.audio ? 'audio' : 'visual') : 'visual';
      };

      try {
        // ---------- canalul: verificăm vibrația cu accelerometrul ----------
        if (ch.mode === 'audio' && !bot) {
          ui.setTitle('Pornește sunetul');
          ui.setSub(desktop ? 'Pe calculator, ritmul vine prin sunet. Pornește difuzoarele sau căștile și dă volumul mai sus.' : 'Pe iPhone, ritmul vine prin sunet. Verifică să nu fie pe silențios și dă volumul mai sus.');
          ui.setStep(0);
          await ui.confirm('Am pornit sunetul');
        }
        if (ch.mode === 'vibration' && hasMotion) {
          ui.setTitle('Calibrare vibrație');
          ui.setSub('Ține telefonul nemișcat în mână și nu atinge ecranul…');
          ui.setStep(0);
          await waitFor(CONFIG.probeDelayMs);
          const rel = Array.from({ length: CONFIG.output.probePulses }, (_, i) => i * CONFIG.output.probeGapMs);
          const on = emit(ch, rel, ui);
          await waitFor(rel[rel.length - 1] + 900);
          const det = detectVibration(motionSeries(motion.buf), on);
          ch.probe = det;
          if (det.detected < CONFIG.output.probeMinDetected) {
            nextChannel('vibrația nu a fost detectată în accelerometru');
            ui.setSub('Telefonul nu a vibrat (vibrațiile pot fi oprite din setări). Trecem pe sunet.');
            await waitFor(1600);
          }
        }

        // ---------- Faza 1: sincronizare ----------
        let p1 = null;
        for (let attempt = 0; attempt < 3 && !p1; attempt++) {
          switchReq = false;
          ui.setTitle('Bate odată cu ritmul');
          ui.setSub(ch.mode === 'vibration' ? 'Simte vibrația și bate pe cerc DEODATĂ cu fiecare bătaie.' : ch.mode === 'audio' ? 'Ascultă clicurile și bate pe cerc DEODATĂ cu fiecare.' : 'Bate pe cerc DEODATĂ cu fiecare puls.');
          ui.setStep(1);
          showAlt();
          await waitFor(900);
          phase = 1;
          const tapStart = taps.length;
          const beats = emit(ch, plan.sync.onsets, ui);
          if (ch.mode === 'vibration') vibOnsets.push(...beats);
          if (bot) botPhase1(beats);
          const end = beats[beats.length - 1] + 700;
          while (performance.now() < end) {
            if (cancelled) throw new Error('cancelled');
            if (switchReq) break;
            ui.progress((performance.now() - beats[0]) / (end - beats[0]));
            await sleep(40);
          }
          phase = 0;
          ui.progress(1);
          if (switchReq) {
            if (navigator.vibrate) navigator.vibrate(0);
            taps.splice(tapStart);
            nextChannel('utilizatorul n-a perceput ritmul');
            ui.setSub(`Trecem pe ${ch.mode === 'audio' ? 'sunet' : 'puls vizual'}…`);
            if (ch.mode === 'audio' && !bot) { ui.setTitle('Pornește sunetul'); ui.setSub('Verifică să nu fie pe silențios.'); await ui.confirm('Am pornit sunetul'); }
            continue;
          }
          let latencyMs = 0;
          if (ch.mode === 'vibration') {
            const det = hasMotion ? detectVibration(motionSeries(motion.buf), beats) : null;
            latencyMs = (ch.probe && ch.probe.latency) ?? (det && det.latency) ?? 0;
            ch.vib = det;
          } else if (ch.mode === 'audio') latencyMs = 0; // deja inclusă în momentele întoarse de emit()
          p1 = { beats, latencyMs };
        }
        ui.hideAlt();

        // ---------- Faza 2: reproducere din memorie ----------
        for (let k = 0; k < plan.patterns.length; k++) {
          const pat = plan.patterns[k];
          const dur = pat.intervals.reduce((a, b) => a + b, 0);
          const rel = [0];
          for (const x of pat.intervals) rel.push(rel[rel.length - 1] + x);
          ui.setTitle(`Ascultă ritmul ${k + 1} din ${plan.patterns.length}`);
          ui.setSub(`Îl primești de două ori. Apoi îl repeți din memorie (${rel.length} atingeri).`);
          ui.setStep(2);
          ui.dots(rel.length, 0);
          await waitFor(700);
          const twice = rel.concat(rel.map((r) => r + dur + CONFIG.repro.gapBetweenPlays));
          const on = emit(ch, twice, ui);
          if (ch.mode === 'vibration') vibOnsets.push(...on);
          await waitFor(on[on.length - 1] - performance.now() + 350);
          ui.setTitle('Acum tu!');
          ui.setSub('Bate același ritm pe cerc.');
          ui.cue();
          pattern = k;
          phase = 2;
          const answerStart = performance.now();
          if (bot) botPhase2(k, answerStart);
          const mine = () => taps.filter((x) => x.phase === 2 && x.pattern === k);
          while (true) {
            if (cancelled) throw new Error('cancelled');
            const m = mine();
            const nowT = performance.now();
            if (m.length >= rel.length && nowT - m[m.length - 1].t > 400) break;
            if (!m.length && nowT - answerStart > CONFIG.repro.answerTimeoutMs) break;
            if (m.length && nowT - m[m.length - 1].t > CONFIG.repro.answerTailMs) break;
            await sleep(40);
          }
          phase = 0;
          await waitFor(350);
        }
        motion.stop();
        if (navigator.vibrate) navigator.vibrate(0);
        const rec = {
          v: 1, plan, mode: ch.mode, switched: ch.switchedFrom, bot, hasMotion: hasMotion || !!bot, device: desktop ? 'desktop' : 'phone',
          p1, vib: ch.vib || ch.probe || null, vibOnsets, audioLatencyMs: ch.audioLatencyMs || null,
          taps: taps.map((tp) => ({ ...tp, t: Math.round(tp.t * 10) / 10 })),
          motion: (bot ? botMotion : motion.buf).map((m) => ({ t: Math.round(m.t * 10) / 10, ax: +(+m.ax).toFixed(3), ay: +(+m.ay).toFixed(3), az: +(+m.az).toFixed(3), ra: m.ra == null ? null : +(+m.ra).toFixed(2), rb: m.rb == null ? null : +(+m.rb).toFixed(2), rg: m.rg == null ? null : +(+m.rg).toFixed(2) })),
        };
        return { rec };
      } catch (err) {
        if (err && err.message === 'cancelled') return { error: 'cancelled' };
        return { error: 'failed', message: `Testul cu ritm nu a putut rula pe ${opts.device === 'desktop' ? 'acest calculator' : 'acest telefon'}.` };
      } finally {
        motion.stop();
        cancelFns.forEach((f) => { try { f(); } catch { /* ignorat */ } });
      }

      // Boții: aceleași comportamente ca în simulate(), dar pe ritmul real, cu atingeri injectate.
      function botPhase1(beats) {
        const fake = synthTaps(plan, bot === 'injectedTaps' ? 'simhuman' : bot, rng, { beats, answerStart: plan.patterns.map(() => 0) }).filter((x) => x.phase === 1);
        fake.forEach((x) => injectAt(x.t, 1));
        addBotMotion(beats[0] - 500, beats[beats.length - 1] + 800, fake, ch.mode === 'vibration' ? beats : []);
      }
      function botPhase2(k, start) {
        const fake = synthTaps(plan, bot === 'injectedTaps' ? 'simhuman' : bot, rng, { beats: plan.sync.onsets, answerStart: plan.patterns.map(() => start) })
          .filter((x) => x.phase === 2 && x.pattern === k);
        fake.forEach((x) => injectAt(x.t, 2, k));
        addBotMotion(start - 600, fake[fake.length - 1].t + 800, fake, []);
      }
      function addBotMotion(t0, t1, fakeTaps, vib) {
        // perfect / reactive / noisy au „degetul” lor (șoc simulat), ca să pice DOAR la ritm;
        // injectedTaps nu are niciun șoc fizic.
        const physical = bot !== 'injectedTaps';
        botMotion.push(...synthMotion(t0, t1, fakeTaps.map((x) => ({ t: x.t })), vib, physical, rng));
      }
    })();
    return { promise, cancel };
  }

  // ============================================================
  //  Grafic: asincronia pe bătăi (perturbarea marcată) + proporțiile stimul vs. produs
  // ============================================================
  function drawChart(canvas, sum) {
    const A = sum && sum.analysis;
    if (!canvas || !A) return;
    const dpr = Math.min(2, root.devicePixelRatio || 1);
    const W = canvas.clientWidth || 320, H = canvas.clientHeight || 200;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const css = getComputedStyle(document.documentElement);
    const muted = css.getPropertyValue('--muted').trim() || '#888', accent = css.getPropertyValue('--accent').trim() || '#3d5afe';
    const human = css.getPropertyValue('--human').trim() || '#1f9d55', bot = css.getPropertyValue('--bot').trim() || '#d64545';
    g.font = '11px system-ui, sans-serif';
    const half = H * 0.42 - 6;
    // sus: asincronia
    const S = A.sync;
    if (S) {
      const vals = S.asyn.filter((a) => a != null);
      const lim = Math.max(120, ...vals.map((v) => Math.abs(v)));
      const x = (i) => 28 + (i / Math.max(1, S.asyn.length - 1)) * (W - 40);
      const y = (v) => 10 + half / 2 - (v / lim) * (half / 2 - 4);
      g.strokeStyle = muted; g.globalAlpha = 0.35; g.beginPath(); g.moveTo(28, y(0)); g.lineTo(W - 12, y(0)); g.stroke(); g.globalAlpha = 1;
      const pIdx = sum.perturbIdx;
      if (pIdx != null) { g.fillStyle = accent; g.globalAlpha = 0.12; g.fillRect(x(pIdx) - 6, 10, W - 12 - x(pIdx) + 6, half); g.globalAlpha = 1; }
      g.strokeStyle = accent; g.lineWidth = 2; g.beginPath();
      let started = false;
      S.asyn.forEach((a, i) => { if (a == null) { started = false; return; } if (!started) { g.moveTo(x(i), y(a)); started = true; } else g.lineTo(x(i), y(a)); });
      g.stroke();
      S.asyn.forEach((a, i) => { if (a != null) { g.fillStyle = accent; g.beginPath(); g.arc(x(i), y(a), 2.5, 0, Math.PI * 2); g.fill(); } });
      g.fillStyle = muted;
      g.fillText('asincronia (ms) · bătăile fazei 1', 28, 10);
      g.fillText('0', 12, y(0) + 4);
      if (pIdx != null) g.fillText('perturbare', x(pIdx) + 2, 10 + half - 3);
    }
    // jos: proporțiile
    const R = A.repro;
    const pats = (R.patterns || []).filter((p) => p.ok);
    const top = H * 0.42 + 18;
    const block = (H - top - 4) / Math.max(1, pats.length);
    const bh = Math.max(4, Math.min(12, (block - 18) / 2)), gap = block - 2 * bh;
    pats.forEach((p, k) => {
      const y0 = top + k * (bh * 2 + gap);
      const sumS = p.stim.reduce((a, b) => a + b, 0), sumP = p.prod.reduce((a, b) => a + b, 0);
      const draw = (arr, sumA, yy, col) => {
        let xx = 28;
        arr.forEach((v) => { const w = (v / sumA) * (W - 40); g.fillStyle = col; g.fillRect(xx + 1, yy, Math.max(1, w - 2), bh); xx += w; });
      };
      draw(p.stim, sumS, y0, muted);
      draw(p.prod, sumP, y0 + bh + 3, p.pull > 0.1 ? human : bot);
      g.fillStyle = muted;
      g.fillText(`ritm ${k + 1}: stimul / tu · tragere ${Math.round(p.pull * 100)}%`, 28, y0 - 4);
    });
  }

  // Scorul vine de la server (algoritmul nu e livrat browserului).
  const summarize = (rec) => root.CC.score('rhythm', rec);
  root.Ritm = { CONFIG, generate, summarize, simulate, prepare, run, drawChart, canVibrate, isIOS, BOTS: ['perfect', 'reactive', 'noisy', 'injectedTaps', 'simhuman'] };
})(typeof window !== 'undefined' ? window : globalThis);
