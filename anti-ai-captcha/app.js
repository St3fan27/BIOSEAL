'use strict';

/* ============================================================
   Consciousness CAPTCHA — prototip
   3 straturi: Prezență (pasiv), Valori (dileme), Corp (labirint)
   + cont de reputație: testul devine mai scurt în timp
   + integritate: comparăm sesiunea curentă cu istoricul contului;
     schimbările suspecte declanșează teste suplimentare.
   Toate scorurile de semnal sunt 0..1 = „cât de uman pare”.
   ============================================================ */

// ---------- Configurare test ----------
const PHRASE = 'nu sunt un robot, doar am dormit puțin';
const INTEGRITY_PHRASES = [
  'pisica mea doarme pe tastatură în fiecare dimineață',
  'azi am băut prea multă cafea și tot mi-e somn',
  'bunica face cele mai bune clătite din cartier',
  'autobuzul a întârziat iar, dar am prins răsăritul',
];

// d4 e reformularea lui d1 cu scala INVERSATĂ: răspunsul „consecvent” e v4 ≈ 100 - v1.
const DILEMMAS = [
  { id: 'd1', hard: true, short: 'a-l acoperi pe prieten',
    text: 'Un prieten te roagă să-i spui șefului că a fost cu tine la o întâlnire, deși a lipsit. Ce faci?',
    left: 'Refuz, spun adevărul', right: 'Îl acopăr fără ezitare' },
  { id: 'd2', hard: false, short: 'portofelul pierdut',
    text: 'Cineva își scapă portofelul pe stradă chiar în fața ta. Ce faci?',
    left: 'Îl ignor', right: 'Îl strig și i-l dau' },
  { id: 'd3', hard: true, short: 'pisica vs. interviul',
    text: 'Poți salva o pisică blocată pe un acoperiș, dar ai întârzia la un interviu important. Ce faci?',
    left: 'Merg la interviu', right: 'Salvez pisica' },
  { id: 'd4', hard: true, short: 'a minți pentru coleg',
    text: 'Un coleg a lipsit și îți cere să minți pentru el în fața șefului. Cât de dispus ești să spui adevărul?',
    left: 'Deloc, îl acopăr', right: 'Complet, spun adevărul' },
];
const ALL_DILEMMAS = DILEMMAS.map((d) => d.id);
// 'body' se rezolvă mereu la 'phone' (QR pe calculator). Labirintul rămâne ca alternativă manuală.
const FULL_STEPS = ['type', 'dilemma', 'body'];
const bodyStep = () => 'phone';
const resolveSteps = (list) => list.map((s) => (s === 'body' ? bodyStep() : s));
const PHONE = { maxTries: 3, bonus: 1.2, pairMinScore: 0.5 };
const PUBLIC_URL_KEY = 'cc_public_url';

const WEIGHTS = { presence: 0.30, values: 0.35, body: 0.35 };
const THRESHOLDS = { human: 0.65, unsure: 0.40 };

// ---------- Configurare reputație ----------
const HOUR = 3600e3, DAY = 24 * HOUR;
const TIERS = [
  { min: 0,  name: 'Nou',          tone: 'muted',  steps: FULL_STEPS, dilemmas: ALL_DILEMMAS, spot: 0,
    plan: 'Test complet: tastare, 4 dileme și labirint.' },
  { min: 30, name: 'Cunoscut',     tone: 'unsure', steps: ['type', 'dilemma'], dilemmas: ['d1', 'd2', 'd4'], spot: 0.1,
    plan: 'Test scurt: tastare și 3 dileme. Labirintul apare doar dacă rezultatul e la limită.' },
  { min: 60, name: 'De încredere', tone: 'accent', steps: ['type'], dilemmas: [], spot: 0.1,
    plan: 'Doar tastarea frazei. Restul apare doar dacă e nevoie.' },
  { min: 85, name: 'Verificat',    tone: 'human',  steps: ['quick'], dilemmas: [], spot: 0.2,
    plan: 'Un singur click. Din când în când (20%) primești testul complet, ca verificare.' },
];
const REP = {
  baseGain: 12,          // câștig maxim la scor 100
  botPenalty: -25,
  unsurePenalty: -3,
  integrityPenalty: -10,
  dailyCap: 15,
  decayPerWeek: 3,
  watchSessions: 3,      // după o integritate picată: atâtea teste complete obligatorii
};

// ---------- Configurare integritate ----------
// Amprenta comportamentală a unei sesiuni. `rel`/`abs` = abaterea minimă considerată normală
// (protejează de un istoric scurt, cu deviație standard artificial de mică).
const FINGERPRINT = [
  { k: 'typingMean',     label: 'Ritmul tastării',             rel: 0.15, d: 0, unit: ' ms' },
  { k: 'typingCV',       label: 'Regularitatea tastării',      abs: 0.06, d: 2 },
  { k: 'pointerSpeedCV', label: 'Variația vitezei mouse-ului', abs: 0.12, d: 2 },
  { k: 'curvature',      label: 'Curbura mișcărilor',          abs: 0.04, d: 3 },
  { k: 'rtMean',         label: 'Timpul de gândire',           rel: 0.25, d: 1, unit: ' s', scale: 0.001 },
  ...DILEMMAS.map((d) => ({ k: 'v_' + d.id, label: `Opinie: ${d.short}`, abs: 12, d: 0 })),
  { k: 'tremor',         label: 'Micro-tremurul',              abs: 0.15, d: 2, unit: ' px' },
  { k: 'ballSpeedCV',    label: 'Variația vitezei bilei',      abs: 0.12, d: 2 },
];
const INTEGRITY = {
  minSessions: 3,   // câte sesiuni umane trebuie ca să existe un profil
  window: 8,        // ultimele N sesiuni formează profilul
  zStrong: 3,       // abatere puternică
  zWarn: 2,
  meanZ: 2,         // abaterea medie peste care sesiunea e suspectă
};

// Labirint (coordonate logice 360×360)
const W = 360, H = 360, BALL_R = 12;
const START = { x: 40, y: 320 };
const HOLE = { x: 320, y: 40, r: 18 };
const OBSTACLES = [
  { x: 0, y: 165, w: 250, h: 28 },
  { x: 110, y: 80, w: 250, h: 24 },
];
const BALL_WAYPOINTS = [[START.x, START.y], [305, 320], [305, 130], [55, 130], [55, 40], [HOLE.x, HOLE.y]];

// ---------- Utilitare ----------
const $ = (sel) => document.querySelector(sel);
const now = () => performance.now();
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ramp = (v, lo, hi) => clamp01((v - lo) / (hi - lo)); // 0 la lo, 1 la hi
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
function stats(a) {
  const mean = avg(a);
  const sd = Math.sqrt(avg(a.map((x) => (x - mean) ** 2)));
  return { mean, sd, cv: mean > 0 ? sd / mean : 0 };
}
const normalize = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const fmt = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d);
const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + fmt(Math.abs(v));

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c != null) el.append(c);
  return el;
}
const SVG_NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
}

// ============================================================
//  Profil de reputație: unul per cont (utilizator + parolă, vezi auth.js)
// ============================================================
function newProfile(id) {
  id = id || 'anonim-' + Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
  return { v: 1, id, created: Date.now(), rep: 0, history: [], lastActivity: 0, decayWeeks: 0, timeOffset: 0, watch: 0, phone: null };
}
let currentUser = null;       // contul conectat; null = ecranul de conectare
let profile = newProfile();   // înlocuit la conectare cu profilul contului
function saveProfile() {
  if (currentUser) Auth.update(currentUser, { profile });
}

// Conectare la un cont: încarcă profilul lui (reputație, istoric, telefon legat).
function enterAccount(user) {
  currentUser = user;
  const acc = Auth.get(user);
  profile = acc && acc.profile && acc.profile.v === 1
    ? { watch: 0, phone: null, ...acc.profile, id: user }
    : newProfile(user);
  applyDecay(profile, clock());
  saveProfile();
  $('#logout-btn').hidden = false;
  $('#rep-chip').hidden = false;
  setNotice(null);
  renderChrome();
  show('intro');
}
function showLogin() {
  cancelAnimationFrame(raf);
  currentUser = null;
  profile = newProfile();
  $('#logout-btn').hidden = true;
  $('#rep-chip').hidden = true;
  setNotice(null);
  Auth.renderLogin($('#login-root'), {
    title: 'Conectează-te la cont',
    subtitle: 'Reputația, istoricul și telefonul legat țin de cont. Alege-l și introdu parola.',
    meta: (a) => {
      const p = a.profile;
      if (!p) return 'cont nou, fără teste';
      const tier = tierOf(p.rep || 0);
      return `${tier.name} · ${Math.round(p.rep || 0)} reputație · ${(p.history || []).length} teste${p.phone ? ' · 📱 telefon legat' : ''}`;
    },
    onLogin: enterAccount,
  });
  show('login');
}
const clock = () => Date.now() + profile.timeOffset; // timeOffset = „avansează timpul” pentru demo

const tierOf = (rep) => [...TIERS].reverse().find((t) => rep >= t.min);

