'use strict';

/* ============================================================
   Panou admin: acces doar pentru conturile cu rol de admin
   („stefan” și „rares” sunt admini permanenți; pot face și alți admini).
   Lucrează direct pe conturile din auth.js (profil, telefon, rol).
   ============================================================ */
(function () {
  const $ = (s) => document.querySelector(s);
  const DAY = 24 * 3600e3;
  const TIERS = [{ min: 0, name: 'Nou' }, { min: 30, name: 'Cunoscut' }, { min: 60, name: 'De încredere' }, { min: 85, name: 'Verificat' }];
  const tierOf = (rep) => [...TIERS].reverse().find((t) => rep >= t.min);

  function h(tag, attrs = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (const c of children) if (c != null) e.append(c);
    return e;
  }
  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  }
  function notice(text, kind = 'info') {
    const n = $('#notice');
    n.hidden = !text;
    n.textContent = text || '';
    n.className = 'notice ' + kind;
  }

  let me = null;

  // ---------- Conectare (doar admini) ----------
  function gate() {
    const cur = Auth.current();
    if (cur && Auth.isAdmin(cur)) return enter(cur);
    $('#who').hidden = true;
    $('#logout').hidden = true;
    Auth.renderLogin($('#login-root'), {
      title: 'Conectare admin',
      subtitle: 'Doar conturile cu rol de admin au acces la acest panou.',
      allowCreate: false,
      meta: (a) => (Auth.isAdmin(a.user) ? (Auth.isRootAdmin(a.user) ? 'admin principal' : 'admin') : 'fără acces'),
      onLogin: (u) => {
        if (!Auth.isAdmin(u)) {
          Auth.logout();
          notice(`Contul „${u}” nu are rol de admin.`, 'bad');
          gate();
          return;
        }
        enter(u);
      },
    });
    show('a-login');
  }

  // Fiecare test din registrul CC.TESTS: rulare imediată + activare în ciclu. Testele noi apar automat aici.
  function renderModules() {
    const box = $('#modules');
    if (!box || !window.CC || !CC.TESTS) return;
    box.replaceChildren();
    for (const t of CC.TESTS) {
      const active = CC.isTestActive(t);
      const run = h('a', { class: 'mod-run' + (t.ready ? '' : ' disabled'), href: t.ready ? `index.html#admin=test-${t.id}` : '#',
        title: t.ready ? 'Pornește o verificare cu acest test, pe contul tău' : 'Testul nu are încă implementare în fluxul modular' }, '▶ Rulează acum');
      if (!t.ready) run.addEventListener('click', (e) => e.preventDefault());
      const toggle = h('button', { class: 'ghost sm', disabled: !t.ready, onclick: () => {
        const others = CC.TESTS.filter((x) => x.id !== t.id && CC.isTestActive(x));
        if (active && !others.length) { notice('Trebuie să rămână cel puțin un test activ în ciclu.', 'bad'); return; }
        CC.setTestActive(t.id, !active);
        notice(`„${t.short}” ${active ? 'a fost scos din' : 'a fost adăugat în'} ciclul de verificare.`);
        renderModules();
      } }, active ? 'Scoate din ciclu' : 'Adaugă în ciclu');
      box.append(h('div', { class: 'mod-card' + (active ? ' on' : '') + (t.ready ? '' : ' wip') },
        h('div', { class: 'mod-badge' }, !t.ready ? 'În lucru' : active ? 'Activ în ciclu' : 'Inactiv'),
        h('div', { style: 'font-weight:700' }, t.short),
        h('div', { class: 'muted small' }, `${t.name} · ${t.duration} · ${t.where || ''}`),
        h('div', { class: 'mod-actions' }, run, toggle)));
    }
  }

  function enter(u) {
    me = u;
    notice(null);
    $('#who').textContent = u;
    $('#who').hidden = false;
    $('#logout').hidden = false;
    renderModules();
    renderUsers();
    show('a-panel');
  }

  // ---------- Profiluri (aceeași structură ca în app.js) ----------
  function ensureProfile(acc) {
    return acc.profile && acc.profile.v === 1
      ? acc.profile
      : { v: 1, id: acc.user, created: Date.now(), rep: 0, history: [], lastActivity: 0, decayWeeks: 0, timeOffset: 0, watch: 0, phone: null };
  }
  function setProfile(user, mutate) {
    const acc = Auth.get(user);
    if (!acc) return;
    const p = ensureProfile(acc);
    mutate(p);
    Auth.update(user, { profile: p });
    renderUsers();
  }
  const randomSecret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  // Buton cu confirmare din două apăsări (fără dialoguri de browser).
  function confirmBtn(label, onConfirm, cls = 'ghost sm danger') {
    let armed = false;
    const b = h('button', { class: cls });
    b.textContent = label;
    b.addEventListener('click', () => {
      if (!armed) { armed = true; b.textContent = 'Sigur? Apasă din nou'; setTimeout(() => { armed = false; b.textContent = label; }, 3000); return; }
      onConfirm();
    });
    return b;
  }

  // ---------- Tabelul de utilizatori ----------
  function renderUsers() {
    const box = $('#users');
    box.replaceChildren();
    const accs = Auth.list().sort((a, b) => (Auth.isAdmin(b.user) - Auth.isAdmin(a.user)) || a.user.localeCompare(b.user));
    if (!accs.length) { box.append(h('p', { class: 'muted' }, 'Niciun cont pe acest dispozitiv.')); return; }

    for (const a of accs) {
      const p = a.profile && a.profile.v === 1 ? a.profile : null;
      const rep = p ? Math.round(p.rep || 0) : 0;
      const tests = p ? (p.history || []).length : 0;
      const days = p ? Math.round((p.timeOffset || 0) / DAY) : 0;
      const root = Auth.isRootAdmin(a.user);
      const admin = Auth.isAdmin(a.user);
      const self = a.user === me;
      const viewOnly = !!(Auth.viewOnly && Auth.viewOnly(a.user)); // robot / om: protejate, nu se pot șterge sau modifica
      const onServer = !!(Auth.isServerAccount && Auth.isServerAccount(a.user)); // contul de pe server: rolul și existența nu se schimbă de aici

      const badges = h('span', { class: 'a-badges' },
        root ? h('span', { class: 'admin-tag' }, 'Admin principal') : admin ? h('span', { class: 'admin-tag' }, 'Admin') : null,
        self ? h('span', { class: 'a-badge' }, 'tu') : null,
        viewOnly ? h('span', { class: 'a-badge' }, 'Protejat · doar vizualizare') : null,
        onServer ? h('span', { class: 'a-badge' }, 'Salvat pe server') : null,
        p && p.watch > 0 ? h('span', { class: 'a-badge bad' }, 'în observație') : null);

      const now = Date.now() + ((p && p.timeOffset) || 0);
      const lastCheck = p && p.phone ? (p.phone.lastCheck || p.phone.linkedAt || 0) : 0;
      const changes = p ? (p.deviceLog || []).filter((e) => e.change === 'new' && now - e.t < 30 * DAY).length : 0;
      const facts = [
        `${tierOf(rep).name} · ${rep} reputație`,
        `${tests} ${tests === 1 ? 'test' : 'teste'}`,
        p && p.phone ? `📱 telefon legat${p.phone.simulated ? ' (simulat)' : ''}, verificat acum ${Math.floor((now - lastCheck) / DAY)} zile` : 'fără telefon',
        changes ? `⚠ ${changes} ${changes === 1 ? 'schimbare' : 'schimbări'} de telefon în 30 de zile` : null,
        a.lastLogin ? `ultima conectare: ${new Date(a.lastLogin).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' })}` : 'niciodată conectat',
        days ? `timp simulat +${days} ${days === 1 ? 'zi' : 'zile'}` : null,
      ].filter(Boolean).join(' · ');

      const actions = h('div', { class: 'a-actions' });
      // Conturile doar de vizualizare (robot / om) nu au acțiuni: nici adminii nu le pot șterge sau modifica.
      if (viewOnly) {
        actions.append(h('span', { class: 'muted small' }, 'Cont demo protejat: arată doar manechinul, nu poate fi șters, făcut admin sau modificat.'));
      }
      // Rol
      if (!root && !viewOnly && !onServer) {
        actions.append(admin
          ? h('button', { class: 'ghost sm', onclick: () => { Auth.setAdmin(a.user, false); notice(`„${a.user}” nu mai e admin.`); if (self) { gate(); } else renderUsers(); } }, 'Retrage admin')
          : h('button', { class: 'sm', onclick: () => { Auth.setAdmin(a.user, true); notice(`„${a.user}” e acum admin.`); renderUsers(); } }, 'Fă admin'));
      }
      // Telefon
      if (!viewOnly) actions.append(p && p.phone
        ? h('button', { class: 'ghost sm', onclick: () => { setProfile(a.user, (q) => { q.phone = null; }); notice(`Telefonul lui „${a.user}” a fost dezlegat.`); } }, 'Dezleagă telefonul')
        : h('button', { class: 'ghost sm', onclick: () => {
          setProfile(a.user, (q) => {
            const t = Date.now() + (q.timeOffset || 0);
            const dev = q.lastDevice ? { hw: q.lastDevice.hw, id: q.lastDevice.id } : { hw: Math.floor(Math.random() * 64), id: Math.floor(Math.random() * 64) };
            q.phone = { secret: randomSecret(), linkedAt: t, lastCheck: t, firstScore: 0.95, simulated: true, dev, caps: 63 };
            q.lastDevice = { ...dev, caps: 63, t };
          });
          notice(`„${a.user}” are acum un telefon simulat legat și poate face testul.`);
        } }, 'Leagă telefon simulat'));
      if (p && p.phone && !viewOnly) {
        actions.append(h('button', { class: 'ghost sm', title: 'La următoarea deschidere, contul trebuie să-și verifice telefonul', onclick: () => {
          setProfile(a.user, (q) => { q.phone.lastCheck = 1; });
          notice(`„${a.user}” trebuie să-și verifice telefonul la următoarea deschidere.`);
        } }, 'Cere verificarea acum'));
      }
      // Timp și profil
      if (!viewOnly) actions.append(
        h('button', { class: 'ghost sm', title: 'Avansează timpul pentru acest cont (reputația se erodează după 7 zile)', onclick: () => setProfile(a.user, (q) => { q.timeOffset = (q.timeOffset || 0) + DAY; }) }, '+1 zi'),
        confirmBtn('Resetează profilul', () => { setProfile(a.user, (q) => { const ph = q.phone; Object.assign(q, ensureProfile({ user: a.user }), { phone: ph }); }); notice(`Profilul lui „${a.user}” a fost resetat (telefonul rămâne legat).`); }),
      );
      if (!root && !self && !viewOnly && !onServer) {
        actions.append(confirmBtn('Șterge contul', () => { Auth.remove(a.user); notice(`Contul „${a.user}” a fost șters de pe acest dispozitiv.`); renderUsers(); }));
      }

      box.append(h('div', { class: 'a-user' + (admin ? ' is-admin' : '') },
        h('div', { class: 'a-user-head' },
          h('span', { class: 'avatar' }, a.user[0].toUpperCase()),
          h('div', { class: 'a-user-main' }, h('div', { class: 'a-name' }, a.user, badges), h('div', { class: 'muted small' }, facts))),
        actions));
    }
  }

  $('#logout').addEventListener('click', () => { Auth.logout(); me = null; gate(); });
  gate();
})();
