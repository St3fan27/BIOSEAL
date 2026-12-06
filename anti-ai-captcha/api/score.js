'use strict';
/* ============================================================
   POST /api/score  { kind, data }  →  rezultatul analizei (scor, caracteristici, telemetrie, diagnostic)
   kind: 'breath' (aburire) | 'pupil' (ochi viu) | 'rhythm' (ritm) | 'history' (comparația cu istoricul contului)
   Algoritmii și pragurile stau în api/_lib/scoring.js și nu sunt livrate browserului.
   ============================================================ */
const { score, KINDS } = require('./_lib/scoring.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'doar POST' });
  try {
    let b = req.body;
    if (typeof b === 'string') b = JSON.parse(b);
    if (!b || !KINDS.includes(b.kind) || !b.data || typeof b.data !== 'object') return res.status(400).json({ error: 'cerere invalidă' });
    return res.status(200).json(score(b.kind, b.data));
  } catch (e) {
    return res.status(500).json({ error: 'scorul nu a putut fi calculat' });
  }
};