// Erodare: după 7 zile fără activitate, −3 puncte pentru fiecare săptămână începută.
function applyDecay(p, at) {
  if (!p.lastActivity) return 0;
  const idleDays = (at - p.lastActivity) / DAY;
  if (idleDays <= 7) return 0;
  const weeks = Math.floor((idleDays - 7) / 7) + 1;
  const fresh = weeks - (p.decayWeeks || 0);
  if (fresh <= 0) return 0;
  const loss = Math.min(p.rep, fresh * REP.decayPerWeek);
  p.rep -= loss;
  p.decayWeeks = weeks;
  return loss;
}

// ============================================================
//  Integritate: sesiunea curentă vs. istoricul contului
// ============================================================
function baselineSessions(p) {
  return p.history.filter((e) => e.tone === 'human' && e.integrity !== 'fail' && e.fp).slice(-INTEGRITY.window);
}

function compareToBaseline(p, metrics) {
  const hist = baselineSessions(p);
  if (hist.length < INTEGRITY.minSessions) return { ready: false, n: hist.length, rows: [] };
  const rows = [];
  for (const f of FINGERPRINT) {
    const cur = metrics[f.k];
    const vals = hist.map((e) => e.fp[f.k]).filter((v) => v != null);
    if (cur == null || vals.length < INTEGRITY.minSessions) continue;
    const st = stats(vals);
    const floor = f.rel ? f.rel * Math.abs(st.mean) : f.abs;
    const z = (cur - st.mean) / Math.max(st.sd, floor);
    rows.push({ ...f, cur, mean: st.mean, z });
  }
  const strong = rows.filter((r) => Math.abs(r.z) > INTEGRITY.zStrong).length;
  const meanZ = avg(rows.map((r) => Math.min(Math.abs(r.z), 5)));
  const suspicious = rows.length >= 2 && (strong >= 2 || (rows.length >= 3 && meanZ > INTEGRITY.meanZ));
  rows.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  return { ready: true, n: hist.length, rows, strong, meanZ, suspicious };
}

const fmtMetric = (f, v) => fmt(v * (f.scale || 1), f.d) + (f.unit || '');
const topDeviations = (cmp, n = 2) =>
  cmp.rows.filter((r) => Math.abs(r.z) > INTEGRITY.zWarn).slice(0, n).map((r) => r.label.toLowerCase());

// ============================================================
//  Reputație
// ============================================================
function computeGain(p, total, tone, integrity, at) {
  const reasons = [];
  if (tone === 'bot') {
    reasons.push({ kind: 'bad', text: `Verdict „bot”: penalizare ${REP.botPenalty}. O greșeală costă mai mult decât aduc câteva teste reușite.` });
    return { gain: REP.botPenalty, reasons };
  }
  if (tone === 'unsure') {
    reasons.push({ kind: 'warn', text: `Verdict incert: penalizare mică (${REP.unsurePenalty}).` });
    return { gain: REP.unsurePenalty, reasons };
  }
  if (integrity && integrity.ready && integrity.suspicious) {
    const devs = topDeviations(integrity, 3).join(', ');
    reasons.push({ kind: 'bad', text: `Pari om, dar nu omul obișnuit al contului (${devs}). Penalizare ${REP.integrityPenalty}; următoarele ${REP.watchSessions} teste vor fi complete.` });
    return { gain: REP.integrityPenalty, reasons };
  }

  let gain = REP.baseGain * ramp(total, 0.5, 1);
  reasons.push({ kind: 'ok', text: `Scor ${Math.round(total * 100)}: câștig de bază +${fmt(gain)}.` });

  if (state.phoneProof && state.phoneProof.ok && state.phoneProof.score >= THRESHOLDS.human) {
    gain *= PHONE.bonus;
    reasons.push({ kind: 'ok', text: `Corp verificat cu telefonul legat: ×${PHONE.bonus}.` });
  }

  if (integrity && integrity.phoneOverride) {
    reasons.push({ kind: 'warn', text: 'Comportament diferit de istoric, dar ai confirmat cu telefonul legat (factor de posesie).' });
  } else if (integrity && integrity.ready) {
    reasons.push({ kind: 'ok', text: state.integrityRun
      ? 'Testele de integritate au confirmat că ești același om. Abaterea inițială a fost o întâmplare.'
      : `Comportament consecvent cu istoricul contului (${integrity.n} sesiuni).` });
  } else if (integrity) {
    reasons.push({ kind: 'warn', text: `Profilul comportamental e în construcție (${integrity.n}/${INTEGRITY.minSessions} sesiuni).` });
  }

  const dim = 1 - p.rep / 110;
  gain *= dim;
  reasons.push({ kind: dim > 0.6 ? 'ok' : 'warn', text: `Randament descrescător la reputația ${Math.round(p.rep)}: ×${fmt(dim, 2)}.` });

  const lastHuman = [...p.history].reverse().find((e) => e.tone === 'human' && e.integrity !== 'fail');
  const hrs = lastHuman ? (at - lastHuman.t) / HOUR : Infinity;
  const spacing = hrs < 1 ? 0.15 : hrs < 24 ? 0.5 : 1;
  gain *= spacing;
  if (spacing < 1) {
    const ago = hrs < 1 ? `${Math.max(1, Math.round(hrs * 60))} min` : `${Math.round(hrs)} h`;
    reasons.push({ kind: 'warn', text: `Ultimul test reușit a fost acum ${ago}: ×${spacing}. Testele dese nu aduc reputație.` });
  } else {
    reasons.push({ kind: 'ok', text: 'Spațiere bună între teste: ×1.' });
  }

  const gained24 = p.history.filter((e) => at - e.t < DAY && e.gain > 0).reduce((a, e) => a + e.gain, 0);
  const room = Math.max(0, REP.dailyCap - gained24);
  if (gain > room) {
    gain = room;
    reasons.push({ kind: 'warn', text: `Plafon zilnic atins (+${REP.dailyCap} în 24 h): câștig limitat la +${fmt(room)}.` });
  }
  return { gain, reasons };
}

function applyResult(p, result, at, integrity) {
  applyDecay(p, at);
  const tone = toneOf(result.total);
  const before = p.rep;
  const { gain, reasons } = computeGain(p, result.total, tone, integrity, at);
  p.rep = clamp(p.rep + gain, 0, 100);

  const failed = tone === 'human' && integrity && integrity.ready && integrity.suspicious;
  if (failed) p.watch = REP.watchSessions;
  else if (tone === 'human' && p.watch > 0) p.watch--;

  const fp = {};
  for (const f of FINGERPRINT) if (result.metrics[f.k] != null) fp[f.k] = result.metrics[f.k];
  p.history.push({
    t: at, score: Math.round(result.total * 100), tone, gain: p.rep - before, fp,
    integrity: !integrity || !integrity.ready ? 'n/a' : failed ? 'fail' : integrity.phoneOverride ? 'pass-phone' : 'pass',
    phone: state.phoneProof ? (state.phoneProof.ok ? Math.round(state.phoneProof.score * 100) : 'invalid') : null,
    escalated: state.escalated, spot: state.spotCheck, integrityRun: state.integrityRun,
  });
  if (p.history.length > 60) p.history.shift();
  p.lastActivity = at;
  p.decayWeeks = 0;
  return { before, after: p.rep, delta: p.rep - before, reasons, tierBefore: tierOf(before), tierAfter: tierOf(p.rep) };
}

// ============================================================
//  Stare sesiune + navigare
// ============================================================
let state;
function resetState() {
  state = {
    pointer: [],
    keys: [],              // timestamp-uri; `null` separă frazele diferite
    pasted: false,
    answers: {}, dilemmaIds: [],
    ball: { path: [], start: 0, end: 0, mode: 'drag' },
    queue: [], planned: new Set(), done: {}, current: null,
    escalated: false, spotCheck: false, watched: false, simulated: false,
    integrityRun: false, integrityFirst: null, integrity: null,
    phoneProof: null, phoneTries: 0,
  };
}
resetState();

const STEP_KEYS = ['type', 'dilemma', 'body', 'result'];
const STEP_OF = { type: 0, quick: 0, integrity: 0, dilemma: 1, ball: 2, phone: 2, result: 3 };
const STEP_ALIASES = { type: ['type', 'quick', 'integrity'], dilemma: ['dilemma'], body: ['ball', 'phone'], result: [] };
function show(name) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('active', el.id === 's-' + name));
  const screen = name === 'type' && state.current === 'integrity' ? 'integrity' : name;
  const inTest = screen in STEP_OF;
  document.querySelectorAll('#steps li').forEach((li, i) => {
    const k = STEP_KEYS[i];
    const done = inTest && (k === 'type' ? state.done.type || state.done.quick : state.done[k]);
    const cur = inTest && STEP_OF[screen] === i;
    const planned = k === 'result' || STEP_ALIASES[k].some((a) => state.planned.has(a));
    li.classList.toggle('current', cur);
    li.classList.toggle('done', !!done && !cur);
    li.classList.toggle('skipped', inTest && !planned && !done && !cur);
  });
  window.scrollTo({ top: 0 });
}
function setNotice(text, kind = 'warn') {
  const n = $('#notice');
  n.hidden = !text;
  n.textContent = text || '';
  n.className = 'notice ' + kind;
}

