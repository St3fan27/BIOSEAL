/* ============================================================
   Corpul manechinului ca o singură suprafață netedă (nu din bucăți).
   Forma e descrisă de o funcție de distanță (SDF): elipsoizi și conuri rotunjite
   „topite” între ele (smooth union). Suprafața se extrage cu Surface Nets, apoi
   fiecare vârf e proiectat exact pe suprafață, iar normalele vin din gradient.
   Fiecare vârf primește greutăți pe oasele scheletului (brațe, cap, piept) și pe
   „părți” (pentru transformarea robot ↔ om).
   ============================================================ */

// ---------- primitive SDF ----------
function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  const qx = (x - cx) / rx, qy = (y - cy) / ry, qz = (z - cz) / rz;
  const k0 = Math.sqrt(qx * qx + qy * qy + qz * qz);
  const k1 = Math.sqrt((qx / rx) ** 2 + (qy / ry) ** 2 + (qz / rz) ** 2);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
function sph(x, y, z, cx, cy, cz, r) {
  return Math.hypot(x - cx, y - cy, z - cz) - r;
}
// con rotunjit: capsulă cu raza interpolată între capete
function cone(x, y, z, ax, ay, az, bx, by, bz, r1, r2) {
  const px = x - ax, py = y - ay, pz = z - az;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const h = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(px - dx * h, py - dy * h, pz - dz * h) - (r1 + (r2 - r1) * h);
}
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const smax = (a, b, k) => -smin(-a, -b, k);
const BIG = 1;

// ---------- anatomia (metri; y în sus, z în față, tălpile la y = 0) ----------
// Corpul e simetric: se evaluează cu |x|.
export const JOINTS = {
  chest: [0, 1.12, 0],
  head: [0, 1.55, 0],
  shoulder: [0.2, 1.43, -0.012],
  elbow: [0.255, 1.165, -0.025],
  wrist: [0.292, 0.925, 0.0],
  finger: [0.304, 0.76, 0.014],
  hip: [0.092, 0.96, 0],
  knee: [0.1, 0.51, 0.015],
  ankle: [0.106, 0.095, -0.006],
  mouth: [0, 1.652, 0.088],
  eye: [0.033, 1.708, 0.077],
};

export function bodySDF(x, y, z) {
  const ax = x < 0 ? -x : x;
  // trunchi
  let d = BIG;
  if (y > 0.82 && y < 1.6 && ax < 0.3) {
    d = ell(ax, y, z, 0, 1.355, -0.006, 0.155, 0.128, 0.098);                     // piept
    d = smin(d, ell(ax, y, z, 0.066, 1.37, 0.05, 0.07, 0.056, 0.05), 0.04);       // pectorali
    d = smin(d, ell(ax, y, z, 0, 1.17, 0, 0.138, 0.16, 0.09), 0.08);              // abdomen
    d = smin(d, ell(ax, y, z, 0, 1.0, -0.006, 0.13, 0.105, 0.09), 0.07);          // bazin
    d = smin(d, ell(ax, y, z, 0.055, 0.98, -0.036, 0.056, 0.062, 0.052), 0.04);   // fesieri
    d = smin(d, cone(ax, y, z, 0, 1.49, -0.012, 0.17, 1.455, -0.016, 0.05, 0.043), 0.05); // trapez
    d = smin(d, sph(ax, y, z, 0.193, 1.44, -0.008, 0.055), 0.045);                 // deltoid
  }
  // gât + cap (fără față: doar nas, arcade, maxilar, urechi)
  if (y > 1.42 && ax < 0.14) {
    let hd = ell(ax, y, z, 0, 1.705, 0, 0.078, 0.104, 0.094);
    hd = smin(hd, ell(ax, y, z, 0, 1.64, 0.022, 0.058, 0.05, 0.064), 0.035);     // maxilar
    hd = smin(hd, ell(ax, y, z, 0, 1.69, 0.091, 0.011, 0.021, 0.014), 0.014);    // nas
    hd = smin(hd, ell(ax, y, z, 0.03, 1.729, 0.077, 0.03, 0.012, 0.022), 0.02);  // arcade
    hd = smax(hd, -sph(ax, y, z, 0.033, 1.707, 0.099, 0.016), 0.012);            // orbite
    hd = smin(hd, ell(ax, y, z, 0.079, 1.7, -0.002, 0.01, 0.024, 0.016), 0.01);  // urechi
    const nk = cone(ax, y, z, 0, 1.46, -0.012, 0, 1.64, 0.004, 0.056, 0.047);
    d = smin(d, nk, 0.04);
    d = smin(d, hd, 0.03);
  }
  // braț în ușoară poziție A, palma spre corp
  if (ax > 0.12 && y > 0.68 && y < 1.52) {
    let arm = cone(ax, y, z, 0.2, 1.43, -0.012, 0.255, 1.165, -0.025, 0.046, 0.036);
    arm = smin(arm, ell(ax, y, z, 0.212, 1.32, -0.004, 0.044, 0.085, 0.046), 0.03);      // biceps
    arm = smin(arm, cone(ax, y, z, 0.255, 1.165, -0.025, 0.292, 0.925, 0.0, 0.036, 0.025), 0.025); // antebraț
    arm = smin(arm, ell(ax, y, z, 0.263, 1.08, -0.02, 0.039, 0.075, 0.039), 0.03);       // mușchi antebraț
    if (y < 0.98) {
      let hand = ell(ax, y, z, 0.3, 0.865, 0.008, 0.017, 0.045, 0.036);               // palmă
      hand = smin(hand, ell(ax, y, z, 0.304, 0.795, 0.013, 0.0125, 0.043, 0.031), 0.02); // degete
      hand = smin(hand, cone(ax, y, z, 0.29, 0.885, 0.033, 0.288, 0.838, 0.052, 0.0105, 0.0085), 0.012); // degetul mare
      arm = smin(arm, hand, 0.02);
    }
    const ka = y > 1.4 ? 0.04 : y < 1.32 ? 0.005 : 0.005 + 0.035 * ((y - 1.32) / 0.08);
    d = smin(d, arm, ka);
  }
  // picioare
  if (y < 1.06 && ax < 0.22) {
    let leg = cone(ax, y, z, 0.09, 0.96, 0, 0.1, 0.52, 0.01, 0.088, 0.052);         // coapsă
    leg = smin(leg, sph(ax, y, z, 0.1, 0.51, 0.018, 0.048), 0.03);                     // genunchi
    leg = smin(leg, cone(ax, y, z, 0.1, 0.5, 0, 0.106, 0.09, -0.008, 0.049, 0.032), 0.03); // gambă
    leg = smin(leg, ell(ax, y, z, 0.1, 0.37, -0.022, 0.045, 0.09, 0.047), 0.04);       // mușchiul gambei
    leg = smin(leg, ell(ax, y, z, 0.108, 0.036, 0.045, 0.043, 0.036, 0.104), 0.03);    // laba
    leg = smin(leg, sph(ax, y, z, 0.106, 0.045, -0.025, 0.035), 0.02);                 // călcâi
    d = smin(d, leg, 0.045);
  }
  return Math.max(d, -y);
}

