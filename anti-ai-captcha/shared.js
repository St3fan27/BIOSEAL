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
  // ---------- Registru modular de teste (1 pe verificare, ciclare automată) ----------
  // Momentan doar testul cu aburul (`breath`) este activ; celelalte module rămân separate pentru extindere.
  const TESTS = [
    // ready = are implementare în fluxul modular (laptop și/sau telefon); active = implicit în ciclu
    { id: 'breath', name: 'Testul aburirii (Condens termodinamic)', short: 'Aburire cameră', duration: '~15 s', active: true, ready: true, where: 'laptop + telefon', zone: 'mouth' },
    { id: 'newton', name: 'Legea a III-a a lui Newton (Touch + Recul Z)', short: 'Newton', duration: '~6 s', active: false, ready: false, where: 'telefon', zone: 'hand' },
    { id: 'iris', name: 'Ochi viu (reflex pupilar la lumină)', short: 'Ochi viu', duration: '~12 s', active: true, ready: true, where: 'laptop + telefon', zone: 'eyes' },
    { id: 'rhythm', name: 'Ritm tactil (vibrație / sunet + atingeri)', short: 'Ritm', duration: '~25 s', active: true, ready: true, where: 'telefon', phoneOnly: true, zone: 'hand' },
  ];
  // Adminul poate activa/dezactiva testele în ciclu (salvat în browser, peste valorile implicite).
  const TEST_STATE_KEY = 'cc_tests_active';
  const testOverrides = () => { try { return JSON.parse(localStorage.getItem(TEST_STATE_KEY)) || {}; } catch { return {}; } };
  const isTestActive = (t) => !!t.ready && (testOverrides()[t.id] ?? t.active);
  function setTestActive(id, on) {
    const o = testOverrides();
    o[id] = !!on;
    try { localStorage.setItem(TEST_STATE_KEY, JSON.stringify(o)); } catch { /* ignorat */ }
  }
  const testById = (id) => TESTS.find((t) => t.id === id) || null;
  const readyTests = () => TESTS.filter((t) => t.ready);
  const activeTests = () => {
    const list = TESTS.filter(isTestActive);
    return list.length ? list : TESTS.filter((t) => t.ready).slice(0, 1); // cel puțin un test rămâne activ
  };
  const pickNextTest = (cursor = 0) => {
    const list = activeTests();
    return list[Math.abs(Math.floor(cursor || 0)) % list.length] || TESTS[0];
  };
  const pickRandomTest = (excludeId = null) => {
    const all = readyTests();
    const pool = excludeId ? all.filter((t) => t.id !== excludeId) : all;
    const list = pool.length ? pool : all;
    return list[Math.floor(Math.random() * list.length)] || TESTS[0];
  };

  // ---------- Instrucțiuni detaliate înainte de fiecare test ----------
  const TEST_GUIDES = {
    breath: {
      title: 'Cum efectuezi Testul aburirii camerei',
      duration: '~15 secunde',
      principle: 'Măsoară condensul termodinamic al aerului cald și umed din plămâni (~36 °C) pe lentila mai rece și curba exponențială de evaporare.',
      prep: 'Asigură lumină normală în încăpere și verifică să nu fie nimic pe lentila camerei frontale.',
      steps: [
        { title: 'Calibrare (1,5 s)', text: 'Ține camera normal la ~20–30 cm în față fără să o acoperi, ca aplicația să măsoare claritatea și luminozitatea de bază.' },
        { title: 'Așteaptă semnalul aleatoriu', text: 'Pregătește-te să apropii gura de lentilă, dar nu sufla încă până nu apare comanda pe ecran.' },
        { title: 'La comanda „HAAA!” (~2 s)', text: 'Apropie gura la ~5 cm de lentilă și expiră aer CALD cu gura larg deschisă („haaa”, exact ca atunci când aburești ochelarii), continuu cel puțin 2 secunde.' },
        { title: 'Evaporare (2–5 s)', text: 'Retrage-te și așteaptă nemișcat ca aburul să se evapore singur. Vei vedea curba de revenire în timp real.' },
      ],
      donts: [
        'Nu sufla cu buzele țuguiate („fuuu”) — aerul se răcește prin expansiune și nu aburește lentila.',
        'Nu atinge și nu șterge lentila cu degetul în timpul testului.',
      ],
    },
    iris: {
      title: 'Cum efectuezi Testul „Ochi viu” (reflex pupilar)',
      duration: '~12 secunde',
      principle: 'Măsoară reflexul involuntar al pupilei la lumină și întuneric, plus consistența culorii irisului tău față de testele anterioare.',
      prep: 'Lumina din încăpere contează: testul măsoară cât din lumina de pe ochi vine de la ecran și își adaptează pragurile. Dacă ecranul aduce sub ~12% din lumină (cameră foarte luminoasă), reflexul nu se poate măsura și ți se cere reluarea. Pune luminozitatea ecranului la MAXIM (100%), micșorează lumina din cameră dacă poți și întoarce-te cu spatele la fereastră sau la becuri puternice. Dacă porți ochelari cu reflexii puternice pe lentilă, înclină ușor capul sau scoate-i pe durata testului.',
      steps: [
        { title: 'Încadrare și calibrare (1,5 s)', text: 'Adu UN SINGUR OCHI în centrul imaginii, la ~10–15 cm de cameră, încă din primele secunde, și privește drept în lentilă.' },
        { title: 'Stabilizare înainte de flash', text: 'Rămâi nemișcat în poziție ca expunerea camerei să se blocheze corect pe ochi și iris.' },
        { title: 'Flash alb (1,4 s)', text: 'Ecranul se face complet alb la un moment aleatoriu. Ține ochiul deschis, fără să clipești, pentru a surprinde contracția pupilei.' },
        { title: 'Ecran negru (1,4 s)', text: 'Ecranul se întunecă brusc pentru a măsura dilatarea pupilei la întuneric.' },
      ],
      donts: [
        'Nu mișca telefonul sau capul între calibrare și flash.',
        'Nu face testul cu o lampă sau fereastră puternică bătând direct în față.',
      ],
    },
    rhythm: {
      title: 'Cum efectuezi Testul cu ritm tactil și auditiv',
      duration: '~25 secunde (pe telefon)',
      principle: 'Măsoară anticiparea umană a bătăilor, corecția treptată după o mică schimbare de ritm, simplificarea din memorie și șocul fizic al degetului în palmă.',
      prep: 'Ține telefonul ÎN PALMĂ pe toată durata testului (nu așezat pe masă!). Pe iPhone sau pe telefoane fără vibrație, pornește volumul media și dezactivează modul silențios ca să auzi bătăile.',
      steps: [
        { title: 'Faza 1 — Sincronizare (~9 s)', text: 'Telefonul îți dă un puls regulat prin vibrație sau sunet. Bate cu degetul pe cercul mare ODATĂ cu fiecare bătaie, chiar dacă ritmul se decalează ușor la mijloc.' },
        { title: 'Faza 2 — Ascultare și repetare (2 ritmuri)', text: 'Ascultă de două ori un ritm scurt fără să atingi ecranul; când apare „Acum tu!”, repetă din memorie același ritm pe cerc.' },
      ],
      donts: [
        'Nu lăsa telefonul pe o suprafață rigidă (masă/birou) — senzorii verifică reculul natural în palmă.',
        'Nu-ți face griji dacă nu ții ritmul la milisecundă: micile variații umane sunt chiar dovada unui sistem nervos viu.',
      ],
    },
  };

  function renderTestGuide(box, testId, { device } = {}) {
    if (!box) return;
    const g = TEST_GUIDES[testId] || TEST_GUIDES.breath;
    const el = (tag, attrs = {}, ...ch) => {
      const e = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') e.className = v; else e.setAttribute(k, v);
      }
      for (const c of ch) if (c != null) e.append(c);
      return e;
    };
    const ol = el('ol', { class: 'tg-steps' });
    g.steps.forEach((st, i) => {
      ol.append(el('li', {},
        el('span', { class: 'tg-n' }, String(i + 1)),
        el('div', {}, el('b', {}, st.title + ': '), st.text)));
    });
    const ul = el('ul', { class: 'tg-donts' });
    g.donts.forEach((d) => ul.append(el('li', {}, d)));
    const devNote = device === 'laptop' && testId === 'rhythm'
      ? 'Notă: acest test folosește senzorii de mișcare și ecranul tactil, deci se execută pe telefon (scanează codul QR de mai jos).'
      : null;
    box.replaceChildren(
      el('div', { class: 'tg-head' },
        el('span', { class: 'tg-title' }, g.title),
        el('span', { class: 'pill' }, g.duration)),
      el('p', { class: 'tg-principle small muted' }, g.principle),
      el('div', { class: 'tg-prep' }, el('b', {}, 'Pregătire: '), g.prep),
      devNote ? el('p', { class: 'small muted tg-dev' }, devNote) : '',
      ol,
      el('div', { class: 'tg-avoid' }, el('b', {}, 'De evitat:'), ul),
    );
  }

  // ---------- Cod de 12 caractere: scor + funcții + dispozitiv + telemetrie esențială, semnat ----------
  // Telefonul și laptopul nu au legătură directă, deci tot ce află laptopul trebuie să încapă în cod.
  // 60 de biți = scor (7) | funcții telefon (3) | amprentă dispozitiv (8: hw4+id4)
  //            | telemetrie (10: durata expirației 4, τ 4, alerte 2) | HMAC (32)
  const CODE = { score: 7n, caps: 3n, dev: 8n, tel: 10n, mac: 32n, chars: 12 };
  const CAPS = [
    { bit: 1, key: 'accel', name: 'senzori de mișcare', required: false },
    { bit: 2, key: 'gyro', name: 'giroscop', required: false },
    { bit: 4, key: 'orient', name: 'orientare', required: false },
    { bit: 8, key: 'mic', name: 'microfon', required: false },
    { bit: 16, key: 'touch', name: 'zona de atingere', required: false },
    { bit: 32, key: 'cam', name: 'cameră (aburire)', required: true },
  ];
  // Funcțiile telefonului în 3 biți: cameră, microfon, senzori de mișcare.
  const caps3 = (caps) => ((caps & 32) ? 1 : 0) | ((caps & 8) ? 2 : 0) | ((caps & 7) ? 4 : 0);
  const capsFrom3 = (c) => ((c & 1) ? 32 : 0) | ((c & 2) ? 8 : 0) | ((c & 4) ? 5 : 0);
  function packTel(tel, testId = 'breath') {
    if (!tel) return 0;
    if (testId === 'iris') {
      const h = tel.irisHue != null ? ((tel.irisHue % 360) + 360) % 360 : 0;
      const hue5 = Math.round(h / 11.25) & 31;
      const satVal = (tel.irisSat ?? 0) / 100;
      const sat2 = satVal < 0.08 ? 0 : satVal < 0.16 ? 1 : satVal < 0.28 ? 2 : 3;
      const c3 = Math.max(0, Math.min(7, Math.round((tel.constrictPct || 0) / 5)));
      return (hue5 << 5) | (sat2 << 3) | c3;
    }
    if (testId === 'rhythm') {
      const pull4 = Math.max(0, Math.min(15, Math.round(((tel.pullPct ?? 0) + 40) / 10)));
      const a3 = Math.max(0, Math.min(7, Math.round((tel.alpha ?? 0.5) / 0.2)));
      const sd3 = Math.max(0, Math.min(7, Math.round((tel.asyncSdMs ?? 50) / 25)));
      return (pull4 << 6) | (a3 << 3) | sd3;
    }
    const ex4 = Math.max(0, Math.min(15, Math.round(Math.min(7.5, tel.exhaleS || 0) / 0.5)));   // pași de 0,5 s
    const tau4 = Math.max(0, Math.min(15, Math.round(Math.min(6, tel.tauS ?? tel.evapS ?? 0) / 0.4))); // pași de 0,4 s
    return (ex4 << 6) | (tau4 << 2) | (tel.shortExhale ? 1 : 0) | (tel.anomaly ? 2 : 0);
  }
  function unpackTel(bits, testId = 'breath') {
    if (!bits) return null;
    if (testId === 'iris') {
      const irisHue = Math.round(((bits >> 5) & 31) * 11.25) % 360;
      const satMap = [0.05, 0.12, 0.22, 0.36];
      const sat = satMap[(bits >> 3) & 3];
      const constrictPct = (bits & 7) * 5;
      const rad = irisHue * Math.PI / 180;
      return {
        irisHue, irisSat: Math.round(sat * 100), constrictPct,
        irisCx: +(sat * Math.cos(rad)).toFixed(3), irisCy: +(sat * Math.sin(rad)).toFixed(3),
        eyeName: eyeColorName(irisHue, sat, 0.48),
      };
    }
    if (testId === 'rhythm') {
      const pullPct = ((bits >> 6) & 15) * 10 - 40;
      const alpha = +(((bits >> 3) & 7) * 0.2).toFixed(2);
      const asyncSdMs = (bits & 7) * 25;
      return { pullPct, alpha, asyncSdMs };
    }
    const exhaleS = ((bits >> 6) & 15) * 0.5, tauS = +(((bits >> 2) & 15) * 0.4).toFixed(1);
    if (!exhaleS && !tauS && !(bits & 3)) return null;
    return { exhaleS, tauS, evapS: tauS, shortExhale: !!(bits & 1), anomaly: !!(bits & 2) };
  }
  async function macBits(secret, nonce, s, caps, dev, tel) {
    const m = await hmac(secret, `cc5|${nonce}|${s}|${caps}|${dev}|${tel}`);
    return (BigInt(m[0]) << 24n) | (BigInt(m[1]) << 16n) | (BigInt(m[2]) << 8n) | BigInt(m[3]);
  }
  // info = { caps: biți CAPS, dev: { hw, id }, tel?: { ... }, testId?: 'breath' | 'iris' | 'rhythm' }
  async function makeCode(secret, nonce, score, info = {}) {
    const s = Math.max(0, Math.min(100, Math.round(score * 100)));
    const caps = caps3(info.caps ?? 0);
    const dev = (((info.dev && info.dev.hw) ?? 0) & 15) << 4 | (((info.dev && info.dev.id) ?? 0) & 15);
    const tel = packTel(info.tel, info.testId || 'breath') & 0x3ff;
    let v = BigInt(s);
    v = (v << CODE.caps) | BigInt(caps);
    v = (v << CODE.dev) | BigInt(dev);
    v = (v << CODE.tel) | BigInt(tel);
    v = (v << CODE.mac) | (await macBits(secret, nonce, s, caps, dev, tel));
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
  async function verifyCode(secret, nonce, code, opts = {}) {
    const v = parseCode(code);
    if (v == null) return { ok: false, reason: 'format' };
    const mac = v & ((1n << CODE.mac) - 1n);
    let off = CODE.mac;
    const tel = Number((v >> off) & 0x3ffn); off += CODE.tel;
    const dev = Number((v >> off) & 0xffn); off += CODE.dev;
    const caps = Number((v >> off) & 7n); off += CODE.caps;
    const s = Number(v >> off);
    if (s > 100) return { ok: false, reason: 'mac' };
    if ((await macBits(secret, nonce, s, caps, dev, tel)) !== mac) return { ok: false, reason: 'mac' };
    return { ok: true, score: s / 100, caps: capsFrom3(caps), dev: { hw: dev >> 4, id: dev & 15 }, tel: unpackTel(tel, opts.testId || 'breath') };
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
    return { hw: fnv8(hw) & 15, id: fnv8(id) & 15 };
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
    const wTrem = moving ? 0.11 * 0.3 : 0.11;
    const wFreq = moving ? 0.04 * 0.3 : 0.04;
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
      medLat < 120 ? 'Reacție instantanee, imposibilă pentru un om.' : medLat > 3000 ? 'Reacție foarte lentă sau lipsă.' : 'Latență umană între vedere și mișcare.', 0.08));

    const fc = correct.filter(Boolean).length;
    f.push(feature('Comenzi aleatorii executate', `${fc}/${prompts.length}`, prompts.length ? fc / prompts.length : 0,
      fc === prompts.length ? 'Toate comenzile, imprevizibile, au fost executate corect.' : 'Unele comenzi au fost ratate sau executate greșit.', 0.07));

    if (hasGyro && consistent.length) {
      const fcs = consistent.filter(Boolean).length;
      f.push(feature('Consecvență giroscop ↔ orientare', `${fcs}/${consistent.length}`, fcs / consistent.length,
        fcs === consistent.length ? 'Rotația măsurată explică exact schimbarea de poziție, ca la un obiect fizic.' : 'Senzorii se contrazic, posibil semnale generate artificial.', 0.07));
    } else {
      f.push(feature('Consecvență giroscop ↔ orientare', 'fără giroscop', 0.5, 'Telefonul nu raportează rotația. Scor neutru.', 0.07));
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
      f.push(feature('Recul fizic (axa Z)', `${touches.length} atingeri`, 0.4, 'Date insuficiente de la atingere sau accelerometru.', 0.12));
      recoilDone = true;
    } else if (touches.some((tc) => tc.trusted === false)) {
      f.push(feature('Recul fizic (axa Z)', 'injectat', 0, 'Atingeri injectate din software (isTrusted = false).', 0.12));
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
        f.push(feature('Recul fizic (axa Z)', 'semnal plat', 0, 'Semnal plat, tipic pentru un emulator.', 0.12));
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
          0.12));
      }
    }

    // 2. Suprafața de contact (radiusX * radiusY)
    if (!touches.length) {
      f.push(feature('Suprafața de contact', '0 atingeri', 0.4, 'Date insuficiente.', 0.05));
    } else {
      const areas = touches.map((tc) => tc.area0).filter((a) => a > 0);
      if (!areas.length) {
        f.push(feature('Suprafața de contact', 'indisponibilă', 0.5, 'Browserul nu raportează raza atingerii.', 0.05));
      } else {
        const areaCV = cv(areas);
        const flats = touches.filter((tc) => tc.area0 > 0).map((tc) => (tc.areaMax || tc.area0) / tc.area0);
        const flat = median(flats);
        let sc = areaCV === 0 && flat <= 1 ? 0.1 : Math.max(ramp(areaCV, 0.02, 0.12), ramp(flat - 1, 0.01, 0.10));
        const medDur = median(touches.map((tc) => tc.dur || 0));
        let note = sc > 0.5 ? 'Pernița degetului se aplatizează și variază natural între atingeri.' : 'Suprafață de contact rigidă sau identică.';
        if (medDur < 15) { sc *= 0.3; note = 'Contact instantaneu, atipic pentru un deget.'; }
        f.push(feature('Suprafața de contact', `CV ${fmt(areaCV, 2)} · aplatizare ×${fmt(flat, 2)}`, sc, note, 0.05));
      }
    }

    // 3. Palmă vs. masă (microfon + tremor pre-tap)
    const holdRms = preRmsList.length ? median(preRmsList) : 0;
    const moving = !!(env && env.moving);
    if (preRmsList.length && holdRms < 0.004 && !moving) {
      f.push(feature('Palmă vs. masă (microfon)', `suport rigid (${fmt(holdRms, 3)} m/s²)`, 0.1,
        'Telefonul pare sprijinit pe o suprafață rigidă, nu ținut în palmă.', 0.06));
    } else if (!taps || !taps.audio || !taps.audio.length) {
      f.push(feature('Palmă vs. masă (microfon)', 'fără microfon', 0.5, 'Microfon indisponibil. Scor neutru.', 0.06));
    } else if (!touches.length) {
      f.push(feature('Palmă vs. masă (microfon)', '0 atingeri', 0.4, 'Date insuficiente.', 0.06));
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
        'O atingere pe un telefon ținut în palmă e amortizată (puțină energie înaltă, ecou scurt), iar pe masă se aude un „clic” dur, cu ecou.', 0.06));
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
      f.push(feature('Asemănarea cu forma', 'lipsă', 0.2, 'Nu a desenat.', 0.07));
      f.push(feature('Închiderea formei', 'lipsă', 0.2, 'Nu a desenat.', 0.05));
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
    f.push(feature('Asemănarea cu forma', `eroare ${fmt(err, 2)}`, simScore, simNote, 0.07));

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
      gap < 0.02 ? 'Închidere aproape geometrică fără feedback vizual.' : gap <= 0.35 ? 'Eroare de închidere tipică desenului pe întuneric.' : 'Desenul a rămas mult prea deschis.', 0.05));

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


  // ---------- Dispozitivul și camera folosite (pentru setul de date de calibrare) ----------
  function cameraInfo(stream) {
    try {
      const t = stream && stream.getVideoTracks()[0];
      if (!t) return null;
      const st = t.getSettings ? t.getSettings() : {};
      return { label: t.label || '', width: st.width, height: st.height, frameRate: st.frameRate ? Math.round(st.frameRate) : undefined,
        facingMode: st.facingMode, exposureMode: st.exposureMode, focusMode: st.focusMode, whiteBalanceMode: st.whiteBalanceMode,
        // Unde camera le raportează: timpul de expunere și ISO arată absolut cât de luminoasă e încăperea.
        exposureTime: st.exposureTime, iso: st.iso, exposureCompensation: st.exposureCompensation };
    } catch { return null; }
  }
  function deviceInfo(camera) {
    const ua = navigator.userAgent || '';
    const uad = navigator.userAgentData;
    return {
      userAgent: ua, platform: (uad && uad.platform) || navigator.platform || '',
      mobile: uad && uad.mobile != null ? uad.mobile : /Mobi|Android|iPhone|iPad/i.test(ua),
      model: (ua.match(/\(([^)]+)\)/) || [])[1] || '', screen: `${screen.width}x${screen.height}@${window.devicePixelRatio || 1}`,
      cores: navigator.hardwareConcurrency || null, memoryGB: navigator.deviceMemory || null, language: navigator.language || '',
      camera: camera || null,
    };
  }

  // ---------- Set de date pentru calibrare: fiecare test real se salvează local și se poate exporta ----------
  const DS_KEY = 'cc_dataset_v1', DS_MAX = 60;
  const DATASET_LABELS = [
    { id: 'om', name: 'Om real' },
    { id: 'robot', name: 'Robot / AI / simulator' },
    { id: 'poza', name: 'Poză / ecran' },
    { id: 'deget', name: 'Deget / lentilă acoperită' },
    { id: 'altceva', name: 'Altceva / test greșit' },
  ];
  function dsLoad() { try { return JSON.parse(localStorage.getItem(DS_KEY)) || []; } catch { return []; } }
  function dsStore(list) {
    // Dacă nu mai e loc, renunțăm întâi la datele brute ale celor mai vechi teste (rezultatele rămân).
    for (let k = 0; k < 80; k++) {
      try { localStorage.setItem(DS_KEY, JSON.stringify(list)); return true; }
      catch {
        // Testele deja trimise pe server își pot pierde primele datele brute locale (serverul le are).
        let i = list.findIndex((r) => r.brut && r.srv);
        if (i < 0) i = list.findIndex((r) => r.brut);
        if (i < 0) list.shift(); else list[i].brut = null;
        if (!list.length) return false;
      }
    }
    return false;
  }
  function dsAdd(rec) {
    const list = dsLoad();
    const r = {
      id: 'T' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
      at: Date.now(), label: null, note: '', submitted: false, srv: null, ...rec,
    };
    list.push(r);
    while (list.length > DS_MAX) list.shift();
    dsStore(list);
    // Nu trimitem automat pe server: testul pleacă spre Vercel doar după confirmarea utilizatorului.
    return r.id;
  }
  function dsUpdate(id, patch) {
    const list = dsLoad();
    const r = list.find((x) => x.id === id);
    if (r) { Object.assign(r, patch); dsStore(list); }
  }

  // ---------- Trimitere manuală pe server (/api/dataset → Vercel Blob privat) ----------
  // Doar testele cu `submitted: true` și o etichetă validă (`r.label`) sunt trimise spre server.
  const DS_API = '/api/dataset';
  function dsDeviceId() {
    try {
      let id = localStorage.getItem('cc_device_id');
      if (!id) { id = 'D' + Math.random().toString(36).slice(2, 10); localStorage.setItem('cc_device_id', id); }
      return id;
    } catch { return null; }
  }
  const dsPost = async (body) => {
    const res = await fetch(DS_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error('server ' + res.status);
    return res.json();
  };
  let dsRun = null, dsLastError = null;
  async function dsSyncOnce() {
    if (typeof fetch !== 'function' || typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return;
    for (const r of dsLoad()) {
      // Nu trimitem niciodată teste fără confirmarea explicită a utilizatorului și fără opțiunea bifată.
      if (!r.submitted || !r.label) continue;
      try {
        if (!r.srv) {
          const label = r.label, note = r.note || '';
          const j = await dsPost({ record: { ...r, srv: undefined, srvLabel: undefined, srvNote: undefined, submitted: undefined, idDispozitiv: dsDeviceId() } });
          dsUpdate(r.id, { srv: j.id, srvLabel: label, srvNote: note });
        } else if (r.label !== (r.srvLabel || null) || (r.note || '') !== (r.srvNote || '')) {
          const label = r.label, note = r.note || '';
          await dsPost({ update: r.srv, label, note });
          dsUpdate(r.id, { srvLabel: label, srvNote: note });
        }
        dsLastError = null;
      } catch (e) { dsLastError = e; return; }
    }
  }
  function dsSync() {
    if (dsRun) return dsRun.then(() => dsSync());
    dsRun = dsSyncOnce().finally(() => { dsRun = null; });
    return dsRun;
  }
  function dsStatus(id) {
    const list = dsLoad();
    const r = id ? list.find((x) => x.id === id) : null;
    const pending = list.filter((x) => x.submitted && x.label && !x.srv).length;
    if (r) {
      if (!r.submitted || !r.label) return 'Netrimis pe server — alege opțiunea de mai jos și apasă butonul de trimitere.';
      if (!r.srv) return dsLastError ? 'Nu s-a putut trimite pe server acum; se va reîncerca automat când revine conexiunea.' : 'Se trimite pe server…';
      const synced = r.label === (r.srvLabel || null) && (r.note || '') === (r.srvNote || '');
      return synced ? 'Trimis pe Vercel ✓' : 'Se actualizează pe server…';
    }
    return pending ? `${pending} teste confirmate așteaptă trimiterea pe server.` : 'Niciun test neconfirmat nu este trimis automat.';
  }
  // Retrimite la deschidere doar testele deja confirmate de utilizator care au eșuat offline.
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && typeof location !== 'undefined') setTimeout(() => dsSync(), 1500);
  function dsClear() { try { localStorage.removeItem(DS_KEY); } catch { /* ignorat */ } }
  function dsExport(prefix = 'set-date') {
    const list = dsLoad();
    const payload = { exportat: new Date().toISOString(), dispozitiv: deviceInfo(null), teste: list };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${prefix}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return list.length;
  }
  // Panoul de sub rezultat: eticheta obligatorie (om/robot/poză/deget/altceva), descriere opțională, buton explicit de trimitere.
  function renderDatasetPanel(box, recId, { prefix } = {}) {
    if (!box) return;
    const el = (tag, attrs = {}, ...ch) => {
      const e = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
      }
      for (const c of ch) if (c != null) e.append(c);
      return e;
    };
    box.replaceChildren();
    const list = dsLoad();
    const rec = recId ? list.find((r) => r.id === recId) : null;
    const info = el('p', { class: 'muted small' }, rec
      ? 'Testul NU se trimite automat pe Vercel. Bifează obligatoriu opțiunea reală de mai jos, adaugă opțional o descriere, apoi apasă butonul de trimitere.'
      : `${list.length} teste salvate local pe acest dispozitiv.`);
    const srv = el('p', { class: 'small ds-srv' }, dsStatus(recId));
    box.append(el('div', { class: 'rc-title' }, 'Contribuie la calibrare (trimitere manuală)'), info, srv);
    if (rec) {
      let pickedLabel = rec.label || null;
      const msg = el('p', { class: 'small muted ds-val-msg' }, '');
      const seg = el('div', { class: 'seg ds-seg' });
      const note = el('textarea', {
        class: 'text-input ds-note', rows: '2', maxlength: '300',
        placeholder: 'Descriere opțională (ex: lumină puternică, cu ochelari, cameră rece, primul test…)',
      });
      note.value = rec.note || '';
      const sendBtn = el('button', { class: 'primary sm ds-submit', type: 'button' },
        rec.srv ? 'Actualizează datele trimise' : 'Trimite datele testului pe Vercel');
      const syncBtnState = () => {
        sendBtn.classList.toggle('ds-disabled', !pickedLabel);
        sendBtn.setAttribute('aria-disabled', pickedLabel ? 'false' : 'true');
      };
      for (const L of DATASET_LABELS) {
        const b = el('button', { class: 'seg-btn' + (pickedLabel === L.id ? ' on' : ''), type: 'button' }, L.name);
        b.addEventListener('click', () => {
          pickedLabel = L.id;
          [...seg.children].forEach((c) => c.classList.toggle('on', c === b));
          msg.textContent = '';
          msg.className = 'small muted ds-val-msg';
          syncBtnState();
        });
        seg.append(b);
      }
      sendBtn.addEventListener('click', async () => {
        if (!pickedLabel) {
          msg.textContent = 'Selectează întâi ce a fost testul (Om real / Robot / Poză / Deget / Altceva). Fără această opțiune datele nu se trimit.';
          msg.className = 'small bot ds-val-msg';
          return;
        }
        sendBtn.disabled = true;
        const cleanNote = note.value.trim().slice(0, 300);
        dsUpdate(recId, { label: pickedLabel, note: cleanNote, submitted: true });
        srv.textContent = 'Se trimite pe server…';
        msg.textContent = '';
        await dsSync();
        const updated = dsLoad().find((x) => x.id === recId);
        srv.textContent = dsStatus(recId);
        sendBtn.disabled = false;
        if (updated && updated.srv) {
          sendBtn.textContent = 'Actualizează datele trimise';
          msg.textContent = 'Datele testului au fost trimise cu succes ✓';
          msg.className = 'small human ds-val-msg';
        }
      });
      syncBtnState();
      box.append(seg, note, el('div', { class: 'actions ds-send-row' }, sendBtn), msg);
    }
    const exp = el('button', { class: 'ghost sm', type: 'button' }, 'Exportă local (.json)');
    exp.addEventListener('click', () => { const n = dsExport(prefix || 'set-date'); info.textContent = `Am exportat ${n} teste într-un fișier .json.`; });
    const clr = el('button', { class: 'ghost sm', type: 'button' }, 'Golește local');
    let armed = false;
    clr.addEventListener('click', () => {
      if (!armed) { armed = true; clr.textContent = 'Sigur? Apasă din nou'; return; }
      dsClear();
      renderDatasetPanel(box, null, { prefix });
    });
    box.append(el('div', { class: 'actions' }, exp, clr));
  }

  // ---------- Testul aburirii (Condens termodinamic + Acustică) ----------
  // Expirația se măsoară automat (cât timp suflă omul), dar trebuie să dureze cel puțin minExhaleMs.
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

  function detectExhale(breath, sSm, S0) {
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
    const ex = detectExhale(breath, sSm, S0);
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
    const ex = detectExhale(breath, sSm, S0);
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

  // opts: { sLabel, bLabel, marks: [t…] } — etichete și marcaje suplimentare (ex. testul „Ochi viu”)
  function drawBreathChart(canvas, frames, calEnd, promptAt, S0, B0, opts = {}) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 300;
    const h = canvas.clientHeight || 160;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cs = getComputedStyle(document.body);
    const accent = cs.getPropertyValue('--accent').trim() || '#0f8f6e';
    const warn = cs.getPropertyValue('--unsure').trim() || '#c47a00';
    const border = cs.getPropertyValue('--border').trim() || '#d3d8cf';
    const muted = cs.getPropertyValue('--muted').trim() || '#5d655b';
    const surface = cs.getPropertyValue('--surface').trim() || '#ffffff';

    ctx.fillStyle = surface;
    ctx.fillRect(0, 0, w, h);

    const padL = 34, padR = 10, padT = 14, padB = 22;
    const pw = w - padL - padR, ph = h - padT - padB;
    const tMax = Math.max(8000, frames.length ? frames[frames.length - 1].t + 300 : 8000);
    const xOf = (t) => padL + (t / tMax) * pw;
    const yOf = (r) => padT + (1 - Math.max(0, Math.min(1.25, r)) / 1.25) * ph;

    // Linii de ghidaj: 100% și 55%
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    for (const r of [1.0, 0.55]) {
      const y = yOf(r);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
    }
    for (const tm of [promptAt, ...(opts.marks || [])]) {
      if (tm == null) continue;
      const xp = xOf(tm);
      ctx.strokeStyle = warn;
      ctx.beginPath(); ctx.moveTo(xp, padT); ctx.lineTo(xp, h - padB); ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.fillStyle = muted;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('100%', padL - 4, yOf(1.0) + 4);
    ctx.fillText('55%', padL - 4, yOf(0.55) + 4);
    ctx.fillText('0%', padL - 4, h - padB + 3);
    ctx.textAlign = 'left';
    const sLabel = opts.sLabel || 'Claritate (S/S₀)';
    ctx.fillText(sLabel, padL + 4, padT + 10);
    ctx.fillStyle = warn;
    ctx.fillText(opts.bLabel || 'Luminozitate (B/B₀)', padL + 12 + ctx.measureText(sLabel).width, padT + 10);

    if (!frames.length || !S0 || !B0) return;

    // Curba luminozității (B/B0)
    ctx.strokeStyle = warn;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    frames.forEach((fr, i) => {
      const x = xOf(fr.t), y = yOf(fr.b / B0);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Curba clarității (S/S0) cu umplere discretă
    ctx.beginPath();
    frames.forEach((fr, i) => {
      const x = xOf(fr.t), y = yOf(fr.s / S0);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.restore();
    ctx.lineTo(xOf(frames[frames.length - 1].t), h - padB);
    ctx.lineTo(xOf(frames[0].t), h - padB);
    ctx.closePath();
    // umplere în gradient sub curbă (se stinge spre bază)
    const grad = ctx.createLinearGradient(0, padT, 0, h - padB);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.globalAlpha = 1;
    // punctul luminos din vârful curbei (ultimul eșantion)
    const lf = frames[frames.length - 1];
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.shadowColor = accent;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(xOf(lf.t), yOf(lf.s / S0), 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---------- Testul „Ochi viu”: reflexul pupilar la lumină (PLR) ----------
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
    tooBright: 0.12,   // sub 12% din lumină de la ecran: reflexul nu se poate măsura → reluare cu sfaturi
    levels: [[0.45, 'întunecată'], [0.25, 'normală'], [0.12, 'luminoasă'], [0, 'foarte luminoasă']],
    fullLnR: 0.7,      // ln(raport) de la care așteptăm reacția completă (ecranul cel puțin dublează lumina)
    maxOutliers: 0.28, // peste 28% cadre cu pupila „sărită” (gene, ochelari, reflexii) → imagine instabilă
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
    const respLo = Math.max(4, 6 * expected), respHi = Math.max(10, 24 * expected);
    const diag = {
      cadre: frames.length, pupila0: +(p0 * 100).toFixed(2), luminozitate0: Math.round(b0), incapere: roomLabel,
      lumineEcranPct: Math.round(screenShare * 100), raportLumina: +Math.exp(lnR).toFixed(2), reactieAsteptataPct: Math.round(expected * 100),
      pragReactie: `${fmt(respLo, 1)}–${fmt(respHi, 1)}%`, modLuminos: expected < 1,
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
    const score = wsum ? ssum / wsum : 0;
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

  function drawPupilChart(canvas, frames, flashAt, darkAt, p0) {
    if (!canvas || !p0) return;
    // Mărimea pupilei față de început (100%): scade la flash (contracție), crește la întuneric (dilatare).
    const b0 = Math.max(1, median((frames || []).slice(0, 12).map((f) => f.b)));
    drawBreathChart(canvas, (frames || []).map((f) => ({ t: f.t, s: f.p, b: f.b })), null, flashAt, p0, b0,
      { sLabel: 'Mărimea pupilei', bLabel: 'Lumina pe față', marks: [darkAt] });
  }

  function runPupilCapture(opts = {}) {
    const { videoEl, chartCanvas, flashEl, onStatus, nonce } = opts;
    let cancelled = false, stream = null, rafId = 0;
    const setFlash = (bg) => { if (flashEl) { flashEl.style.background = bg || ''; flashEl.hidden = !bg; } };
    const cleanup = () => {
      cancelled = true; cancelAnimationFrame(rafId); setFlash(null);
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
      if (videoEl) { try { videoEl.srcObject = null; } catch {} }
    };
    const promise = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return { error: 'unsupported', message: 'Browserul nu permite accesul la cameră pe această pagină (folosește HTTPS).' };
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } }, audio: false });
      } catch { return { error: 'denied', message: 'Accesul la camera frontală a fost refuzat sau nu există cameră.' }; }
      if (cancelled) { cleanup(); return { error: 'cancelled' }; }
      if (videoEl) { videoEl.srcObject = stream; videoEl.muted = true; videoEl.playsInline = true; try { await videoEl.play(); } catch {} }

      const W = 320, H = 240;   // rezoluție mai mare: pupila e mică în imagine
      const off = document.createElement('canvas'); off.width = W; off.height = H;
      const octx = off.getContext('2d', { willReadFrequently: true });
      // Blocăm expunerea și balansul de alb după calibrare (unde camera permite), ca auto-expunerea
      // să nu anuleze flash-ul ecranului.
      let expoLocked = false;
      const lockExposure = async () => {
        try {
          const track = stream.getVideoTracks()[0];
          const caps = track.getCapabilities ? track.getCapabilities() : {};
          const adv = {};
          if (caps.exposureMode && caps.exposureMode.includes('manual')) adv.exposureMode = 'manual';
          if (caps.whiteBalanceMode && caps.whiteBalanceMode.includes('manual')) adv.whiteBalanceMode = 'manual';
          if (caps.focusMode && caps.focusMode.includes('manual')) adv.focusMode = 'manual';
          if (Object.keys(adv).length) { await track.applyConstraints({ advanced: [adv] }); expoLocked = !!adv.exposureMode; }
        } catch { /* camera nu permite: continuăm cu auto-expunere */ }
      };
      const calDur = PUPIL.calMs, waitDur = nonceDelayMs(nonce);
      const flashAt = calDur + waitDur, darkAt = flashAt + PUPIL.flashMs, endAt = darkAt + PUPIL.darkMs;
      const frames = [];
      let stage = 'cal', p0 = 0, b0 = 0, lastSample = 0, relocked = false;

      await new Promise((res) => { const c = () => { if (cancelled || !videoEl || videoEl.readyState >= 2) return res(); setTimeout(c, 40); }; setTimeout(res, 1200); c(); });
      if (cancelled) { cleanup(); return { error: 'cancelled' }; }
      const t0 = performance.now();

      return await new Promise((resolve) => {
        const tick = (nowTs) => {
          if (cancelled) return resolve({ error: 'cancelled' });
          if (nowTs - lastSample < 30) { rafId = requestAnimationFrame(tick); return; }
          lastSample = nowTs;
          const t = performance.now() - t0;
          if (videoEl && videoEl.readyState >= 2) {
            octx.drawImage(videoEl, 0, 0, W, H);
            const m = pupilMetrics(octx.getImageData(0, 0, W, H).data, W, H);
            frames.push({ t, p: m.p, b: m.b, ir: m.ir, ig: m.ig, ib: m.ib, ct: m.ct });
          }
          const last = frames[frames.length - 1];
          if (stage === 'cal') {
            setFlash(null);
            if (onStatus) onStatus({ stage: 'cal', leftMs: Math.max(0, calDur - t) });
            if (t >= calDur) {
              p0 = median(frames.map((f) => f.p)); b0 = median(frames.map((f) => f.b));
              lockExposure();
              stage = 'wait'; if (onStatus) onStatus({ stage: 'wait' });
            }
          } else if (stage === 'wait') {
            setFlash(null);
            if (onStatus) onStatus({ stage: 'wait' });
            if (!relocked && t >= flashAt - 250) { relocked = true; lockExposure(); }
            if (t >= flashAt) { stage = 'flash'; if (navigator.vibrate) navigator.vibrate(40); }
          } else if (stage === 'flash') {
            setFlash('#ffffff');
            if (onStatus) onStatus({ stage: 'flash', pRatio: last && p0 ? last.p / p0 : 1 });
            if (t >= darkAt) stage = 'dark';
          } else if (stage === 'dark') {
            setFlash('#000000');
            if (onStatus) onStatus({ stage: 'dark', pRatio: last && p0 ? last.p / p0 : 1 });
            if (t >= endAt) { setFlash(null); const camera = cameraInfo(stream); cleanup(); return resolve({ pupil: { frames, calEnd: calDur, flashAt, darkAt, nonce, expoLocked, camera } }); }
          }
          drawPupilChart(chartCanvas, frames, stage === 'cal' || stage === 'wait' ? null : flashAt, stage === 'dark' ? darkAt : null, p0 || (last ? last.p : 0.1));
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      });
    })();
    return { promise, cancel: cleanup };
  }

  // Date sintetice pentru demo/admin (fără cameră reală). Calibrate pe testele reale de telefon:
  // camera vede flash-ul cu ~120–230 ms întârziere, iar într-o încăpere luminoasă ecranul alb
  // crește lumina de pe ochi doar cu ~15–35% (ponderea ecranului 13–26%).
  function synthPupil(kind) {
    const brightRoom = kind === 'bright' || kind === 'brightStatic';
    const live = kind === 'human' || kind === 'bright';
    const calEnd = PUPIL.calMs, flashAt = calEnd + Math.round(rnd(700, 1600));
    const darkAt = flashAt + PUPIL.flashMs, endAt = darkAt + PUPIL.darkMs;
    const lag = rnd(120, 230);                                          // întârzierea cadrelor camerei
    const fA = flashAt + lag, dA = darkAt + lag;                        // momentele văzute de cameră
    const p0 = brightRoom ? rnd(0.006, 0.02) : rnd(0.012, 0.045);   // într-o cameră luminoasă pupila e deja mai mică
    const b0 = brightRoom ? rnd(120, 165) : rnd(70, 100);
    const nz = () => gauss() * p0 * 0.03;
    const bHi = brightRoom ? b0 * rnd(1.15, 1.35) : b0 + rnd(45, 75);  // flash-ul abia crește lumina în camera luminoasă
    const bLo = brightRoom ? b0 * rnd(0.97, 1.0) : b0 * rnd(0.35, 0.5);
    const plateau = fA + rnd(70, 110);
    const latency = live ? rnd(300, 600) : kind === 'unsure' ? rnd(220, 420) : 60;
    const physDrop = kind === 'human' ? rnd(0.16, 0.30) : kind === 'bright' ? rnd(0.06, 0.12) : kind === 'unsure' ? rnd(0.05, 0.10) : 0;
    const dilate = kind === 'human' ? rnd(0.14, 0.26) : kind === 'bright' ? rnd(0.05, 0.10) : kind === 'unsure' ? rnd(0.04, 0.10) : rnd(0, 0.01);
    const globDrop = brightRoom ? 0.05 : 0.25;
    const iris = [rnd(70, 130), rnd(45, 90), rnd(25, 60)];             // irisul căprui, constant pe test
    const frames = [];
    for (let t = 0; t <= endAt; t += 33) {
      let b = b0, p = p0 + nz();
      if (t >= fA && t < dA) {
        const u = Math.min(1, (t - fA) / (plateau - fA));
        b = b0 + (bHi - b0) * u;
        let drop = p0 * globDrop * u;
        if (t >= plateau) drop = p0 * globDrop + p0 * physDrop * Math.min(1, (t - plateau) / Math.max(1, latency));
        p = p0 - drop + nz();
      } else if (t >= dA) {
        const ub = Math.min(1, (t - dA) / 200);
        b = bHi + (bLo - bHi) * ub;
        const base = p0 - p0 * globDrop - p0 * physDrop;
        const glob = p0 * globDrop * ub;
        const relax = p0 * physDrop * Math.min(1, (t - dA) / 450);
        const dil = p0 * dilate * Math.min(1, Math.max(0, t - dA - 200) / Math.max(1, latency));
        p = base + glob + relax + dil + nz();
      }
      const k = b / b0;
      frames.push({ t, p: Math.max(0.0005, p), b: Math.max(5, b), ir: iris[0] * k, ig: iris[1] * k, ib: iris[2] * k, ct: 40 * k });
    }
    return { frames, calEnd, flashAt, darkAt, nonce: 'sim' };
  }

  function runBreathCapture(opts = {}) {
    const { videoEl, chartCanvas, onStatus, nonce } = opts;
    const minExhaleMs = Math.max(1000, opts.minExhaleMs || BREATH.minExhaleMs);
    let cancelled = false, stream = null, audioCtx = null, procNode = null, rafId = 0;

    const cleanup = () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (procNode) { try { procNode.disconnect(); } catch {} procNode = null; }
      if (audioCtx) { try { audioCtx.close(); } catch {} audioCtx = null; }
      if (stream) { stream.getTracks().forEach((tr) => tr.stop()); stream = null; }
      if (videoEl) { try { videoEl.srcObject = null; } catch {} }
    };

    const promise = (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return { error: 'unsupported', message: 'Browserul nu permite accesul la cameră pe această pagină (folosește HTTPS).' };
      }
      const vidCfg = { facingMode: 'user', width: { ideal: 160 }, height: { ideal: 120 }, frameRate: { ideal: 30 } };
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: vidCfg,
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: vidCfg, audio: false });
        } catch (err) {
          return { error: 'denied', message: 'Accesul la camera frontală a fost refuzat sau nu există cameră.' };
        }
      }
      if (cancelled) { cleanup(); return { error: 'cancelled' }; }

      if (videoEl) {
        videoEl.srcObject = stream;
        videoEl.muted = true;
        videoEl.playsInline = true;
        try { await videoEl.play(); } catch {}
      }

      // Audio (opțional) pentru sincronizarea suflului cu aburirea
      const audioBuf = [];
      let t0 = 0;
      if (stream.getAudioTracks().length) {
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            audioCtx = new AC();
            await audioCtx.resume();
            const src = audioCtx.createMediaStreamSource(stream);
            procNode = audioCtx.createScriptProcessor(512, 1, 1);
            const gain = audioCtx.createGain();
            gain.gain.value = 0;
            procNode.onaudioprocess = (ev) => {
              if (cancelled || !t0 || audioBuf.length >= 2500) return;
              const ch = ev.inputBuffer.getChannelData(0);
              let sumSq = 0, sumDiff = 0;
              for (let i = 0; i < ch.length; i++) {
                sumSq += ch[i] * ch[i];
                if (i > 0) { const d = ch[i] - ch[i - 1]; sumDiff += d * d; }
              }
              const r = Math.sqrt(sumSq / ch.length);
              const hf = sumDiff / (2 * sumSq + 1e-12);
              audioBuf.push({ t: performance.now() - t0, rms: r, hf });
            };
            src.connect(procNode);
            procNode.connect(gain);
            gain.connect(audioCtx.destination);
          }
        } catch {}
      }

      const W = 160, H = 120;
      const off = document.createElement('canvas');
      off.width = W; off.height = H;
      const octx = off.getContext('2d', { willReadFrequently: true });
      const gray = new Float32Array(W * H);

      const calDur = 1500;
      const waitDur = nonceDelayMs(nonce);
      const promptAt = calDur + waitDur;
      const frames = [];
      let stage = 'cal';
      let S0 = 0, B0 = 0, sMin = Infinity, evapStart = 0, recoveredAt = 0;
      // Expirația live: start, ultima activitate (suflu în microfon sau condens încă în creștere)
      let exStart = 0, exLastActive = 0, audioFloor = null, audioIdx = 0;
      const audioActiveSince = (since) => {
        if (audioFloor == null) return false;
        const thr = audioThreshold(audioFloor);
        for (let k = audioBuf.length - 1; k >= 0 && audioBuf[k].t >= since; k--) {
          if (audioBuf[k].rms > thr && (audioBuf[k].hf ?? 0.3) < 0.65) return true;
        }
        return false;
      };
      let lastSample = 0;

      // Așteptăm primul cadru video valid
      await new Promise((res) => {
        const check = () => {
          if (cancelled || !videoEl || videoEl.readyState >= 2) return res();
          setTimeout(check, 40);
        };
        setTimeout(res, 1200);
        check();
      });
      if (cancelled) { cleanup(); return { error: 'cancelled' }; }

      t0 = performance.now();

      return await new Promise((resolve) => {
        const tick = (nowTs) => {
          if (cancelled) return resolve({ error: 'cancelled' });
          if (nowTs - lastSample < 30) { rafId = requestAnimationFrame(tick); return; }
          lastSample = nowTs;
          const t = performance.now() - t0;

          if (videoEl && videoEl.readyState >= 2) {
            octx.drawImage(videoEl, 0, 0, W, H);
            const img = octx.getImageData(0, 0, W, H).data;
            let sumY = 0, sumR = 0, sumG = 0, sumB = 0;
            for (let i = 0, p = 0; i < W * H; i++, p += 4) {
              const r = img[p], g = img[p + 1], b = img[p + 2];
              const y = 0.299 * r + 0.587 * g + 0.114 * b;
              gray[i] = y;
              sumY += y; sumR += r; sumG += g; sumB += b;
            }
            let sumGrad = 0, sumC = 0, cntC = 0, sumE = 0, cntE = 0;
            for (let y = 0; y < H - 1; y++) {
              const row = y * W;
              const inY = y >= 30 && y < 90;
              for (let x = 0; x < W - 1; x++) {
                const idx = row + x;
                const g = 0.5 * (Math.abs(gray[idx + 1] - gray[idx]) + Math.abs(gray[idx + W] - gray[idx]));
                sumGrad += g;
                if (inY && x >= 40 && x < 120) { sumC += g; cntC++; }
                else { sumE += g; cntE++; }
              }
            }
            const nPix = (W - 1) * (H - 1);
            const s = sumGrad / nPix;
            const b = sumY / (W * H);
            const sc = cntC ? sumC / cntC : s;
            const se = cntE ? sumE / cntE : s;
            const red = sumR / (sumG + sumB + 1);
            frames.push({ t, s, b, sc, se, red });
          }

          const last = frames[frames.length - 1];
          if (stage === 'cal') {
            const leftMs = Math.max(0, calDur - t);
            if (onStatus) onStatus({ stage: 'cal', leftMs, s: last ? last.s : 0, b: last ? last.b : 0 });
            if (t >= calDur) {
              S0 = median(frames.map((fr) => fr.s));
              B0 = median(frames.map((fr) => fr.b));
              if (B0 < 15 || S0 < 0.8) {
                cleanup();
                return resolve({ error: 'dark', message: 'Imaginea e prea întunecată sau lentila e deja acoperită. Eliberează camera frontală și asigură lumină.' });
              }
              stage = 'wait';
              if (onStatus) onStatus({ stage: 'wait', sRatio: 1, bRatio: 1 });
            }
          } else if (stage === 'wait') {
            if (last && onStatus) onStatus({ stage: 'wait', sRatio: last.s / S0, bRatio: last.b / B0 });
            if (t >= promptAt) {
              const pre = audioBuf.filter((x) => x.t < promptAt).map((x) => x.rms);
              audioFloor = pre.length >= 5 ? Math.max(1e-5, median(pre)) : null;
              stage = 'blow';
              if (navigator.vibrate) navigator.vibrate(50);
              if (onStatus) onStatus({ stage: 'blow', sRatio: last ? last.s / S0 : 1, bRatio: last ? last.b / B0 : 1 });
            }
          } else if (stage === 'blow') {
            const sr = last ? last.s / S0 : 1;
            const br = last ? last.b / B0 : 1;
            if (last && last.s < sMin) sMin = last.s;
            const mic = audioFloor != null;
            const micNow = mic && audioActiveSince(t - 250);
            const condensing = last && last.s <= sMin * (1 + BREATH.opticRise);
            if (!exStart && (micNow || (last && last.s < 0.92 * S0))) { exStart = t; exLastActive = t; }
            let goEvap = false;
            if (exStart) {
              // Cu microfon: suflul se aude. Fără: condensul încă se depune (claritatea nu crește).
              if (mic ? micNow : condensing) exLastActive = t;
              const measured = exLastActive - exStart;
              const quiet = t - exLastActive;
              if (measured >= minExhaleMs && quiet >= BREATH.endQuietMs) goEvap = true;           // s-a oprit după minim
              else if (t - exStart >= minExhaleMs && quiet >= 1500) goEvap = true;                  // s-a oprit prea devreme
              else if (t - exStart >= BREATH.maxExhaleMs) goEvap = true;                            // limită de siguranță
            } else if (t - promptAt >= BREATH.noExhaleMs) goEvap = true;
            if (onStatus) onStatus({
              stage: 'blow', sRatio: sr, bRatio: br,
              exhaleMs: exStart ? exLastActive - exStart : 0, minMs: minExhaleMs, active: !!exStart && t - exLastActive < 300,
            });
            if (goEvap) {
              stage = 'evap';
              evapStart = t;
              if (onStatus) onStatus({ stage: 'evap', sRatio: sr, bRatio: br, exhaleMs: exStart ? exLastActive - exStart : 0, minMs: minExhaleMs });
            }
          } else if (stage === 'evap') {
            const sr = last ? last.s / S0 : 1;
            const br = last ? last.b / B0 : 1;
            if (onStatus) onStatus({ stage: 'evap', sRatio: sr, bRatio: br });
            const elEvap = t - evapStart;
            if (sr >= 0.90) {
              if (!recoveredAt) recoveredAt = t;
            } else {
              recoveredAt = 0;
            }
            // Urmărim evaporarea până la revenire susținută (≥ 90%), ca să avem toată curba.
            const doneRecovered = elEvap >= 1200 && recoveredAt && (t - recoveredAt >= 500);
            const doneNoFog = sMin >= 0.72 * S0 && elEvap >= 1500;
            if (doneRecovered || doneNoFog || elEvap >= BREATH.maxEvapMs) {
              const breath = {
                frames,
                audio: audioBuf.length ? audioBuf : null,
                calEnd: calDur,
                promptAt,
                minExhaleMs,
                laptop: !!opts.laptop,
                env: opts.env || null,
                camera: cameraInfo(stream),
              };
              cleanup();
              return resolve({ breath });
            }
          }

          drawBreathChart(chartCanvas, frames, calDur, stage === 'cal' || stage === 'wait' ? null : promptAt, S0 || (last ? last.s : 1), B0 || (last ? last.b : 1));
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      });
    })();

    return { promise, cancel: cleanup };
  }

  function analyzeBody(data) {
    const env = analyzeEnv(data.still);
    const features = [
      ...(data.still ? analyzeTremor(data.still, env) : []),
      ...(data.prompts ? analyzePrompts(data.prompts, data.hasGyro) : []),
      ...(data.taps ? analyzeTaps(data.taps, env) : []),
      ...(data.draw ? analyzeDraw(data.draw, env) : []),
      ...(data.breath ? analyzeBreath(data.breath) : []),
      ...(data.still ? [feature('Mediu', env.moving ? 'vehicul / mers detectat' : 'calm', env.moving ? 0.5 : 1,
        `vibrații ${fmt(env.vib, 2)} m/s² · balans ${fmt(env.sway, 2)} m/s²`, 0)] : []),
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

  function synthBreathHuman(opts = {}) {
    const laptop = !!(opts && opts.laptop);
    const calEnd = 1500;
    const promptAt = calEnd + Math.round(rnd(700, 1600));
    const lat = rnd(450, 950);
    const tOnset = promptAt + lat;
    const exhaleMs = opts.exhaleMs ?? rnd(2300, 4800);        // cât suflă omul (diferă de la om la om)
    const tFog = tOnset + rnd(350, 600);                       // condensul atinge maximul
    const tEndEx = tOnset + exhaleMs;                          // sfârșitul expirației
    const tau = (expectedTau(exhaleMs / 1000, laptop) * ambientFactors(opts.env, laptop).tauMult * rnd(0.8, 1.25)) * 1000;
    const S0 = rnd(14, 24), B0 = rnd(110, 165), red0 = 0.52;
    const dropFrac = laptop ? rnd(0.48, 0.65) : rnd(0.58, 0.78);
    const sMin = S0 * (1 - dropFrac);
    const frames = [];
    const tEnd = tEndEx + tau * 3 + 600;
    for (let t = 0; t <= tEnd; t += 33) {
      let s = S0 + gauss() * 0.25;
      let sc = s, se = s;
      let b = B0 + gauss() * 1.2;
      let red = red0 + gauss() * 0.015;
      if (t >= tOnset && t <= tEndEx) {
        const u = Math.min(1, (t - tOnset) / (tFog - tOnset));
        s = S0 - (S0 - sMin) * u + gauss() * 0.2;           // în timpul expirației condensul se menține
        sc = s; se = s;
        b = B0 * (1 - 0.12 * u) + gauss() * 1.2;
      } else if (t > tEndEx) {
        const dt = t - tEndEx;
        const recC = 1 - Math.exp(-dt / (tau * 1.15));
        const recE = 1 - Math.exp(-dt / (tau * 0.85));
        sc = sMin + (S0 - sMin) * recC + gauss() * 0.2;
        se = sMin + (S0 - sMin) * recE + gauss() * 0.2;
        s = 0.25 * sc + 0.75 * se;
        b = B0 * (0.88 + 0.12 * recE) + gauss() * 1.2;
      }
      frames.push({ t, s: Math.max(0.5, s), b: Math.max(5, b), sc: Math.max(0.5, sc), se: Math.max(0.5, se), red });
    }
    const audio = [];
    const floor = 0.004;
    const blowStart = tOnset - rnd(120, 280);
    for (let t = 0; t <= tEnd; t += 20) {
      let r = Math.max(1e-4, floor * (1 + 0.2 * gauss()));
      let hf = 0.30;
      if (t >= blowStart && t <= tEndEx) {
        r = floor * rnd(4, 10);
        hf = rnd(0.20, 0.45);
      }
      audio.push({ t, rms: r, hf });
    }
    return { frames, audio, calEnd, promptAt, minExhaleMs: opts.minExhaleMs ?? BREATH.minExhaleMs, laptop, env: opts.env || null };
  }

  function synthBreathOccluded() {
    const calEnd = 1500;
    const promptAt = calEnd + 1000;
    const tCover = promptAt + 600;
    const tUncover = tCover + 1500;
    const S0 = 18, B0 = 135, red0 = 0.52;
    const frames = [];
    for (let t = 0; t <= tUncover + 1500; t += 33) {
      const cov = t >= tCover && t < tUncover;
      const s = cov ? 2.0 + gauss() * 0.1 : S0 + gauss() * 0.2;
      const b = cov ? B0 * 0.18 + gauss() * 1.0 : B0 + gauss() * 1.0;
      const red = cov ? red0 * 1.7 : red0;
      frames.push({ t, s: Math.max(0.5, s), b: Math.max(2, b), sc: s, se: s, red });
    }
    const audio = [];
    for (let t = 0; t <= tUncover + 1500; t += 20) audio.push({ t, rms: 0.004, hf: 0.4 });
    return { frames, audio, calEnd, promptAt };
  }

  function synthBreathStatic() {
    const calEnd = 1500;
    const promptAt = calEnd + 1100;
    const S0 = 18, B0 = 135, red0 = 0.52;
    const frames = [];
    for (let t = 0; t <= 6500; t += 33) {
      // Scădere înainte de semnal (video pre-înregistrat nesincronizat)
      const early = t >= 1700 && t <= 2200;
      const s = early ? S0 * 0.4 : S0;
      frames.push({ t, s, b: B0, sc: s, se: s, red: red0 });
    }
    const audio = [];
    for (let t = 0; t <= 6500; t += 20) audio.push({ t, rms: 0.004, hf: 0.5 });
    return { frames, audio, calEnd, promptAt };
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
    const breath = human ? synthBreathHuman(opts) : synthBreathStatic();
    return { still, prompts, hasGyro: true, taps, draw, breath };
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

  root.CC = {
    cryptoReady, randomToken, makeCode, verifyCode, parseCode, packTel, unpackTel, BREATH, CODE,
    getAmbient, envFrom, ambientFactors, describeEnv, DEFAULT_ENV,
    TESTS, readyTests, activeTests, pickNextTest, pickRandomTest, testById, isTestActive, setTestActive,
    TEST_GUIDES, renderTestGuide, compareTestHistory, compareEyeColor, HIST_METRICS, eyeColorName,
    CAPS, capsList, missingRequired, deviceTag,
    PROMPTS, PROMPT, pickPrompts, makeShape, nonceDelayMs,
    analyzeEnv, analyzeTaps, analyzeDraw, analyzeBreath, summarizeBreath, framesFromTel, drawBreathChart, analyzeBody,
    runBreathCapture, runPupilCapture, summarizePupil, drawPupilChart,
    synthPupilHuman: () => synthPupil('human'), synthPupilStatic: () => synthPupil('static'), synthPupilUnsure: () => synthPupil('unsure'),
    synthPupilBright: () => synthPupil('bright'), synthPupilBrightStatic: () => synthPupil('brightStatic'),
    cameraInfo, deviceInfo, dsAdd, dsUpdate, dsSync, dsStatus, dsLoad, dsExport, dsClear, renderDatasetPanel, DATASET_LABELS,
    synthPhoneHuman: (o) => synthPhone(true, o),
    synthPhoneEmulator: (o) => synthPhone(false, o),
    synthDrawNoisyBot,
    synthBreathHuman, synthBreathOccluded, synthBreathStatic,
  };
})(typeof window !== 'undefined' ? window : globalThis);