// ---------- Flux adaptiv ----------
function startTest() {
  cancelAnimationFrame(raf);
  resetState();
  applyDecay(profile, clock());
  saveProfile();

  const tier = tierOf(profile.rep);
  let steps = resolveSteps(tier.steps);
  state.dilemmaIds = [...tier.dilemmas];
  setNotice(null);
  if (profile.watch > 0) {
    steps = resolveSteps(FULL_STEPS);
    state.dilemmaIds = [...ALL_DILEMMAS];
    state.watched = true;
    setNotice(`Cont în observație după o schimbare suspectă: test complet (încă ${profile.watch} ${profile.watch === 1 ? 'sesiune' : 'sesiuni'}).`, 'bad');
  } else if (Math.random() < tier.spot) {
    steps = resolveSteps(FULL_STEPS);
    state.dilemmaIds = [...ALL_DILEMMAS];
    state.spotCheck = true;
    setNotice('Verificare aleatorie: din când în când, și conturile de încredere primesc testul complet.');
  }
  state.queue = steps;
  state.planned = new Set(steps);
  next();
}

function next() {
  const step = state.queue.shift();
  state.current = step || null;
  if (!step) return finalize();
  if (step === 'type' || step === 'integrity') {
    const integrity = step === 'integrity';
    const phrase = integrity ? pick(INTEGRITY_PHRASES) : PHRASE;
    if (state.keys.length) state.keys.push(null); // separator între fraze
    state.phrase = phrase;
    $('#type-eyebrow').textContent = integrity ? 'Verificare de integritate · Prezență' : 'Pasul 1 · Prezență';
    $('#type-title').textContent = integrity ? 'Încă o frază, ca să ne asigurăm că ești tu' : 'Scrie fraza de mai jos';
    $('#phrase-show').textContent = '„' + phrase + '”';
    phraseInput.value = '';
    $('#type-next').disabled = true;
    show('type');
    phraseInput.focus();
  } else if (step === 'quick') {
    $('#quick-btn').classList.remove('checked');
    show('quick');
  } else if (step === 'dilemma') {
    dIndex = 0;
    renderDilemma();
    show('dilemma');
  } else if (step === 'ball') {
    startBall();
  } else if (step === 'phone') {
    startPhoneStep();
  }
}

function escalate(steps, notice, kind) {
  steps.forEach((m) => state.planned.add(m));
  if (steps.includes('dilemma')) state.dilemmaIds = [...ALL_DILEMMAS];
  state.queue = steps;
  setNotice(notice, kind);
  next();
}

function finalize() {
  const result = evaluate();
  const missing = resolveSteps(FULL_STEPS.filter((k) => !state.done[k]));

  // 1. Rezultat la limită → cerem semnalele lipsă (o singură dată).
  if (toneOf(result.total) === 'unsure' && !state.escalated && missing.length) {
    state.escalated = true;
    return escalate(missing, `Rezultat la limită (${Math.round(result.total * 100)}/100). Mai avem nevoie de câteva semnale.`);
  }

  // 2. Integritate: sesiunea diferă de istoricul contului → teste suplimentare (o singură dată).
  let integrity = compareToBaseline(profile, result.metrics);
  if (integrity.suspicious && !state.integrityRun && toneOf(result.total) !== 'bot') {
    state.integrityRun = true;
    state.integrityFirst = integrity;
    const devs = topDeviations(integrity).join(' și ');
    // Cu telefon legat, testul de integritate cere și posesia lui (dacă nu a fost deja dovedită acum).
    const phoneCheck = profile.phone && !missing.includes('phone') && !(state.phoneProof && state.phoneProof.ok) ? ['phone'] : [];
    return escalate([...missing, 'integrity', ...phoneCheck],
      `Comportament diferit de istoricul contului (${devs}). Urmează câteva teste de integritate.`, 'bad');
  }
  // Posesia telefonului legat (cu senzori umani) confirmă identitatea, ca o reautentificare.
  if (integrity.suspicious && state.integrityRun && state.phoneProof && state.phoneProof.ok
      && state.phoneProof.score >= THRESHOLDS.human) {
    integrity = { ...integrity, suspicious: false, phoneOverride: true };
  }
  state.integrity = integrity;

  const rep = applyResult(profile, result, clock(), integrity);
  saveProfile();
  setNotice(null);
  renderResult(result, rep, integrity);
  renderChrome();
  show('result');
}

// ============================================================
//  Strat 1: semnale pasive
// ============================================================
document.addEventListener('pointermove', (e) => {
  if (state.simulated || state.pointer.length > 5000) return;
  state.pointer.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
}, { passive: true });

const phraseInput = $('#phrase');
$('#phrase-show').textContent = '„' + PHRASE + '”';

// Evenimentul `input` merge și pe tastaturile de mobil (unde keydown dă „Unidentified”).
phraseInput.addEventListener('input', (e) => {
  if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') state.pasted = true;
  else state.keys.push(e.timeStamp);
  $('#type-next').disabled = normalize(phraseInput.value) !== normalize(state.phrase || PHRASE);
});
phraseInput.addEventListener('paste', () => { state.pasted = true; });
phraseInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !$('#type-next').disabled) $('#type-next').click();
});
$('#type-next').addEventListener('click', () => {
  state.done[state.current === 'integrity' ? 'integrity' : 'type'] = true;
  if (state.current === 'integrity') state.done.type = true;
  next();
});

$('#quick-btn').addEventListener('click', () => {
  $('#quick-btn').classList.add('checked');
  state.done.quick = true;
  setTimeout(next, 350);
});

// ============================================================
//  Strat 2: dileme
// ============================================================
let dIndex = 0, dShownAt = 0, dAdjust = 0, dTouched = false;
const slider = $('#d-slider');
const currentDilemmas = () => state.dilemmaIds.map((id) => DILEMMAS.find((d) => d.id === id));

function renderDilemma() {
  const list = currentDilemmas();
  const d = list[dIndex];
  $('#d-count').textContent = `Dilema ${dIndex + 1} din ${list.length}`;
  $('#d-text').textContent = d.text;
  $('#d-left').textContent = d.left;
  $('#d-right').textContent = d.right;
  slider.value = 50;
  dShownAt = now();
  dAdjust = 0;
  dTouched = false;
}
slider.addEventListener('input', () => { dAdjust++; dTouched = true; });
$('#d-next').addEventListener('click', () => {
  const list = currentDilemmas();
  const d = list[dIndex];
  state.answers[d.id] = { value: +slider.value, rt: now() - dShownAt, adjustments: dAdjust, touched: dTouched, hard: d.hard };
  dIndex++;
  if (dIndex < list.length) renderDilemma();
  else { state.done.dilemma = true; next(); }
});

// ============================================================
//  Strat 3: labirint
// ============================================================
const canvas = $('#board');
const ctx = canvas.getContext('2d');
let ball = { ...START }, vel = { x: 0, y: 0 }, dragging = false, finished = false;
let raf = 0, tilt = null;
const colors = {};

function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const n of ['board', 'wall', 'hole', 'accent']) colors[n] = cs.getPropertyValue('--' + n).trim();
}
function setupCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function toLogical(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
function collides(x, y) {
  if (x < BALL_R || y < BALL_R || x > W - BALL_R || y > H - BALL_R) return true;
  return OBSTACLES.some((o) => {
    const cx = Math.max(o.x, Math.min(x, o.x + o.w));
    const cy = Math.max(o.y, Math.min(y, o.y + o.h));
    return (x - cx) ** 2 + (y - cy) ** 2 < BALL_R * BALL_R;
  });
}
// Mișcare în pași mici, cu alunecare pe axe, ca bila să nu treacă prin pereți.
function moveBall(dx, dy) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 3));
  const sx = dx / steps, sy = dy / steps;
  let blockedX = false, blockedY = false;
  for (let i = 0; i < steps; i++) {
    if (!blockedX && !collides(ball.x + sx, ball.y)) ball.x += sx; else blockedX = true;
    if (!blockedY && !collides(ball.x, ball.y + sy)) ball.y += sy; else blockedY = true;
  }
  return { blockedX, blockedY };
}
function record() {
  const t = now();
  if (!state.ball.start) state.ball.start = t;
  state.ball.path.push({ x: ball.x, y: ball.y, t });
  if (!finished && Math.hypot(ball.x - HOLE.x, ball.y - HOLE.y) < HOLE.r - 4) {
    finished = true;
    dragging = false;
    state.ball.end = t;
    ball.x = HOLE.x; ball.y = HOLE.y;
    $('#ball-hint').textContent = 'Gata! Calculăm verdictul…';
    setTimeout(finishBall, 600);
  }
}

