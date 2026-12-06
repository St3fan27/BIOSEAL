'use strict';
/* ============================================================
   POST /api/account — conturile păstrate pe server (Vercel Blob privat: conturi/<user>.json).
   Contractul e descris în api/_lib/accounts.js.
   ============================================================ */
const crypto = require('node:crypto');
const { put, get } = require('@vercel/blob');
const { handle } = require('./_lib/accounts.js');

const path = (user) => `conturi/${user}.json`;
const store = {
  async read(user) {
    try {
      const r = await get(path(user), { access: 'private', useCache: false });
      if (!r || !r.stream) return null;
      return JSON.parse(await new Response(r.stream).text());
    } catch { return null; }
  },
  async write(user, rec) {
    await put(path(user), JSON.stringify(rec), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
  },
};

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'doar POST' });
  const secret = process.env.ACCOUNT_SECRET || process.env.DATASET_KEY;
  if (!secret) return res.status(500).json({ error: 'serverul nu are cheia conturilor' });
  try {
    let b = req.body;
    if (typeof b === 'string') b = JSON.parse(b);
    const adminKeyOk = () => {
      const want = process.env.DATASET_KEY || '';
      const got = String(req.headers['x-dataset-key'] || '');
      return !!want && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
    };
    const [status, out] = await handle(b, { store, secret, adminKeyOk });
    return res.status(status).json(out);
  } catch {
    return res.status(500).json({ error: 'eroare la cont' });
  }
};
