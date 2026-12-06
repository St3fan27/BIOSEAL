'use strict';
/* ============================================================
   Conturi păstrate pe server (nu în localStorage-ul fiecărui dispozitiv).
   Folosit de api/account.js (Vercel, stocare în Blob privat: conturi/<user>.json)
   și de start.mjs (local, stocare în fișiere). Contractul e același.

   POST { action: 'login', user, pw }      → { ok, token, account }   (404 dacă nu e cont de server)
   POST { action: 'save', user, token, data } → { ok }   (doar câmpurile trimise: profilul, rezultatele telefonului…)
   POST { action: 'create', user, pw, admin, data }, antet x-dataset-key → { ok }   (doar cu cheia de admin)

   Parola nu e salvată: doar hash-ul PBKDF2-SHA256 (aceeași formă ca în auth.js), verificat pe server.
   Clientul primește salt-ul și hash-ul (ca la conturile echipei din auth.js), ca telefonul să poată primi
   contul prin QR-ul de legare. Rolul de admin și parola nu pot fi schimbate prin 'save'.
   ============================================================ */
const crypto = require('node:crypto');

const USER_RE = /^[a-z0-9_-]{3,20}$/;
const ITER = 150000;
const MAX_DATA = 1_500_000;
const TOKEN_MS = 12 * 3600e3;
const LOCK = { tries: 5, ms: 30000 };
const PROTECTED = ['user', 'salt', 'hash', 'iter', 'admin', 'server', 'seeded', 'imported'];

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const derive = (pw, salt, iter) => b64url(crypto.pbkdf2Sync(String(pw), fromB64url(salt), iter, 32, 'sha256'));
const safeEq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function sign(secret, user, exp) {
  return b64url(crypto.createHmac('sha256', secret).update(`${user}|${exp}`).digest());
}
function makeToken(secret, user) {
  const exp = Date.now() + TOKEN_MS;
  return `${exp}.${sign(secret, user, exp)}`;
}
function tokenOk(secret, user, token) {
  const [exp, sig] = String(token || '').split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  return safeEq(sig, sign(secret, user, +exp));
}
function cleanData(data) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) if (!PROTECTED.includes(k)) out[k] = v;
  return out;
}
const publicAccount = (rec) => ({ ...cleanData(rec.data), user: rec.user, salt: rec.salt, hash: rec.hash, iter: rec.iter, admin: !!rec.admin, server: true });

const fails = {}; // blocare după prea multe parole greșite (în memoria instanței)

// store: { read(user) → rec | null, write(user, rec) }. secret: cheia cu care se semnează sesiunile.
// adminKeyOk(): întoarce true dacă cererea are cheia de admin (pentru 'create').
async function handle(body, { store, secret, adminKeyOk }) {
  const b = body || {};
  const user = String(b.user || '').trim().toLowerCase();
  if (!USER_RE.test(user)) return [400, { error: 'utilizator invalid' }];

  if (b.action === 'login') {
    const f = fails[user];
    if (f && f.until > Date.now()) return [429, { error: `Prea multe încercări. Reîncearcă în ${Math.ceil((f.until - Date.now()) / 1000)} s.` }];
    const rec = await store.read(user);
    if (!rec) return [404, { error: 'cont necunoscut pe server' }];
    if (!safeEq(derive(b.pw || '', rec.salt, rec.iter), rec.hash)) {
      const n = ((f && f.n) || 0) + 1;
      fails[user] = n >= LOCK.tries ? { n: 0, until: Date.now() + LOCK.ms } : { n, until: 0 };
      return [401, { error: n >= LOCK.tries ? `Parolă greșită. Contul e blocat ${LOCK.ms / 1000} s.` : `Parolă greșită (${LOCK.tries - n} ${LOCK.tries - n === 1 ? 'încercare rămasă' : 'încercări rămase'}).` }];
    }
    delete fails[user];
    return [200, { ok: true, token: makeToken(secret, user), account: publicAccount(rec) }];
  }

  if (b.action === 'save') {
    if (!tokenOk(secret, user, b.token)) return [401, { error: 'sesiune expirată: conectează-te din nou' }];
    const rec = await store.read(user);
    if (!rec) return [404, { error: 'cont necunoscut pe server' }];
    // Doar câmpurile trimise se înlocuiesc (laptopul trimite profilul, telefonul rezultatele lui),
    // ca un dispozitiv să nu suprascrie cu date vechi ce a salvat celălalt.
    const data = cleanData({ ...(rec.data || {}), ...(b.data || {}) });
    if (JSON.stringify(data).length > MAX_DATA) return [413, { error: 'date prea mari' }];
    await store.write(user, { ...rec, data, updated: new Date().toISOString() });
    return [200, { ok: true }];
  }

  if (b.action === 'create') {
    if (!adminKeyOk()) return [401, { error: 'acces interzis' }];
    if (String(b.pw || '').length < 6) return [400, { error: 'parola: minim 6 caractere' }];
    const salt = b64url(crypto.randomBytes(16));
    const rec = { user, salt, hash: derive(b.pw, salt, ITER), iter: ITER, admin: !!b.admin, data: cleanData(b.data), created: new Date().toISOString() };
    await store.write(user, rec);
    return [200, { ok: true }];
  }

  return [400, { error: 'acțiune necunoscută' }];
}

module.exports = { handle };