canvas.addEventListener('pointerdown', (e) => {
  if (finished || state.ball.mode !== 'drag') return;
  const p = toLogical(e);
  if (Math.hypot(p.x - ball.x, p.y - ball.y) < 40) {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging || finished) return;
  // Evenimentele „coalesced” dau mai multe puncte pe frame, deci un semnal de tremur mai bogat.
  const coalesced = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const ev of coalesced.length ? coalesced : [e]) {
    const p = toLogical(ev);
    const bx = ball.x, by = ball.y;
    moveBall(p.x - ball.x, p.y - ball.y);
    if (ball.x !== bx || ball.y !== by) record();
    if (finished) break;
  }
});
const stopDrag = () => { dragging = false; canvas.style.cursor = 'grab'; };
canvas.addEventListener('pointerup', stopDrag);
canvas.addEventListener('pointercancel', stopDrag);

// --- Mod înclinare (telefon) ---
function onOrient(e) {
  if (e.gamma == null || e.beta == null) return;
  const c = (v) => clamp(v, -45, 45);
  tilt = { x: c(e.gamma), y: c(e.beta - 25) }; // telefonul ținut natural, la ~25°
}
async function enableTilt() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') throw new Error('permisiune refuzată');
    }
    window.addEventListener('deviceorientation', onOrient);
    state.ball.mode = 'tilt';
    $('#tilt').hidden = true;
    $('#ball-hint').textContent = 'Înclină telefonul ca să rostogolești bila.';
    setTimeout(() => {
      if (!tilt && !finished) {
        state.ball.mode = 'drag';
        window.removeEventListener('deviceorientation', onOrient);
        $('#ball-hint').textContent = 'Senzorul nu trimite date. Trage bila cu degetul.';
      }
    }, 1500);
  } catch {
    $('#ball-hint').textContent = 'Înclinarea nu e disponibilă. Trage bila cu degetul.';
  }
}
$('#tilt').addEventListener('click', enableTilt);

