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
  // Contul trimis de pe calculator (fără parolă): îl salvăm, apoi te conectezi cu aceeași parolă.
  const accUser = params.get('acc') ? Auth.importCreds(params.get('acc')) : null;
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
  // Testul pentru o sesiune cere ca acel cont să existe pe telefon (adus la legare).
  if (ctx && ctx.mode === 'test' && !Auth.get(ctx.acct)) {
    ctx = null;
    fail('Contul nu e pe acest telefon', 'Telefonul a fost legat înainte de conturile cu parolă. Leagă-l din nou din profilul de pe calculator.');
  }

  if (!ctx) {
    if (!$('#p-error').classList.contains('active')) {
      ctx = { mode: 'solo' };
    } else {
      return;
    }
  }

  $('#p-mode').textContent = ctx.mode === 'pair'
    ? `Legare de contul ${ctx.acct}`
    : ctx.mode === 'test' ? `Verificare telefon · ${ctx.acct}` : 'Test pe telefon';
  $('#p-title').textContent = ctx.mode === 'pair'
    ? 'Leagă acest telefon de cont'
    : ctx.mode === 'test' ? 'Verificarea periodică a telefonului' : 'Dovedește că ești om';
  $('#p-lead').textContent = ctx.mode === 'pair'
    ? 'Telefonul devine dovada că în spatele contului e un corp. Senzorii lui simt tremurul mâinii, reculul atingerilor și memoria musculară.'
    : 'Dovedește că ții un telefon real în mână. Un AI nu are mâini.';
  if (!window.isSecureContext) {
    $('#p-note').textContent = 'Atenție: pagina nu e deschisă prin HTTPS, iar majoritatea browserelor blochează senzorii și microfonul.';
  }

  // ---------- Senzori și microfon ----------
  let phase = 'idle', orient = null, sensorsSeen = false;
  let data, prompts, pIndex, pStart, pBase, pTimer;
  let micStream = null, audioCtx = null, procNode = null;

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
    if (phase === 'taps' && g.z != null) {
      data.taps.motion.push({ t, z: g.z });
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

  async function initMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { stopMic(); return null; }
      audioCtx = new AC();
      await audioCtx.resume();
      const src = audioCtx.createMediaStreamSource(micStream);
      procNode = audioCtx.createScriptProcessor(512, 1, 1);
      const gain = audioCtx.createGain();
      gain.gain.value = 0;
      const buf = [];
      procNode.onaudioprocess = (ev) => {
        if (phase !== 'taps' || buf.length >= 3000) return;
        const ch = ev.inputBuffer.getChannelData(0);
        let sumSq = 0, sumDiff = 0;
        for (let i = 0; i < ch.length; i++) {
          sumSq += ch[i] * ch[i];
          if (i > 0) { const d = ch[i] - ch[i - 1]; sumDiff += d * d; }
        }
        const rms = Math.sqrt(sumSq / ch.length);
        const hf = sumDiff / (2 * sumSq + 1e-12);
        const t = performance.now() - (512 / audioCtx.sampleRate) * 1000;
        buf.push({ t, rms, hf });
      };
      src.connect(procNode);
      procNode.connect(gain);
      gain.connect(audioCtx.destination);
      return buf;
    } catch {
      stopMic();
      return null;
    }
  }

  function stopMic() {
    if (procNode) { try { procNode.disconnect(); } catch {} procNode = null; }
    if (micStream) { micStream.getTracks().forEach((tr) => tr.stop()); micStream = null; }
    if (audioCtx) { try { audioCtx.close(); } catch {} audioCtx = null; }
  }

  // ---------- Flux ----------
  async function start() {
    stopMic();
    data = {
      still: [],
      prompts: [],
      hasGyro: false,
      taps: { motion: [], touches: [], audio: null, phaseStart: 0, phaseEnd: 0 },
      draw: null,
    };
    try {
      await requestSensors();
    } catch (err) {
      return fail('Senzorii nu sunt disponibili', err.message);
    }
    data.taps.audio = await initMic();
    setTimeout(() => {
      if (!sensorsSeen) {
        stopMic();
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
    if (pIndex >= prompts.length) return runTaps();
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

  // ---------- 3. Newton: Touch + Accelerometru Z + Microfon ----------
  function runTaps() {
    show('p-taps');
    const area = $('#p-tap-area');
    const countEl = $('#p-tap-count');
    area.replaceChildren();
    countEl.textContent = '0';
    data.taps.phaseStart = performance.now();
    phase = 'taps';

    let dot = null, dotX = 0, dotY = 0, activeTouch = null;
    let spawnTimer = null, endTimer = null, ending = false;

    const cleanup = () => {
      clearTimeout(spawnTimer);
      clearTimeout(endTimer);
      area.removeEventListener('touchstart', onTouchStart);
      area.removeEventListener('touchmove', onTouchMove);
      area.removeEventListener('touchend', onTouchEnd);
      area.removeEventListener('touchcancel', onTouchEnd);
    };

    const finishTaps = () => {
      if (ending) return;
      ending = true;
      data.taps.phaseEnd = performance.now();
      area.replaceChildren();
      dot = null;
      cleanup();
      setTimeout(() => {
        phase = 'idle';
        runDraw();
      }, 300);
    };

    const spawnDot = () => {
      if (ending) return;
      const rect = area.getBoundingClientRect();
      const pad = 40;
      const w = Math.max(pad * 2 + 10, rect.width);
      const h = Math.max(pad * 2 + 10, rect.height);
      dotX = pad + Math.random() * (w - pad * 2);
      dotY = pad + Math.random() * (h - pad * 2);
      dot = document.createElement('div');
      dot.className = 'tap-dot';
      dot.style.left = dotX + 'px';
      dot.style.top = dotY + 'px';
      area.replaceChildren(dot);
    };

    const onTouchStart = (e) => {
      e.preventDefault();
      if (ending || !dot) return;
      const tc = e.changedTouches[0];
      if (!tc) return;
      const rect = area.getBoundingClientRect();
      const lx = tc.clientX - rect.left;
      const ly = tc.clientY - rect.top;
      if (Math.hypot(lx - dotX, ly - dotY) >= 48) return;

      const area0 = (tc.radiusX || 0) * (tc.radiusY || 0);
      const rec = {
        t: performance.now(),
        x: tc.clientX,
        y: tc.clientY,
        area0,
        areaMax: area0,
        force0: tc.force || 0,
        dur: 0,
        trusted: e.isTrusted !== false,
      };
      activeTouch = { id: tc.identifier, rec };
      data.taps.touches.push(rec);
      countEl.textContent = String(data.taps.touches.length);
      if (navigator.vibrate) navigator.vibrate(20);
      area.replaceChildren();
      dot = null;

      if (data.taps.touches.length >= 5) {
        finishTaps();
      } else {
        spawnTimer = setTimeout(spawnDot, 350 + Math.random() * 550);
      }
    };

    const onTouchMove = (e) => {
      if (!activeTouch) return;
      for (const tc of e.changedTouches) {
        if (tc.identifier === activeTouch.id) {
          const a = (tc.radiusX || 0) * (tc.radiusY || 0);
          if (a > activeTouch.rec.areaMax) activeTouch.rec.areaMax = a;
        }
      }
    };

    const onTouchEnd = (e) => {
      if (!activeTouch) return;
      for (const tc of e.changedTouches) {
        if (tc.identifier === activeTouch.id) {
          activeTouch.rec.dur = performance.now() - activeTouch.rec.t;
          activeTouch = null;
        }
      }
    };

    area.addEventListener('touchstart', onTouchStart, { passive: false });
    area.addEventListener('touchmove', onTouchMove, { passive: false });
    area.addEventListener('touchend', onTouchEnd);
    area.addEventListener('touchcancel', onTouchEnd);

    spawnDot();
    endTimer = setTimeout(finishTaps, 15000);
  }

  // ---------- 4. Propriocepție: Desenează pe întuneric ----------
  function runDraw() {
    show('p-draw');
    phase = 'draw';
    const canvas = $('#p-draw-canvas');
    const size = Math.min(window.innerWidth - 32, 360);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
    const cctx = canvas.getContext('2d');
    cctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const shape = CC.makeShape();
    const cx = size / 2, cy = size / 2, unit = 0.42 * size;
    const toPx = (p) => ({ x: cx + p.x * unit, y: cy + p.y * unit });

    let perim = 0;
    for (let i = 0; i < shape.length; i++) {
      const a = shape[i], b = shape[(i + 1) % shape.length];
      perim += Math.hypot(b.x - a.x, b.y - a.y);
    }

    // Faza de memorare (2 s)
    $('#p-draw-title').textContent = 'Memorează forma (2 s)';
    $('#p-draw-note').textContent = 'Privește forma și punctul verde de pornire.';
    cctx.fillStyle = '#111216';
    cctx.fillRect(0, 0, size, size);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#60a5fa';
    cctx.strokeStyle = accent;
    cctx.lineWidth = 3.5;
    cctx.lineJoin = 'round';
    cctx.beginPath();
    shape.forEach((p, i) => {
      const q = toPx(p);
      if (i === 0) cctx.moveTo(q.x, q.y); else cctx.lineTo(q.x, q.y);
    });
    cctx.closePath();
    cctx.stroke();

    // Săgeată scurtă pe prima latură + punct verde la vârful 0
    const p0 = toPx(shape[0]), p1 = toPx(shape[1]);
    const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const mx = p0.x + (p1.x - p0.x) * 0.45, my = p0.y + (p1.y - p0.y) * 0.45;
    cctx.fillStyle = '#22c55e';
    cctx.beginPath();
    cctx.arc(p0.x, p0.y, 7, 0, Math.PI * 2);
    cctx.fill();
    cctx.beginPath();
    cctx.moveTo(mx + 8 * Math.cos(ang), my + 8 * Math.sin(ang));
    cctx.lineTo(mx - 6 * Math.cos(ang - 0.6), my - 6 * Math.sin(ang - 0.6));
    cctx.lineTo(mx - 6 * Math.cos(ang + 0.6), my - 6 * Math.sin(ang + 0.6));
    cctx.closePath();
    cctx.fill();

    let path = [], drawing = false, done = false;
    let idleTimer = null, drawTimer = null, memTimer = null;

    const cleanup = () => {
      clearTimeout(memTimer);
      clearTimeout(idleTimer);
      clearTimeout(drawTimer);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
    };

    const endDraw = () => {
      if (done) return;
      done = true;
      cleanup();
      data.draw = { shape, path, shownMs: 2000 };
      finish();
    };

    const toUnit = (ev) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: (ev.clientX - r.left - cx) / unit,
        y: (ev.clientY - r.top - cy) / unit,
        t: ev.timeStamp || performance.now(),
      };
    };

    const onDown = (e) => {
      e.preventDefault();
      if (done) return;
      clearTimeout(idleTimer);
      path = [toUnit(e)];
      drawing = true;
      clearTimeout(drawTimer);
      drawTimer = setTimeout(endDraw, 6000);
    };

    const onMove = (e) => {
      if (!drawing || done) return;
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of (list.length ? list : [e])) path.push(toUnit(ev));
    };

    const onUp = () => {
      if (!drawing || done) return;
      drawing = false;
      let len = 0;
      for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
      if (len > 0.30 * perim) {
        endDraw();
      } else {
        path = [];
        clearTimeout(drawTimer);
      }
    };

    memTimer = setTimeout(() => {
      cctx.fillStyle = '#000';
      cctx.fillRect(0, 0, size, size);
      $('#p-draw-title').textContent = 'Redesenează pe întuneric';
      $('#p-draw-note').textContent = 'Redesenează forma din memorie, dintr-o singură linie, pornind din punctul verde. Nu vei vedea urma.';
      canvas.addEventListener('pointerdown', onDown, { passive: false });
      canvas.addEventListener('pointermove', onMove, { passive: false });
      canvas.addEventListener('pointerup', onUp);
      canvas.addEventListener('pointercancel', onUp);
      idleTimer = setTimeout(endDraw, 8000);
    }, 2000);
  }

  async function finish() {
    phase = 'done';
    window.removeEventListener('devicemotion', onMotion);
    window.removeEventListener('deviceorientation', onOrient);
    stopMic();
    const res = CC.analyzeBody(data);
    const tone = res.score >= 0.65 ? 'human' : res.score >= 0.4 ? 'unsure' : 'bot';

    if (ctx.mode === 'solo') {
      $('#p-code').hidden = true;
      $('#p-code-note').hidden = true;
      $('#p-done-title').textContent = 'Rezultat';
      const vSolo = $('#p-verdict-solo');
      vSolo.hidden = false;
      vSolo.className = 'verdict-big ' + tone;
      const label = res.score >= 0.65 ? 'Om' : res.score >= 0.4 ? 'Incert' : 'Bot probabil';
      vSolo.textContent = `${label} · ${Math.round(res.score * 100)}/100`;
      // Rezultatul rămâne în istoricul contului de pe telefon.
      if (user) {
        const acc = Auth.get(user);
        const hist = ((acc && acc.soloHistory) || []).concat({ t: Date.now(), score: Math.round(res.score * 100) }).slice(-30);
        Auth.update(user, { soloHistory: hist });
      }
    } else {
      let code;
      try {
        // Ce funcții ale telefonului au mers în acest test + amprenta dispozitivului.
        const touches = (data.taps && data.taps.touches) || [];
        const caps = (data.still.length >= 20 ? 1 : 0) | (data.hasGyro ? 2 : 0) | (orient ? 4 : 0)
          | (data.taps && data.taps.audio && data.taps.audio.length ? 8 : 0) | (touches.some((t) => t.area0 > 0) ? 16 : 0);
        code = await CC.makeCode(ctx.secret, ctx.nonce, res.score, { caps, dev: CC.deviceTag() });
      } catch {
        return fail('Nu am putut semna rezultatul', 'Browserul nu permite criptografia (WebCrypto) pe această pagină. Folosește HTTPS.');
      }
      $('#p-verdict-solo').hidden = true;
      $('#p-code').hidden = false;
      $('#p-code-note').hidden = false;
      $('#p-done-title').textContent = 'Introdu codul pe calculator';
      $('#p-code').textContent = code;
    }
    if (navigator.vibrate) navigator.vibrate([40, 60, 40]);

    const box = $('#p-features');
    box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'layer-head';
    head.innerHTML = '<span class="layer-title">Senzori și corp</span>';
    const sc = document.createElement('span');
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

  // ---------- Conectarea la cont: primul ecran ----------
  const needUser = ctx.acct || accUser || null; // contul cerut de codul QR (dacă există)
  let user = null;

  function enter(u) {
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
    line.append(who, sw);
    line.hidden = false;
    show('p-intro');
  }

  function gate() {
    const cur = Auth.current();
    if (cur && (!needUser || cur === needUser)) return enter(cur);
    if (needUser && !Auth.get(needUser)) {
      return fail('Contul nu e pe acest telefon', `Contul „${needUser}” nu există aici. Scanează codul QR de legare de pe calculator.`);
    }
    Auth.renderLogin($('#p-login-root'), {
      lockUser: needUser,
      allowCreate: !needUser,
      title: needUser ? `Conectează-te ca ${needUser}` : 'Conectează-te',
      subtitle: needUser
        ? (accUser === needUser ? 'Contul a venit de pe calculator. Introdu aceeași parolă ca acolo.' : 'Introdu parola contului.')
        : 'Alege un cont de pe acest telefon sau creează unul nou.',
      meta: (a) => {
        const n = (a.soloHistory || []).length;
        return a.imported ? 'adus de pe calculator' : n ? `${n} ${n === 1 ? 'test' : 'teste'} pe telefon` : 'cont creat pe telefon';
      },
      onLogin: enter,
    });
    show('p-login');
  }

  $('#p-start').addEventListener('click', start);
  $('#p-retry').addEventListener('click', start);
  gate();
})();
