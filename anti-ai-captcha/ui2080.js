'use strict';

/* ============================================================
   UI 2080: efectele vizuale comune (index, telefon, profil, admin).
   Doar prezentare. Nu atinge analiza, pragurile sau senzorii
   în timpul testelor: totul se oprește când <body> are clasa
   „measuring” (regula 0 din TAVI-UI.md).
   ============================================================ */
(function (root) {
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const measuring = () => document.body.classList.contains('measuring');

  // ---------- Tranziții între ecrane ----------
  function transition(update) {
    if (!document.startViewTransition || reduceMotion() || measuring()) { update(); return; }
    try { document.startViewTransition(update); } catch { update(); }
  }

  // ---------- Măsurare în curs: oprește tot ce e decorativ ----------
  function setMeasuring(on) { document.body.classList.toggle('measuring', !!on); }

  // ---------- Text care se „decodează” (o singură dată) ----------
  function decodeText(el, finalText, ms = 550) {
    if (!el) return;
    finalText = finalText ?? el.textContent;
    if (reduceMotion()) { el.textContent = finalText; return; }
    const glyph = '01█▓▒░/\\<>_#';
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      const lock = Math.floor(p * finalText.length);
      let out = '';
      for (let i = 0; i < finalText.length; i++) {
        const ch = finalText[i];
        out += ch === ' ' || i < lock ? ch : glyph[(Math.random() * glyph.length) | 0];
      }
      el.textContent = out;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- Câmpul de cod: 3 grupuri × 4 căsuțe ----------
  // Inputul original rămâne în DOM (app.js îl citește și îl golește); căsuțele doar îl oglindesc.
  function upgradeCodeInput(input) {
    if (!input || input.dataset.upgraded) return;
    input.dataset.upgraded = '1';
    input.classList.add('code-sr');
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    const wrap = document.createElement('div');
    wrap.className = 'code-boxes';
    const cells = [];
    for (let g = 0; g < 3; g++) {
      if (g > 0) wrap.append(Object.assign(document.createElement('span'), { className: 'code-dash', textContent: '-' }));
      const grp = document.createElement('div');
      grp.className = 'code-grp';
      for (let i = 0; i < 4; i++) {
        const c = document.createElement('input');
        c.className = 'code-cell';
        c.placeholder = ' ';
        c.maxLength = 1;
        c.autocomplete = 'off';
        c.spellcheck = false;
        c.setAttribute('autocapitalize', 'characters');
        c.setAttribute('inputmode', 'text');
        c.setAttribute('aria-label', `Caracterul ${g * 4 + i + 1} din cod`);
        cells.push(c);
        grp.append(c);
      }
      wrap.append(grp);
    }
    input.after(wrap);

    // Când JS-ul aplicației scrie direct input.value (ex. golire), actualizăm și căsuțele.
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    let syncing = false;
    const paint = (v) => {
      const raw = String(v || '').replace(/[^a-z0-9]/gi, '').toUpperCase();
      cells.forEach((c, j) => { c.value = raw[j] || ''; });
      wrap.classList.remove('ok', 'bad');
    };
    Object.defineProperty(input, 'value', {
      configurable: true,
      get() { return desc.get.call(this); },
      set(v) { desc.set.call(this, v); if (!syncing) paint(v); },
    });
    const sync = () => {
      const raw = cells.map((c) => c.value.toUpperCase()).join('');
      syncing = true;
      input.value = raw.replace(/(.{4})(?=.)/g, '$1-');
      syncing = false;
      wrap.classList.remove('ok', 'bad');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const fill = (txt, from = 0) => {
      for (let j = 0; j < txt.length && from + j < cells.length; j++) cells[from + j].value = txt[j];
      sync();
      cells[Math.min(from + txt.length, cells.length - 1)].focus();
    };
    cells.forEach((c, idx) => {
      c.addEventListener('input', () => {
        const txt = c.value.replace(/[^a-z0-9]/gi, '').toUpperCase();
        if (txt.length > 1) { c.value = ''; fill(txt, idx); return; } // autocompletare / lipire pe telefon
        c.value = txt;
        sync();
        if (txt && cells[idx + 1]) cells[idx + 1].focus();
      });
      c.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !c.value && cells[idx - 1]) { cells[idx - 1].focus(); cells[idx - 1].value = ''; sync(); e.preventDefault(); }
        else if (e.key === 'ArrowLeft' && cells[idx - 1]) cells[idx - 1].focus();
        else if (e.key === 'ArrowRight' && cells[idx + 1]) cells[idx + 1].focus();
        else if (e.key === 'Enter') input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      c.addEventListener('focus', () => c.select());
      c.addEventListener('paste', (e) => {
        const txt = ((e.clipboardData && e.clipboardData.getData('text')) || '').replace(/[^a-z0-9]/gi, '').toUpperCase();
        if (!txt) return;
        e.preventDefault();
        cells.forEach((cell) => { cell.value = ''; });
        fill(txt.slice(0, 12), 0);
      });
    });

    // Validare vizuală: se ia după mesajul pe care aplicația îl scrie lângă câmp.
    const scope = input.closest('.link-side, .breath-card, section, .home') || input.parentElement;
    const msg = scope && scope.querySelector('.msg');
    if (msg) {
      new MutationObserver(() => {
        const bad = /\bbad\b/.test(msg.className) && msg.textContent.trim();
        const ok = /\bok\b/.test(msg.className) && msg.textContent.trim();
        wrap.classList.remove('bad', 'ok');
        if (bad) { void wrap.offsetWidth; wrap.classList.add('bad'); }
        else if (ok) wrap.classList.add('ok');
      }).observe(msg, { attributes: true, childList: true, characterData: true, subtree: true });
    }
  }

  // ---------- Hook-ul „Nu sunt un robot → RESPINS” ----------
  function initDeadCaptcha() {
    const dc = document.getElementById('dead-captcha');
    if (!dc) return;
    let done = false;
    const trip = () => {
      if (done) return;
      done = true;
      if (reduceMotion()) { dc.classList.add('tripped'); return; }
      dc.classList.add('tripping');
      setTimeout(() => dc.classList.add('tripped'), 420);
    };
    dc.addEventListener('click', trip);
    setTimeout(trip, 1100);
    decodeText(document.getElementById('hero-sub'), null, 700);
  }

  // ---------- Semnătura sonoră: DOAR la verdict, după ce senzorii sunt închiși ----------
  const muted = () => localStorage.getItem('cc_mute') === '1';
  function playVerdictChime(tone) {
    if (muted() || measuring()) return;
    const Ctx = root.AudioContext || root.webkitAudioContext;
    if (!Ctx) return;
    try {
      const ctx = new Ctx();
      const freqs = tone === 'human' ? [523.25, 659.25, 783.99] : tone === 'unsure' ? [440, 415.3] : [220, 146.83];
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = tone === 'bot' ? 'sawtooth' : 'sine';
        osc.frequency.value = f;
        const t0 = ctx.currentTime + i * 0.09;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(tone === 'bot' ? 0.025 : 0.05, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
        osc.connect(g).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.34);
      });
      setTimeout(() => ctx.close && ctx.close(), 900);
    } catch { /* fără sunet */ }
  }
  function initSoundChip() {
    const chip = document.getElementById('sound-chip');
    if (!chip) return;
    const paint = () => { chip.textContent = muted() ? 'Sonor: OFF' : 'Sonor: ON'; chip.setAttribute('aria-pressed', String(!muted())); };
    chip.addEventListener('click', () => { localStorage.setItem('cc_mute', muted() ? '0' : '1'); paint(); });
    paint();
  }

  // ---------- Pre-flight: CAMERĂ · MICROFON · LUMINĂ ----------
  // Doar starea permisiunilor (fără să pornim camera): verde = permis, chihlimbar = va cere, roșu = blocat.
  async function refreshSensorPills(stripEl, opts = {}) {
    const strip = stripEl || document.getElementById('sensor-ready');
    if (!strip) return;
    const set = (key, cls, txt) => {
      const el = strip.querySelector(`[data-s="${key}"]`);
      if (!el) return;
      el.className = 'r-pill ' + (cls || '');
      const b = el.querySelector('b');
      if (b) b.textContent = txt;
    };
    const perm = async (name) => {
      try { return (await navigator.permissions.query({ name })).state; } catch { return 'unknown'; }
    };
    const map = { granted: ['ok', 'PERMIS'], prompt: ['warn', 'VA CERE'], denied: ['bad', 'BLOCAT'], unknown: ['', 'LA START'] };
    const hasMedia = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    const cam = hasMedia ? await perm('camera') : 'denied';
    const mic = hasMedia ? await perm('microphone') : 'denied';
    set('cam', ...map[cam] || map.unknown);
    if (opts.noMic) set('mic', 'ok', 'NU E NEVOIE');
    else set('mic', ...map[mic] || map.unknown);
    // Lumina: ora locală ca indiciu (seara → aprinde lumina în cameră)
    const hr = new Date().getHours();
    if (hr >= 20 || hr < 7) set('lux', 'warn', 'APRINDE LUMINA');
    else set('lux', 'ok', 'ZI');
    if (!root.isSecureContext) set('cam', 'bad', 'NECESITĂ HTTPS');
  }

  // ---------- Overlay de scanare peste camera live ----------
  // stage: cal | wait | blow | evap; progress 0..100; telemetrie în două rânduri.
  function setScan(frameEl, { stage, progress, top, bottom } = {}) {
    if (!frameEl) return;
    if (stage) frameEl.dataset.stage = stage;
    if (progress != null) frameEl.style.setProperty('--progress', String(Math.max(0, Math.min(100, progress)).toFixed(1)));
    const t = frameEl.querySelector('.scan-tel.t'), b = frameEl.querySelector('.scan-tel.b');
    if (t && top != null) t.textContent = top;
    if (b && bottom != null) b.textContent = bottom;
  }

  // Progresul pe faze, calculat din starea reală a capturii (nu e animație falsă):
  // calibrare 0–20 · așteptare 20–25 · suflu 25–60 (expirația măsurată) · evaporare 60–100 (claritatea revine).
  function scanTracker(frameEl, bannerEl) {
    let calDur = 0, srMin = 1;
    return (st) => {
      if (!st) return;
      const pct = (x) => `${Math.round(x * 100)}%`;
      let progress = null, top = null, bottom = null;
      if (st.stage === 'cal') {
        calDur = Math.max(calDur, st.leftMs || 0);
        progress = calDur ? 20 * (1 - (st.leftMs || 0) / calDur) : 0;
        top = 'CALIBRARE';
        bottom = `${((st.leftMs || 0) / 1000).toFixed(1)} s`;
      } else if (st.stage === 'wait') {
        progress = 22; top = 'AȘTEPT SEMNAL';
      } else if (st.stage === 'flash' || st.stage === 'dark') {
        progress = st.stage === 'flash' ? 50 : 80; top = st.stage === 'flash' ? 'FLASH' : 'ÎNTUNERIC';
        if (st.pRatio != null) bottom = `PUPILĂ ${pct(st.pRatio)}`;
      } else if (st.stage === 'blow') {
        const ex = (st.exhaleMs || 0) / 1000, mn = (st.minMs || 2000) / 1000;
        progress = 25 + 35 * Math.min(1, ex / mn);
        top = st.active ? 'EXPIRAȚIE ●' : 'SUFLĂ';
        bottom = `${ex.toFixed(1)} / ${mn.toFixed(1)} s`;
      } else if (st.stage === 'evap') {
        const sr = st.sRatio ?? 1;
        srMin = Math.min(srMin, sr);
        const k = srMin < 0.88 ? Math.max(0, Math.min(1, (sr - srMin) / (0.9 - srMin))) : 0.5;
        progress = 60 + 40 * k;
        top = 'EVAPORARE';
      }
      if (st.stage !== 'blow' && st.sRatio != null) bottom = `CLARITATE ${(st.sRatio).toFixed(2)}`;
      setScan(frameEl, { stage: st.stage, progress, top, bottom });
      if (bannerEl) {
        bannerEl.classList.toggle('is-exhale', st.stage === 'blow');
        bannerEl.style.setProperty('--mic', st.stage === 'blow' ? (st.active ? '1' : '0.15') : '0');
      }
    };
  }

  // ---------- Hash scurt (afișare pe certificat) ----------
  async function shortHash(text) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).slice(0, 10).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase().replace(/(.{4})(?=.)/g, '$1·');
    } catch { return text.slice(0, 16).toUpperCase(); }
  }

  // Culoarea irisului ca CSS (aceeași logică ca irisColor() din body3d.js)
  function irisCss(eye) {
    if (!eye) return null;
    const gray = /gri|negru|închis/.test(eye.name || '') && (eye.sat || 0) < 0.12;
    const h = (eye.hue ?? 30) % 360;
    const s = gray ? 6 : Math.round(Math.min(0.72, Math.max(0.28, (eye.sat || 0.2) * 2.2)) * 100);
    const l = Math.round(Math.min(0.5, Math.max(0.2, (eye.lum || 0.4) * 0.72)) * 100);
    return `hsl(${h} ${s}% ${l}%)`;
  }

  // Înainte de test: „Ai citit instrucțiunile?” cu două opțiuni. Promisiunea se rezolvă cu true (continuă)
  // sau false (recitește: închidem fereastra și ducem utilizatorul la instrucțiuni, evidențiate).
  // guide: elementul cu instrucțiunile (sau un selector).
  function confirmInstructions(guide, testName) {
    const el = typeof guide === 'string' ? document.querySelector(guide) : guide;
    document.querySelectorAll('.ci-overlay').forEach((o) => o.remove());
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const ov = document.createElement('div');
      ov.className = 'ci-overlay';
      ov.innerHTML = `
        <div class="ci-box" role="alertdialog" aria-modal="true" aria-labelledby="ci-title" aria-describedby="ci-text">
          <div class="ci-icon" aria-hidden="true">!</div>
          <h3 id="ci-title">Ai citit instrucțiunile?</h3>
          <p id="ci-text">Testul${testName ? ' <b></b>' : ''} pornește imediat și durează doar câteva secunde. Dacă nu știi exact ce ai de făcut, rezultatul poate ieși greșit și va trebui să-l repeți.</p>
          <div class="ci-actions">
            <button type="button" class="ghost" data-act="reread">Recitesc instrucțiunile</button>
            <button type="button" class="primary" data-act="go">Am citit, continuă</button>
          </div>
        </div>`;
      if (testName) ov.querySelector('#ci-text b').textContent = `„${testName}”`;
      const done = (ok) => {
        document.removeEventListener('keydown', onKey, true);
        ov.remove();
        if (ok) { resolve(true); return; }
        resolve(false);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.remove('ci-flash'); void el.offsetWidth; el.classList.add('ci-flash');
          setTimeout(() => el.classList.remove('ci-flash'), 2600);
        } else if (prevFocus && prevFocus.focus) prevFocus.focus();
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
        else if (e.key === 'Tab') { // focusul rămâne în fereastră
          const bs = [...ov.querySelectorAll('button')];
          const i = bs.indexOf(document.activeElement);
          e.preventDefault(); bs[(i + (e.shiftKey ? bs.length - 1 : 1)) % bs.length].focus();
        }
      };
      ov.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]');
        if (act) done(act.dataset.act === 'go');
        else if (e.target === ov) done(false);
      });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(ov);
      ov.querySelector('[data-act="go"]').focus();
    });
  }

  function init() {
    document.querySelectorAll('input.code-input').forEach(upgradeCodeInput);
    initDeadCaptcha();
    initSoundChip();
    refreshSensorPills();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  root.UI2080 = { transition, setMeasuring, decodeText, upgradeCodeInput, playVerdictChime, refreshSensorPills, setScan, scanTracker, shortHash, irisCss, confirmInstructions };
})(window);