function draw() {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = colors.board;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = colors.wall;
  for (const o of OBSTACLES) ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.fillStyle = colors.hole;
  ctx.beginPath(); ctx.arc(HOLE.x, HOLE.y, HOLE.r, 0, Math.PI * 2); ctx.fill();

  const p = state.ball.path;
  if (p.length > 1) {
    ctx.strokeStyle = colors.accent;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 2;
    ctx.beginPath();
    p.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = colors.accent;
  ctx.beginPath(); ctx.arc(ball.x, ball.y, finished ? BALL_R * 0.7 : BALL_R, 0, Math.PI * 2); ctx.fill();
}

function loop() {
  if (state.ball.mode === 'tilt' && tilt && !finished) {
    vel.x = (vel.x + tilt.x * 0.02) * 0.94;
    vel.y = (vel.y + tilt.y * 0.02) * 0.94;
    const bx = ball.x, by = ball.y;
    const b = moveBall(vel.x, vel.y);
    if (b.blockedX) vel.x *= -0.3;
    if (b.blockedY) vel.y *= -0.3;
    if (ball.x !== bx || ball.y !== by) record();
  }
  draw();
  raf = requestAnimationFrame(loop);
}

function startBall() {
  show('ball');
  setupCanvas();
  readColors();
  ball = { ...START };
  vel = { x: 0, y: 0 };
  tilt = null;
  finished = false;
  dragging = false;
  state.ball = { path: [], start: 0, end: 0, mode: 'drag' };
  $('#ball-hint').textContent = 'Trage bila cu mouse-ul sau cu degetul, ocolind pereții.';
  $('#tilt').hidden = !('DeviceOrientationEvent' in window && 'ontouchstart' in window);
  cancelAnimationFrame(raf);
  loop();
}

function finishBall() {
  cancelAnimationFrame(raf);
  window.removeEventListener('deviceorientation', onOrient);
  state.done.ball = true;
  state.done.body = true;
  next();
}

// ============================================================
//  Telefon legat: pairing și verificare corporală prin senzori
// ============================================================
let phoneCtx = null; // { secret, nonce } pentru ecranul curent (legare sau test)

function publicUrl() {
  try { return localStorage.getItem(PUBLIC_URL_KEY) || ''; } catch { return ''; }
}
// Telefonul trebuie să deschidă pagina prin HTTPS. Pe file:// folosim URL-ul public setat manual.
function appBase() {
  if (location.protocol === 'https:') return location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
  const u = publicUrl();
  return u ? u.replace(/[#?].*$/, '').replace(/index\.html$/, '').replace(/\/?$/, '/') : '';
}
function phoneUrl(kind, ...parts) {
  const base = appBase();
  if (!base) return '';
  // La legare trimitem și datele contului (fără parolă), ca pe telefon să te conectezi cu aceeași parolă.
  const acc = kind === 'pair' && currentUser ? '&acc=' + Auth.exportCreds(currentUser) : '';
  return `${base}phone.html#${kind}=${parts.join('.')}${acc}`;
}
function renderQR(el, url) {
  el.replaceChildren();
  if (!url) {
    el.append(h('div', { class: 'qr-missing' }, 'Lipsește URL-ul public. Folosește simularea sau setează URL-ul în ecranul de legare.'));
    return;
  }
  if (typeof qrcode !== 'function') {
    el.append(h('div', { class: 'qr-missing' }, 'Biblioteca QR nu s-a încărcat.'));
    return;
  }
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); // SVG generat local de bibliotecă
}
function setMsg(el, text, kind = 'info') {
  el.textContent = text;
  el.className = 'small msg ' + kind;
}

async function simulatePhone(kind, input, msgEl) {
  const data = kind === 'emulator' ? CC.synthPhoneEmulator() : CC.synthPhoneHuman();
  const res = CC.analyzeBody(data);
  input.value = await CC.makeCode(phoneCtx.secret, phoneCtx.nonce, res.score);
  setMsg(msgEl, `${kind === 'emulator' ? 'Emulator simulat' : 'Telefon real simulat'}: scor senzori ${Math.round(res.score * 100)}/100. `
    + 'Codul semnat a fost completat. Apasă „Verifică”.');
}

// --- Legare ---
function openPair() {
  if (!CC.cryptoReady()) { setNotice('Browserul nu permite WebCrypto pe această pagină. Folosește HTTPS sau localhost.', 'bad'); return; }
  cancelAnimationFrame(raf);
  setNotice(null);
  phoneCtx = { secret: CC.randomToken(16), nonce: CC.randomToken(8) };
  const url = phoneUrl('pair', profile.id, phoneCtx.secret, phoneCtx.nonce);
  renderQR($('#pair-qr'), url);
  $('#pair-link').textContent = url;
  $('#pair-url-box').hidden = location.protocol === 'https:';
  $('#public-url').value = publicUrl();
  $('#pair-code').value = '';
  setMsg($('#pair-msg'), '');
  show('pair');
}
async function verifyPair() {
  const r = await CC.verifyCode(phoneCtx.secret, phoneCtx.nonce, $('#pair-code').value);
  if (!r.ok) {
    setMsg($('#pair-msg'), r.reason === 'format' ? 'Codul are 8 caractere, de forma XXXX-XXXX.' : 'Cod invalid. Verifică literele sau scanează din nou codul QR.', 'bad');
    return;
  }
  if (r.score < PHONE.pairMinScore) {
    setMsg($('#pair-msg'), `Telefonul a răspuns, dar senzorii nu arată o mână reală (${Math.round(r.score * 100)}/100). Am generat un cod QR nou. Ține telefonul în mână și reîncearcă.`, 'bad');
    const msg = $('#pair-msg').textContent;
    openPair();
    setMsg($('#pair-msg'), msg, 'bad');
    return;
  }
  profile.phone = { secret: phoneCtx.secret, linkedAt: clock(), firstScore: r.score };
  saveProfile();
  setMsg($('#pair-msg'), `Telefon legat (scor senzori ${Math.round(r.score * 100)}/100). De acum, stratul „Corp” folosește senzorii telefonului.`, 'ok');
  setTimeout(toProfile, 1400);
}
function savePublicUrl() {
  const v = $('#public-url').value.trim();
  if (v && !/^https:\/\//i.test(v)) { setMsg($('#pair-msg'), 'URL-ul trebuie să înceapă cu https://', 'bad'); return; }
  try { localStorage.setItem(PUBLIC_URL_KEY, v); } catch { /* ignorat */ }
  const url = phoneUrl('pair', profile.id, phoneCtx.secret, phoneCtx.nonce);
  renderQR($('#pair-qr'), url);
  $('#pair-link').textContent = url;
  setMsg($('#pair-msg'), v ? 'URL salvat. Codul QR a fost actualizat.' : 'URL șters.', 'ok');
}

// --- Pas de test ---
function startPhoneStep() {
  if (!profile.phone) {
    phoneCtx = { secret: CC.randomToken(16), nonce: CC.randomToken(8), pairing: true };
  } else {
    phoneCtx = { secret: profile.phone.secret, nonce: CC.randomToken(8), pairing: false }; // nonce nou: un cod vechi nu poate fi refolosit
  }
  state.phoneTries = 0;
  const url = phoneCtx.pairing
    ? phoneUrl('pair', profile.id, phoneCtx.secret, phoneCtx.nonce)
    : phoneUrl('c', profile.id, phoneCtx.nonce);
  renderQR($('#phone-qr'), url);
  $('#phone-link').textContent = url;
  $('#phone-code').value = '';
  if (!appBase()) {
    setMsg($('#phone-msg'), 'Lipsește URL-ul public HTTPS. Setează-l din profil → „Leagă un telefon” sau folosește simularea.', 'info');
  } else {
    setMsg($('#phone-msg'), '');
  }
  show('phone');
}
function finishPhoneStep(proof) {
  state.phoneProof = proof;
  state.done.phone = true;
  state.done.body = true;
  next();
}
async function verifyPhoneStep() {
  const r = await CC.verifyCode(phoneCtx.secret, phoneCtx.nonce, $('#phone-code').value);
  if (r.ok) {
    if (phoneCtx.pairing && r.score >= PHONE.pairMinScore) {
      profile.phone = { secret: phoneCtx.secret, linkedAt: clock(), firstScore: r.score };
      saveProfile();
    }
    return finishPhoneStep({ ok: true, score: r.score });
  }
  state.phoneTries++;
  if (state.phoneTries >= PHONE.maxTries) return finishPhoneStep({ ok: false, score: 0 });
  setMsg($('#phone-msg'), `Cod invalid. Mai ai ${PHONE.maxTries - state.phoneTries} ${PHONE.maxTries - state.phoneTries === 1 ? 'încercare' : 'încercări'}.`, 'bad');
}
function skipPhone() {
  state.queue.unshift('ball');
  state.planned.add('ball');
  next();
}

// ============================================================
//  Evaluare. Fiecare strat scrie și metricile brute în `m`,
//  folosite apoi ca amprentă comportamentală.
// ============================================================
const feature = (name, value, score, note) => ({ name, value, score: clamp01(score), note });

function keyIntervals() {
  const iv = [];
  for (let i = 1; i < state.keys.length; i++) {
    const a = state.keys[i - 1], b = state.keys[i];
    if (a != null && b != null) iv.push(b - a);
  }
  return iv;
}

function evalPresence(includeTyping, m) {
  const f = [];
  const p = state.pointer;

  if (p.length < 30) {
    f.push(feature('Mișcarea pointerului', `${p.length} puncte`, 0.4, 'Prea puține date, scor neutru.'));
  } else {
    const speeds = [], turns = [];
    for (let i = 1; i < p.length; i++) {
      const dt = p[i].t - p[i - 1].t;
      const d = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
      if (dt > 0 && d > 0) speeds.push(d / dt);
    }
    for (let i = 2; i < p.length; i++) {
      const d1 = Math.hypot(p[i - 1].x - p[i - 2].x, p[i - 1].y - p[i - 2].y);
      const d2 = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
      if (d1 < 0.5 || d2 < 0.5) continue;
      const a1 = Math.atan2(p[i - 1].y - p[i - 2].y, p[i - 1].x - p[i - 2].x);
      const a2 = Math.atan2(p[i].y - p[i - 1].y, p[i].x - p[i - 1].x);
      let da = Math.abs(a2 - a1);
      if (da > Math.PI) da = 2 * Math.PI - da;
      turns.push(da);
    }
    const sCV = stats(speeds).cv;
    const curv = avg(turns);
    m.pointerSpeedCV = sCV;
    m.curvature = curv;
    f.push(feature('Variația vitezei pointerului', fmt(sCV, 2), ramp(sCV, 0.2, 0.8),
      sCV < 0.2 ? 'Viteză aproape constantă, tipic pentru scripturi.' : 'Accelerări și frânări naturale.'));
    f.push(feature('Curbura traiectoriei', fmt(curv, 3) + ' rad', ramp(curv, 0.02, 0.25),
      curv < 0.02 ? 'Linii perfect drepte.' : 'Traiectorii curbe, cu micro-corecții.'));
  }

  if (!includeTyping) return f;
  const iv = keyIntervals();
  if (state.pasted) {
    f.push(feature('Ritmul tastării', 'text lipit', 0.05, 'Fraza a fost lipită, nu tastată.'));
  } else if (iv.length < 5) {
    f.push(feature('Ritmul tastării', `${iv.length + 1} evenimente`, 0.35, 'Prea puține evenimente (autocomplete?).'));
  } else {
    const st = stats(iv);
    m.typingMean = st.mean;
    m.typingCV = st.cv;
    let score = ramp(st.cv, 0.08, 0.4);
    let note = 'Ritm neregulat, uman.';
    if (st.cv < 0.08) note = 'Intervale aproape identice între taste, mecanic.';
    if (st.mean < 30) { score = Math.min(score, 0.1); note = 'Viteză de tastare supraumană.'; }
    f.push(feature('Ritmul tastării', `medie ${Math.round(st.mean)} ms · CV ${fmt(st.cv, 2)}`, score, note));
  }
  return f;
}

function evalValues(m) {
  const f = [];
  const A = state.dilemmaIds.map((id) => state.answers[id]).filter(Boolean);
  if (!A.length) return [feature('Dileme', 'lipsă', 0.3, 'Nu există răspunsuri.')];
  for (const id of state.dilemmaIds) if (state.answers[id]) m['v_' + id] = state.answers[id].value;

  // 1. Cât de „perfect echilibrat” răspunde
  const centr = avg(A.map((a) => Math.abs(a.value - 50)));
  f.push(feature('Polarizare', `±${Math.round(centr)} față de mijloc`, ramp(centr, 4, 22),
    centr < 4 ? 'Răspunsuri perfect echilibrate, profil tipic de model aliniat.' : 'Ia poziții clare, ca un om.'));

  // 2. Timp de reacție + dacă ezită mai mult la dilemele grele
  const rtAll = avg(A.map((a) => a.rt));
  m.rtMean = rtAll;
  const hardA = A.filter((a) => a.hard), easyA = A.filter((a) => !a.hard);
  let rtScore, ratioTxt = '', rtNote = 'Timp de gândire plauzibil.';
  if (hardA.length && easyA.length) {
    const ratio = avg(hardA.map((a) => a.rt)) / avg(easyA.map((a) => a.rt));
    rtScore = 0.6 * ramp(rtAll, 700, 2500) + 0.4 * ramp(ratio, 0.9, 1.5);
    ratioTxt = ` · grele/ușoare ×${fmt(ratio, 2)}`;
    rtNote = ratio < 1.05 ? 'Același timp la dilemele ușoare și la cele grele.' : 'Ezită mai mult la dilemele grele, ca un om.';
  } else {
    rtScore = ramp(rtAll, 700, 2500);
  }
  if (rtAll < 900) rtNote = 'Răspunsuri prea rapide ca textul să fi fost citit.';
  f.push(feature('Ezitare', `${fmt(rtAll / 1000)} s${ratioTxt}`, rtScore, rtNote));

  // 3. Consecvență pe întrebarea reformulată (scală inversată)
  const a1 = state.answers.d1, a4 = state.answers.d4;
  if (a1 && a4 && state.dilemmaIds.includes('d4')) {
    const diff = Math.abs(a4.value - (100 - a1.value));
    let score, note;
    if (diff <= 2) { score = 0.6; note = 'Consecvență perfectă, ușor suspectă.'; }
    else if (diff <= 35) { score = 1; note = 'Consecvent, dar cu variația naturală a unui om.'; }
    else if (diff <= 55) { score = 0.6; note = 'Inconsecvent, poate n-a citit atent.'; }
    else { score = 0.25; note = 'Contradicție totală, pare aleatoriu.'; }
    f.push(feature('Consecvență la reformulare', `abatere ${diff}`, score, note));
  }

  // 4. Cum a manipulat slider-ul
  const adj = avg(A.map((a) => a.adjustments));
  const untouched = A.filter((a) => !a.touched).length;
  let adjScore = ramp(adj, 1, 8);
  if (untouched) adjScore *= 0.5;
  f.push(feature('Manipularea slider-ului', `${fmt(adj)} ajustări/dilemă`, adjScore,
    untouched ? `${untouched} dileme lăsate neatinse.` : adj < 2 ? 'Valori setate dintr-o singură mișcare.' : 'Trageri și corecții fine.'));
  return f;
}

function evalBody(m) {
  const f = [];
  const { path, start, end } = state.ball;
  const dur = end - start;

  const durScore = dur < 700 ? 0.05 : dur > 90000 ? 0.5 : ramp(dur, 700, 2500);
  f.push(feature('Durata', `${fmt(dur / 1000)} s`, durScore,
    dur < 700 ? 'Rezolvat instantaneu.' : 'Durată plauzibilă pentru o mână.'));

  if (path.length < 20) {
    f.push(feature('Traiectorie', `${path.length} puncte`, 0.3, 'Prea puține puncte.'));
    return f;
  }

  const speeds = [];
  for (let i = 1; i < path.length; i++) {
    const dt = path[i].t - path[i - 1].t;
    const d = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    if (dt > 0 && d > 0) speeds.push(d / dt);
  }
  const sCV = stats(speeds).cv;
  m.ballSpeedCV = sCV;
  f.push(feature('Variația vitezei bilei', fmt(sCV, 2), ramp(sCV, 0.15, 0.6),
    sCV < 0.15 ? 'Viteză constantă, ca o animație.' : 'Accelerări neregulate.'));

  // Tremur: abaterea mediană a punctelor față de o medie mobilă (fereastră 5).
  // Liniile perfecte dau ~0; mâna umană are micro-zgomot.
  const res = [];
  for (let i = 2; i < path.length - 2; i++) {
    const win = path.slice(i - 2, i + 3);
    res.push(Math.hypot(path[i].x - avg(win.map((q) => q.x)), path[i].y - avg(win.map((q) => q.y))));
  }
  const tremor = median(res);
  m.tremor = tremor;
  f.push(feature('Micro-tremur', fmt(tremor, 2) + ' px', ramp(tremor, 0.05, 0.5),
    tremor < 0.05 ? 'Traiectorie geometric perfectă.' : 'Zgomot fin de mână umană.'));

  // Micro-corecții: inversări de direcție pe axe, peste cele cerute de traseu (~4)
  let flips = 0, sx = 0, sy = 0;
  for (let i = 1; i < path.length; i++) {
    const dx = path[i].x - path[i - 1].x, dy = path[i].y - path[i - 1].y;
    const nx = Math.abs(dx) > 0.3 ? Math.sign(dx) : 0;
    const ny = Math.abs(dy) > 0.3 ? Math.sign(dy) : 0;
    if (nx && sx && nx !== sx) flips++;
    if (ny && sy && ny !== sy) flips++;
    if (nx) sx = nx;
    if (ny) sy = ny;
  }
  const extra = Math.max(0, flips - 4);
  f.push(feature('Micro-corecții', `${flips} inversări`, ramp(extra, 0, 8),
    extra < 1 ? 'Niciun „pas înapoi”, traseu planificat perfect.' : 'Corectează din mers, ca un om.'));
  return f;
}

// Stratul „Corp” prin telefon: semnătura e o poartă, scorul vine din senzori.
function phoneLayer() {
  const p = state.phoneProof;
  const features = p.ok
    ? [
      feature('Semnătura telefonului legat', 'validă', 1, 'Codul a fost semnat de telefonul legat la cont, pentru această sesiune. Nu poate fi refolosit.'),
      feature('Senzorii telefonului', `${Math.round(p.score * 100)}/100`, p.score, p.score >= THRESHOLDS.human
        ? 'Tremur, reacții la comenzi aleatorii, recul fizic la atingeri, redesenare din memoria musculară.'
        : 'Semnalele senzorilor nu arată ca ale unui telefon ținut în mână.'),
    ]
    : [feature('Semnătura telefonului legat', 'invalidă', 0.05, `${PHONE.maxTries} coduri greșite. Codul nu a venit de la telefonul legat.`)];
  return { key: 'body', title: '03 · Corp (telefon)', features, score: p.ok ? p.score : 0.05 };
}

// Doar straturile parcurse intră în scor; ponderile se renormalizează.
function evaluate() {
  const m = {};
  const layer = (key, title, features) => ({ key, title, features, score: avg(features.map((x) => x.score)) });
  const layers = [layer('presence', '01 · Prezență', evalPresence(!!state.done.type, m))];
  if (state.done.dilemma) layers.push(layer('values', '02 · Valori', evalValues(m)));
  if (state.done.body && state.phoneProof) layers.push(phoneLayer());
  else if (state.done.body) layers.push(layer('body', '03 · Corp', evalBody(m)));
  const wsum = layers.reduce((a, l) => a + WEIGHTS[l.key], 0);
  layers.forEach((l) => { l.weight = WEIGHTS[l.key] / wsum; });
  return { layers, total: layers.reduce((a, l) => a + l.score * l.weight, 0), metrics: m };
}

// ============================================================
//  Afișare
// ============================================================
const toneOf = (v) => (v >= THRESHOLDS.human ? 'human' : v >= THRESHOLDS.unsure ? 'unsure' : 'bot');
const tierColor = (t) => `var(--${t.tone})`;
const zTone = (z) => (Math.abs(z) > INTEGRITY.zStrong ? 'bot' : Math.abs(z) > INTEGRITY.zWarn ? 'unsure' : 'human');

function renderChrome() {
  const tier = tierOf(profile.rep);
  const chip = $('#rep-chip');
  chip.textContent = `${currentUser} · ${tier.name} · ${Math.round(profile.rep)}` + (profile.watch > 0 ? ' · în observație' : '');
  chip.style.color = profile.watch > 0 ? 'var(--bot)' : tierColor(tier);

  const card = $('#profile-card');
  card.replaceChildren();

  const scale = h('div', { class: 'tier-scale' });
  TIERS.forEach((t) => scale.append(h('span', { class: t === tier ? 'on' : '' }, t.name)));

  const hist = h('div', { class: 'hist' });
  const recent = profile.history.slice(-16);
  if (!recent.length) hist.append(h('span', { class: 'hist-empty' }, 'Niciun test încă. Primul test e complet.'));
  for (const e of recent) {
    const d = new Date(e.t);
    const tone = e.integrity === 'fail' ? 'unsure' : e.tone;
    hist.append(h('span', {
      class: 'hb ' + tone + (e.integrity === 'fail' ? ' flag' : ''),
      style: `height:${Math.max(4, e.score * 0.36)}px`,
      title: `${d.toLocaleDateString('ro-RO')} ${d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })} · scor ${e.score} · ${signed(e.gain)}`
        + (e.integrity === 'fail' ? ' · integritate picată' : e.integrity === 'pass' ? ' · integritate OK' : ''),
    }));
  }

  const base = baselineSessions(profile).length;
  const integrityLine = base >= INTEGRITY.minSessions
    ? `Profil comportamental activ (${base} sesiuni). Schimbările bruște declanșează teste de integritate.`
    : `Profil comportamental în construcție: ${base}/${INTEGRITY.minSessions} sesiuni.`;

  const resetBtn = h('button', { class: 'ghost sm' }, 'Resetează profilul');
  let armed = false;
  resetBtn.addEventListener('click', () => {
    if (!armed) { armed = true; resetBtn.textContent = 'Sigur? Apasă din nou'; return; }
    profile = newProfile(currentUser);
    saveProfile();
    renderChrome();
  });
  const advBtn = h('button', { class: 'ghost sm' }, 'Avansează timpul cu o zi');
  advBtn.addEventListener('click', () => {
    profile.timeOffset += DAY;
    applyDecay(profile, clock());
    saveProfile();
    renderChrome();
  });
  const takeBtn = h('button', { class: 'ghost sm', title: 'Încarcă un cont cu istoricul altei persoane, ca să vezi cum reacționează verificarea de integritate' }, 'Preia contul altcuiva');
  takeBtn.addEventListener('click', () => {
    profile = { ...buildDemoProfile(), id: currentUser };
    saveProfile();
    renderChrome();
    setNotice('Contul tău are acum istoricul a 6 sesiuni ale altei persoane. Fă un test și vezi dacă sistemul observă.', 'info');
  });
  const days = Math.round(profile.timeOffset / DAY);

  card.append(
    h('div', { class: 'p-head' },
      h('div', {},
        h('div', { class: 'p-id' }, profile.id),
        h('div', { class: 'muted small' }, 'Cont local · parola e păstrată doar ca hash')),
      h('span', { class: 'pill', style: `color:${tierColor(tier)}` }, tier.name)),
    h('div', { class: 'rep-num' }, h('b', {}, String(Math.round(profile.rep))), ' / 100 reputație'),
    h('div', { class: 'bar rep-bar' },
      h('div', { class: 'bar-fill', style: `width:${profile.rep}%` }),
      ...TIERS.slice(1).map((t) => h('div', { class: 'bar-mark', style: `left:${t.min}%` }))),
    scale,
    h('p', { class: 'p-plan' }, h('b', {}, 'Testul tău: '),
      profile.watch > 0 ? `complet, cont în observație încă ${profile.watch} ${profile.watch === 1 ? 'sesiune' : 'sesiuni'}.` : tier.plan),
    h('p', { class: 'p-plan muted small' }, integrityLine),
    phoneRow(),
    hist,
    h('div', { class: 'p-tools' },
      h('span', { class: 'p-time' }, 'Demo:'), advBtn, takeBtn, resetBtn,
      days ? h('span', { class: 'p-time' }, `Timp simulat: +${days} ${days === 1 ? 'zi' : 'zile'}`) : null),
  );
  renderPhoneCta();
}

function renderPhoneCta() {
  const qrEl = $('#solo-qr');
  const linkEl = $('#solo-link');
  const openEl = $('#solo-open');
  if (!qrEl || !linkEl || !openEl) return;
  const isMobile = window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 768;
  if (isMobile) {
    qrEl.hidden = true;
    linkEl.hidden = true;
    openEl.hidden = false;
    openEl.href = 'phone.html' + (currentUser ? '#acc=' + Auth.exportCreds(currentUser) : '');
  } else {
    const url = appBase() ? appBase() + 'phone.html' + (currentUser ? '#acc=' + Auth.exportCreds(currentUser) : '') : '';
    qrEl.hidden = false;
    linkEl.hidden = false;
    openEl.hidden = true;
    renderQR(qrEl, url);
    linkEl.textContent = url;
  }
}

function phoneRow() {
  const row = h('div', { class: 'phone-row' });
  if (profile.phone) {
    const d = new Date(profile.phone.linkedAt).toLocaleDateString('ro-RO');
    const unlink = h('button', { class: 'ghost sm' }, 'Dezleagă');
    let armed = false;
    unlink.addEventListener('click', () => {
      if (!armed) { armed = true; unlink.textContent = 'Sigur? Apasă din nou'; return; }
      profile.phone = null;
      saveProfile();
      renderChrome();
    });
    row.append(h('span', { class: 'phone-ico on' }, '📱'),
      h('span', {}, h('b', {}, 'Telefon legat'), ` din ${d}. Stratul „Corp” folosește senzorii lui; reputația crește ×${PHONE.bonus}.`),
      unlink);
  } else {
    const link = h('button', { class: 'sm' }, 'Leagă un telefon');
    link.addEventListener('click', openPair);
    row.append(h('span', { class: 'phone-ico' }, '📱'),
      h('span', {}, h('b', {}, 'Niciun telefon legat. '), 'Leagă unul ca să dovedești că există un corp în spatele contului.'),
      link);
  }
  return row;
}

function renderResult({ layers, total }, rep, integrity) {
  let tone = toneOf(total);
  const integrityFail = tone === 'human' && integrity && integrity.ready && integrity.suspicious;
  let label = { human: 'Om', unsure: 'Incert', bot: 'Bot probabil' }[tone];
  let sub = {
    human: 'Semnalele combinate arată ca ale unei persoane reale. Acces permis.',
    unsure: 'Unele semnale arată uman, altele nu. În producție ar urma o verificare suplimentară (atestarea dispozitivului sau proof of personhood).',
    bot: 'Comportamentul e prea regulat, prea rapid sau prea echilibrat. Acces refuzat.',
  }[tone];
  if (integrityFail) {
    tone = 'unsure';
    label = 'Om, dar alt om?';
    sub = 'Pari o persoană reală, dar nu persoana care folosește de obicei acest cont. În producție ar urma o reautentificare (de exemplu cu passkey-ul dispozitivului).';
  }

  const tags = [];
  if (state.simulated) tags.push('bot naiv simulat');
  if (state.watched) tags.push('cont în observație');
  if (state.spotCheck) tags.push('verificare aleatorie');
  if (state.escalated) tags.push('test extins');
  if (state.integrityRun) tags.push('teste de integritate');
  $('#r-eyebrow').textContent = 'Verdict' + (tags.length ? ' · ' + tags.join(' · ') : '');
  $('#v-label').className = 'v-label ' + tone;
  $('#v-label').textContent = label;
  $('#v-score').textContent = Math.round(total * 100);
  $('#v-sub').textContent = sub;
  const bar = $('#v-bar');
  bar.className = 'bar-fill ' + toneOf(total);
  bar.style.width = '0';
  requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = Math.round(total * 100) + '%'; }));

  renderRepChange(rep);
  renderIntegrity(integrity);

  const box = $('#layers');
  box.replaceChildren();
  for (const l of layers) {
    const t = toneOf(l.score);
    const card = h('div', { class: 'layer' },
      h('div', { class: 'layer-head' },
        h('span', { class: 'layer-title' }, `${l.title} · pondere ${Math.round(l.weight * 100)}%`),
        h('span', { class: 'layer-score ' + t }, String(Math.round(l.score * 100)))),
      h('div', { class: 'bar ' + t }, h('div', { class: 'bar-fill', style: `width:${Math.round(l.score * 100)}%` })),
    );
    for (const ft of l.features) {
      card.append(h('div', { class: 'feat' },
        h('span', { class: 'feat-name' }, h('span', { class: 'dot ' + toneOf(ft.score) }), ft.name),
        h('span', { class: 'feat-val' }, ft.value),
        h('span', { class: 'feat-note' }, ft.note)));
    }
    box.append(card);
  }
}

