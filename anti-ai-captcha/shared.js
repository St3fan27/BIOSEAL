'use strict';

/* ============================================================
   Cod comun pentru calculator (app.js) și telefon (phone.js).
   Script simplu (nu modul), ca să meargă și din file://.
   Expune `CC` global.

   1. Semnătură: telefonul legat are un secret primit prin QR.
      Rezultatul testului de senzori devine un cod scurt de 8 caractere,
      legat de nonce-ul sesiunii prin HMAC-SHA256 (deci nu poate fi
      refolosit sau falsificat fără secret).
   2. Analiza senzorilor: tremur fiziologic, reacții la comenzi
      aleatorii și consecvența fizică giroscop ↔ orientare.
   ============================================================ */
(function (root) {
  const CROCK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: fără I, L, O, U
  const SCORE_BITS = 7n, MAC_BITS = 33n;            // 7 + 33 = 40 biți = 8 caractere
  const enc = new TextEncoder();

  // ---------- Utilitare ----------
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const ramp = (v, lo, hi) => clamp01((v - lo) / (hi - lo));
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const median = (a) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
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
  async function macBits(secret, nonce, s) {
    const m = await hmac(secret, `cc1|${nonce}|${s}`);
    let v = 0n;
    for (const x of m.slice(0, 5)) v = (v << 8n) | BigInt(x);
    return v >> (40n - MAC_BITS);
  }
  async function makeCode(secret, nonce, score) {
    const s = Math.max(0, Math.min(100, Math.round(score * 100)));
    const v = (BigInt(s) << MAC_BITS) | (await macBits(secret, nonce, s));
    let out = '';
    for (let i = 7; i >= 0; i--) out += CROCK[Number((v >> BigInt(i * 5)) & 31n)];
    return out.slice(0, 4) + '-' + out.slice(4);
  }
  function parseCode(code) {
    const c = String(code).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (c.length !== 8) return null;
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
    const s = Number(v >> MAC_BITS);
    if (s > 100) return { ok: false, reason: 'mac' };
    const mac = v & ((1n << MAC_BITS) - 1n);
    return (await macBits(secret, nonce, s)) === mac ? { ok: true, score: s / 100 } : { ok: false, reason: 'mac' };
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
  // }
  const feature = (name, value, score, note) => ({ name, value, score: clamp01(score), note });

  function highPass(arr, win = 9) {
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const a = Math.max(0, i - (win >> 1)), b = Math.min(arr.length, i + (win >> 1) + 1);
      let s = 0;
      for (let j = a; j < b; j++) s += arr[j];
      out.push(arr[i] - s / (b - a));
    }
    return out;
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

  function analyzeTremor(still) {
    const f = [];
    if (still.length < 60) {
      f.push(feature('Tremur fiziologic', `${still.length} eșantioane`, 0.3, 'Prea puține date de la accelerometru.'));
      return f;
    }
    const hx = highPass(still.map((s) => s.ax)), hy = highPass(still.map((s) => s.ay)), hz = highPass(still.map((s) => s.az));
    const mag = hx.map((x, i) => Math.hypot(x, hy[i], hz[i]));
    const rms = Math.sqrt(avg(mag.map((m) => m * m)));

    let score, note;
    if (rms === 0) { score = 0; note = 'Semnal perfect plat, tipic pentru un emulator.'; }
    else if (rms < 0.004) { score = 0.1; note = 'Aproape niciun tremur. Telefonul pare așezat pe masă, nu ținut în mână.'; }
    else if (rms > 1.5) { score = 0.5; note = 'Mișcare prea puternică pentru „nemișcat”.'; }
    else { score = ramp(rms, 0.006, 0.03); note = score > 0.6 ? 'Micro-tremur specific unei mâini vii.' : 'Tremur slab.'; }
    f.push(feature('Tremur fiziologic', `${fmt(rms, 3)} m/s²`, score, note));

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
      rms === 0 ? 0 : inBand ? 0.5 + 0.5 * ramp(ratio, 0.4, 0.7) : 0.3,
      inBand ? 'Energie concentrată în banda tremurului fiziologic.' : 'Spectru atipic pentru o mână.'));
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
      medLat < 120 ? 'Reacție instantanee, imposibilă pentru un om.' : medLat > 3000 ? 'Reacție foarte lentă sau lipsă.' : 'Latență umană între vedere și mișcare.'));

    const fc = correct.filter(Boolean).length;
    f.push(feature('Comenzi aleatorii executate', `${fc}/${prompts.length}`, prompts.length ? fc / prompts.length : 0,
      fc === prompts.length ? 'Toate comenzile, imprevizibile, au fost executate corect.' : 'Unele comenzi au fost ratate sau executate greșit.'));

    if (hasGyro && consistent.length) {
      const fcs = consistent.filter(Boolean).length;
      f.push(feature('Consecvență giroscop ↔ orientare', `${fcs}/${consistent.length}`, fcs / consistent.length,
        fcs === consistent.length ? 'Rotația măsurată explică exact schimbarea de poziție, ca la un obiect fizic.' : 'Senzorii se contrazic, posibil semnale generate artificial.'));
    } else {
      f.push(feature('Consecvență giroscop ↔ orientare', 'fără giroscop', 0.5, 'Telefonul nu raportează rotația. Scor neutru.'));
    }
    return f;
  }

  const BODY_WEIGHTS = [0.3, 0.1, 0.2, 0.2, 0.2]; // tremur, frecvență, reacție, comenzi, fizică
  function analyzeBody(data) {
    const features = [...analyzeTremor(data.still), ...analyzePrompts(data.prompts, data.hasGyro)];
    const w = features.length === BODY_WEIGHTS.length ? BODY_WEIGHTS : features.map(() => 1);
    const wsum = w.reduce((a, b) => a + b, 0);
    const score = features.reduce((a, ft, i) => a + ft.score * w[i], 0) / wsum;
    return { score, features };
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
  function synthPhone(human) {
    const still = [];
    const ph = [rnd(0, 6), rnd(0, 6), rnd(0, 6)];
    const fq = rnd(8, 11);
    for (let i = 0; i < 240; i++) {
      const t = i * 16.7, s = t / 1000;
      const v = (k) => human
        ? 0.035 * Math.sin(2 * Math.PI * fq * s + ph[k]) + 0.008 * gauss() + 0.04 * Math.sin(2 * Math.PI * 0.4 * s + ph[k])
        : 0;
      still.push({ t, ax: v(0), ay: v(1), az: v(2) });
    }
    let t0 = 5000;
    const prompts = pickPrompts().map((p) => { const r = synthPrompt(p, human, t0); t0 += 3000; return r; });
    return { still, prompts, hasGyro: true };
  }

  root.CC = {
    cryptoReady, randomToken, makeCode, verifyCode, parseCode,
    PROMPTS, PROMPT, pickPrompts, analyzeBody,
    synthPhoneHuman: () => synthPhone(true),
    synthPhoneEmulator: () => synthPhone(false),
  };
})(typeof window !== 'undefined' ? window : globalThis);
