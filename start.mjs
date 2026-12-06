#!/usr/bin/env node
/* ============================================================
   Pornește aplicația în rețeaua locală, direct pe IP și port:   node start.mjs
   - server HTTPS (Node, fără dependențe) doar pentru folderul aplicației
   - certificat self-signed generat o singură dată în .certs/ (cu IP-ul laptopului)
   - afișează adresele + un cod QR în terminal și deschide pagina qr.html
   De ce HTTPS: pe http://IP:port telefonul blochează senzorii și criptografia
   folosită de conturi. Laptopul își face o autoritate de certificare locală;
   telefonul o instalează o dată de la http://IP:8080 și avertismentul dispare.
   Opțiuni: --port 8443   --no-open   --qr (deschide pagina cu QR în loc de aplicație)
            --page db (deschide altă pagină a aplicației, de ex. demo-ul bancar DB Vault)
   Pe Windows se poate porni și cu dublu-click pe „Deschide aplicatia.bat”.
   Ctrl+C (sau închiderea acestei ferestre) oprește serverul.
   ============================================================ */
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(ROOT, 'anti-ai-captcha');
const CERTS = path.join(ROOT, '.certs');
const args = process.argv.slice(2);
const PORT = Number(args[args.indexOf('--port') + 1]) || 8443;
const OPEN = !args.includes('--no-open');
const OPEN_QR = args.includes('--qr');
const PAGE = OPEN_QR ? 'qr.html' : (args.includes('--page') ? String(args[args.indexOf('--page') + 1] || '').replace(/^\/+/, '') : '');
const log = (...a) => console.log(...a);

// ---------- IP-urile laptopului în rețeaua locală ----------
function lanIPs() {
  const skip = /vEthernet|VirtualBox|VMware|WSL|Loopback|Hyper-V|docker|br-|veth/i;
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (skip.test(name)) continue;
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push({ name, ip: a.address });
    }
  }
  // Wi-Fi primul (de obicei rețeaua comună cu telefonul)
  return out.sort((a, b) => /wi-?fi|wlan|wireless/i.test(b.name) - /wi-?fi|wlan|wireless/i.test(a.name));
}

// ---------- openssl (vine cu Git for Windows) ----------
function findOpenSSL() {
  if (spawnSync('openssl', ['version']).status === 0) return 'openssl';
  const where = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['git'], { encoding: 'utf8' });
  for (const g of (where.stdout || '').split(/\r?\n/).filter(Boolean)) {
    const dir = path.dirname(g);
    for (const c of [path.join(dir, 'openssl.exe'), path.join(dir, '..', 'mingw64', 'bin', 'openssl.exe'), path.join(dir, '..', 'usr', 'bin', 'openssl.exe')]) {
      if (fs.existsSync(c)) return c;
    }
  }
  return null;
}

