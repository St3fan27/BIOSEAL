'use strict';

/* ============================================================
   Datele pentru manechinul 3D: ce zonă a corpului e acoperită de ce test.
   - palmă / antebraț ← testul tactil (atingere + recul)
   - gură             ← testul aburirii
   - ochi             ← testul „Ochi viu” (iris / reflex pupilar)
   Sursele: profilul contului de pe laptop (istoric, testStats, zoneLast)
   și rezultatele de pe telefon (bodyResults). Totul rămâne local.
   ============================================================ */
(function (root) {
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

  // Culoarea ochiului din telemetria „Ochi viu” (codul semnat de telefon are doar nuanța și saturația).
  function eyeFromTel(tel) {
    if (!tel || (tel.irisHue == null && !tel.eyeName)) return null;
    const sat = tel.irisSat != null ? tel.irisSat / 100 : 0.2;
    const lum = tel.irisLum != null ? tel.irisLum / 100 : 0.42;
    const hue = tel.irisHue ?? 30;
    const name = tel.eyeName || (root.CC && root.CC.eyeColorName ? root.CC.eyeColorName(hue, sat, lum) : 'căprui');
    const e = { hue, sat, lum, name };
    if (tel.irisR != null) Object.assign(e, { r: tel.irisR, g: tel.irisG, b: tel.irisB });
    return e;
  }

  const ZONES = [
    {
      id: 'hand', name: 'Palmă / antebraț', short: 'Palmă', tests: ['rhythm', 'newton', 'tap', 'tremor', 'draw'],
      testName: 'Testul tactil cu ritm',
      startLabel: 'Fă testul cu ritm',
      empty: 'Încă nu ai făcut testul cu ritm. Când îl faci pe telefon, aici apare cum ai greșit ritmul și șocul fizic al fiecărei atingeri.',
      metrics: [
        { k: 'pullPct', label: 'Simplificarea ritmului', unit: '%', d: 0 },
        { k: 'alpha', label: 'Corecția după perturbare (α)', unit: '', d: 2 },
        { k: 'joltPct', label: 'Atingeri cu șoc fizic', unit: '%', d: 0 },
        { k: 'asyncSdMs', label: 'Variabilitatea sincronizării', unit: ' ms', d: 0 },
      ],
    },
    {
      id: 'mouth', name: 'Gură / respirație', short: 'Gură', tests: ['breath'],
      testName: 'Testul aburirii (condens termodinamic)',
      startLabel: 'Fă testul aburirii',
      empty: 'Încă nu ai făcut testul aburirii. După el, aici vezi respirația ta ca hologramă.',
      metrics: [
        { k: 'exhaleS', label: 'Durata expirației', unit: ' s', d: 1 },
        { k: 'tauS', label: 'Constanta de evaporare τ', unit: ' s', d: 1 },
        { k: 'dropPct', label: 'Scăderea clarității (abur)', unit: '%', d: 0 },
        { k: 'brightPct', label: 'Luminozitatea în abur', unit: '%', d: 0 },
      ],
    },
    {
      id: 'eyes', name: 'Ochi / iris', short: 'Ochi', tests: ['iris'],
      testName: 'Ochi viu (reflex pupilar la lumină)',
      startLabel: 'Fă testul „Ochi viu”',
      empty: 'Încă nu ai făcut testul „Ochi viu”. După el, aici vezi cum a reacționat pupila ta la lumină.',
      metrics: [
        { k: 'constrictPct', label: 'Contracția pupilei', unit: '%', d: 0 },
        { k: 'latencyMs', label: 'Latența reflexului', unit: ' ms', d: 0 },
        { k: 'dilatePct', label: 'Dilatarea la întuneric', unit: '%', d: 0 },
      ],
    },
  ];
  const zoneOfTest = (testId) => ZONES.find((z) => z.tests.includes(testId)) || null;
  const toneOf = (s) => (s >= 0.65 ? 'human' : s >= 0.4 ? 'unsure' : 'bot');

  // Laptop: numele testului din raport → id (rapoartele vechi nu aveau id).
  function testIdFromName(name) {
    if (!name) return null;
    const t = (root.CC && root.CC.TESTS || []).find((x) => x.name === name);
    if (t) return t.id;
    if (/ochi|pupil/i.test(name)) return 'iris';
    if (/abur/i.test(name)) return 'breath';
    if (/ritm/i.test(name)) return 'rhythm';
    if (/newton|tactil|atinge/i.test(name)) return 'newton';
    return null;
  }

  /**
   * acc = contul din Auth (cu .profile de pe laptop și/sau .bodyResults de pe telefon).
   * Întoarce { user, rep, tier, trust, zones: { id: {...} }, tests, demo }.
   */
  function collect(acc, opts = {}) {
    const p = (acc && acc.profile) || null;
    const phone = (acc && acc.bodyResults) || [];
    const events = [];   // { t, test, score (0..1), source }
    const lasts = {};    // testId → ultimul rezultat detaliat { t, score, tone, features, tel, source }

    if (p) {
      for (const e of p.history || []) {
        if (!e.test) continue;
        events.push({ t: e.t, test: e.test, score: (e.score || 0) / 100, source: 'laptop' });
      }
      for (const [tid, r] of Object.entries(p.zoneLast || {})) lasts[tid] = r;
      const lr = p.lastReport;
      if (lr) {
        const tid = testIdFromName(lr.testName);
        if (tid && !lasts[tid]) {
          const rd = (lr.rounds || [])[lr.rounds.length - 1] || {};
          lasts[tid] = { t: lr.at, score: lr.score, tone: lr.tone, features: rd.features || [], tel: rd.tel || lr.chartTel || null, source: lr.source };
        }
      }
      // Telemetria salvată pe cont completează rezultatele mai vechi fără detalii.
      for (const [tid, list] of Object.entries(p.testStats || {})) {
        const snap = list[list.length - 1];
        if (snap && lasts[tid] && !lasts[tid].tel) lasts[tid].tel = snap;
      }
    }
    for (const r of phone) {
      events.push({ t: r.t, test: r.test, score: r.score, source: 'telefon' });
      if (!lasts[r.test] || lasts[r.test].t <= r.t) lasts[r.test] = r;
    }
    events.sort((a, b) => a.t - b.t);

    const zones = {};
    for (const z of ZONES) {
      const ev = events.filter((e) => z.tests.includes(e.test));
      const lastTid = z.tests.map((tid) => lasts[tid]).filter(Boolean).sort((a, b) => b.t - a.t)[0] || null;
      if (!ev.length && !lastTid) { zones[z.id] = { ...z, has: false, n: 0, score: null, history: [], last: null }; continue; }
      const recent = ev.slice(-5).map((e) => e.score);
      const last = lastTid || { t: ev[ev.length - 1].t, score: ev[ev.length - 1].score, features: [], tel: null, source: ev[ev.length - 1].source };
      // Scorul zonei: ultimele 5 teste, cel mai recent contează dublu.
      const score = recent.length ? clamp01((avg(recent) * recent.length + last.score) / (recent.length + 1)) : last.score;
      zones[z.id] = {
        ...z, has: true, n: Math.max(ev.length, 1), score,
        history: ev.slice(-16).map((e) => ({ t: e.t, score: e.score, source: e.source })),
        last: { ...last, tone: last.tone || toneOf(last.score) },
      };
    }

    // Culoarea ochilor măsurată la „Ochi viu”; câștigă cel mai recent test. Surse: profilul de pe laptop
    // (eyeColor, telemetria din testStats), rezultatele de pe telefon (eye complet sau doar telemetria din
    // codul semnat). Fără niciun test, eyeColor lipsește și animația rămâne cea implicită.
    const eyeCands = [];
    if (p && p.eyeColor) eyeCands.push(p.eyeColor);
    const irisStats = (p && p.testStats && p.testStats.iris) || [];
    if (irisStats.length) { const s = irisStats[irisStats.length - 1]; const e = eyeFromTel(s); if (e) eyeCands.push({ ...e, t: s.t }); }
    for (const r of phone) {
      if (r.test !== 'iris' && !(r.eye && r.eye.name)) continue;
      const e = r.eye && r.eye.name ? r.eye : eyeFromTel(r.tel);
      if (e) eyeCands.push({ ...e, t: r.t });
    }
    eyeCands.sort((a, b) => (b.t || 0) - (a.t || 0));
    if (eyeCands[0]) zones.eyes.eyeColor = eyeCands[0];

    const rep = p ? p.rep || 0 : Math.min(100, avg(phone.slice(-10).map((r) => r.score)) * phone.length * 8);
    const tested = ZONES.map((z) => zones[z.id]).filter((z) => z.has);
    // Încrederea: 60% scorurile pe zone, 40% reputația. Fără niciun test: manechin neutru (0,5).
    let trust = 0.5;
    if (tested.length) trust = 0.6 * avg(tested.map((z) => z.score)) + 0.4 * (rep / 100);
    else if (p && (p.history || []).length) trust = 0.25 + 0.5 * (rep / 100);
    if (opts.trust != null) trust = opts.trust;
    return { user: (acc && acc.user) || opts.user || '', rep, trust: clamp01(trust), zones, demo: !!opts.demo };
  }

  // ---------- Date demo (marcate clar în interfață) ----------
  function demoAccount(kind) {
    const now = Date.now();
    const good = kind !== 'cyborg';
    const mixed = kind === 'mixed';
    const s = (h, b) => (good ? h : b);
    const mk = (test, i, score, tel, features) => ({ t: now - (8 - i) * 86400e3, test, score, tel, features, source: 'Demo', tone: toneOf(score) });
    const F = (name, value, score, note) => ({ name, value, score, note });
    const res = [];
    for (let i = 0; i < 6; i++) {
      const j = (Math.sin(i * 7.3) + 1) / 2;
      res.push(mk('breath', i, s(0.78 + 0.15 * j, 0.18 + 0.12 * j), null, []));
      res.push(mk('iris', i, mixed ? 0.3 + 0.1 * j : s(0.8 + 0.12 * j, 0.15 + 0.1 * j), null, []));
      res.push(mk('rhythm', i, mixed ? 0.82 : s(0.74 + 0.2 * j, 0.1 + 0.1 * j), null, []));
    }
    res.push(mk('breath', 7, s(0.91, 0.22), s({ exhaleS: 2.8, tauS: 1.9, dropPct: 46, brightPct: 112 }, { exhaleS: 0, tauS: 0, dropPct: 4, brightPct: 98 }), [
      F('Scăderea clarității', s('−46%', '−4%'), s(1, 0.1), s('Lentila s-a aburit vizibil.', 'Imaginea nu s-a aburit.')),
      F('Durata expirației', s('2,8 s', 'nedetectată'), s(1, 0.2), s('Expirație continuă, peste minim.', 'Nicio expirație detectată.')),
      F('Curba de revenire', s('τ ≈ 1,9 s', 'lipsă'), s(0.95, 0.1), s('Evaporare treptată, exponențială.', 'Revenire bruscă (ecran / video).')),
      F('Luminozitatea în abur', s('112%', '98%'), s(0.9, 0.3), s('Aburul împrăștie lumina (crește).', 'Fără împrăștiere.')),
    ]));
    res.push(mk('iris', 7, mixed ? 0.34 : s(0.9, 0.16), mixed || !good ? { constrictPct: 3, latencyMs: 0, dilatePct: 2 } : { constrictPct: 31, latencyMs: 280, dilatePct: 22 }, [
      F('Contracția pupilei', mixed || !good ? '3%' : '31%', mixed || !good ? 0.1 : 1, mixed || !good ? 'Pupila urmează doar luminozitatea (poză).' : 'Pupila se strânge după flash.'),
      F('Latența reflexului', mixed || !good ? '—' : '280 ms', mixed || !good ? 0.1 : 1, mixed || !good ? 'Fără reflex.' : 'Latență fiziologică (200–450 ms).'),
      F('Dilatarea la întuneric', mixed || !good ? '2%' : '22%', mixed || !good ? 0.15 : 0.95, mixed || !good ? 'Nicio revenire.' : 'Pupila se lărgește la loc.'),
    ]));
    res.push(mk('rhythm', 7, mixed ? 0.84 : s(0.88, 0.12), s({ pullPct: 38, alpha: 0.52, joltPct: 92, asyncSdMs: 21 }, { pullPct: 0, alpha: null, joltPct: 0, asyncSdMs: 0 }), [
      F('Simplificarea ritmului', s('38% · 83% intervale', '0% · 0% intervale'), s(0.95, 0.1), s('Ai reprodus ritmul „mai muzical” decât era.', 'Proporții reproduse exact ca în stimul.')),
      F('Corecția după perturbare (α)', s('0,52', 'instantă'), s(1, 0.05), s('Ai corectat treptat, pe câteva bătăi.', 'Corecție instantă, ca un bot.')),
      F('Șoc fizic la atingere', s('11 / 12', '0 / 12'), s(1, 0), s('Fiecare atingere a mișcat puțin telefonul.', 'Atingeri fără niciun șoc fizic (injectate).')),
      F('Variabilitatea sincronizării', s('±21 ms', '±0 ms'), s(1, 0.05), s('Variație naturală de la o bătaie la alta.', 'Atingeri perfect egale cu bătaia.')),
    ]));
    const rep = mixed ? 48 : good ? 96 : 4;
    const eyeColor = good ? { r: 92, g: 118, b: 78, hue: 98, sat: 0.22, lum: 0.4, name: 'verde', t: now } : null;
    return { user: 'demo', profile: { rep, history: [], eyeColor }, bodyResults: res };
  }

  root.BodyData = { ZONES, zoneOfTest, collect, demoAccount, toneOf, testIdFromName, eyeFromTel };
})(typeof window !== 'undefined' ? window : globalThis);
