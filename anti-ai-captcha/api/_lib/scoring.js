'use strict';
/* ============================================================
   BIOSEAL · algoritmii de scor — rulează DOAR pe server.
   Browserul și telefonul capturează semnalele brute (cadre, sunet, atingeri, mișcare)
   și le trimit la /api/score; aici se calculează scorul, caracteristicile și pragurile.
   Codul nu e livrat clientului (nu e servit static: fișierele din api/_lib nu sunt publice).
   Folosit de api/score.js (Vercel) și de start.mjs (serverul local).
   Algoritmii sunt cei din shared.js / rhythm.js de dinainte de separare, neschimbați.
   ============================================================ */

// ---------- Aburire, ochi viu, comparația cu istoricul (din shared.js) ----------
const CC = (function () {
  // ---------- Utilitare ----------
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const ramp = (v, lo, hi) => clamp01((v - lo) / (hi - lo));
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const rms = (a) => (a.length ? Math.sqrt(avg(a.map((x) => x * x))) : 0);
  const median = (a) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const percentile = (a, p) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    const idx = Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))));
    return s[idx];
  };
  const cv = (a) => {
    const m = avg(a);
    if (!m) return 0;
    return Math.sqrt(avg(a.map((x) => (x - m) ** 2))) / Math.abs(m);
  };
  const movingAvg = (arr, win = 5) => {
    const half = win >> 1, out = [];
    for (let i = 0; i < arr.length; i++) {
      const a = Math.max(0, i - half), b = Math.min(arr.length, i + half + 1);
      let s = 0;
      for (let j = a; j < b; j++) s += arr[j];
      out.push(s / (b - a));
    }
    return out;
  };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  const fmt = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d);
  const feature = (name, value, score, note, w = 0) => ({ name, value, score: clamp01(score), note, w });

  const BREATH = {
    minExhaleMs: 2000,     // minimul cerut (poate fi personalizat pe cont, vezi app.js)
    maxExhaleMs: 9000,     // oprim faza de suflare după atât, oricum
    endQuietMs: 350,       // liniște în microfon (sau revenire optică) după care expirația s-a terminat
    opticRise: 0.06,       // fără microfon: +6% claritate susținută = s-a oprit suflul
    noExhaleMs: 6000,      // dacă nu începe nimic în 6 s după semnal, mergem mai departe
    maxEvapMs: 9000,       // cât urmărim evaporarea, cel mult
    fingerBright: 0.82,    // luminozitate în abur sub atât (față de calibrare) = lentilă acoperită
    minAudioExhaleMs: 600,
    scoreExhaleFrac: 0.5,  // date reale: expirațiile măsurate offline sunt ~0,6–2,8 s chiar când omul suflă corect
 // sub atât, suflul din microfon e ignorat și măsurăm optic
  };
  const audioThreshold = (floor) => Math.max(2.5 * floor, floor + 0.003);

  // Detectează expirația din date (offline): microfon dacă există, altfel optic.
  // Camerele de telefon trimit uneori cadre „goale” (claritate ~0) sau dublate: le eliminăm cu o
  // mediană glisantă pe 5 cadre înainte de netezire, ca să nu pară abur sau o reacție instantă.
  function despike(arr, k = 2) {
    const out = new Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      const w = arr.slice(Math.max(0, i - k), Math.min(arr.length, i + k + 1)).sort((x, y) => x - y);
      out[i] = w[w.length >> 1];
    }
    return out;
  }
  const smoothSeries = (arr) => movingAvg(despike(arr), 3);

  // bSm/B0 (opțional): cât timp lentila e acoperită (gura lipită de telefon, imagine întunecată), expirația continuă;
  // zgomotul clarității din acea fază nu înseamnă că suflul s-a oprit.
  function detectExhale(breath, sSm, S0, bSm, B0) {
    const frames = breath.frames || [];
    const promptAt = breath.promptAt ?? 2500;
    const au = breath.audio || [];
    let micEx = null;
    if (au.length >= 10) {
      const pre = au.filter((b) => b.t < promptAt).map((b) => b.rms);
      const floor = Math.max(1e-5, pre.length ? median(pre) : 1e-5);
      const thr = audioThreshold(floor);
      const active = au.filter((b) => b.t >= promptAt - 300 && b.rms > thr && (b.hf ?? 0.3) < 0.65);
      if (active.length >= 3) {
        let start = active[0].t, end = active[0].t;
        for (let i = 1; i < active.length; i++) {
          if (active[i].t - end > BREATH.endQuietMs) break;
          end = active[i].t;
        }
        if (end - start >= BREATH.minAudioExhaleMs) micEx = { startT: start, endT: end, durMs: end - start, source: 'microfon' };
      }
    }
    // Optic: începe când claritatea scade sub 92%, se termină când revenirea devine susținută.
    let start = null, sMinSoFar = Infinity, riseFrom = null, optEx = null;
    for (let i = 0; i < frames.length; i++) {
      const t = frames[i].t;
      if (t < promptAt) continue;
      if (start == null) { if (sSm[i] < 0.92 * S0) start = t; else continue; }
      if (sSm[i] < sMinSoFar) { sMinSoFar = sSm[i]; riseFrom = null; continue; }
      if (bSm && B0 && bSm[i] < BREATH.fingerBright * B0) { riseFrom = null; continue; }
      if (sSm[i] > sMinSoFar * (1 + BREATH.opticRise)) {
        if (riseFrom == null) riseFrom = t;
        if (t - riseFrom >= 300) { optEx = { startT: start, endT: riseFrom, durMs: riseFrom - start, source: 'cameră' }; break; }
      } else riseFrom = null;
    }
    if (!optEx && start != null) optEx = { startT: start, endT: frames[frames.length - 1].t, durMs: frames[frames.length - 1].t - start, source: 'cameră' };
    // Pe telefoane microfonul de jos pierde uneori o parte din suflul cald către camera frontală: păstrăm durata mai mare.
    if (micEx && optEx) return optEx.durMs > micEx.durMs ? optEx : micEx;
    return micEx || optEx;
  }

  // Ajustează curba de evaporare s(t) = S0 − (S0 − sMin)·e^(−(t−t₀)/τ) prin regresie pe ln(deficit).
  function fitRecovery(frames, sSm, tStart, S0) {
    let i0 = frames.findIndex((fr) => fr.t >= tStart);
    if (i0 < 0) return null;
    const sStart = Math.min(...sSm.slice(i0, i0 + 4));
    const deficit0 = S0 - sStart;
    if (deficit0 <= 0.05 * S0) return null;
    const xs = [], ys = [];
    for (let i = i0; i < frames.length; i++) {
      const y = (S0 - sSm[i]) / deficit0;
      if (y <= 0.06) break;      // aproape revenit: zgomotul domină
      if (y > 1.05) continue;
      xs.push((frames[i].t - frames[i0].t) / 1000);
      ys.push(Math.log(Math.min(1, y)));
    }
    if (xs.length < 6) return { tau: xs.length ? Math.max(0.05, xs[xs.length - 1] / 3) : 0.05, r2: 0, n: xs.length };
    const n = xs.length, mx = avg(xs), my = avg(ys);
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
    const slope = sxx > 0 ? sxy / sxx : 0;
    const r2 = sxx > 0 && syy > 0 ? (sxy * sxy) / (sxx * syy) : 0;
    const tau = slope < 0 ? -1 / slope : 99;
    return { tau, r2, n };
  }
  // Fizic: mai mult abur depus (expirație mai lungă) ⇒ evaporare puțin mai lentă.
  const expectedTau = (exhaleS, laptopLike) => (laptopLike ? 0.55 : 0.9) + 0.22 * Math.min(8, exhaleS || 0);

  // ---------- Condiții ambientale (temperatură + umiditate) ----------
  // Browserul nu are senzor de temperatură, așa că folosim vremea de afară (Open-Meteo, după locația
  // aproximativă) și dacă testul se face în interior sau afară. Iarna, aerul din interior e încălzit,
  // deci mai uscat: umiditatea din cameră se calculează din vaporii de apă din aerul de afară.
  const pSat = (T) => 0.6108 * Math.exp((17.27 * T) / (T + 237.3)); // kPa (formula Magnus)
  const AMBIENT = { indoorT: 21, defaultRH: 0.45, cacheMs: 30 * 60e3, key: 'cc_weather' };
  const DEFAULT_ENV = { place: 'in', tAir: AMBIENT.indoorT, rh: AMBIENT.defaultRH, source: 'implicit' };

  // Factorii fizici: temperatura lentilei, viteza relativă de evaporare (τ ×), ușurința condensului.
  function ambientFactors(env, laptopLike) {
    const e = env || DEFAULT_ENV;
    const k = laptopLike ? 0.25 : 0.35;                   // telefonul ținut în mână se încălzește mai mult
    const tLens = e.tAir + k * (31 - e.tAir);
    const drive = Math.max(0.05, pSat(tLens) - e.rh * pSat(e.tAir));
    const refLens = AMBIENT.indoorT + k * (31 - AMBIENT.indoorT);
    const refDrive = pSat(refLens) - AMBIENT.defaultRH * pSat(AMBIENT.indoorT);
    const tauMult = Math.max(0.6, Math.min(3, refDrive / drive));  // >1 = evaporare mai lentă (frig/umed)
    const plume = e.place === 'out' && e.tAir < 8;          // respirația face nor vizibil în aer
    // Pragul de abur (S/S₀ sub care considerăm că lentila s-a aburit). Calibrat pentru camere reale:
    // webcam-ul laptopului e cald și are focalizare automată, deci aburul scade claritatea mai puțin.
    const fogLimit = (laptopLike ? 0.88 : 0.84) + (tLens > 30 ? 0.04 : 0);
    return { tLens, tauMult, plume, fogLimit };
  }

  async function fetchWeather() {
    try {
      const c = JSON.parse(localStorage.getItem(AMBIENT.key) || 'null');
      if (c && Date.now() - c.at < AMBIENT.cacheMs) return c;
    } catch { /* fără cache */ }
    if (!navigator.geolocation) return null;
    const pos = await new Promise((res) => navigator.geolocation.getCurrentPosition(res, () => res(null),
      { timeout: 7000, maximumAge: AMBIENT.cacheMs, enableHighAccuracy: false }));
    if (!pos) return null;
    // Coordonate rotunjite la ~10 km: suficient pentru vreme, fără a trimite locația exactă.
    const lat = pos.coords.latitude.toFixed(1), lon = pos.coords.longitude.toFixed(1);
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m`,
        { signal: AbortSignal.timeout(6000) });
      const j = await r.json();
      const w = { at: Date.now(), tOut: j.current.temperature_2m, rhOut: j.current.relative_humidity_2m / 100 };
      try { localStorage.setItem(AMBIENT.key, JSON.stringify(w)); } catch { /* ignorat */ }
      return w;
    } catch { return null; }
  }
  // place: 'in' | 'out'. Întoarce { place, tAir, rh, tOut?, rhOut?, source }.
  function envFrom(place, w) {
    if (!w) return { ...DEFAULT_ENV, place, tAir: place === 'out' ? 10 : AMBIENT.indoorT };
    if (place === 'out') return { place, tAir: w.tOut, rh: w.rhOut, tOut: w.tOut, rhOut: w.rhOut, source: 'meteo' };
    const vapor = w.rhOut * pSat(w.tOut);                    // vaporii din aerul de afară ajung și înăuntru
    const rhIn = Math.max(0.2, Math.min(0.7, vapor / pSat(AMBIENT.indoorT)));
    return { place, tAir: AMBIENT.indoorT, rh: rhIn, tOut: w.tOut, rhOut: w.rhOut, source: 'meteo' };
  }
  async function getAmbient(place = 'in') { return envFrom(place, await fetchWeather()); }
  function describeEnv(env, laptopLike) {
    const e = env || DEFAULT_ENV, a = ambientFactors(e, laptopLike);
    const where = e.place === 'out' ? 'afară' : 'în interior';
    const src = e.source === 'meteo'
      ? (e.place === 'out' ? 'vremea locală' : `estimat din vremea de afară (${fmt(e.tOut, 0)} °C, ${Math.round(e.rhOut * 100)}%)`)
      : e.source === 'laptop' ? 'primite de la laptop' : 'valori implicite';
    return { text: `${fmt(e.tAir, 0)} °C · ${Math.round(e.rh * 100)}% umiditate (${where}, ${src})`, factors: a };
  }
  function nonceDelayMs(nonce) {
    const s = String(nonce || '');
    if (!s) return Math.round(rnd(600, 1900));
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return 600 + (h % 1301);
  }

  function analyzeBreath(breath) {
    if (!breath || breath.skipped) return [];
    const frames = breath.frames || [];
    const calEnd = breath.calEnd ?? 1500;
    const promptAt = breath.promptAt ?? (calEnd + 1000);
    if (frames.length < 25) {
      return [
        feature('Condens la semnal (claritate)', `${frames.length} cadre`, 0.25, 'Prea puține cadre de la cameră.', 0.08),
        feature('Stabilitatea luminozității', 'insuficient', 0.25, 'Date insuficiente.', 0.05),
        feature('Curba de evaporare', 'insuficient', 0.25, 'Date insuficiente.', 0.06),
      ];
    }

    const sSm = smoothSeries(frames.map((fr) => fr.s));
    const bSm = smoothSeries(frames.map((fr) => fr.b));
    const scSm = smoothSeries(frames.map((fr) => fr.sc ?? fr.s));
    const seSm = smoothSeries(frames.map((fr) => fr.se ?? fr.s));

    const calIdx = [];
    for (let i = 0; i < frames.length; i++) if (frames[i].t <= calEnd) calIdx.push(i);
    if (calIdx.length < 5) for (let i = 0; i < Math.min(15, frames.length); i++) calIdx.push(i);

    const S0 = median(calIdx.map((i) => sSm[i]));
    const B0 = median(calIdx.map((i) => bSm[i]));
    const Sc0 = Math.max(0.5, median(calIdx.map((i) => scSm[i])));
    const Se0 = Math.max(0.5, median(calIdx.map((i) => seSm[i])));
    const red0 = Math.max(0.2, median(calIdx.map((i) => frames[i].red ?? 0.5)));

    if (S0 < 0.8 || B0 < 15) {
      return [
        feature('Condens la semnal (claritate)', 'lumină slabă', 0.25, 'Imagine prea întunecată sau fără textură la calibrare.', 0.08),
        feature('Stabilitatea luminozității', `B₀ ${fmt(B0, 0)}`, 0.25, 'Cameră acoperită sau întuneric complet.', 0.05),
        feature('Curba de evaporare', 'lipsă', 0.25, 'Calibrarea nu a putut stabili un reper.', 0.06),
      ];
    }

    const f = [];

    // 1. Condens sincronizat cu semnalul
    let preMin = S0;
    const preWin = [];
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].t > calEnd && frames[i].t < promptAt + 120 && sSm[i] < preMin) preMin = sSm[i];
      if (frames[i].t >= Math.max(calEnd, promptAt - 350) && frames[i].t <= promptAt) preWin.push(sSm[i]);
    }
    const sPre = preWin.length ? median(preWin) : S0;
    const onsetThr = Math.min(0.92 * S0, 0.88 * sPre);
    let onsetIdx = -1, minIdx = -1, sMin = S0;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].t < promptAt) continue;
      if (onsetIdx < 0 && sSm[i] < onsetThr) onsetIdx = i;
      if (frames[i].t <= promptAt + BREATH.maxExhaleMs + 1000 && sSm[i] < sMin) { sMin = sSm[i]; minIdx = i; }
    }
    const rS = sMin / S0;
    // Claritatea exact la semnal: dacă era deja sub 92%, „reacția” nu se poate cronometra.
    const atPrompt = frames.findIndex((fr) => fr.t >= promptAt);
    const clearAtPrompt = atPrompt < 0 || sSm[atPrompt] >= 0.92 * S0;
    const amb = ambientFactors(breath.env, !!breath.laptop);
    const fogLimit = amb.fogLimit;
    const tOnset = onsetIdx >= 0 ? frames[onsetIdx].t : null;
    const tMin = minIdx >= 0 ? frames[minIdx].t : promptAt + 1000;
    const strongPostDrop = sPre >= 0.32 * S0 && sMin <= 0.55 * sPre && rS <= fogLimit;
    let dropScore, dropNote;
    // Telefon adus la gură înainte de semnal: claritatea era deja jos, deci momentul suflului nu se vede.
    // Dovada fizică rămâne curba de revenire (abur care se evaporă lent), verificată mai jos.
    const earlyBlind = preMin < 0.65 * S0 && !strongPostDrop;
    if (preMin < 0.65 * S0) {
      if (strongPostDrop) {
        dropScore = 0.85;
        dropNote = 'Telefon apropiat devreme de gură (defocalizare), urmat de aburire puternică după semnal.';
      } else {
        dropScore = 0.45;
        dropNote = 'Claritatea scăzuse deja înainte de semnal (telefon apropiat prea devreme), deci sincronizarea nu poate fi verificată.';
      }
    } else if (tOnset != null && tOnset - promptAt < 120 && clearAtPrompt) {
      dropScore = 0.05;
      dropNote = 'Reacție prea rapidă (< 120 ms) după semnal.';
    } else if (!clearAtPrompt && rS <= fogLimit) {
      dropScore = strongPostDrop ? 0.85 : 0.5;
      dropNote = strongPostDrop
        ? 'Telefon apropiat ușor devreme de gură, urmat de condens clar după semnal.'
        : 'Imaginea începuse deja să se încețoșeze la semnal (telefon apropiat devreme); condensul a urmat.';
    } else if (rS > fogLimit) {
      dropScore = 0.10;
      dropNote = 'Lentila nu s-a aburit suficient. Suflă aer cald cu gura deschisă („haaa”) aproape de cameră.';
    } else {
      dropScore = 1 - ramp(rS, fogLimit - 0.30, fogLimit) * 0.85;
      dropNote = 'Claritatea a scăzut brusc după semnal, tipic condensului de micro-picături.';
    }
    f.push(feature('Condens la semnal (claritate)', `−${Math.round((1 - rS) * 100)}% claritate`, dropScore, dropNote, 0.08));

    // 2. Stabilitatea luminozității (distinge aburul difuz de acoperirea lentilei)
    const fogThr = sMin + 0.5 * (S0 - sMin);   // faza de abur, relativ la cât de mult s-a aburit efectiv
    const fogIdx = [];
    let milkyCount = 0;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].t >= promptAt && sSm[i] <= fogThr) {
        fogIdx.push(i);
        if (sSm[i] <= fogThr && bSm[i] > 0.52 * B0) milkyCount++;
      }
    }
    if (!fogIdx.length || rS > fogLimit) {
      f.push(feature('Stabilitatea luminozității', 'fără abur', 0.25, 'Nu s-a detectat o fază clară de neclaritate.', 0.05));
    } else {
      const bFogRatio = median(fogIdx.map((i) => bSm[i])) / B0;
      const bMinRatio = Math.min(...fogIdx.map((i) => bSm[i])) / B0;
      const redSpike = median(fogIdx.map((i) => frames[i].red ?? red0)) / red0;
      const hasMilky = milkyCount >= 5;
      let bScore, bNote;
      // Aburul împrăștie lumina (imaginea rămâne la fel de luminoasă sau crește: la oameni 95–127%),
      // un deget sau un obiect o blochează (≈ 76% în datele colectate).
      if (bFogRatio < BREATH.fingerBright || (bMinRatio < 0.28 && !hasMilky) || (redSpike > 1.35 && bFogRatio < 0.65)) {
        bScore = 0.05;
        bNote = 'Luminozitatea s-a prăbușit sau imaginea a devenit roșiatică — lentila a fost acoperită, nu aburită.';
        if (f[0] && f[0].score > 0.15) {
          f[0].score = 0.10;
          f[0].note = 'Scăderea clarității a fost cauzată de acoperirea lentilei, nu de condens.';
        }
      } else {
        bScore = clamp01(0.3 + 0.7 * ramp(bFogRatio, BREATH.fingerBright, 0.92));
        bNote = 'Imaginea a rămas luminoasă și lăptoasă în timpul neclarității (condens difuz).';
      }
      f.push(feature('Stabilitatea luminozității', `${Math.round(bFogRatio * 100)}% din B₀`, bScore, bNote, 0.05));
    }

    // 3. Durata expirației (măsurată automat, cu minim)
    const minEx = BREATH.scoreExhaleFrac * (breath.minExhaleMs ?? BREATH.minExhaleMs); // la scor: jumătate din minimul cerut live (măsurarea offline subestimează)
    const ex = detectExhale(breath, sSm, S0, bSm, B0);
    if (!ex || rS > fogLimit) {
      f.push(feature('Durata expirației', 'nedetectată', 0.2, 'Nu s-a detectat o expirație continuă pe cameră.', 0.05));
    } else {
      const exS = ex.durMs / 1000;
      let exScore, exNote;
      if (earlyBlind && ex.durMs < minEx) {
        exScore = 0.5;
        exNote = `Telefonul era deja lângă gură la semnal, deci expirația nu se poate măsura optic (${fmt(exS, 1)} s văzute); nu contează împotrivă.`;
      } else if (ex.durMs >= minEx) {
        exScore = exS > 8.5 ? 0.8 : 1;
        exNote = `Expirație continuă de ${fmt(exS, 1)} s (minim ${fmt(minEx / 1000, 1)} s), măsurată din ${ex.source}.`;
      } else {
        exScore = 0.25 + 0.6 * ramp(ex.durMs, 0.4 * minEx, minEx);
        exNote = `Expirație prea scurtă: ${fmt(exS, 1)} s din minimul de ${fmt(minEx / 1000, 1)} s.`;
      }
      f.push(feature('Durata expirației', `${fmt(exS, 1)} s`, exScore, exNote, 0.05));
    }

    // 4. Curba de revenire (evaporare exponențială ajustată, după ce se termină expirația)
    const drop = S0 - sMin;
    if (drop < (1 - fogLimit) * S0 || minIdx < 0) {
      f.push(feature('Curba de revenire', 'fără condens', 0.15, 'Nu există o scădere suficientă pentru a analiza evaporarea.', 0.07));
    } else {
      // Afară, la frig, norul de respirație din aer dispare în ~0,3 s: îl sărim, ca să rămână doar lentila.
      const tStart = Math.max(tMin, ex ? ex.endT : tMin) + (amb.plume ? 350 : 0);
      const fit = fitRecovery(frames, sSm, tStart, S0);
      let maxJump = 0;
      const radialDiffs = [];
      const i0 = frames.findIndex((fr) => fr.t >= tStart);
      for (let i = Math.max(0, i0); i < frames.length; i++) {
        const si = sSm[i];
        if (si >= sMin + 0.25 * drop && si <= sMin + 0.75 * drop) radialDiffs.push((seSm[i] / Se0) - (scSm[i] / Sc0));
        for (let j = i + 1; j < frames.length; j++) {
          if (frames[j].t - frames[i].t > 130) break;
          maxJump = Math.max(maxJump, (sSm[j] - si) / drop);
        }
      }
      const lastRec = (sSm[sSm.length - 1] - sMin) / drop;
      const laptopLike = !!breath.laptop;
      let evScore, evVal, evNote;
      if (!fit || fit.n < 6) {
        evScore = lastRec < 0.4 ? 0.35 : 0.5;
        evVal = lastRec < 0.4 ? `revenire ${Math.round(lastRec * 100)}%` : 'prea puține puncte';
        evNote = lastRec < 0.4 ? 'Imaginea nu s-a limpezit în timp util.' : 'Revenirea a fost prea scurtă pentru a ajusta curba.';
      } else if (fit.tau < 0.28 || maxJump > 0.72) {
        evScore = 0.05;
        evVal = `τ = ${fmt(fit.tau, 2)} s (brusc)`;
        evNote = 'Revenire bruscă: un obiect a fost îndepărtat din fața lentilei, nu s-a evaporat condens.';
      } else {
        // Calitatea formei exponențiale (R²) + plauzibilitatea lui τ + consecvența cu durata expirației
        // Revenire lentă și continuă (medii pe 300 ms care urcă aproape mereu): forma evaporării, chiar dacă
        // începutul e zgomotos (mâna se mișcă) și R² iese mic.
        const bins = [];
        for (let t = tStart; t < frames[frames.length - 1].t; t += 300) {
          const w = []; for (let i = 0; i < frames.length; i++) if (frames[i].t >= t && frames[i].t < t + 300) w.push(sSm[i]);
          if (w.length) bins.push(median(w));
        }
        let up = 0; for (let i = 1; i < bins.length; i++) if (bins[i] >= bins[i - 1] - 0.01 * S0) up++;
        const mono = bins.length >= 8 ? up / (bins.length - 1) : 0;
        const slowRise = fit.tau >= 1.5 && mono >= 0.8;
        const shape = Math.max(ramp(fit.r2, 0.25, 0.75), slowRise ? ramp(mono, 0.8, 0.95) : 0);   // curbele reale au zgomot: pe telefoane R² ~0,4–0,9
        const slowClean = fit.r2 >= 0.75 && fit.tau >= 0.35;
        const tauOk = slowClean ? (fit.tau <= 22 ? 1 : 0.8) : (fit.tau <= 9 * Math.max(1, amb.tauMult) ? 1 : 0.75);
        // τ așteptat ține cont de durata expirației ȘI de temperatura/umiditatea aerului
        const expT = expectedTau(ex ? ex.durMs / 1000 : 2, laptopLike) * amb.tauMult;
        const ratio = fit.tau / expT;
        const consist = earlyBlind ? 1 : slowClean
          ? (ratio >= 0.25 && ratio <= 8 ? 1 : ratio >= 0.18 && ratio <= 12 ? 0.85 : 0.70)
          : (ratio >= 0.3 && ratio <= 4 ? 1 : ratio >= 0.2 && ratio <= 6 ? 0.85 : 0.65);
        const radial = radialDiffs.length >= 3 && median(radialDiffs) > 0.02;
        evScore = clamp01((0.35 + 0.6 * shape) * tauOk * consist + (radial ? 0.05 : 0));
        evVal = `τ = ${fmt(fit.tau, 1)} s · R² ${fmt(fit.r2, 2)}`;
        evNote = fit.r2 < 0.40
          ? 'Revenirea nu urmează o evaporare exponențială (formă neregulată).'
          : consist < 1
            ? `Evaporare exponențială, dar τ nu se potrivește cu durata expirației (așteptat ~${fmt(expT, 1)} s).`
            : radial
              ? 'Evaporare exponențială continuă; marginile s-au limpezit înaintea centrului.'
              : 'Evaporare exponențială continuă, consecventă cu durata expirației.';
      }
      f.push(feature('Curba de revenire', evVal, evScore, evNote, 0.07));
      // Telefon apropiat devreme: dacă lentila s-a limpezit lent, ca un abur care se evaporă, condensul e dovedit
      // (o defocalizare sau un deget revin brusc), chiar dacă momentul suflului nu se poate cronometra.
      if (earlyBlind && f[0].score === 0.45 && evScore >= 0.7) {
        f[0].score = 0.75;
        f[0].note = 'Telefon apropiat de gură înainte de semnal; lentila s-a limpezit apoi lent, ca un abur care se evaporă — condens real, deși momentul suflului nu se poate cronometra.';
      }
    }

    // 4. Sincronizare audio → optic (turbulența aerului în microfon)
    const au = breath.audio;
    if (!au || au.length < 10) {
      f.push(feature('Sincronizare audio → optic', 'fără microfon', 0.5, 'Microfon indisponibil la aburire; validat optic.', 0));
    } else if (tOnset == null && earlyBlind && rS <= fogLimit) {
      f.push(feature('Sincronizare audio → optic', 'nu se poate măsura', 0.5, 'Telefonul era deja lângă gură la semnal, deci momentul aburirii nu se vede pe cameră.', 0));
    } else if (tOnset == null || rS > fogLimit) {
      f.push(feature('Sincronizare audio → optic', 'lipsă abur', 0.25, 'Nu s-a produs scăderea clarității.', 0.03));
    } else {
      const preAu = au.filter((b) => b.t < promptAt).map((b) => b.rms);
      const floor = Math.max(1e-5, preAu.length ? median(preAu) : 1e-5);
      const winAu = au.filter((b) => b.t >= tOnset - 450 && b.t <= tOnset + 250 && b.rms > 2.0 * floor && (b.hf ?? 0.3) < 0.65);
      if (winAu.length) {
        let pk = winAu[0];
        for (const b of winAu) if (b.rms > pk.rms) pk = b;
        const leadMs = Math.round(tOnset - pk.t);
        f.push(feature('Sincronizare audio → optic', `${leadMs >= 0 ? '−' + leadMs : '+' + Math.abs(leadMs)} ms`, 1.0,
          'Turbulența aerului cald în microfon precede scăderea clarității pe cameră.', 0.03));
      } else if (floor > 0.03) {
        f.push(feature('Sincronizare audio → optic', 'zgomot ambiental', 0.65,
          'Zgomot ambiental ridicat în sală; validat pe baza semnăturii optice.', 0.03));
      } else {
        f.push(feature('Sincronizare audio → optic', 'fără suflu', 0.45,
          'Nu s-a auzit turbulența aerului în microfon la momentul aburirii.', 0.03));
      }
    }

    const envInfo = describeEnv(breath.env, !!breath.laptop);
    f.push(feature('Condiții ambientale', envInfo.text, 1,
      `Evaporare așteptată ×${fmt(amb.tauMult, 1)} față de o cameră obișnuită (lentilă ~${fmt(amb.tLens, 0)} °C)`
      + (amb.plume ? '; afară la frig respirația face nor în aer, ignorat la analiza curbei.' : '.'), 0));
    return f;
  }

  function summarizeBreath(breath) {
    const features = analyzeBreath(breath);
    let wsum = 0, ssum = 0;
    for (const ft of features) if (ft.w > 0) { wsum += ft.w; ssum += ft.score * ft.w; }
    const score = wsum > 0 ? ssum / wsum : 0;
    const frames = (breath && breath.frames) || [];
    const calEnd = (breath && breath.calEnd) ?? 1500;
    const promptAt = (breath && breath.promptAt) ?? (calEnd + 1000);
    if (frames.length < 10) return { features, score, tel: null, S0: 0, B0: 0 };

    const sSm = smoothSeries(frames.map((fr) => fr.s));
    const bSm = smoothSeries(frames.map((fr) => fr.b));
    const calIdx = [];
    for (let i = 0; i < frames.length; i++) if (frames[i].t <= calEnd) calIdx.push(i);
    if (calIdx.length < 5) for (let i = 0; i < Math.min(15, frames.length); i++) calIdx.push(i);
    const S0 = Math.max(0.1, median(calIdx.map((i) => sSm[i])));
    const B0 = Math.max(1, median(calIdx.map((i) => bSm[i])));

    let minIdx = -1, sMin = S0;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].t >= promptAt && frames[i].t <= promptAt + BREATH.maxExhaleMs + 1000 && sSm[i] < sMin) { sMin = sSm[i]; minIdx = i; }
    }
    const dropPct = Math.max(0, Math.min(100, Math.round((1 - sMin / S0) * 100)));
    const fogLim = ambientFactors(breath.env, !!breath.laptop).fogLimit;
    const fogThr = sMin + 0.5 * (S0 - sMin);
    const fogB = [];
    for (let i = 0; i < frames.length; i++) if (frames[i].t >= promptAt && sSm[i] <= fogThr) fogB.push(bSm[i]);
    const brightPct = Math.round((fogB.length ? median(fogB) : B0) / B0 * 100);
    const drop = S0 - sMin;
    let evapS = 0;
    if (minIdx >= 0 && drop >= (1 - fogLim) * S0) {
      let t75 = null;
      for (let i = minIdx; i < frames.length; i++) {
        if (sSm[i] >= sMin + 0.75 * drop) { t75 = frames[i].t; break; }
      }
      evapS = +((((t75 != null ? t75 : frames[frames.length - 1].t) - frames[minIdx].t) / 1000).toFixed(1));
    }
    const audioFt = features.find((x) => x.name.includes('audio'));
    const brightFt = features.find((x) => x.name.includes('luminozității'));
    const evapFt = features.find((x) => x.name.includes('revenire'));
    const ex = detectExhale(breath, sSm, S0, bSm, B0);
    const minEx = BREATH.scoreExhaleFrac * (breath.minExhaleMs ?? BREATH.minExhaleMs); // la scor: jumătate din minimul cerut live (măsurarea offline subestimează)
    const fit = minIdx >= 0 && drop >= (1 - fogLim) * S0 ? fitRecovery(frames, sSm, Math.max(frames[minIdx].t, ex ? ex.endT : 0), S0) : null;
    const tel = {
      dropPct,
      brightPct,
      evapS,
      tauS: fit && fit.n >= 6 ? +Math.min(6, fit.tau).toFixed(1) : 0,
      r2: fit ? +fit.r2.toFixed(2) : 0,
      exhaleS: ex ? +(ex.durMs / 1000).toFixed(1) : 0,
      shortExhale: !ex || ex.durMs < minEx,
      audioSync: !!(audioFt && audioFt.score >= 0.9),
      anomaly: !!((brightFt && brightFt.score <= 0.15) || (evapFt && evapFt.score <= 0.15)),
    };
    // Expirația sub minim scade scorul (penalizare ușoară), fără să-l blocheze sub prag.
    const capped = ex && tel.shortExhale ? score * 0.85 : score;
    const diag = {
      cadre: frames.length, esantioaneAudio: (breath.audio || []).length, claritate0: +S0.toFixed(2), luminozitate0: Math.round(B0),
      claritateMinRaport: +(sMin / S0).toFixed(3), pragAbur: fogLim, scadereClaritatePct: dropPct, luminozitateInAburPct: brightPct,
      expiratieMs: ex ? Math.round(ex.durMs) : 0, expiratieSursa: ex ? ex.source : 'nedetectată', minimExpiratieMs: minEx,
      tauS: fit ? +fit.tau.toFixed(2) : null, r2: fit ? +fit.r2.toFixed(2) : null, laptop: !!breath.laptop,
    };
    // Lentila acoperită (buze sau deget: imagine întunecată), iar după îndepărtare imaginea e clară în cel mult 1 s:
    // nu s-a depus abur, deci nu avem ce măsura. Date reale (6 dec.): oameni care au lipit telefonul de gură primeau
    // „sintetic”. Cerem reluarea cu sfaturi, fără verdict; scorul rămâne mic (simulările îl folosesc ca atare).
    if (brightFt && brightFt.score <= 0.15) {
      let lastCovered = -1;
      for (let i = 0; i < frames.length; i++) if (frames[i].t >= promptAt && bSm[i] < BREATH.fingerBright * B0) lastCovered = i;
      if (lastCovered >= 0) {
        const tCheck = frames[lastCovered].t + 1000;
        const after = frames.findIndex((fr) => fr.t >= tCheck);
        if (after >= 0 && sSm[after] >= 0.85 * S0) {
          diag.lentilaAcoperita = true;
          return {
            features, score: capped, tel, S0, B0, diag, conditions: true,
            message: 'Lentila a fost acoperită (telefon lipit de gură sau un deget), iar imaginea s-a limpezit imediat ce ai îndepărtat telefonul: nu s-a depus abur pe care să-l putem măsura. Ține telefonul la 3–5 cm de gură, fără să atingi lentila, și expiră aer cald cu gura deschisă („haaa”, ca pe ochelari) 2–3 secunde, apoi ține-l nemișcat cât se limpezește.',
          };
        }
      }
    }
    return { features, score: capped, tel, S0, B0, diag };
  }

  function framesFromTel(tel) {
    if (!tel) return null;
    const S0 = 18, B0 = 135, calEnd = 1500, promptAt = 2400;
    const tOnset = promptAt + 600, tMin = tOnset + 450;
    const sMin = S0 * (1 - Math.min(0.92, (tel.dropPct || 0) / 100));
    const bFog = B0 * Math.max(0.12, Math.min(1.15, (tel.brightPct || 100) / 100));
    const tau = Math.max(0.15, (tel.evapS || 0.2) / 1.4) * 1000;
    const tEnd = Math.max(6800, tMin + tau * 2.4 + 400);
    const frames = [];
    for (let t = 0; t <= tEnd; t += 40) {
      let s = S0, b = B0;
      if (t >= tOnset && t <= tMin) {
        const u = (t - tOnset) / (tMin - tOnset);
        s = S0 - (S0 - sMin) * u;
        b = B0 - (B0 - bFog) * u;
      } else if (t > tMin) {
        const dt = t - tMin;
        const rec = tel.anomaly && tel.evapS < 0.4 ? (dt > 120 ? 1 : 0) : (1 - Math.exp(-dt / tau));
        s = sMin + (S0 - sMin) * rec;
        b = bFog + (B0 - bFog) * rec;
      }
      frames.push({ t, s, b });
    }
    return { frames, calEnd, promptAt, S0, B0 };
  }


  // Ecranul dă un flash luminos la un moment aleatoriu (din nonce), apoi se întunecă.
  // O pupilă vie se contractă la lumină și se dilată la întuneric, cu o latență fiziologică —
  // și continuă să se contracte DUPĂ ce luminozitatea imaginii s-a stabilizat. O poză sau un
  // ecran în fața camerei urmează doar luminozitatea globală, fără acea schimbare suplimentară.
  const PUPIL = { calMs: 1500, flashMs: 1400, darkMs: 1400, postPlateauMs: 800 };

  // Găsește pupila ca pata întunecată COMPACTĂ din centrul imaginii și îi măsoară suprafața.
  // (Fracția globală de pixeli întunecați amesteca pupila cu genele, sprâncenele și umbrele.)
  // Pragul e relativ la mediana regiunii, deci nu depinde de expunerea camerei.
  function pupilMetrics(img, W, H) {
    const x0 = (W * 0.25) | 0, x1 = (W * 0.75) | 0, y0 = (H * 0.25) | 0, y1 = (H * 0.75) | 0;
    const rw = x1 - x0, rh = y1 - y0, n = rw * rh;
    const L = new Float32Array(n);
    let sum = 0;
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const p = ((y + y0) * W + (x + x0)) * 4;
        const v = 0.299 * img[p] + 0.587 * img[p + 1] + 0.114 * img[p + 2];
        L[y * rw + x] = v; sum += v;
      }
    }
    // Sămânța: minimul pe blocuri 3×3 (favorizează o pată compactă, nu o linie subțire de gene).
    let seed = -1, seedV = Infinity;
    for (let y = 1; y < rh - 1; y += 2) {
      for (let x = 1; x < rw - 1; x += 2) {
        let v = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v += L[(y + dy) * rw + x + dx];
        if (v < seedV) { seedV = v; seed = y * rw + x; }
      }
    }
    const sorted = Array.from(L).sort((p, q) => p - q);
    const med = sorted[n >> 1], minL = seedV / 9;
    const thr = minL + 0.35 * Math.max(4, med - minL);
    // Umplere 4-conexă de la sămânță peste pixelii sub prag (plafonată, ca să nu „curgă” peste toată imaginea).
    let area = 0, sx = 0, sy = 0, sl = 0;
    if (seed >= 0) {
      const seen = new Uint8Array(n), stack = [seed];
      seen[seed] = 1;
      while (stack.length && area < 0.12 * n) {
        const i = stack.pop();
        if (L[i] >= thr) continue;
        area++;
        const x = i % rw, y = (i / rw) | 0;
        sx += x; sy += y; sl += L[i];
        if (x > 0 && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
        if (x < rw - 1 && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
        if (y > 0 && !seen[i - rw]) { seen[i - rw] = 1; stack.push(i - rw); }
        if (y < rh - 1 && !seen[i + rw]) { seen[i + rw] = 1; stack.push(i + rw); }
      }
    }
    // Irisul: inelul dintre ~1,7× și ~3× raza pupilei, în jurul centrului ei. Culoarea medie a inelului
    // și contrastul pupilă–iris intră în profilul ochiului (comparat cu testele anterioare ale contului).
    let ir = 0, ig = 0, ib = 0, ct = 0;
    if (area >= 12) {
      const cx = sx / area, cy = sy / area, r = Math.sqrt(area / Math.PI);
      let cnt = 0, rr = 0, gg = 0, bb = 0, ll = 0;
      const r1 = 1.7 * r, r2 = 3.0 * r;
      for (let y = Math.max(0, (cy - r2) | 0); y <= Math.min(rh - 1, (cy + r2) | 0); y++) {
        for (let x = Math.max(0, (cx - r2) | 0); x <= Math.min(rw - 1, (cx + r2) | 0); x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d < r1 || d > r2) continue;
          const pp = ((y + y0) * W + (x + x0)) * 4;
          rr += img[pp]; gg += img[pp + 1]; bb += img[pp + 2]; ll += L[y * rw + x]; cnt++;
        }
      }
      if (cnt) { ir = rr / cnt; ig = gg / cnt; ib = bb / cnt; ct = ll / cnt - sl / area; }
    }
    return { p: area / n, b: sum / n, ir, ig, ib, ct };
  }

  // Culoare RGB → nuanță (0–360), saturație și luminozitate (0–1), plus un nume aproximativ.
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    let h = 0, s = 0;
    if (d > 1e-6) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return { h, s, l };
  }
  function eyeColorName(h, s, l) {
    if (l < 0.18) return 'foarte închis';
    const warmBrown = h <= 42 || h >= 335;
    if (s < (warmBrown ? 0.075 : 0.12)) return l > 0.5 ? 'gri deschis' : 'gri / negru';
    if (h < 45 || h >= 330) return l < 0.35 ? 'căprui închis' : 'căprui';
    if (h < 75) return 'căprui-auriu';
    if (h < 165) return 'verde';
    if (h < 260) return 'albastru';
    return 'nedefinit';
  }

  // Lumina din încăpere: cât din lumina de pe față vine de la ecran când acesta e alb.
  // La negru rămâne doar lumina camerei (A); la alb se adaugă ecranul (S). Ponderea ecranului S / (A + S)
  // nu depinde de expunerea camerei, deci e o măsură directă a cât de luminoasă e încăperea față de ecran.
  // Reflexul pupilar crește cu logaritmul raportului de lumină, ln((A + S) / A): într-o cameră luminoasă
  // flash-ul schimbă puțin lumina de pe retină, iar reacția așteptată e proporțional mai mică.
  const ROOM = {
    tooBright: 0.08,   // sub 8% din lumină de la ecran: reflexul nu se poate măsura → reluare cu sfaturi
    brightExpected: 0.5, // reacție așteptată sub 50% = încăpere luminoasă: reflexia corneei devine dovada principală
    levels: [[0.45, 'întunecată'], [0.25, 'normală'], [0.12, 'luminoasă'], [0, 'foarte luminoasă']],
    fullLnR: 0.7,      // ln(raport) de la care așteptăm reacția completă (ecranul cel puțin dublează lumina)
    maxOutliers: 0.28, // peste 28% cadre cu pupila „sărită” (gene, ochelari, reflexii) → imagine instabilă
    smallPupil: 0.012, // pupila sub 1,2% din zona centrală: rezoluție prea mică, se acceptă doar o reacție clară
  };
  const roomName = (share) => ROOM.levels.find(([v]) => share >= v)[1];

  function summarizePupil(data) {
    const frames = data.frames || [];
    const calEnd = data.calEnd ?? PUPIL.calMs;
    const flashAt = data.flashAt ?? (calEnd + 1000);
    const darkAt = data.darkAt ?? (flashAt + PUPIL.flashMs);
    const F = (name, value, score, note, w) => feature(name, value, score, note, w);
    if (frames.length < 20) {
      return { score: 0.25, tel: null, p0: 0, b0: 0, flashAt, darkAt, features: [
        F('Contracția pupilei la lumină', `${frames.length} cadre`, 0.25, 'Prea puține cadre de la cameră.', 0.12)] };
    }
    // Pupila: mediană glisantă (elimină cadrele în care pata „curge” peste gene sau dispare o clipă).
    const pS = despike(frames.map((f) => f.p), 2);
    const bS = frames.map((f) => f.b);
    const pick = (arr, t0, t1) => arr.filter((_, i) => frames[i].t >= t0 && frames[i].t < t1);
    const medIn = (arr, t0, t1, fb) => { const v = pick(arr, t0, t1); return v.length ? median(v) : fb; };

    // Momentele reale în care camera vede flash-ul și întunericul (telefoanele întârzie cadrele cu ~150–250 ms).
    const bPre = Math.max(1, medIn(bS, flashAt - 700, flashAt, median(bS.slice(0, 12))));
    const bWhiteRough = medIn(bS, flashAt + 400, darkAt, bPre);
    const bBlackRough = medIn(bS, darkAt + 300, darkAt + 700, bWhiteRough);
    const onset = (from, test) => {
      for (let i = 0; i < frames.length; i++) {
        if (frames[i].t >= from - 50 && frames[i].t <= from + 500 && test(bS[i])) return frames[i].t;
      }
      return from;
    };
    const tF = onset(flashAt, (v) => v >= bPre + 0.5 * (bWhiteRough - bPre));
    const tD = Math.max(tF + 300, onset(darkAt, (v) => v <= bWhiteRough - 0.5 * (bWhiteRough - bBlackRough)));
    const bWhite = Math.max(1, medIn(bS, tF + 60, tD - 30, bWhiteRough));
    const bBlack = Math.max(1, medIn(bS, tD + 60, tD + 400, bBlackRough));
    const screenShare = clamp01((bWhite - bBlack) / bWhite);
    const lnR = Math.log(bWhite / bBlack);
    const flashLift = (bWhite - bPre) / bPre;
    const roomLabel = roomName(screenShare);
    const expected = clamp01(lnR / ROOM.fullLnR);   // 1 = reacție completă; mai mic în încăperi luminoase
    // Auto-expunerea care „mănâncă” flash-ul (camera nu a putut fi blocată): luminozitatea scade în timpul flash-ului.
    const bDrift = Math.abs(medIn(bS, tD - 400, tD - 30, bWhite) - medIn(bS, tF + 60, tF + 300, bWhite)) / bWhite;

    const p0 = Math.max(1e-4, medIn(pS, tF - 650, tF - 30, median(pS.slice(0, 12))));
    const b0 = bPre;
    const outliers = frames.filter((f) => f.p > 2.2 * p0 || f.p < 0.3 * p0).length / frames.length;
    const calB = pick(bS, tF - 650, tF - 30).sort((x, y) => x - y);
    const calSpread = calB.length > 3 ? (calB[Math.floor(0.9 * (calB.length - 1))] - calB[Math.floor(0.1 * (calB.length - 1))]) / b0 : 0;
    const pupilFound = p0 > 0.0012 && p0 < 0.112;

    // Pupila în ferestre aliniate la momentele reale. Primele ~90 ms după schimbarea luminii sunt excluse:
    // acolo apare doar saltul optic instantaneu (reflexia ecranului), reflexul are latență ≥ 200 ms.
    const pF1 = medIn(pS, tF + 90, tF + 300, p0), pF2 = medIn(pS, tF + 700, tD - 30, pF1);
    const pD1 = medIn(pS, tD + 90, tD + 300, pF2), pD2 = medIn(pS, tD + 800, tD + 1400, pD1);
    const conPct = (pF1 - pF2) / p0 * 100;     // contracția treptată la lumină
    const dilPct = (pD2 - pD1) / p0 * 100;     // dilatarea treptată la întuneric
    // Reflexia ecranului pe cornee: corneea vie, umedă și curbată reflectă ecranul alb ca o pată luminoasă
    // chiar în pupilă, deci pata întunecată se micșorează instant, mult mai mult decât crește lumina globală,
    // și revine instant la negru. O poză mată se luminează doar proporțional (salt mic).
    const glintStep = (p0 - pF1) / p0;
    const glintRatio = glintStep * 100 / Math.max(3, flashLift * 100);
    const glint = glintStep >= 0.2 && glintRatio >= 1.5 && (pD1 - pF2) / p0 >= 0.5 * glintStep;

    // Latența: de la momentul real al flash-ului până la 90% din contracția treptată.
    let latencyMs = 0;
    if (conPct >= 3 && !glint) {
      const target = pF1 - 0.9 * (pF1 - pF2);
      for (let i = 0; i < frames.length; i++) {
        if (frames[i].t < tF + 90 || frames[i].t >= tD) continue;
        if (pS[i] <= target) { latencyMs = Math.round(frames[i].t - tF); break; }
      }
    }

    // Profilul ochiului: culoarea irisului (RGB, HSL, cromaticitate normalizată) și contrastul pupilă–iris.
    const eyeFrames = frames.filter((f) => f.t >= tF - 650 && f.t < tF - 30 && (f.ir || f.ig || f.ib));
    const eye = eyeFrames.length >= 3 ? (() => {
      const r = median(eyeFrames.map((f) => f.ir)), g = median(eyeFrames.map((f) => f.ig)), bl = median(eyeFrames.map((f) => f.ib));
      const hsl = rgbToHsl(r, g, bl);
      const rgbSum = Math.max(1, r + g + bl);
      const rad = hsl.h * Math.PI / 180;
      return {
        r: Math.round(r), g: Math.round(g), b: Math.round(bl),
        hue: Math.round(hsl.h), sat: +hsl.s.toFixed(2), lum: +hsl.l.toFixed(2),
        rg: +((r - g) / rgbSum).toFixed(3), yb: +((0.5 * (r + g) - bl) / rgbSum).toFixed(3),
        cx: +(hsl.s * Math.cos(rad)).toFixed(3), cy: +(hsl.s * Math.sin(rad)).toFixed(3),
        contrast: Math.round(median(eyeFrames.map((f) => f.ct || 0))),
        name: eyeColorName(hsl.h, hsl.s, hsl.l),
      };
    })() : null;

    // Pragurile reacției scalate după lumina din încăpere (reacția așteptată).
    // În încăperi luminoase (scena, birouri) pupila e deja strânsă, deci reflexul e mic chiar la oameni:
    // date reale 5–6 dec., ecranul 14–22% din lumină → contracție 0–1%. Coborâm pragurile la nivelul zgomotului
    // camerei și ne bazăm pe reflexia ecranului în corneea vie (o poză mată nu o are).
    const bright = expected < ROOM.brightExpected;
    const respLo = bright ? 3 : Math.max(4, 6 * expected), respHi = bright ? 8 : Math.max(10, 24 * expected);
    const diag = {
      cadre: frames.length, pupila0: +(p0 * 100).toFixed(2), luminozitate0: Math.round(b0), incapere: roomLabel,
      lumineEcranPct: Math.round(screenShare * 100), raportLumina: +Math.exp(lnR).toFixed(2), reactieAsteptataPct: Math.round(expected * 100),
      pragReactie: `${fmt(respLo, 1)}–${fmt(respHi, 1)}%`, modLuminos: expected < 1, incapereLuminoasa: bright,
      cresteLuminaPct: +(flashLift * 100).toFixed(1),
      intarziereCameraMs: Math.round(tF - flashAt), fluctuatieCalibrarePct: +(calSpread * 100).toFixed(1),
      cadreInstabilePct: Math.round(outliers * 100), pupilaGasita: pupilFound,
      contractieTreptata: +conPct.toFixed(1), dilatareTreptata: +dilPct.toFixed(1), latentaMs: latencyMs,
      reflexieCornee: glint, saltReflexiePct: Math.round(glintStep * 100), derivaExpunereFlash: +(bDrift * 100).toFixed(1),
      expunereBlocata: !!data.expoLocked, ochi: eye,
    };
    const base = { conditions: true, diag, eye, p0, b0, flashAt, darkAt, score: 0, tel: null, features: [] };
    if (!pupilFound) {
      return { ...base, message: 'Nu am găsit pupila în centrul imaginii. Ține un ochi deschis în mijlocul imaginii, la ~10–15 cm de cameră, privind drept în lentilă, și reîncearcă.' };
    }
    if (screenShare < ROOM.tooBright) {
      return { ...base, message: `Încăperea e prea luminoasă: ecranul aduce doar ${Math.round(screenShare * 100)}% din lumina de pe ochi, așa că pupila aproape nu are la ce să reacționeze. Stinge sau micșorează lumina (sau stai cu spatele la fereastră / lampă), pune luminozitatea ecranului la maxim, apropie ochiul la ~8–10 cm și reîncearcă. Dacă nu se poate, alege alt test.` };
    }
    if (outliers > ROOM.maxOutliers) {
      return { ...base, message: 'Imaginea pupilei a fost instabilă (gene, ochelari sau reflexii o acoperă des). Scoate ochelarii dacă poți, deschide bine ochiul, ține telefonul nemișcat și reîncearcă.' };
    }

    // Cu reflexia pe cornee, pata din pupilă e acoperită cât timp ecranul e alb, deci contracția nu se poate
    // citi; rămâne dilatarea de la întuneric (reflexia dispare) plus reflexia însăși ca dovadă de cornee vie.
    const resp = glint ? 2 * Math.max(0, dilPct) : conPct + dilPct;
    const aeFactor = bDrift > 0.08 ? 0.85 : 1;
    const f = [];
    const rScore = resp < respLo ? 0.1 : clamp01(0.3 + 0.7 * ramp(resp, respLo, respHi)) * aeFactor;
    f.push(F('Reacția pupilei (contracție + dilatare)', `${fmt(resp, 1)}%`, rScore,
      (resp < respLo
        ? 'Pupila nu a reacționat treptat peste zgomotul camerei — tipic unei imagini plate (poză/ecran).'
        : 'Pupila s-a schimbat treptat după schimbarea luminii — reflex fiziologic.')
        + ` Prag adaptat luminii din încăpere: reacție „plină” de la ${fmt(respHi, 0)}%.`
        + (glint ? ' Contracția e ascunsă de reflexia ecranului, așa că se folosește dilatarea la întuneric.' : '')
        + (aeFactor < 1 ? ' Camera și-a ajustat singură expunerea în timpul flash-ului (încredere redusă).' : ''), 0.14));
    const gScore = glint ? clamp01(0.6 + 0.4 * ramp(glintStep, 0.2, 0.5)) : 0.4;
    f.push(F('Reflexia ecranului pe cornee', glint ? `pupila acoperită ${Math.round(glintStep * 100)}%` : 'nu s-a văzut', gScore,
      glint ? 'Ecranul alb s-a reflectat instant în pupilă și a dispărut la negru: suprafață curbă și lucioasă, ca o cornee vie.'
        : 'Reflexia nu a căzut peste pupilă (depinde de unghi); nu contează împotrivă.', 0.04 + 0.10 * (1 - expected)));
    f.push(F('Contracția pupilei la lumină', glint ? 'ascunsă de reflexie' : `−${Math.max(0, Math.round(conPct))}% pupilă`,
      glint ? 0.5 : conPct < 2 ? 0.2 : clamp01(0.3 + 0.7 * ramp(conPct, 2, Math.max(4, 12 * expected))),
      glint ? 'Reflexia ecranului acoperă pupila cât timp ecranul e alb.' : conPct < 2 ? 'Nicio contracție treptată după flash.' : 'Pupila s-a micșorat treptat după flash.', 0.04));
    f.push(F('Dilatare la întuneric', `+${Math.max(0, Math.round(dilPct))}% pupilă`, dilPct < 2 ? 0.2 : clamp01(0.3 + 0.7 * ramp(dilPct, 2, Math.max(4, 12 * expected))),
      dilPct < 2 ? 'Nicio dilatare treptată după stingerea ecranului.' : 'Pupila s-a lărgit treptat după ce ecranul s-a stins.', 0.04));
    const latOk = latencyMs >= 140 && latencyMs <= 1100;
    f.push(F('Latență umană', latencyMs ? `${latencyMs} ms` : 'n/a', latencyMs ? (latOk ? 1 : 0.4) : 0.4,
      !latencyMs ? 'Contracție prea mică (sau ascunsă) pentru a măsura latența.' : latOk ? 'Întârziere între flash și contracție, specifică reflexului uman.' : 'Latență în afara intervalului fiziologic.', 0.04));
    f.push(F('Lumina din încăpere', `${roomLabel} · ecranul ${Math.round(screenShare * 100)}%`, 1,
      `Ecranul alb a adus ${Math.round(screenShare * 100)}% din lumina de pe ochi (lumina a crescut de ${fmt(Math.exp(lnR), 2)}×). `
        + (expected < 1 ? `Reacția așteptată e ~${Math.round(expected * 100)}% din cea dintr-o cameră întunecată, iar pragurile s-au scalat la fel.` : 'Condiții bune: se cere reacția completă.'), 0));
    if (eye) f.push(F('Profilul ochiului', `${eye.name} · contrast ${eye.contrast}`, 1,
      `Culoarea irisului rgb(${eye.r}, ${eye.g}, ${eye.b}), nuanță ${eye.hue}°. Se compară cu testele tale anterioare (lumina și camera o pot modifica ușor).`, 0));

    let wsum = 0, ssum = 0;
    for (const ft of f) if (ft.w > 0) { wsum += ft.w; ssum += ft.score * ft.w; }
    let score = wsum ? ssum / wsum : 0;
    if (bright && glint) {
      // Lumină puternică + reflexia ecranului pe cornee (apare instant la alb și dispare la negru): suprafață curbă,
      // umedă, ca un ochi viu. Reflexul pupilei e prea mic aici ca să-l cerem, deci reflexia e suficientă pentru „om”.
      const floor = 0.72 + 0.12 * ramp(glintStep, 0.2, 0.5);
      if (score < floor) {
        score = floor;
        f.push(F('Mod încăpere luminoasă', 'reflexia corneei decide', 1, 'În lumină puternică pupila e deja strânsă și abia reacționează; reflexia ecranului pe corneea vie e dovada principală.', 0));
      }
    } else if (bright && resp < respLo && p0 >= ROOM.smallPupil) {
      // Lumină puternică, fără reflexie și fără reacție: nu putem distinge un ochi de o poză. Nu acuzăm: cerem reluarea.
      diag.faraReactieInLumina = true;
      return { ...base, message: 'Încăperea e foarte luminoasă și n-am putut vedea nici reacția pupilei, nici reflexia ecranului în ochi. Pune ecranul la luminozitate maximă, apropie ochiul la ~8–10 cm, privește drept în lentilă (reflexia ecranului trebuie să cadă în pupilă) și reîncearcă. Dacă se poate, stai cu spatele la sursa de lumină.' };
    }
    // Pupilă mică în imagine (sub ~1,2% din zona centrală, adică o rază de ~8 px): ochi prea departe de cameră sau
    // pupilă deja strânsă de o încăpere luminoasă. Un pixel de margine schimbă atunci suprafața cu zeci de procente,
    // deci zgomotul acoperă reflexul. Date reale (5–6 dec., telefon, încăperi luminoase): trei oameni cu pupila de
    // 0,7–0,8% au primit „sintetic”, „incert” și un „om” bazat pe un salt al petei, nu pe reflex.
    // Dacă rezultatul n-ar trece sau reacția e neplauzibil de mare pentru lumina dată, cerem reluarea, fără verdict.
    const plausibleMax = Math.max(40, 150 * expected);   // o schimbare mică de lumină nu poate dubla pupila
    if (p0 < ROOM.smallPupil && (score < 0.65 || resp > plausibleMax)) {
      diag.pupilaMica = true;
      return { ...base, message: 'Pupila a apărut prea mică în imagine ca să-i putem măsura reflexul (ochiul e prea departe de cameră sau încăperea e foarte luminoasă). Apropie ochiul la ~8 cm de camera frontală, ține-l în mijlocul imaginii, micșorează lumina din încăpere și pune ecranul la luminozitate maximă, apoi reîncearcă.' };
    }
    const tel = {
      constrictPct: glint ? 0 : Math.max(0, Math.round(conPct)),
      latencyMs,
      dilatePct: Math.max(0, Math.round(dilPct)),
      flat: resp < respLo,
      irisHue: eye ? eye.hue : null,
      irisSat: eye ? Math.round(eye.sat * 100) : null,
      irisLum: eye ? Math.round(eye.lum * 100) : null,
      irisCx: eye ? eye.cx : null,
      irisCy: eye ? eye.cy : null,
      irisR: eye ? eye.r : null,
      irisG: eye ? eye.g : null,
      irisB: eye ? eye.b : null,
      eyeName: eye ? eye.name : null,
      eyeContrast: eye ? eye.contrast : null,
      room: roomLabel,
      screenPct: Math.round(screenShare * 100),
    };
    return { score, tel, eye, p0, b0, flashAt, darkAt, features: f, diag };
  }



  // ---------- Comparație cu istoricul contului (inclusiv culoarea irisului) ----------
  const HIST_METRICS = {
    breath: [
      { k: 'exhaleS', label: 'Durata expirației', unit: ' s', d: 1, rel: 0.35, abs: 0.7 },
      { k: 'tauS', label: 'Constanta de evaporare τ', unit: ' s', d: 1, rel: 0.4, abs: 0.5 },
      { k: 'dropPct', label: 'Scăderea clarității', unit: '%', d: 0, abs: 14 },
      { k: 'brightPct', label: 'Luminozitatea în abur', unit: '%', d: 0, abs: 14 },
    ],
    rhythm: [
      { k: 'pullPct', label: 'Simplificarea ritmului', unit: '%', d: 0, abs: 20 },
      { k: 'alpha', label: 'Corecția după perturbare (α)', unit: '', d: 2, abs: 0.28 },
      { k: 'asyncSdMs', label: 'Variabilitatea sincronizării', unit: ' ms', d: 0, rel: 0.45, abs: 15 },
    ],
    iris: [
      { k: 'constrictPct', label: 'Contracția pupilei', unit: '%', d: 0, rel: 0.35, abs: 8 },
      { k: 'latencyMs', label: 'Latența reflexului', unit: ' ms', d: 0, rel: 0.25, abs: 140 },
      { k: 'dilatePct', label: 'Dilatarea la întuneric', unit: '%', d: 0, rel: 0.5, abs: 8 },
      { k: 'irisHue', label: 'Nuanța irisului', unit: '°', d: 0, abs: 25, circular: true },
      { k: 'irisLum', label: 'Luminozitatea irisului', unit: '%', d: 0, abs: 12 },
      { k: 'eyeContrast', label: 'Contrastul pupilă–iris', unit: '', d: 0, rel: 0.35, abs: 12 },
    ],
  };
  const circDiff = (a, b) => ((a - b + 540) % 360) - 180;
  function circStats(vals) {
    const r = Math.PI / 180;
    const mean = (Math.atan2(avg(vals.map((v) => Math.sin(v * r))), avg(vals.map((v) => Math.cos(v * r)))) / r + 360) % 360;
    const sd = Math.sqrt(avg(vals.map((v) => circDiff(v, mean) ** 2)));
    return { mean, sd };
  }
  function extractEyeVec(sample) {
    if (!sample) return null;
    const h = sample.irisHue ?? sample.hue;
    if (h == null || !Number.isFinite(h)) return null;
    const sat = sample.irisSat != null ? sample.irisSat / 100 : (sample.sat != null ? sample.sat : 0.14);
    const lum = sample.irisLum != null ? sample.irisLum / 100 : (sample.lum != null ? sample.lum : 0.48);
    const rad = h * Math.PI / 180;
    const cx = sample.irisCx != null ? sample.irisCx : sat * Math.cos(rad);
    const cy = sample.irisCy != null ? sample.irisCy : sat * Math.sin(rad);
    const name = sample.eyeName || sample.name || eyeColorName(h, sat, lum);
    return { hue: Math.round(h), sat, lum, cx, cy, name, r: sample.irisR ?? sample.r ?? null, g: sample.irisG ?? sample.g ?? null, b: sample.irisB ?? sample.b ?? null };
  }
  function compareEyeColor(curSample, histSamples) {
    const cur = extractEyeVec(curSample);
    const past = (histSamples || []).map(extractEyeVec).filter(Boolean);
    if (!cur || !past.length) return null;
    const meanCx = avg(past.map((p) => p.cx));
    const meanCy = avg(past.map((p) => p.cy));
    const meanHue = Math.round(circStats(past.map((p) => p.hue)).mean);
    const meanSat = avg(past.map((p) => p.sat));
    const meanLum = avg(past.map((p) => p.lum));
    const chromaDist = Math.hypot(cur.cx - meanCx, cur.cy - meanCy);
    const hueDiff = Math.abs(circDiff(cur.hue, meanHue));
    const pastName = eyeColorName(meanHue, meanSat, meanLum);
    const vividShift = cur.sat >= 0.10 && meanSat >= 0.10 && hueDiff > 45;
    const mismatch = chromaDist > 0.22 || (vividShift && chromaDist > 0.15);
    const slight = !mismatch && (chromaDist > 0.14 || (cur.sat >= 0.12 && meanSat >= 0.12 && hueDiff > 32));
    const score = mismatch ? 0.05 : slight ? 0.65 : 1.0;
    const note = mismatch
      ? `Culoarea irisului diferă puternic de istoricul tău (acum: ${cur.name} · ${cur.hue}°, în trecut: ${pastName} · ${meanHue}°). Posibil alt om sau o poză.`
      : slight
        ? `Culoarea irisului (${cur.name} · ${cur.hue}°) e apropiată de istoric (${pastName} · ${meanHue}°), cu o mică diferență de lumină ambientală.`
        : `Aceeași culoare a irisului ca în testele trecute (${cur.name} · ${cur.hue}° vs. istoric ${pastName} · ${meanHue}°).`;
    return {
      cur, pastName, meanHue, meanSat, chromaDist: +chromaDist.toFixed(3), hueDiff: Math.round(hueDiff),
      mismatch, slight, score,
      feature: feature('Culoarea irisului (față de istoric)', mismatch ? `${cur.name} ≠ ${pastName}` : `${cur.name} ≈ ${pastName}`, score, note, 0),
    };
  }
  function compareTestHistory(testId, curTel, histSamples, kind = 'laptop') {
    const defs = HIST_METRICS[testId];
    if (!defs || !curTel) return null;
    const hist = (histSamples || []).slice(-10);
    const where = kind === 'phone' ? 'pe telefon' : 'pe laptop';
    if (!hist.length) {
      return {
        hasPast: false, ready: false, n: 0, kind, rows: [], eyeCmp: null, suspicious: false, eyeMismatch: false,
        feature: feature('Comparație cu testele tale', 'primul test', 0.85,
          `Acesta este primul tău test de acest tip ${where}. Rezultatul a fost salvat ca reper pentru testele viitoare.`),
      };
    }
    const rows = [];
    for (const d of defs) {
      const vals = hist.map((h) => h[d.k]).filter((v) => v != null && Number.isFinite(v));
      const cur = curTel[d.k];
      if (cur == null || !Number.isFinite(cur) || !vals.length) continue;
      if (!d.circular && d.k === 'latencyMs' && cur === 0) continue;
      const st = d.circular ? circStats(vals) : { mean: avg(vals), sd: Math.sqrt(avg(vals.map((x) => (x - avg(vals)) ** 2))) };
      const floor = Math.max(d.abs || 0, (d.rel || 0) * Math.abs(st.mean));
      const diff = d.circular ? circDiff(cur, st.mean) : cur - st.mean;
      rows.push({ ...d, cur, mean: st.mean, z: diff / Math.max(st.sd, floor) });
    }
    const strong = rows.filter((r) => Math.abs(r.z) > 3).length;
    const meanZ = rows.length ? avg(rows.map((r) => Math.min(Math.abs(r.z), 5))) : 0;
    const eyeCmp = testId === 'iris' ? compareEyeColor(curTel, hist) : null;
    const eyeMismatch = !!(eyeCmp && eyeCmp.mismatch);
    const behavioralSusp = hist.length >= 2 && rows.length >= 2 && (strong >= 2 || meanZ > 2.5 || (strong >= 1 && meanZ > 1.8));
    const suspicious = behavioralSusp || eyeMismatch;
    const dev = rows.filter((r) => Math.abs(r.z) > 2).map((r) => `${r.label.toLowerCase()} ${fmt(r.cur, r.d)}${r.unit} (în trecut ${fmt(r.mean, r.d)}${r.unit})`);
    const score = eyeMismatch ? 0.1 : suspicious ? 0.15 : meanZ < 1.3 ? 1 : 0.78;
    const note = eyeMismatch
      ? eyeCmp.feature.note
      : suspicious
        ? `Diferă mult față de ultimele ${hist.length} ${hist.length === 1 ? 'test' : 'teste'} ${where}: ${dev.join(', ')}.`
        : dev.length
          ? `Comparat cu ${hist.length} ${hist.length === 1 ? 'test anterior' : 'teste anterioare'} ${where}; mici variații: ${dev.join(', ')}.`
          : `Consecvent cu ultimele ${hist.length} ${hist.length === 1 ? 'test' : 'teste'} ${where} (abatere medie ${fmt(meanZ, 1)}σ).`;
    return {
      hasPast: true, ready: hist.length >= 2 || eyeMismatch, n: hist.length, kind, rows, strong, meanZ,
      suspicious, eyeMismatch, eyeCmp,
      feature: feature('Comparație cu testele tale', `${fmt(meanZ, 1)}σ · ${hist.length} ${hist.length === 1 ? 'test' : 'teste'}`, score, note),
    };
  }

  return { summarizeBreath, summarizePupil, compareTestHistory, compareEyeColor, analyzeBreath };
})();

// ---------- Ritm tactil (din rhythm.js) ----------
const Ritm = (function () {
  // ---------- Configurare (praguri, ponderi, durate) ----------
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
    jolt: {
      baseline: [-220, -30], search: [-20, 120],
      k: 3, absMin: 0.06,                // m/s² (magnitudinea accelerației)
      gyroK: 3, gyroAbsMin: 1.2,         // °/s
      vibGuardMs: [-90, 160],            // ignorăm atingerile suprapuse peste o vibrație
    },
    vibDetect: { window: [-10, 170], k: 1.6, absMin: 0.15 },
    probeDelayMs: 1400,                  // după tap mâna încă se mișcă: așteptăm înainte de calibrarea vibrației
    weights: {
      ratioPull: 0.3, phaseCorrection: 0.22, scalarVariability: 0.08, joltRate: 0.14,
      asyncSD: 0.1, asyncMean: 0.06, tempoDrift: 0.03, contact: 0.04,
    },
    verdict: { human: 0.65, unsure: 0.4 },
    hard: { perfectRelErr: 0.006, botCap: 0.18, coreGate: 0.55, coreCap: 0.58 },
  };

  // ---------- Utilitare ----------
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const ramp = (v, lo, hi) => clamp01((v - lo) / (hi - lo));
  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const sd = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
  const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const fmt = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace('.', ',');
  const feature = (name, value, score, note, w = 0) => ({ name, value, score: clamp01(score), note, w });

  function motionSeries(motion) {
    return (motion || []).map((m) => ({
      t: m.t,
      a: Math.hypot(m.ax || 0, m.ay || 0, m.az || 0),
      g: Math.hypot(m.ra || 0, m.rb || 0, m.rg || 0),
      hasG: m.ra != null,
    }));
  }
  function windowVals(ms, t0, t1, key) {
    const out = [];
    for (const s of ms) if (s.t >= t0 && s.t <= t1) out.push(s[key]);
    return out;
  }

  // Șocul fizic al unei atingeri: vârf în accelerometru (și micro-rotație în giroscop) imediat după touch.
  function detectJolt(ms, t) {
    const j = CONFIG.jolt;
    const baseA = windowVals(ms, t + j.baseline[0], t + j.baseline[1], 'a');
    const winA = windowVals(ms, t + j.search[0], t + j.search[1], 'a');
    if (baseA.length < 3 || winA.length < 2) return null;
    const mb = median(baseA);
    const sb = Math.max(sd(baseA), 0.004);
    const peak = Math.max(...winA.map((v) => Math.abs(v - mb)));
    const thr = Math.max(j.k * sb, j.absMin);
    const accel = peak > thr;
    let gyro = null;
    if (ms.some((s) => s.hasG)) {
      const baseG = windowVals(ms, t + j.baseline[0], t + j.baseline[1], 'g');
      const winG = windowVals(ms, t + j.search[0], t + j.search[1], 'g');
      if (baseG.length >= 3 && winG.length >= 2) {
        const mg = median(baseG), sg = Math.max(sd(baseG), 0.05);
        gyro = Math.max(...winG.map((v) => Math.abs(v - mg))) > Math.max(j.gyroK * sg, j.gyroAbsMin);
      }
    }
    return { accel, gyro, peak, thr, coherent: accel && (gyro !== false || peak > 2 * thr) };
  }

  // Momentul real al vibrațiilor, din accelerometru (motorul pornește cu întârziere).
  // Motorul vibrează la ~150–200 Hz: la ~60 Hz apare ca salturi mari de la un eșantion la altul,
  // pe când mișcarea mâinii e lentă. De aceea detectăm pe diferența dintre eșantioane consecutive,
  // cu pragul calculat chiar înaintea primei vibrații (date reale: mâna se mișcă mult imediat după tap).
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
  function matchTaps(beats, taps, ibi) {
    const used = new Set();
    return beats.map((b, i) => {
      const w = CONFIG.sync.matchWindow * (i > 0 ? beats[i] - beats[i - 1] : ibi);
      let best = -1, bestD = Infinity;
      taps.forEach((t, k) => {
        if (used.has(k)) return;
        const d = Math.abs(t - b);
        if (d <= w && d < bestD) { best = k; bestD = d; }
      });
      if (best < 0) return null;
      used.add(best);
      return taps[best] - b;
    });
  }

  // Regresie liniară simplă y = c + b·x.
  function linfit(xs, ys) {
    const mx = mean(xs), my = mean(ys);
    let sxx = 0, sxy = 0;
    for (let i = 0; i < xs.length; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
    return { b: sxx > 0 ? sxy / sxx : NaN, c: my - (sxx > 0 ? sxy / sxx : 0) * mx, sxx };
  }

  function analyzeSync(rec) {
    const plan = rec.plan.sync;
    const p1 = rec.p1;
    if (!p1 || !p1.beats || !p1.beats.length) return null;
    // Bătăile „reale”: programate + latența de ieșire (vibrație detectată sau latența audio).
    const shift = p1.latencyMs || 0;
    const beats = p1.beats.map((b) => b + shift);
    const taps = rec.taps.filter((t) => t.phase === 1).map((t) => t.t);
    const asyn = matchTaps(beats, taps, plan.ibi);
    const matched = asyn.filter((a) => a != null).length;
    const pre = asyn.slice(CONFIG.sync.warmup, plan.perturbIdx).filter((a) => a != null);
    // α din modelul de corecție liniară: A[n+1] = (1 − α)·A[n] + zgomot.
    // Perechile de dinainte și de după perturbare sunt centrate separat (fiecare segment are media lui);
    // perechea care traversează perturbarea e exclusă.
    const xs = [], ys = [];
    let sxx = 0, sxy = 0;
    const seg = (from, to) => {
      const px = [], py = [];
      for (let n = from; n < to; n++) if (asyn[n] != null && asyn[n + 1] != null) { px.push(asyn[n]); py.push(asyn[n + 1]); }
      if (px.length < 2) return;
      const mx = mean(px), my = mean(py);
      px.forEach((x, i) => { sxx += (x - mx) ** 2; sxy += (x - mx) * (py[i] - my); xs.push(x); ys.push(py[i]); });
    };
    seg(CONFIG.sync.warmup, plan.perturbIdx - 1);
    seg(plan.perturbIdx, asyn.length - 1);
    const postSd = xs.length >= 2 ? Math.sqrt(sxx / Math.max(1, xs.length - 1)) : 0;
    // Prea puține perechi potrivite (atingeri ratate): α nu se poate estima, dar nici nu e „corecție instantă”.
    const fewPairs = xs.length < 4 && postSd >= 2.5;
    const degenerate = xs.length < 4 || postSd < 2.5;
    const alpha = degenerate ? 1 : 1 - sxy / sxx;
    return { fewPairs,
      asyn, matched, total: beats.length,
      asyncMean: pre.length ? mean(pre) : null,
      asyncSD: pre.length >= 3 ? sd(pre) : null,
      alpha, degenerate, pairs: xs.length, postSd,
    };
  }

  function analyzeRepro(rec) {
    const out = [];
    for (const [k, pat] of rec.plan.patterns.entries()) {
      const taps = rec.taps.filter((t) => t.phase === 2 && t.pattern === k).map((t) => t.t).sort((a, b) => a - b);
      const need = pat.intervals.length;
      if (taps.length < need + 1) { out.push({ k, ok: false, taps: taps.length, need: need + 1 }); continue; }
      const prod = [];
      for (let i = 0; i < need; i++) prod.push(taps[i + 1] - taps[i]);
      const s = pat.intervals;
      const lg = (a) => { const l = a.map((x) => Math.log(Math.max(1, x))); const m = mean(l); return l.map((x) => x - m); };
      const Ls = lg(s), Lp = lg(prod), Lt = lg(pat.template);
      let dot = 0, vv = 0, agree = 0, dirN = 0;
      for (let i = 0; i < need; i++) {
        const v = Lt[i] - Ls[i];
        dot += (Lp[i] - Ls[i]) * v; vv += v * v;
        // direcția: intervalul s-a mișcat spre șablon?
        if (Math.abs(v) > 0.05) { dirN++; if ((Lp[i] - Ls[i]) * v > 0) agree++; }
      }
      const sumS = s.reduce((a, b) => a + b, 0), sumP = prod.reduce((a, b) => a + b, 0);
      const scaled = prod.map((x) => (x * sumS) / sumP);
      out.push({ k, ok: true, stim: s, prod, template: pat.template, dot, vv, pull: vv > 0 ? dot / vv : 0, agree, dirN, tempo: sumP / sumS - 1,
        errs: scaled.map((x, i) => ({ s: s[i], e: Math.abs(x - s[i]) })) });
    }
    const ok = out.filter((r) => r.ok);
    if (!ok.length) return { patterns: out, n: 0 };
    const dotS = ok.reduce((a, r) => a + r.dot, 0), vvS = ok.reduce((a, r) => a + r.vv, 0);
    const errs = ok.flatMap((r) => r.errs);
    const relMean = mean(errs.map((x) => x.e / x.s));
    const med = median(errs.map((x) => x.s));
    const long = errs.filter((x) => x.s > med), short = errs.filter((x) => x.s <= med);
    let scalarK = null;
    if (long.length >= 2 && short.length >= 2) {
      const eL = mean(long.map((x) => x.e)), eS = Math.max(0.5, mean(short.map((x) => x.e)));
      const sL = mean(long.map((x) => x.s)), sS = mean(short.map((x) => x.s));
      scalarK = (eL / eS) / (sL / sS);
    }
    const agreeN = ok.reduce((a, r) => a + r.agree, 0), dirN = ok.reduce((a, r) => a + r.dirN, 0);
    // media pe ritmuri, cu fiecare ritm limitat la [−1, 1,5]: un singur ritm repetat foarte greșit nu mai domină
    const pullRobust = mean(ok.map((r) => Math.max(-1, Math.min(1.5, r.pull))));
    return { patterns: out, n: ok.length, pull: pullRobust, pullWeighted: vvS > 0 ? dotS / vvS : 0, dirAgree: dirN ? agreeN / dirN : null, dirN, relMean, scalarK, tempo: mean(ok.map((r) => r.tempo)) };
  }

  function analyzeTouch(rec) {
    const taps = rec.taps;
    const ms = motionSeries(rec.motion);
    const vibOnsets = rec.mode === 'vibration' ? (rec.vibOnsets || []) : [];
    const g = CONFIG.jolt.vibGuardMs;
    let tested = 0, coherent = 0, accelOnly = 0;
    if (rec.hasMotion && ms.length > 20) {
      for (const tp of taps) {
        if (vibOnsets.some((o) => tp.t - o > g[0] && tp.t - o < g[1])) continue; // motorul vibra: semnal „murdar”
        const j = detectJolt(ms, tp.t);
        if (!j) continue;
        tested++;
        if (j.coherent) coherent++;
        else if (j.accel) accelOnly++;
      }
    }
    // Pe telefon: doar atingeri cu degetul. Pe calculator: mouse, touchpad, ecran tactil sau tastatură,
    // dar numai evenimente generate de om (isTrusted), nu injectate din pagină.
    const desktop = rec.device === 'desktop';
    const touchOk = taps.length > 0 && taps.every((t) => (desktop
      ? t.trusted !== false && ['touch', 'mouse', 'pen', 'keyboard'].includes(t.pointerType)
      : t.pointerType === 'touch'));
    const withArea = taps.filter((t) => t.areaVar != null);
    const areaDyn = withArea.length ? withArea.filter((t) => t.areaVar > 0.04).length / withArea.length : null;
    const untrusted = taps.filter((t) => t.trusted === false).length;
    return { tested, coherent, accelOnly, joltRate: tested ? coherent / tested : null, touchOk, areaDyn, untrusted, n: taps.length, desktop };
  }

  function analyze(rec) {
    return { sync: analyzeSync(rec), repro: analyzeRepro(rec), touch: analyzeTouch(rec) };
  }

  // ---------- Scorul ----------
  function summarize(rec) {
    const A = analyze(rec);
    const W = CONFIG.weights;
    const f = [];
    const S = A.sync, R = A.repro, T = A.touch;
    const modeName = { vibration: 'vibrație', audio: 'sunet', visual: 'puls vizual' }[rec.mode] || rec.mode;
    const enough = (S && S.matched >= S.total * 0.5) || (R && R.n >= 1);
    if (!enough) {
      return { score: 0, skipped: true, message: 'Nu am primit destule atingeri. Bate pe cercul mare, odată cu ritmul.', features: [], tel: null, analysis: A, diag: diagOf(rec, A) };
    }

    // Faza 2: simplificarea ritmului (cel mai important)
    if (R && R.n) {
      const agreeS = R.dirAgree == null ? 0.5 : ramp(R.dirAgree, 0.55, 0.8);
      // Reproducere foarte liberă (date reale: oameni cu 30–60% eroare): tiparul fin nu se poate măsura → neutru.
      const sloppy = R.relMean > CONFIG.repro.sloppyRelErr;
      f.push(feature('Simplificarea ritmului (spre proporții muzicale)', `${fmt(R.pull * 100)}% · ${R.dirAgree == null ? '—' : fmt(R.dirAgree * 100) + '% intervale'}`, sloppy ? Math.max(0.55, 0.1 + 0.9 * (0.5 * ramp(R.pull, 0.04, 0.22) + 0.5 * agreeS)) : 0.1 + 0.9 * (0.5 * ramp(R.pull, 0.04, 0.22) + 0.5 * agreeS),
        sloppy ? 'Ai repetat ritmul destul de liber, deci simplificarea nu se poate măsura sigur (nu penalizăm).'
          : R.pull >= 0.12 ? 'Ai reprodus ritmul „mai muzical” decât era: exact ce face creierul uman.'
          : R.pull > 0.03 ? 'Ușoară tragere spre proporții simple.' : 'Proporțiile au rămas exact ca în stimul (tipic pentru un bot) sau au deviat aleator.', W.ratioPull));
      const k = R.scalarK;
      const kScore = R.relMean < CONFIG.hard.perfectRelErr
        ? 0
        : (k == null || sloppy)
          ? 0.65
          : (R.relMean >= 0.055 && k >= 0.22 && k <= 1.45)
            ? 0.65 + 0.35 * ramp(k, 0.22, 0.65)
            : ramp(k, 0.15, 0.55);
      f.push(feature('Eroarea crește cu intervalul', k == null ? '—' : `k = ${fmt(k, 2)}`, kScore,
        R.relMean < CONFIG.hard.perfectRelErr ? 'Intervale reproduse perfect: niciun om nu face asta.'
          : k == null ? 'Prea puține intervale.' : kScore >= 0.65 ? 'Greșeala variază natural cu lungimea intervalului (legea scalară a timpului).' : 'Greșeala nu depinde de lungimea intervalului (zgomot constant, artificial).', W.scalarVariability));
      f.push(feature('Viteza reproducerii', `${R.tempo >= 0 ? '+' : '−'}${fmt(Math.abs(R.tempo) * 100)}%`, Math.abs(R.tempo) < 0.003 ? 0.6 : Math.abs(R.tempo) <= 0.3 ? 1 : 0.5,
        'Informativ: oamenii reproduc des puțin mai repede sau mai încet.', W.tempoDrift));
    }
    // Faza 1: sincronizare
    if (S) {
      if (S.asyncSD != null) {
        f.push(feature('Variabilitatea sincronizării', `±${fmt(S.asyncSD)} ms`, S.asyncSD < 3 ? 0.05 : S.asyncSD > 160 ? 0.5 : ramp(S.asyncSD, 3, 12),
          S.asyncSD < 3 ? 'Atingeri perfect egale cu bătaia: nu e un ritm uman.' : 'Variație naturală de la o bătaie la alta.', W.asyncSD));
      }
      if (S.asyncMean != null) {
        f.push(feature('Anticiparea bătăii', `${S.asyncMean >= 0 ? '+' : '−'}${fmt(Math.abs(S.asyncMean))} ms`, S.asyncMean < 90 ? 1 : 1 - 0.9 * ramp(S.asyncMean, 90, 170),
          S.asyncMean < 0 ? 'Bați puțin ÎNAINTE de bătaie: o anticipezi, ca orice om.' : S.asyncMean < 90 ? 'Aproape de bătaie (latența ecranului adaugă câteva zeci de ms).' : 'Atingerile vin DUPĂ bătaie: reacție, nu anticipare.', W.asyncMean));
      }
      const a = S.alpha;
      const pert = rec.plan.sync.perturb;
      const pertTxt = pert.type === 'tempo' ? `tempo ${pert.amount > 0 ? '+' : '−'}${fmt(Math.abs(pert.amount) * 100)}%` : `decalaj ${pert.amount > 0 ? '+' : '−'}${Math.abs(pert.amount)} ms`;
      const looseSync = S.asyncSD != null && S.asyncSD > CONFIG.sync.sloppySd;
      const humanOver = a > 0.8 && a <= 1.45 && S.asyncSD != null && S.asyncSD >= 35 && (S.asyncMean == null || S.asyncMean < 110);
      const sA0 = S.fewPairs ? 0.55 : S.degenerate ? 0.05 : a >= 0.1 && a <= 0.8 ? 1 : humanOver ? 0.65 : a < 0.1 ? ramp(a, -0.25, 0.1) : 1 - ramp(a, 0.8, 0.97);
      const sA = looseSync && !S.degenerate ? Math.max(sA0, 0.55) : sA0;
      f.push(feature('Corecția după perturbare (α)', S.fewPairs ? 'nemăsurabilă' : S.degenerate ? 'instantă' : fmt(a, 2), sA,
        S.fewPairs ? 'Prea puține atingeri potrivite după perturbare ca să estimăm corecția (nu penalizăm).'
          : S.degenerate ? `După ${pertTxt}, atingerile n-au deviat deloc: corecție instantă, ca un bot.`
          : looseSync && sA0 < 0.55 ? 'Sincronizare foarte liberă: corecția nu se poate estima sigur (nu penalizăm).'
          : sA >= 0.65 ? `După ${pertTxt} ai corectat treptat, pe câteva bătăi.` : a > 0.8 ? 'Corecție prea rapidă sau fără legătură între bătăi.' : 'Aproape nicio corecție după perturbare.', W.phaseCorrection));
    }
    // Coerența fizică
    if (T.joltRate != null) {
      f.push(feature('Șoc fizic la atingere', `${T.coherent} / ${T.tested}`, ramp(T.joltRate, 0.2, 0.6),
        T.joltRate >= 0.6 ? 'Fiecare atingere a mișcat puțin telefonul (accelerometru + giroscop).' : T.joltRate > 0 ? 'Doar unele atingeri au produs un șoc.' : 'Atingeri fără niciun șoc fizic: tipic atingerilor injectate din software.', W.joltRate));
    } else {
      f.push(feature('Șoc fizic la atingere', T.desktop ? 'calculator' : 'fără senzori', 0.5, T.desktop ? 'Calculatorul nu are accelerometru: verificarea e sărită, nu penalizată. Contează semnătura ritmului.' : 'Senzorii de mișcare nu sunt disponibili: verificarea e sărită, nu penalizată.', 0));
    }
    if (T.areaDyn != null) f.push(feature('Suprafața de contact', `${fmt(T.areaDyn * 100)}% variază`, 0.5 + 0.5 * ramp(T.areaDyn, 0, 0.3), 'Informativ: un deget real se turtește la apăsare (nu toate browserele raportează).', W.contact * (T.areaDyn > 0 ? 1 : 0)));
    f.push(feature('Canal de transmitere', modeName, 1, rec.mode === 'vibration' && rec.vib && rec.vib.latency != null ? `Vibrația detectată în accelerometru, cu ~${fmt(rec.vib.latency)} ms întârziere a motorului.` : 'Ritmul a fost transmis pe acest canal.', 0));

    let wsum = 0, ssum = 0;
    for (const x of f) if (x.w > 0) { wsum += x.w; ssum += x.w * x.score; }
    let score = wsum ? ssum / wsum : 0;
    // Semnătura de ritm (simplificare + corecție) trebuie să fie umană ca să ajungi la HUMAN.
    const coreF = f.filter((x) => x.w === W.ratioPull || x.w === W.phaseCorrection);
    const core = coreF.length ? coreF.reduce((a, x) => a + x.w * x.score, 0) / coreF.reduce((a, x) => a + x.w, 0) : 1;
    if (core < CONFIG.hard.coreGate) score = Math.min(score, CONFIG.hard.coreCap);
    // Reguli dure
    const hard = [];
    if (!T.touchOk) hard.push(T.desktop ? 'bătăi generate din software (isTrusted = false)' : 'atingeri care nu vin de la un deget (pointerType ≠ touch)');
    if (T.tested >= 4 && T.coherent === 0) hard.push('nicio atingere cu șoc fizic');
    if (R && R.n && R.relMean < CONFIG.hard.perfectRelErr) hard.push('proporțiile reproduse perfect');
    if (hard.length) score = Math.min(score, CONFIG.hard.botCap);
    const tel = {
      pullPct: R && R.n ? Math.round(R.pull * 100) : null,
      alpha: S && !S.degenerate ? +S.alpha.toFixed(2) : null,
      joltPct: T.joltRate != null ? Math.round(T.joltRate * 100) : null,
      asyncSdMs: S && S.asyncSD != null ? Math.round(S.asyncSD) : null,
      asyncMeanMs: S && S.asyncMean != null ? Math.round(S.asyncMean) : null,
      scalarK: R && R.scalarK != null ? +R.scalarK.toFixed(2) : null,
      mode: rec.mode,
    };
    return { score, hard, features: f, tel, analysis: A, perturbIdx: rec.plan.sync.perturbIdx, diag: diagOf(rec, A) };
  }
  const verdictOf = (s) => (s >= CONFIG.verdict.human ? 'HUMAN' : s >= CONFIG.verdict.unsure ? 'UNSURE' : 'BOT');

  function diagOf(rec, A) {
    return {
      mod: rec.mode, bot: rec.bot || null, seed: rec.plan.seed,
      perturbare: rec.plan.sync.perturb, ibi: rec.plan.sync.ibi,
      vibratie: rec.vib || null, latentaIesireMs: rec.p1 ? Math.round(rec.p1.latencyMs || 0) : null,
      asincronii: A.sync ? A.sync.asyn.map((a) => (a == null ? null : Math.round(a))) : null,
      alfa: A.sync ? A.sync.alpha : null,
      ritmuri: (A.repro.patterns || []).map((p) => (p.ok ? { stimul: p.stim, produs: p.prod.map(Math.round), sablon: p.template, tragere: +p.pull.toFixed(2) } : { incomplet: `${p.taps}/${p.need}` })),
      atingeri: A.touch,
    };
  }

  // ============================================================
  //  Simulări (boți + om sintetic), fără telefon
  // ============================================================
  // Producem atingerile + datele de mișcare pentru o „persoană” sau un bot.

  return { summarize, analyze, verdictOf };
})();

// ---------- Intrarea unică ----------
// kind: 'breath' | 'pupil' | 'rhythm' | 'history'
function score(kind, data) {
  if (kind === 'breath') return CC.summarizeBreath(data);
  if (kind === 'pupil') return CC.summarizePupil(data);
  if (kind === 'rhythm') return Ritm.summarize(data);
  if (kind === 'history') return CC.compareTestHistory(data.testId, data.tel, data.hist, data.kind);
  throw new Error('tip necunoscut: ' + kind);
}

const KINDS = ['breath', 'pupil', 'rhythm', 'history'];
module.exports = { score, KINDS };