// ---------- Certificate: o autoritate locală (CA) + certificatul serverului semnat de ea ----------
// Telefonul instalează o singură dată CA-ul (http://IP:8080) și apoi nu mai apare avertismentul.
// CA-ul rămâne valabil și când se schimbă IP-ul; doar certificatul serverului se reface.
function runOpenSSL(openssl, argv) {
  // Config minim propriu: unele instalări openssl caută un openssl.cnf care nu există.
  const cnf = path.join(CERTS, 'openssl.cnf');
  if (!fs.existsSync(cnf)) fs.writeFileSync(cnf, '[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = Consciousness CAPTCHA\n');
  const r = spawnSync(openssl, argv, { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1', OPENSSL_CONF: cnf } });
  if (r.status !== 0) throw new Error('openssl a eșuat: ' + (r.stderr || r.error));
}
function ensureCert(ips) {
  const f = (n) => path.join(CERTS, n);
  const want = 'v2:' + ['127.0.0.1', ...ips].sort().join(',');
  const haveCA = fs.existsSync(f('ca.pem')) && fs.existsSync(f('ca-key.pem'));
  const fresh = haveCA && fs.existsSync(f('key.pem')) && fs.existsSync(f('cert.pem'))
    && fs.existsSync(f('ips.json')) && fs.readFileSync(f('ips.json'), 'utf8') === want;
  if (!fresh) {
    const openssl = findOpenSSL();
    if (!openssl) throw new Error('Nu găsesc openssl (vine cu Git for Windows). Instalează Git sau OpenSSL.');
    fs.mkdirSync(CERTS, { recursive: true });
    if (!haveCA) {
      runOpenSSL(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825',
        '-keyout', f('ca-key.pem'), '-out', f('ca.pem'), '-subj', '/CN=Consciousness CAPTCHA Local CA/O=Hackathon',
        '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);
      log('• Autoritate de certificare locală creată în .certs/ (instaleaz-o pe telefon o singură dată)');
    }
    const san = ['DNS:localhost', ...want.slice(3).split(',').map((ip) => 'IP:' + ip)].join(',');
    fs.writeFileSync(f('server.ext'), [
      'basicConstraints=CA:FALSE', 'keyUsage=critical,digitalSignature,keyEncipherment',
      'extendedKeyUsage=serverAuth', 'subjectAltName=' + san, '',
    ].join('\n'));
    runOpenSSL(openssl, ['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', f('key.pem'), '-out', f('server.csr'),
      '-subj', '/CN=Consciousness CAPTCHA']);
    runOpenSSL(openssl, ['x509', '-req', '-in', f('server.csr'), '-CA', f('ca.pem'), '-CAkey', f('ca-key.pem'),
      '-CAcreateserial', '-out', f('cert.pem'), '-days', '397', '-sha256', '-extfile', f('server.ext')]);
    fs.writeFileSync(f('ips.json'), want);
    log('• Certificat de server nou (semnat de CA-ul local) pentru: ' + want.slice(3));
  }
  // Lanțul complet (server + CA), ca telefonul să poată verifica certificatul.
  return { key: fs.readFileSync(f('key.pem')), cert: fs.readFileSync(f('cert.pem')) + fs.readFileSync(f('ca.pem')), ca: fs.readFileSync(f('ca.pem')) };
}

// ---------- Pagina HTTP simplă pentru instalarea certificatului pe telefon ----------
const HTTP_PORT = Number(args[args.indexOf('--http-port') + 1]) || 8080;
function certPage(httpsBase) {
  return `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Certificat telefon</title><style>
:root{color-scheme:light dark;--a:#3d5afe}@media(prefers-color-scheme:dark){:root{--a:#8c9eff}}
body{font:16px/1.55 system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:26px;line-height:1.2;margin:8px 0 12px}.k{font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--a);font-weight:700}
a.b{display:block;text-align:center;padding:15px;border-radius:14px;background:var(--a);color:#fff;font-weight:700;text-decoration:none;margin:18px 0}
a.g{display:block;text-align:center;padding:13px;border-radius:14px;border:1px solid #8886;color:inherit;font-weight:600;text-decoration:none}
details{border:1px solid #8884;border-radius:12px;padding:10px 14px;margin:10px 0}summary{font-weight:700;cursor:pointer}ol{padding-left:20px}li{margin:6px 0}
p.s{font-size:13px;opacity:.7}</style></head><body>
<div class="k">BIOSEAL</div><h1>Instalează certificatul o singură dată</h1>
<p>Așa telefonul are încredere în aplicația de pe laptop și nu mai arată avertismentul „nesigur”.</p>
<a class="b" href="/ca.crt">1 · Descarcă certificatul</a>
<details open><summary>iPhone / iPad</summary><ol>
<li>Apasă „Descarcă certificatul” → <b>Permite</b>.</li>
<li>Deschide <b>Setări</b> → <b>Profil descărcat</b> (sus) → <b>Instalează</b>.</li>
<li>Apoi <b>Setări → General → Despre → Setări de încredere pentru certificate</b> → activează „Consciousness CAPTCHA Local CA”.</li></ol></details>
<details><summary>Android</summary><ol>
<li>Apasă „Descarcă certificatul”.</li>
<li>Deschide <b>Setări</b> → caută <b>„certificat CA”</b> (de obicei Securitate → Criptare și acreditări → Instalează un certificat → <b>Certificat CA</b>).</li>
<li>Alege fișierul descărcat <b>consciousness-captcha-ca.crt</b> și confirmă.</li></ol></details>
<a class="g" href="${httpsBase}/">2 · Deschide aplicația</a>
<p class="s">Certificatul a fost creat pe laptopul tău și e folosit doar pentru această aplicație. După hackathon îl poți șterge din aceleași setări.</p>
</body></html>`;
}

// ---------- Server static ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};
let CA_PEM = null;
function sendCA(res) {
  res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="consciousness-captcha-ca.crt"' });
  res.end(CA_PEM);
}
// Setul de date pentru calibrare (același contract ca funcția de pe Vercel, anti-ai-captcha/api/dataset.js):
// fiecare test trimis de aplicație ajunge în date-calibrare/local/teste/AAAA-LL-ZZ/, etichetele în .../etichete/.
const DATASET_DIR = path.join(ROOT, 'date-calibrare', 'local');
const dsSafe = (s, n) => String(s == null ? '' : s).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, n);
// Scorul testelor, calculat pe server (același modul ca funcția Vercel api/score.js).
const scoring = createRequire(import.meta.url)(path.join(APP, 'api', '_lib', 'scoring.js'));
function localScore(req, res) {
  const reply = (st, o) => res.writeHead(st, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(o));
  if (req.method !== 'POST') return reply(405, { error: 'doar POST' });
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 4_500_000) req.destroy(); else chunks.push(c); });
  req.on('end', () => {
    let b;
    try { b = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { error: 'cerere invalidă' }); }
    if (!b || !scoring.KINDS.includes(b.kind) || !b.data || typeof b.data !== 'object') return reply(400, { error: 'cerere invalidă' });
    try { reply(200, scoring.score(b.kind, b.data)); } catch { reply(500, { error: 'scorul nu a putut fi calculat' }); }
  });
}

