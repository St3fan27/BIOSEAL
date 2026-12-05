'use strict';

/* ============================================================
   Pagina de profil (în special pe telefon), cu manechinul 3D.
   profile.html#code=<cod>&n=<nonce>&a=<cont>  → preia automat codul testului de pe
   ecranul de final, îl verifică cu secretul telefonului legat, îl adaugă la profil,
   apoi arată manechinul. Fără parametri: doar profilul contului conectat.
   ?demo=human|cyborg|mixed → date demo (marcate în interfață).
   ============================================================ */
(function () {
  const $ = (sel) => document.querySelector(sel);
  const LINKS_KEY = 'cc_phone_links';
  const LAST_KEY = 'cc_phone_last';
  const loadLinks = () => { try { return JSON.parse(localStorage.getItem(LINKS_KEY)) || {}; } catch { return {}; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const hp = new URLSearchParams(location.hash.slice(1));
  const incoming = hp.get('code') ? { code: hp.get('code'), nonce: hp.get('n') || '', acct: hp.get('a') || '' } : null;
  const fromSolo = hp.get('solo') === '1';
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const demo = (new URLSearchParams(location.search).get('demo') || '').toLowerCase();
  let DEMO = ['human', 'cyborg', 'mixed'].includes(demo) ? demo : null;
  let READ_ONLY = false;   // cont doar de vizualizare: fără butoane de test

  let user = null;
  let ctl = null;
  let newZone = null;

  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    window.scrollTo({ top: 0 });
  }
  function fail(title, text) {
    $('#pf-err-title').textContent = title;
    $('#pf-err-text').textContent = text;
    show('pf-error');
  }

  function account() {
    const acc = Auth.get(user) || {};
    return { ...acc, user };
  }
  function bodyData() {
    if (DEMO) return BodyData.collect(BodyData.demoAccount(DEMO), { demo: true, user: 'demo' });
    return BodyData.collect(account());
  }

  function showBody(focus) {
    show('pf-body');
    const banner = $('#pf-banner');
    const data = bodyData();
    if (newZone && data.zones[newZone] && data.zones[newZone].has) {
      const z = data.zones[newZone];
      banner.replaceChildren();
      const txt = document.createElement('span');
      txt.append('Rezultat nou adăugat: ');
      const b = document.createElement('b');
      b.textContent = `${z.name} · ${Math.round(z.last.score * 100)}/100`;
      txt.append(b);
      const go = document.createElement('button');
      go.className = 'sm';
      go.textContent = 'Vezi zona';
      go.addEventListener('click', () => ctl && ctl.focus(newZone));
      banner.append(txt, go);
      banner.hidden = false;
    } else banner.hidden = true;
    const mountIt = () => {
      const host = $('#pf-stage');
      if (ctl) ctl.update(data);
      else ctl = Body3D.mount(host, data, {
        sex: DEMO ? 'm' : ((Auth.get(user) || {}).sex || ((Auth.get(user) || {}).profile || {}).sex || 'm'),
        onSexChange: (sx) => { if (!DEMO && user) Auth.update(user, { sex: sx }); },
        onStartTest: READ_ONLY ? null : (zid, testId) => { location.href = testId ? `phone.html#x=${encodeURIComponent(testId)}` : 'phone.html'; },
        onRandomTest: READ_ONLY ? null : () => {
          const t = window.CC && CC.pickRandomTest ? CC.pickRandomTest() : { id: 'breath' };
          location.href = `phone.html#x=${encodeURIComponent(t.id)}`;
        },
      });
      if (focus) setTimeout(() => ctl.focus(focus), 1200);
    };
    if (window.Body3D) mountIt();
    else window.addEventListener('body3d-ready', mountIt, { once: true });
  }

  // Testul se face pe altă pagină (phone.html): când contul se schimbă, manechinul se actualizează singur.
  window.addEventListener('storage', (ev) => {
    if (ev.key === 'cc_accounts_v1' && ctl && !DEMO) ctl.update(bodyData());
  });

  function step(k, cls) {
    const li = document.querySelector(`#pf-steps li[data-k="${k}"]`);
    if (!li) return;
    li.classList.remove('cur', 'ok', 'bad');
    if (cls) li.classList.add(cls);
  }

  // Codul apare caracter cu caracter, apoi e verificat și salvat în profil.
  async function runCode() {
    show('pf-code');
    const box = $('#pf-code-show');
    const msg = $('#pf-code-msg');
    const raw = String(incoming.code).toUpperCase().replace(/[^0-9A-Z]/g, '');
    step('read', 'cur');
    box.textContent = '';
    for (let i = 0; i < raw.length; i++) {
      box.textContent = (raw.slice(0, i + 1).match(/.{1,4}/g) || []).join('-');
      await sleep(55);
    }
    step('read', 'ok');
    step('sig', 'cur');
    await sleep(350);
    const secret = loadLinks()[incoming.acct];
    if (!secret || !incoming.nonce) {
      step('sig', 'bad');
      msg.className = 'small msg bad';
      msg.textContent = 'Telefonul nu are legătura pentru acest cont, deci codul nu poate fi verificat aici. Introdu-l pe laptop.';
      $('#pf-code-actions').hidden = false;
      return;
    }
    let r;
    try { r = await CC.verifyCode(secret, incoming.nonce, raw); } catch { r = { ok: false, reason: 'crypto' }; }
    if (!r.ok) {
      step('sig', 'bad');
      msg.className = 'small msg bad';
      msg.textContent = r.reason === 'crypto' ? 'Browserul nu permite verificarea (WebCrypto). Deschide pagina prin HTTPS.' : 'Codul nu a trecut verificarea semnăturii.';
      $('#pf-code-actions').hidden = false;
      return;
    }
    step('sig', 'ok');
    step('save', 'cur');
    // Detaliile (semnalele) vin din același tab; le acceptăm doar dacă se potrivesc cu codul semnat.
    let detail = null;
    try { detail = JSON.parse(sessionStorage.getItem(LAST_KEY)); } catch { /* ignorat */ }
    const match = detail && detail.nonce === incoming.nonce && Math.abs((detail.score ?? -1) - r.score) < 0.011;
    const test = (match && detail.test) || 'breath';
    const acc = Auth.get(user) || {};
    const list = (acc.bodyResults || []).filter((x) => x.code !== raw);
    list.push({
      t: Date.now(), test, score: r.score, tone: BodyData.toneOf(r.score),
      features: match ? detail.features : [], tel: (match && detail.tel) || r.tel || null, eye: (match && detail.eye) || null,
      source: 'Telefon legat (cod verificat)', code: raw,
    });
    Auth.update(user, { bodyResults: list.slice(-40) });
    try { sessionStorage.removeItem(LAST_KEY); } catch { /* ignorat */ }
    const z = BodyData.zoneOfTest(test);
    newZone = z ? z.id : null;
    await sleep(300);
    step('save', 'ok');
    msg.className = 'small msg ok';
    msg.textContent = `Cod valid · scor ${Math.round(r.score * 100)}/100. Îți pregătim profilul…`;
    await sleep(900);
    showBody();
  }

  function enter(u) {
    user = u;
    const vk = Auth.viewOnly(u);
    if (vk) {
      DEMO = vk; READ_ONLY = true;
      // doar vizualizare: fără „Fă un test nou” și fără profilul de pe calculator
      for (const id of ['#pf-test', '#pf-laptop']) { const x = $(id); if (x) x.hidden = true; }
      $('#pf-who').textContent = u;
      $('#pf-who').hidden = false;
      $('#pf-logout').hidden = false;
      return showBody();
    }
    // Profilul 3D se vede doar pe telefonul legat de cont (legarea se face scanând QR-ul de pe laptop).
    if (!DEMO && !loadLinks()[u]) {
      $('#pf-who').textContent = u;
      $('#pf-who').hidden = false;
      $('#pf-logout').hidden = false;
      return fail('Leagă întâi telefonul', `Contul „${u}” nu e legat de acest telefon. Pe laptop, conectează-te cu „${u}”, scanează codul QR de legare cu acest telefon și fă testul. Apoi profilul 3D apare aici.`);
    }
    const who = $('#pf-who');
    who.textContent = u;
    who.hidden = false;
    $('#pf-logout').hidden = false;
    if (incoming) return runCode();
    if (fromSolo) {
      const acc = Auth.get(u) || {};
      const last = (acc.bodyResults || []).slice(-1)[0];
      const z = last && BodyData.zoneOfTest(last.test);
      newZone = z ? z.id : null;
    }
    showBody();
  }

  function gate() {
    if (DEMO) { user = 'demo'; showBody(); return; }
    const need = incoming ? incoming.acct : null;
    const cur = Auth.current();
    if (cur && (!need || cur === need)) return enter(cur);
    if (need && !Auth.get(need)) return fail('Contul nu e pe acest telefon', `Contul „${need}” nu există aici. Scanează codul QR de pe laptop.`);
    Auth.renderLogin($('#pf-login-root'), {
      lockUser: need,
      allowCreate: !need,
      title: need ? `Conectează-te ca ${need}` : 'Profilul tău 3D',
      subtitle: 'Alege contul și introdu parola. Profilul arată fiecare zonă a corpului testată.',
      meta: (a) => {
        const n = (a.bodyResults || []).length + ((a.profile && a.profile.history) || []).length;
        return n ? `${n} ${n === 1 ? 'test' : 'teste'}` : 'fără teste încă';
      },
      onLogin: enter,
    });
    show('pf-login');
  }

  $('#pf-logout').addEventListener('click', () => { Auth.logout(); location.href = 'profile.html'; });
  $('#pf-code-continue').addEventListener('click', () => showBody());
  gate();
})();
