// Descarcă testele salvate automat pe Vercel (Blob privat) în date-calibrare/vercel/.
// Rulare: node tools/descarca-teste.mjs   (cheia DATASET_KEY se citește din .env.local, nu se urcă nicăieri)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = fs.existsSync(path.join(ROOT, '.env.local')) ? fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8') : '';
const KEY = process.env.DATASET_KEY || (env.match(/^DATASET_KEY="?([^"\r\n]+)"?/m) || [])[1];
const BASE = process.env.DATASET_URL || 'https://db-captcha.vercel.app/api/dataset';
if (!KEY) { console.error('Lipsește DATASET_KEY (în .env.local).'); process.exit(1); }

const OUT = path.join(ROOT, 'date-calibrare', 'vercel');
const call = async (q = '') => {
  const r = await fetch(BASE + q, { headers: { 'x-dataset-key': KEY } });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.text();
};
const { blobs } = JSON.parse(await call());
let nou = 0;
for (const b of blobs) {
  const file = path.join(OUT, ...b.path.split('/'));
  // Testele nu se schimbă după salvare; etichetele da, deci pe ele le descărcăm mereu.
  if (fs.existsSync(file) && !b.path.startsWith('etichete/')) continue;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, await call('?path=' + encodeURIComponent(b.path)));
  if (!b.path.startsWith('etichete/')) nou++;
}
const teste = blobs.filter((b) => b.path.startsWith('teste/')).length;
console.log(`${teste} teste pe server (${nou} noi descărcate), ${blobs.length - teste} etichete → ${OUT}`);