// Conturile păstrate pe server (același modul ca funcția Vercel api/account.js); local, în date-calibrare/local/conturi/.
const accounts = createRequire(import.meta.url)(path.join(APP, 'api', '_lib', 'accounts.js'));
const ACCOUNTS_DIR = path.join(DATASET_DIR, 'conturi');
const ACCOUNT_SECRET = crypto.randomBytes(32).toString('hex'); // sesiunile locale țin cât rulează serverul
const envLocal = fs.existsSync(path.join(ROOT, '.env.local')) ? fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8') : '';
const LOCAL_ADMIN_KEY = process.env.DATASET_KEY || (envLocal.match(/^DATASET_KEY="?([^"\r\n]+)"?/m) || [])[1] || '';
const accountStore = {
  async read(user) {
    try { return JSON.parse(fs.readFileSync(path.join(ACCOUNTS_DIR, user + '.json'), 'utf8')); } catch { return null; }
  },
  async write(user, rec) {
    fs.mkdirSync(ACCOUNTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(ACCOUNTS_DIR, user + '.json'), JSON.stringify(rec));
  },
};
function localAccount(req, res) {
  const reply = (st, o) => res.writeHead(st, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(o));
  if (req.method !== 'POST') return reply(405, { error: 'doar POST' });
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 2_000_000) req.destroy(); else chunks.push(c); });
  req.on('end', async () => {
    let b;
    try { b = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { error: 'cerere invalidă' }); }
    const got = String(req.headers['x-dataset-key'] || '');
    const adminKeyOk = () => !!LOCAL_ADMIN_KEY && got === LOCAL_ADMIN_KEY;
    try { const [st, out] = await accounts.handle(b, { store: accountStore, secret: ACCOUNT_SECRET, adminKeyOk }); reply(st, out); }
    catch { reply(500, { error: 'eroare la cont' }); }
  });
}

function localDataset(req, res) {
  const reply = (st, o) => res.writeHead(st, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(o));
  if (req.method !== 'POST') return reply(405, { error: 'doar POST local' });
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 4_000_000) req.destroy(); else chunks.push(c); });
  req.on('end', () => {
    try {
      const b = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (b.update) {
        const id = dsSafe(b.update, 60);
        if (!id) return reply(400, { error: 'id lipsă' });
        const dir = path.join(DATASET_DIR, 'etichete');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ id, label: ['om', 'poza', 'deget', 'altceva'].includes(b.label) ? b.label : null, note: String(b.note || '').slice(0, 200), at: new Date().toISOString() }));
        return reply(200, { ok: true });
      }
      const rec = b.record;
      if (!rec || !/^[a-z]{2,12}$/.test(rec.test || '')) return reply(400, { error: 'test invalid' });
      const id = `${Date.now().toString(36)}-${rec.test}-${dsSafe(rec.id, 24)}`;
      const dir = path.join(DATASET_DIR, 'teste', new Date().toISOString().slice(0, 10));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ ...rec, primitPeServer: new Date().toISOString() }));
      log(`  ✓ test salvat: ${rec.test} (${rec.cont || 'fără cont'}, ${rec.sursa || ''})`);
      reply(200, { ok: true, id });
    } catch { reply(400, { error: 'date invalide' }); }
  });
}

