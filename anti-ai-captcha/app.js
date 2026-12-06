'use strict';

/* ============================================================
   BIOSEAL · Active Biophysical Liveness & Continuity — prototip
   3 straturi: Prezență (pasiv), Valori (dileme), Corp (labirint)
   + cont de reputație: testul devine mai scurt în timp
   + integritate: comparăm sesiunea curentă cu istoricul contului;
     schimbările suspecte declanșează teste suplimentare.
   Toate scorurile de semnal sunt 0..1 = „cât de uman pare”.
   ============================================================ */

// Cererea de la DB Vault contează doar pe adresa la care trimite banca (index.html?from=bank).
// Deschisă direct (/), aplicația uită o cerere rămasă în tab, ca să nu apară pe ecranul de conectare și pe profil.
try {
  if (new URLSearchParams(location.search).get('from') !== 'bank') sessionStorage.removeItem('cc-bank-gate');
} catch { /* fără sessionStorage */ }

// ---------- Configurare test ----------
const PHRASE = 'sunt un om viu, doar am dormit puțin';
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
// Telefonul nu mai face parte din fiecare test: e verificat periodic (vezi PHONE.checkEveryDays).
// Pasul „Corp” din test folosește deocamdată labirintul, până se stabilesc testele anti-robot.
const bodyStep = () => 'ball';
const resolveSteps = (list) => list.map((s) => (s === 'body' ? bodyStep() : s));
const PHONE = {
  maxTries: 3, bonus: 1.2, pairMinScore: 0.5,
  checkEveryDays: 7,      // verificarea periodică a telefonului
  checkMinScore: 0.5,     // sub acest scor de senzori, verificarea pică
  failPenalty: -5,        // verificare picată (senzorii nu arată un telefon ținut în mână)
  resetPenalty: -2,       // același model, dar datele browserului șterse
  changePenalty: -5,      // alt telefon decât data trecută
  repeatPenalty: -12,     // al doilea (sau mai mult) telefon diferit în fereastra de mai jos
  repeatWindowDays: 30,
  watchOnRepeat: 2,       // sesiuni în observație după schimbări repetate
};
const PUBLIC_URL_KEY = 'cc_public_url';

const WEIGHTS = { presence: 0.30, values: 0.35, body: 0.35 };
const THRESHOLDS = { human: 0.65, unsure: 0.40 };

// ---------- Configurare reputație ----------
const HOUR = 3600e3, DAY = 24 * HOUR;
const TIERS = [
  { min: 0,  name: 'Nou',          tone: 'muted',  steps: ['breath'], dilemmas: [], spot: 0,
    plan: '1 test activ pe verificare (Testul aburirii · ~8 s). Prag de convingere: 65/100.' },
  { min: 30, name: 'Cunoscut',     tone: 'unsure', steps: ['breath'], dilemmas: [], spot: 0,
    plan: '1 test activ pe verificare (Testul aburirii · ~8 s). Prag de convingere: 62/100.' },
  { min: 60, name: 'De încredere', tone: 'accent', steps: ['breath'], dilemmas: [], spot: 0,
    plan: '1 test activ pe verificare (Testul aburirii · ~8 s). Prag de convingere: 58/100.' },
  { min: 85, name: 'Verificat',    tone: 'human',  steps: ['breath'], dilemmas: [], spot: 0,
    plan: '1 test activ pe verificare (Testul aburirii · ~8 s). Prag de convingere: 58/100.' },
];
const REP = {
  baseGain: 12,          // câștig maxim la scor 100
  botPenalty: -25,
  unsurePenalty: -5,
  integrityPenalty: -10,
  dailyCap: 15,
  decayPerWeek: 3,
  watchSessions: 2,      // după un verdict bot/suspect: atâtea sesiuni cu prag ridicat
};
function convictionThreshold(p) {
  if (p && p.watch > 0) return 0.72;
  const rep = (p && p.rep) || 0;
  if (rep >= 60) return 0.58;
  if (rep >= 30) return 0.62;
  return 0.65;
}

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
  return { v: 1, id, created: Date.now(), rep: 0, history: [], lastActivity: 0, decayWeeks: 0, timeOffset: 0, watch: 0, phone: null, testCursor: 0, lastReport: null };
}
let currentUser = null;       // contul conectat; null = ecranul de conectare
let profile = newProfile();   // înlocuit la conectare cu profilul contului
function saveProfile() {
  if (currentUser) Auth.update(currentUser, { profile });
}

// Conectare la un cont: încarcă profilul lui (reputație, istoric, telefon legat).
const isAdmin = () => !!currentUser && Auth.isAdmin(currentUser);
// Acțiuni pornite din panoul de admin: index.html#admin=bot|farm|takeover|nophone
let pendingAdminAction = (location.hash.match(/admin=([a-z0-9-]+)/) || [])[1] || null;
let adminForcedTest = null; // testul ales (din panoul de admin sau din manechin) pentru următoarea verificare
if (pendingAdminAction) history.replaceState(null, '', location.pathname + location.search);

function runAdminAction(action) {
  if (!isAdmin()) return;
  if (action.startsWith('test-')) {
    const t = CC.testById(action.slice(5));
    if (t && t.ready) { adminForcedTest = t; renderChrome(); startTest(); }
    else setNotice('Testul ales nu are încă implementare în fluxul modular.', 'warn');
    return;
  }
  if (action === 'bot') runBot();
  else if (action === 'farm') runFarm();
  else if (action === 'nophone') { skipLink = true; renderChrome(); }
  else if (action === 'takeover') {
    profile = { ...buildDemoProfile(), id: currentUser, phone: profile.phone };
    saveProfile();
    renderChrome();
    setNotice('Contul are acum istoricul a 6 sesiuni ale altei persoane. Fă un test și vezi dacă sistemul observă.', 'info');
  }
}

function enterAccount(user) {
  // Conturile doar de vizualizare (robot / om) nu fac teste: văd doar manechinul.
  if (Auth.viewOnly(user)) { location.href = 'profile.html'; return; }
  currentUser = user;
  skipLink = false; // legarea telefonului e obligatorie la intrare
  pairCtx = null;
  const acc = Auth.get(user);
  profile = acc && acc.profile && acc.profile.v === 1
    ? { watch: 0, phone: null, ...acc.profile, id: user }
    : newProfile(user);
  applyDecay(profile, clock());
  saveProfile();
  $('#logout-btn').hidden = false;
  $('#rep-chip').hidden = false;
  $('#admin-link').hidden = !isAdmin();
  setNotice(null);
  renderChrome();
  show('intro');
  if (pendingAdminAction) { runAdminAction(pendingAdminAction); pendingAdminAction = null; }
}
// ---------- Ecranul de conectare: formular + portretul cyborgului ----------
let lxMode = 'login', lxPortrait = null, lxBusy = false, introNext = false;
function lxSetMode(mode) {
  lxMode = mode;
  document.querySelectorAll('.lx-tab').forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  const create = mode === 'create';
  $('#lx-title').textContent = create ? 'Creează un cont' : 'Bine ai revenit';
  $('#lx-sub').textContent = create ? 'Contul păstrează reputația, istoricul testelor și telefonul legat.' : 'Introdu datele contului pentru atestare.';
  $('#lx-pw2-wrap').hidden = !create;
  $('#lx-forgot-row').hidden = create;
  $('#lx-pw').autocomplete = create ? 'new-password' : 'current-password';
  $('#lx-submit').firstChild.textContent = create ? 'Creează contul' : 'Atestare client';
  lxMsg('');
}
function lxMsg(text, kind = 'bad') {
  const m = $('#lx-msg');
  m.textContent = text || '';
  m.className = 'lx-msg ' + (text ? kind : '');
  if (text && kind === 'bad') { const c = $('#lx-form'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); }
}
function lxMountPortrait() {
  if (lxPortrait || !window.Body3D || !Body3D.mountPortrait) return;
  lxPortrait = Body3D.mountPortrait($('#lx-stage'));
}
function initLoginScreen() {
  lxSetMode('login');
  // portal de verificare: dacă a venit dintr-o aplicație parteneră (bank.html), arătăm cine cere atestarea și pentru ce
  let gate = null;
  try { gate = JSON.parse(sessionStorage.getItem('cc-bank-gate') || 'null'); } catch { gate = null; }
  $('#lx-request').hidden = !gate;
  if (gate) {
    const req = window.BioPolicy ? BioPolicy.pendingRequest() : null;
    $('#lx-request-op').textContent = (gate.label || 'operațiune critică')
      + (req ? ` · importanță ${BioPolicy.LEVELS[req.level].name.toLowerCase()}; numărul de teste se stabilește după conectare, din încrederea în cont` : '');
  }
  $('#lx-pw').value = '';
  $('#lx-pw2').value = '';
  document.body.classList.remove('lx-leaving');
  if (window.Body3D) lxMountPortrait();
  else window.addEventListener('body3d-ready', lxMountPortrait, { once: true });
  setTimeout(() => { if (document.body.classList.contains('login-mode')) $('#lx-user').focus(); }, 400);
}
async function lxSubmit(e) {
  e.preventDefault();
  if (lxBusy) return;
  const user = Auth.normUser($('#lx-user').value);
  const pw = $('#lx-pw').value;
  const btn = $('#lx-submit');
  if (!user || !pw) { lxMsg('Completează utilizatorul și parola.'); return; }
  lxBusy = true;
  btn.disabled = true;
  btn.classList.add('busy');
  try {
    if (lxMode === 'create') {
      const err = Auth.validateNew(user, pw, $('#lx-pw2').value);
      if (err) { lxMsg(err); return; }
      await Auth.create(user, pw);
    } else {
      const r = await Auth.verify(user, pw);
      if (!r.ok) { lxMsg(r.msg); $('#lx-pw').select(); return; }
    }
    Auth.login(user);
    lxMsg('');
    await lxTransition(user);
  } finally {
    lxBusy = false;
    btn.disabled = false;
    btn.classList.remove('busy');
  }
}
// Tranziția: formularul pleacă, portretul face zoom out până la manechinul întreg,
// apoi pagina cu manechinul apare peste el.
async function lxTransition(user) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!lxPortrait || reduce || Auth.viewOnly(user)) { lxDisposePortrait(); enterAccount(user); return; }
  document.body.classList.add('lx-leaving');
  await lxPortrait.zoomOut(1.7);
  introNext = true;
  const stage = $('#lx-stage');
  // scena rămâne deasupra cât apare pagina nouă, apoi se stinge
  stage.classList.add('lx-handoff');
  document.body.appendChild(stage);
  enterAccount(user);
  // scena de conectare se așază exact peste scena manechinului: același cadru, apoi se stinge
  const target = $('#home-ready').hidden ? null : $('#body-stage');
  if (target) {
    const r = target.getBoundingClientRect();
    Object.assign(stage.style, { inset: 'auto', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  setTimeout(() => { introNext = false; }, 1500);
  document.body.classList.remove('lx-leaving');
  requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.add('lx-fade')));
  setTimeout(() => { lxDisposePortrait(); stage.classList.remove('lx-handoff', 'lx-fade'); stage.removeAttribute('style'); $('#s-login .lx').prepend(stage); }, 900);
}
function lxDisposePortrait() {
  if (lxPortrait) { lxPortrait.dispose(); lxPortrait = null; }
}
$('#lx-form').addEventListener('submit', lxSubmit);
document.querySelectorAll('.lx-tab').forEach((b) => b.addEventListener('click', () => lxSetMode(b.dataset.mode)));
$('#lx-forgot').addEventListener('click', () => lxMsg('Parola nu poate fi recuperată: pe dispozitiv rămâne doar un hash. Cere unui administrator să-ți reseteze contul.', 'info'));

function showLogin() {
  cancelAnimationFrame(raf);
  currentUser = null;
  profile = newProfile();
  $('#logout-btn').hidden = true;
  $('#rep-chip').hidden = true;
  $('#admin-link').hidden = true;
  setNotice(null);
  initLoginScreen();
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
    reasons.push({ kind: 'bad', text: `Verdict „sintetic”: penalizare ${REP.botPenalty}. O greșeală costă mai mult decât aduc câteva teste reușite.` });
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
    reasons.push({ kind: 'ok', text: `Verificat cu telefonul legat: ×${PHONE.bonus}.` });
  }
  if (state.attempts && state.attempts.length > 1) {
    gain *= 0.6;
    reasons.push({ kind: 'warn', text: 'Confirmat abia la al doilea test (re-verificare): câștig ajustat ×0,6.' });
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
  if (failed || tone === 'bot') p.watch = REP.watchSessions;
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
    breathData: null,
    attempts: [],
    activeTest: null,
    lastReport: null,
    queue: [], planned: new Set(), done: {}, current: null,
    escalated: false, spotCheck: false, watched: false, simulated: false,
    integrityRun: false, integrityFirst: null, integrity: null,
    phoneProof: null, phoneTries: 0,
  };
}
resetState();

const STEP_KEYS = ['prep', 'test', 'confirm', 'result'];
const STEP_OF = { type: 1, quick: 1, integrity: 2, dilemma: 1, ball: 1, phone: 1, breath: 1, result: 3 };
const STEP_ALIASES = { prep: [], test: ['breath', 'ball', 'phone', 'type', 'dilemma'], confirm: ['confirm'], result: [] };
const SCAN_SCREENS = new Set(['breath', 'result', 'phone', 'type', 'dilemma', 'ball', 'quick', 'farm']);
// Schimbarea de ecran rămâne sincronă (codul de după show() măsoară canvas-uri și pornește camera);
// tranziția e doar CSS, pe .screen.active.
function show(name) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('active', el.id === 's-' + name));
  document.body.classList.toggle('scan', SCAN_SCREENS.has(name));
  document.body.classList.toggle('login-mode', name === 'login');
  syncProMode(name);
  document.body.classList.toggle('home-full', name === 'intro' && !$('#home-ready').hidden);
  const screen = name === 'breath' && state.attempts && state.attempts.length > 0 ? 'confirm' : name;
  const inTest = screen in STEP_OF || screen === 'confirm';
  $('#steps').classList.toggle('off', !inTest || screen === 'result' && state.simulated);
  const curIdx = screen === 'confirm' ? 2 : STEP_OF[screen];
  document.querySelectorAll('#steps li').forEach((li, i) => {
    const done = inTest && i < curIdx;
    const cur = inTest && i === curIdx;
    const skipped = inTest && i === 2 && screen === 'result' && (!state.attempts || state.attempts.length < 2);
    li.classList.toggle('current', cur);
    li.classList.toggle('done', !!done && !cur && !skipped);
    li.classList.toggle('skipped', skipped);
  });
  window.scrollTo({ top: 0 });
}
// Stilul „pro” (luminos, sobru): conectarea și ecranele de legare / verificare a telefonului.
let shownScreen = 'login';
function syncProMode(name) {
  if (name) shownScreen = name;
  // tot ce e în index în afară de manechin (care are propriul stil întunecat)
  const mannequin = shownScreen === 'intro' && !$('#home-ready').hidden;
  document.body.classList.toggle('pro', !mannequin);
}
function setNotice(text, kind = 'warn') {
  const n = $('#notice');
  n.hidden = !text;
  n.textContent = text || '';
  n.className = 'notice ' + kind;
}

