// Creează (sau resetează) un cont păstrat pe server, cu rol de admin și reputație de pornire.
// Rulare:
//   node tools/creeaza-cont-server.mjs demo 123456 --rep 95            → pe Vercel (cheia DATASET_KEY din .env.local)
//   node tools/creeaza-cont-server.mjs demo 123456 --rep 95 --local    → pentru serverul local (date-calibrare/local/conturi/)
// Contul trebuie să fie și în SERVER_ACCOUNTS din anti-ai-captcha/auth.js.
// Istoricul pornește gol: se adună din testele reale făcute cu contul (nu inventăm atestări).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name, def) => { const i = args.indexOf(name); return i < 0 ? def : args[i + 1]; };
const [user, pw] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--rep');
const rep = Math.max(0, Math.min(100, Number(flag('--rep', 95))));
const local = args.includes('--local');
if (!user || !pw) { console.error('Folosire: node tools/creeaza-cont-server.mjs <cont> <parolă> [--rep 95] [--local]'); process.exit(1); }

const now = Date.now();
const data = {
  created: now,
  profile: { v: 1, id: user, created: now, rep, history: [], lastActivity: now, decayWeeks: 0, timeOffset: 0, watch: 0, phone: null, testCursor: 0, lastReport: null },
};
const body = { action: 'create', user, pw, admin: true, data };

if (local) {
  const { handle } = createRequire(import.meta.url)(path.join(ROOT, 'anti-ai-captcha', 'api', '_lib', 'accounts.js'));
  const dir = path.join(ROOT, 'date-calibrare', 'local', 'conturi');
  const store = {
    read: async (u) => { try { return JSON.parse(fs.readFileSync(path.join(dir, u + '.json'), 'utf8')); } catch { return null; } },
    write: async (u, rec) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, u + '.json'), JSON.stringify(rec)); },
  };
  const [st, out] = await handle(body, { store, secret: 'local', adminKeyOk: () => true });
  console.log(st, out, '→', dir);
} else {
  const env = fs.existsSync(path.join(ROOT, '.env.local')) ? fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8') : '';
  const KEY = process.env.DATASET_KEY || (env.match(/^DATASET_KEY="?([^"\r\n]+)"?/m) || [])[1];
  const URL = process.env.ACCOUNT_URL || 'https://db-captcha.vercel.app/api/account';
  if (!KEY) { console.error('Lipsește DATASET_KEY (în .env.local).'); process.exit(1); }
  const r = await fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-dataset-key': KEY }, body: JSON.stringify(body) });
  console.log(r.status, await r.text());
}