function handler(req, res) {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'https://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (p === '/ca.crt') return sendCA(res);
  if (p === '/api/dataset') return localDataset(req, res);
  if (p === '/api/score') return localScore(req, res);
  if (p === '/api/account') return localAccount(req, res);
  // Codul serverului (api/, inclusiv algoritmii de scor) nu se servește niciodată ca fișier.
  if (p.startsWith('/api/')) { res.writeHead(404).end('404'); return; }
  if (p === '/db' || p === '/db/') p = '/bank.html'; // aceeași adresă ca pe Vercel pentru demo-ul DB Vault
  if (p.endsWith('/')) p += 'index.html';
  // Fișierele ascunse (.env, .vercel, .gitignore …) nu se servesc niciodată.
  if (p.split('/').some((seg) => seg.startsWith('.'))) { res.writeHead(404).end('404'); return; }
  const file = path.resolve(APP, '.' + p);
  if (!file.startsWith(APP + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

// ---------- QR în terminal ----------
function terminalQR(text) {
  const qrcode = createRequire(import.meta.url)(path.join(APP, 'vendor', 'qrcode.min.js'));
  const qr = qrcode(0, 'L');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const dark = (r, c) => r >= 0 && r < n && c >= 0 && c < n && qr.isDark(r, c);
  const lines = [];
  for (let r = -1; r < n + 1; r += 2) {
    let line = '  ';
    for (let c = -1; c < n + 1; c++) {
      const a = dark(r, c), b = dark(r + 1, c);
      line += a && b ? ' ' : a ? '▄' : b ? '▀' : '█';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

// ---------- Pornire ----------
const nets = lanIPs();
if (!nets.length) { log('✗ Laptopul nu pare conectat la nicio rețea.'); process.exit(1); }
const ip = nets[0].ip;
const tls = ensureCert(nets.map((n) => n.ip));
CA_PEM = tls.ca;
const server = https.createServer({ key: tls.key, cert: tls.cert }, handler);
// Server HTTP mic: doar pagina de certificat și descărcarea lui; restul redirecționează la HTTPS.
const httpServer = http.createServer((req, res) => {
  const p = (req.url || '/').split('?')[0];
  if (p === '/ca.crt') return sendCA(res);
  if (p === '/' || p === '/cert') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(certPage(`https://${ip}:${PORT}`));
  }
  res.writeHead(302, { Location: `https://${ip}:${PORT}${req.url}` }).end();
});
httpServer.on('error', (e) => log(`  (pagina de certificat pe portul ${HTTP_PORT} nu a pornit: ${e.code || e.message})`));
function openBrowser(url) {
  const opener = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).unref();
}
// Portul e ocupat: dacă e chiar aplicația noastră (pornită deja), doar o deschidem.
function alreadyRunning() {
  return new Promise((resolve) => {
    const req = https.get({ host: '127.0.0.1', port: PORT, path: '/index.html', rejectUnauthorized: false, timeout: 3000 },
      (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}
server.on('error', async (e) => {
  if (e.code === 'EADDRINUSE' && await alreadyRunning()) {
    const url = `https://${ip}:${PORT}/${PAGE}`;
    log(`• Aplicația rulează deja: ${url}`);
    if (OPEN) openBrowser(url);
    setTimeout(() => process.exit(0), 500);
    return;
  }
  log(e.code === 'EADDRINUSE' ? `✗ Portul ${PORT} e ocupat de alt program. Încearcă: node start.mjs --port 9443` : '✗ ' + e.message);
  process.exit(1);
});
server.listen(PORT, '0.0.0.0', () => {
  httpServer.listen(HTTP_PORT, '0.0.0.0');
  const base = `https://${ip}:${PORT}`;
  log('\n' + '═'.repeat(64));
  log('  BIOSEAL · Atestare bio-fizică rulează în rețeaua locală');
  log('═'.repeat(64));
  log(`  Aplicația:        ${base}/`);
  log(`  Test pe telefon:  ${base}/phone.html`);
  log(`  Pagina cu QR:     ${base}/qr.html`);
  log(`  Certificat (o dată, pe telefon, ca să dispară avertismentul):  http://${ip}:${HTTP_PORT}`);
  if (nets.length > 1) log(`  Alte IP-uri:      ${nets.slice(1).map((n) => `${n.ip} (${n.name})`).join(', ')}`);
  log('═'.repeat(64));
  log('\n  Scanează cu telefonul (aceeași rețea Wi-Fi):\n');
  log(terminalQR(base + '/'));
  log('\n  Telefonul arată „nesigur”? Scanează codul de mai jos o singură dată și instalează certificatul:\n');
  log(terminalQR(`http://${ip}:${HTTP_PORT}`));
  log('\n  (Sau, fără instalare: Avansat → Continuă către site.)');
  log('  Dacă Windows întreabă de firewall pentru Node.js, permite „Rețele private”.');
  log('  Ctrl+C (sau închiderea acestei ferestre) oprește serverul.\n');
  if (OPEN) openBrowser(`${base}/${PAGE}`);
});
process.on('SIGINT', () => { log('\nOprire…'); server.close(); httpServer.close(); process.exit(0); });
