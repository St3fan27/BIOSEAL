/* ============================================================
   Corpul manechinului ca o singură suprafață netedă (nu din bucăți), masculin sau feminin.
   Forma e descrisă de o funcție de distanță (SDF): elipsoizi și conuri rotunjite
   „topite” între ele (smooth union). Suprafața se extrage cu Surface Nets, apoi
   fiecare vârf e proiectat exact pe suprafață, iar normalele vin din gradient.
   Hainele (tricou, pantaloni, pantofi) sunt suprafețe separate: corpul „umflat” cu
   grosimea materialului și tăiat la tiv, deci au margini reale, nu sunt pictate pe piele.
   Fiecare vârf primește greutăți pe oasele scheletului și pe „părți” (robot ↔ om).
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

// Un grup de primitive se topește în ordine; fiecare primitivă are raza ei de topire k (ultimul număr).
// ['e', cx,cy,cz, rx,ry,rz, k] elipsoid · ['s', cx,cy,cz, r, k] sferă ·
// ['c', ax,ay,az, bx,by,bz, r1,r2, k] con rotunjit · ['x', cx,cy,cz, r, k] scobitură (orbite)
function prim(p, x, y, z) {
  switch (p[0]) {
    case 'e': return ell(x, y, z, p[1], p[2], p[3], p[4], p[5], p[6]);
    case 's': case 'x': return sph(x, y, z, p[1], p[2], p[3], p[4]);
    default: return cone(x, y, z, p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8]);
  }
}
function group(list, x, y, z) {
  let d = BIG;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const v = prim(p, x, y, z);
    const k = p[p.length - 1];
    if (i === 0) d = v;
    else if (p[0] === 'x') d = smax(d, -v, k);
    else d = smin(d, v, k);
  }
  return d;
}

// ---------- anatomia (metri; y în sus, z în față, tălpile la y = 0; corp simetric, evaluat cu |x|) ----------
const MALE = {
  scale: 1,
  joints: {
    chest: [0, 1.12, 0], head: [0, 1.55, 0],
    shoulder: [0.2, 1.43, -0.012], elbow: [0.255, 1.165, -0.025], wrist: [0.292, 0.925, 0.0], finger: [0.304, 0.76, 0.014],
    hip: [0.09, 0.96, 0], knee: [0.1, 0.51, 0.015], ankle: [0.106, 0.095, -0.006],
    mouth: [0, 1.652, 0.088], eye: [0.033, 1.708, 0.077],
  },
  torso: [
    ['e', 0, 1.355, -0.006, 0.155, 0.128, 0.098, 0],                // piept
    ['e', 0.066, 1.37, 0.05, 0.07, 0.056, 0.05, 0.04],               // pectorali
    ['e', 0, 1.17, 0, 0.138, 0.16, 0.09, 0.08],                      // abdomen
    ['e', 0, 1.0, -0.006, 0.13, 0.105, 0.09, 0.07],                  // bazin
    ['e', 0.055, 0.98, -0.036, 0.056, 0.062, 0.052, 0.04],           // fesieri
    ['c', 0, 1.49, -0.012, 0.17, 1.455, -0.016, 0.05, 0.043, 0.05],  // trapez
    ['s', 0.193, 1.44, -0.008, 0.055, 0.045],                        // deltoid
  ],
  head: [
    ['e', 0, 1.705, 0, 0.078, 0.104, 0.094, 0],
    ['e', 0, 1.64, 0.022, 0.058, 0.05, 0.064, 0.035],                // maxilar
    ['e', 0, 1.69, 0.091, 0.011, 0.021, 0.014, 0.014],               // nas
    ['e', 0.03, 1.729, 0.077, 0.03, 0.012, 0.022, 0.02],             // arcade
    ['x', 0.033, 1.707, 0.099, 0.016, 0.012],                        // orbite
    ['e', 0.079, 1.7, -0.002, 0.01, 0.024, 0.016, 0.01],             // urechi
  ],
  neck: ['c', 0, 1.46, -0.012, 0, 1.64, 0.004, 0.056, 0.047],
  arm: [
    ['c', 0.2, 1.43, -0.012, 0.255, 1.165, -0.025, 0.046, 0.036, 0],
    ['e', 0.212, 1.32, -0.004, 0.044, 0.085, 0.046, 0.03],           // biceps
    ['c', 0.255, 1.165, -0.025, 0.292, 0.925, 0.0, 0.036, 0.025, 0.025], // antebraț
    ['e', 0.263, 1.08, -0.02, 0.039, 0.075, 0.039, 0.03],            // mușchi antebraț
  ],
  hand: [
    ['e', 0.3, 0.865, 0.008, 0.017, 0.045, 0.036, 0],                // palmă
    ['e', 0.304, 0.795, 0.013, 0.0125, 0.043, 0.031, 0.02],          // degete
    ['c', 0.29, 0.885, 0.033, 0.288, 0.838, 0.052, 0.0105, 0.0085, 0.012], // degetul mare
  ],
  leg: [
    ['c', 0.09, 0.96, 0, 0.1, 0.52, 0.01, 0.088, 0.052, 0],          // coapsă
    ['s', 0.1, 0.51, 0.018, 0.048, 0.03],                            // genunchi
    ['c', 0.1, 0.5, 0, 0.106, 0.09, -0.008, 0.049, 0.032, 0.03],     // gambă
    ['e', 0.1, 0.37, -0.022, 0.045, 0.09, 0.047, 0.04],              // mușchiul gambei
    ['e', 0.108, 0.036, 0.045, 0.043, 0.036, 0.104, 0.03],           // laba
    ['s', 0.106, 0.045, -0.025, 0.035, 0.02],                        // călcâi
  ],
  armCut: { lo: 0.68, hi: 1.52, minX: 0.12, handY: 0.98, kTop: 1.4, kBot: 1.32 },
  clothes: { waist: 1.06, hem: 0.985, sleeve: 1.3, neck: 1.5, neckR: 0.078, cuff: 0.1, shoeTop: 0.085, armX: 0.165, legX: 0.205 },
  colors: { shirt: [0.16, 0.22, 0.34], pants: [0.14, 0.17, 0.23], shoes: [0.9, 0.9, 0.88] },
};

// Feminin: umeri mai înguști, talie, șolduri mai late, bust, membre mai fine; ~4% mai scund (scara grupului).
const FEMALE = {
  scale: 0.96,
  joints: {
    chest: [0, 1.12, 0], head: [0, 1.55, 0],
    shoulder: [0.184, 1.43, -0.012], elbow: [0.236, 1.17, -0.022], wrist: [0.27, 0.93, 0.004], finger: [0.281, 0.775, 0.016],
    hip: [0.096, 0.96, 0], knee: [0.098, 0.51, 0.015], ankle: [0.1, 0.095, -0.006],
    mouth: [0, 1.652, 0.086], eye: [0.032, 1.708, 0.075],
  },
  torso: [
    ['e', 0, 1.36, -0.01, 0.138, 0.12, 0.09, 0],                     // piept
    ['e', 0.056, 1.345, 0.052, 0.064, 0.062, 0.058, 0.035],          // bust
    ['e', 0, 1.18, 0, 0.112, 0.15, 0.08, 0.08],                      // talie
    ['e', 0, 1.0, -0.008, 0.148, 0.112, 0.098, 0.08],                // bazin
    ['e', 0.064, 0.965, -0.046, 0.072, 0.078, 0.066, 0.045],         // fesieri
    ['c', 0, 1.49, -0.012, 0.152, 1.46, -0.016, 0.044, 0.036, 0.05], // trapez
    ['s', 0.176, 1.44, -0.008, 0.043, 0.04],                         // deltoid
  ],
  head: [
    ['e', 0, 1.705, 0, 0.075, 0.1, 0.09, 0],
    ['e', 0, 1.643, 0.02, 0.05, 0.046, 0.06, 0.035],                 // maxilar mai fin
    ['e', 0, 1.692, 0.088, 0.0095, 0.018, 0.012, 0.014],             // nas
    ['e', 0.03, 1.73, 0.074, 0.028, 0.01, 0.02, 0.02],               // arcade
    ['x', 0.032, 1.707, 0.096, 0.016, 0.012],                        // orbite
    ['e', 0.076, 1.7, -0.002, 0.009, 0.022, 0.015, 0.01],            // urechi
  ],
  neck: ['c', 0, 1.46, -0.012, 0, 1.64, 0.004, 0.047, 0.04],
  arm: [
    ['c', 0.184, 1.43, -0.012, 0.236, 1.17, -0.022, 0.037, 0.03, 0],
    ['e', 0.194, 1.32, -0.006, 0.034, 0.08, 0.036, 0.03],
    ['c', 0.236, 1.17, -0.022, 0.27, 0.93, 0.004, 0.03, 0.021, 0.025],
    ['e', 0.243, 1.085, -0.018, 0.032, 0.072, 0.032, 0.03],
  ],
  hand: [
    ['e', 0.277, 0.872, 0.01, 0.015, 0.041, 0.032, 0],
    ['e', 0.281, 0.807, 0.015, 0.011, 0.04, 0.028, 0.02],
    ['c', 0.268, 0.89, 0.033, 0.266, 0.848, 0.05, 0.0095, 0.0075, 0.012],
  ],
  leg: [
    ['c', 0.096, 0.96, 0, 0.098, 0.52, 0.01, 0.092, 0.048, 0],
    ['s', 0.098, 0.51, 0.018, 0.045, 0.03],
    ['c', 0.098, 0.5, 0, 0.1, 0.09, -0.008, 0.046, 0.028, 0.03],
    ['e', 0.098, 0.37, -0.02, 0.041, 0.085, 0.043, 0.04],
    ['e', 0.102, 0.034, 0.042, 0.039, 0.033, 0.096, 0.03],
    ['s', 0.1, 0.043, -0.024, 0.032, 0.02],
  ],
  armCut: { lo: 0.68, hi: 1.52, minX: 0.115, handY: 0.98, kTop: 1.4, kBot: 1.32 },
  clothes: { waist: 1.07, hem: 1.0, sleeve: 1.32, neck: 1.49, neckR: 0.082, cuff: 0.1, shoeTop: 0.08, armX: 0.152, legX: 0.215 },
  colors: { shirt: [0.55, 0.15, 0.24], pants: [0.13, 0.15, 0.2], shoes: [0.92, 0.9, 0.88] },
};
export const MODELS = { m: MALE, f: FEMALE };
export const JOINTS = MALE.joints;

function makeSDF(M, { arms = true } = {}) {
  const ac = M.armCut;
  return function bodySDF(x, y, z) {
    const ax = x < 0 ? -x : x;
    let d = BIG;
    if (y > 0.82 && y < 1.6 && ax < 0.3) d = group(M.torso, ax, y, z);
    if (y > 1.42 && ax < 0.14) {
      d = smin(d, prim(M.neck, ax, y, z), 0.04);
      d = smin(d, group(M.head, ax, y, z), 0.03);
    }
    if (arms && ax > ac.minX && y > ac.lo && y < ac.hi) {
      let arm = group(M.arm, ax, y, z);
      if (y < ac.handY) arm = smin(arm, group(M.hand, ax, y, z), 0.02);
      const ka = y > ac.kTop ? 0.04 : y < ac.kBot ? 0.005 : 0.005 + 0.035 * ((y - ac.kBot) / (ac.kTop - ac.kBot));
      d = smin(d, arm, ka);
    }
    if (y < 1.06 && ax < 0.22) d = smin(d, group(M.leg, ax, y, z), 0.045);
    return Math.max(d, -y);
  };
}

// Hainele: corpul umflat cu grosimea materialului, tăiat de o „regiune” (≤ 0 = acoperit).
// Marginile (tiv, mâneci, decolteu) sunt rotunjite ușor (smax), ca să nu iasă zimțate.
function makeClothes(M, body) {
  const c = M.clothes;
  const trunk = makeSDF(M, { arms: false });   // sub mânecă brațele nu intră în tricou (fără „membrană” la subraț)
  const K = 0.005;
  const shirt = (x, y, z) => {
    const ax = x < 0 ? -x : x;
    const base = y > c.sleeve ? body(x, y, z) : trunk(x, y, z);
    // decolteu rotund: o gaură în jurul gâtului (umerii rămân acoperiți), mai adâncă în față
    const neckR = c.neckR || 0.074;
    const holeY = c.neck - (z > 0 ? 0.035 * Math.min(1, z / 0.08) : 0);
    const hole = Math.max(Math.hypot(ax, (z + 0.008) * 1.08) - neckR, holeY - y);
    let r = Math.max(c.hem - y, y - 1.6, -hole);
    if (ax > c.armX) r = Math.max(r, c.sleeve - y);                         // mânecă scurtă
    return smax(base - 0.0075, r, K);
  };
  const pants = (x, y, z) => {
    const ax = x < 0 ? -x : x;
    return smax(trunk(x, y, z) - 0.0055, Math.max(y - c.waist, c.cuff - y, ax - c.legX), K);
  };
  const shoes = (x, y, z) => {
    const ax = x < 0 ? -x : x;
    const top = c.shoeTop + 0.014 * Math.max(0, -z / 0.05);                 // mai înalt la călcâi
    return smax(trunk(x, y, z) - 0.0065, Math.max(y - top, ax - c.legX), 0.004);
  };
  return {
    shirt: { sdf: shirt, y0: c.hem - 0.03, y1: c.neck + 0.03 },
    pants: { sdf: pants, y0: c.cuff - 0.03, y1: c.waist + 0.03 },
    shoes: { sdf: shoes, y0: -0.012, y1: c.shoeTop + 0.04 },
  };
}

// ---------- segmentele scheletului (pentru greutăți) ----------
// part: 0 trunchi, 1 cap, 2 braț drept, 3 braț stâng, 4 picior drept, 5 picior stâng
// (dreapta manechinului = x negativ, el privește spre +z)
export const PARTS = ['torso', 'head', 'armR', 'armL', 'legR', 'legL'];
// bone: 0 rădăcină, 1 piept, 2 cap, 3/4/5 braț drept (umăr, cot, mână), 6/7/8 braț stâng
function segments(J) {
  const segs = [];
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
    add([s * J.ankle[0], 0.04, -0.04], [s * J.ankle[0], 0.04, 0.13], 0.04, 0, leg);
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

// ---------- Surface Nets (simetric în x), cu proiecție pe suprafață ----------
function surfaceNets(sdf, h, yLo, yHi) {
  const nx = 2 * Math.ceil(0.37 / h) + 1, ny = Math.ceil((yHi - yLo) / h) + 2, nz = Math.ceil(0.36 / h) + 2;
  const X0 = -((nx - 1) / 2) * h, Y0 = yLo, Z0 = -0.18;
  const vals = new Float32Array(nx * ny * nz);
  const id = (i, j, k) => i + nx * (j + ny * k);
  const half = (nx - 1) / 2;
  for (let k = 0; k < nz; k++) {
    const z = Z0 + k * h;
    for (let j = 0; j < ny; j++) {
      const y = Y0 + j * h;
      for (let i = half; i < nx; i++) {
        const v = sdf(X0 + i * h, y, z);
        vals[id(i, j, k)] = v;
        vals[id(nx - 1 - i, j, k)] = v;
      }
    }
  }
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
  const idx = [];
  const quad = (a, b, c, d) => { if (a >= 0 && b >= 0 && c >= 0 && d >= 0) idx.push(a, b, c, a, c, d); };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v0 = vals[id(i, j, k)] < 0;
    if (i < nx - 1 && j > 0 && k > 0 && j < ny - 1 && k < nz - 1 && v0 !== (vals[id(i + 1, j, k)] < 0))
      quad(cellV[cid(i, j - 1, k - 1)], cellV[cid(i, j, k - 1)], cellV[cid(i, j, k)], cellV[cid(i, j - 1, k)]);
    if (j < ny - 1 && i > 0 && k > 0 && i < nx - 1 && k < nz - 1 && v0 !== (vals[id(i, j + 1, k)] < 0))
      quad(cellV[cid(i - 1, j, k - 1)], cellV[cid(i, j, k - 1)], cellV[cid(i, j, k)], cellV[cid(i - 1, j, k)]);
    if (k < nz - 1 && i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && v0 !== (vals[id(i, j, k + 1)] < 0))
      quad(cellV[cid(i - 1, j - 1, k)], cellV[cid(i, j - 1, k)], cellV[cid(i, j, k)], cellV[cid(i - 1, j, k)]);
  }
  const N = pos.length / 3;
  const P = new Float32Array(pos), NRM = new Float32Array(N * 3);
  const e = h * 0.2;
  const g = [0, 0, 0];
  const grad = (x, y, z) => {
    const a = sdf(x + e, y - e, z - e), b = sdf(x - e, y - e, z + e);
    const c = sdf(x - e, y + e, z - e), d = sdf(x + e, y + e, z + e);
    g[0] = a - b - c + d; g[1] = -a - b + c + d; g[2] = -a + b - c + d;
  };
  for (let v = 0; v < N; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    for (let it = 0; it < 2; it++) {
      const dd = sdf(x, y, z);
      grad(x, y, z);
      const l2 = (g[0] ** 2 + g[1] ** 2 + g[2] ** 2) / (4 * e) ** 2;
      if (l2 < 1e-8) break;
      const s = dd / l2 / (4 * e);
      x -= g[0] * s; y -= g[1] * s; z -= g[2] * s;
    }
    grad(x, y, z);
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    P[v * 3] = x; P[v * 3 + 1] = Math.max(0, y); P[v * 3 + 2] = z;
    NRM[v * 3] = g[0] / l; NRM[v * 3 + 1] = g[1] / l; NRM[v * 3 + 2] = g[2] / l;
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
    const fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
    const nxs = NRM[a * 3] + NRM[b * 3] + NRM[c * 3], nys = NRM[a * 3 + 1] + NRM[b * 3 + 1] + NRM[c * 3 + 1], nzs = NRM[a * 3 + 2] + NRM[b * 3 + 2] + NRM[c * 3 + 2];
    if (fx * nxs + fy * nys + fz * nzs < 0) { idx[t + 1] = c; idx[t + 2] = b; }
  }
  return { P, NRM, idx, N };
}

// Greutăți pe oase și pe părți (aceeași regulă pentru corp și haine, ca să se miște împreună).
function weights(P, N, J) {
  const segs = segments(J);
  const skinI = new Uint16Array(N * 4), skinW = new Float32Array(N * 4);
  const partA = new Uint8Array(N), partB = new Uint8Array(N), partW = new Float32Array(N);
  const hand = new Float32Array(N);
  const p = [0, 0, 0];
  for (let v = 0; v < N; v++) {
    p[0] = P[v * 3]; p[1] = P[v * 3 + 1]; p[2] = P[v * 3 + 2];
    const sc = segs.map((s) => ({ s, n: segDist(p, s) / s.r }));
    sc.sort((a, b) => a.n - b.n);
    const bw = {};
    for (const { s, n } of sc.slice(0, 3)) bw[s.bone] = (bw[s.bone] || 0) + Math.exp(-n * 7);
    const bones = Object.entries(bw).sort((a, b) => b[1] - a[1]).slice(0, 2);
    const bs = bones.reduce((a, [, w]) => a + w, 0);
    bones.forEach(([b, w], i) => { skinI[v * 4 + i] = +b; skinW[v * 4 + i] = w / bs; });
    if (bones.length === 1) skinW[v * 4] = 1;
    const pw = {};
    for (const { s, n } of sc.slice(0, 3)) pw[s.part] = (pw[s.part] || 0) + Math.exp(-n * 5);
    const parts = Object.entries(pw).sort((a, b) => b[1] - a[1]);
    partA[v] = +parts[0][0];
    partB[v] = parts[1] ? +parts[1][0] : +parts[0][0];
    partW[v] = parts[1] ? parts[1][1] / (parts[0][1] + parts[1][1]) : 0;
    let hz = 0;
    for (const { s, n } of sc.slice(0, 2)) if (s.zone === 'hand') hz += Math.exp(-n * 3);
    hand[v] = Math.min(1, hz);
  }
  return { skinI, skinW, partA, partB, partW, hand };
}

function toGeometry(THREE, m, w, extra = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(m.P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(m.NRM, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(w.skinI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w.skinW, 4));
  for (const [k, v] of Object.entries(extra)) geo.setAttribute(k, v);
  geo.setIndex(m.N > 65535 ? new THREE.Uint32BufferAttribute(m.idx, 1) : new THREE.Uint16BufferAttribute(m.idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

// ---------- Corpul + hainele, pentru un sex ('m' | 'f') ----------
export function buildBodyGeometry(THREE, sex = 'm', h = 0.0085) {
  const t0 = performance.now();
  const M = MODELS[sex] || MALE;
  const J = M.joints;
  const sdf = makeSDF(M);
  const m = surfaceNets(sdf, h, -0.012, 1.85);
  const w = weights(m.P, m.N, J);
  const N = m.N, P = m.P;
  const zone = new Float32Array(N * 3);      // palmă, gură, ochi
  const robotDark = new Float32Array(N);     // îmbinări mai închise la robot
  const jointPts = [];
  for (const s of [-1, 1]) for (const k of ['shoulder', 'elbow', 'wrist', 'knee', 'ankle', 'hip']) jointPts.push([s * J[k][0], J[k][1], J[k][2]]);
  jointPts.push([0, 1.49, 0]);
  for (let v = 0; v < N; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    zone[v * 3] = w.hand[v] * smooth(1.2, 1.13, y);
    zone[v * 3 + 1] = smooth(0.03, 0.012, Math.hypot(x, y - J.mouth[1], z - J.mouth[2])) * (z > 0.05 ? 1 : 0);
    const de = Math.min(Math.hypot(x - J.eye[0], y - J.eye[1], z - J.eye[2]), Math.hypot(x + J.eye[0], y - J.eye[1], z - J.eye[2]));
    zone[v * 3 + 2] = smooth(0.03, 0.014, de) * (z > 0.05 ? 1 : 0);
    let dj = 1;
    for (const q of jointPts) dj = Math.min(dj, Math.hypot(x - q[0], y - q[1], z - q[2]));
    robotDark[v] = smooth(0.045, 0.025, dj);
  }
  const geo = toGeometry(THREE, m, w, {
    aZone: new THREE.BufferAttribute(zone, 3),
    color: new THREE.BufferAttribute(new Float32Array(N * 3).fill(0.8), 3),
    aMR: new THREE.BufferAttribute(new Float32Array(N * 2), 2),
  });
  // hainele, ca suprafețe separate (cu tiv), legate de același schelet
  const clothes = {};
  for (const [name, c] of Object.entries(makeClothes(M, sdf))) {
    const cm = surfaceNets(c.sdf, h, c.y0, c.y1);
    if (!cm.N) continue;
    const cw = weights(cm.P, cm.N, J);
    clothes[name] = {
      geo: toGeometry(THREE, cm, cw, { aLevel: new THREE.BufferAttribute(new Float32Array(cm.N), 1) }),
      N: cm.N, partA: cw.partA, partB: cw.partB, partW: cw.partW, color: M.colors[name],
    };
  }
  return { sex, model: M, joints: J, scale: M.scale, geo, N, partA: w.partA, partB: w.partB, partW: w.partW, robotDark, clothes, ms: performance.now() - t0 };
}
