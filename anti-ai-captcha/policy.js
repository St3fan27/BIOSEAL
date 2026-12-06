/* BIOSEAL — politica de atestare: câte teste cerem și cât de strict.
   Intrări:
   - cererea care a trimis utilizatorul aici (ce vrea să facă, deci cât de importantă e);
   - încrederea în cont (reputație, observație, telefon legat, istoric, inactivitate).
   Ieșire: un plan { required, maxAttempts, threshold, distinct, reasons, ... }.
   Regula de bază: cu cât operațiunea cere mai multă certitudine că persoana e titularul actual,
   cu atât cerem mai multe teste trecute, pe modalități diferite, și un prag mai sus;
   un cont de încredere, folosit recent de pe telefonul lui, primește o reducere.

   Legătura cu pagina care cere atestarea (când va fi gata):
     sessionStorage['bioseal-request'] = { purpose, label?, returnUrl?, startedAt }
   sau, fără sessionStorage, index.html?purpose=<purpose>.
   Pagina DB Vault (bank.html) trimite deja purpose în 'cc-bank-gate' = { startedAt, scenario, purpose, label }. Lista de mai jos dă importanța fiecărui purpose.
   Fără cerere, planul e „standard” și se comportă exact ca până acum (1 test, încă unul dacă nu suntem convinși). */
