'use strict';

/* ============================================================
   Pagina de telefon: verificare corporală cu senzori.
   URL-uri (fragmentul # nu ajunge niciodată la server):
     phone.html#pair=<cont>.<secret>.<nonce>  → leagă telefonul de cont + primul test
     phone.html#c=<cont>.<nonce>              → test pentru o sesiune
   ============================================================ */
(function () {
  const $ = (sel) => document.querySelector(sel);
  const LINKS_KEY = 'cc_phone_links';
  const STILL_MS = 4000;

  const loadLinks = () => { try { return JSON.parse(localStorage.getItem(LINKS_KEY)) || {}; } catch { return {}; } };
  const saveLinks = (l) => { try { localStorage.setItem(LINKS_KEY, JSON.stringify(l)); } catch { /* ignorat */ } };

  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    window.scrollTo({ top: 0 });
  }
  function fail(title, text) {
    $('#p-err-title').textContent = title;
    $('#p-err-text').textContent = text;
    show('p-error');
  }

  // ---------- Citim legătura din URL, apoi o scoatem din bara de adrese ----------
  const params = new URLSearchParams(location.hash.slice(1));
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
    const secret = loadLinks()[acct];
    if (acct && nonce && secret) ctx = { mode: 'test', acct, secret, nonce };
    else if (acct && nonce) {
      fail('Telefonul nu e legat de acest cont',
        `Contul „${acct}” nu are o legătură pe acest telefon. Leagă telefonul din profilul de pe calculator, apoi reîncearcă.`);
    }
  }
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);

  if (!ctx) {
    if (!$('#p-error').classList.contains('active')) {
      const accts = Object.keys(loadLinks());
      fail('Scanează codul QR de pe calculator',
        accts.length ? `Telefonul e legat de: ${accts.join(', ')}. Pornește un test pe calculator și scanează codul afișat.`
                     : 'Deschide profilul pe calculator și apasă „Leagă un telefon”.');
    }
    return;
  }

  $('#p-mode').textContent = ctx.mode === 'pair' ? `Legare de contul ${ctx.acct}` : `Cont ${ctx.acct}`;
  $('#p-title').textContent = ctx.mode === 'pair' ? 'Leagă acest telefon de cont' : 'Verificare corporală';
  $('#p-lead').textContent = ctx.mode === 'pair'
    ? 'Telefonul devine dovada că în spatele contului e un corp. Senzorii lui simt tremurul mâinii și cum reacționezi la comenzi aleatorii.'
    : 'Dovedește că ții un telefon real în mână. Un AI nu are mâini.';
  if (!window.isSecureContext) {
    $('#p-note').textContent = 'Atenție: pagina nu e deschisă prin HTTPS, iar majoritatea browserelor blochează senzorii.';
  }

  // ---------- Senzori ----------
  let phase = 'idle', orient = null, sensorsSeen = false;
  let data, prompts, pIndex, pStart, pBase, pTimer;

  function onMotion(e) {
    const g = e.acceleration && e.acceleration.x != null ? e.acceleration : e.accelerationIncludingGravity;
    if (!g || g.x == null) return;
    sensorsSeen = true;
    const t = performance.now();
    const r = e.rotationRate || {};
    if (r.beta || r.gamma) data.hasGyro = true;
    if (phase === 'still') data.still.push({ t, ax: g.x, ay: g.y, az: g.z });
    if (phase === 'prompt' && orient) {
      data.prompts[pIndex].samples.push({ t, beta: orient.beta, gamma: orient.gamma, rb: r.beta ?? null, rg: r.gamma ?? null });
      checkPrompt(t);
    }
  }
  function onOrient(e) {
    if (e.beta == null || e.gamma == null) return;
    sensorsSeen = true;
    orient = { beta: e.beta, gamma: e.gamma };
  }

  async function requestSensors() {
    for (const E of [window.DeviceMotionEvent, window.DeviceOrientationEvent]) {
      if (E && typeof E.requestPermission === 'function') {
        const r = await E.requestPermission();
        if (r !== 'granted') throw new Error('Permisiunea pentru senzori a fost refuzată.');
      }
    }
    window.addEventListener('devicemotion', onMotion);
    window.addEventListener('deviceorientation', onOrient);
  }

  // ---------- Flux ----------
  async function start() {
    data = { still: [], prompts: [], hasGyro: false };
    try {
      await requestSensors();
    } catch (err) {
      return fail('Senzorii nu sunt disponibili', err.message);
    }
    setTimeout(() => {
      if (!sensorsSeen) {
        fail('Senzorii nu trimit date',
          'Deschide pagina pe un telefon, prin HTTPS. Unele browsere blochează senzorii pe paginile nesecurizate sau în modul privat.');
      }
    }, 1500);
    runStill();
  }

  function runStill() {
    show('p-still');
    phase = 'still';
    const t0 = performance.now();
    const tick = () => {
      if (phase !== 'still') return;
      const el = performance.now() - t0;
      $('#p-count').textContent = Math.max(0, Math.ceil((STILL_MS - el) / 1000));
      $('#p-ring').style.setProperty('--p', Math.min(1, el / STILL_MS));
      if (el >= STILL_MS) { phase = 'idle'; runPrompts(); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function runPrompts() {
    prompts = CC.pickPrompts();
    pIndex = -1;
    nextPrompt();
  }

  function nextPrompt() {
    pIndex++;
    if (pIndex >= prompts.length) return finish();
    const p = prompts[pIndex];
    show('p-prompt');
    $('#p-prompt-n').textContent = `2 · Comanda ${pIndex + 1} din ${prompts.length}`;
    $('#p-arrow').textContent = p.arrow;
    $('#p-prompt-text').textContent = p.text;
    $('#p-tilt').style.width = '0';
    if (navigator.vibrate) navigator.vibrate(30);
    pStart = performance.now();
    pBase = orient ? orient[p.axis] : null;
    data.prompts.push({ axis: p.axis, sign: p.sign, shownAt: pStart, samples: [] });
    phase = 'prompt';
    clearTimeout(pTimer);
    pTimer = setTimeout(endPrompt, CC.PROMPT.timeoutMs);
  }

  function checkPrompt() {
    const p = prompts[pIndex];
    if (pBase == null) pBase = orient[p.axis];
    const moved = (orient[p.axis] - pBase) * p.sign;
    $('#p-tilt').style.width = Math.max(0, Math.min(100, moved / CC.PROMPT.goalDeg * 100)) + '%';
    if (moved >= CC.PROMPT.goalDeg) endPrompt();
  }

  function endPrompt() {
    if (phase !== 'prompt') return;
    phase = 'idle';
    clearTimeout(pTimer);
    $('#p-prompt-text').textContent = 'Bine! Revino la poziția normală…';
    $('#p-arrow').textContent = '✓';
    setTimeout(nextPrompt, 1100);
  }

  async function finish() {
    phase = 'done';
    window.removeEventListener('devicemotion', onMotion);
    window.removeEventListener('deviceorientation', onOrient);
    const res = CC.analyzeBody(data);
    let code;
    try {
      code = await CC.makeCode(ctx.secret, ctx.nonce, res.score);
    } catch {
      return fail('Nu am putut semna rezultatul', 'Browserul nu permite criptografia (WebCrypto) pe această pagină. Folosește HTTPS.');
    }
    if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
    $('#p-code').textContent = code;

    const box = $('#p-features');
    box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'layer-head';
    head.innerHTML = '<span class="layer-title">Senzori</span>';
    const sc = document.createElement('span');
    const tone = res.score >= 0.65 ? 'human' : res.score >= 0.4 ? 'unsure' : 'bot';
    sc.className = 'layer-score ' + tone;
    sc.textContent = Math.round(res.score * 100);
    head.append(sc);
    box.append(head);
    for (const f of res.features) {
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
    show('p-done');
  }

  $('#p-start').addEventListener('click', start);
  $('#p-retry').addEventListener('click', start);
})();