// ---------- Flux modular: 1 singur test din ciclul activ ----------
function startTest() {
  // Testele se fac doar cu telefonul legat (adminii pot porni teste din panou pentru demonstrații).
  if (!profile.phone && !isAdmin()) {
    toProfile();
    setNotice('Leagă-ți întâi telefonul: verificarea nu poate fi făcută fără el.', 'bad');
    return;
  }
  if (phoneCheckDue() && !isAdmin()) {
    toProfile();
    setNotice('E timpul pentru verificarea periodică a telefonului.', 'bad');
    return;
  }
  cancelAnimationFrame(raf);
  stopDesktopBreath();
  resetState();
  applyDecay(profile, clock());
  saveProfile();

  const chosen = adminForcedTest || pickTestForAccount();
  state.forcedTestId = adminForcedTest ? adminForcedTest.id : null; // testul ales rămâne și la confirmare
  adminForcedTest = null;
  state.activeTest = chosen;
  setNotice(profile.watch > 0
    ? `Cont în observație: pragul de convingere este ridicat la ${Math.round(convictionThreshold(profile) * 100)}/100.`
    : null, profile.watch > 0 ? 'bad' : 'info');
  state.queue = [chosen.id];
  state.planned = new Set([chosen.id]);
  next();
}
function startRandomTest() {
  const prevId = (state.lastReport && state.lastReport.testId) || (state.activeTest && state.activeTest.id) || null;
  adminForcedTest = CC.pickRandomTest(prevId);
  startTest();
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
  } else if (step === 'breath' || (CC.testById(step) && CC.testById(step).ready)) {
    // Orice test din registrul CC.TESTS folosește ecranul de test cu cameră (aburire, ochi viu, …).
    startBreathStep();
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
// Contul comun (păstrat pe server, ex. demo): oricine e în fața laptopului poate scana QR-ul cu propriul telefon.
const sharedAccount = () => !!currentUser && !!(Auth.isServerAccount && Auth.isServerAccount(currentUser));
function phoneUrl(kind, ...parts) {
  const base = appBase();
  if (!base) return '';
  // La legare trimitem și datele contului (fără parolă), ca pe telefon să te conectezi cu aceeași parolă.
  // La contul comun, și QR-ul de test duce contul și secretul telefonului legat, ca orice telefon să poată răspunde
  // fără legare și fără parolă (sesiunea de pe laptop e deja autentificată).
  const shared = kind === 'c' && sharedAccount() && profile.phone && profile.phone.secret;
  const acc = (kind === 'pair' || shared) && currentUser ? '&acc=' + Auth.exportCreds(currentUser) : '';
  const key = shared ? '&k=' + profile.phone.secret : '';
  return `${base}phone.html#${kind}=${parts.join('.')}${acc}${key}`;
}
// Testul pe care îl face telefonul la legare / verificarea periodică merge în QR, ca laptopul să știe ce a primit.
const withTest = (url, testId) => (url && testId ? `${url}&x=${encodeURIComponent(testId)}` : url);

// Testul făcut pe telefon la legare sau la verificarea periodică e un test real: îl salvăm în istoric
// și la zona lui de pe manechin (abur → gură, ochi viu → ochi, ritm → palmă). Reputația nu se schimbă aici.
function recordPhoneTest(r, testId, source) {
  const t = CC.testById(testId || '');
  if (!t) return;
  const tone = r.score >= THRESHOLDS.human ? 'human' : r.score >= THRESHOLDS.unsure ? 'unsure' : 'bot';
  const eye = t.id === 'iris' && window.BodyData ? BodyData.eyeFromTel(r.tel) : null;
  profile.zoneLast = profile.zoneLast || {};
  profile.zoneLast[t.id] = {
    t: clock(), score: r.score, tone, source, tel: r.tel || null, eye,
    features: featuresFromTel(r.tel, r.score, t.id).map((f) => ({ name: f.name, value: f.value, score: f.score, note: f.note })),
  };
  if (eye && eye.name && tone !== 'bot') profile.eyeColor = { ...eye, t: clock() };
  profile.history.push({
    t: clock(), score: Math.round(r.score * 100), tone, gain: 0, fp: {}, integrity: 'n/a', phone: Math.round(r.score * 100),
    escalated: false, spot: false, integrityRun: false, test: t.id, link: true,
  });
  if (profile.history.length > 60) profile.history.shift();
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

const randomDev = () => ({ hw: Math.floor(Math.random() * 64), id: Math.floor(Math.random() * 64) });
// kind: 'human' | 'emulator' | 'other' (alt telefon decât cel cunoscut)
async function simulatePhone(kind, input, msgEl, ctx = phoneCtx) {
  const breath = kind === 'emulator' ? CC.synthBreathOccluded() : CC.synthBreathHuman();
  const sum = await CC.summarizeBreath(breath);
  const dev = kind === 'other' || !profile.lastDevice ? randomDev() : { hw: profile.lastDevice.hw, id: profile.lastDevice.id };
  input.value = await CC.makeCode(ctx.secret, ctx.nonce, sum.score, { caps: kind === 'emulator' ? 32 : 40, dev, tel: sum.tel });
  setMsg(msgEl, `${kind === 'emulator' ? 'Deget / emulator simulat' : kind === 'other' ? 'Alt telefon simulat' : 'Telefon simulat (aburire)'}: scor ${Math.round(sum.score * 100)}/100. `
    + 'Codul a fost completat, apasă butonul de lângă el.');
}

// --- Telefonul legat: verificare periodică, senzori funcționali, schimbări de dispozitiv ---
const lastCheckAt = () => (profile.phone ? profile.phone.lastCheck || profile.phone.linkedAt || 0 : 0);
const phoneCheckDue = () => !!profile.phone && clock() - lastCheckAt() >= PHONE.checkEveryDays * DAY;
const daysSince = (t) => Math.max(0, Math.floor((clock() - t) / DAY));
const daysUntilCheck = () => Math.max(0, Math.ceil((lastCheckAt() + PHONE.checkEveryDays * DAY - clock()) / DAY));
const recentPhoneChanges = () => (profile.deviceLog || [])
  .filter((e) => e.change === 'new' && clock() - e.t < PHONE.repeatWindowDays * DAY).length;
const codeFormatMsg = 'Codul are 12 caractere, de forma XXXX-XXXX-XXXX.';

function capsProblem(caps) {
  const miss = CC.missingRequired(caps);
  return miss.length ? `Telefonul nu a raportat: ${miss.map((m) => m.name).join(', ')}. Fără acești senzori testele nu pot fi făcute.` : null;
}
const capsSummary = (caps) => CC.capsList(caps).map((c) => `${c.ok ? '✓' : '✗'} ${c.name}`).join(' · ');

// Compară telefonul care a răspuns cu cel de data trecută; schimbările costă reputație.
function recordDevice(r, kind) {
  const prev = profile.lastDevice || null;
  const dev = r.dev;
  let change = 'first', delta = 0, msg = '';
  if (prev) {
    if (prev.hw === dev.hw && prev.id === dev.id) change = 'same';
    else if (prev.hw === dev.hw) {
      change = 'reset';
      delta = PHONE.resetPenalty;
      msg = `Același model de telefon, dar cu datele browserului șterse sau alt browser (${delta} reputație).`;
    } else change = 'new';
  }
  // Contul comun e folosit intenționat de pe mai multe telefoane (juriul își poate folosi telefonul): fără penalizare.
  if (sharedAccount() && (change === 'new' || change === 'reset')) {
    profile.deviceLog = (profile.deviceLog || []).concat({ t: clock(), kind, change, hw: dev.hw, id: dev.id, caps: r.caps, score: Math.round(r.score * 100) }).slice(-40);
    profile.lastDevice = { hw: dev.hw, id: dev.id, caps: r.caps, t: clock() };
    return { change, delta: 0, msg: '' };
  }
  profile.deviceLog = (profile.deviceLog || [])
    .concat({ t: clock(), kind, change, hw: dev.hw, id: dev.id, caps: r.caps, score: Math.round(r.score * 100) }).slice(-40);
  if (change === 'new') {
    const n = recentPhoneChanges();
    if (n >= 2) {
      delta = PHONE.repeatPenalty;
      profile.watch = Math.max(profile.watch || 0, PHONE.watchOnRepeat);
      msg = `Al ${n}-lea telefon diferit în ${PHONE.repeatWindowDays} de zile: semn de întrebare pentru cont (${delta} reputație, cont în observație).`;
    } else {
      delta = PHONE.changePenalty;
      msg = `Telefonul e altul decât data trecută (${delta} reputație).`;
    }
  }
  if (delta) profile.rep = clamp(profile.rep + delta, 0, 100);
  profile.lastDevice = { hw: dev.hw, id: dev.id, caps: r.caps, t: clock() };
  return { change, delta, msg };
}

// Verificarea periodică: QR pe ecranul principal, telefonul face testul de senzori.
let checkCtx = null;
function prepareCheck(force) {
  if (!force && checkCtx && checkCtx.user === currentUser) return;
  const lt = CC.pickNextTest(0);
  checkCtx = { user: currentUser, secret: profile.phone.secret, nonce: CC.randomToken(8), testId: lt.id };
  renderQR($('#check-qr'), withTest(phoneUrl('c', profile.id, checkCtx.nonce), lt.id));
  $('#check-code').value = '';
  setMsg($('#check-msg'), '');
  $('#check-admin').hidden = !isAdmin();
  const p = profile.phone;
  $('#check-info').textContent = `Ultima verificare: acum ${daysSince(lastCheckAt())} zile`
    + (p.caps != null ? ` · Senzori data trecută: ${capsSummary(p.caps)}` : '');
}
async function verifyCheck() {
  const r = await CC.verifyCode(checkCtx.secret, checkCtx.nonce, $('#check-code').value, { testId: checkCtx.testId });
  if (!r.ok) { setMsg($('#check-msg'), r.reason === 'format' ? codeFormatMsg : 'Cod greșit. Scanează din nou codul de pe ecran.', 'bad'); return; }
  if (r.score < PHONE.checkMinScore) {
    profile.rep = clamp(profile.rep + PHONE.failPenalty, 0, 100);
    profile.deviceLog = (profile.deviceLog || []).concat({ t: clock(), kind: 'check', change: 'fail', hw: r.dev.hw, id: r.dev.id, caps: r.caps, score: Math.round(r.score * 100) }).slice(-40);
    saveProfile();
    prepareCheck(true);
    setMsg($('#check-msg'), `Senzorii nu arată un telefon ținut în mână (${Math.round(r.score * 100)}/100, ${PHONE.failPenalty} reputație). Scanează noul cod și reîncearcă.`, 'bad');
    return;
  }
  const cp = capsProblem(r.caps);
  if (cp) { prepareCheck(true); setMsg($('#check-msg'), cp, 'bad'); return; }
  const d = recordDevice(r, 'check');
  Object.assign(profile.phone, { lastCheck: clock(), dev: r.dev, caps: r.caps });
  recordPhoneTest(r, checkCtx.testId, 'Telefon legat (verificare periodică)');
  saveProfile();
  checkCtx = null;
  setNotice(d.msg ? `Verificarea telefonului e gata. ${d.msg}` : 'Verificarea telefonului e gata ✓ Același telefon, iar senzorii necesari funcționează.', d.delta < 0 ? 'bad' : 'info');
  renderChrome();
}

// --- Legare: QR-ul apare direct pe ecranul principal, cât timp contul nu are telefon ---
let pairCtx = null;    // { user, secret, nonce } pentru QR-ul de legare afișat acum
let skipLink = false;  // „Continuă fără telefon” (doar în sesiunea curentă)

function preparePair(force) {
  if (!CC.cryptoReady()) {
    setMsg($('#pair-msg'), 'Browserul nu permite criptografia aici. Deschide aplicația prin HTTPS.', 'bad');
    return;
  }
  if (!force && pairCtx && pairCtx.user === currentUser) return;
  const lt = CC.pickNextTest(0);
  pairCtx = { user: currentUser, secret: CC.randomToken(16), nonce: CC.randomToken(8), testId: lt.id };
  const url = withTest(phoneUrl('pair', profile.id, pairCtx.secret, pairCtx.nonce), lt.id);
  renderQR($('#pair-qr'), url);
  $('#pair-link').textContent = url;
  $('#pair-url-box').hidden = location.protocol === 'https:';
  $('#public-url').value = publicUrl();
  $('#pair-code').value = '';
  setMsg($('#pair-msg'), '');
}
function openPair() {
  skipLink = false;
  pairCtx = null;
  toProfile();
}
async function verifyPair() {
  const r = await CC.verifyCode(pairCtx.secret, pairCtx.nonce, $('#pair-code').value, { testId: pairCtx.testId });
  if (!r.ok) {
    setMsg($('#pair-msg'), r.reason === 'format' ? codeFormatMsg : 'Cod greșit. Verifică literele sau scanează din nou codul.', 'bad');
    return;
  }
  if (r.score < PHONE.pairMinScore) {
    preparePair(true);
    setMsg($('#pair-msg'), `Senzorii nu arată o mână reală (${Math.round(r.score * 100)}/100). Ține telefonul în mână și scanează noul cod.`, 'bad');
    return;
  }
  const cp = capsProblem(r.caps);
  if (cp) { preparePair(true); setMsg($('#pair-msg'), cp, 'bad'); return; }
  const d = recordDevice(r, 'link');
  profile.phone = { secret: pairCtx.secret, linkedAt: clock(), firstScore: r.score, dev: r.dev, caps: r.caps, lastCheck: clock() };
  recordPhoneTest(r, pairCtx.testId, 'Telefon legat (testul de legare)');
  saveProfile();
  setMsg($('#pair-msg'), `Telefon legat ✓ (senzori ${Math.round(r.score * 100)}/100)${d.msg ? ' · ' + d.msg : ''}`, d.delta < 0 ? 'bad' : 'ok');
  setTimeout(renderChrome, 1000);
}
function savePublicUrl() {
  const v = $('#public-url').value.trim();
  if (v && !/^https:\/\//i.test(v)) { setMsg($('#pair-msg'), 'Adresa trebuie să înceapă cu https://', 'bad'); return; }
  try { localStorage.setItem(PUBLIC_URL_KEY, v); } catch { /* ignorat */ }
  preparePair(true);
  setMsg($('#pair-msg'), v ? 'Adresă salvată, codul QR a fost actualizat.' : 'Adresă ștearsă.', 'ok');
}

// --- Pas de test ---
function startPhoneStep() {
  $('#phone-admin').hidden = !isAdmin();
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
    const d = recordDevice(r, phoneCtx.pairing ? 'link' : 'test');
    if (phoneCtx.pairing && r.score >= PHONE.pairMinScore && !capsProblem(r.caps)) {
      profile.phone = { secret: phoneCtx.secret, linkedAt: clock(), firstScore: r.score, dev: r.dev, caps: r.caps, lastCheck: clock() };
    } else if (profile.phone && r.score >= PHONE.checkMinScore) {
      Object.assign(profile.phone, { lastCheck: clock(), dev: r.dev, caps: r.caps }); // contează și ca verificare periodică
    }
    saveProfile();
    if (d.msg) setNotice(d.msg, 'bad');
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

let desktopBreathRunner = null;
let breathQrCtx = null;

function stopDesktopBreath() {
  if (desktopBreathRunner) { desktopBreathRunner.cancel(); desktopBreathRunner = null; }
  if (window.UI2080) UI2080.setMeasuring(false);
}

// ============================================================
//  Teste specifice contului: fiecare rezultat e comparat cu testele anterioare ale aceluiași cont
//  (separat pe telefon / laptop, pentru că lentilele au temperaturi diferite).
// ============================================================
// ---------- Condiții ambientale pentru testul aburirii ----------
let ambient = CC.DEFAULT_ENV;   // { place, tAir, rh, source, … }
function renderAmbient() {
  const place = profile.place || 'in';
  $('#amb-in').classList.toggle('on', place === 'in');
  $('#amb-out').classList.toggle('on', place === 'out');
  const d = CC.describeEnv(ambient, true);
  $('#amb-text').textContent = `Condiții: ${d.text} · evaporare ×${fmt(d.factors.tauMult, 1)}`;
}
async function refreshAmbient() {
  const place = profile.place || 'in';
  ambient = CC.envFrom(place, null);       // imediat: valori implicite
  renderAmbient();
  const env = await CC.getAmbient(place);  // apoi vremea reală, dacă e permisă locația
  if ((profile.place || 'in') !== place) return;
  ambient = env;
  renderAmbient();
  if (breathQrCtx) renderBreathQr();       // QR-ul trimite condițiile și telefonului
}
// τ normalizat la o cameră obișnuită, ca testele făcute afară și înăuntru să fie comparabile.
function normTel(attempt) {
  const tel = attempt.tel;
  if (!tel) return tel;
  const mult = CC.ambientFactors(attempt.env || CC.DEFAULT_ENV, sourceKind(attempt) === 'laptop').tauMult;
  return { ...tel, tauS: tel.tauS ? tel.tauS / mult : tel.tauS };
}

const PERSONAL = { minSamples: 1, window: 10, zStrong: 3, meanZ: 2.5, weight: 0.2 };
const sourceKind = (attempt) => (/telefon/i.test(attempt.source || '') ? 'phone' : 'laptop');
const personalSamples = (testId, kind) => {
  const all = (profile.testStats || {})[testId] || [];
  const same = all.filter((x) => x.kind === kind);
  return (same.length ? same : all).slice(-PERSONAL.window);
};

function mergeAttemptTel(attempt) {
  const tel = normTel(attempt) || {};
  if (attempt.eye) {
    return {
      ...tel,
      irisHue: tel.irisHue ?? attempt.eye.hue,
      irisSat: tel.irisSat ?? Math.round((attempt.eye.sat || 0) * 100),
      irisLum: tel.irisLum ?? Math.round((attempt.eye.lum || 0) * 100),
      irisCx: tel.irisCx ?? attempt.eye.cx,
      irisCy: tel.irisCy ?? attempt.eye.cy,
      irisR: tel.irisR ?? attempt.eye.r,
      irisG: tel.irisG ?? attempt.eye.g,
      irisB: tel.irisB ?? attempt.eye.b,
      eyeName: tel.eyeName ?? attempt.eye.name,
      eyeContrast: tel.eyeContrast ?? attempt.eye.contrast,
    };
  }
  return Object.keys(tel).length ? tel : null;
}

async function comparePersonal(attempt) {
  if (sharedAccount()) return null; // cont comun: testează oameni diferiți, deci nu comparăm cu „obiceiul” contului
  const tel = mergeAttemptTel(attempt);
  if (!tel || !CC.compareTestHistory) return null;
  const kind = sourceKind(attempt);
  const hist = personalSamples(attempt.testId, kind);
  try { return await CC.compareTestHistory(attempt.testId, tel, hist, kind); } catch { return null; }
}
// Scorul vine de la server (/api/score). Dacă nu răspunde, arătăm eroarea pe ecranul testului, fără verdict.
async function scoreOrError(promise) {
  try { return await promise; } catch (e) {
    $('#b-live').hidden = true;
    $('#b-ready').hidden = false;
    $('#b-err').hidden = false;
    $('#b-err-msg').textContent = e.message || 'Serverul de verificare nu a putut calcula scorul.';
    return null;
  }
}
// Parametri personalizați: minimul de expirație cerut crește odată cu obiceiul contului (2–4 s).
function personalMinExhale(kind) {
  const hist = personalSamples('breath', kind).map((h) => h.exhaleS).filter((v) => v > 0);
  if (hist.length < 3) return CC.BREATH.minExhaleMs;
  return Math.round(clamp(0.7 * median(hist) * 1000, CC.BREATH.minExhaleMs, 4000) / 100) * 100;
}
// Alegerea testului pentru cont: întâi construim profilul pe fiecare test activ, apoi variem.
function pickTestForAccount(excludeId) {
  const list = CC.activeTests();
  if (list.length <= 1) return list[0] || CC.TESTS[0];
  const st = profile.testStats || {};
  const need = list.filter((t) => (st[t.id] || []).length < 2 && t.id !== excludeId);
  if (need.length) return need[(profile.testCursor || 0) % need.length];
  const lastId = excludeId || (profile.history.slice(-1)[0] || {}).test;
  const others = list.filter((t) => t.id !== lastId);
  return others[Math.floor(Math.random() * others.length)] || list[0];
}
function rememberTestResult(attempt) {
  const tel = mergeAttemptTel(attempt);
  const defs = CC.HIST_METRICS && CC.HIST_METRICS[attempt.testId];
  if (!tel || !defs) return;
  profile.testStats = profile.testStats || {};
  const list = profile.testStats[attempt.testId] || [];
  const snap = { t: clock(), kind: sourceKind(attempt) };
  for (const d of defs) snap[d.k] = tel[d.k] ?? null;
  if (attempt.testId === 'iris') {
    for (const k of ['irisSat', 'irisCx', 'irisCy', 'irisR', 'irisG', 'irisB', 'eyeName']) {
      if (tel[k] != null) snap[k] = tel[k];
    }
  }
  list.push(snap);
  profile.testStats[attempt.testId] = list.slice(-20);
}

function featuresFromTel(tel, score, testId = 'breath') {
  const name = (state.activeTest && state.activeTest.short) || 'Test';
  if (!tel) {
    return [feature(`${name} (telefon)`, `${Math.round(score * 100)}/100`, score,
      'Analizat pe telefon; scorul a ajuns aici semnat HMAC, legat de această sesiune.')];
  }
  if (testId === 'iris') {
    return [
      feature('Scor „Ochi viu” (calculat pe telefon)', `${Math.round(score * 100)}/100`, score,
        'Reflexul pupilar și culoarea irisului au fost măsurate pe telefon și semnate HMAC.'),
      feature('Contracția pupilei', tel.constrictPct ? `−${tel.constrictPct}%` : 'redusă', tel.constrictPct >= 10 ? 1 : 0.4,
        'Contracție raportată în codul semnat de telefon.'),
      feature('Culoarea irisului (telefon)', `${tel.eyeName || 'detectată'} · ${tel.irisHue ?? 0}°`, 1,
        'Nuanța irisului transmisă semnat de telefon pentru compararea cu istoricul tău.'),
    ];
  }
  if (testId === 'rhythm') {
    return [
      feature('Scor ritm (calculat pe telefon)', `${Math.round(score * 100)}/100`, score,
        'Sincronizarea, reproducerea și șocul fizic au fost analizate pe telefon și semnate HMAC.'),
      feature('Simplificarea ritmului', `${tel.pullPct ?? 0}%`, (tel.pullPct ?? 0) >= 10 ? 1 : 0.6,
        'Tragerea spre proporții muzicale simple raportată de telefon.'),
      feature('Corecția după perturbare (α)', `${fmt(tel.alpha ?? 0, 2)}`, (tel.alpha ?? 0) >= 0.1 && (tel.alpha ?? 0) <= 1.2 ? 1 : 0.5,
        `Variabilitatea sincronizării: ±${tel.asyncSdMs ?? 0} ms.`),
    ];
  }
  // Codul de 12 caractere aduce scorul calculat pe telefon + măsurătorile esențiale ale aburirii.
  const tau = tel.tauS ?? 0;
  return [
    feature('Scor senzori (calculat pe telefon)', `${Math.round(score * 100)}/100`, score,
      tel.anomaly ? 'Telefonul a semnalat o anomalie (lentilă acoperită sau revenire bruscă).' : 'Condens, luminozitate și curbă analizate pe telefon; rezultat semnat.'),
    feature('Durata expirației', tel.exhaleS ? `${fmt(tel.exhaleS, 1)} s` : 'nedetectată', !tel.exhaleS ? 0.2 : tel.shortExhale ? 0.4 : 1,
      !tel.exhaleS ? 'Nu s-a detectat o expirație continuă.' : tel.shortExhale ? 'Expirație sub minimul cerut.' : 'Expirație continuă, peste minimul cerut (măsurată automat pe telefon).'),
    feature('Curba de revenire', tau ? `τ ≈ ${fmt(tau, 1)} s` : 'lipsă', tau && tau >= 0.4 ? 1 : 0.1,
      tau && tau >= 0.4 ? 'Evaporare treptată a condensului.' : 'Fără evaporare treptată (revenire bruscă sau lipsă de condens).'),
  ];
}

// Textele ecranului de test, în funcție de testul activ (aburire / ochi viu / teste viitoare).
const isIrisTest = () => !!(state.activeTest && state.activeTest.id === 'iris');
const isRhythmTest = () => !!(state.activeTest && state.activeTest.id === 'rhythm');
// Teste la care codul de pe telefon aduce doar scorul (fără telemetria aburirii).
const scoreOnlyTest = () => isIrisTest() || isRhythmTest();
function applyTestUi(round, thrPct) {
  const iris = isIrisTest();
  const rhythm = isRhythmTest();
  const testId = (state.activeTest && state.activeTest.id) || 'breath';
  if (CC.renderTestGuide) CC.renderTestGuide($('#b-guide'), testId, { device: rhythm ? 'phone' : 'laptop' });
  if (window.UI2080) {
    const strip = $('#sensor-ready');
    if (strip) strip.hidden = rhythm;
    UI2080.refreshSensorPills(strip, { noMic: testId === 'iris' });
  }
  $('#b-title').textContent = round === 1 ? (iris ? 'Testul „Ochi viu”' : rhythm ? 'Testul cu ritm' : 'Testul aburirii camerei') : 'Test suplimentar de confirmare';
  $('#b-tip').innerHTML = iris
    ? '<b>Instrucțiune (~12 s):</b> apropie <b>un ochi</b> de cameră (~15–20 cm), în centrul imaginii, și privește drept în lentilă. La un moment aleatoriu ecranul se face <b>alb</b>, apoi <b>negru</b>: nu clipi și nu te mișca. Pupila unui ochi viu se strânge la lumină și se lărgește la întuneric. Testul măsoară cât de luminoasă e încăperea și își adaptează pragurile; într-o cameră foarte luminoasă îți va cere să micșorezi lumina.'
    : '<b>Instrucțiune critică (~15 s):</b> la semnalul „Haaa!”, apropie-te la ~5 cm de lentilă și <b>suflă aer CALD cu gura deschisă (ca atunci când aburești ochelarii)</b> — nu cu buzele țuguiate — <b>continuu, cel puțin 2 secunde</b> (aplicația măsoară singură cât expiri). Apoi îndepărtează-te și lasă aburul să se evapore singur.';
  $('#b-amb-row').hidden = iris;
  $('#b-amb-fine').hidden = iris;
  $('#b-optA-text').textContent = iris
    ? 'Rulează testul direct aici pe webcam: ecranul laptopului face flash-ul, camera urmărește pupila.'
    : 'Rulează testul direct aici pe webcam + microfon, cu grafic live al evaporării.';
  $('#b-optB-text').textContent = iris
    ? 'Scanează cu telefonul, fă testul cu camera frontală și scrie codul de 12 caractere.'
    : 'Scanează cu telefonul, fă testul aburirii și scrie codul de 12 caractere.';
  $('#b-go').textContent = iris ? 'Pornește camera laptopului (~12 s)' : 'Pornește camera laptopului (~15 s)';
  $('#b-sim-human').textContent = iris ? 'Simulează Om (ochi viu)' : 'Simulează Om (abur real)';
  $('#b-sim-finger').textContent = iris ? 'Simulează Poză / ecran (respins)' : 'Simulează Deget pe cameră (respins)';
  $('#b-sub').textContent = round === 1
    ? (iris
      ? `Prag de convingere pentru nivelul tău: ${thrPct}/100. După test primești certificatul complet pe laptop.`
      : `Prag de convingere pentru nivelul tău: ${thrPct}/100. Expiră continuu cel puțin ${fmt(personalMinExhale('laptop') / 1000, 1)} s pe camera laptopului (${fmt(personalMinExhale('phone') / 1000, 1)} s pe telefon). După test primești certificatul complet.`)
    : `Primul test nu a fost suficient de convingător. Confirmă acum că ești om (prag ${thrPct}/100).`;
  // Testul cu ritm: doar pe telefon (vibrație / sunet + senzori de mișcare)
  if (rhythm) {
    $('#b-optA-text').textContent = 'Fă testul aici: ritmul vine prin sunet (pornește difuzoarele sau căștile), iar tu bați cu mouse-ul, touchpad-ul sau tasta Space.';
    $('#b-go').textContent = 'Pornește testul pe calculator (~25 s)';
    $('#b-title').textContent = round === 1 ? 'Testul cu ritm' : 'Test suplimentar de confirmare';
    $('#b-tip').innerHTML = '<b>Instrucțiune (~25 s):</b> telefonul îți transmite un ritm, prin <b>vibrație</b> pe Android sau prin <b>sunet</b> pe iPhone. Întâi bați pe ecran <b>odată cu</b> ritmul, apoi <b>repeți din memorie</b> două ritmuri scurte. Nu contează cât de bine ții ritmul: un AI îl bate perfect, un om îl greșește în moduri foarte specifice.';
    $('#b-amb-row').hidden = true;
    $('#b-amb-fine').hidden = true;
    $('#b-optB-text').textContent = 'Scanează cu telefonul, fă testul cu ritm și scrie codul de 12 caractere.';
    $('#b-sim-human').textContent = 'Simulează Om (ritm uman)';
    $('#b-sim-unsure').textContent = 'Simulează bot cu zgomot (incert)';
    $('#b-sim-finger').textContent = 'Simulează atingeri injectate (respins)';
    if (round === 1) $('#b-sub').textContent = `Prag de convingere pentru nivelul tău: ${thrPct}/100. Poți face testul aici pe calculator sau pe telefon (QR); certificatul îl primești aici.`;
  } else $('#b-sim-unsure').textContent = 'Simulează Incert (cere al 2-lea test)';
}

function renderBreathQr() {
  const baseUrl = breathQrCtx.pairing
    ? phoneUrl('pair', profile.id, breathQrCtx.secret, breathQrCtx.nonce)
    : phoneUrl('c', profile.id, breathQrCtx.nonce);
  // Testul e adaptat contului (minimul de expirație) și condițiilor (temperatură, umiditate, loc).
  const env = `&t=${fmt(ambient.tAir, 1)}&h=${Math.round(ambient.rh * 100)}&p=${ambient.place}`;
  const testId = (state.activeTest || pickTestForAccount()).id;
  const url = baseUrl ? `${baseUrl}&x=${testId}&m=${personalMinExhale('phone')}${env}` : '';
  renderQR($('#b-qr'), url);
}

// ---------- Politica de atestare (policy.js): câte teste și ce prag, după cerere și încrederea în cont ----------
function previewPlan() {
  if (!window.BioPolicy || !profile) return null;
  return BioPolicy.plan(BioPolicy.trustOf(profile, clock()), BioPolicy.pendingRequest(), convictionThreshold(profile));
}
function sessionPlan() {
  if (!state.plan) {
    const req = window.BioPolicy ? BioPolicy.pendingRequest() : null;
    state.plan = window.BioPolicy
      ? BioPolicy.plan(BioPolicy.trustOf(profile, clock()), req, convictionThreshold(profile))
      : { level: 'standard', levelName: 'Standard', required: 1, maxAttempts: 2, threshold: convictionThreshold(profile), distinct: false, reasons: [] };
  }
  return state.plan;
}
const attemptPassed = (a, plan) => (window.BioPolicy ? BioPolicy.passed(a, plan)
  : a.score >= plan.threshold && !(a.personal && a.personal.suspicious));
// Următorul test: pe o modalitate încă nefolosită în sesiune, dacă planul cere teste diferite și ciclul permite.
function pickSessionTest(lastId) {
  const plan = sessionPlan();
  if (state.forcedTestId && !plan.distinct) return CC.testById(state.forcedTestId);
  if (plan.distinct) {
    const used = new Set(state.attempts.filter((a) => attemptPassed(a, plan)).map((a) => a.testId));
    const fresh = CC.activeTests().filter((t) => !used.has(t.id) && t.id !== lastId);
    if (fresh.length) return fresh[(profile.testCursor || 0) % fresh.length];
  }
  return pickTestForAccount(lastId);
}

function startBreathStep() {
  cancelAnimationFrame(raf);
  stopDesktopBreath();
  const round = state.attempts.length + 1;
  const activeCount = CC.activeTests().length;
  const testMeta = state.activeTest || CC.pickNextTest(profile.testCursor || 0);
  const plan = sessionPlan();
  const thrPct = Math.round(plan.threshold * 100);
  const passes = state.attempts.filter((a) => attemptPassed(a, plan)).length;
  const lastOk = round > 1 && attemptPassed(state.attempts[state.attempts.length - 1], plan);
  $('#b-eyebrow').textContent = plan.required > 1
    ? `Atestare · ${passes}/${plan.required} teste trecute · ${testMeta.short}`
    : round === 1
      ? `Verificare · Test activ (1/${activeCount} în ciclu) · ${testMeta.short}`
      : `Confirmare · Testul 2 din 2 · ${testMeta.short}`;
  applyTestUi(round, thrPct);
  if (lastOk) {
    $('#b-title').textContent = 'Următorul test al atestării';
    $('#b-sub').textContent = `${plan.label ? `Operațiunea „${plan.label}”` : 'Atestarea'} cere ${plan.required} teste trecute, pe modalități diferite (${passes}/${plan.required} până acum). Prag: ${thrPct}/100.`;
  } else if (round === 1 && plan.level !== 'standard') {
    $('#b-sub').textContent += ` Cerință pentru „${plan.label}”: ${plan.required} ${plan.required === 1 ? 'test trecut' : 'teste trecute'}.`;
  }
  $('#b-ready').hidden = false;
  $('#b-live').hidden = true;
  $('#b-err').hidden = true;
  $('#b-admin').hidden = !isAdmin();

  // Pregătim QR nou (nonce proaspăt la fiecare rundă)
  const secret = profile.phone ? profile.phone.secret : CC.randomToken(16);
  breathQrCtx = { secret, nonce: CC.randomToken(8), pairing: !profile.phone };
  renderBreathQr();
  refreshAmbient();
  $('#b-code').value = '';
  setMsg($('#b-qr-msg'), '');
  show('breath');
}

async function verifyBreathCode() {
  if (!breathQrCtx) return;
  const testMeta = state.activeTest || CC.pickNextTest(profile.testCursor || 0);
  const r = await CC.verifyCode(breathQrCtx.secret, breathQrCtx.nonce, $('#b-code').value, { testId: testMeta.id });
  if (!r.ok) {
    setMsg($('#b-qr-msg'), r.reason === 'format' ? codeFormatMsg : 'Cod invalid. Scanează din nou codul QR.', 'bad');
    return;
  }
  // Testul cu ritm nu folosește camera: nu o cerem.
  const cp = isRhythmTest() ? null : capsProblem(r.caps);
  if (cp) { setMsg($('#b-qr-msg'), cp, 'bad'); return; }
  // Testul contează doar dacă vine de pe telefonul legat (aceeași amprentă hardware).
  const linkedDev = profile.phone && profile.phone.dev;
  if (!breathQrCtx.pairing && linkedDev && linkedDev.hw !== r.dev.hw) {
    profile.deviceLog = (profile.deviceLog || []).concat({ t: clock(), kind: 'test', change: 'refuzat', hw: r.dev.hw, id: r.dev.id, caps: r.caps, score: Math.round(r.score * 100) }).slice(-40);
    saveProfile();
    setMsg($('#b-qr-msg'), 'Codul vine de pe alt telefon decât cel legat de cont, deci testul nu e acceptat. Fă testul pe telefonul legat sau, din profil, dezleagă telefonul și leagă-l pe acesta.', 'bad');
    return;
  }
  const d = recordDevice(r, breathQrCtx.pairing ? 'link' : 'test');
  if (breathQrCtx.pairing && r.score >= PHONE.pairMinScore) {
    profile.phone = { secret: breathQrCtx.secret, linkedAt: clock(), firstScore: r.score, dev: r.dev, caps: r.caps, lastCheck: clock() };
  } else if (profile.phone && r.score >= PHONE.checkMinScore) {
    Object.assign(profile.phone, { lastCheck: clock(), dev: r.dev, caps: r.caps });
  }
  saveProfile();
  if (d.msg) setNotice(d.msg, 'bad');
  state.phoneProof = { ok: true, score: r.score };
  const feats = featuresFromTel(r.tel, r.score, testMeta.id);
  if (testMeta.id === 'breath') {
    feats.push(feature('Condiții ambientale', CC.describeEnv(ambient, false).text, 1,
      `Trimise telefonului prin QR; evaporare așteptată ×${fmt(CC.ambientFactors(ambient, false).tauMult, 1)}.`));
  }
  onAttemptDone({
    round: state.attempts.length + 1,
    testId: testMeta.id,
    testName: testMeta.name,
    source: 'Telefon legat (cod HMAC)',
    score: r.score,
    env: ambient,
    features: feats,
    tel: r.tel || null,
    // culoarea ochiului din codul semnat (nuanță + saturație), ca manechinul să o preia
    eye: testMeta.id === 'iris' && window.BodyData ? BodyData.eyeFromTel(r.tel) : null,
    breath: null,
    at: clock(),
  });
}

// Testul „Ochi viu” pe webcam: ecranul laptopului face flash-ul, camera urmărește pupila.
async function launchDesktopPupil() {
  stopDesktopBreath();
  $('#b-err-ds').hidden = true;
  $('#b-ready').hidden = true;
  $('#b-err').hidden = true;
  $('#b-live').hidden = false;
  const banner = $('#b-banner'), hint = $('#b-hint'), chips = $('#b-chips');
  banner.className = 'breath-banner';
  banner.textContent = 'Pornim camera…';
  hint.textContent = 'Apropie un ochi de cameră, în centrul imaginii.';
  chips.replaceChildren();
  const scanUi = window.UI2080 ? UI2080.scanTracker($('#b-frame'), banner) : () => {};
  scanUi({ stage: 'cal', leftMs: 0 });
  if (window.UI2080) UI2080.setMeasuring(true);
  desktopBreathRunner = CC.runPupilCapture({
    videoEl: $('#b-vid'),
    chartCanvas: $('#b-chart'),
    flashEl: $('#flash-overlay'),
    nonce: CC.randomToken(6),
    laptop: true,
    onStatus: (st) => {
      if (st.stage === 'cal') {
        banner.className = 'breath-banner';
        banner.textContent = `Calibrare (${(st.leftMs / 1000).toFixed(1).replace('.', ',')} s)…`;
        hint.textContent = 'Privește drept în cameră, cu un ochi în centrul imaginii.';
      } else if (st.stage === 'wait') {
        banner.className = 'breath-banner';
        banner.textContent = 'Pregătește-te… ecranul se va face alb';
        hint.textContent = 'Nu clipi și nu te mișca.';
      } else if (st.stage === 'flash' || st.stage === 'dark') {
        banner.className = 'breath-banner warn';
        banner.textContent = st.stage === 'flash' ? 'Lumină — privește camera' : 'Întuneric — privește camera';
      }
      scanUi(st);
    },
  });
  const out = await desktopBreathRunner.promise;
  desktopBreathRunner = null;
  if (window.UI2080) UI2080.setMeasuring(false);
  if (out.error === 'cancelled') return;
  if (out.error) {
    $('#b-live').hidden = true;
    $('#b-err').hidden = false;
    $('#b-err-msg').textContent = out.message || 'Camera nu a putut fi pornită.';
    return;
  }
  const sum = await scoreOrError(CC.summarizePupil(out.pupil));
  if (!sum) return;
  if (sum.conditions) {
    // Nu am putut măsura (flash invizibil pe față): cerem reluarea, fără verdict și fără efect asupra reputației.
    state.lastRaw = { test: 'iris', source: 'Camera laptopului (live)', diag: sum.diag, pupil: out.pupil };
    $('#b-live').hidden = true;
    $('#b-err').hidden = false;
    $('#b-err-msg').textContent = sum.message;
    const dsId = recordDataset({ testId: 'iris', testName: (state.activeTest || {}).name, source: 'Camera laptopului (live)', result: 'reluare',
      score: null, diag: sum.diag, env: ambient, eye: sum.eye, raw: out.pupil, message: sum.message });
    $('#b-err-ds').hidden = false;
    CC.renderDatasetPanel($('#b-err-ds'), dsId, { prefix: `set-date-${currentUser || 'laptop'}` });
    return;
  }
  const testMeta = state.activeTest || CC.testById('iris');
  onAttemptDone({
    round: state.attempts.length + 1, testId: testMeta.id, testName: testMeta.name,
    source: 'Camera laptopului (live)', score: sum.score, features: sum.features, tel: sum.tel,
    env: ambient, breath: null, pupil: out.pupil, diag: sum.diag, eye: sum.eye, at: clock(),
    chart: { p0: sum.p0 },
  });
}

// Testul cu ritm pe calculator: aceeași captură ca pe telefon (rhythm.js), cu sunet și click / tasta Space.
function desktopRhythmUi() {
  const pad = $('#b-rh-pad');
  const steps = $('#b-rh-steps').querySelectorAll('i');
  return {
    pad,
    setTitle: (t) => { $('#b-rh-title').textContent = t; },
    setSub: (t) => { $('#b-rh-sub').textContent = t; },
    setStep: (i) => steps.forEach((el, k) => { el.classList.toggle('done', k < i); el.classList.toggle('cur', k === i); }),
    progress: (k) => { $('#b-rh-prog').style.width = `${Math.round(Math.max(0, Math.min(1, k)) * 100)}%`; },
    dots: (n, filled) => {
      $('#b-rh-dots').replaceChildren(...Array.from({ length: n }, (_, i) => Object.assign(document.createElement('i'), { className: i < filled ? 'on' : '' })));
    },
    ripple: (e) => {
      const r = pad.getBoundingClientRect();
      const el = Object.assign(document.createElement('span'), { className: 'rh-ripple' });
      el.style.left = `${e.clientX - r.left}px`;
      el.style.top = `${e.clientY - r.top}px`;
      pad.append(el);
      setTimeout(() => el.remove(), 500);
      pad.classList.add('hit');
      setTimeout(() => pad.classList.remove('hit'), 90);
    },
    pulse: () => { pad.classList.remove('beat'); void pad.offsetWidth; pad.classList.add('beat'); },
    cue: () => { pad.classList.remove('cue'); void pad.offsetWidth; pad.classList.add('cue'); },
    showAlt: (label, fn) => { const b = $('#b-rh-alt'); b.textContent = label; b.hidden = false; b.onclick = () => { b.hidden = true; fn(); }; },
    hideAlt: () => { $('#b-rh-alt').hidden = true; },
    confirm: (label) => new Promise((resolve) => {
      const b = $('#b-rh-confirm');
      b.textContent = label;
      b.hidden = false;
      b.onclick = () => { b.hidden = true; resolve(); };
    }),
  };
}
function backFromDesktopRhythm() {
  stopDesktopBreath();
  $('#b-rhythm').hidden = true;
  $('#b-ready').hidden = false;
}
async function launchDesktopRhythm() {
  const prep = Ritm.prepare(); // sunetul trebuie pornit din click-ul utilizatorului
  stopDesktopBreath();
  $('#b-ready').hidden = true;
  $('#b-err').hidden = true;
  $('#b-err-ds').hidden = true;
  $('#b-live').hidden = true;
  $('#b-rhythm').hidden = false;
  $('#b-rh-dots').replaceChildren();
  $('#b-rh-prog').style.width = '0';
  $('#b-rh-alt').hidden = true;
  $('#b-rh-confirm').hidden = true;
  const ui = desktopRhythmUi();
  ui.setStep(-1);
  ui.setTitle('Pregătim ritmul…');
  ui.setSub('');
  $('#b-rhythm').scrollIntoView({ behavior: 'smooth', block: 'center' });
  const runner = Ritm.run({ ui, prep, nonce: CC.randomToken(6) + '|ritm', device: 'desktop' });
  desktopBreathRunner = runner;
  const out = await runner.promise;
  if (desktopBreathRunner === runner) desktopBreathRunner = null;
  if (prep.audio && prep.audio.close) prep.audio.close().catch(() => {});
  if (prep.wake) prep.wake.then((w) => w && w.release && w.release()).catch(() => {});
  if (out.error === 'cancelled') return;
  $('#b-rhythm').hidden = true;
  if (out.error) {
    $('#b-err').hidden = false;
    $('#b-err-msg').textContent = out.message || 'Testul cu ritm nu a putut rula.';
    return;
  }
  const sum = await scoreOrError(Ritm.summarize(out.rec));
  if (!sum) return;
  if (sum.skipped) {
    $('#b-err').hidden = false;
    $('#b-err-msg').textContent = sum.message;
    return;
  }
  const testMeta = state.activeTest || CC.testById('rhythm');
  onAttemptDone({
    round: state.attempts.length + 1, testId: testMeta.id, testName: testMeta.name,
    source: 'Calculator (sunet + click / tastatură)', score: sum.score, features: sum.features, tel: sum.tel,
    env: ambient, breath: null, rhythm: sum, diag: sum.diag, at: clock(),
  });
}

async function launchDesktopBreath() {
  if (isRhythmTest()) return launchDesktopRhythm();
  if (isIrisTest()) return launchDesktopPupil();
  stopDesktopBreath();
  $('#b-ready').hidden = true;
  $('#b-err').hidden = true;
  $('#b-err-ds').hidden = true;
  $('#b-live').hidden = false;
  const banner = $('#b-banner');
  const hint = $('#b-hint');
  const chips = $('#b-chips');
  banner.className = 'breath-banner';
  banner.textContent = 'Pornim camera…';
  hint.textContent = 'Stai normal în fața camerei, cu lentila liberă.';
  chips.replaceChildren();
  const scanUi = window.UI2080 ? UI2080.scanTracker($('#b-frame'), banner) : () => {};
  scanUi({ stage: 'cal', leftMs: 0 });
  if (window.UI2080) UI2080.setMeasuring(true);

  desktopBreathRunner = CC.runBreathCapture({
    videoEl: $('#b-vid'),
    chartCanvas: $('#b-chart'),
    nonce: CC.randomToken(6),
    minExhaleMs: personalMinExhale('laptop'),
    laptop: true,
    env: ambient,
    onStatus: (st) => {
      if (st.stage === 'cal') {
        banner.className = 'breath-banner';
        banner.textContent = `Calibrare cameră (${(st.leftMs / 1000).toFixed(1).replace('.', ',')} s)…`;
        hint.textContent = 'Stai normal în fața camerei.';
      } else if (st.stage === 'wait') {
        banner.className = 'breath-banner';
        banner.textContent = 'Pregătește-te… așteaptă semnalul';
        hint.textContent = 'Nu sufla încă.';
      } else if (st.stage === 'blow') {
        const ex = (st.exhaleMs || 0) / 1000, mn = (st.minMs || 2000) / 1000;
        banner.className = 'breath-banner warn';
        banner.textContent = ex >= mn
          ? `Bine! ${fmt(ex, 1)} s · poți continua sau te poți opri`
          : `HAAA pe cameră · expiră continuu: ${fmt(ex, 1)} / ${fmt(mn, 1)} s`;
        hint.textContent = 'Aer CALD cu gura deschisă (ca pe ochelari), la ~5 cm de webcam, fără pauze.';
      } else if (st.stage === 'evap') {
        banner.className = 'breath-banner';
        banner.textContent = 'Retrage-te · Analizăm evaporarea…';
        hint.textContent = 'Nu șterge lentila! Urmărește curba clarității.';
      }
      if (st.sRatio != null && st.bRatio != null) {
        chips.innerHTML = `<span class="chip-badge"><span class="d"></span>Claritate ${Math.round(st.sRatio * 100)}%</span>`
          + `<span class="chip-badge ${st.bRatio < 0.45 ? 'warn' : ''}"><span class="d"></span>Luminozitate ${Math.round(st.bRatio * 100)}%</span>`;
      }
      scanUi(st);
    },
  });

  const out = await desktopBreathRunner.promise;
  desktopBreathRunner = null;
  if (window.UI2080) UI2080.setMeasuring(false);
  if (out.error === 'cancelled') return;
  if (out.error) {
    $('#b-live').hidden = true;
    $('#b-err').hidden = false;
    $('#b-err-msg').textContent = out.message || 'Camera nu a putut fi pornită.';
    return;
  }
  const sum = await scoreOrError(CC.summarizeBreath(out.breath));
  if (!sum) return;
  if (sum.conditions) {
    // Lentila acoperită fără abur: cerem reluarea cu sfaturi, fără verdict și fără efect asupra reputației.
    state.lastRaw = { test: 'breath', source: 'Camera laptopului (live)', diag: sum.diag, breath: out.breath };
    $('#b-live').hidden = true;
    $('#b-err').hidden = false;
    $('#b-err-msg').textContent = sum.message;
    const dsId = recordDataset({ testId: 'breath', testName: (state.activeTest || {}).name, source: 'Camera laptopului (live)', result: 'reluare',
      score: null, features: sum.features, diag: sum.diag, env: out.breath.env || ambient, raw: out.breath, message: sum.message });
    $('#b-err-ds').hidden = false;
    CC.renderDatasetPanel($('#b-err-ds'), dsId, { prefix: `set-date-${currentUser || 'laptop'}` });
    return;
  }
  const testMeta = state.activeTest || CC.pickNextTest(profile.testCursor || 0);
  onAttemptDone({
    round: state.attempts.length + 1,
    testId: testMeta.id,
    testName: testMeta.name,
    source: 'Camera laptopului (live)',
    score: sum.score,
    features: sum.features,
    tel: sum.tel,
    env: out.breath.env || ambient,
    breath: out.breath,
    diag: sum.diag,
    at: clock(),
    chart: { S0: sum.S0, B0: sum.B0 },
  });
}

let simBusy = false;
async function runSimBreath(kind) {
  if (simBusy) return; // scorul vine de la server: un singur test simulat odată
  simBusy = true;
  try { await runSimBreathInner(kind); } finally { simBusy = false; }
}
async function runSimBreathInner(kind) {
  if (isRhythmTest()) {
    // Ritm: om sintetic / bot cu zgomot (incert) / atingeri injectate fără șoc fizic
    const botKind = kind === 'human' ? 'simhuman' : kind === 'finger' ? 'injectedTaps' : 'noisy';
    const rec = Ritm.simulate(botKind, 'adm-' + CC.randomToken(6));
    const sum = await scoreOrError(Ritm.summarize(rec));
    if (!sum) return;
    const testMeta = state.activeTest;
    onAttemptDone({
      round: state.attempts.length + 1, testId: testMeta.id, testName: testMeta.name,
      source: `Simulare Admin (${{ simhuman: 'om', injectedTaps: 'atingeri injectate', noisy: 'bot cu zgomot' }[botKind]})`, score: sum.score,
      env: ambient, features: sum.features, tel: sum.tel, breath: null, rhythm: sum, diag: sum.diag, at: clock(),
    });
    return;
  }
  if (isIrisTest()) {
    const pupil = kind === 'human' ? CC.synthPupilHuman() : kind === 'finger' ? CC.synthPupilStatic() : CC.synthPupilUnsure();
    const sum = await scoreOrError(CC.summarizePupil(pupil));
    if (!sum) return;
    const testMeta = state.activeTest;
    onAttemptDone({
      round: state.attempts.length + 1, testId: testMeta.id, testName: testMeta.name,
      source: `Simulare Admin (${kind === 'finger' ? 'poză / ecran' : kind})`, score: sum.score,
      env: ambient, features: sum.features, tel: sum.tel, breath: null, pupil, diag: sum.diag, at: clock(),
      chart: { p0: sum.p0 },
    });
    return;
  }
  let breath;
  if (kind === 'human') breath = CC.synthBreathHuman({ laptop: true, env: ambient });
  else if (kind === 'finger') breath = CC.synthBreathOccluded();
  else {
    // Incert (~52/100): abur slab pe webcam cald ca să declanșeze al doilea test
    breath = CC.synthBreathHuman({ laptop: true });
    const base = breath.frames[0].s;
    for (const fr of breath.frames) if (fr.t > breath.promptAt) fr.s = base * 0.65 + (fr.s - base) * 0.2;
  }
  const sum = await scoreOrError(CC.summarizeBreath(breath));
  if (!sum) return;
  const score = kind === 'unsure' ? 0.52 : sum.score;
  const testMeta = state.activeTest || CC.pickNextTest(profile.testCursor || 0);
  onAttemptDone({
    round: state.attempts.length + 1,
    testId: testMeta.id,
    testName: testMeta.name,
    source: `Simulare Admin (${kind})`,
    score,
    env: ambient,
    features: sum.features,
    tel: sum.tel,
    breath,
    diag: sum.diag,
    at: clock(),
    chart: { S0: sum.S0, B0: sum.B0 },
  });
}

// Setul de date pentru calibrare: fiecare test real (nu simulările) se salvează local pe dispozitiv.
function recordDataset({ testId, testName, source, result, score, features, diag, env, eye, raw, message }) {
  return CC.dsAdd({
    test: testId, testNume: testName, sursa: source, cont: currentUser, rezultat: result,
    scor: score != null ? Math.round(score * 100) : null, mesaj: message || null,
    caracteristici: (features || []).map((f) => ({ nume: f.name, valoare: f.value, scor: Math.round((f.score || 0) * 100) })),
    diag: diag || null, conditii: env || null, profilOchi: eye || null,
    dispozitiv: CC.deviceInfo(raw && raw.camera ? raw.camera : null), brut: raw || null,
  });
}

async function onAttemptDone(attempt) {
  if (attempt.diag && !/simulare/i.test(attempt.source || '') && (attempt.breath || attempt.pupil)) {
    attempt.dsId = recordDataset({ testId: attempt.testId, testName: attempt.testName, source: attempt.source, result: 'verdict',
      score: attempt.score, features: attempt.features, diag: attempt.diag, env: attempt.env, eye: attempt.eye,
      raw: attempt.breath || attempt.pupil });
  }
  // Comparăm rezultatul cu testele anterioare ale contului (inclusiv culoarea irisului la Ochi viu).
  const cmp = await comparePersonal(attempt);
  attempt.personal = cmp;
  if (cmp) {
    const extra = [cmp.feature];
    if (cmp.eyeCmp) extra.push(cmp.eyeCmp.feature);
    attempt.features = [...attempt.features, ...extra];
    if (cmp.ready) attempt.score = clamp01((1 - PERSONAL.weight) * attempt.score + PERSONAL.weight * cmp.feature.score);
  }
  state.attempts.push(attempt);
  profile.testCursor = (profile.testCursor || 0) + 1;
  saveProfile();
  const plan = sessionPlan();
  const thr = plan.threshold;
  const suspicious = !!(cmp && cmp.suspicious);
  const prog = window.BioPolicy ? BioPolicy.progress(state.attempts, plan)
    : { next: attemptPassed(attempt, plan) ? 'done' : state.attempts.length < 2 ? 'more' : 'fail' };

  if (prog.next === 'more') {
    const ok = attemptPassed(attempt, plan);
    if (!ok) state.escalated = true;
    state.activeTest = pickSessionTest(attempt.testId);
    setNotice(ok
      ? `Test trecut (${Math.round(attempt.score * 100)}/100). ${plan.label ? `Operațiunea „${plan.label}”` : 'Atestarea'} cere ${plan.required} teste trecute: urmează testul ${prog.passes + 1}.`
      : suspicious
        ? `Rezultatul diferă mult de testele tale anterioare. Mai fă un test de confirmare.`
        : `Scor la acest test: ${Math.round(attempt.score * 100)}/100 (sub pragul de ${Math.round(thr * 100)}/100). Nu suntem încă convinși că ești om — mai fă un test de confirmare.`, ok ? 'info' : 'warn');
    startBreathStep();
    return;
  }
  finalizeVerification();
}

function finalizeVerification() {
  const plan = sessionPlan();
  const thr = plan.threshold;
  const a1 = state.attempts[0];
  const a2 = state.attempts[1] || null;
  let finalScore = a1.score;
  if (plan.required === 1) {
    // Comportamentul de până acum: un test, plus unul de confirmare dacă primul nu convinge.
    if (a2) {
      finalScore = a2.score >= thr
        ? Math.max(thr, 0.35 * a1.score + 0.65 * a2.score)
        : 0.5 * a1.score + 0.5 * a2.score;
    }
  } else {
    // Mai multe teste cerute: certitudinea e media celor mai bune teste trecute; fără destule teste trecute, rămâne sub prag.
    const ok = state.attempts.filter((a) => attemptPassed(a, plan)).map((a) => a.score).sort((x, y) => y - x);
    const all = state.attempts.map((a) => a.score);
    finalScore = ok.length >= plan.required
      ? Math.max(thr, avg(ok.slice(0, plan.required)))
      : Math.min(thr - 0.01, avg(all));
  }
  const lastAttempt = state.attempts[state.attempts.length - 1];
  const tone = finalScore >= thr ? 'human' : finalScore >= THRESHOLDS.unsure ? 'unsure' : 'bot';
  const layerTitle = `Test activ · ${lastAttempt.testName}`;
  const result = {
    layers: [{ key: 'body', title: layerTitle, features: lastAttempt.features, score: finalScore, weight: 1 }],
    total: finalScore,
    metrics: {},
  };

  // Adaptăm reputația contului folosind pragul de convingere curent
  const before = profile.rep;
  applyDecay(profile, clock());
  const { gain, reasons } = computeGain(profile, finalScore, tone, null, clock());
  profile.rep = clamp(profile.rep + gain, 0, 100);
  if (tone === 'bot') profile.watch = REP.watchSessions;
  else if (tone === 'human' && profile.watch > 0) profile.watch--;

  const reportId = 'RPT-' + Math.floor(1000 + Math.random() * 9000).toString(16).toUpperCase();
  const repSummary = {
    before, after: profile.rep, delta: profile.rep - before, reasons,
    tierBefore: tierOf(before), tierAfter: tierOf(profile.rep),
  };
  const report = {
    id: reportId,
    at: clock(),
    user: currentUser,
    admin: isAdmin(),
    threshold: thr,
    tone,
    score: finalScore,
    source: lastAttempt.source,
    testName: lastAttempt.testName,
    rounds: state.attempts.map((a) => ({
      round: a.round, testName: a.testName, source: a.source, score: a.score, tel: a.tel, features: a.features,
    })),
    chartBreath: lastAttempt.breath || null,
    chartPupil: lastAttempt.pupil || null,
    chartRhythm: lastAttempt.rhythm || null,
    chartRef: lastAttempt.chart || null,
    testId: lastAttempt.testId,
    diag: state.attempts.map((a) => ({ runda: a.round, test: a.testId, sursa: a.source, scor: Math.round(a.score * 100), diag: a.diag || null })),
    chartTel: lastAttempt.pupil || lastAttempt.testId === 'rhythm' || lastAttempt.testId === 'iris' ? null : (lastAttempt.tel || null),
    personal: lastAttempt.personal || null,
    rep: {
      before: repSummary.before, after: repSummary.after, delta: repSummary.delta,
      tierBefore: repSummary.tierBefore.name, tierAfter: repSummary.tierAfter.name, reasons: repSummary.reasons,
    },
    layers: result.layers,
    plan: { level: plan.level, levelName: plan.levelName, purpose: plan.purpose, label: plan.label,
      required: plan.required, passed: state.attempts.filter((a) => attemptPassed(a, plan)).length, reasons: plan.reasons },
  };
  state.lastReport = report;
  if (tone === 'human' && !(lastAttempt.personal && lastAttempt.personal.suspicious)) rememberTestResult(lastAttempt);
  profile.lastReport = { ...report, chartBreath: null, chartPupil: null, chartRhythm: null }; // păstrăm telemetria compactă în localStorage
  // Ultimul rezultat pe fiecare test, pentru zonele manechinului 3D (ochi, gură, palmă).
  profile.zoneLast = profile.zoneLast || {};
  // culoarea irisului măsurată la „Ochi viu” → ochii manechinului
  if (lastAttempt.eye && lastAttempt.eye.name && tone !== 'bot') profile.eyeColor = { ...lastAttempt.eye, t: clock() };
  profile.zoneLast[lastAttempt.testId] = {
    t: clock(), score: finalScore, tone, source: lastAttempt.source, tel: lastAttempt.tel || null, eye: lastAttempt.eye || null,
    features: (lastAttempt.features || []).map((f) => ({ name: f.name, value: f.value, score: f.score, note: f.note })),
  };
  profile.history.push({
    t: clock(), score: Math.round(finalScore * 100), tone, gain: profile.rep - before,
    fp: {}, integrity: 'n/a', phone: state.phoneProof ? Math.round(state.phoneProof.score * 100) : null,
    escalated: state.escalated, spot: false, integrityRun: false, test: lastAttempt.testId,
    level: plan.level, required: plan.required,
  });
  if (profile.history.length > 60) profile.history.shift();
  profile.lastActivity = clock();
  profile.decayWeeks = 0;
  saveProfile();

  setNotice(null);
  renderReport(report, repSummary);
  renderChrome();
  show('result');
}

function downloadJson(name, obj) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function buildReportMarkdown(rpt) {
  const dt = new Date(rpt.at).toLocaleString('ro-RO');
  const verdictTxt = { human: 'PREZENȚĂ BIOLOGICĂ CONFIRMATĂ', unsure: 'INCERT', bot: 'SINTETIC / RESPINS' }[rpt.tone];
  const lines = [
    `# Certificat Tehnic de Atestare Bio-Fizică · BIOSEAL (${rpt.id})`,
    '',
    `- **Data și ora:** ${dt}`,
    `- **Cont:** ${rpt.user}${rpt.admin ? ' (Admin)' : ''}`,
    `- **Test executat (1/${CC.activeTests().length} activ în ciclu):** ${rpt.testName}`,
    `- **Sursă verificare:** ${rpt.source}`,
    `- **Număr de runde:** ${rpt.rounds.length}`,
    ...(rpt.plan ? [`- **Cerința:** ${rpt.plan.required} ${rpt.plan.required === 1 ? 'test trecut' : 'teste trecute'} (importanță ${rpt.plan.levelName.toLowerCase()}${rpt.plan.label ? ', ' + rpt.plan.label : ''}); trecute: ${rpt.plan.passed}`,
      ...rpt.plan.reasons.map((r) => `  - ${r}`)] : []),
    `- **Verdict final:** **${verdictTxt}** — Scor **${Math.round(rpt.score * 100)}/100** (prag de convingere: ${Math.round(rpt.threshold * 100)}/100)`,
    '',
    '## Jurnalul rundelor',
    ...rpt.rounds.map((r) => `- **Runda ${r.round}** (${r.source}): scor **${Math.round(r.score * 100)}/100**${r.tel ? ` · claritate −${r.tel.dropPct}% · luminozitate ${r.tel.brightPct}% · evaporare ${r.tel.evapS} s` : ''}`),
    '',
    '## Adaptarea reputației contului',
    `- **Reputație:** ${fmt(rpt.rep.before)} → **${fmt(rpt.rep.after)}** (${signed(rpt.rep.delta)})`,
    `- **Nivel:** ${rpt.rep.tierBefore} → **${rpt.rep.tierAfter}**`,
    ...rpt.rep.reasons.map((x) => `- ${x.text}`),
    '',
    '## Parametrii fizici măsurați',
  ];
  for (const l of rpt.layers) {
    for (const ft of l.features) {
      lines.push(`- **${ft.name}:** \`${ft.value}\` (scor ${Math.round(ft.score * 100)}/100) — ${ft.note}`);
    }
  }
  return lines.join('\n') + '\n';
}

function downloadReport() {
  const rpt = state.lastReport || profile.lastReport;
  if (!rpt) return;
  const blob = new Blob([buildReportMarkdown(rpt)], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `certificat-atestare-${rpt.user}-${rpt.id.toLowerCase()}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Verdict 2080: inel de scor, bifă desenată, certificat ----------
function paintVerdict(tone, score01) {
  const v = $('#verdict');
  const ring = $('#v-ring');
  if (!ring) return;
  ring.className = 'score ' + tone;
  ring.style.setProperty('--score', String(Math.round((score01 || 0) * 100)));
  v.classList.remove('reveal', 'human', 'unsure', 'bot');
  void v.offsetWidth;
  v.classList.add('reveal', tone);
  requestAnimationFrame(() => requestAnimationFrame(() => ring.classList.add('go')));
}
function featIcon(tone) {
  const d = tone === 'human' ? 'M5 12.5l4.5 4.5L19 7' : tone === 'unsure' ? 'M12 5v9M12 18.5v.5' : 'M6 6l12 12M18 6L6 18';
  const span = document.createElement('span');
  span.innerHTML = `<svg class="v-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" pathLength="1"/></svg>`;
  return span.firstChild;
}
// „Humanity Pass 2080”: pragul contului față de scorul sesiunii, din datele reale ale raportului.
async function renderHumanityPass(rpt) {
  const box = $('#humanity-pass');
  if (!box || !rpt) return;
  const tone = rpt.tone;
  const dt = new Date(rpt.at || Date.now());
  $('#pass-date').textContent = dt.toLocaleDateString('ro-RO', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
  const stamp = $('#pass-stamp');
  stamp.className = 'pass-stamp ' + tone;
  stamp.textContent = { human: '[ VERIFICAT · OM ]', unsure: '[ INCERT · RELUARE ]', bot: '[ RESPINS · NON-UMAN ]' }[tone];
  // Irisul: din testul de acum sau ultimul test „Ochi viu” al contului.
  const lastA = state.attempts[state.attempts.length - 1] || {};
  const eye = (lastA.eye && lastA.eye.name ? lastA.eye : null) || (profile && profile.eyeColor) || null;
  const dot = $('#pass-iris-dot');
  if (eye && window.UI2080) {
    dot.classList.remove('none');
    dot.style.setProperty('--iris', UI2080.irisCss(eye));
    $('#pass-iris-name').textContent = String(eye.name || 'măsurat').replace(/^./, (c) => c.toUpperCase());
  } else {
    dot.classList.add('none');
    dot.style.removeProperty('--iris');
    $('#pass-iris-name').textContent = 'Fă testul „Ochi viu”';
  }
  // Cele mai importante 2 semnale ale sesiunii, cu valorile lor reale.
  const feats = (rpt.layers || []).flatMap((l) => l.features || []);
  const youTxt = feats.slice(0, 2).map((f) => String(f.value)).join(' · ') || `${Math.round(rpt.score * 100)}/100`;
  // Doar valori reale ale sesiunii: pragul cerut contului și scorul obținut (fără bare de comparație inventate).
  const thr = Math.round((rpt.threshold || 0.65) * 100);
  const vs = $('#vs-ai');
  vs.replaceChildren();
  const mk = (label, pct, txt, cls) => {
    const bar = h('i', {});
    const row = h('div', { class: 'vs-row ' + (cls || '') }, h('span', {}, label), h('div', { class: 'vs-bar' }, bar), h('b', {}, txt));
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = pct + '%'; }));
    return row;
  };
  vs.append(mk('Prag de convingere', thr, `${thr}/100 pentru acest cont`, 'thr'));
  vs.append(mk('Sesiunea ta', Math.max(3, Math.round(rpt.score * 100)), youTxt, 'you ' + tone));
  box.hidden = false;
  const hash = window.UI2080 ? await UI2080.shortHash(`${rpt.id}|${rpt.user}|${rpt.at}|${rpt.score}`) : rpt.id;
  $('#pass-hash').textContent = `SESIUNE ${rpt.id} · #${hash}`;
}

function renderReport(rpt, repObj) {
  const dt = new Date(rpt.at);
  const dtStr = `${dt.toLocaleDateString('ro-RO')} ${dt.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })}`;
  const meta = $('#r-meta');
  meta.replaceChildren(
    h('div', { class: 'rm-item' }, h('small', {}, 'ID Certificat'), h('b', {}, rpt.id)),
    h('div', { class: 'rm-item' }, h('small', {}, 'Cont'), h('b', {}, rpt.user + (rpt.admin ? ' · Admin' : ''))),
    h('div', { class: 'rm-item' }, h('small', {}, 'Dată & Oră'), h('b', {}, dtStr)),
    h('div', { class: 'rm-item' }, h('small', {}, 'Sursă'), h('b', {}, rpt.source)),
    h('div', { class: 'rm-item' }, h('small', {}, 'Runde'), h('b', {}, rpt.plan && rpt.plan.required > 1
      ? `${rpt.rounds.length} · ${rpt.plan.passed}/${rpt.plan.required} trecute`
      : rpt.rounds.length === 1 ? '1 (din prima)' : '2 (re-verificare)')),
    rpt.plan && rpt.plan.level !== 'standard'
      ? h('div', { class: 'rm-item' }, h('small', {}, 'Importanța cererii'), h('b', {}, `${rpt.plan.levelName}${rpt.plan.label ? ' · ' + rpt.plan.label : ''}`)) : '',
    h('div', { class: 'rm-item' }, h('small', {}, 'Prag convingere'), h('b', {}, `${Math.round(rpt.threshold * 100)}/100`)),
  );

  const tone = rpt.tone;
  const label = { human: 'Om viu confirmat', unsure: 'Incert', bot: 'Sintetic / Respins' }[tone];
  const sub = {
    human: rpt.rounds.length > 1
      ? 'Primul test a fost la limită, dar al doilea test a confirmat prezența fizică umană. Reputația a fost ajustată.'
      : (rpt.chartPupil ? 'Reacția pupilei la lumină a confirmat un ochi viu din prima încercare. Acces permis.'
        : rpt.testId === 'rhythm' ? 'Felul în care ai greșit ritmul (simplificare, corecție treptată, șoc fizic la atingere) e tipic uman. Acces permis.'
        : 'Semnătura termodinamică și optică a confirmat un om real din prima încercare. Acces permis.'),
    unsure: 'Nici după al doilea test semnalul nu a atins pragul de convingere. Reputația a scăzut ușor.',
    bot: rpt.testId === 'rhythm' ? 'Semnal respins: ritm reprodus prea perfect, fără corecție umană sau fără șoc fizic la atingeri. Reputația a fost penalizată.' : rpt.chartPupil ? 'Semnal respins: nicio reacție pupilară la lumină (tipic unei poze sau unui ecran). Reputația a fost penalizată.' : 'Semnal respins (posibil obiect/deget pe lentilă sau flux nesincronizat). Reputația a fost penalizată.',
  }[tone];
  const multi = rpt.plan && rpt.plan.required > 1;
  const subMulti = multi && {
    human: `Toate cele ${rpt.plan.required} teste cerute (pe modalități diferite) au confirmat un om viu${rpt.plan.label ? ` pentru „${rpt.plan.label}”` : ''}. Reputația a fost ajustată.`,
    unsure: `Doar ${rpt.plan.passed} din ${rpt.plan.required} teste cerute au trecut pragul. Operațiunea nu are destulă certitudine; reputația a scăzut ușor.`,
    bot: `Doar ${rpt.plan.passed} din ${rpt.plan.required} teste cerute au trecut, iar semnalul arată a sursă sintetică. Reputația a fost penalizată.`,
  }[tone];

  $('#r-eyebrow').textContent = `Certificat de atestare pe laptop · ${rpt.id}`;
  $('#v-label').className = 'v-label ' + tone;
  $('#v-label').textContent = label;
  $('#v-score').textContent = Math.round(rpt.score * 100);
  $('#v-sub').textContent = subMulti || sub;
  const bar = $('#v-bar');
  bar.className = 'bar-fill ' + tone;
  bar.style.width = '0';
  requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = Math.round(rpt.score * 100) + '%'; }));
  paintVerdict(tone, rpt.score);
  renderHumanityPass(rpt);
  // Semnătura sonoră: doar la un verdict proaspăt (camera și microfonul sunt deja oprite).
  if (window.UI2080 && Math.abs(clock() - (rpt.at || 0)) < 20000) UI2080.playVerdictChime(tone);

  // Grafic termodinamic pe raportul de pe laptop
  const chartCard = $('#r-chart-card');
  const chartCanvas = $('#r-breath-chart');
  let plot = null;
  let pupilPlot = null;
  if (rpt.chartPupil && rpt.chartPupil.frames && rpt.chartPupil.frames.length >= 10) {
    pupilPlot = { ...rpt.chartPupil, p0: (rpt.chartRef || {}).p0 };
  }
  // Setul de date pentru calibrare: eticheta testului (ce a fost de fapt), notă, export.
  const lastA = state.attempts[state.attempts.length - 1] || {};
  CC.renderDatasetPanel($('#r-dataset'), lastA.dsId || null, { prefix: `set-date-${currentUser || 'laptop'}` });
  // Diagnostic pentru calibrare (doar admin): valorile interne + descărcarea datelor brute.
  const diagBox = $('#r-diag');
  diagBox.hidden = !isAdmin() || !rpt.diag;
  if (!diagBox.hidden) {
    $('#r-diag-pre').textContent = JSON.stringify(rpt.diag, null, 2);
    $('#r-diag-dl').onclick = () => {
      const last = state.attempts[state.attempts.length - 1] || {};
      downloadJson(`diagnostic-${rpt.id}.json`, { raport: rpt.id, la: new Date(rpt.at).toISOString(), test: rpt.testName,
        verdict: rpt.tone, scor: Math.round(rpt.score * 100), runde: rpt.diag, brut: last.breath || last.pupil || null });
    };
  }
  $('#r-chart-title').textContent = pupilPlot ? 'Reacția pupilei la flash' : 'Curba termodinamică de aburire și evaporare';
  $('#r-foot').textContent = `Certificat generat local pe laptop. Numărul de teste depinde de importanța cererii și de încrederea în cont (aici: ${rpt.plan ? rpt.plan.required : 1}), din ciclul activ (${CC.activeTests().map((t) => t.short).join(', ')}); reputația contului se adaptează după rezultate.`;
  if (rpt.chartRhythm && window.Ritm) {
    chartCard.hidden = false;
    $('#r-chart-title').textContent = 'Ritmul: asincronia pe bătăi și proporțiile reproduse';
    $('#r-chart-src').textContent = 'Sus: atingerea față de bătaie (zona marcată = după perturbare). Jos: ritmul primit (gri) și cum l-ai repetat.';
    requestAnimationFrame(() => Ritm.drawChart(chartCanvas, rpt.chartRhythm));
    plot = null;
  } else if (pupilPlot) {
    chartCard.hidden = false;
    $('#r-chart-src').textContent = 'Primul marcaj = ecranul devine alb, al doilea = negru. O pupilă vie se micșorează după flash și crește la întuneric.';
    requestAnimationFrame(() => CC.drawPupilChart(chartCanvas, pupilPlot.frames, pupilPlot.flashAt, pupilPlot.darkAt, pupilPlot.p0));
  } else if (rpt.chartBreath && rpt.chartBreath.frames && rpt.chartBreath.frames.length >= 10 && rpt.chartRef && rpt.chartRef.S0 != null) {
    const ref = rpt.chartRef;
    plot = { frames: rpt.chartBreath.frames, calEnd: rpt.chartBreath.calEnd, promptAt: rpt.chartBreath.promptAt, S0: ref.S0, B0: ref.B0, src: 'Date live capturate pe laptop' };
  } else if (rpt.chartTel) {
    const f = CC.framesFromTel(rpt.chartTel);
    if (f) plot = { ...f, src: 'Curbă reconstruită din telemetria semnată de telefon' };
  }
  if (plot) {
    chartCard.hidden = false;
    $('#r-chart-src').textContent = plot.src;
    requestAnimationFrame(() => CC.drawBreathChart(chartCanvas, plot.frames, plot.calEnd, plot.promptAt, plot.S0, plot.B0));
  } else if (!pupilPlot && !(rpt.chartRhythm && window.Ritm)) {
    chartCard.hidden = true;
  }

  // Jurnal runde
  const rBox = $('#r-rounds');
  rBox.hidden = false;
  rBox.replaceChildren(h('div', { class: 'rc-title', style: 'margin-bottom:6px' }, `Jurnalul atestării (${rpt.plan && rpt.plan.required > 1 ? `${rpt.plan.required} teste cerute` : '1 test activ din ciclu'})`));
  for (const r of rpt.rounds) {
    const rt = r.score >= rpt.threshold ? 'human' : r.score >= 0.4 ? 'unsure' : 'bot';
    rBox.append(h('div', { class: 'round-row' },
      h('span', { class: 'pill', style: `color:var(--${rt})` }, `Runda ${r.round}`),
      h('span', {}, h('b', {}, r.testName), h('span', { class: 'muted small' }, ` · ${r.source}`)),
      h('b', { class: rt }, `${Math.round(r.score * 100)}/100`)));
  }

  // Reputație
  const repRender = repObj || {
    before: rpt.rep.before, after: rpt.rep.after, delta: rpt.rep.delta, reasons: rpt.rep.reasons,
    tierBefore: { name: rpt.rep.tierBefore, min: 0, plan: '' },
    tierAfter: { name: rpt.rep.tierAfter, min: 0, plan: '' },
  };
  renderRepChange(repRender);
  renderPersonalComparison(rpt.personal);

  // Parametri fizici
  const box = $('#layers');
  box.replaceChildren();
  let featIdx = 0;
  for (const l of rpt.layers) {
    const t = toneOf(l.score);
    const card = h('div', { class: 'layer' },
      h('div', { class: 'layer-head' },
        h('span', { class: 'layer-title' }, l.title),
        h('span', { class: 'layer-score ' + t }, String(Math.round(l.score * 100)))),
      h('div', { class: 'bar ' + t }, h('div', { class: 'bar-fill', style: `width:${Math.round(l.score * 100)}%` })),
    );
    for (const ft of l.features) {
      card.append(h('div', { class: 'feat', style: `--i:${featIdx++}` },
        h('span', { class: 'feat-name ' + toneOf(ft.score) }, featIcon(toneOf(ft.score)), h('span', { class: 'feat-txt' }, ft.name)),
        h('span', { class: 'feat-val' }, ft.value),
        h('span', { class: 'feat-note' }, ft.note)));
    }
    box.append(card);
  }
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
        ? 'Tremur, comenzi aleatorii, recul Newton, desen pe întuneric și aburire termodinamică.'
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
  else if (state.done.body && state.breathData) {
    const br = CC.analyzeBody({ breath: state.breathData });
    layers.push({ key: 'body', title: '03 · Corp (aburire cameră)', features: br.features, score: br.score });
  } else if (state.done.body) layers.push(layer('body', '03 · Corp', evalBody(m)));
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

  // Fără telefon legat, ecranul principal e doar codul QR de legare.
  const adminSkip = false; // nu se mai poate sări peste legare (cerința: telefonul legat = telefonul testelor)
  const needLink = !profile.phone && !adminSkip;
  const needCheck = !needLink && phoneCheckDue() && !adminSkip;
  $('#home-link').hidden = !needLink;
  $('#home-check').hidden = !needCheck;
  $('#home-ready').hidden = needLink || needCheck;
  syncProMode();
  // Câte teste va cere atestarea, după cererea în așteptare și încrederea în cont.
  const pv = previewPlan();
  const nReq = pv ? pv.required : 1;
  $('#start').textContent = `Începe verificarea (${nReq} ${nReq === 1 ? 'test' : 'teste'})`;
  $('#bank-back').hidden = !bankGate();
  $('#start').hidden = !bankGate();
  // Legarea telefonului e obligatorie pentru toți (și pentru admini): fără ea nu ajungi la profilul 3D.
  $('#skip-wrap').hidden = true;
  $('#check-skip-wrap').hidden = true;
  // Pe rețeaua locală (https://IP:8443), pagina de certificat stă pe http://IP:8080.
  const onLan = location.protocol === 'https:' && /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname);
  $('#cert-wrap').hidden = !onLan;
  if (onLan) $('#cert-link').href = `http://${location.hostname}:8080/`;
  if (needLink) { preparePair(false); return; }
  if (needCheck) { prepareCheck(false); return; }

  const card = $('#profile-card');
  card.replaceChildren();

  const scale = h('div', { class: 'tier-scale' });
  TIERS.forEach((t) => scale.append(h('span', { class: t === tier ? 'on' : '' }, t.name)));

  const recent = profile.history.slice(-16);
  const hist = h('div', { class: 'hist' });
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

  const nextTest = CC.pickNextTest(profile.testCursor || 0);
  const activeCount = CC.activeTests().length;
  card.append(
    h('div', { class: 'p-head' },
      h('div', {},
        h('div', { class: 'muted small' }, 'Bun venit,'),
        h('div', { class: 'p-name' }, profile.id)),
      h('span', { class: 'pill', style: `color:${tierColor(tier)}` }, tier.name)),
    h('div', { class: 'rep-num' }, h('b', {}, String(Math.round(profile.rep))), ' / 100 reputație'),
    h('div', { class: 'bar rep-bar' },
      h('div', { class: 'bar-fill', style: `width:${profile.rep}%` }),
      ...TIERS.slice(1).map((t) => h('div', { class: 'bar-mark', style: `left:${t.min}%` }))),
    scale,
    h('p', { class: 'p-plan' }, h('b', {}, `Următorul test (1/${activeCount} activ în ciclu): `),
      `${nextTest.name} · ${nextTest.duration}. `,
      profile.watch > 0
        ? `Cont în observație (prag ${Math.round(convictionThreshold(profile) * 100)}/100, încă ${profile.watch} ${profile.watch === 1 ? 'sesiune' : 'sesiuni'}).`
        : `Prag de convingere: ${Math.round(convictionThreshold(profile) * 100)}/100.`),
    recent.length ? hist : null,
    phoneRow(),
  );

  const openLast = $('#open-last-report');
  if (openLast) openLast.hidden = !profile.lastReport;
  // Profilul stă acum pe laterale, peste scena 3D pe tot ecranul (cardul de sub manechin e ascuns).
  $('#home-ready').classList.add('full-home');
  $('#body-stage').classList.add('full');
  document.body.classList.toggle('home-full', $('#s-intro').classList.contains('active'));
  renderBody();
}

// Sexul manechinului: ales din scenă, salvat pe cont.
const accountSex = () => profile.sex || ((currentUser && Auth.get(currentUser)) || {}).sex || 'm';

// ---------- Panourile laterale ale profilului (HUD) ----------
function renderDocks() {
  if (!body3d || !body3d.docks) return;
  const { left, right } = body3d.docks;
  const tier = tierOf(profile.rep);
  const fmtDate = (t) => new Date(t).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' });
  const row = (k, v, cls = '') => h('div', { class: 'cy-row' }, h('span', {}, k), h('b', { class: cls }, v));
  const hist = profile.history.slice(-24);
  const last = hist[hist.length - 1];

  // stânga: identitate, reputație, zonele scanate
  const scale = h('div', { class: 'cy-scale' });
  TIERS.forEach((t) => scale.append(h('span', { class: t === tier ? 'on' : '' }, t.name)));
  const bar = h('div', { class: 'cy-bar' }, h('i', { style: `width:${Math.round(profile.rep)}%` }),
    ...TIERS.slice(1).map((t) => h('u', { style: `left:${t.min}%` })));
  const zones = h('div', { class: 'cy' }, h('div', { class: 'cy-k' }, 'Zone scanate', h('i', {}, 'click = detalii')));
  const data = bodyData();
  for (const z of BodyData.ZONES) {
    const zd = data.zones[z.id];
    const sc = zd && zd.has ? Math.round(zd.score * 100) : null;
    const col = sc == null ? 'rgba(255,255,255,.2)' : sc >= 65 ? 'var(--h)' : sc >= 40 ? 'var(--u)' : 'var(--b)';
    const it = h('div', { class: 'cy-zone', role: 'button', tabindex: '0', title: `${z.name}: ${sc == null ? 'netestat' : sc + '/100'}` },
      h('span', {}, z.name), h('b', {}, sc == null ? '—' : String(sc)), h('i', { style: `--w:${sc || 0}%;--zc:${col}` }));
    it.addEventListener('click', () => body3d.focus(z.id));
    it.addEventListener('keydown', (e) => { if (e.key === 'Enter') body3d.focus(z.id); });
    zones.append(it);
  }
  left.replaceChildren(
    h('div', { class: 'cy' },
      h('div', { class: 'cy-k' }, 'Operator // ID', h('i', {}, isAdmin() ? 'admin' : 'cont')),
      h('div', { class: 'cy-name' }, profile.id),
      h('div', { class: 'cy-sub' }, `Cont creat ${fmtDate(profile.created || Date.now())}`),
      h('span', { class: 'cy-tier', style: `color:${tierColor(tier)}` }, tier.name)),
    h('div', { class: 'cy' },
      h('div', { class: 'cy-k' }, 'Reputație', h('i', {}, `nivel ${TIERS.indexOf(tier) + 1}/${TIERS.length}`)),
      h('div', { class: 'cy-big' }, h('b', {}, String(Math.round(profile.rep))), h('span', {}, '/ 100')),
      bar, scale,
      h('div', { class: 'cy-rows' },
        row('Teste făcute', String(profile.history.length)),
        row('Ultimul rezultat', last ? `${last.score}/100` : '—', last ? (last.tone === 'human' ? 'ok' : last.tone === 'unsure' ? 'warn' : 'bad') : ''),
        row('Stare', profile.watch > 0 ? `în observație (${profile.watch})` : 'normal', profile.watch > 0 ? 'bad' : 'ok'))),
    zones,
  );

  // dreapta: următoarea verificare, istoric, dispozitiv
  const nextTest = CC.pickNextTest(profile.testCursor || 0);
  const next = h('div', { class: 'cy' },
    h('div', { class: 'cy-k' }, 'Următoarea verificare', h('i', {}, `1/${CC.activeTests().length} în ciclu`)),
    h('div', { class: 'cy-name', style: 'font-size:18px' }, nextTest.short),
    h('div', { class: 'cy-sub' }, `${nextTest.name} · ${nextTest.duration}`),
    h('div', { class: 'cy-rows' },
      row('Prag de convingere', `${Math.round(((previewPlan() || {}).threshold || convictionThreshold(profile)) * 100)}/100`, profile.watch > 0 ? 'warn' : ''),
      row('Unde', nextTest.where || '—')));
  const randDock = h('button', { class: 'cy-btn', type: 'button' }, '🎲 Test aleatoriu');
  randDock.addEventListener('click', () => startRandomTest());
  next.append(randDock);
  if (profile.lastReport) {
    const b = h('button', { class: 'cy-btn', type: 'button' }, 'Vezi ultimul certificat');
    b.addEventListener('click', () => $('#open-last-report').click());
    next.append(b);
  }
  const histBox = h('div', { class: 'cy' }, h('div', { class: 'cy-k' }, 'Istoric', h('i', {}, `${hist.length} sesiuni`)));
  if (hist.length) {
    const bars = h('div', { class: 'cy-hist' });
    for (const e of hist) {
      const tone = e.integrity === 'fail' ? 'unsure' : e.tone;
      bars.append(h('i', { class: tone, style: `height:${Math.max(6, e.score)}%`, title: `${new Date(e.t).toLocaleString('ro-RO')} · scor ${e.score} · ${signed(e.gain)}` }));
    }
    histBox.append(bars);
  } else histBox.append(h('div', { class: 'cy-sub', style: 'margin-top:8px' }, 'Nicio verificare încă.'));
  const dev = h('div', { class: 'cy' }, h('div', { class: 'cy-k' }, 'Dispozitiv legat', h('i', {}, profile.phone ? 'online' : 'lipsă')));
  if (profile.phone) {
    const changes = recentPhoneChanges();
    dev.append(h('div', { class: 'cy-rows' },
      row('Telefon', profile.phone.simulated ? 'simulat' : 'legat', 'ok'),
      row('Verificat acum', `${daysSince(lastCheckAt())} ${daysSince(lastCheckAt()) === 1 ? 'zi' : 'zile'}`),
      row('Următoarea verificare', `în ${daysUntilCheck()} ${daysUntilCheck() === 1 ? 'zi' : 'zile'}`),
      changes ? row('Schimbări (30 zile)', String(changes), 'warn') : null));
    const un = h('button', { class: 'cy-btn danger', type: 'button' }, 'Dezleagă telefonul');
    let armed = false;
    un.addEventListener('click', () => {
      if (!armed) { armed = true; un.textContent = 'Sigur? Apasă din nou'; setTimeout(() => { armed = false; un.textContent = 'Dezleagă telefonul'; }, 3000); return; }
      profile.phone = null; pairCtx = null; saveProfile(); renderChrome();
    });
    dev.append(un);
  } else {
    const ln = h('button', { class: 'cy-btn', type: 'button' }, 'Leagă telefonul');
    ln.addEventListener('click', openPair);
    dev.append(ln);
  }
  // Venit din DB Vault: fără chenarul „Următoarea verificare” (atestarea pornește din butonul de jos).
  right.replaceChildren(...(bankGate() ? [] : [next]), histBox, dev);
}

// ---------- Manechinul 3D (body3d.js): profilul arătat pe corp ----------
let body3d = null;
const BODY_DEMO = ['human', 'cyborg', 'mixed'].find((k) => new URLSearchParams(location.search).get('demo') === k) || null;
function bodyData() {
  if (BODY_DEMO) return BodyData.collect(BodyData.demoAccount(BODY_DEMO), { demo: true });
  const acc = (currentUser && Auth.get(currentUser)) || {};
  return BodyData.collect({ ...acc, user: currentUser, profile });
}
function renderBody(focusZone) {
  const host = $('#body-stage');
  if (!host || !currentUser) return;
  const go = () => {
    const data = bodyData();
    if (body3d) body3d.update(data);
    else {
      const wasIntro = introNext;
      introNext = false;
      body3d = Body3D.mount(host, data, {
        onStartTest: startZoneTest, onRandomTest: startRandomTest, docks: true, sex: accountSex(), intro: wasIntro,
        // „Începe verificarea” și „Înapoi la bancă” apar doar când ai fost trimis aici de DB Vault.
        primary: bankGate() ? { label: '▶ Începe verificarea', onClick: () => startTest() } : null,
        secondary: bankGate() ? { label: 'Înapoi la bancă', onClick: backToBank } : null,
        onSexChange: (sx) => { profile.sex = sx; saveProfile(); },
      });
    }
    body3d.setSex(accountSex(), true);
    renderDocks();
    if (focusZone) setTimeout(() => body3d && body3d.focus(focusZone), 700);
  };
  if (window.Body3D) go();
  else window.addEventListener('body3d-ready', go, { once: true });
}
// Din manechin: pornește exact testul zonei apăsate (ochi → Ochi viu, gură → aburire, palmă → ritm).
function startZoneTest(zid, testId) {
  const t = CC.testById(testId || '');
  if (t && t.ready) adminForcedTest = t; // testul ales rămâne și la runda de confirmare
  startTest();
}
function openBodyFromReport() {
  const rpt = state.lastReport || profile.lastReport;
  const tid = rpt && BodyData.testIdFromName(rpt.testName);
  const z = tid && BodyData.zoneOfTest(tid);
  setNotice(null);
  show('intro');
  renderChrome();
  if (!$('#home-ready').hidden) renderBody(z ? z.id : null);
}

function phoneRow() {
  const row = h('div', { class: 'phone-row' });
  if (profile.phone) {
    const unlink = h('button', { class: 'linkbtn' }, 'Dezleagă');
    let armed = false;
    unlink.addEventListener('click', () => {
      if (!armed) { armed = true; unlink.textContent = 'Sigur? Apasă din nou'; return; }
      profile.phone = null;
      pairCtx = null;
      saveProfile();
      renderChrome();
    });
    const changes = recentPhoneChanges();
    row.append(h('span', { class: 'phone-ico on' }, '📱'),
      h('span', {}, h('b', {}, 'Telefon legat'),
        ` · verificat acum ${daysSince(lastCheckAt())} ${daysSince(lastCheckAt()) === 1 ? 'zi' : 'zile'}, următoarea verificare în ${daysUntilCheck()} ${daysUntilCheck() === 1 ? 'zi' : 'zile'}`,
        changes ? h('span', { class: 'warn-txt' }, ` · ⚠ ${changes} ${changes === 1 ? 'schimbare' : 'schimbări'} de telefon în ${PHONE.repeatWindowDays} de zile`) : null),
      unlink);
  } else {
    const link = h('button', { class: 'sm' }, 'Leagă telefonul');
    link.addEventListener('click', openPair);
    row.append(h('span', { class: 'phone-ico' }, '📱'),
      h('span', {}, h('b', {}, 'Fără telefon legat')), link);
  }
  return row;
}

function renderResult({ layers, total }, rep, integrity) {
  let tone = toneOf(total);
  const integrityFail = tone === 'human' && integrity && integrity.ready && integrity.suspicious;
  let label = { human: 'Om', unsure: 'Incert', bot: 'Sintetic probabil' }[tone];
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
  paintVerdict(tone, total);
  $('#humanity-pass').hidden = true;
  const bar = $('#v-bar');
  bar.className = 'bar-fill ' + toneOf(total);
  bar.style.width = '0';
  requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = Math.round(total * 100) + '%'; }));

  renderRepChange(rep);
  renderIntegrity(integrity);

  const box = $('#layers');
  box.replaceChildren();
  let featIdx = 0;
  for (const l of layers) {
    const t = toneOf(l.score);
    const card = h('div', { class: 'layer' },
      h('div', { class: 'layer-head' },
        h('span', { class: 'layer-title' }, `${l.title} · pondere ${Math.round(l.weight * 100)}%`),
        h('span', { class: 'layer-score ' + t }, String(Math.round(l.score * 100)))),
      h('div', { class: 'bar ' + t }, h('div', { class: 'bar-fill', style: `width:${Math.round(l.score * 100)}%` })),
    );
    for (const ft of l.features) {
      card.append(h('div', { class: 'feat', style: `--i:${featIdx++}` },
        h('span', { class: 'feat-name ' + toneOf(ft.score) }, featIcon(toneOf(ft.score)), h('span', { class: 'feat-txt' }, ft.name)),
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

function renderPersonalComparison(cmp) {
  const box = $('#integrity');
  box.replaceChildren();
  if (!cmp) { box.hidden = true; return; }
  box.hidden = false;
  const where = cmp.kind === 'phone' ? 'pe telefon' : 'pe laptop';
  if (!cmp.hasPast) {
    box.append(
      h('div', { class: 'rc-head' },
        h('span', { class: 'rc-title' }, 'Comparație cu testele tale anterioare'),
        h('span', { class: 'pill', style: 'color:var(--muted)' }, 'primul test')),
      h('p', { class: 'muted small' }, `Acesta este primul tău test de acest tip ${where}. Datele (inclusiv culoarea irisului la Ochi viu) au fost salvate pentru compararea rezultatelor viitoare.`));
    return;
  }
  const pill = cmp.eyeMismatch ? ['bot', 'culoare iris diferită'] : cmp.suspicious ? ['bot', 'schimbare suspectă'] : ['human', 'consecvent cu istoricul'];
  box.append(h('div', { class: 'rc-head' },
    h('span', { class: 'rc-title' }, 'Comparație cu testele tale anterioare'),
    h('span', { class: 'pill', style: `color:var(--${pill[0]})` }, pill[1])));
  if (cmp.eyeCmp) {
    const ec = cmp.eyeCmp;
    const swStyle = ec.cur.r != null ? `background:rgb(${ec.cur.r},${ec.cur.g},${ec.cur.b})` : `background:hsl(${ec.cur.hue},${Math.round(ec.cur.sat * 100)}%,${Math.round(ec.cur.lum * 100)}%)`;
    box.append(h('p', { class: 'small' },
      h('span', { class: 'eye-swatch', style: swStyle }),
      h('b', {}, 'Culoarea ochiului: '),
      ec.feature.note));
  }
  box.append(h('p', { class: 'muted small' },
    `Comparat cu ${cmp.n} ${cmp.n === 1 ? 'test anterior' : 'teste anterioare'} ${where}. Abatere medie: ${fmt(cmp.meanZ, 1)}σ.`));
  if (cmp.rows && cmp.rows.length) {
    const table = h('div', { class: 'itable' },
      h('span', { class: 'ih' }, 'Parametru'), h('span', { class: 'ih r' }, 'Acum'),
      h('span', { class: 'ih r' }, 'În trecut'), h('span', { class: 'ih r' }, 'Abatere'));
    for (const r of cmp.rows) {
      table.append(
        h('span', {}, h('span', { class: 'dot ' + zTone(r.z) }), r.label),
        h('span', { class: 'r num' }, fmt(r.cur, r.d) + (r.unit || '')),
        h('span', { class: 'r num muted' }, fmt(r.mean, r.d) + (r.unit || '')),
        h('span', { class: 'r num ' + zTone(r.z) }, (r.z >= 0 ? '+' : '−') + fmt(Math.abs(r.z)) + 'σ'));
    }
    box.append(table);
  }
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
$('#start-random').addEventListener('click', startRandomTest);
$('#again').addEventListener('click', startTest);
$('#again-random').addEventListener('click', startRandomTest);
$('#farm-again').addEventListener('click', runFarm);
const toProfile = () => { cancelAnimationFrame(raf); stopDesktopBreath(); setNotice(null); renderChrome(); show('intro'); };
$('#farm-back').addEventListener('click', toProfile);
$('#to-profile').addEventListener('click', toProfile);
$('#r-body').addEventListener('click', openBodyFromReport);
$('#rep-chip').addEventListener('click', toProfile);

$('#pair-verify').addEventListener('click', verifyPair);
$('#pair-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') verifyPair(); });
$('#pair-save-url').addEventListener('click', savePublicUrl);
$('#skip-link').addEventListener('click', () => { skipLink = true; renderChrome(); });
$('#phone-verify').addEventListener('click', verifyPhoneStep);
$('#phone-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') verifyPhoneStep(); });
$('#phone-sim').addEventListener('click', () => simulatePhone('human', $('#phone-code'), $('#phone-msg')));
$('#phone-sim-emu').addEventListener('click', () => simulatePhone('emulator', $('#phone-code'), $('#phone-msg')));
$('#phone-skip').addEventListener('click', skipPhone);
// Câmpurile de cod: majuscule și cratimă automată după fiecare 4 caractere (XXXX-XXXX-XXXX).
function formatCodeInput(input) {
  input.addEventListener('input', () => {
    const pos = input.selectionStart ?? input.value.length;
    const before = input.value.slice(0, pos).replace(/[^0-9a-z]/gi, '').length; // caractere utile înaintea cursorului
    const raw = input.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 12);
    const formatted = raw.replace(/(.{4})(?=.)/g, '$1-');
    if (formatted === input.value) return;
    input.value = formatted;
    const caret = before + Math.floor(Math.max(0, before - 1) / 4); // + cratimele dinaintea cursorului
    input.setSelectionRange(caret, caret);
  });
}
['#pair-code', '#check-code', '#phone-code', '#b-code'].forEach((sel) => { const el = $(sel); if (el) formatCodeInput(el); });
$('#check-verify').addEventListener('click', verifyCheck);
$('#check-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') verifyCheck(); });
$('#check-sim').addEventListener('click', () => simulatePhone('human', $('#check-code'), $('#check-msg'), checkCtx));
$('#check-sim-other').addEventListener('click', () => simulatePhone('other', $('#check-code'), $('#check-msg'), checkCtx));
$('#check-skip').addEventListener('click', () => { skipLink = true; renderChrome(); });
$('#phone-sim-other').addEventListener('click', () => simulatePhone('other', $('#phone-code'), $('#phone-msg')));
$('#ball-breath').addEventListener('click', () => { state.planned.add('breath'); startBreathStep(); });
$('#b-go').addEventListener('click', async () => {
  // Întâi întrebăm dacă instrucțiunile au fost citite; „Recitesc” duce la ele, fără să pornească testul.
  const guide = !$('#b-tip').hidden ? $('#b-tip') : $('#b-guide');
  if (await UI2080.confirmInstructions(guide, $('#b-title').textContent)) launchDesktopBreath();
});
$('#b-retry').addEventListener('click', launchDesktopBreath);
$('#b-back-ready').addEventListener('click', () => { stopDesktopBreath(); $('#b-ready').hidden = false; $('#b-live').hidden = true; $('#b-rhythm').hidden = true; $('#b-err').hidden = true; });
$('#b-rh-cancel').addEventListener('click', backFromDesktopRhythm);
$('#b-verify').addEventListener('click', verifyBreathCode);
$('#b-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') verifyBreathCode(); });
for (const [id, place] of [['#amb-in', 'in'], ['#amb-out', 'out']]) {
  $(id).addEventListener('click', () => { profile.place = place; saveProfile(); refreshAmbient(); });
}
$('#b-sim-human').addEventListener('click', () => runSimBreath('human'));
$('#b-sim-unsure').addEventListener('click', () => runSimBreath('unsure'));
$('#b-sim-finger').addEventListener('click', () => runSimBreath('finger'));
$('#r-download').addEventListener('click', downloadReport);
$('#r-print').addEventListener('click', () => window.print());
$('#open-last-report').addEventListener('click', () => {
  if (!profile.lastReport) return;
  state.lastReport = profile.lastReport;
  renderReport(profile.lastReport, null);
  show('result');
});
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readColors);

