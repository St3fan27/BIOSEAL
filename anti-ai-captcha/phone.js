'use strict';

/* ============================================================
   Pagina de telefon: arhitectură modulară (1 test pe verificare).
   Momentan singurul test activ în CC.TESTS este `breath` (Testul aburirii).
   URL-uri (fragmentul # nu ajunge niciodată la server):
     phone.html#pair=<cont>.<secret>.<nonce>&acc=... → leagă telefonul + test
     phone.html#c=<cont>.<nonce>                     → verificare sesiune / periodică
   ============================================================ */
(function () {
  const $ = (sel) => document.querySelector(sel);
  const LINKS_KEY = 'cc_phone_links';
  const loadLinks = () => { try { return JSON.parse(localStorage.getItem(LINKS_KEY)) || {}; } catch { return {}; } };
  const saveLinks = (l) => { try { localStorage.setItem(LINKS_KEY, JSON.stringify(l)); } catch { /* ignorat */ } };

  let breathRunner = null;

  function setPhaseBar(idx) {
    const bar = $('#p-phases');
    if (idx < 0) { bar.hidden = true; return; }
    bar.hidden = false;
    bar.querySelectorAll('i').forEach((el, i) => {
      el.classList.toggle('done', i < idx);
      el.classList.toggle('cur', i === idx);
    });
  }

  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    document.body.classList.toggle('scan', id !== 'p-login' && id !== 'p-intro');
    if (id !== 'p-breath' && window.UI2080) UI2080.setMeasuring(false);
    if (id !== 'p-breath' && id !== 'p-done') setPhaseBar(-1);
    window.scrollTo({ top: 0 });
  }
  function fail(title, text) {
    if (breathRunner) { breathRunner.cancel(); breathRunner = null; }
    if (window.UI2080) UI2080.setMeasuring(false);
    $('#p-err-title').textContent = title;
    $('#p-err-text').textContent = text;
    show('p-error');
  }

  // ---------- Citim legătura din URL ----------
  const params = new URLSearchParams(location.hash.slice(1));
  const accUser = params.get('acc') ? Auth.importCreds(params.get('acc')) : null;
  // Minimul de expirație personalizat pe cont (trimis de laptop în QR); altfel cel implicit.
  const minExhaleParam = Math.max(0, Number(params.get('m')) || 0);
  // Condițiile ambientale vin de la laptop (temperatură, umiditate, interior/afară), fără a cere locația pe telefon.
  const envParam = params.get('t') != null && params.get('h') != null
    ? { place: params.get('p') === 'out' ? 'out' : 'in', tAir: Number(params.get('t')), rh: Math.min(1, Math.max(0.05, Number(params.get('h')) / 100)), source: 'laptop' }
    : null;
  let ctx = null;
  if (params.get('pair')) {
    const [acct, secret, nonce] = params.get('pair').split('.');
    if (acct && secret && nonce) {
      const links = loadLinks();
      links[acct] = secret;
      saveLinks(links);
      ctx = { mode: 'pair', acct, secret, nonce };
    }
  } else if (params.get('c')) {
    const [acct, nonce] = params.get('c').split('.');
    // Contul comun (de pe server, ex. demo): QR-ul de test duce și secretul, ca orice telefon să poată răspunde.
    const sharedKey = params.get('k') && Auth.isServerAccount && Auth.isServerAccount(acct) ? params.get('k') : null;
    if (sharedKey) { const links = loadLinks(); links[acct] = sharedKey; saveLinks(links); }
    const secret = sharedKey || loadLinks()[acct];
    if (acct && nonce && secret) ctx = { mode: 'test', acct, secret, nonce };
    else if (acct && nonce) {
      fail('Telefonul nu e legat de acest cont',
        `Contul „${acct}” nu are o legătură pe acest telefon. Leagă telefonul din profilul de pe laptop, apoi reîncearcă.`);
    }
  }
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (ctx && ctx.mode === 'test' && !Auth.get(ctx.acct)) {
    ctx = null;
    fail('Contul nu e pe acest telefon', 'Leagă telefonul din nou din profilul de pe laptop.');
  }

  if (!ctx) {
    if (!$('#p-error').classList.contains('active')) ctx = { mode: 'solo' };
    else return;
  }

  const activeList = CC.activeTests();
  // Testul ales de laptop (sau din profil) vine în QR (&x=); altfel primul test activ.
  const chosen = CC.testById(params.get('x') || '');
  let currentTest = chosen && chosen.ready ? chosen : CC.pickNextTest(0);
  let activeTestId = currentTest.id;
  let soloAttempts = [];

  $('#p-mode').textContent = ctx.mode === 'pair'
    ? `Legare de contul ${ctx.acct}`
    : ctx.mode === 'test' ? `Verificare · ${ctx.acct}` : 'Verificare pe telefon';

  function applyPhoneIntroUi(testId, noticeText = null) {
    const t = CC.testById(testId) || CC.TESTS[0];
    currentTest = t;
    activeTestId = t.id;
    const isIris = t.id === 'iris';
    if (window.UI2080) {
      const strip = $('#sensor-ready');
      if (strip) strip.querySelector('[data-s="cam"]').hidden = t.id === 'rhythm';
      UI2080.refreshSensorPills(strip, { noMic: isIris });
    }
    const isRhythm = t.id === 'rhythm';
    const shortTitle = isIris ? 'Ochi viu' : isRhythm ? 'Testul cu ritm' : 'Testul aburirii';
    const testTitle = isIris ? 'Testul „Ochi viu”' : isRhythm ? 'Testul cu ritm' : 'Testul aburirii camerei';
    $('#p-title').textContent = ctx.mode === 'pair' ? `Leagă telefonul · ${shortTitle}` : testTitle;
    $('#p-breath-title').textContent = testTitle;
    document.title = `Verificare corporală · ${shortTitle}`;
    $('#p-test-badge').innerHTML = '';
    $('#p-test-badge').append(Object.assign(document.createElement('span'), { className: 'd' }),
      `${chosen || ctx.mode === 'solo' ? (ctx.mode === 'solo' ? 'Test ales' : 'Test cerut de laptop') : `Test activ (1/${activeList.length} în ciclu)`}: ${t.short} · ${t.duration}`);
    $('#p-code-note').textContent = isIris
      ? 'Codul conține semnate scorul, reacția pupilei, culoarea irisului și amprenta dispozitivului. Introdu-l pe laptop pentru certificatul complet.'
      : isRhythm
        ? 'Codul conține semnate scorul, parametrii ritmului și amprenta dispozitivului. Introdu-l pe laptop pentru certificatul complet.'
        : 'Codul conține semnate scorul, telemetria aburirii și amprenta dispozitivului. Introdu-l pe laptop pentru certificatul complet.';
    $('#p-start').textContent = `Începe testul (${t.duration})`;
    $('#p-lead').textContent = isRhythm
      ? 'Un AI poate bate orice ritm perfect. Tocmai asta îl trădează: noi măsurăm CUM greșești ritmul, nu cât de bine îl ții.'
      : isIris
        ? 'Faci un singur test (~12 s): ții un ochi aproape de camera frontală, ecranul se face alb apoi negru, iar camera urmărește cum reacționează pupila.'
        : ctx.mode === 'pair'
          ? 'Faci un singur test (~15 s): aburești lentila frontală cu aer cald. Codul rezultat leagă telefonul și trimite certificatul pe laptop.'
          : 'Faci un singur test (~15 s): aerul cald din plămâni condensează pe lentila rece și apoi se evaporă treptat.';
    if (isRhythm) {
      $('#p-note').textContent = Ritm.canVibrate()
        ? 'Ritmul vine prin vibrație. Pe server (/api/score) pleacă doar seriile numerice pentru scor; salvarea în setul de date rămâne opțională.'
        : 'Pe acest telefon ritmul vine prin sunet: pornește sunetul. Pe server (/api/score) pleacă doar seriile numerice pentru scor.';
    } else {
      $('#p-note').textContent = 'Imaginile și sunetul brut nu părăsesc telefonul; pe server (/api/score) pleacă doar seriile numerice pentru calculul scorului.';
    }
    if (!window.isSecureContext) {
      $('#p-note').textContent = 'Atenție: pagina nu e deschisă prin HTTPS, iar browserul blochează camera și microfonul.';
    }
    if (CC.renderTestGuide) CC.renderTestGuide($('#p-guide'), activeTestId, { device: 'phone' });
    const nEl = $('#p-intro-notice');
    if (nEl) { nEl.hidden = !noticeText; nEl.textContent = noticeText || ''; }
    renderPhoneZonePicker();
  }

  function renderPhoneZonePicker() {
    const picker = $('#p-zone-picker');
    if (!picker) return;
    if (ctx.mode !== 'solo') { picker.hidden = true; return; }
    picker.hidden = false;
    picker.replaceChildren();
    const zones = [
      { id: 'breath', label: '👄 Gură · Aburire' },
      { id: 'iris', label: '👁 Ochi · Iris' },
      { id: 'rhythm', label: '✋ Palmă · Ritm' },
    ];
    for (const z of zones) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'seg-btn' + (activeTestId === z.id ? ' on' : '');
      b.textContent = z.label;
      b.addEventListener('click', () => { soloAttempts = []; applyPhoneIntroUi(z.id); });
      picker.append(b);
    }
    const rndBtn = document.createElement('button');
    rndBtn.type = 'button';
    rndBtn.className = 'seg-btn';
    rndBtn.textContent = '🎲 Test aleatoriu';
    rndBtn.addEventListener('click', () => {
      soloAttempts = [];
      const nextT = CC.pickRandomTest(activeTestId);
      applyPhoneIntroUi(nextT.id, `Test ales aleatoriu: ${nextT.short}. Citește pașii de mai jos și apasă Începe.`);
    });
    picker.append(rndBtn);
  }

  applyPhoneIntroUi(activeTestId);

  // ---------- Modul 1 (ACTIV): Testul aburirii ----------
  async function runBreathTest(noticeText = null) {
    if (breathRunner) { breathRunner.cancel(); breathRunner = null; }
    show('p-breath');
    setPhaseBar(0);
    const nEl = $('#p-breath-notice');
    nEl.hidden = !noticeText;
    nEl.textContent = noticeText || '';

    $('#p-breath-eyebrow').textContent = soloAttempts.length
      ? 'Confirmare (Testul 2) · Termodinamică · Aburire'
      : 'Test activ · Termodinamică · Aburire';
    $('#p-breath-title').textContent = 'Testul aburirii camerei';
    $('#p-breath-live').hidden = false;
    $('#p-breath-err').hidden = true;
    $('#p-err-ds').hidden = true;

    const banner = $('#p-breath-banner');
    const hint = $('#p-breath-hint');
    const chips = $('#p-breath-chips');
    banner.className = 'breath-banner';
    banner.textContent = 'Pornim camera frontală…';
    hint.textContent = 'Ține telefonul normal în față, cu lentila liberă.';
    chips.replaceChildren();
    const scanUi = window.UI2080 ? UI2080.scanTracker($('#p-frame'), banner) : () => {};
    scanUi({ stage: 'cal', leftMs: 0 });
    if (window.UI2080) UI2080.setMeasuring(true);

    breathRunner = CC.runBreathCapture({
      videoEl: $('#p-breath-vid'),
      chartCanvas: $('#p-breath-chart'),
      nonce: ctx.nonce || CC.randomToken(6),
      minExhaleMs: minExhaleParam || undefined,
      env: envParam,
      onStatus: (st) => {
        if (st.stage === 'cal') {
          setPhaseBar(0);
          banner.className = 'breath-banner';
          banner.textContent = `Calibrare cameră (${(st.leftMs / 1000).toFixed(1).replace('.', ',')} s)…`;
          hint.textContent = 'Ține telefonul normal în față, la ~20 cm.';
        } else if (st.stage === 'wait') {
          setPhaseBar(0);
          banner.className = 'breath-banner';
          banner.textContent = 'Pregătește-te… așteaptă semnalul';
          hint.textContent = 'Nu sufla încă. Așteaptă comanda aleatorie.';
        } else if (st.stage === 'blow') {
          setPhaseBar(1);
          const ex = (st.exhaleMs || 0) / 1000, mn = (st.minMs || 2000) / 1000;
          const f1 = (v) => v.toFixed(1).replace('.', ',');
          banner.className = 'breath-banner warn';
          banner.textContent = ex >= mn
            ? `Bine! ${f1(ex)} s · poți continua sau te poți opri`
            : `HAAA pe cameră · expiră continuu: ${f1(ex)} / ${f1(mn)} s`;
          hint.textContent = 'Aer CALD cu gura deschisă (ca pe ochelari), la ~5 cm de camera frontală, fără pauze.';
        } else if (st.stage === 'evap') {
          setPhaseBar(2);
          banner.className = 'breath-banner';
          banner.textContent = 'Îndepărtează telefonul · Analizăm evaporarea…';
          hint.textContent = 'Nu șterge lentila! Lasă aburul să se evapore singur.';
        }
        if (st.sRatio != null && st.bRatio != null) {
          chips.innerHTML = `<span class="chip-badge"><span class="d"></span>Claritate ${Math.round(st.sRatio * 100)}%</span>`
            + `<span class="chip-badge ${st.bRatio < 0.45 ? 'warn' : ''}"><span class="d"></span>Luminozitate ${Math.round(st.bRatio * 100)}%</span>`;
        }
        scanUi(st);
      },
    });

    const out = await breathRunner.promise;
    breathRunner = null;
    if (window.UI2080) UI2080.setMeasuring(false);
    if (out.error === 'cancelled') return;
    if (out.error) {
      $('#p-breath-live').hidden = true;
      $('#p-breath-err').hidden = false;
      $('#p-breath-err-msg').textContent = out.message || 'Camera nu a putut fi pornită.';
      return;
    }
    onBreathComplete(out.breath);
  }

  // Setul de date pentru calibrare: fiecare test de pe telefon se salvează local, cu dispozitivul folosit.
  function recordPhone({ test, title, result, sum, raw, message }) {
    return CC.dsAdd({
      test, testNume: title, sursa: 'Telefon', mod: ctx.mode, cont: user || null, rezultat: result,
      scor: result === 'reluare' ? null : Math.round(sum.score * 100), mesaj: message || null,
      caracteristici: (sum.features || []).map((f) => ({ nume: f.name, valoare: f.value, scor: Math.round((f.score || 0) * 100) })),
      diag: sum.diag || null, conditii: envParam || null, profilOchi: sum.eye || null,
      dispozitiv: CC.deviceInfo(raw && raw.camera ? raw.camera : null), brut: raw || null,
    });
  }

  // ---------- Modul: Ochi viu (reflexul pupilar la lumină) ----------
  async function runPupilTest(noticeText = null) {
    if (breathRunner) { breathRunner.cancel(); breathRunner = null; }
    show('p-breath');
    setPhaseBar(0);
    $('#p-err-ds').hidden = true;
    const nEl = $('#p-breath-notice');
    nEl.hidden = !noticeText;
    nEl.textContent = noticeText || '';
    $('#p-breath-eyebrow').textContent = soloAttempts.length ? 'Confirmare (Testul 2) · Ochi viu' : 'Test activ · Ochi viu (reflex pupilar)';
    $('#p-breath-title').textContent = 'Testul „Ochi viu”';
    $('#p-breath-live').hidden = false;
    $('#p-breath-err').hidden = true;
    const banner = $('#p-breath-banner'), hint = $('#p-breath-hint'), chips = $('#p-breath-chips');
    banner.className = 'breath-banner';
    banner.textContent = 'Pornim camera frontală…';
    hint.textContent = 'Ține un ochi la ~15–20 cm de camera frontală, în centru.';
    chips.replaceChildren();
    const scanUi = window.UI2080 ? UI2080.scanTracker($('#p-frame'), banner) : () => {};
    scanUi({ stage: 'cal', leftMs: 0 });
    if (window.UI2080) UI2080.setMeasuring(true);

    breathRunner = CC.runPupilCapture({
      videoEl: $('#p-breath-vid'),
      chartCanvas: $('#p-breath-chart'),
      flashEl: $('#p-flash'),
      nonce: ctx.nonce || CC.randomToken(6),
      onStatus: (st) => {
        if (st.stage === 'cal') {
          setPhaseBar(0);
          banner.className = 'breath-banner';
          banner.textContent = `Calibrare (${(st.leftMs / 1000).toFixed(1).replace('.', ',')} s)…`;
          hint.textContent = 'Privește drept în camera frontală.';
        } else if (st.stage === 'wait') {
          setPhaseBar(0);
          banner.className = 'breath-banner';
          banner.textContent = 'Pregătește-te… ecranul se va face alb';
          hint.textContent = 'Nu clipi și nu te mișca.';
        } else if (st.stage === 'flash' || st.stage === 'dark') {
          setPhaseBar(st.stage === 'flash' ? 1 : 2);
        }
        scanUi(st);
      },
    });
    const out = await breathRunner.promise;
    breathRunner = null;
    if (window.UI2080) UI2080.setMeasuring(false);
    if (out.error === 'cancelled') return;
    if (out.error) {
      $('#p-breath-live').hidden = true;
      $('#p-breath-err').hidden = false;
      $('#p-breath-err-msg').textContent = out.message || 'Camera nu a putut fi pornită.';
      return;
    }
    let sum;
    try { sum = await CC.summarizePupil(out.pupil); } catch (e) { return fail('Scorul nu a putut fi calculat', e.message); }
    if (sum.conditions) {
      // Nu am putut măsura: cerem reluarea, fără verdict. Încercarea intră totuși în setul de date.
      $('#p-breath-live').hidden = true;
      $('#p-breath-err').hidden = false;
      $('#p-breath-err-msg').textContent = sum.message;
      const dsId = recordPhone({ test: 'iris', title: 'Ochi viu', result: 'reluare', sum, raw: out.pupil, message: sum.message });
      $('#p-err-ds').hidden = false;
      CC.renderDatasetPanel($('#p-err-ds'), dsId, { prefix: `set-date-telefon-${user || 'solo'}` });
      return;
    }
    finishTest(sum, { hasCam: (out.pupil.frames || []).length >= 20, hasMic: false, tel: sum.tel, eye: sum.eye, title: 'Ochi viu', retry: runPupilTest, raw: out.pupil });
  }

  // ---------- Modul: Ritm tactil (vibrație / sunet + atingeri), vezi rhythm.js ----------
  const RH_BOT = (() => { const b = new URLSearchParams(location.search).get('bot'); return window.Ritm && Ritm.BOTS.includes(b) ? b : null; })();
  let rhythmRunner = null;
  function rhythmUi() {
    const pad = $('#p-rh-pad');
    const steps = $('#p-rh-steps').querySelectorAll('i');
    return {
      pad,
      setTitle: (t) => { $('#p-rh-title').textContent = t; },
      setSub: (t) => { $('#p-rh-sub').textContent = t; },
      setStep: (i) => steps.forEach((el, k) => { el.classList.toggle('done', k < i); el.classList.toggle('cur', k === i); }),
      progress: (k) => { $('#p-rh-prog').style.width = `${Math.round(Math.max(0, Math.min(1, k)) * 100)}%`; },
      dots: (n, filled) => {
        const box = $('#p-rh-dots');
        box.replaceChildren(...Array.from({ length: n }, (_, i) => Object.assign(document.createElement('i'), { className: i < filled ? 'on' : '' })));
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
      showAlt: (label, fn) => { const b = $('#p-rh-alt'); b.textContent = label; b.hidden = false; b.onclick = () => { b.hidden = true; fn(); }; },
      hideAlt: () => { $('#p-rh-alt').hidden = true; },
      confirm: (label) => new Promise((resolve) => {
        const b = $('#p-rh-confirm');
        b.textContent = label;
        b.hidden = false;
        b.onclick = () => { b.hidden = true; resolve(); };
      }),
    };
  }
  // Pregătirea (permisiuni iOS, sunet, wake lock) trebuie făcută SINCRON din tap.
  function runRhythmTest(noticeText = null) {
    if (rhythmRunner) { rhythmRunner.cancel(); rhythmRunner = null; }
    show('p-rhythm');
    const nEl = $('#p-rh-notice');
    nEl.hidden = !noticeText;
    nEl.textContent = noticeText || '';
    $('#p-rh-eyebrow').textContent = (soloAttempts.length ? 'Confirmare (Testul 2) · ' : 'Test activ · ') + 'Ritm tactil' + (RH_BOT ? ` · bot simulat: ${RH_BOT}` : '');
    $('#p-rh-dots').replaceChildren();
    $('#p-rh-prog').style.width = '0';
    $('#p-rh-alt').hidden = true;
    const ui = rhythmUi();
    ui.setStep(-1);
    const go = () => { void rhythmFlow(ui, Ritm.prepare()); };
    if (noticeText) {
      // reluare: avem nevoie de un tap nou pentru sunet / vibrație
      ui.setTitle('Încă o rundă');
      ui.setSub('Apasă când ești gata.');
      const b = $('#p-rh-confirm');
      b.textContent = 'Începe din nou';
      b.hidden = false;
      b.onclick = () => { b.hidden = true; go(); };
      return;
    }
    $('#p-rh-confirm').hidden = true;
    go();
  }
  async function rhythmFlow(ui, prep) {
    rhythmRunner = Ritm.run({ ui, prep, nonce: (ctx.nonce || CC.randomToken(6)) + '|ritm', bot: RH_BOT });
    const out = await rhythmRunner.promise;
    rhythmRunner = null;
    if (prep.wake) prep.wake.then((w) => w && w.release && w.release()).catch(() => {});
    if (out.error === 'cancelled') return;
    if (out.error) return fail('Testul cu ritm nu a putut rula', out.message || 'Încearcă din nou.');
    let sum;
    try { sum = await Ritm.summarize(out.rec); } catch (e) { return fail('Scorul nu a putut fi calculat', e.message); }
    if (sum.skipped) {
      recordPhone({ test: 'rhythm', title: 'Ritm tactil', result: 'reluare', sum, raw: out.rec, message: sum.message });
      return runRhythmTest(sum.message);
    }
    finishTest(sum, { hasCam: false, hasMic: false, hasMotion: out.rec.hasMotion, tel: sum.tel, title: 'Ritm tactil', retry: runRhythmTest, raw: out.rec, rhythm: sum });
  }

  // Hartă modulară de teste: când se activează teste noi în CC.TESTS, ele se leagă aici.
  const RUNNERS = {
    breath: runBreathTest,
    iris: runPupilTest,
    rhythm: runRhythmTest,
  };

  async function onBreathComplete(breath) {
    let sum;
    try { sum = await CC.summarizeBreath(breath); } catch (e) { return fail('Scorul nu a putut fi calculat', e.message); }
    if (sum.conditions) {
      // Lentila acoperită fără abur (telefon lipit de gură): cerem reluarea cu sfaturi, fără verdict.
      $('#p-breath-live').hidden = true;
      $('#p-breath-err').hidden = false;
      $('#p-breath-err-msg').textContent = sum.message;
      const dsId = recordPhone({ test: 'breath', title: 'Testul aburirii', result: 'reluare', sum, raw: breath, message: sum.message });
      $('#p-err-ds').hidden = false;
      CC.renderDatasetPanel($('#p-err-ds'), dsId, { prefix: `set-date-telefon-${user || 'solo'}` });
      return;
    }
    finishTest(sum, {
      hasCam: !!(breath && breath.frames && breath.frames.length >= 25),
      hasMic: !!(breath && breath.audio && breath.audio.length >= 10),
      tel: sum.tel, title: 'Testul aburirii', retry: runBreathTest, raw: breath,
    });
  }

  // Finalul comun al oricărui test: comparație cu istoricul contului, confirmare în modul solo, verdict sau cod semnat.
  function phonePastSamples(testId) {
    if (!user) return [];
    const acc = Auth.get(user);
    if (!acc) return [];
    const fromBody = (acc.bodyResults || [])
      .filter((x) => x.test === testId && x.tone === 'human' && (x.tel || x.eye))
      .map((x) => ({ ...(x.tel || {}), ...(x.eye ? { irisHue: x.eye.hue, irisSat: Math.round((x.eye.sat || 0) * 100), irisLum: Math.round((x.eye.lum || 0) * 100), irisCx: x.eye.cx, irisCy: x.eye.cy, eyeName: x.eye.name, eyeContrast: x.eye.contrast } : {}) }));
    if (fromBody.length) return fromBody;
    return ((acc.profile && acc.profile.testStats && acc.profile.testStats[testId]) || []);
  }

  async function finishTest(sum, o) {
    const dsId = recordPhone({ test: activeTestId, title: o.title, result: 'verdict', sum, raw: o.raw });
    const mergedTel = {
      ...(o.tel || sum.tel || {}),
      ...(o.eye ? {
        irisHue: o.eye.hue, irisSat: Math.round((o.eye.sat || 0) * 100), irisLum: Math.round((o.eye.lum || 0) * 100),
        irisCx: o.eye.cx, irisCy: o.eye.cy, irisR: o.eye.r, irisG: o.eye.g, irisB: o.eye.b,
        eyeName: o.eye.name, eyeContrast: o.eye.contrast,
      } : {}),
    };
    // Comparația cu istoricul se calculează pe server; dacă nu răspunde, continuăm fără ea.
    // La contul comun (juriul cu telefonul propriu) nu comparăm: testează oameni diferiți.
    const cmp = !sharedQr && Object.keys(mergedTel).length && CC.compareTestHistory
      ? await CC.compareTestHistory(activeTestId, mergedTel, phonePastSamples(activeTestId), 'phone').catch(() => null)
      : null;
    const feats = [...(sum.features || [])];
    let adjScore = sum.score;
    if (cmp) {
      feats.push(cmp.feature);
      if (cmp.eyeCmp) feats.push(cmp.eyeCmp.feature);
      if (cmp.ready) adjScore = Math.max(0, Math.min(1, 0.8 * adjScore + 0.2 * cmp.feature.score));
    }
    const evalSum = { ...sum, score: adjScore, features: feats, tel: Object.keys(mergedTel).length ? mergedTel : sum.tel, eye: o.eye || sum.eye || null, personal: cmp };

    // În modul solo, dacă primul test nu e convingător (< 65/100 sau diferă suspect de istoric), afișăm ghidul pentru al 2-lea test.
    if (ctx.mode === 'solo' && soloAttempts.length === 0 && (evalSum.score < 0.65 || (cmp && cmp.suspicious))) {
      soloAttempts.push(evalSum);
      const nextT = CC.pickRandomTest(activeTestId);
      applyPhoneIntroUi(nextT.id, cmp && cmp.eyeMismatch
        ? `Culoarea irisului diferă de istoricul tău. Fă un test suplimentar (${nextT.short}) — citește pașii de mai jos.`
        : `Scor la primul test: ${Math.round(evalSum.score * 100)}/100. Mai fă un test de confirmare (${nextT.short}) — citește pașii de mai jos.`);
      show('p-intro');
      return;
    }

    soloAttempts.push(evalSum);
    let finalScore = evalSum.score;
    if (ctx.mode === 'solo' && soloAttempts.length === 2) {
      const s1 = soloAttempts[0].score, s2 = soloAttempts[1].score;
      finalScore = s2 >= 0.65 ? Math.max(0.65, 0.35 * s1 + 0.65 * s2) : 0.5 * s1 + 0.5 * s2;
    }

    setPhaseBar(3);
    const pct = Math.round(finalScore * 100);
    const tone = finalScore >= 0.65 ? 'human' : finalScore >= 0.4 ? 'unsure' : 'bot';

    if (ctx.mode === 'solo') {
      $('#p-code').hidden = true;
      $('#p-code-note').hidden = true;
      $('#p-done-title').textContent = soloAttempts.length > 1 ? 'Rezultat (după 2 teste)' : `Rezultat · ${o.title}`;
      $('#p-verdict-solo').hidden = false;
      const halo = $('#p-halo');
      halo.className = 'halo ' + tone;
      halo.style.setProperty('--p', finalScore);
      $('#p-halo-num').textContent = String(pct);
      if (window.UI2080) UI2080.playVerdictChime(tone);
      const vLbl = $('#p-verdict-label');
      vLbl.className = 'verdict-big center ' + tone;
      vLbl.textContent = finalScore >= 0.65 ? 'Om viu confirmat' : finalScore >= 0.4 ? 'Incert' : 'Sintetic / Respins';
      $('#p-verdict-sub').textContent = soloAttempts.length > 1
        ? `Runda 1: ${Math.round(soloAttempts[0].score * 100)}/100 · Runda 2: ${Math.round(soloAttempts[1].score * 100)}/100`
        : 'Validat din prima încercare.';
      if ($('#p-random-again')) $('#p-random-again').hidden = false;
      if (user) {
        const acc = Auth.get(user);
        const hist = ((acc && acc.soloHistory) || []).concat({ t: Date.now(), score: pct, test: activeTestId }).slice(-30);
        const body = ((acc && acc.bodyResults) || []).concat({
          t: Date.now(), test: activeTestId, score: finalScore, tone, features: compactFeatures(evalSum.features),
          tel: evalSum.tel || null, eye: evalSum.eye || null, source: 'Telefon (fără laptop)',
        }).slice(-40);
        Auth.update(user, { soloHistory: hist, bodyResults: body });
      }
    } else {
      let code;
      try {
        const caps = (o.hasCam ? 32 : 0) | (o.hasMic ? 8 : 0) | (o.hasMotion ? 1 : 0);
        code = await CC.makeCode(ctx.secret, ctx.nonce, evalSum.score, { caps, dev: CC.deviceTag(), tel: evalSum.tel || undefined, testId: activeTestId });
      } catch {
        return fail('Nu am putut semna rezultatul', 'Browserul nu permite criptografia (WebCrypto) pe această pagină. Folosește HTTPS.');
      }
      $('#p-verdict-solo').hidden = true;
      $('#p-code').hidden = false;
      $('#p-code-note').hidden = false;
      if ($('#p-random-again')) $('#p-random-again').hidden = true;
      $('#p-done-title').textContent = 'Introdu codul pe laptop';
      $('#p-code').textContent = code;
      lastCode = code;
      try {
        sessionStorage.setItem('cc_phone_last', JSON.stringify({
          nonce: ctx.nonce, acct: ctx.acct, test: activeTestId, score: Math.round(evalSum.score * 100) / 100,
          features: compactFeatures(evalSum.features), tel: evalSum.tel || null, eye: evalSum.eye || null, t: Date.now(),
        }));
      } catch { /* ignorat */ }
    }

    if (navigator.vibrate) navigator.vibrate([40, 60, 40]);

    const box = $('#p-features');
    box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'layer-head';
    head.innerHTML = '';
    head.append(Object.assign(document.createElement('span'), { className: 'layer-title', textContent: `${o.title} · Semnale` }));
    const sc = document.createElement('span');
    sc.className = 'layer-score ' + tone;
    sc.textContent = String(pct);
    head.append(sc);
    box.append(head);
    for (const f of evalSum.features) {
      const row = document.createElement('div');
      row.className = 'feat';
      const ft = f.score >= 0.65 ? 'human' : f.score >= 0.4 ? 'unsure' : 'bot';
      const name = document.createElement('span'); name.className = 'feat-name';
      const dot = document.createElement('span'); dot.className = 'dot ' + ft;
      name.append(dot, f.name);
      const val = document.createElement('span'); val.className = 'feat-val'; val.textContent = f.value;
      const note = document.createElement('span'); note.className = 'feat-note'; note.textContent = f.note;
      row.append(name, val, note);
      box.append(row);
    }
    // Graficul ritmului: asincronia pe bătăi și proporțiile stimul vs. reproducere
    const rhC = $('#p-rh-chart');
    rhC.hidden = !o.rhythm;
    if (o.rhythm) requestAnimationFrame(() => Ritm.drawChart(rhC, o.rhythm));
    CC.renderDatasetPanel($('#p-dataset'), dsId, { prefix: `set-date-telefon-${user || 'solo'}` });
    // Detalii tehnice pentru calibrare (se pot fotografia sau salva ca fișier).
    const dBox = $('#p-diag');
    dBox.hidden = !sum.diag;
    if (sum.diag) {
      $('#p-diag-pre').textContent = JSON.stringify(sum.diag, null, 2);
      $('#p-diag-dl').onclick = () => {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ test: o.title, la: new Date().toISOString(), scor: pct, diag: sum.diag, brut: o.raw || null })], { type: 'application/json' }));
        const a = Object.assign(document.createElement('a'), { href: url, download: `diagnostic-telefon-${Date.now()}.json` });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      };
    }
    show('p-done');
  }

  // Semnalele, fără câmpurile interne, pentru profilul 3D.
  const compactFeatures = (fs) => (fs || []).map((f) => ({ name: f.name, value: f.value, score: f.score, note: f.note }));
  let lastCode = null;

  // Butonul de după test: duce codul în pagina de profil, unde e verificat automat, apoi apare manechinul.
  function openProfile() {
    if (ctx.mode !== 'solo' && lastCode) {
      location.href = `profile.html#code=${encodeURIComponent(lastCode)}&n=${encodeURIComponent(ctx.nonce)}&a=${encodeURIComponent(ctx.acct)}`;
    } else {
      location.href = 'profile.html#solo=1';
    }
  }

  function start() {
    lastCode = null;
    const runner = RUNNERS[activeTestId] || runBreathTest;
    runner();
  }

  // ---------- Conectarea la cont: primul ecran ----------
  const needUser = ctx.acct || accUser || null;
  const sharedQr = !!(needUser && ctx.mode !== 'solo' && Auth.isServerAccount && Auth.isServerAccount(needUser) && accUser === needUser);
  let user = null;

  function enter(u) {
    if (Auth.viewOnly(u)) { location.href = 'profile.html'; return; }
    user = u;
    const acc = Auth.get(u);
    const solo = (acc && acc.soloHistory) || [];
    const line = $('#p-account');
    line.replaceChildren();
    const sw = document.createElement('button');
    sw.className = 'ghost sm';
    sw.type = 'button';
    sw.textContent = needUser ? 'Ieși' : 'Schimbă contul';
    sw.addEventListener('click', () => { Auth.logout(); gate(); });
    const who = document.createElement('span');
    who.innerHTML = '<span class="avatar sm"></span>';
    who.firstChild.textContent = u[0].toUpperCase();
    who.append(' Conectat ca ');
    const b = document.createElement('b');
    b.textContent = u;
    who.append(b);
    if (ctx.mode === 'solo' && solo.length) who.append(` · ${solo.length} ${solo.length === 1 ? 'test' : 'teste'} pe telefon`);
    const prof = document.createElement('a');
    prof.className = 'ghost sm btn-link pf-mini';
    prof.href = 'profile.html';
    prof.textContent = 'Profil 3D';
    line.append(who, prof, sw);
    line.hidden = false;
    show('p-intro');
  }

  function gate() {
    const cur = Auth.current();
    if (cur && (!needUser || cur === needUser)) return enter(cur);
    // Cont comun venit prin QR-ul laptopului: laptopul e deja conectat, deci nu cerem parola pe telefon.
    if (sharedQr && Auth.get(needUser)) { Auth.login(needUser); return enter(needUser); }
    if (needUser && !Auth.get(needUser)) {
      return fail('Contul nu e pe acest telefon', `Contul „${needUser}” nu există aici. Scanează codul QR de legare de pe laptop.`);
    }
    Auth.renderLogin($('#p-login-root'), {
      lockUser: needUser,
      allowCreate: !needUser,
      title: needUser ? `Conectează-te ca ${needUser}` : 'Conectează-te',
      subtitle: needUser
        ? (accUser === needUser ? 'Contul a venit de pe laptop. Introdu aceeași parolă ca acolo.' : 'Introdu parola contului.')
        : 'Alege un cont de pe acest telefon sau creează unul nou.',
      meta: (a) => {
        const n = (a.soloHistory || []).length;
        return a.imported ? 'adus de pe laptop' : n ? `${n} ${n === 1 ? 'test' : 'teste'} pe telefon` : 'cont creat pe telefon';
      },
      onLogin: enter,
    });
    show('p-login');
  }

  $('#p-start').addEventListener('click', async () => {
    // Înainte de test: „Ai citit instrucțiunile?” – „Recitesc” duce înapoi la ghid.
    if (await UI2080.confirmInstructions($('#p-guide'), $('#p-title').textContent)) start();
  });
  $('#p-breath-retry').addEventListener('click', () => (RUNNERS[activeTestId] || runBreathTest)());
  $('#p-retry').addEventListener('click', () => { soloAttempts = []; applyPhoneIntroUi(activeTestId); show('p-intro'); });
  if ($('#p-random-again')) {
    $('#p-random-again').addEventListener('click', () => {
      soloAttempts = [];
      const nextT = CC.pickRandomTest(activeTestId);
      applyPhoneIntroUi(nextT.id, `Test ales aleatoriu: ${nextT.short}. Citește pașii de mai jos și apasă Începe.`);
      show('p-intro');
    });
  }
  $('#p-profile').addEventListener('click', openProfile);
  $('#p-err-retry').addEventListener('click', gate);
  gate();
})();