(function (root) {
  const LEVELS = {
    standard: { rank: 0, name: 'Standard',  base: 1, floor: 1, bump: 0 },
    low:      { rank: 1, name: 'Scăzută',   base: 1, floor: 1, bump: 0 },
    medium:   { rank: 2, name: 'Medie',     base: 1, floor: 1, bump: 0.02 },
    high:     { rank: 3, name: 'Ridicată',  base: 2, floor: 1, bump: 0.04 },
    critical: { rank: 4, name: 'Critică',   base: 3, floor: 2, bump: 0.07 },
  };
  const MAX_TESTS = 3;
  const MAX_THRESHOLD = 0.85;
  const RECENT_DAYS = 30;

  // Ce poate cere o pagină și cât de importantă e fiecare operațiune.
  const REQUESTS = {
    public_form:              { label: 'Formular public',                     level: 'low' },
    suspicious_login:         { label: 'Conectare după încercări suspecte',   level: 'medium' },
    account_recovery:         { label: 'Recuperarea contului',                level: 'high' },
    new_device:               { label: 'Legarea unui dispozitiv nou',         level: 'high' },
    kyc_onboarding:           { label: 'Deschidere de cont online (KYC)',     level: 'high' },
    high_value_transfer:      { label: 'Transfer mare către un beneficiar nou', level: 'critical' },
    ai_agent_human_oversight: { label: 'Aprobarea unui ordin pregătit de un agent AI', level: 'critical' },
  };
  // Scenariile actuale din demo-ul DB Vault (bank.html) → purpose.
  const BANK_SCENARIOS = { kyc: 'kyc_onboarding', transfer: 'high_value_transfer', agent: 'ai_agent_human_oversight' };

  function request(purpose, extra) {
    const def = REQUESTS[purpose];
    if (!def) return null;
    const out = { purpose, label: def.label, level: def.level };
    for (const [k, v] of Object.entries(extra || {})) if (v !== undefined && v !== null && v !== '') out[k] = v;
    return out;
  }

  // Cererea în așteptare: sessionStorage (pagina care a trimis aici), apoi ?purpose= din URL, apoi demo-ul bancar.
  function pendingRequest() {
    if (typeof sessionStorage === 'undefined') return null;
    try {
      const r = JSON.parse(sessionStorage.getItem('bioseal-request') || 'null');
      if (r && r.purpose) {
        const q = request(r.purpose, { label: r.label || undefined, returnUrl: r.returnUrl || null, startedAt: r.startedAt || 0, source: 'request' });
        if (q) return q;
      }
    } catch (e) { /* cerere invalidă: o ignorăm */ }
    try {
      const p = new URLSearchParams(location.search).get('purpose');
      const q = p && request(p, { source: 'url' });
      if (q) return q;
    } catch (e) { /* fără URL */ }
    try {
      const g = JSON.parse(sessionStorage.getItem('cc-bank-gate') || 'null');
      const purpose = g && (REQUESTS[g.purpose] ? g.purpose : BANK_SCENARIOS[g.scenario]);
      const q = purpose && request(purpose, { label: g.label || undefined, startedAt: g.startedAt || 0, source: 'bank-demo' });
      if (q) return q;
    } catch (e) { /* fără demo bancar */ }
    return null;
  }

  // Încrederea în cont, din profil. `now` = ceasul aplicației (ms).
  function trustOf(profile, now) {
    const p = profile || {};
    const hist = p.history || [];
    const humans = hist.filter((x) => x.tone === 'human');
    const lastHuman = humans.length ? humans[humans.length - 1].t : 0;
    return {
      rep: p.rep || 0,
      watch: p.watch || 0,
      phoneLinked: !!p.phone,
      humanSessions: humans.length,
      daysSinceHuman: lastHuman ? (now - lastHuman) / 86400e3 : Infinity,
    };
  }

  // Planul. `baseThreshold` = pragul de convingere al contului (din reputație / observație).
  function plan(trust, req, baseThreshold) {
    const level = (req && LEVELS[req.level]) ? req.level : 'standard';
    const L = LEVELS[level];
    const t = trust || {};
    const reasons = [];
    let n = L.base;
    reasons.push(req
      ? `Operațiunea „${req.label}” are importanță ${L.name.toLowerCase()}: pornim de la ${L.base} ${L.base === 1 ? 'test' : 'teste'}.`
      : 'Atestare standard: 1 test.');

    if (L.rank >= LEVELS.medium.rank) {
      if (t.watch > 0) { n += 1; reasons.push('Cont în observație după un verdict sintetic recent: +1 test.'); }
      if (!t.phoneLinked) { n += 1; reasons.push('Niciun telefon legat de cont: +1 test.'); }
      if (L.rank >= LEVELS.high.rank && t.humanSessions < 2) {
        n += 1; reasons.push('Istoric prea scurt pentru a compara cu titularul: +1 test.');
      } else if (t.daysSinceHuman > RECENT_DAYS) {
        n += 1; reasons.push(`Nicio atestare reușită în ultimele ${RECENT_DAYS} de zile: +1 test.`);
      }
      // Reducere pentru încredere: doar dacă nimic din cele de mai sus nu a ridicat cerința.
      const clean = t.watch === 0 && t.phoneLinked && t.daysSinceHuman <= RECENT_DAYS && t.humanSessions >= 2;
      if (clean && (t.rep >= 85 || (t.rep >= 60 && level !== 'critical'))) {
        n -= 1; reasons.push(`Cont de încredere (reputație ${Math.round(t.rep)}), folosit recent de pe telefonul legat: −1 test.`);
      }
    }

    const floor = L.floor, cap = MAX_TESTS;
    if (n < floor) { reasons.push(`Minimul pentru importanța ${L.name.toLowerCase()}: ${floor} ${floor === 1 ? 'test' : 'teste'}.`); n = floor; }
    if (n > cap) { reasons.push(`Plafon: ${cap} teste.`); n = cap; }

    const thrBase = baseThreshold != null ? baseThreshold : 0.65;
    const threshold = Math.min(MAX_THRESHOLD, Math.round((thrBase + L.bump) * 100) / 100);
    if (L.bump > 0) reasons.push(`Prag ridicat cu ${Math.round(L.bump * 100)} puncte pentru importanța operațiunii: ${Math.round(threshold * 100)}/100.`);

    return {
      level, levelName: L.name,
      purpose: req ? req.purpose : null,
      label: req ? req.label : null,
      required: n,                // câte teste trebuie trecute
      maxAttempts: n + 1,         // o singură încercare ratată e tolerată
      threshold,                  // scorul minim al fiecărui test trecut
      distinct: n > 1,            // testele trecute trebuie să fie pe modalități diferite (cât permite ciclul)
      reasons,
    };
  }

  // Un test „trecut”: scor peste prag și fără abatere suspectă față de istoricul titularului.
  function passed(attempt, p) {
    return !!attempt && attempt.score >= p.threshold && !(attempt.personal && attempt.personal.suspicious);
  }
  // Ce urmează după fiecare test: 'done' (cerința e îndeplinită), 'more' (mai trebuie un test) sau 'fail' (nu se mai poate).
  function progress(attempts, p) {
    const passes = attempts.filter((a) => passed(a, p)).length;
    if (passes >= p.required) return { next: 'done', passes };
    const left = p.maxAttempts - attempts.length;
    return { next: left >= p.required - passes ? 'more' : 'fail', passes };
  }

  root.BioPolicy = { LEVELS, REQUESTS, BANK_SCENARIOS, request, pendingRequest, trustOf, plan, passed, progress };
})(typeof window !== 'undefined' ? window : globalThis);