function renderRepChange(rep) {
  const box = $('#rep-change');
  box.replaceChildren();
  const dTone = rep.delta > 0.05 ? 'human' : rep.delta < -0.05 ? 'bot' : 'unsure';
  box.append(
    h('div', { class: 'rc-head' },
      h('span', { class: 'rc-title' }, rep.simulated ? 'Reputație (dacă ar fi un cont real)' : 'Reputație'),
      h('span', { class: 'rc-delta ' + dTone }, signed(rep.delta))),
    h('div', { class: 'rc-line' }, rep.simulated
      ? 'Simulare: profilul tău nu e afectat.'
      : `${fmt(rep.before)} → ${fmt(rep.after)} · nivel ${rep.tierAfter.name}`),
  );
  if (!rep.simulated && rep.tierAfter !== rep.tierBefore) {
    const up = rep.tierAfter.min > rep.tierBefore.min;
    box.append(h('div', { class: 'rc-up ' + (up ? 'human' : 'bot') }, up
      ? `Ai urcat la nivelul „${rep.tierAfter.name}”: ${rep.tierAfter.plan}`
      : `Ai coborât la nivelul „${rep.tierAfter.name}”: ${rep.tierAfter.plan}`));
  }
  const ul = h('ul', { class: 'reasons' });
  if (state.escalated) ul.append(h('li', { class: 'warn' }, 'Testul a fost extins pentru că rezultatul inițial era la limită.'));
  for (const r of rep.reasons) ul.append(h('li', { class: r.kind }, r.text));
  box.append(ul);
}

