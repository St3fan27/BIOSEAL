'use strict';

/* ============================================================
   Cod comun pentru calculator (app.js) și telefon (phone.js).
   Script simplu (nu modul), ca să meargă și din file://.
   Expune `CC` global.

   1. Semnătură: telefonul legat are un secret primit prin QR.
      Rezultatul testului de senzori devine un cod de 12 caractere (scor + senzori funcționali + amprenta dispozitivului),
      legat de nonce-ul sesiunii prin HMAC-SHA256 (deci nu poate fi
      refolosit sau falsificat fără secret).
   2. Analiza senzorilor: tremur fiziologic, reacții la comenzi
      aleatorii și consecvența fizică giroscop ↔ orientare.
   ============================================================ */
(function (root) {
  const CROCK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: fără I, L, O, U
    const enc = new TextEncoder();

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

  // ---------- Criptografie ----------
  const b64url = (bytes) =>
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64url = (s) =>
    Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  const randomToken = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
  const cryptoReady = () => !!(root.crypto && root.crypto.subtle);

  async function hmac(secret, msg) {
    const key = await crypto.subtle.importKey('raw', fromB64url(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
  }
  // ---------- Cod de 12 caractere: scor + senzori + dispozitiv, semnat ----------
  // 60 de biți = scor (7) | senzori funcționali (5) | amprentă dispozitiv (16) | HMAC trunchiat (32)
  const CODE = { score: 7n, caps: 5n, dev: 16n, mac: 32n, chars: 12 };
  const CAPS = [
    { bit: 1, key: 'accel', name: 'accelerometru', required: true },
    { bit: 2, key: 'gyro', name: 'giroscop', required: false },
    { bit: 4, key: 'orient', name: 'orientare', required: true },
    { bit: 8, key: 'mic', name: 'microfon', required: false },
    { bit: 16, key: 'touch', name: 'zona de atingere', required: false },
  ];
  async function macBits(secret, nonce, s, caps, dev) {
    const m = await hmac(secret, `cc2|${nonce}|${s}|${caps}|${dev}`);
    return (BigInt(m[0]) << 24n) | (BigInt(m[1]) << 16n) | (BigInt(m[2]) << 8n) | BigInt(m[3]);
  }
  // info = { caps: număr 0–31, dev: { hw: 0–255, id: 0–255 } }
  async function makeCode(secret, nonce, score, info = {}) {
    const s = Math.max(0, Math.min(100, Math.round(score * 100)));
    const caps = (info.caps ?? 0) & 31;
    const dev = (((info.dev && info.dev.hw) ?? 0) & 255) << 8 | (((info.dev && info.dev.id) ?? 0) & 255);
    let v = BigInt(s);
    v = (v << CODE.caps) | BigInt(caps);
    v = (v << CODE.dev) | BigInt(dev);
    v = (v << CODE.mac) | (await macBits(secret, nonce, s, caps, dev));
    let out = '';
    for (let i = CODE.chars - 1; i >= 0; i--) out += CROCK[Number((v >> BigInt(i * 5)) & 31n)];
    return out.match(/.{4}/g).join('-');
  }
  function parseCode(code) {
    const c = String(code).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (c.length !== CODE.chars) return null;
    let v = 0n;
    for (const ch of c) {
      const i = CROCK.indexOf(ch);
      if (i < 0) return null;
      v = (v << 5n) | BigInt(i);
    }
    return v;
  }
  async function verifyCode(secret, nonce, code) {
    const v = parseCode(code);
    if (v == null) return { ok: false, reason: 'format' };
    const mac = v & ((1n << CODE.mac) - 1n);
    const dev = Number((v >> CODE.mac) & 0xffffn);
    const caps = Number((v >> (CODE.mac + CODE.dev)) & 31n);
    const s = Number(v >> (CODE.mac + CODE.dev + CODE.caps));
    if (s > 100) return { ok: false, reason: 'mac' };
    if ((await macBits(secret, nonce, s, caps, dev)) !== mac) return { ok: false, reason: 'mac' };
    return { ok: true, score: s / 100, caps, dev: { hw: dev >> 8, id: dev & 255 } };
  }
  const capsList = (caps) => CAPS.map((c) => ({ ...c, ok: !!(caps & c.bit) }));
  const missingRequired = (caps) => CAPS.filter((c) => c.required && !(caps & c.bit));

  // ---------- Amprenta dispozitivului (pe telefon) ----------
  // hw = rezumatul hardware-ului (model, ecran, procesor): rămâne la fel pe același telefon.
  // id = identificator aleator salvat în browser: se schimbă dacă se șterg datele sau se schimbă browserul.
  // Ambele au 8 biți: suficient ca să observăm o schimbare, prea puțin ca să identifice persoana.
  const fnv8 = (str) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return (h ^ (h >>> 8) ^ (h >>> 16) ^ (h >>> 24)) & 255;
  };
  function deviceTag() {
    let id = null;
    try {
      id = localStorage.getItem('cc_device_id');
      if (!id) { id = randomToken(8); localStorage.setItem('cc_device_id', id); }
    } catch { id = 'fara-stocare'; }
    const ua = navigator.userAgent || '';
    const model = (ua.match(/\(([^)]+)\)/) || [])[1] || ua; // ex. „Linux; Android 14; SM-S911B”
    const scr = [screen.width, screen.height].sort((a, b) => a - b).join('x');
    const hw = [model.replace(/[\d_.]+(?=[;)]|$)/g, ''), scr, window.devicePixelRatio, navigator.hardwareConcurrency, navigator.maxTouchPoints].join('|');
    return { hw: fnv8(hw), id: fnv8(id) };
  }

  // ---------- Comenzi aleatorii pentru telefon ----------
  const PROMPTS = [
    { id: 'left',  axis: 'gamma', sign: -1, arrow: '←', text: 'Înclină telefonul spre stânga' },
    { id: 'right', axis: 'gamma', sign: 1,  arrow: '→', text: 'Înclină telefonul spre dreapta' },
    { id: 'up',    axis: 'beta',  sign: 1,  arrow: '↑', text: 'Ridică telefonul vertical' },
    { id: 'down',  axis: 'beta',  sign: -1, arrow: '↓', text: 'Culcă telefonul spre orizontal' },
  ];
  const PROMPT = { count: 3, startDeg: 8, goalDeg: 20, timeoutMs: 5000 };

  // 3 comenzi, fără repetări consecutive, cu ambele axe reprezentate.
  function pickPrompts(n = PROMPT.count) {
    for (;;) {
      const out = [];
      while (out.length < n) {
        const p = PROMPTS[Math.floor(Math.random() * PROMPTS.length)];
        if (!out.length || out[out.length - 1].id !== p.id) out.push(p);
      }
      if (new Set(out.map((p) => p.axis)).size > 1) return out;
    }
  }

  // ---------- Analiza senzorilor ----------
  // data = {
  //   still:   [{t, ax, ay, az}]                      — telefonul ținut nemișcat ~4 s
  //   prompts: [{axis, sign, shownAt, samples: [{t, beta, gamma, rb, rg}]}]
  //   hasGyro: bool
  //   taps?:   { motion: [{t, z}], touches: [{t, x, y, area0, areaMax, force0, dur, trusted}], audio: [{t, rms, hf}] | null, phaseStart, phaseEnd }
  //   draw?:   { shape: [{x, y}], path: [{x, y, t}], shownMs }
  // }
  const feature = (name, value, score, note, w = 0) => ({ name, value, score: clamp01(score), note, w });

  function highPass(arr, win = 9) {
    const m = movingAvg(arr, win);
    return arr.map((v, i) => v - m[i]);
  }

  // Frecvența dominantă (DFT simplu, suficient pentru ~256 de eșantioane).
  function spectrum(x, fs) {
    const n = x.length, res = [];
    for (let f = 1; f <= fs / 2; f += 0.5) {
      let re = 0, im = 0;
      for (let i = 0; i < n; i++) {
        const a = 2 * Math.PI * f * i / fs;
        re += x[i] * Math.cos(a);
        im -= x[i] * Math.sin(a);
      }
      res.push({ f, p: re * re + im * im });
    }
    return res;
  }

  function analyzeEnv(still) {
    if (!still || still.length < 15) return { moving: false, vib: 0, sway: 0 };
    const xs = still.map((s) => s.ax), ys = still.map((s) => s.ay), zs = still.map((s) => s.az);
    const hx = highPass(xs, 9), hy = highPass(ys, 9), hz = highPass(zs, 9);
    const vib = rms(hx.map((x, i) => Math.hypot(x, hy[i], hz[i])));
    const mx = movingAvg(xs, 15), my = movingAvg(ys, 15), mz = movingAvg(zs, 15);
    const gx = avg(xs), gy = avg(ys), gz = avg(zs);
    const sway = rms(mx.map((x, i) => Math.hypot(x - gx, my[i] - gy, mz[i] - gz)));
    return { moving: vib > 0.15 || sway > 0.35, vib, sway };
  }

  function analyzeTremor(still, env) {
    const f = [];
    const moving = !!(env && env.moving);
    const wTrem = moving ? 0.15 * 0.3 : 0.15;
    const wFreq = moving ? 0.05 * 0.3 : 0.05;
    if (still.length < 60) {
      f.push(feature('Tremur fiziologic', `${still.length} eșantioane`, 0.3, 'Prea puține date de la accelerometru.', wTrem));
      return f;
    }
    const hx = highPass(still.map((s) => s.ax)), hy = highPass(still.map((s) => s.ay)), hz = highPass(still.map((s) => s.az));
    const mag = hx.map((x, i) => Math.hypot(x, hy[i], hz[i]));
    const r = rms(mag);

    let score, note;
    if (moving) {
      score = 0.5;
      note = 'Vibrațiile vehiculului acoperă tremurul; ponderea scade.';
    } else if (r === 0) { score = 0; note = 'Semnal perfect plat, tipic pentru un emulator.'; }
    else if (r < 0.004) { score = 0.1; note = 'Aproape niciun tremur. Telefonul pare așezat pe masă, nu ținut în mână.'; }
    else if (r > 1.5) { score = 0.5; note = 'Mișcare prea puternică pentru „nemișcat”.'; }
    else { score = ramp(r, 0.006, 0.03); note = score > 0.6 ? 'Micro-tremur specific unei mâini vii.' : 'Tremur slab.'; }
    f.push(feature('Tremur fiziologic', `${fmt(r, 3)} m/s²`, score, note, wTrem));

    // Tremurul fiziologic are de obicei o componentă de ~4–12 Hz.
    const dts = still.slice(1).map((s, i) => s.t - still[i].t).filter((d) => d > 0);
    const fs = 1000 / (median(dts) || 16.7);
    const sig = hx.slice(-256);
    const sp = spectrum(sig, fs);
    const total = sp.reduce((a, b) => a + b.p, 0) || 1;
    const band = sp.filter((b) => b.f >= 3 && b.f <= 14).reduce((a, b) => a + b.p, 0);
    const peak = sp.reduce((a, b) => (b.p > a.p ? b : a), sp[0]);
    const ratio = band / total;
    const inBand = peak.f >= 3 && peak.f <= 14;
    f.push(feature('Frecvența tremurului', `vârf ${fmt(peak.f)} Hz · ${Math.round(ratio * 100)}% în 3–14 Hz`,
      r === 0 ? 0 : inBand ? 0.5 + 0.5 * ramp(ratio, 0.4, 0.7) : 0.3,
      inBand ? 'Energie concentrată în banda tremurului fiziologic.' : 'Spectru atipic pentru o mână.', wFreq));
    return f;
  }

  function analyzePrompts(prompts, hasGyro) {
    const lat = [], correct = [], consistent = [];
    for (const p of prompts) {
      const S = p.samples;
      if (S.length < 3) { lat.push(PROMPT.timeoutMs); correct.push(false); continue; }
      const base = S[0][p.axis];
      const moveIdx = S.findIndex((s) => Math.abs(s[p.axis] - base) > PROMPT.startDeg);
      if (moveIdx < 0) { lat.push(PROMPT.timeoutMs); correct.push(false); continue; }
      lat.push(S[moveIdx].t - p.shownAt);
      correct.push(Math.sign(S[moveIdx][p.axis] - base) === p.sign);

      // Fizică: rotația integrată din giroscop trebuie să explice schimbarea de orientare.
      if (hasGyro) {
        const rk = p.axis === 'beta' ? 'rb' : 'rg';
        let integ = 0;
        for (let i = 1; i < S.length; i++) {
          const r = S[i][rk];
          if (r != null) integ += r * (S[i].t - S[i - 1].t) / 1000;
        }
        const delta = S[S.length - 1][p.axis] - base;
        let ratio = Math.abs(delta) > 1 ? integ / delta : 0;
        if (Math.abs(ratio) > 0.008 && Math.abs(ratio) < 0.03) ratio *= 180 / Math.PI; // unele Android raportează rad/s
        consistent.push(ratio > 0.5 && ratio < 1.8);
      }
    }

    const f = [];
    const medLat = median(lat);
    let latScore = medLat < 120 ? 0.05 : ramp(medLat, 120, 320);
    if (medLat > 3000) latScore *= 0.5;
    f.push(feature('Timp de reacție la comenzi', `${Math.round(medLat)} ms`, latScore,
      medLat < 120 ? 'Reacție instantanee, imposibilă pentru un om.' : medLat > 3000 ? 'Reacție foarte lentă sau lipsă.' : 'Latență umană între vedere și mișcare.', 0.10));

    const fc = correct.filter(Boolean).length;
    f.push(feature('Comenzi aleatorii executate', `${fc}/${prompts.length}`, prompts.length ? fc / prompts.length : 0,
      fc === prompts.length ? 'Toate comenzile, imprevizibile, au fost executate corect.' : 'Unele comenzi au fost ratate sau executate greșit.', 0.10));

    if (hasGyro && consistent.length) {
      const fcs = consistent.filter(Boolean).length;
      f.push(feature('Consecvență giroscop ↔ orientare', `${fcs}/${consistent.length}`, fcs / consistent.length,
        fcs === consistent.length ? 'Rotația măsurată explică exact schimbarea de poziție, ca la un obiect fizic.' : 'Senzorii se contrazic, posibil semnale generate artificial.', 0.10));
    } else {
      f.push(feature('Consecvență giroscop ↔ orientare', 'fără giroscop', 0.5, 'Telefonul nu raportează rotația. Scor neutru.', 0.10));
    }
    return f;
  }

  // ---------- Newton (Touch + Accelerometru Z + Microfon palmă/masă) ----------
  function analyzeTaps(taps, env) {
    const f = [];
    const touches = (taps && taps.touches) || [];
    const motion = (taps && taps.motion) || [];
    const durS = taps ? Math.max(0.1, ((taps.phaseEnd || 0) - (taps.phaseStart || 0)) / 1000) : 0;

    // 1. Recul pe axa Z
    const preRmsList = [];
    let recoilDone = false;
    if (!touches.length || motion.length < Math.max(10, 6 * durS)) {
      f.push(feature('Recul fizic (axa Z)', `${touches.length} atingeri`, 0.4, 'Date insuficiente de la atingere sau accelerometru.', 0.15));
      recoilDone = true;
    } else if (touches.some((tc) => tc.trusted === false)) {
      f.push(feature('Recul fizic (axa Z)', 'injectat', 0, 'Atingeri injectate din software (isTrusted = false).', 0.15));
      recoilDone = true;
    }

    const zs = motion.map((m) => m.z);
    const ma = movingAvg(zs, 5);
    const hp = zs.map((z, i) => z - ma[i]);
    const flatMotion = hp.length > 0 && hp.every((v) => v === 0);

    const windowSnr = (T) => {
      const pre = [];
      for (let i = 0; i < motion.length; i++) {
        const dt = motion[i].t - T;
        if (dt >= -200 && dt <= -20) pre.push(hp[i]);
      }
      const preRms = Math.max(rms(pre), 0.002);
      let peak = 0, peakT = T;
      for (let i = 0; i < motion.length; i++) {
        const dt = motion[i].t - T;
        if (dt >= 0 && dt <= 100) {
          const a = Math.abs(hp[i]);
          if (a > peak) { peak = a; peakT = motion[i].t; }
        }
      }
      return { preRms, peak, lat: peakT - T, snr: peak / preRms };
    };

    for (const tc of touches) preRmsList.push(windowSnr(tc.t).preRms);

    if (!recoilDone) {
      if (flatMotion) {
        f.push(feature('Recul fizic (axa Z)', 'semnal plat', 0, 'Semnal plat, tipic pentru un emulator.', 0.15));
      } else {
        const ctrlSnrs = [];
        const lo = (taps.phaseStart || motion[0].t) + 250;
        const hi = (taps.phaseEnd || motion[motion.length - 1].t) - 150;
        if (hi > lo) {
          for (let tries = 0; tries < 200 && ctrlSnrs.length < 20; tries++) {
            const ct = rnd(lo, hi);
            if (touches.every((tc) => Math.abs(tc.t - ct) >= 250)) ctrlSnrs.push(windowSnr(ct).snr);
          }
        }
        const thr = ctrlSnrs.length >= 5 ? percentile(ctrlSnrs, 0.9) : 2.5;
        const snrs = [];
        let detected = 0;
        for (const tc of touches) {
          const r = windowSnr(tc.t);
          snrs.push(r.snr);
          if (r.snr > Math.max(2, thr * 1.1) && r.lat >= 0 && r.lat <= 100) detected++;
        }
        const frac = detected / touches.length;
        const sc = ramp(frac, 0.2, 0.6);
        f.push(feature('Recul fizic (axa Z)',
          `${detected}/${touches.length} atingeri cu recul · SNR median ${fmt(median(snrs), 1)} · prag ${fmt(thr, 1)}`,
          sc,
          detected > 0 ? 'Degetul transmite un impuls fizic măsurabil spre spatele telefonului.' : 'Lipsă de recul pe axa Z la atingerea ecranului.',
          0.15));
      }
    }

    // 2. Suprafața de contact (radiusX * radiusY)
    if (!touches.length) {
      f.push(feature('Suprafața de contact', '0 atingeri', 0.4, 'Date insuficiente.', 0.07));
    } else {
      const areas = touches.map((tc) => tc.area0).filter((a) => a > 0);
      if (!areas.length) {
        f.push(feature('Suprafața de contact', 'indisponibilă', 0.5, 'Browserul nu raportează raza atingerii.', 0.07));
      } else {
        const areaCV = cv(areas);
        const flats = touches.filter((tc) => tc.area0 > 0).map((tc) => (tc.areaMax || tc.area0) / tc.area0);
        const flat = median(flats);
        let sc = areaCV === 0 && flat <= 1 ? 0.1 : Math.max(ramp(areaCV, 0.02, 0.12), ramp(flat - 1, 0.01, 0.10));
        const medDur = median(touches.map((tc) => tc.dur || 0));
        let note = sc > 0.5 ? 'Pernița degetului se aplatizează și variază natural între atingeri.' : 'Suprafață de contact rigidă sau identică.';
        if (medDur < 15) { sc *= 0.3; note = 'Contact instantaneu, atipic pentru un deget.'; }
        f.push(feature('Suprafața de contact', `CV ${fmt(areaCV, 2)} · aplatizare ×${fmt(flat, 2)}`, sc, note, 0.07));
      }
    }

    // 3. Palmă vs. masă (microfon + tremor pre-tap)
    const holdRms = preRmsList.length ? median(preRmsList) : 0;
    const moving = !!(env && env.moving);
    if (preRmsList.length && holdRms < 0.004 && !moving) {
      f.push(feature('Palmă vs. masă (microfon)', `suport rigid (${fmt(holdRms, 3)} m/s²)`, 0.1,
        'Telefonul pare sprijinit pe o suprafață rigidă, nu ținut în palmă.', 0.08));
    } else if (!taps || !taps.audio || !taps.audio.length) {
      f.push(feature('Palmă vs. masă (microfon)', 'fără microfon', 0.5, 'Microfon indisponibil. Scor neutru.', 0.08));
    } else if (!touches.length) {
      f.push(feature('Palmă vs. masă (microfon)', '0 atingeri', 0.4, 'Date insuficiente.', 0.08));
    } else {
      const au = taps.audio;
      const palms = [];
      for (const tc of touches) {
        const T = tc.t;
        const preA = au.filter((b) => b.t >= T - 400 && b.t <= T - 50).map((b) => b.rms);
        const floor = Math.max(1e-5, preA.length ? median(preA) : 1e-5);
        const postA = au.filter((b) => b.t >= T - 20 && b.t <= T + 120);
        if (!postA.length) { palms.push(0.5); continue; }
        let pkBlock = postA[0];
        for (const b of postA) if (b.rms > pkBlock.rms) pkBlock = b;
        const snrA = pkBlock.rms / floor;
        const hfA = pkBlock.hf;
        const ringBlocks = au.filter((b) => b.t >= T && b.t <= T + 200 && b.rms > 2 * floor).length;
        const ring = ringBlocks * 10.7;
        const hard = Math.min(1, ramp(snrA, 4, 15) * ramp(hfA, 0.3, 0.8) + (ring > 60 ? 0.2 : 0));
        const palm = snrA < 1.3 ? (floor > 0.03 ? 0.5 : 0.7) : (1 - hard);
        palms.push(palm);
      }
      let sc = avg(palms);
      if (preRmsList.length && holdRms < 0.006) sc *= 0.5;
      f.push(feature('Palmă vs. masă (microfon)', `${Math.round(sc * 100)}% amortizat`, sc,
        'O atingere pe un telefon ținut în palmă e amortizată (puțină energie înaltă, ecou scurt), iar pe masă se aude un „clic” dur, cu ecou.', 0.08));
    }
    return f;
  }

  // ---------- Propriocepție (Desenează pe întuneric) ----------
  function makeShape() {
    for (let attempt = 0; attempt < 500; attempt++) {
      const n = Math.random() < 0.5 ? 6 : 7;
      const step = (2 * Math.PI) / n;
      const angles = [];
      for (let i = 0; i < n; i++) angles.push(i * step + rnd(-0.35, 0.35) * step);
      angles.sort((a, b) => a - b);

      const radii = [];
      for (let i = 0; i < n; i++) radii.push(rnd(0.45, 1.0));
      let diffs = 0;
      for (let i = 0; i < n; i++) if (Math.abs(radii[i] - radii[(i + 1) % n]) >= 0.2) diffs++;
      if (diffs < Math.floor(n / 2)) continue;

      const rot = rnd(0, 2 * Math.PI);
      const pts = angles.map((a, i) => ({ x: radii[i] * Math.cos(a + rot), y: radii[i] * Math.sin(a + rot) }));

      let ok = true;
      for (let i = 0; i < n; i++) {
        const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
        const v1x = p0.x - p1.x, v1y = p0.y - p1.y;
        const v2x = p2.x - p1.x, v2y = p2.y - p1.y;
        const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
        if (l1 < 0.35 || l2 < 0.35) { ok = false; break; }
        const cosA = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
        const deg = Math.acos(cosA) * 180 / Math.PI;
        if (deg < 25) { ok = false; break; }
      }
      if (ok) return pts;
    }
    // Fallback sigur dacă s-ar atinge limita
    return [0, 1, 2, 3, 4, 5].map((i) => {
      const r = i % 2 === 0 ? 0.9 : 0.5;
      const a = (2 * Math.PI * i) / 6;
      return { x: r * Math.cos(a), y: r * Math.sin(a) };
    });
  }

  function resamplePath(pts, N) {
    if (pts.length < 2) return Array.from({ length: N }, () => ({ x: pts[0].x, y: pts[0].y }));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    const total = cum[cum.length - 1] || 1;
    const out = [];
    let j = 0;
    for (let k = 0; k < N; k++) {
      const target = (k / (N - 1)) * total;
      while (j < cum.length - 2 && cum[j + 1] < target) j++;
      const seg = cum[j + 1] - cum[j];
      const u = seg > 0 ? (target - cum[j]) / seg : 0;
      out.push({ x: pts[j].x + u * (pts[j + 1].x - pts[j].x), y: pts[j].y + u * (pts[j + 1].y - pts[j].y) });
    }
    return out;
  }

  function procrustesError(shape, path) {
    const N = 96;
    const closed = [...shape, shape[0]];
    const S0 = resamplePath(closed, N);
    const D0 = resamplePath(path, N);
    const center = (arr) => {
      const mx = avg(arr.map((p) => p.x)), my = avg(arr.map((p) => p.y));
      return arr.map((p) => ({ x: p.x - mx, y: p.y - my }));
    };
    const Dc = center(D0);
    const denD = Dc.reduce((s, p) => s + p.x * p.x + p.y * p.y, 0) || 1;
    const Sfwd = center(S0);
    const Srev = [...Sfwd].reverse();
    let best = Infinity;

    for (const T of [Sfwd, Srev]) {
      const denT = Math.sqrt(T.reduce((s, p) => s + p.x * p.x + p.y * p.y, 0) / N) || 1;
      for (let s = 0; s < N; s += 2) {
        let re = 0, im = 0;
        for (let i = 0; i < N; i++) {
          const d = Dc[i], t = T[(i + s) % N];
          // conj(d) * t = (dx - i dy)(tx + i ty) = (dx*tx + dy*ty) + i(dx*ty - dy*tx)
          re += d.x * t.x + d.y * t.y;
          im += d.x * t.y - d.y * t.x;
        }
        const cr = re / denD, ci = im / denD;
        let errSum = 0;
        for (let i = 0; i < N; i++) {
          const d = Dc[i], t = T[(i + s) % N];
          const px = cr * d.x - ci * d.y, py = cr * d.y + ci * d.x;
          errSum += (t.x - px) ** 2 + (t.y - py) ** 2;
        }
        const err = Math.sqrt(errSum / N) / denT;
        if (err < best) best = err;
      }
    }
    return best;
  }

  function analyzeDraw(draw, env) {
    const f = [];
    if (!draw || !draw.path || draw.path.length < 10 || !draw.shape || draw.shape.length < 3) {
      f.push(feature('Asemănarea cu forma', 'lipsă', 0.2, 'Nu a desenat.', 0.08));
      f.push(feature('Închiderea formei', 'lipsă', 0.2, 'Nu a desenat.', 0.06));
      f.push(feature('Încetinirea în colțuri', 'lipsă', 0.2, 'Nu a desenat.', 0.06));
      return f;
    }
    const path = draw.path;
    const moving = !!(env && env.moving);

    // 1. Asemănare Procrustes
    const err = procrustesError(draw.shape, path);
    const hi1 = moving ? 0.50 : 0.40, hi2 = moving ? 0.75 : 0.65;
    let simScore, simNote;
    if (err < 0.03) { simScore = 0.1; simNote = 'Prea perfect, coordonate copiate.'; }
    else if (err < 0.08) { simScore = 0.1 + 0.9 * ramp(err, 0.03, 0.08); simNote = 'Acuratețe umană ridicată.'; }
    else if (err <= hi1) { simScore = 1; simNote = 'Derivă naturală din memoria musculară.'; }
    else if (err <= hi2) { simScore = 1 - 0.9 * ramp(err, hi1, hi2); simNote = 'Abatere mare față de forma arătată.'; }
    else { simScore = 0.1; simNote = 'Formă total diferită.'; }
    f.push(feature('Asemănarea cu forma', `eroare ${fmt(err, 2)}`, simScore, simNote, 0.08));

    // 2. Închiderea formei
    const xs = path.map((p) => p.x), ys = path.map((p) => p.y);
    const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
    const gap = Math.hypot(path[path.length - 1].x - path[0].x, path[path.length - 1].y - path[0].y) / diag;
    let closeScore;
    if (gap < 0.02) closeScore = 0.15;
    else if (gap < 0.06) closeScore = 0.15 + 0.85 * ramp(gap, 0.02, 0.06);
    else if (gap <= 0.35) closeScore = 1;
    else if (gap <= 0.60) closeScore = 1 - 0.7 * ramp(gap, 0.35, 0.60);
    else closeScore = 0.3;
    f.push(feature('Închiderea formei', `${Math.round(gap * 100)}%`, closeScore,
      gap < 0.02 ? 'Închidere aproape geometrică fără feedback vizual.' : gap <= 0.35 ? 'Eroare de închidere tipică desenului pe întuneric.' : 'Desenul a rămas mult prea deschis.', 0.06));

    // 3. Încetinirea în colțuri
    const sm = path.map((_, i) => {
      const a = Math.max(0, i - 1), b = Math.min(path.length - 1, i + 1);
      let sx = 0, sy = 0;
      for (let j = a; j <= b; j++) { sx += path[j].x; sy += path[j].y; }
      return { x: sx / (b - a + 1), y: sy / (b - a + 1), t: path[i].t };
    });
    const speeds = [], curvPairs = [];
    for (let i = 1; i < sm.length; i++) {
      const dt = sm[i].t - sm[i - 1].t;
      if (dt > 0) speeds[i] = Math.hypot(sm[i].x - sm[i - 1].x, sm[i].y - sm[i - 1].y) / dt;
    }
    for (let i = 3; i < sm.length - 3; i++) {
      const v1x = sm[i].x - sm[i - 3].x, v1y = sm[i].y - sm[i - 3].y;
      const v2x = sm[i + 3].x - sm[i].x, v2y = sm[i + 3].y - sm[i].y;
      const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      if (l1 > 1e-4 && l2 > 1e-4 && speeds[i] != null) {
        const cosA = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
        curvPairs.push({ k: Math.acos(cosA), v: speeds[i] });
      }
    }
    const validSpeeds = speeds.filter((v) => v != null && v > 0);
    let cornerScore = 0.5, ratio = 1;
    if (curvPairs.length >= 6 && validSpeeds.length >= 6) {
      curvPairs.sort((a, b) => b.k - a.k);
      const topN = Math.max(1, Math.ceil(curvPairs.length * 0.15));
      const vCorner = median(curvPairs.slice(0, topN).map((c) => c.v));
      const vAll = median(validSpeeds) || 1e-6;
      ratio = vCorner / vAll;
      cornerScore = Math.max(0.1, 1 - ramp(ratio, 0.6, 0.95));
      if (path[path.length - 1].t - path[0].t < 500) cornerScore *= 0.3;
    }
    f.push(feature('Încetinirea în colțuri', `raport ${fmt(ratio, 2)}`, cornerScore,
      ratio < 0.8 ? 'Mâna încetinește natural la schimbările de direcție.' : 'Viteză uniformă în colțuri, atipic pentru o mână.', 0.06));

    return f;
  }

  function analyzeBody(data) {
    const env = analyzeEnv(data.still);
    const features = [
      ...analyzeTremor(data.still, env),
      ...analyzePrompts(data.prompts, data.hasGyro),
      ...(data.taps ? analyzeTaps(data.taps, env) : []),
      ...(data.draw ? analyzeDraw(data.draw, env) : []),
      feature('Mediu', env.moving ? 'vehicul / mers detectat' : 'calm', env.moving ? 0.5 : 1,
        `vibrații ${fmt(env.vib, 2)} m/s² · balans ${fmt(env.sway, 2)} m/s²`, 0),
    ];
    let wsum = 0, ssum = 0;
    for (const ft of features) {
      if (ft.w > 0) { wsum += ft.w; ssum += ft.score * ft.w; }
    }
    const score = wsum > 0 ? ssum / wsum : 0;
    return { score, features, env };
  }

  // ---------- Date sintetice pentru demo și teste ----------
  function synthPrompt(p, human, t0) {
    const samples = [];
    const base = p.axis === 'beta' ? 45 + rnd(-5, 5) : rnd(-4, 4);
    const latency = human ? rnd(330, 800) : 35;
    const dur = human ? rnd(450, 800) : 1;
    let prev = base;
    for (let t = 0; t <= latency + dur + 250; t += 16.7) {
      const k = human ? 1 / (1 + Math.exp(-((t - latency - dur / 2) / (dur / 8)))) : (t >= latency ? 1 : 0);
      const ang = base + p.sign * 30 * k + (human ? gauss() * 0.25 : 0);
      const rate = human ? (ang - prev) / 0.0167 + gauss() * 2 : 0; // emulatorul schimbă orientarea fără rotație
      prev = ang;
      samples.push({ t: t0 + t, beta: p.axis === 'beta' ? ang : 45, gamma: p.axis === 'gamma' ? ang : 0,
        rb: p.axis === 'beta' ? rate : 0, rg: p.axis === 'gamma' ? rate : 0 });
    }
    return { axis: p.axis, sign: p.sign, shownAt: t0, samples };
  }

  function synthTaps(human, vehicle) {
    const tapTimes = [];
    let tt = 600;
    for (let i = 0; i < 5; i++) { tapTimes.push(tt); tt += rnd(700, 1100); }
    const amps = tapTimes.map(() => rnd(0.3, 0.9));

    const motion = [];
    for (let t = 0; t <= 6000; t += 16.7) {
      let z = human ? gauss() * 0.02 : 0;
      if (human) {
        for (let i = 0; i < tapTimes.length; i++) {
          const dt = t - tapTimes[i];
          if (dt >= 10 && dt <= 70) z += amps[i] * Math.exp(-(dt - 10) / 15);
        }
        if (vehicle) z += 0.5 * Math.sin(2 * Math.PI * 1.5 * (t / 1000)) + 0.3 * gauss();
      }
      motion.push({ t, z });
    }

    const touches = tapTimes.map((T) => {
      if (human) {
        const area0 = rnd(50, 110);
        return { t: T, x: rnd(60, 280), y: rnd(100, 420), area0, areaMax: area0 * rnd(1.08, 1.35), force0: rnd(0.2, 0.6), dur: rnd(70, 160), trusted: true };
      }
      return { t: T, x: 150, y: 200, area0: 1, areaMax: 1, force0: 0, dur: 0, trusted: true };
    });

    const audio = [];
    const baseFloor = vehicle ? 0.04 : 0.002;
    for (let t = 0; t <= 6000; t += 10.7) {
      if (human) {
        let r = Math.max(1e-4, baseFloor * (1 + 0.2 * gauss()));
        let hf = 0.25;
        for (const T of tapTimes) {
          const dt = t - T;
          if (dt >= 0 && dt <= 35) {
            r = Math.max(r, baseFloor + rnd(0.008, 0.015) * Math.exp(-dt / 20));
            hf = rnd(0.2, 0.4);
          }
        }
        audio.push({ t, rms: r, hf });
      } else {
        audio.push({ t, rms: 0.002, hf: 0.5 });
      }
    }

    return { motion, touches, audio, phaseStart: 0, phaseEnd: 6000 };
  }

  function synthDraw(human) {
    const shape = makeShape();
    const n = shape.length;
    const path = [];
    if (human) {
      const startK = Math.floor(Math.random() * n);
      const rot = rnd(-12, 12) * Math.PI / 180;
      const scale = rnd(0.85, 1.1);
      const dur = rnd(2500, 4500);
      const segDur = dur / n;
      let driftX = 0, driftY = 0;
      const drifts = [{ x: 0, y: 0 }];
      for (let i = 1; i <= n; i++) {
        driftX += gauss() * 0.06;
        driftY += gauss() * 0.06;
        drifts.push({ x: driftX, y: driftY });
      }
      const xform = (p) => ({
        x: scale * (p.x * Math.cos(rot) - p.y * Math.sin(rot)),
        y: scale * (p.x * Math.sin(rot) + p.y * Math.cos(rot)),
      });
      const verts = [];
      for (let i = 0; i <= n; i++) {
        const base = xform(shape[(startK + i) % n]);
        verts.push({ x: base.x + drifts[i].x, y: base.y + drifts[i].y });
      }
      for (let t = 0; t <= dur; t += 16) {
        const seg = Math.min(n - 1, Math.floor(t / segDur));
        const tau = Math.min(1, (t - seg * segDur) / segDur);
        const s = 10 * tau ** 3 - 15 * tau ** 4 + 6 * tau ** 5; // minimum-jerk: încetinește la colțuri
        const a = verts[seg], b = verts[seg + 1];
        path.push({
          x: a.x + (b.x - a.x) * s + gauss() * 0.004,
          y: a.y + (b.y - a.y) * s + gauss() * 0.004,
          t,
        });
      }
      // Ajustăm capătul pentru o eroare de închidere umană (10–25% din diagonală)
      const xs = path.map((p) => p.x), ys = path.map((p) => p.y);
      const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
      const gapAng = rnd(0, 2 * Math.PI);
      const gapLen = rnd(0.10, 0.25) * diag;
      const last = path[path.length - 1];
      last.x = path[0].x + gapLen * Math.cos(gapAng);
      last.y = path[0].y + gapLen * Math.sin(gapAng);
      return { shape, path, shownMs: 2000 };
    }
    // Emulator: forma exactă, viteză constantă, 1.2 s, închidere 0
    const dur = 1200, segDur = dur / n;
    for (let t = 0; t <= dur; t += 16) {
      const seg = Math.min(n - 1, Math.floor(t / segDur));
      const tau = (t - seg * segDur) / segDur;
      const a = shape[seg], b = shape[(seg + 1) % n];
      path.push({ x: a.x + (b.x - a.x) * tau, y: a.y + (b.y - a.y) * tau, t });
    }
    path[path.length - 1].x = path[0].x;
    path[path.length - 1].y = path[0].y;
    return { shape, path, shownMs: 2000 };
  }

  function synthDrawNoisyBot() {
    const shape = makeShape();
    const n = shape.length, dur = 2000, segDur = dur / n;
    const noisyVerts = shape.map((p) => ({ x: p.x + gauss() * 0.05, y: p.y + gauss() * 0.05 }));
    const path = [];
    for (let t = 0; t <= dur; t += 16) {
      const seg = Math.min(n - 1, Math.floor(t / segDur));
      const tau = (t - seg * segDur) / segDur;
      const a = noisyVerts[seg], b = noisyVerts[(seg + 1) % n];
      path.push({
        x: a.x + (b.x - a.x) * tau,
        y: a.y + (b.y - a.y) * tau,
        t,
      });
    }
    path[path.length - 1].x = path[0].x;
    path[path.length - 1].y = path[0].y;
    return { shape, path, shownMs: 2000 };
  }

  function synthPhone(human, opts = {}) {
    const vehicle = !!(opts && opts.vehicle);
    const still = [];
    const ph = [rnd(0, 6), rnd(0, 6), rnd(0, 6)];
    const fq = rnd(8, 11);
    for (let i = 0; i < 240; i++) {
      const t = i * 16.7, s = t / 1000;
      const v = (k) => human
        ? 0.035 * Math.sin(2 * Math.PI * fq * s + ph[k]) + 0.008 * gauss() + 0.04 * Math.sin(2 * Math.PI * 0.4 * s + ph[k])
        : 0;
      const veh = human && vehicle ? 0.5 * Math.sin(2 * Math.PI * 1.5 * s) + 0.3 * gauss() : 0;
      still.push({ t, ax: v(0) + veh, ay: v(1) + veh, az: v(2) + veh });
    }
    let t0 = 5000;
    const prompts = pickPrompts().map((p) => { const r = synthPrompt(p, human, t0); t0 += 3000; return r; });
    const taps = synthTaps(human, vehicle);
    const draw = synthDraw(human);
    return { still, prompts, hasGyro: true, taps, draw };
  }

  root.CC = {
    cryptoReady, randomToken, makeCode, verifyCode, parseCode,
    CAPS, capsList, missingRequired, deviceTag,
    PROMPTS, PROMPT, pickPrompts, makeShape, analyzeEnv, analyzeTaps, analyzeDraw, analyzeBody,
    synthPhoneHuman: (o) => synthPhone(true, o),
    synthPhoneEmulator: (o) => synthPhone(false, o),
    synthDrawNoisyBot,
  };
})(typeof window !== 'undefined' ? window : globalThis);
