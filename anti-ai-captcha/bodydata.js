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

  const ZONES = [
    {
      id: 'hand', name: 'Palmă / antebraț', short: 'Palmă', tests: ['newton', 'tap', 'tremor', 'draw'],
      testName: 'Testul tactil (atingere + recul)',
      empty: 'Încă nu ai făcut testul tactil. Când îl faci pe telefon, aici apare reculul fizic al fiecărei atingeri.',
      metrics: [
        { k: 'joltPct', label: 'Atingeri cu recul fizic', unit: '%', d: 0 },
        { k: 'joltMs', label: 'Latența șocului', unit: ' ms', d: 0 },
        { k: 'tremorHz', label: 'Frecvența tremurului', unit: ' Hz', d: 1 },
        { k: 'contact', label: 'Variația suprafeței de contact', unit: '%', d: 0 },
      ],
    },
    {
      id: 'mouth', name: 'Gură / respirație', short: 'Gură', tests: ['breath'],
      testName: 'Testul aburirii (condens termodinamic)',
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
      res.push(mk('newton', i, mixed ? 0.82 : s(0.74 + 0.2 * j, 0.1 + 0.1 * j), null, []));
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
    res.push(mk('newton', 7, mixed ? 0.84 : s(0.88, 0.12), s({ joltPct: 100, joltMs: 34, tremorHz: 9.4, contact: 38 }, { joltPct: 0, joltMs: 0, tremorHz: 0, contact: 0 }), [
      F('Atingeri cu recul fizic', s('5 / 5', '0 / 5'), s(1, 0), s('Fiecare atingere a mișcat telefonul.', 'Atingeri fără niciun șoc (injectate).')),
      F('Latența șocului', s('34 ms', '—'), s(0.95, 0.1), s('Șocul vine imediat după touch.', 'Niciun șoc.')),
      F('Frecvența tremurului', s('9,4 Hz', '0 Hz'), s(1, 0), s('Tremur fiziologic (8–12 Hz).', 'Senzor perfect nemișcat.')),
      F('Suprafața de contact', s('variază 38%', 'fixă'), s(0.9, 0.2), s('Degetul se turtește la apăsare.', 'Arie constantă, tipic software.')),
    ]));
    const rep = mixed ? 48 : good ? 96 : 4;
    return { user: 'demo', profile: { rep, history: [] }, bodyResults: res };
  }

  root.BodyData = { ZONES, zoneOfTest, collect, demoAccount, toneOf, testIdFromName };
})(typeof window !== 'undefined' ? window : globalThis);