// ---------- segmentele scheletului (pentru greutăți) ----------
// part: 0 trunchi, 1 cap, 2 braț drept, 3 braț stâng, 4 picior drept, 5 picior stâng
// (dreapta manechinului = x negativ, el privește spre +z)
export const PARTS = ['torso', 'head', 'armR', 'armL', 'legR', 'legL'];
// bone: 0 rădăcină, 1 piept, 2 cap, 3/4/5 braț drept (umăr, cot, mână), 6/7/8 braț stâng
function segments() {
  const J = JOINTS, segs = [];
  const add = (a, b, r, bone, part, zone) => segs.push({ a, b, r, bone, part, zone });
  add([0, 0.88, 0], [0, 1.1, 0], 0.13, 0, 0);
  add([0, 1.12, 0], [0, 1.47, 0], 0.13, 1, 0);
  add([0, 1.5, 0], [0, 1.8, 0.01], 0.085, 2, 1);
  for (const s of [-1, 1]) {
    const m = (p) => [s * p[0], p[1], p[2]];
    const arm = s < 0 ? 2 : 3, leg = s < 0 ? 4 : 5, b0 = s < 0 ? 3 : 6;
    add(m(J.shoulder), m(J.elbow), 0.045, b0, arm);
    add(m(J.elbow), m(J.wrist), 0.033, b0 + 1, arm, 'hand');
    add(m(J.wrist), m(J.finger), 0.03, b0 + 2, arm, 'hand');
    add(m(J.hip), m(J.knee), 0.07, 0, leg);
    add(m(J.knee), m(J.ankle), 0.045, 0, leg);
    add([s * 0.108, 0.04, -0.04], [s * 0.108, 0.04, 0.13], 0.04, 0, leg);
  }
  return segs;
}
function segDist(p, s) {
  const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], dz = s.b[2] - s.a[2];
  const px = p[0] - s.a[0], py = p[1] - s.a[1], pz = p[2] - s.a[2];
  const h = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(px - dx * h, py - dy * h, pz - dz * h);
}
const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// ---------- Surface Nets ----------
export function buildBodyGeometry(THREE, h = 0.0085) {
  const t0 = performance.now();
  const nx = 2 * Math.ceil(0.37 / h) + 1, ny = Math.ceil(1.86 / h) + 2, nz = Math.ceil(0.36 / h) + 2;
  const X0 = -((nx - 1) / 2) * h, Y0 = -0.012, Z0 = -0.18;
  const vals = new Float32Array(nx * ny * nz);
  const id = (i, j, k) => i + nx * (j + ny * k);
  const half = (nx - 1) / 2;
  for (let k = 0; k < nz; k++) {
    const z = Z0 + k * h;
    for (let j = 0; j < ny; j++) {
      const y = Y0 + j * h;
      for (let i = half; i < nx; i++) {
        const v = bodySDF(X0 + i * h, y, z);
        vals[id(i, j, k)] = v;
        vals[id(nx - 1 - i, j, k)] = v;
      }
    }
  }
  // un vârf în fiecare celulă traversată de suprafață
  const cellV = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cid = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos = [];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const v = vals[id(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
      cv[c] = v;
      if (v < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      const va = cv[a], vb = cv[b];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      sx += (a & 1) + t * ((b & 1) - (a & 1));
      sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
      sz += ((a >> 2) & 1) + t * (((b >> 2) & 1) - ((a >> 2) & 1));
      n++;
    }
    cellV[cid(i, j, k)] = pos.length / 3;
    pos.push(X0 + (i + sx / n) * h, Y0 + (j + sy / n) * h, Z0 + (k + sz / n) * h);
  }
  // fețe: câte un patrulater pentru fiecare muchie a grilei care traversează suprafața
  const idx = [];
  const quad = (a, b, c, d) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    idx.push(a, b, c, a, c, d);
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v0 = vals[id(i, j, k)] < 0;
    if (i < nx - 1 && j > 0 && k > 0 && j < ny - 1 && k < nz - 1 && v0 !== (vals[id(i + 1, j, k)] < 0))
      quad(cellV[cid(i, j - 1, k - 1)], cellV[cid(i, j, k - 1)], cellV[cid(i, j, k)], cellV[cid(i, j - 1, k)]);
    if (j < ny - 1 && i > 0 && k > 0 && i < nx - 1 && k < nz - 1 && v0 !== (vals[id(i, j + 1, k)] < 0))
      quad(cellV[cid(i - 1, j, k - 1)], cellV[cid(i, j, k - 1)], cellV[cid(i, j, k)], cellV[cid(i - 1, j, k)]);
    if (k < nz - 1 && i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && v0 !== (vals[id(i, j, k + 1)] < 0))
      quad(cellV[cid(i - 1, j - 1, k)], cellV[cid(i, j - 1, k)], cellV[cid(i, j, k)], cellV[cid(i - 1, j, k)]);
  }
  // proiectăm vârfurile pe suprafață și luăm normala din gradient
  const N = pos.length / 3;
  const P = new Float32Array(pos), NRM = new Float32Array(N * 3);
  const e = h * 0.2;
  const grad = (x, y, z, out) => {
    // tetraedru (4 evaluări)
    const a = bodySDF(x + e, y - e, z - e), b = bodySDF(x - e, y - e, z + e);
    const c = bodySDF(x - e, y + e, z - e), d = bodySDF(x + e, y + e, z + e);
    out[0] = a - b - c + d; out[1] = -a - b + c + d; out[2] = -a + b - c + d;
  };
  const g = [0, 0, 0];
  for (let v = 0; v < N; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    for (let it = 0; it < 2; it++) {
      const dd = bodySDF(x, y, z);
      grad(x, y, z, g);
      const l2 = (g[0] ** 2 + g[1] ** 2 + g[2] ** 2) / (4 * e) ** 2;
      if (l2 < 1e-8) break;
      const s = dd / l2 / (4 * e);
      x -= g[0] * s; y -= g[1] * s; z -= g[2] * s;
    }
    grad(x, y, z, g);
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    P[v * 3] = x; P[v * 3 + 1] = Math.max(0, y); P[v * 3 + 2] = z;
    NRM[v * 3] = g[0] / l; NRM[v * 3 + 1] = g[1] / l; NRM[v * 3 + 2] = g[2] / l;
  }
  // orientăm fiecare triunghi după normală (spre exterior)
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
    const fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
    const nxs = NRM[a * 3] + NRM[b * 3] + NRM[c * 3], nys = NRM[a * 3 + 1] + NRM[b * 3 + 1] + NRM[c * 3 + 1], nzs = NRM[a * 3 + 2] + NRM[b * 3 + 2] + NRM[c * 3 + 2];
    if (fx * nxs + fy * nys + fz * nzs < 0) { idx[t + 1] = c; idx[t + 2] = b; }
  }

  // ---------- greutăți: oase, părți, zone, culori pe roluri ----------
  const segs = segments();
  const skinI = new Uint16Array(N * 4), skinW = new Float32Array(N * 4);
  const partA = new Uint8Array(N), partB = new Uint8Array(N), partW = new Float32Array(N);
  const zone = new Float32Array(N * 3);      // palmă, gură, ochi
  const human = new Float32Array(N * 3);     // culoarea „om” (piele / tricou / pantaloni / pantofi)
  const roleRough = new Float32Array(N);
  const robotDark = new Float32Array(N);     // îmbinări mai închise la robot
  const J = JOINTS;
  const COL = { skin: [0.85, 0.63, 0.5], shirt: [0.2, 0.25, 0.35], pants: [0.17, 0.2, 0.26], shoe: [0.11, 0.115, 0.13] };
  const p = [0, 0, 0];
  const jointPts = [];
  for (const s of [-1, 1]) for (const k of ['shoulder', 'elbow', 'wrist', 'knee', 'ankle', 'hip']) jointPts.push([s * J[k][0], J[k][1], J[k][2]]);
  jointPts.push([0, 1.49, 0]);
  for (let v = 0; v < N; v++) {
    p[0] = P[v * 3]; p[1] = P[v * 3 + 1]; p[2] = P[v * 3 + 2];
    const sc = segs.map((s) => ({ s, n: segDist(p, s) / s.r }));
    sc.sort((a, b) => a.n - b.n);
    // oase: primele două segmente, cu tranziție lină
    const bw = {};
    for (const { s, n } of sc.slice(0, 3)) bw[s.bone] = (bw[s.bone] || 0) + Math.exp(-n * 7);
    const bones = Object.entries(bw).sort((a, b) => b[1] - a[1]).slice(0, 2);
    const bs = bones.reduce((a, [, w]) => a + w, 0);
    bones.forEach(([b, w], i) => { skinI[v * 4 + i] = +b; skinW[v * 4 + i] = w / bs; });
    if (bones.length === 1) skinW[v * 4] = 1;
    // părți
    const pw = {};
    for (const { s, n } of sc.slice(0, 3)) pw[s.part] = (pw[s.part] || 0) + Math.exp(-n * 5);
    const parts = Object.entries(pw).sort((a, b) => b[1] - a[1]);
    partA[v] = +parts[0][0];
    partB[v] = parts[1] ? +parts[1][0] : +parts[0][0];
    partW[v] = parts[1] ? parts[1][1] / (parts[0][1] + parts[1][1]) : 0;
    // zone
    let hz = 0;
    for (const { s, n } of sc.slice(0, 2)) if (s.zone === 'hand') hz += Math.exp(-n * 3);
    zone[v * 3] = Math.min(1, hz) * smooth(1.2, 1.13, p[1]);
    zone[v * 3 + 1] = smooth(0.03, 0.012, Math.hypot(p[0], p[1] - J.mouth[1], p[2] - J.mouth[2])) * (p[2] > 0.05 ? 1 : 0);
    const de = Math.min(Math.hypot(p[0] - J.eye[0], p[1] - J.eye[1], p[2] - J.eye[2]), Math.hypot(p[0] + J.eye[0], p[1] - J.eye[1], p[2] - J.eye[2]));
    zone[v * 3 + 2] = smooth(0.03, 0.014, de) * (p[2] > 0.05 ? 1 : 0);
    // culoarea „om”: tricou cu mânecă scurtă, pantaloni, pantofi, restul piele
    const part = partA[v];
    const y = p[1];
    const isArm = part === 2 || part === 3, isLeg = part === 4 || part === 5;
    let shirt = 0, pants = 0, shoe = smooth(0.092, 0.078, y);
    if (part === 0 || isArm) shirt = (isArm ? smooth(1.3, 1.335, y) : 1) * smooth(1.5, 1.475, y - 0.06 * Math.max(0, p[2] / 0.1)) * smooth(1.035, 1.06, y);
    if (part === 0 || isLeg) pants = smooth(1.075, 1.05, y) * (1 - shoe);
    if (isArm) pants = 0;
    const skin = Math.max(0, 1 - shirt - pants - shoe);
    for (let c = 0; c < 3; c++) human[v * 3 + c] = COL.skin[c] * skin + COL.shirt[c] * shirt + COL.pants[c] * pants + COL.shoe[c] * shoe;
    roleRough[v] = 0.5 * skin + 0.88 * (shirt + pants) + 0.4 * shoe;
    let dj = 1;
    for (const q of jointPts) dj = Math.min(dj, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    robotDark[v] = smooth(0.045, 0.025, dj);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(NRM, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
  geo.setAttribute('aZone', new THREE.BufferAttribute(zone, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3).fill(0.8), 3));
  geo.setAttribute('aMR', new THREE.BufferAttribute(new Float32Array(N * 2), 2));
  geo.setIndex(N > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return { geo, N, partA, partB, partW, human, roleRough, robotDark, ms: performance.now() - t0 };
}
