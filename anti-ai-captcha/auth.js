'use strict';

/* ============================================================
   Conturi locale: utilizator + parolă, comune calculatorului și telefonului.
   - Parola nu e salvată: rămâne doar un hash PBKDF2-SHA256 (150.000 iterații, sare aleatorie).
   - Sesiunea ține cât e deschis tab-ul (sessionStorage).
   - Transfer între dispozitive prin QR: `user.salt.hash.iter` (fără parolă);
     pe celălalt dispozitiv trebuie tastată aceeași parolă.
   - UI de conectare comun (listă de conturi, parolă, cont nou).
   Expune `Auth` global. Script simplu (nu modul), ca să meargă și din file://.
   ============================================================ */
(function (root) {
  const KEY = 'cc_accounts_v1';
  const SESSION_KEY = 'cc_session';
  const ITER = 150000;
  const USER_RE = /^[a-z0-9_-]{3,20}$/; // fără „.”, folosit ca separator în URL-urile QR
  const MIN_PW = 6;
  const LOCK = { tries: 5, ms: 30000 };
  const ROOT_ADMINS = ['stefan', 'rares', 'tavi']; // admini permanenți; ceilalți primesc rolul din panoul de admin
  // Conturile echipei există pe ORICE dispozitiv (inclusiv pe Vercel): doar hash-ul PBKDF2, nu parola.
  // Parolele se schimbă regenerând hash-urile de mai jos. Istoricul fiecărui cont rămâne local, pe dispozitiv.
  const SEED_ACCOUNTS = [
    { user: 'stefan', salt: 'P0nb6ACWCyW0qASbtVSEdQ', hash: '3kjYr9-EXhCyF13p786uw8TZxAG0Hm4UiqDm0aZEW_E', iter: 150000 },
    { user: 'rares', salt: 'RyEOC0nCz-TfTYYF_ptKXw', hash: '6rT3W4kTztL0jQkchaW6moDj9A2mgUVSfluE0MRVGNg', iter: 150000 },
    { user: 'tavi', salt: 'KgqDPnyh6pMe34vLZpykTQ', hash: 'QjW6_Wux1E6eyP6fU8_9Fu7gxIYz7q2CeUOF6cdu7UM', iter: 150000 },
    // Conturi doar de vizualizare (parola 123456): arată manechinul unui robot / al unui om, fără teste.
    { user: 'robot', salt: '7yR-qw8EpAe-126l2tgFtg', hash: '3mGMYHI5DUjlZuKs2Apfr3QuLXkg5Sppa9lEBaS5Gdc', iter: 150000, view: 'cyborg' },
    { user: 'om', salt: 'Tef9LAEtJgYAeW8QwU2zRw', hash: 'tAolWzhaxHIpqu5jae1WLVtvkWel0JXtB4M1OwkDLq8', iter: 150000, view: 'human' },
  ];
  // Conturi păstrate pe server (api/account.js), nu doar în localStorage: parola se verifică pe server, iar
  // profilul, reputația, istoricul și telefonul legat se salvează acolo, deci contul arată la fel pe orice dispozitiv.
  // Pe dispozitiv rămâne o copie (cache) cu care merg restul paginilor, ca la orice cont.
  const SERVER_ACCOUNTS = ['demo'];
  const ACCOUNT_API = '/api/account';
  const TOKEN_KEY = 'cc_srv_token_';
  const isServerAccount = (u) => SERVER_ACCOUNTS.includes(u);
  const enc = new TextEncoder();

  const b64url = (bytes) =>
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64url = (s) =>
    Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

  // ---------- Stocare ----------
  function load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY)); } catch { /* stocare indisponibilă */ }
    if (!d || !d.accounts) d = { accounts: {} };
    // Conturile echipei: create dacă lipsesc; parola (hash-ul) e mereu cea din cod, datele locale rămân.
    for (const sa of SEED_ACCOUNTS) {
      const ex = d.accounts[sa.user];
      if (!ex || ex.hash !== sa.hash || ex.salt !== sa.salt) {
        d.accounts[sa.user] = { ...(ex || { created: Date.now(), lastLogin: 0 }), ...sa, seeded: true };
        delete d.accounts[sa.user].imported;
      }
    }
    return d;
  }
  function save(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch { return false; }
  }
  const list = () => Object.values(load().accounts).sort((a, b) => (b.lastLogin || 0) - (a.lastLogin || 0));
  const get = (u) => load().accounts[u] || null;
  function update(u, patch) {
    const d = load();
    if (!d.accounts[u]) return;
    Object.assign(d.accounts[u], patch);
    save(d);
    if (d.accounts[u].server) queueServerSave(u, Object.keys(patch));
  }

  // ---------- Sincronizarea conturilor de server ----------
  // Trimitem doar câmpurile schimbate (serverul le combină cu restul), grupate la ~0,8 s.
  const pending = {};
  let flushTimer = 0;
  const tokenOf = (u) => { try { return sessionStorage.getItem(TOKEN_KEY + u); } catch { return null; } };
  function queueServerSave(u, keys) {
    if (!tokenOf(u)) return; // fără sesiune de server (ex. cont primit prin QR, fără parolă): rămâne local
    const set = pending[u] || (pending[u] = new Set());
    for (const k of keys) set.add(k);
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flushServerSaves, 800);
  }
  async function flushServerSaves() {
    for (const u of Object.keys(pending)) {
      const keys = [...pending[u]];
      delete pending[u];
      const a = get(u), token = tokenOf(u);
      if (!a || !token) continue;
      const data = {};
      for (const k of keys) data[k] = a[k];
      try {
        const r = await fetch(ACCOUNT_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'save', user: u, token, data }), keepalive: true });
        if (!r.ok) throw new Error('server ' + r.status);
      } catch {
        // Serverul nu a răspuns: reîncercăm la următoarea schimbare, cu aceleași câmpuri.
        const set = pending[u] || (pending[u] = new Set());
        for (const k of keys) set.add(k);
      }
    }
  }
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (Object.keys(pending).length) flushServerSaves(); });

  // Conectarea la un cont de server: parola se verifică acolo; datele primite înlocuiesc copia locală.
  // Întoarce { ok, msg } sau null dacă serverul nu răspunde (atunci se încearcă local, cu copia salvată).
  async function serverLogin(user, pw) {
    let r, j;
    try {
      r = await fetch(ACCOUNT_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'login', user, pw }), signal: AbortSignal.timeout(8000) });
      j = await r.json();
    } catch { return null; }
    if (r.status === 404) return { ok: false, msg: 'Contul nu există pe server.' };
    if (!r.ok || !j.ok) return { ok: false, msg: (j && j.error) || 'Conectare eșuată.' };
    const d = load();
    const ex = d.accounts[user] || {};
    d.accounts[user] = { created: Date.now(), ...j.account, lastLogin: ex.lastLogin || 0, server: true };
    save(d);
    try { sessionStorage.setItem(TOKEN_KEY + user, j.token); } catch { /* fără sesiune: modificările rămân locale */ }
    return { ok: true };
  }

  // ---------- Parole ----------
  async function derive(pw, salt, iter) {
    const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64url(salt), iterations: iter }, key, 256);
    return b64url(new Uint8Array(bits));
  }
  function ctEqual(a, b) {
    if (a.length !== b.length) return false;
    let r = 0;
    for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return r === 0;
  }
  const normUser = (u) => String(u || '').trim().toLowerCase();

  function validateNew(user, pw, pw2) {
    if (!USER_RE.test(user)) return 'Numele: 3–20 caractere, doar litere mici, cifre, „-” și „_”.';
    if (isServerAccount(user)) return 'Numele e rezervat unui cont de pe server. Conectează-te cu parola lui.';
    if (get(user)) return 'Există deja un cont cu acest nume pe dispozitiv.';
    if (pw.length < MIN_PW) return `Parola trebuie să aibă cel puțin ${MIN_PW} caractere.`;
    if (pw !== pw2) return 'Parolele nu coincid.';
    return null;
  }

  async function create(user, pw) {
    const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await derive(pw, salt, ITER);
    const d = load();
    d.accounts[user] = { user, salt, hash, iter: ITER, created: Date.now(), lastLogin: 0 };
    save(d);
    return d.accounts[user];
  }

  const fails = {}; // blocare temporară după prea multe parole greșite (în memorie)
  async function verify(user, pw) {
    if (isServerAccount(user)) {
      const r = await serverLogin(user, pw);
      if (r) return r;
      // Serverul nu răspunde: acceptăm parola doar dacă dispozitivul are deja o copie a contului.
      if (!get(user)) return { ok: false, msg: 'Serverul conturilor nu răspunde. Verifică internetul și reîncearcă.' };
    }
    const a = get(user);
    if (!a) return { ok: false, msg: 'Contul nu există pe acest dispozitiv.' };
    const f = fails[user];
    if (f && f.until > Date.now()) {
      return { ok: false, msg: `Prea multe încercări. Reîncearcă în ${Math.ceil((f.until - Date.now()) / 1000)} s.` };
    }
    if (ctEqual(await derive(pw, a.salt, a.iter), a.hash)) {
      delete fails[user];
      return { ok: true };
    }
    const n = ((f && f.n) || 0) + 1;
    if (n >= LOCK.tries) {
      fails[user] = { n: 0, until: Date.now() + LOCK.ms };
      return { ok: false, msg: `Parolă greșită. Contul e blocat ${LOCK.ms / 1000} s.` };
    }
    fails[user] = { n, until: 0 };
    return { ok: false, msg: `Parolă greșită (${LOCK.tries - n} ${LOCK.tries - n === 1 ? 'încercare rămasă' : 'încercări rămase'}).` };
  }

  // ---------- Roluri și administrare ----------
  const isRootAdmin = (u) => ROOT_ADMINS.includes(u);
  // Contul doar de vizualizare: întoarce modelul de afișat ('cyborg' / 'human') sau null.
  const viewOnly = (u) => { const s = SEED_ACCOUNTS.find((x) => x.user === u); return (s && s.view) || null; };
  const isAdmin = (u) => isRootAdmin(u) || !!(get(u) && get(u).admin);
  function setAdmin(u, on) {
    if (isRootAdmin(u) || viewOnly(u) || isServerAccount(u)) return false; // adminul principal nu poate fi retras; conturile de vizualizare nu devin admin
    update(u, { admin: !!on });
    return true;
  }
  function remove(u) {
    if (isRootAdmin(u) || viewOnly(u) || isServerAccount(u)) return false;
    const d = load();
    delete d.accounts[u];
    save(d);
    return true;
  }

  // ---------- Sesiune ----------
  function login(user) {
    update(user, { lastLogin: Date.now() });
    try { sessionStorage.setItem(SESSION_KEY, user); } catch { /* ignorat */ }
  }
  function logout() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignorat */ }
  }
  function current() {
    let u = null;
    try { u = sessionStorage.getItem(SESSION_KEY); } catch { /* ignorat */ }
    return u && get(u) ? u : null;
  }

  // ---------- Transfer între dispozitive ----------
  function exportCreds(user) {
    const a = get(user);
    return a ? [a.user, a.salt, a.hash, a.iter].join('.') : '';
  }
  // Întoarce numele contului importat sau null. Datele locale existente (profil, istoric) se păstrează.
  function importCreds(str) {
    const [user, salt, hash, iter] = String(str || '').split('.');
    if (!USER_RE.test(user || '') || !salt || !hash || !(+iter >= 10000)) return null;
    const d = load();
    const ex = d.accounts[user];
    d.accounts[user] = {
      ...(ex || {}), user, salt, hash, iter: +iter,
      created: ex ? ex.created : Date.now(), lastLogin: ex ? ex.lastLogin : 0, imported: true,
    };
    save(d);
    return user;
  }

  // ---------- UI de conectare ----------
  function el(tag, attrs = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v; else e.setAttribute(k, v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  }
  const field = (text, input) => el('label', { class: 'field' }, el('span', {}, text), input);
  const fmtDate = (t) => new Date(t).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' });

  /**
   * opts: {
   *   onLogin(user)            – apelat după conectare reușită
   *   lockUser?                – arată doar acest cont (ex. venit prin QR)
   *   title?, subtitle?        – texte de antet
   *   meta?(account) → string  – rândul mic de sub nume
   *   allowCreate = true
   * }
   */
  // Avatar: inițiala contului; conturile-exemplu „robot” și „om” au iconiță proprie.
  const DEMO_ICONS = {
    robot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v3"/><circle cx="12" cy="2.6" r=".9" fill="currentColor"/><rect x="4.5" y="6" width="15" height="12" rx="3"/><circle cx="9.2" cy="11.2" r="1.4" fill="currentColor"/><circle cx="14.8" cy="11.2" r="1.4" fill="currentColor"/><path d="M9.5 15h5"/><path d="M2.5 10.5v3M21.5 10.5v3"/><path d="M8 18v2.5M16 18v2.5"/></svg>',
    om: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.2 4-6.5 8-6.5s7.2 2.3 8 6.5"/></svg>',
  };
  function avatarOf(user) {
    const hue = 205 + [...user].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % 80;
    const span = el('span', { class: 'avatar' + (DEMO_ICONS[user] ? ' avatar-demo avatar-' + user : ''), style: `--h:${hue}` });
    if (DEMO_ICONS[user]) span.innerHTML = DEMO_ICONS[user];
    else span.textContent = user[0].toUpperCase();
    return span;
  }

  function renderLogin(rootEl, opts) {
    const o = Object.assign({ allowCreate: true, title: 'Conectează-te', subtitle: 'Alege contul și introdu parola.' }, opts);
    let selected = o.lockUser || null;
    let mode = !o.lockUser && o.allowCreate && !list().length ? 'create' : 'list';
    const msg = el('p', { class: 'small msg' });
    const setMsg = (t, k = 'bad') => { msg.textContent = t; msg.className = 'small msg ' + k; };

    function draw() {
      rootEl.replaceChildren(
        el('div', { class: 'eyebrow' }, 'Cont'),
        el('h2', {}, mode === 'create' ? 'Cont nou' : o.title),
        mode === 'create' || o.subtitle ? el('p', { class: 'muted' }, mode === 'create'
          ? 'Contul păstrează reputația, istoricul testelor și telefonul legat.'
          : o.subtitle) : '',
      );
      if (mode === 'create') return drawCreate();

      const accs = o.lockUser ? [get(o.lockUser)].filter(Boolean) : list();
      const box = el('div', { class: 'acct-list' });
      if (!accs.length) box.append(el('p', { class: 'muted small' }, 'Niciun cont pe acest dispozitiv încă.'));
      for (const a of accs) {
        const on = a.user === selected;
        const head = el('button', { class: 'acct-head', type: 'button' },
          avatarOf(a.user),
          el('span', { class: 'acct-name' }, a.user,
            el('small', {}, o.meta ? o.meta(a) : a.lastLogin ? `ultima conectare: ${fmtDate(a.lastLogin)}` : 'niciodată conectat aici')),
          o.lockUser ? null : el('span', { class: 'acct-chev' }, on ? '–' : '›'));
        head.addEventListener('click', () => {
          if (o.lockUser) return;
          selected = on ? null : a.user;
          setMsg('');
          draw();
        });
        const card = el('div', { class: 'acct' + (on ? ' on' : '') }, head);
        if (on) {
          const pw = el('input', { class: 'text-input', type: 'password', placeholder: 'Parola', autocomplete: 'current-password' });
          const btn = el('button', { class: 'primary', type: 'button' }, 'Conectează-te');
          const go = async () => {
            btn.disabled = true;
            btn.textContent = 'Se verifică…';
            const r = await verify(a.user, pw.value);
            btn.disabled = false;
            btn.textContent = 'Conectează-te';
            if (!r.ok) {
              setMsg(r.msg);
              card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
              pw.select();
              return;
            }
            login(a.user);
            o.onLogin(a.user);
          };
          btn.addEventListener('click', go);
          pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
          card.append(el('div', { class: 'acct-pw' }, pw, btn));
          setTimeout(() => pw.focus(), 0);
        }
        box.append(card);
      }
      rootEl.append(box, msg);
      if (o.allowCreate && !o.lockUser) {
        const nb = el('button', { class: 'ghost', type: 'button' }, '+ Cont nou');
        nb.addEventListener('click', () => { mode = 'create'; setMsg(''); draw(); });
        rootEl.append(el('div', { class: 'actions' }, nb));
      }
    }

    function drawCreate() {
      const u = el('input', { class: 'text-input', placeholder: 'ex: rares', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false' });
      const p1 = el('input', { class: 'text-input', type: 'password', placeholder: `minimum ${MIN_PW} caractere`, autocomplete: 'new-password' });
      const p2 = el('input', { class: 'text-input', type: 'password', placeholder: 'aceeași parolă', autocomplete: 'new-password' });
      const ok = el('button', { class: 'primary', type: 'button' }, 'Creează și conectează-te');
      const go = async () => {
        const user = normUser(u.value);
        const err = validateNew(user, p1.value, p2.value);
        if (err) return setMsg(err);
        ok.disabled = true;
        await create(user, p1.value);
        login(user);
        o.onLogin(user);
      };
      ok.addEventListener('click', go);
      p2.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      const actions = el('div', { class: 'actions' }, ok);
      if (list().length) {
        const back = el('button', { class: 'ghost', type: 'button' }, 'Înapoi la conturi');
        back.addEventListener('click', () => { mode = 'list'; setMsg(''); draw(); });
        actions.append(back);
      }
      rootEl.append(
        el('div', { class: 'login-form' }, field('Nume de utilizator', u), field('Parolă', p1), field('Confirmă parola', p2)),
        msg, actions,
        el('p', { class: 'fine' }, 'Parola nu e salvată: pe dispozitiv rămâne doar un hash PBKDF2 (150.000 de iterații). Nu există recuperare a parolei.'),
      );
      setTimeout(() => u.focus(), 0);
    }

    draw();
  }

  root.Auth = {
    list, get, update, create, verify, login, logout, current, isServerAccount,
    isAdmin, isRootAdmin, setAdmin, remove, viewOnly,
    exportCreds, importCreds, renderLogin, validUser: (u) => USER_RE.test(u),
    validateNew: (u, p1, p2) => validateNew(normUser(u), p1, p2), normUser,
  };
})(typeof window !== 'undefined' ? window : globalThis);