$('#logout-btn').addEventListener('click', () => { Auth.logout(); showLogin(); });

// Primul lucru: conectarea la un cont (sau reluarea sesiunii din acest tab).
if (Auth.current()) enterAccount(Auth.current());
else showLogin();

// ---------- Revenirea la banca demo (bank.html) ----------
function bankGate() {
  try { return JSON.parse(sessionStorage.getItem('cc-bank-gate') || 'null'); } catch { return null; }
}
function backToBank() {
  sessionStorage.removeItem('cc-bank-gate');
  location.href = 'db';
}
$('#bank-back').addEventListener('click', backToBank);
// bank.html cere o atestare bio-fizică pentru o operațiune critică: trimite aici, iar după test butonul duce certificatul înapoi la bancă.
(() => {
  const GATE_KEY = 'cc-bank-gate';
  const RES_KEY = 'cc-bank-result';
  let gate = null;
  try { gate = JSON.parse(sessionStorage.getItem(GATE_KEY) || 'null'); } catch { gate = null; }
  if (!gate) return;

  // Fără bară de sus: revenirea la bancă e un buton sub „Începe verificarea” (bankGate / backToBank).

  const origRender = renderReport;
  renderReport = function (rpt, repObj) {
    origRender.call(this, rpt, repObj);
    const btnOld = document.getElementById('bank-return');
    // Doar un verdict obținut după plecarea din bancă contează (nu un certificat vechi redeschis).
    if (!sessionStorage.getItem(GATE_KEY) || !rpt || (rpt.at || 0) < (gate.startedAt || 0)) { if (btnOld) btnOld.remove(); return; }
    const score = Math.round((rpt.score || 0) * 100);
    let btn = btnOld;
    if (!btn) {
      btn = h('button', { id: 'bank-return', type: 'button' });
      Object.assign(btn.style, { display: 'block', width: '100%', margin: '14px 0', padding: '14px', border: '0', borderRadius: '8px',
        background: '#0e7c86', color: '#fff', fontWeight: '600', fontSize: '15px', cursor: 'pointer' });
      const v = document.getElementById('verdict');
      v.parentNode.insertBefore(btn, v.nextSibling);
    }
    btn.textContent = rpt.tone === 'human' ? 'Trimite certificatul la DB Vault →' : 'Revino la DB Vault →';
    btn.onclick = () => {
      sessionStorage.setItem(RES_KEY, JSON.stringify({ tone: rpt.tone, score, id: rpt.id, at: rpt.at, scenario: gate.scenario || null,
        required: rpt.plan ? rpt.plan.required : 1, passed: rpt.plan ? rpt.plan.passed : null }));
      sessionStorage.removeItem(GATE_KEY);
      location.href = 'db';
    };
  };
})();