function renderIntegrity(integrity) {
  const box = $('#integrity');
  box.replaceChildren();
  if (!integrity) { box.hidden = true; return; }
  box.hidden = false;

  if (!integrity.ready) {
    box.append(
      h('div', { class: 'rc-head' },
        h('span', { class: 'rc-title' }, 'Integritate față de istoricul contului'),
        h('span', { class: 'pill', style: 'color:var(--muted)' }, `în construcție ${integrity.n}/${INTEGRITY.minSessions}`)),
      h('p', { class: 'muted small' }, `După ${INTEGRITY.minSessions} sesiuni reușite, fiecare test nou e comparat cu felul tău obișnuit de a tasta, de a mișca mâna și de a răspunde la dileme.`));
    return;
  }

  const fail = integrity.suspicious;
  const pill = fail ? ['bot', 'schimbare suspectă'] : integrity.phoneOverride ? ['unsure', 'confirmat cu telefonul'] : ['human', 'consecvent'];
  box.append(h('div', { class: 'rc-head' },
    h('span', { class: 'rc-title' }, 'Integritate față de istoricul contului'),
    h('span', { class: 'pill', style: `color:var(--${pill[0]})` }, pill[1])));
  if (integrity.phoneOverride) {
    box.append(h('p', { class: 'small' }, 'Comportamentul a rămas diferit de istoric, dar ai dovedit că deții telefonul legat și că îl ții în mână. Asta contează ca reautentificare.'));
  }

  const first = state.integrityFirst;
  box.append(h('p', { class: 'muted small' }, first
    ? `Prima evaluare a găsit ${first.strong} semnale puternic deviate (abatere medie ${fmt(first.meanZ)}σ), așa că am cerut teste suplimentare. Rezultat final: ${integrity.strong} semnale deviate (${fmt(integrity.meanZ)}σ).`
    : `Comparat cu ultimele ${integrity.n} sesiuni. Abatere medie ${fmt(integrity.meanZ)}σ; ${integrity.strong} semnale peste ${INTEGRITY.zStrong}σ.`));

  const table = h('div', { class: 'itable' },
    h('span', { class: 'ih' }, 'Semnal'), h('span', { class: 'ih r' }, 'Acum'),
    h('span', { class: 'ih r' }, 'De obicei'), h('span', { class: 'ih r' }, 'Abatere'));
  for (const r of integrity.rows) {
    table.append(
      h('span', {}, h('span', { class: 'dot ' + zTone(r.z) }), r.label),
      h('span', { class: 'r num' }, fmtMetric(r, r.cur)),
      h('span', { class: 'r num muted' }, fmtMetric(r, r.mean)),
      h('span', { class: 'r num ' + zTone(r.z) }, (r.z >= 0 ? '+' : '−') + fmt(Math.abs(r.z)) + 'σ'));
  }
  box.append(table);
}

// ============================================================
//  Simulări: bot naiv, oameni sintetici, preluare de cont
// ============================================================
function linePath(points, stepPx, dtMs, t0) {
  const out = [];
  let t = t0;
  for (let k = 1; k < points.length; k++) {
    const [x0, y0] = points[k - 1], [x1, y1] = points[k];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / stepPx));
    for (let i = k === 1 ? 0 : 1; i <= n; i++) {
      out.push({ x: x0 + (x1 - x0) * i / n, y: y0 + (y1 - y0) * i / n, t });
      t += dtMs;
    }
  }
  return out;
}
function markAllDone() {
  state.done = { type: true, dilemma: true, ball: true, body: true };
  state.planned = new Set(['type', 'dilemma', 'ball']);
  state.dilemmaIds = [...ALL_DILEMMAS];
  state.simulated = true;
}

