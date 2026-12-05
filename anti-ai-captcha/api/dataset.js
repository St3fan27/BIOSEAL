'use strict';
/* ============================================================
   Setul de date pentru calibrare, salvat automat pe server (Vercel Blob privat).
   POST { record }                 → salvează un test:  teste/AAAA-LL-ZZ/<id>.json
   POST { update, label, note }    → eticheta / nota:   etichete/<id>.json
   GET  (antet x-dataset-key)      → lista fișierelor; ?path=… → conținutul unuia.
   Citirea cere cheia DATASET_KEY (variabilă de mediu); scrierea e deschisă, dar validată.
   ============================================================ */
const crypto = require('node:crypto');
const { put, list, get } = require('@vercel/blob');

const MAX_BYTES = 4_000_000;
const LABELS = new Set(['om', 'robot', 'poza', 'deget', 'altceva']);
const safe = (s, n) => String(s == null ? '' : s).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, n);
const send = (res, status, obj) => { res.setHeader('Cache-Control', 'no-store'); res.status(status).json(obj); };

function keyOk(req) {
  const want = process.env.DATASET_KEY || '';
  const got = String(req.headers['x-dataset-key'] || '');
  if (!want || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'POST') {
      let b = req.body;
      if (typeof b === 'string') { if (b.length > MAX_BYTES) return send(res, 413, { error: 'prea mare' }); b = JSON.parse(b); }
      if (!b || typeof b !== 'object') return send(res, 400, { error: 'date lipsă' });

      if (b.update) {
        const id = safe(b.update, 60);
        if (!id) return send(res, 400, { error: 'id lipsă' });
        if (!LABELS.has(b.label)) return send(res, 400, { error: 'label required' });
        const label = b.label;
        await put(`etichete/${id}.json`, JSON.stringify({ id, label, note: String(b.note || '').slice(0, 300), at: new Date().toISOString() }),
          { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
        return send(res, 200, { ok: true });
      }

      const rec = b.record;
      if (!rec || typeof rec !== 'object' || !/^[a-z]{2,12}$/.test(rec.test || '')) return send(res, 400, { error: 'test invalid' });
      if (!LABELS.has(rec.label)) return send(res, 400, { error: 'label required' });
      const cleanNote = typeof rec.note === 'string' ? rec.note.slice(0, 300) : '';
      const body = JSON.stringify({ ...rec, label: rec.label, note: cleanNote, primitPeServer: new Date().toISOString() });
      if (body.length > MAX_BYTES) return send(res, 413, { error: 'prea mare' });
      const id = `${Date.now().toString(36)}-${rec.test}-${safe(rec.id, 24) || crypto.randomBytes(4).toString('hex')}`;
      await put(`teste/${new Date().toISOString().slice(0, 10)}/${id}.json`, body,
        { access: 'private', contentType: 'application/json', addRandomSuffix: false });
      await put(`etichete/${id}.json`, JSON.stringify({ id, label: rec.label, note: cleanNote, at: new Date().toISOString() }),
        { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
      return send(res, 200, { ok: true, id });
    }

    if (req.method === 'GET') {
      if (!keyOk(req)) return send(res, 401, { error: 'acces interzis' });
      const p = req.query && req.query.path;
      if (p) {
        const r = await get(String(p), { access: 'private' });
        if (!r || !r.stream) return send(res, 404, { error: 'nu există' });
        res.setHeader('Content-Type', 'application/json');
        return res.status(200).send(await new Response(r.stream).text());
      }
      const out = [];
      let cursor;
      do {
        const page = await list({ cursor, limit: 1000 });
        for (const x of page.blobs) out.push({ path: x.pathname, size: x.size, at: x.uploadedAt });
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return send(res, 200, { n: out.length, blobs: out });
    }

    res.setHeader('Allow', 'GET, POST');
    return send(res, 405, { error: 'metodă nepermisă' });
  } catch (e) {
    return send(res, 500, { error: 'eroare la salvare' });
  }
};