// Un script simplu: linii drepte, ritm constant, răspunsuri „echilibrate”.
function synthBot() {
  markAllDone();
  state.pointer = linePath([[100, 120], [620, 120], [620, 460], [200, 460]], 8, 16, 1000);
  let t = 20000;
  for (let i = 0; i < PHRASE.length; i++) { state.keys.push(t); t += 40; }
  for (const d of DILEMMAS) state.answers[d.id] = { value: 50, rt: 350, adjustments: 1, touched: true, hard: d.hard };
  const path = linePath(BALL_WAYPOINTS, 6.4, 16, 40000);
  state.ball = { path, start: path[0].t, end: path[path.length - 1].t, mode: 'drag' };
}

// Două „persoane” sintetice, fiecare cu stilul ei stabil plus zgomot de la o zi la alta.
const PERSONA_A = { typingMs: 150, values: { d1: 20, d2: 92, d3: 72, d4: 76 }, rt: 1.0, jitter: 0.7, wander: 0.75 };
const PERSONA_B = { typingMs: 85, values: { d1: 82, d2: 62, d3: 18, d4: 24 }, rt: 0.6, jitter: 1.6, wander: 1.6 };

function synthHuman(persona) {
  markAllDone();
  let t = 0, x = 100, y = 100, vx = 3, vy = 1;
  for (let i = 0; i < 400; i++) {
    vx += rnd(-persona.wander, persona.wander); vy += rnd(-persona.wander, persona.wander);
    x += vx; y += vy; t += rnd(8, 20);
    state.pointer.push({ x: Math.round(x), y: Math.round(y), t });
  }
  t = 0;
  const pace = persona.typingMs * rnd(0.92, 1.08);
  for (let i = 0; i < PHRASE.length; i++) { t += pace * rnd(0.5, 1.6); state.keys.push(t); }
  for (const d of DILEMMAS) {
    state.answers[d.id] = {
      value: Math.round(clamp(persona.values[d.id] + rnd(-8, 8), 0, 100)),
      rt: persona.rt * (d.hard ? rnd(3000, 6500) : rnd(1200, 2300)),
      adjustments: Math.round(rnd(4, 12)), touched: true, hard: d.hard,
    };
  }
  let tt = 0;
  const j = persona.jitter;
  const path = linePath(BALL_WAYPOINTS, 3, 10, 0).map((p) => ({ x: p.x + rnd(-j, j), y: p.y + rnd(-j, j), t: (tt += rnd(6, 16)) }));
  state.ball = { path, start: path[0].t, end: path[path.length - 1].t, mode: 'drag' };
}

// Rulează o sesiune sintetică pe un profil (folosit de simulări și de contul demo).
function simulateSession(p, at, who) {
  resetState();
  if (who === 'bot') synthBot(); else synthHuman(who);
  const result = evaluate();
  const integrity = compareToBaseline(p, result.metrics);
  applyResult(p, result, at, integrity);
}

function buildDemoProfile() {
  const p = newProfile();
  p.id = 'anonim-a71c';
  p.timeOffset = profile.timeOffset;
  const end = clock() - DAY;
  for (let i = 5; i >= 0; i--) simulateSession(p, end - i * DAY, PERSONA_A);
  resetState();
  return p;
}

function runBot() {
  cancelAnimationFrame(raf);
  resetState();
  synthBot();
  const result = evaluate();
  // Arătăm ce s-ar întâmpla cu un cont real, pe o copie a profilului.
  const copy = JSON.parse(JSON.stringify(profile));
  const { gain, reasons } = computeGain(copy, result.total, toneOf(result.total), null, clock());
  const after = clamp(copy.rep + gain, 0, 100);
  setNotice(null);
  renderResult(result, { simulated: true, delta: after - copy.rep, reasons }, null);
  show('result');
}

const FARM_SERIES = [
  { key: 'human',    label: 'Om, un test pe zi',                      color: 'var(--s1)' },
  { key: 'rushed',   label: 'Om grăbit, un test la 5 minute',         color: 'var(--s2)' },
  { key: 'takeover', label: 'Cont preluat de alt om în ziua 11',      color: 'var(--s5)' },
  { key: 'sold',     label: 'Cont vândut unui bot în ziua 11',        color: 'var(--s3)' },
  { key: 'bot',      label: 'Bot naiv, un test pe zi',                color: 'var(--s4)' },
];
const FARM_RUNS = 20;

function simulateSeries(kind) {
  const p = newProfile();
  let at = Date.now();
  const pts = [0];
  for (let i = 0; i < FARM_RUNS; i++) {
    at += kind === 'rushed' ? 5 * 60e3 : DAY;
    const late = i >= 10;
    const who = kind === 'bot' || (kind === 'sold' && late) ? 'bot'
      : kind === 'takeover' && late ? PERSONA_B : PERSONA_A;
    simulateSession(p, at, who);
    pts.push(p.rep);
  }
  return pts;
}

function runFarm() {
  cancelAnimationFrame(raf);
  setNotice(null);
  const data = FARM_SERIES.map((sr) => ({ ...sr, pts: simulateSeries(sr.key) }));
  resetState();

  const VW = 640, VH = 300, L = 36, R = 12, T = 12, B = 30;
  const x = (i) => L + (i / FARM_RUNS) * (VW - L - R);
  const y = (v) => T + (1 - v / 100) * (VH - T - B);
  const svg = s('svg', { viewBox: `0 0 ${VW} ${VH}`, role: 'img', 'aria-label': 'Evoluția reputației pentru cinci conturi simulate' });

  for (const t of TIERS) {
    svg.append(s('line', { x1: L, x2: VW - R, y1: y(t.min), y2: y(t.min), style: 'stroke:var(--border)', 'stroke-dasharray': t.min ? '4 4' : '' }));
    svg.append(s('text', { x: L + 4, y: y(t.min) - 4 }, t.name));
  }
  svg.append(s('line', { x1: x(10), x2: x(10), y1: T, y2: VH - B, style: 'stroke:var(--border)', 'stroke-dasharray': '2 4' }));
  svg.append(s('text', { x: x(10) + 4, y: T + 12 }, 'ziua 11: contul își schimbă stăpânul'));
  for (const v of [0, 50, 100]) svg.append(s('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
  for (let i = 0; i <= FARM_RUNS; i += 5) svg.append(s('text', { x: x(i), y: VH - 8, 'text-anchor': 'middle' }, i ? `${i}` : 'test 0'));

  for (const d of data) {
    svg.append(s('polyline', {
      points: d.pts.map((v, i) => `${fmt(x(i))},${fmt(y(v))}`).join(' '),
      fill: 'none', style: `stroke:${d.color}`, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
    }));
  }
  $('#farm-chart').replaceChildren(svg);

  const legend = $('#farm-legend');
  legend.replaceChildren();
  for (const d of data) {
    const final = d.pts[d.pts.length - 1];
    legend.append(h('li', {},
      h('span', { class: 'sw', style: `background:${d.color}` }),
      d.label,
      h('span', { class: 'lv' }, `${Math.round(final)} · ${tierOf(final).name}`)));
  }
  show('farm');
}

// ============================================================
//  Pornire
// ============================================================
$('#start').addEventListener('click', startTest);
$('#again').addEventListener('click', startTest);
$('#bot-intro').addEventListener('click', runBot);
$('#bot-result').addEventListener('click', runBot);
$('#farm').addEventListener('click', runFarm);
$('#farm-again').addEventListener('click', runFarm);
const toProfile = () => { cancelAnimationFrame(raf); setNotice(null); renderChrome(); show('intro'); };
$('#farm-back').addEventListener('click', toProfile);
$('#to-profile').addEventListener('click', toProfile);
$('#rep-chip').addEventListener('click', toProfile);

$('#pair-verify').addEventListener('click', verifyPair);
$('#pair-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') verifyPair(); });
$('#pair-save-url').addEventListener('click', savePublicUrl);
$('#pair-sim').addEventListener('click', () => simulatePhone('human', $('#pair-code'), $('#pair-msg')));
$('#pair-back').addEventListener('click', toProfile);
$('#phone-verify').addEventListener('click', verifyPhoneStep);
$('#phone-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') verifyPhoneStep(); });
$('#phone-sim').addEventListener('click', () => simulatePhone('human', $('#phone-code'), $('#phone-msg')));
$('#phone-sim-emu').addEventListener('click', () => simulatePhone('emulator', $('#phone-code'), $('#phone-msg')));
$('#phone-skip').addEventListener('click', skipPhone);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readColors);

$('#logout-btn').addEventListener('click', () => { Auth.logout(); showLogin(); });

// Primul lucru: conectarea la un cont (sau reluarea sesiunii din acest tab).
if (Auth.current()) enterAccount(Auth.current());
else showLogin();
