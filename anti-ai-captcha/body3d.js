/* ============================================================
   Manechinul 3D al profilului (Three.js, randat local).
   - se rotește prin tragere (mouse sau deget);
   - zone interactive: palmă/antebraț, gură, ochi (hover = highlight, click = zoom + animație);
   - fiecare zonă are tag-ul ei cu scorul și un panou cu statisticile ultimului test;
   - factorul de încredere transformă manechinul treptat: spre cyborg (încredere mică)
     sau spre om (încredere mare), parte cu parte.
   Expune window.Body3D = { mount(el, data, opts) } și emite evenimentul „body3d-ready”.
   ============================================================ */
import * as THREE from './vendor/three.module.min.js';
import { buildBodyGeometry, PARTS } from './bodymesh.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const fmt = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace('.', ',');
const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const TONE_LABEL = { human: 'Uman', unsure: 'Incert', bot: 'Robotic' };
const toneOf = (s) => (s >= 0.65 ? 'human' : s >= 0.4 ? 'unsure' : 'bot');

// ---------- Tween-uri simple ----------
class Tweens {
  constructor() { this.list = []; }
  add(dur, fn, { delay = 0, ease = easeInOut } = {}) {
    return new Promise((resolve) => {
      this.list.push({ t: -delay, dur: Math.max(0.0001, REDUCED ? dur * 0.4 : dur), fn, ease, resolve });
    });
  }
  wait(s) { return this.add(s, () => {}); }
  clear() { for (const tw of this.list) tw.resolve(false); this.list = []; }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const tw = this.list[i];
      tw.t += dt;
      if (tw.t < 0) continue;
      const k = clamp01(tw.t / tw.dur);
      tw.fn(tw.ease(k), k);
      if (k >= 1) { this.list.splice(i, 1); tw.resolve(true); }
    }
  }
}

// Culoarea irisului, din ce a măsurat camera la „Ochi viu” (nuanță, saturație, luminozitate).
// Camera spală culorile, deci saturația e ridicată ușor; griurile rămân gri.
function irisColor(eye) {
  if (!eye) return null;
  const gray = /gri|negru|închis/.test(eye.name || '') && (eye.sat || 0) < 0.12;
  const h = ((eye.hue ?? 30) % 360) / 360;
  const sat = gray ? 0.06 : Math.min(0.72, Math.max(0.28, (eye.sat || 0.2) * 2.2));
  const lum = Math.min(0.5, Math.max(0.2, (eye.lum || 0.4) * 0.72));
  return new THREE.Color().setHSL(h, sat, lum, THREE.SRGBColorSpace);
}

// ---------- Shadere ----------
// Particulele respirației (aburul).
function breathMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 600 }, uColor: { value: new THREE.Color('#dfeeff') } },
    vertexShader: `attribute float aSize; attribute float aAlpha; uniform float uScale; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
      gl_PointSize = aSize * uScale / max(0.05, -mv.z); vA = aAlpha; }`,
    fragmentShader: `uniform vec3 uColor; varying float vA;
      void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); float a = smoothstep(0.5, 0.0, d);
      gl_FragColor = vec4(uColor, a * a * vA); }`,
    transparent: true, depthWrite: false,
  });
}
// Liniile hologramei: apar progresiv (uReveal), cu o bandă de scanare.
function holoMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uReveal: { value: 0 }, uTime: { value: 0 }, uOpacity: { value: 1 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: `attribute float aT; varying float vT; void main(){ vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uReveal; uniform float uTime; uniform float uOpacity; uniform vec3 uColor; varying float vT;
      void main(){ float shown = 1.0 - smoothstep(uReveal - 0.015, uReveal + 0.015, vT);
      float band = exp(-pow((vT - uReveal) * 26.0, 2.0)) * step(0.001, uReveal) * (1.0 - step(1.05, uReveal));
      float fl = 0.82 + 0.18 * sin(uTime * 23.0 + vT * 47.0);
      vec3 col = uColor + band * vec3(0.7);
      gl_FragColor = vec4(col, (shown * 0.62 + band) * uOpacity * fl); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// ---------- Paletele celor trei stări ----------
const NEUTRAL = new THREE.Color('#d6d6d3');      // manechin (gri deschis, mat)
const ROBOT = new THREE.Color('#6d7682');
const ROBOT_DARK = new THREE.Color('#2a3038');
const CYAN = '#3fe0ff';

// ---------- Materialele corpului neted ----------
// Culoarea, metalicitatea și rugozitatea vin pe vârf: fiecare parte se transformă separat.
function bodyMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMR;\nvarying vec2 vMR;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMR = aMR;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMR;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMR.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMR.x;');
  };
  return m;
}
// Conturul zonelor pe același corp (skinned): doar vârfurile din zona activă se aprind.
function skinnedGlowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(CYAN) }, uZoneOp: { value: new THREE.Vector3() }, uThick: { value: 0.0035 } },
    vertexShader: `#include <common>
      #include <skinning_pars_vertex>
      attribute vec3 aZone; uniform vec3 uZoneOp; uniform float uThick;
      varying float vOp; varying vec3 vN; varying vec3 vV;
      void main(){
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        vOp = dot(aZone, uZoneOp);
        #include <begin_vertex>
        transformed += normal * uThick * step(0.002, vOp);
        #include <skinning_vertex>
        vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
        vN = normalize(normalMatrix * objectNormal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vOp; varying vec3 vN; varying vec3 vV;
      void main(){ if (vOp < 0.002) discard; float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
      gl_FragColor = vec4(uColor, (0.14 + 1.1 * f) * min(vOp, 1.0)); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// ============================================================
//  Construcția manechinului: o singură suprafață netedă, cu schelet
// ============================================================
// Hainele omului: suprafețe separate peste corp. La nivelul uman 0 stau ascunse în corp
// (împinse înăuntru pe normală) și „ies” pe măsură ce partea devine umană.
function clothMaterial(color, shoe) {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(color[0], color[1], color[2], THREE.SRGBColorSpace),
    roughness: shoe ? 0.45 : 0.88, metalness: 0, sheen: shoe ? 0 : 1, sheenRoughness: 0.55,
    sheenColor: new THREE.Color().setRGB(Math.min(1, color[0] + 0.25), Math.min(1, color[1] + 0.25), Math.min(1, color[2] + 0.3), THREE.SRGBColorSpace),
    clearcoat: shoe ? 0.4 : 0, clearcoatRoughness: 0.35,
  });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLevel;\nvarying float vLevel;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLevel = aLevel;\ntransformed -= normal * 0.014 * (1.0 - aLevel);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLevel;')
      .replace('void main() {', 'void main() {\n  if (vLevel < 0.02) discard;');
  };
  return m;
}

// ============================================================
//  Construcția manechinului: o singură suprafață netedă, cu schelet (masculin sau feminin)
// ============================================================
const BODY_CACHE = {};
function buildMannequin(sex = 'm') {
  if (!BODY_CACHE[sex]) BODY_CACHE[sex] = buildBodyGeometry(THREE, sex);
  const B = BODY_CACHE[sex];
  const J = B.joints;
  const fem = sex === 'f';
  const root = new THREE.Group();
  root.scale.setScalar(B.scale);
  const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const mir = (p, s) => [s * p[0], p[1], p[2]];

  // scheletul (în poziția de repaus oasele nu sunt rotite, deci local = diferența pozițiilor)
  const boneWorld = new Map();
  const bone = (parent, world) => {
    const b = new THREE.Bone();
    b.position.copy(V(world).sub(parent ? boneWorld.get(parent) : new THREE.Vector3()));
    if (parent) parent.add(b);
    boneWorld.set(b, V(world));
    return b;
  };
  const bRoot = bone(null, [0, 0, 0]);
  const bChest = bone(bRoot, J.chest);
  const bHead = bone(bChest, J.head);
  const bones = [bRoot, bChest, bHead];
  const arms = {};
  for (const [id, s] of [['armR', -1], ['armL', 1]]) {
    const sh = bone(bChest, mir(J.shoulder, s));
    const elbow = bone(sh, mir(J.elbow, s));
    const wrist = bone(elbow, mir(J.wrist, s));
    bones.push(sh, elbow, wrist);
    arms[id] = { sh, elbow, wrist, s };
  }
  const skeleton = new THREE.Skeleton(bones);
  const body = new THREE.SkinnedMesh(B.geo, bodyMaterial());
  body.add(bRoot);
  body.bind(skeleton);
  body.frustumCulled = false;
  root.add(body);
  const glowMat = skinnedGlowMaterial();
  const shell = new THREE.SkinnedMesh(B.geo, glowMat);
  shell.bind(skeleton, body.bindMatrix);
  shell.frustumCulled = false;
  shell.renderOrder = 5;
  root.add(shell);
  // hainele (tricou, pantaloni, pantofi), pe același schelet
  const clothes = [];
  for (const [name, c] of Object.entries(B.clothes)) {
    const cm = new THREE.SkinnedMesh(c.geo, clothMaterial(c.color, name === 'shoes'));
    cm.bind(skeleton, body.bindMatrix);
    cm.frustumCulled = false;
    root.add(cm);
    clothes.push({ mesh: cm, data: c, attr: c.geo.attributes.aLevel });
  }

  // obiecte atașate de oase, date în coordonate „lume” de repaus
  const onBone = (b, obj, world) => { obj.position.copy(V(world).sub(boneWorld.get(b))); b.add(obj); return obj; };
  const parts = {};
  for (const id of PARTS) parts[id] = { accList: [] };
  const accMat = (color = CYAN, intensity = 1.6) => new THREE.MeshStandardMaterial({
    color: '#11161c', emissive: new THREE.Color(color), emissiveIntensity: intensity, metalness: 0.6, roughness: 0.3, transparent: true, opacity: 0,
  });
  const metalMat = () => new THREE.MeshStandardMaterial({ color: '#3a424d', metalness: 0.9, roughness: 0.25, transparent: true, opacity: 0 });
  const acc = (partId, b, geo, material, world, opts = {}) => {
    const m = new THREE.Mesh(geo, material);
    if (opts.rot) m.rotation.set(...opts.rot);
    if (opts.scale) m.scale.set(...opts.scale);
    onBone(b, m, world);
    m.visible = false;
    parts[partId].accList.push(m);
    return m;
  };
  const RING = [Math.PI / 2, 0, 0];
  const torus = (r, t) => new THREE.TorusGeometry(r, t, 10, 48);

  // accesorii robot: trunchi
  acc('torso', bChest, new THREE.CylinderGeometry(0.03, 0.03, 0.012, 32), accMat(CYAN, 2.4), [0, 1.37, 0.104], { rot: RING });
  acc('torso', bChest, torus(0.046, 0.0045), accMat(CYAN, 1.2), [0, 1.37, 0.102]);
  acc('torso', bChest, torus(1, 0.012), accMat(CYAN, 0.8), [0, 1.18, 0], { rot: RING, scale: [0.129, 0.093, 0.4] });
  acc('torso', bChest, torus(1, 0.012), accMat(CYAN, 0.8), [0, 1.27, 0], { rot: RING, scale: [0.137, 0.096, 0.4] });
  // cap: vizieră roșie, discuri la urechi, cusătură
  const visor = acc('head', bHead, new THREE.CylinderGeometry(0.1, 0.1, 0.022, 48, 1, true, -0.95, 1.9), accMat('#ff3347', 2.2), [0, 1.708, 0.0], { scale: fem ? [0.83, 1, 0.97] : [0.86, 1, 1.0] });
  visor.material.side = THREE.DoubleSide;
  for (const s of [-1, 1]) {
    acc('head', bHead, new THREE.CylinderGeometry(0.024, 0.024, 0.012, 28), metalMat(), [s * 0.086, 1.7, 0], { rot: [0, 0, Math.PI / 2] });
    acc('head', bHead, torus(0.019, 0.003), accMat(CYAN, 1.8), [s * 0.093, 1.7, 0], { rot: [0, Math.PI / 2, 0] });
  }
  acc('head', bHead, torus(1, 0.012), accMat(CYAN, 0.9), [0, 1.765, -0.005], { rot: [Math.PI / 2 + 0.25, 0, 0], scale: [0.074, 0.088, 0.4] });
  // brațe
  for (const [id, A] of Object.entries(arms)) {
    const s = A.s;
    const fa = (k, dz = 0) => [J.elbow[0] + (J.wrist[0] - J.elbow[0]) * k, J.elbow[1] + (J.wrist[1] - J.elbow[1]) * k, J.elbow[2] + (J.wrist[2] - J.elbow[2]) * k + dz];
    acc(id, A.sh, torus(fem ? 0.038 : 0.047, 0.005), accMat(), mir([J.shoulder[0] + 0.005, J.shoulder[1] - 0.04, J.shoulder[2]], s), { rot: RING });
    acc(id, A.elbow, torus(fem ? 0.033 : 0.04, 0.0055), accMat(), mir(J.elbow, s), { rot: RING });
    acc(id, A.elbow, torus(fem ? 0.029 : 0.036, 0.0045), accMat(), mir(fa(0.48), s), { rot: RING });
    acc(id, A.wrist, torus(fem ? 0.024 : 0.028, 0.005), accMat(), mir(J.wrist, s), { rot: RING });
    acc(id, A.elbow, new THREE.CylinderGeometry(0.007, 0.007, 0.19, 12), metalMat(), mir(fa(0.5, fem ? 0.04 : 0.047), s), { rot: [0, 0, s * 0.15] });
  }
  // picioare (oasele lor sunt fixe)
  for (const [id, s] of [['legR', -1], ['legL', 1]]) {
    acc(id, bRoot, torus(fem ? 0.086 : 0.082, 0.006), accMat(), [s * J.hip[0], 0.86, 0], { rot: RING });
    acc(id, bRoot, torus(fem ? 0.049 : 0.053, 0.006), accMat(), [s * J.knee[0], 0.51, 0.012], { rot: RING });
    acc(id, bRoot, torus(fem ? 0.043 : 0.047, 0.005), accMat(), [s * (J.knee[0] + 0.003), 0.3, -0.006], { rot: RING });
    acc(id, bRoot, torus(fem ? 0.032 : 0.035, 0.005), accMat(), [s * J.ankle[0], 0.1, -0.006], { rot: RING });
    acc(id, bRoot, new THREE.CylinderGeometry(0.008, 0.008, 0.3, 12), metalMat(), [s * 0.135, 0.3, 0.03]);
  }

  // ochi (în orbite, discreți la manechin; iris și pupilă apar la om sau robot)
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: NEUTRAL.clone(), roughness: 0.55, clearcoat: 0, clearcoatRoughness: 0.1 });
  const irisMat = new THREE.MeshStandardMaterial({ color: '#4f6a3a', roughness: 0.4, emissive: new THREE.Color('#ff2a3d'), emissiveIntensity: 0, transparent: true, opacity: 0 });
  const pupilMat = new THREE.MeshBasicMaterial({ color: '#0b0b0d', transparent: true, opacity: 0 });
  const eyes = [];
  for (const s of [-1, 1]) {
    const g = onBone(bHead, new THREE.Group(), [s * J.eye[0], J.eye[1], J.eye[2]]);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(fem ? 0.0132 : 0.0135, 24, 16), eyeMat);
    g.add(ball);
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.0062, 32), irisMat);
    iris.position.z = 0.0134;
    g.add(iris);
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.003, 24), pupilMat);
    pupil.position.z = 0.0136;
    g.add(pupil);
    eyes.push({ group: g, ball, iris, pupil });
  }
  // buze (apar doar la stadiul uman; animate la expirație)
  const lipMat = new THREE.MeshStandardMaterial({ color: fem ? '#b9505c' : '#b5675c', roughness: 0.4, transparent: true, opacity: 0 });
  const lips = onBone(bHead, new THREE.Mesh(new THREE.TorusGeometry(fem ? 0.0135 : 0.0145, fem ? 0.0048 : 0.0042, 10, 32), lipMat), [0, J.mouth[1], J.mouth[2] - 0.004]);
  lips.scale.set(1, 0.42, 0.55);
  // sprâncene
  const browMat = new THREE.MeshStandardMaterial({ color: '#3a2a20', roughness: 0.9, transparent: true, opacity: 0 });
  const brows = [-1, 1].map((s) => {
    const b = onBone(bHead, new THREE.Mesh(new THREE.CapsuleGeometry(0.003, 0.02, 4, 8), browMat), [s * 0.032, 1.738, 0.095]);
    b.rotation.set(0, 0, Math.PI / 2 + s * 0.12);
    return b;
  });
  // păr
  const hairMat = new THREE.MeshStandardMaterial({ color: fem ? '#4a2c1d' : '#3b2a1f', roughness: 0.8, transparent: true, opacity: 0, side: THREE.DoubleSide });
  const hair = onBone(bHead, new THREE.Group(), [0, 1.712, -0.008]);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat);
  cap.scale.set(0.085, 0.112, 0.1);
  cap.rotation.x = -0.14;
  hair.add(cap);
  const back = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, Math.PI * 1.05, Math.PI * 0.9, 0.25, Math.PI * 0.52), hairMat);
  back.scale.set(0.084, 0.108, 0.098);
  back.position.y = -0.006;
  hair.add(back);
  if (fem) {
    // păr lung: cade pe spate până sub umeri, plus șuvițe laterale
    cap.scale.set(0.083, 0.11, 0.098);
    const long = new THREE.Mesh(new THREE.CapsuleGeometry(1, 1, 8, 24), hairMat);
    long.scale.set(0.088, 0.1, 0.05);
    long.position.set(0, -0.1, -0.055);
    hair.add(long);
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.CapsuleGeometry(1, 1, 6, 16), hairMat);
      side.scale.set(0.022, 0.075, 0.035);
      side.position.set(sx * 0.07, -0.07, -0.012);
      side.rotation.z = sx * -0.08;
      hair.add(side);
    }
  }
  hair.visible = false;

  // ținte invizibile pentru click / hover
  const proxies = [];
  const proxy = (b, zone, geo, world, opts = {}) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false }));
    if (opts.scale) m.scale.set(...opts.scale);
    if (opts.quat) m.quaternion.copy(opts.quat);
    onBone(b, m, world);
    m.userData.zone = zone;
    proxies.push(m);
  };
  for (const A of Object.values(arms)) {
    const e = V(mir(J.elbow, A.s)), f = V(mir(J.finger, A.s));
    const dir = f.clone().sub(e);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    proxy(A.elbow, 'hand', new THREE.CapsuleGeometry(0.058, len - 0.05, 4, 10), e.clone().lerp(f, 0.5).toArray(), { quat: q });
  }
  proxy(bHead, 'mouth', new THREE.SphereGeometry(0.03, 12, 8), [0, J.mouth[1], 0.085]);
  proxy(bHead, 'eyes', new THREE.SphereGeometry(1, 12, 8), [0, 1.707, 0.085], { scale: [0.068, 0.024, 0.03] });

  // ancore pentru etichete și cameră
  const anchors = {
    eyes: onBone(bHead, new THREE.Object3D(), [0, 1.71, 0.1]),
    mouth: onBone(bHead, new THREE.Object3D(), [0, J.mouth[1], J.mouth[2] + 0.007]),
    eyeR: eyes[0].group,
    hand: onBone(arms.armR.wrist, new THREE.Object3D(), mir([J.wrist[0] + 0.008, J.wrist[1] - 0.065, J.wrist[2] + 0.008], -1)),
    forearm: onBone(arms.armR.elbow, new THREE.Object3D(), mir([(J.elbow[0] + J.wrist[0]) / 2, (J.elbow[1] + J.wrist[1]) / 2, (J.elbow[2] + J.wrist[2]) / 2], -1)),
  };

  // ---------- transformarea pe vârfuri ----------
  const col = B.geo.attributes.color, mr = B.geo.attributes.aMR;
  // la om, corpul e piele (hainele sunt piese separate deasupra)
  const SK = new THREE.Color().setRGB(0.85, 0.63, 0.5, THREE.SRGBColorSpace);
  const nC = NEUTRAL, rC = ROBOT, dC = ROBOT_DARK;
  let lastKey = '';
  let eyeCol = null; // culoarea ochilor utilizatorului (după testul „Ochi viu”)
  const setEyeColor = (c) => { eyeCol = c || null; };
  function applyLevels(lv) {
    const pv = PARTS.map((id) => lv[id] || 0);
    const key = pv.map((x) => x.toFixed(3)).join(',') + (lv.hair || 0).toFixed(3);
    if (key !== lastKey) {
      lastKey = key;
      const C = col.array, R = mr.array;
      for (let v = 0; v < B.N; v++) {
        const w = B.partW[v];
        const val = pv[B.partA[v]] * (1 - w) + pv[B.partB[v]] * w;
        const r = val < 0 ? -val : 0, h = val > 0 ? val : 0;
        const dk = B.robotDark[v];
        for (let c = 0; c < 3; c++) {
          const n = c === 0 ? nC.r : c === 1 ? nC.g : nC.b;
          const rb = (c === 0 ? rC.r : c === 1 ? rC.g : rC.b) * (1 - dk) + (c === 0 ? dC.r : c === 1 ? dC.g : dC.b) * dk;
          let x = n + (rb - n) * r;
          x += ((c === 0 ? SK.r : c === 1 ? SK.g : SK.b) - x) * h;
          C[v * 3 + c] = x;
        }
        R[v * 2] = 0.88 * r;
        R[v * 2 + 1] = 0.6 + (0.26 - 0.6) * r + (0.5 - 0.6) * h;
      }
      col.needsUpdate = true;
      mr.needsUpdate = true;
      // hainele ies treptat pe părțile care devin umane
      for (const cl of clothes) {
        const d = cl.data, L = cl.attr.array;
        for (let v = 0; v < d.N; v++) {
          // haina apare dacă oricare dintre cele două părți vecine e umană (fără goluri la îmbinări)
          const val = d.partW[v] > 0.3 ? Math.max(pv[d.partA[v]], pv[d.partB[v]]) : pv[d.partA[v]];
          const t = clamp01((val - 0.15) / 0.6);
          L[v] = t * t * (3 - 2 * t);
        }
        cl.attr.needsUpdate = true;
      }
    }
    for (const id of PARTS) {
      const r = clamp01(-(lv[id] || 0));
      for (const a of parts[id].accList) {
        a.material.opacity = r;
        a.visible = r > 0.01;
        if (!a.userData.base) a.userData.base = a.scale.clone();
        a.scale.copy(a.userData.base).multiplyScalar(lerp(0.7, 1, easeOut(r)));
      }
    }
    // capul: ochi, buze, sprâncene, păr
    const head = lv.head || 0, hu = clamp01(head), ro = clamp01(-head);
    eyeMat.color.copy(NEUTRAL).lerp(new THREE.Color('#eee9e2'), hu).lerp(new THREE.Color('#1a1d22'), ro);
    eyeMat.clearcoat = hu + ro * 0.6;
    eyeMat.roughness = lerp(0.55, 0.2, Math.max(hu, ro));
    irisMat.opacity = pupilMat.opacity = clamp01(Math.max(hu, ro) * 2);
    irisMat.color.copy(eyeCol || new THREE.Color('#4f6a3a')).lerp(new THREE.Color('#1a1d22'), ro);
    irisMat.emissiveIntensity = 1.6 * ro;
    lipMat.opacity = clamp01((hu - 0.2) / 0.5);
    lips.visible = lipMat.opacity > 0.01;
    browMat.opacity = clamp01((hu - 0.3) / 0.5);
    brows.forEach((b) => { b.visible = browMat.opacity > 0.01; });
    const hr = lv.hair || 0;
    hairMat.opacity = clamp01(hr * 1.4);
    hair.visible = hr > 0.01;
    hair.scale.setScalar(lerp(0.92, 1, easeOut(hr)));
  }
  const ZI = { hand: 'x', mouth: 'y', eyes: 'z' };
  const setGlow = (zid, o) => { glowMat.uniforms.uZoneOp.value[ZI[zid]] = o; };

  return {
    root, proxies, anchors, eyes, lips, applyLevels, setGlow, setEyeColor, sex,
    joints: { chest: bChest, head: bHead, arms },
  };
}

// Ordinea în care se transformă părțile: spre cyborg, respectiv spre om.
const CYBORG_ORDER = ['armR', 'legL', 'head', 'armL', 'legR', 'torso'];
const HUMAN_ORDER = ['armR', 'armL', 'legL', 'legR', 'torso', 'head', 'hair'];
const PART_NAMES = { armR: 'brațul drept', armL: 'brațul stâng', legL: 'piciorul stâng', legR: 'piciorul drept', torso: 'trunchiul', head: 'capul', hair: 'părul' };

function morphLevels(trust) {
  const cyb = clamp01((0.47 - trust) / 0.37);
  const hum = clamp01((trust - 0.53) / 0.37);
  const v = {};
  CYBORG_ORDER.forEach((id, i) => { v[id] = -clamp01(cyb * CYBORG_ORDER.length - i); });
  HUMAN_ORDER.forEach((id, i) => { const h = clamp01(hum * HUMAN_ORDER.length - i); if (h > 0) v[id] = h; });
  return v;
}

// ---------- Forma hologramei respirației (un „corp” din linii) ----------
function plumeGeometry(len, width, seed) {
  const pts = [], ts = [];
  const nz = (a, s) => 0.55 * Math.sin(3 * a + 5.3 * s + seed) + 0.3 * Math.sin(5 * a - 7.1 * s + 2 * seed) + 0.15 * Math.sin(9 * a + 11 * s);
  const P = (s, a) => {
    const rad = (0.012 + width * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.02) * 0.94), 0.85)) * (1 + 0.13 * nz(a, s));
    return new THREE.Vector3(Math.cos(a) * rad, Math.sin(a) * rad * 0.82 + 0.05 * s * s * len, s * len);
  };
  const push = (a, b, t1, t2) => { pts.push(a, b); ts.push(t1, t2); };
  const RINGS = 18, SEG = 72, MER = 14, MSEG = 40;
  for (let i = 1; i < RINGS; i++) {
    const s = i / RINGS;
    for (let j = 0; j < SEG; j++) {
      const a1 = (j / SEG) * Math.PI * 2, a2 = ((j + 1) / SEG) * Math.PI * 2;
      push(P(s, a1), P(s, a2), s, s);
    }
  }
  for (let j = 0; j < MER; j++) {
    const a = (j / MER) * Math.PI * 2;
    for (let i = 0; i < MSEG; i++) {
      const s1 = i / MSEG, s2 = (i + 1) / MSEG;
      push(P(s1, a), P(s2, a), s1, s2);
    }
  }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  g.setAttribute('aT', new THREE.Float32BufferAttribute(ts, 1));
  return g;
}

// ============================================================
//  Irisul văzut de aproape (animația de la ochi), desenat pe canvas 2D
// ============================================================
function makeIrisPainter(seed = 7) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const fibers = Array.from({ length: 520 }, () => ({
    a: rnd() * Math.PI * 2, l0: rnd() * 0.15, l1: 0.55 + rnd() * 0.45, w: 0.4 + rnd() * 1.4,
    al: 0.15 + rnd() * 0.5, bend: (rnd() - 0.5) * 0.18, hue: rnd(),
  }));
  const crypts = Array.from({ length: 26 }, () => ({ a: rnd() * Math.PI * 2, r: 0.35 + rnd() * 0.4, s: 0.03 + rnd() * 0.05 }));
  return function paint(ctx, cx, cy, R, pupil, o) {
    const robot = o.robot;
    // sclera + umbră
    const sc = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.9);
    sc.addColorStop(0, robot ? '#20262e' : '#efe9e1');
    sc.addColorStop(0.45, robot ? '#161b21' : '#b9aca0');
    sc.addColorStop(1, 'rgba(8,10,14,0)');
    ctx.fillStyle = sc;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.9, 0, Math.PI * 2); ctx.fill();
    // irisul
    const pr = R * pupil;
    const ig = ctx.createRadialGradient(cx, cy, pr, cx, cy, R);
    if (robot) { ig.addColorStop(0, '#ff3b4a'); ig.addColorStop(0.25, '#7a1020'); ig.addColorStop(0.6, '#2a2f37'); ig.addColorStop(1, '#0e1115'); }
    else if (o.color) {
      // irisul utilizatorului: centru mai cald și luminos, margine închisă
      const c = o.color, css = (k, mix = null) => {
        let r = c.r, g = c.g, b = c.b;
        if (mix) { r += (mix[0] - r) * mix[3]; g += (mix[1] - g) * mix[3]; b += (mix[2] - b) * mix[3]; }
        return `rgb(${Math.round(255 * Math.min(1, r * k))},${Math.round(255 * Math.min(1, g * k))},${Math.round(255 * Math.min(1, b * k))})`;
      };
      ig.addColorStop(0, css(1.35, [0.83, 0.6, 0.29, 0.45]));
      ig.addColorStop(0.3, css(1.15));
      ig.addColorStop(0.65, css(0.85));
      ig.addColorStop(1, css(0.35));
    }
    else { ig.addColorStop(0, '#d39a4a'); ig.addColorStop(0.28, '#9a6a34'); ig.addColorStop(0.62, '#5d6b47'); ig.addColorStop(1, '#25301f'); }
    ctx.fillStyle = ig;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    if (robot) {
      // inele metalice concentrice + lamele de diafragmă
      for (let k = 0; k < 6; k++) {
        ctx.strokeStyle = `rgba(160,175,190,${0.12 + 0.06 * k})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(cx, cy, pr + (R - pr) * (k + 1) / 7, 0, Math.PI * 2); ctx.stroke();
      }
      const blades = 9;
      ctx.fillStyle = '#05070a';
      ctx.beginPath();
      for (let i = 0; i <= blades; i++) {
        const a = (i / blades) * Math.PI * 2 + o.t * 0.2;
        const x = cx + Math.cos(a) * pr, y = cy + Math.sin(a) * pr;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,60,75,0.65)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < blades; i++) {
        const a = (i / blades) * Math.PI * 2 + o.t * 0.2;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * pr, cy + Math.sin(a) * pr);
        ctx.lineTo(cx + Math.cos(a + 0.9) * (pr + (R - pr) * 0.55), cy + Math.sin(a + 0.9) * (pr + (R - pr) * 0.55)); ctx.stroke();
      }
    } else {
      // fibrele stromei (se întind când pupila se schimbă)
      ctx.lineCap = 'round';
      for (const f of fibers) {
        const r0 = pr + (R - pr) * f.l0, r1 = pr + (R - pr) * f.l1;
        const a2 = f.a + f.bend;
        const mr = (r0 + r1) / 2;
        ctx.strokeStyle = f.hue > 0.7 ? `rgba(240,200,140,${f.al})` : f.hue > 0.35 ? `rgba(120,80,40,${f.al})` : `rgba(40,50,30,${f.al})`;
        ctx.lineWidth = f.w * R / 260;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(f.a) * r0, cy + Math.sin(f.a) * r0);
        ctx.quadraticCurveTo(cx + Math.cos(f.a + f.bend * 2) * mr, cy + Math.sin(f.a + f.bend * 2) * mr, cx + Math.cos(a2) * r1, cy + Math.sin(a2) * r1);
        ctx.stroke();
      }
      for (const c of crypts) {
        const rr = pr + (R - pr) * c.r;
        ctx.fillStyle = 'rgba(30,20,12,0.35)';
        ctx.beginPath(); ctx.ellipse(cx + Math.cos(c.a) * rr, cy + Math.sin(c.a) * rr, R * c.s, R * c.s * 0.5, c.a, 0, Math.PI * 2); ctx.fill();
      }
      // colereta
      ctx.strokeStyle = 'rgba(235,190,120,0.5)';
      ctx.lineWidth = R / 90;
      ctx.beginPath();
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * Math.PI * 2;
        const rr = pr * 1.55 + R * 0.025 * Math.sin(a * 11);
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      // pupila
      const pg = ctx.createRadialGradient(cx, cy, pr * 0.75, cx, cy, pr * 1.06);
      pg.addColorStop(0, '#040405'); pg.addColorStop(1, 'rgba(4,4,5,0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(cx, cy, pr * 1.06, 0, Math.PI * 2); ctx.fill();
    }
    // inelul limbal
    ctx.strokeStyle = robot ? 'rgba(255,60,75,0.5)' : 'rgba(20,24,16,0.85)';
    ctx.lineWidth = R * 0.05;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.985, 0, Math.PI * 2); ctx.stroke();
    // reflexe
    ctx.fillStyle = `rgba(255,255,255,${0.55 + 0.4 * o.flash})`;
    ctx.beginPath(); ctx.ellipse(cx - R * 0.34, cy - R * 0.38, R * 0.11, R * 0.07, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath(); ctx.arc(cx + R * 0.28, cy + R * 0.3, R * 0.035, 0, Math.PI * 2); ctx.fill();
  };
}

// ============================================================
//  Montarea scenei
// ============================================================
function mount(host, data, opts = {}) {
  host.classList.add('b3');
  host.replaceChildren();
  const canvas = el('canvas', 'b3-canvas');
  canvas.setAttribute('aria-label', 'Manechin 3D al profilului: trage pentru a-l roti, apasă pe ochi, gură sau antebraț');
  const tagLayer = el('div', 'b3-tags');
  const eyeCanvas = el('canvas', 'b3-eye');
  eyeCanvas.hidden = true;
  const hud = el('div', 'b3-hud');
  const back = el('button', 'b3-back', '← Înapoi la corp');
  back.type = 'button';
  back.hidden = true;
  const hint = el('div', 'b3-hint', opts.onStartTest ? 'Trage pentru a roti · apasă pe ochi, gură sau palmă pentru testul acelei zone' : 'Trage pentru a roti · apasă pe ochi, gură sau palmă ca să vezi zona');
  const ctaWrap = el('div', 'b3-cta');
  ctaWrap.hidden = true;
  const panel = el('aside', 'b3-panel');
  panel.hidden = true;
  const zoneToggle = el('button', 'b3-toggle on', 'Zone');
  zoneToggle.type = 'button';
  zoneToggle.title = 'Arată sau ascunde etichetele zonelor';
  // masculin / feminin (salvat pe cont de pagina care montează scena)
  const sexToggle = el('div', 'b3-sex');
  sexToggle.setAttribute('role', 'group');
  sexToggle.setAttribute('aria-label', 'Manechin masculin sau feminin');
  const sexBtns = {};
  for (const [k, label, title] of [['m', '♂', 'Masculin'], ['f', '♀', 'Feminin']]) {
    const b = el('button', 'b3-sex-b', label);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', () => setSex(k));
    sexBtns[k] = b;
    sexToggle.append(b);
  }
  // panourile laterale (date de profil), umplute de pagină
  const dockL = el('div', 'b3-dock b3-dock-l');
  const dockR = el('div', 'b3-dock b3-dock-r');
  const slotR = el('div', 'b3-slot');
  if (!opts.docks) dockL.hidden = dockR.hidden = true;
  else { host.classList.add('b3-full'); dockR.append(slotR); }
  // acțiunea principală (ex. „Începe verificarea”), jos pe centru
  const go = el('button', 'b3-go');
  go.type = 'button';
  go.hidden = !opts.primary;
  if (opts.primary) { go.textContent = opts.primary.label; go.addEventListener('click', () => opts.primary.onClick()); }
  // acțiune secundară opțională, sub cea principală (ex. „Înapoi la bancă”)
  let goSecondary = null;
  if (opts.secondary) {
    goSecondary = el('button', 'b3-go2', opts.secondary.label);
    goSecondary.type = 'button';
    goSecondary.addEventListener('click', () => opts.secondary.onClick());
    host.classList.add('b3-has-go2');
  }
  // buton rapid pentru test aleatoriu (când nu există panourile laterale sau pe mobil)
  let randBtn = null;
  if (opts.onRandomTest && !opts.docks) {
    randBtn = el('button', 'b3-rand', '🎲 Test aleatoriu');
    randBtn.type = 'button';
    randBtn.addEventListener('click', () => opts.onRandomTest());
  }
  // pe ecrane înguste panourile laterale se deschid peste scenă
  const dockBtn = el('button', 'b3-dockbtn', 'Profil');
  dockBtn.type = 'button';
  dockBtn.hidden = !opts.docks;
  // pe telefon, „Profil” arată ambele panouri într-o singură coloană care se derulează
  dockBtn.addEventListener('click', () => {
    const open = !host.classList.contains('docks-open');
    host.classList.toggle('docks-open', open);
    dockBtn.textContent = open ? '× Închide' : 'Profil';
    if (open) { dockL.append(dockR); dockL.scrollTop = 0; } else host.insertBefore(dockR, dockL.nextSibling);
  });
  host.append(canvas, eyeCanvas, tagLayer, dockL, dockR, hud, zoneToggle, sexToggle, dockBtn, go, ...(goSecondary ? [goSecondary] : []), ...(randBtn ? [randBtn] : []), back, hint, ctaWrap, panel);
  if (opts.intro) { host.classList.add('b3-intro'); setTimeout(() => host.classList.remove('b3-intro'), 1800); }
  // la încărcare: o linie de scanare urcă de la picioare la cap
  const scanUp = el('div', 'b3-scanup');
  host.append(scanUp);
  setTimeout(() => scanUp.remove(), 2000);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    host.replaceChildren(el('div', 'b3-fallback', 'Browserul nu poate afișa grafică 3D (WebGL). Statisticile rămân disponibile mai jos.'));
    return { update() {}, focus() {}, dispose() {} };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
  scene.add(new THREE.HemisphereLight('#cfe6ff', '#1a1f28', 0.9));
  const key = new THREE.DirectionalLight('#fff4e6', 2.2);
  key.position.set(2.2, 3.2, 3);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#5fd8ff', 1.6);
  rim.position.set(-3, 2.2, -2.5);
  scene.add(rim);
  const fill = new THREE.DirectionalLight('#ffffff', 0.5);
  fill.position.set(-2, 0.5, 3);
  scene.add(fill);
  const flashLight = new THREE.PointLight('#ffffff', 0, 2, 2);
  scene.add(flashLight);

  // podeaua: grilă polară + umbră moale + inel de scanare
  const floor = new THREE.Group();
  scene.add(floor);
  const grid = new THREE.PolarGridHelper(1.3, 24, 6, 96, '#2b6c80', '#1c3440');
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  floor.add(grid);
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  floor.add(shadow);
  // radar biometric 2080: inele concentrice care se pierd în ceață + o rază care mătură podeaua
  scene.fog = new THREE.FogExp2('#0b1119', 0.085);
  for (const [r, o] of [[1.7, 0.22], [2.2, 0.14], [2.8, 0.08]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.004, r, 128), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.001;
    floor.add(ring);
  }
  const sweep = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48, 0, 0.55), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  sweep.rotation.x = -Math.PI / 2;
  sweep.position.y = 0.0015;
  floor.add(sweep);
  const scanRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.0025, 6, 96), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  scanRing.rotation.x = Math.PI / 2;
  scene.add(scanRing);

  let sex = opts.sex === 'f' ? 'f' : 'm';
  let M = buildMannequin(sex);
  scene.add(M.root);

  // contururi pentru zone (pe același corp, prin shader)
  const glow = { hand: { level: 0, target: 0 }, mouth: { level: 0, target: 0 }, eyes: { level: 0, target: 0 } };

  // ---------- Stare ----------
  const tweens = new Tweens();
  const S = {
    data, rotY: 0.35, rotVel: 0, dragging: false, lastInteract: performance.now(), focus: null, busy: false,
    trustShown: 0.5, levels: {}, showTags: true, panelShift: 0, panelShiftTarget: 0, hover: null,
    cam: { pos: new THREE.Vector3(), target: new THREE.Vector3() },
    eye: null, breath: null, holo: null, taps: [], armRaise: 0, mouthOpen: 0,
  };
  M.root.rotation.y = S.rotY;

  function overviewCam() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    const aspect = w / h;
    // Ecran vertical (telefon): corpul (1,82 m) umple aproape toată înălțimea; lățimea e limitată de brațe.
    const portrait = aspect < 0.8;
    const fit = portrait ? Math.max(2.12, 0.8 / Math.max(0.3, aspect)) : Math.max(2.0, 0.95 / Math.max(0.3, aspect));
    const dist = (fit / 2) / Math.tan(THREE.MathUtils.degToRad(15));
    // pe telefon corpul stă puțin mai sus: jos e bara cu factorul de încredere
    return { pos: new THREE.Vector3(0, portrait ? 0.95 : 1.08, dist), target: new THREE.Vector3(0, portrait ? 0.86 : 0.95, 0) };
  }
  const ov = overviewCam();
  S.cam.pos.copy(ov.pos);
  S.cam.target.copy(ov.target);

  // ---------- Dimensiuni ----------
  let W = 1, H = 1;
  function resize() {
    W = Math.max(1, host.clientWidth);
    H = Math.max(1, host.clientHeight);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    eyeCanvas.width = Math.round(W * renderer.getPixelRatio());
    eyeCanvas.height = Math.round(H * renderer.getPixelRatio());
    if (S.breath) S.breath.mat.uniforms.uScale.value = (H * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(15)));
    if (!S.focus) { const o = overviewCam(); S.cam.pos.copy(o.pos); S.cam.target.copy(o.target); }
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();
  const wide = () => W >= 760;

  // ---------- HUD: factorul de încredere ----------
  function renderHud() {
    const d = S.data;
    const t = d.trust;
    const lv = morphLevels(t);
    const robo = Object.entries(lv).filter(([, v]) => v <= -0.5).map(([k]) => PART_NAMES[k]);
    const hum = Object.entries(lv).filter(([, v]) => v >= 0.5).map(([k]) => PART_NAMES[k]);
    const state = robo.length ? `Cyborg · ${robo.length} ${robo.length === 1 ? 'parte robotică' : 'părți robotice'}`
      : hum.length ? `Uman · ${hum.length} ${hum.length === 1 ? 'parte umanizată' : 'părți umanizate'}` : 'Manechin neutru';
    hud.replaceChildren();
    const top = el('div', 'b3-hud-row');
    top.append(el('span', 'b3-k', 'Factor de încredere'), el('b', 'b3-v', String(Math.round(t * 100))));
    const bar = el('div', 'b3-trust');
    const mark = el('i');
    mark.style.left = `${t * 100}%`;
    bar.append(mark);
    const lbl = el('div', 'b3-trust-l');
    lbl.append(el('span', '', 'Cyborg'), el('span', '', 'Manechin'), el('span', '', 'Om'));
    hud.append(top, bar, lbl, el('div', 'b3-state', state));
    if (d.demo) hud.append(el('div', 'b3-demo', 'Date demo'));
    hud.title = robo.length ? `Părți robotice: ${robo.join(', ')}` : hum.length ? `Părți umanizate: ${hum.join(', ')}` : 'Fă teste ca să vezi în ce se transformă.';
  }

  // ---------- Tag-uri ----------
  const TAG_ANCHOR = { get eyes() { return M.anchors.eyes; }, get mouth() { return M.anchors.mouth; }, get hand() { return M.anchors.hand; } };
  const TAG_NORMAL = { eyes: new THREE.Vector3(0, 0, 1), mouth: new THREE.Vector3(0, 0, 1), hand: new THREE.Vector3(-0.7, 0, 0.7) };
  const tags = {};
  function renderTags() {
    tagLayer.replaceChildren();
    for (const zid of ['eyes', 'mouth', 'hand']) {
      const z = S.data.zones[zid];
      const t = el('button', 'b3-tag');
      t.type = 'button';
      const tone = z.has ? toneOf(z.score) : 'none';
      t.dataset.tone = tone;
      const dot = el('span', 'b3-dot');
      const line = el('span', 'b3-line');
      const pill = el('span', 'b3-pill');
      pill.append(el('span', 'b3-pn', z.short), el('span', 'b3-ps', z.has ? String(Math.round(z.score * 100)) : '—'));
      t.append(dot, line, pill);
      t.setAttribute('aria-label', `${z.name}: ${z.has ? `scor ${Math.round(z.score * 100)} din 100` : 'netestat'}. Deschide detaliile.`);
      t.addEventListener('pointerenter', () => { S.hover = zid; });
      t.addEventListener('pointerleave', () => { if (S.hover === zid) S.hover = null; });
      t.addEventListener('click', (e) => { e.stopPropagation(); focusZone(zid); });
      tagLayer.append(t);
      tags[zid] = t;
    }
  }
  const tmpV = new THREE.Vector3(), tmpN = new THREE.Vector3(), camDir = new THREE.Vector3();
  function placeTags() {
    const vis = S.showTags && !S.focus;
    tagLayer.classList.toggle('off', !vis);
    if (!vis) return;
    for (const [zid, t] of Object.entries(tags)) {
      const a = TAG_ANCHOR[zid];
      a.getWorldPosition(tmpV);
      tmpN.copy(TAG_NORMAL[zid]).applyQuaternion(M.root.quaternion);
      camDir.copy(camera.position).sub(tmpV).normalize();
      const facing = tmpN.dot(camDir);
      tmpV.project(camera);
      const x = (tmpV.x * 0.5 + 0.5) * W, y = (-tmpV.y * 0.5 + 0.5) * H;
      let left = zid === 'hand' ? x < W * 0.5 + 40 : zid === 'mouth';
      // eticheta nu iese din ecran: dacă nu încape pe o parte, trece pe cealaltă
      const pw = (t.lastChild && t.lastChild.offsetWidth) || 90;
      if (left && x - 34 - pw < 4) left = false;
      else if (!left && x + 34 + pw > W - 4) left = true;
      t.style.transform = `translate(${x}px, ${y}px)`;
      t.classList.toggle('left', left);
      t.classList.toggle('hot', S.hover === zid);
      t.style.opacity = String(clamp01((facing + 0.35) * 2.5));
      t.style.pointerEvents = facing > -0.15 ? 'auto' : 'none';
    }
  }
  zoneToggle.addEventListener('click', () => {
    S.showTags = !S.showTags;
    zoneToggle.classList.toggle('on', S.showTags);
  });

  // ---------- Morfoza (cyborg ↔ om) ----------
  function applyTrust(t) {
    const lv = morphLevels(t);
    S.levels = lv;
    M.setEyeColor(irisColor(S.data.zones.eyes && S.data.zones.eyes.eyeColor));
    M.applyLevels(lv);
  }
  // Un test „Ochi viu” nou schimbă imediat culoarea ochilor: pe manechin și în animația deschisă.
  function refreshEyeColor() {
    const ec = S.data.zones.eyes && S.data.zones.eyes.eyeColor;
    M.setEyeColor(irisColor(ec));
    if (S.levels) M.applyLevels(S.levels);
    if (S.eye) {
      const col = irisColor(ec);
      Object.assign(S.eye, { color: col ? new THREE.Color().copy(col).convertLinearToSRGB() : null, hex: col ? col.getHexString() : null, colorName: ec && ec.name });
    }
  }
  function morphTo(t, dur = 2.6) {
    const from = S.trustShown;
    return tweens.add(dur, (k) => { S.trustShown = lerp(from, t, k); applyTrust(S.trustShown); }, { ease: easeInOut });
  }

  // ---------- Interacțiune: rotire + selecție ----------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickZone(cx, cy) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(M.proxies, false)[0];
    return hit ? hit.object.userData.zone : null;
  }
  let down = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (S.focus) return;
    down = { x: e.clientX, y: e.clientY, rot: S.rotY, t: performance.now(), lastX: e.clientX, lastT: performance.now(), moved: false };
    S.dragging = true;
    S.rotVel = 0;
    S.lastInteract = performance.now();
    if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (down && S.dragging) {
      const dx = e.clientX - down.x;
      if (Math.abs(dx) > 5) down.moved = true;
      S.rotY = down.rot + dx * 0.009;
      const nowT = performance.now();
      const dt = Math.max(1, nowT - down.lastT);
      S.rotVel = ((e.clientX - down.lastX) * 0.009) / (dt / 1000);
      down.lastX = e.clientX;
      down.lastT = nowT;
      S.lastInteract = nowT;
      return;
    }
    if (e.pointerType === 'mouse' && !S.focus) {
      S.hover = pickZone(e.clientX, e.clientY);
      canvas.style.cursor = S.hover ? 'pointer' : 'grab';
    }
  });
  const endDrag = (e) => {
    if (!down) return;
    const wasClick = !down.moved && performance.now() - down.t < 500;
    down = null;
    S.dragging = false;
    if (wasClick && e && e.type === 'pointerup') {
      S.rotVel = 0;
      const z = pickZone(e.clientX, e.clientY);
      if (z) focusZone(z);
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', () => { down = null; S.dragging = false; });
  canvas.addEventListener('pointerleave', () => { if (!S.dragging) S.hover = null; });
  host.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.focus) goBack(); });

  // ---------- Camera ----------
  const worldOf = (obj, rotY, pose) => {
    const saved = M.root.rotation.y;
    const savedPose = pose ? pose.apply() : null;
    M.root.rotation.y = rotY;
    M.root.updateMatrixWorld(true);
    const v = obj.getWorldPosition(new THREE.Vector3());
    M.root.rotation.y = saved;
    if (savedPose) savedPose();
    M.root.updateMatrixWorld(true);
    return v;
  };
  function camTo(pos, target, dur = 1.4) {
    const p0 = S.cam.pos.clone(), t0 = S.cam.target.clone();
    return tweens.add(dur, (k) => { S.cam.pos.lerpVectors(p0, pos, k); S.cam.target.lerpVectors(t0, target, k); });
  }
  function rotTo(target, dur = 1.2) {
    // drumul cel mai scurt spre unghiul dorit
    let from = S.rotY;
    const twoPi = Math.PI * 2;
    from = ((from % twoPi) + twoPi) % twoPi;
    if (from > Math.PI) from -= twoPi;
    S.rotY = from;
    S.rotVel = 0;
    return tweens.add(dur, (k) => { S.rotY = lerp(from, target, k); });
  }
  // poza cu brațul ridicat în față (pentru zoom-ul pe antebraț)
  let ARM = M.joints.arms.armR;
  function setArm(k) {
    ARM.sh.rotation.x = lerp(0, -1.05, k);
    ARM.sh.rotation.z = lerp(0, -0.06, k);
    ARM.elbow.rotation.x = lerp(0, -0.5, k);
    ARM.elbow.rotation.y = 0;
    ARM.wrist.rotation.z = lerp(0, 0.15, k);
  }
  const armPose = (k) => ({
    apply() {
      const saved = [ARM.sh.rotation.clone(), ARM.elbow.rotation.clone(), ARM.wrist.rotation.clone()];
      setArm(k);
      return () => { ARM.sh.rotation.copy(saved[0]); ARM.elbow.rotation.copy(saved[1]); ARM.wrist.rotation.copy(saved[2]); };
    },
  });

  // ---------- Efecte ----------
  function clearEffects() {
    if (S.breath) { M.root.remove(S.breath.rig); S.breath.geo.dispose(); S.breath.mat.dispose(); S.breath = null; }
    if (S.holo) { S.holo.rig.parent && S.holo.rig.parent.remove(S.holo.rig); S.holo.geo.dispose(); S.holo.mat.dispose(); S.holo = null; }
    for (const tp of S.taps) { scene.remove(tp.mesh); tp.mesh.geometry.dispose(); tp.mesh.material.dispose(); }
    S.taps = [];
    S.eye = null;
    eyeCanvas.hidden = true;
    eyeCanvas.classList.remove('on');
    ctaWrap.hidden = true;
    ctaWrap.replaceChildren();
    flashLight.intensity = 0;
    M.eyes.forEach((e) => e.pupil.scale.setScalar(1));
  }

  // Respirația: particule care ies din gură, rămân în aer, apoi hologramă din linii.
  function startBreath(z) {
    const tel = (z.last && z.last.tel) || {};
    const exhale = Math.min(3, Math.max(1.2, (tel.exhaleS || 2.2) * 0.65));
    const tau = Math.min(5, Math.max(0.8, tel.tauS || 1.8));
    const rig = new THREE.Group();
    const mouthLocal = M.root.worldToLocal(M.anchors.mouth.getWorldPosition(new THREE.Vector3()));
    rig.position.copy(mouthLocal);
    rig.rotation.x = 0.1;
    M.root.add(rig);
    const N = 520;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3), size = new Float32Array(N), alpha = new Float32Array(N);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    const mat = breathMaterial();
    mat.uniforms.uScale.value = (H * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(15)));
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    rig.add(pts);
    const P = Array.from({ length: N }, () => {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
      return { birth: Math.random() * exhale, dx: Math.cos(a) * r, dy: Math.sin(a) * r * 0.8, v: 0.42 + Math.random() * 0.3, ph: Math.random() * 6, sz: 0.012 + Math.random() * 0.022 };
    });
    S.breath = { rig, geo, mat, P, t: 0, exhale, tau, pos, size, alpha, N };
    S.mouthOpen = 0;
    tweens.add(0.3, (k) => { S.mouthOpen = k; });
    tweens.add(0.4, (k) => { S.mouthOpen = 1 - k; }, { delay: exhale });
    // holograma
    const hgeo = plumeGeometry(0.36, 0.1, 1.7);
    const hmat = holoMaterial(CYAN);
    const lines = new THREE.LineSegments(hgeo, hmat);
    lines.frustumCulled = false;
    const hrig = new THREE.Group();
    hrig.add(lines);
    rig.add(hrig);
    S.holo = { rig: hrig, geo: hgeo, mat: hmat, lines };
    tweens.add(1.8, (k) => { hmat.uniforms.uReveal.value = k * 1.06; }, { delay: exhale + 0.5, ease: (x) => x });
    tweens.add(1.2, (k) => { mat.uniforms.uColor.value.set('#dfeeff').lerp(new THREE.Color('#9fe9ff'), k * 0.3); }, { delay: exhale + 0.6 });
    return tweens.wait(exhale + 2.4);
  }
  function stepBreath(dt) {
    const b = S.breath;
    if (!b) return;
    b.t += dt;
    for (let i = 0; i < b.N; i++) {
      const p = b.P[i];
      const age = b.t - p.birth;
      if (age < 0) { b.alpha[i] = 0; continue; }
      const k = 1.9;
      const dist = (p.v * (1 - Math.exp(-k * age))) / k;
      const spread = 0.006 + 0.07 * (1 - Math.exp(-1.4 * age)) * Math.min(1, dist / 0.12 + 0.25);
      const sw = 0.012 * Math.sin(b.t * 0.9 + p.ph) * Math.min(1, age);
      b.pos[i * 3] = p.dx * spread + sw;
      b.pos[i * 3 + 1] = p.dy * spread + 0.02 * (1 - Math.exp(-0.8 * age)) + sw * 0.5;
      b.pos[i * 3 + 2] = dist;
      b.size[i] = p.sz * (0.5 + 1.8 * (1 - Math.exp(-1.2 * age)));
      // aburul rămâne în aer: se estompează lent, după constanta de evaporare măsurată
      const fadeIn = Math.min(1, age * 5);
      const linger = 0.16 + 0.22 * Math.exp(-age / (b.tau * 1.6));
      b.alpha[i] = fadeIn * linger;
    }
    b.geo.attributes.position.needsUpdate = true;
    b.geo.attributes.aSize.needsUpdate = true;
    b.geo.attributes.aAlpha.needsUpdate = true;
    if (S.holo) {
      S.holo.mat.uniforms.uTime.value += dt;
      S.holo.lines.rotation.z += dt * 0.12;
    }
  }

  // Ochiul: zoom pe un ochi, apoi irisul de aproape cu reflexul pupilar.
  const paintIris = makeIrisPainter(11);
  function startEye(z) {
    const tel = (z.last && z.last.tel) || {};
    const c = Math.min(0.55, Math.max(0.04, (tel.constrictPct || (z.has ? 8 : 26)) / 100));
    const lat = Math.min(700, Math.max(150, tel.latencyMs || 290)) / 1000;
    const dil = Math.min(0.6, Math.max(0.02, (tel.dilatePct || 18) / 100));
    const p0 = 0.4, pc = p0 * (1 - c), pd = Math.min(0.62, Math.max(pc, pc * (1 + dil)));
    const ec = z.eyeColor || null;
    const col = irisColor(ec);
    S.eye = { t: 0, p0, pc, pd, lat, flashAt: 1.4, darkAt: 3.6, end: 6.2, trace: [], robot: (S.levels.head || 0) < -0.5, measured: !!tel.constrictPct, tel,
      color: col ? new THREE.Color().copy(col).convertLinearToSRGB() : null, hex: col ? col.getHexString() : null, colorName: ec && ec.name };
    eyeCanvas.hidden = false;
    requestAnimationFrame(() => eyeCanvas.classList.add('on'));
    return tweens.wait(5.2);
  }
  function pupilAt(e, t) {
    if (t < e.flashAt + e.lat) return e.p0;
    if (t < e.darkAt) return e.pc + (e.p0 - e.pc) * Math.exp(-(t - e.flashAt - e.lat) / 0.28);
    const pLight = e.pc + (e.p0 - e.pc) * Math.exp(-(e.darkAt - e.flashAt - e.lat) / 0.28);
    if (t < e.darkAt + 0.18) return pLight;
    return e.pd + (pLight - e.pd) * Math.exp(-(t - e.darkAt - 0.18) / 0.9);
  }
  function drawEye(dt) {
    const e = S.eye;
    if (!e) return;
    e.t = Math.min(e.end, e.t + dt);
    const t = e.t;
    const dpr = renderer.getPixelRatio();
    const ctx = eyeCanvas.getContext('2d');
    const w = eyeCanvas.width, h = eyeCanvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const availW = wide() && !panel.hidden ? w - 360 * dpr : w;
    const availH = !wide() && !panel.hidden ? h * 0.42 : h;
    // pe ecrane înguste textele HUD stau sus, deci irisul coboară puțin
    const narrowEye = availW < 560 * dpr;
    const cx = availW / 2, cy = availH / 2 + (narrowEye ? 34 * dpr : 0);
    const R = Math.min(availW * (narrowEye ? 0.24 : 0.27), availH * (narrowEye ? 0.22 : 0.25));
    const pupil = pupilAt(e, t);
    const flash = t > e.flashAt && t < e.darkAt ? Math.exp(-(t - e.flashAt) / 0.35) : 0;
    const dark = t > e.darkAt ? Math.min(1, (t - e.darkAt) / 0.4) : 0;
    // fundal
    ctx.fillStyle = `rgba(6,9,13,${0.92})`;
    ctx.fillRect(0, 0, w, h);
    paintIris(ctx, cx, cy, R, pupil, { robot: e.robot, flash, t, color: e.color });
    if (dark > 0) { ctx.fillStyle = `rgba(0,0,0,${0.35 * dark})`; ctx.fillRect(0, 0, w, h); }
    // HUD: inele, gradații, ținte
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(63,224,255,0.55)';
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath(); ctx.arc(0, 0, R * 1.16, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([6 * dpr, 8 * dpr]);
    ctx.save(); ctx.rotate(t * 0.25);
    ctx.beginPath(); ctx.arc(0, 0, R * 1.27, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    ctx.setLineDash([]);
    ctx.save(); ctx.rotate(-t * 0.12);
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2, long = i % 8 === 0;
      const r1 = R * 1.36, r2 = R * (long ? 1.45 : 1.4);
      ctx.strokeStyle = long ? 'rgba(63,224,255,0.8)' : 'rgba(63,224,255,0.35)';
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2); ctx.stroke();
    }
    ctx.restore();
    ctx.lineWidth = 2.5 * dpr;
    ctx.strokeStyle = 'rgba(63,224,255,0.9)';
    for (let i = 0; i < 3; i++) {
      const a0 = t * 0.6 + (i * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.arc(0, 0, R * 1.21, a0, a0 + 0.5); ctx.stroke();
    }
    // reticul
    ctx.lineWidth = 1 * dpr;
    ctx.strokeStyle = 'rgba(63,224,255,0.45)';
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.beginPath(); ctx.moveTo(dx * R * 1.5, dy * R * 1.5); ctx.lineTo(dx * R * 1.75, dy * R * 1.75); ctx.stroke();
    }
    // cota pupilei
    const pr = R * pupil;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.moveTo(-pr, R * 0.02); ctx.lineTo(pr, R * 0.02); ctx.stroke();
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sx * pr, -R * 0.04); ctx.lineTo(sx * pr, R * 0.08); ctx.stroke(); }
    ctx.font = `${600} ${Math.round(12 * dpr)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(`Ø ${fmt(pupil * 2 * 6, 1)} mm`, 0, R * 0.02 - 8 * dpr);
    ctx.restore();
    // colțuri
    ctx.strokeStyle = 'rgba(63,224,255,0.7)';
    ctx.lineWidth = 1.5 * dpr;
    const B = R * 1.62, L = R * 0.2;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(cx + sx * B, cy + sy * (B - L)); ctx.lineTo(cx + sx * B, cy + sy * B); ctx.lineTo(cx + sx * (B - L), cy + sy * B);
      ctx.stroke();
    }
    // texte HUD
    const phase = t < e.flashAt ? 'BAZĂ' : t < e.darkAt ? 'LUMINĂ' : 'ÎNTUNERIC';
    const fs = Math.round(11 * dpr);
    ctx.font = `600 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(63,224,255,0.95)';
    const tx = Math.max(12 * dpr, cx - B);
    let ty = Math.max(66 * dpr, cy - B - 12 * dpr);
    ctx.fillText(`SCANARE IRIS · REFLEX PUPILAR${e.robot ? ' · SENZOR OPTIC' : ''}`, tx, ty);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(`FAZĂ ${phase}   T+${fmt(t, 2)} s`, tx, ty + fs * 1.5);
    if (e.colorName && e.color && !e.robot) {
      ctx.fillText(`IRIS ${e.colorName.toUpperCase()}`, tx + fs * 1.4, ty + fs * 3);
      ctx.fillStyle = `#${e.hex}`;
      ctx.beginPath(); ctx.arc(tx + fs * 0.5, ty + fs * 2.65, fs * 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = dpr; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
    }
    // pe ecrane înguste, valorile trec sub titlu în loc de dreapta
    const narrow = availW < 560 * dpr;
    ctx.textAlign = narrow ? 'left' : 'right';
    const rx = narrow ? tx : Math.min(w - 12 * dpr, cx + B);
    if (narrow) ty += fs * 3;
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    e.maxC = Math.max(e.maxC || 0, Math.round((1 - Math.min(pupil, e.p0) / e.p0) * 100));
    ctx.fillText(`CONTRACȚIE ${e.maxC}%`, rx, ty);
    ctx.fillText(`LATENȚĂ ${t <= e.flashAt + e.lat ? '…' : e.measured && !e.tel.latencyMs ? 'fără reflex' : Math.round(e.lat * 1000) + ' ms'}`, rx, ty + fs * 1.5);
    if (!e.measured) { ctx.fillStyle = 'rgba(255,200,90,0.85)'; ctx.fillText(S.data.zones.eyes.has ? 'VALORI ESTIMATE' : 'SIMULARE · FĂRĂ TEST', rx, ty + fs * 3); }
    // grafic: diametrul pupilei în timp
    if (!e.trace.length || e.trace[e.trace.length - 1][0] < t) e.trace.push([t, pupil]);
    const gx = Math.max(12 * dpr, cx - B), gw = Math.min(B * 2, availW - 24 * dpr), gh = Math.min(70 * dpr, availH * 0.14);
    const gy = Math.min(availH - gh - 10 * dpr, cy + B + 14 * dpr);
    if (gy > cy + R * 1.2) {
      const X = (tt) => gx + (tt / e.end) * gw;
      const Y = (pp) => gy + gh - ((pp - 0.15) / 0.5) * gh;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(X(e.flashAt), gy, X(e.darkAt) - X(e.flashAt), gh);
      ctx.strokeStyle = 'rgba(63,224,255,0.25)';
      ctx.strokeRect(gx, gy, gw, gh);
      ctx.strokeStyle = 'rgba(255,200,90,0.7)';
      ctx.setLineDash([3 * dpr, 3 * dpr]);
      ctx.beginPath(); ctx.moveTo(X(e.flashAt + e.lat), gy); ctx.lineTo(X(e.flashAt + e.lat), gy + gh); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#3fe0ff';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      e.trace.forEach(([tt, pp], i) => (i ? ctx.lineTo(X(tt), Y(pp)) : ctx.moveTo(X(tt), Y(pp))));
      ctx.stroke();
      ctx.font = `${Math.round(10 * dpr)}px ui-monospace, Menlo, monospace`;
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.textAlign = 'left';
      ctx.fillText('diametrul pupilei', gx + 6 * dpr, gy + 13 * dpr);
      ctx.textAlign = 'center';
      ctx.fillText('flash', (X(e.flashAt) + X(e.darkAt)) / 2, gy + gh - 6 * dpr);
    }
    if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${0.85 * flash})`; ctx.fillRect(0, 0, w, h); }
    // pupilele 3D urmăresc aceeași curbă
    M.eyes.forEach((ey) => ey.pupil.scale.setScalar(pupil / e.p0));
    flashLight.intensity = 6 * flash;
  }

  // Antebrațul: brațul se ridică în față, apoi pulsuri de atingere cu recul.
  function startHand(z) {
    const tel = (z.last && z.last.tel) || {};
    const k0 = S.armRaise;
    tweens.add(1.3, (k) => { S.armRaise = lerp(k0, 1, k); });
    const n = 3;
    for (let i = 0; i < n; i++) {
      tweens.wait(1.5 + i * 0.55).then((ok) => { if (ok && S.focus === 'hand') tapPulse(tel); });
    }
    return tweens.wait(1.5 + n * 0.55 + 0.4);
  }
  function tapPulse(tel) {
    const pos = M.anchors.hand.getWorldPosition(new THREE.Vector3());
    const real = !(tel && tel.joltPct === 0);
    const m = new THREE.Mesh(new THREE.RingGeometry(0.02, 0.026, 48), new THREE.MeshBasicMaterial({ color: real ? CYAN : '#ff5262', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.copy(pos);
    m.lookAt(camera.position);
    scene.add(m);
    S.taps.push({ mesh: m, t: 0 });
    if (real) S.jolt = 1;
  }
  function stepTaps(dt) {
    for (let i = S.taps.length - 1; i >= 0; i--) {
      const tp = S.taps[i];
      tp.t += dt;
      const k = tp.t / 0.9;
      tp.mesh.scale.setScalar(1 + k * 4);
      tp.mesh.material.opacity = 0.9 * (1 - k);
      if (k >= 1) { scene.remove(tp.mesh); tp.mesh.geometry.dispose(); tp.mesh.material.dispose(); S.taps.splice(i, 1); }
    }
    S.jolt = Math.max(0, (S.jolt || 0) - dt * 4);
  }

  // ---------- Panoul cu statistici ----------
  function ring(score, tone) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.setAttribute('class', 'b3-ring');
    const c = (r, cls, extra = {}) => {
      const e = document.createElementNS(NS, 'circle');
      e.setAttribute('cx', 60); e.setAttribute('cy', 60); e.setAttribute('r', r); e.setAttribute('class', cls);
      for (const [k, v] of Object.entries(extra)) e.setAttribute(k, v);
      svg.append(e);
      return e;
    };
    c(52, 'trk');
    const C = 2 * Math.PI * 52;
    const arc = c(52, 'arc ' + tone, { 'stroke-dasharray': `${C}`, 'stroke-dashoffset': `${C}`, transform: 'rotate(-90 60 60)' });
    requestAnimationFrame(() => requestAnimationFrame(() => arc.setAttribute('stroke-dashoffset', String(C * (1 - (score ?? 0))))));
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', 60 + Math.cos(a) * 41); l.setAttribute('y1', 60 + Math.sin(a) * 41);
      l.setAttribute('x2', 60 + Math.cos(a) * (i % 5 ? 43 : 45)); l.setAttribute('y2', 60 + Math.sin(a) * (i % 5 ? 43 : 45));
      l.setAttribute('class', 'tick');
      svg.append(l);
    }
    return svg;
  }
  function openPanel(zid) {
    const z = S.data.zones[zid];
    panel.replaceChildren();
    const close = el('button', 'b3-x', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Închide statisticile');
    close.addEventListener('click', () => goBack());
    panel.append(close);
    panel.append(el('div', 'b3-eyebrow', `${z.name} · ultimul test`));
    panel.append(el('h3', 'b3-title', z.testName));
    // Butonul care pornește testul acestei zone (ochi → „Ochi viu”, gură → aburire, palmă → ritm)
    const startBtn = () => {
      const b = el('button', 'b3-btn b3-start', `▶ ${z.startLabel || 'Fă testul acum'}`);
      b.type = 'button';
      b.addEventListener('click', () => opts.onStartTest(zid, z.tests && z.tests[0]));
      return b;
    };
    if (!z.has) {
      panel.append(el('p', 'b3-empty', z.empty));
      if (opts.onStartTest) panel.append(startBtn());
    } else {
      if (opts.onStartTest) panel.append(startBtn());
      const tone = toneOf(z.last.score);
      const top = el('div', 'b3-top');
      const rw = el('div', 'b3-ringwrap');
      rw.append(ring(z.last.score, tone));
      const num = el('div', 'b3-ringnum');
      num.append(el('b', '', String(Math.round(z.last.score * 100))), el('small', '', 'din 100'));
      rw.append(num);
      const side = el('div', 'b3-side');
      side.append(el('div', `b3-verdict ${tone}`, TONE_LABEL[tone]));
      const d = new Date(z.last.t);
      side.append(el('div', 'b3-meta', `${d.toLocaleDateString('ro-RO')} · ${d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })}`));
      side.append(el('div', 'b3-meta', `${z.last.source || 'Test'} · ${z.n} ${z.n === 1 ? 'test' : 'teste'}`));
      side.append(el('div', 'b3-meta', `Media zonei: ${Math.round(z.score * 100)}/100`));
      top.append(rw, side);
      panel.append(top);
      // valorile măsurate, mari (în stilul scanării)
      const tel = z.last.tel || {};
      const cells = z.metrics.filter((m) => tel[m.k] != null && tel[m.k] !== 0);
      const eyeC = zid === 'eyes' && z.eyeColor ? irisColor(z.eyeColor) : null;
      if (cells.length || eyeC) {
        const grid = el('div', 'b3-grid');
        if (eyeC) {
          const c = el('div', 'b3-cell b3-eyecell');
          const sw = el('i', 'b3-swatch');
          sw.style.background = `#${eyeC.getHexString()}`;
          const v = el('b');
          v.append(sw, z.eyeColor.name);
          c.append(el('small', '', 'Culoarea ochilor (măsurată)'), v);
          grid.append(c);
        }
        for (const m of cells) {
          const c = el('div', 'b3-cell');
          c.append(el('small', '', m.label), el('b', '', `${fmt(tel[m.k], m.d)}${m.unit}`));
          grid.append(c);
        }
        panel.append(grid);
      }
      // semnalele cu bară și explicație
      const feats = (z.last.features || []).filter((f) => f && f.name);
      if (feats.length) {
        const list = el('div', 'b3-feats');
        for (const f of feats.slice(0, 8)) {
          const row = el('div', 'b3-feat');
          const head = el('div', 'b3-fh');
          head.append(el('span', '', f.name), el('b', '', String(f.value)));
          const bar = el('div', `b3-bar ${toneOf(f.score)}`);
          const fill = el('i');
          fill.style.width = `${Math.round(f.score * 100)}%`;
          bar.append(fill);
          row.append(head, bar);
          if (f.note) row.append(el('p', '', f.note));
          list.append(row);
        }
        panel.append(list);
      }
      // istoricul zonei
      if (z.history.length > 1) {
        const hist = el('div', 'b3-hist');
        hist.append(el('small', '', 'Istoric pe această zonă'));
        const bars = el('div', 'b3-hbars');
        for (const e of z.history) {
          const b = el('i', toneOf(e.score));
          b.style.height = `${Math.max(6, e.score * 100)}%`;
          b.title = `${new Date(e.t).toLocaleDateString('ro-RO')} · ${Math.round(e.score * 100)}/100 · ${e.source}`;
          bars.append(b);
        }
        hist.append(bars);
        panel.append(hist);
      }
    }
    const actions = el('div', 'b3-actions');
    if (zid === 'eyes' || zid === 'mouth' || zid === 'hand') {
      const again = el('button', 'b3-btn ghost', zid === 'eyes' ? 'Reia scanarea' : zid === 'mouth' ? 'Reia respirația' : 'Reia atingerea');
      again.type = 'button';
      again.addEventListener('click', () => replay(zid));
      actions.append(again);
    }
    const bk = el('button', 'b3-btn', 'Înapoi la corp');
    bk.type = 'button';
    bk.addEventListener('click', () => goBack());
    actions.append(bk);
    panel.append(actions);
    panel.hidden = false;
    panel.scrollTop = 0;
    requestAnimationFrame(() => panel.classList.add('on'));
    S.panelShiftTarget = 1;
  }
  function closePanel() {
    panel.classList.remove('on');
    S.panelShiftTarget = 0;
    setTimeout(() => { if (!panel.classList.contains('on')) panel.hidden = true; }, 260);
  }

  // ---------- Focus pe zonă ----------
  const ZONE_VIEW = {
    eyes: { rot: 0 },
    mouth: { rot: -0.8 },
    hand: { rot: 0.5 },
  };
  async function focusZone(zid) {
    if (S.busy || S.focus === zid) return;
    S.busy = true;
    S.focus = zid;
    S.hover = null;
    clearEffects();
    tweens.clear();
    applyTrust(S.trustShown);
    host.classList.add('focused');
    back.hidden = false;
    hint.hidden = true;
    const z = S.data.zones[zid];
    const view = ZONE_VIEW[zid];
    glow[zid].target = 1;
    if (opts.onFocus) opts.onFocus(zid);
    rotTo(view.rot, 1.2);
    if (zid === 'eyes') {
      const eyeC = worldOf(M.anchors.eyes, view.rot);
      await camTo(new THREE.Vector3(eyeC.x, eyeC.y + 0.01, eyeC.z + 0.62), eyeC, 1.4);
      if (S.focus !== zid) return;
      const eyeR = worldOf(M.anchors.eyeR, view.rot);
      glow.eyes.target = 0;
      await camTo(new THREE.Vector3(eyeR.x, eyeR.y, eyeR.z + 0.14), eyeR, 0.9);
      if (S.focus !== zid) return;
      await startEye(z);
      if (S.focus !== zid) return;
      openPanel(zid);
    } else if (zid === 'mouth') {
      const m = worldOf(M.anchors.mouth, view.rot);
      const fwd = new THREE.Vector3(Math.sin(view.rot), 0, Math.cos(view.rot));
      const target = m.clone().addScaledVector(fwd, 0.17).add(new THREE.Vector3(0, 0.01, 0));
      await camTo(new THREE.Vector3(target.x + 0.12, target.y + 0.06, target.z + 0.95), target, 1.5);
      if (S.focus !== zid) return;
      glow.mouth.target = 0.25;
      await startBreath(z);
      if (S.focus !== zid) return;
      const cta = el('button', 'b3-btn', 'Vezi statisticile ultimului test');
      cta.type = 'button';
      cta.addEventListener('click', () => { ctaWrap.hidden = true; openPanel('mouth'); });
      const tel = (z.last && z.last.tel) || null;
      const label = el('div', 'b3-holo-l');
      label.append(el('span', '', 'Respirație · hologramă'));
      label.append(el('b', '', tel && tel.exhaleS ? `${fmt(tel.exhaleS, 1)} s expirație · τ ${fmt(tel.tauS || 0, 1)} s` : z.has ? `scor ${Math.round(z.score * 100)}/100` : 'simulare · fără test'));
      ctaWrap.replaceChildren(label, cta);
      ctaWrap.hidden = false;
    } else if (zid === 'hand') {
      const pose = armPose(1);
      const f = worldOf(M.anchors.forearm, view.rot, pose);
      const hnd = worldOf(M.anchors.hand, view.rot, pose);
      const target = f.clone().lerp(hnd, 0.45);
      camTo(new THREE.Vector3(target.x - 0.55, target.y + 0.22, target.z + 0.85), target, 1.5);
      await startHand(z);
      if (S.focus !== zid) return;
      glow.hand.target = 0.35;
      openPanel(zid);
    }
    S.busy = false;
  }
  function replay(zid) {
    if (zid === 'eyes') { S.eye = null; const z = S.data.zones.eyes; startEye(z); return; }
    if (zid === 'mouth') { closePanel(); clearEffects(); startBreath(S.data.zones.mouth).then((ok) => { if (ok && S.focus === 'mouth') openPanel('mouth'); }); return; }
    if (zid === 'hand') { const tel = (S.data.zones.hand.last && S.data.zones.hand.last.tel) || {}; for (let i = 0; i < 3; i++) setTimeout(() => S.focus === 'hand' && tapPulse(tel), i * 550); }
  }
  async function goBack() {
    if (!S.focus) return;
    const was = S.focus;
    S.focus = null;
    S.busy = false;
    tweens.clear();
    closePanel();
    for (const g of Object.values(glow)) g.target = 0;
    eyeCanvas.classList.remove('on');
    ctaWrap.hidden = true;
    back.hidden = true;
    hint.hidden = false;
    host.classList.remove('focused');
    if (opts.onFocus) opts.onFocus(null);
    const o = overviewCam();
    if (S.holo) tweens.add(0.6, (k) => { if (S.holo) S.holo.mat.uniforms.uOpacity.value = 1 - k; });
    if (S.breath) tweens.add(0.6, (k) => { if (S.breath) S.breath.rig.scale.setScalar(1 + 0.3 * k); });
    setTimeout(() => { if (!S.focus) clearEffects(); }, 650);
    const k0 = S.armRaise;
    if (was === 'hand' || k0 > 0) tweens.add(1.1, (k) => { S.armRaise = lerp(k0, 0, k); });
    rotTo(0.35, 1.2);
    camTo(o.pos, o.target, 1.3);
    morphTo(S.data.trust, 0.6);
  }
  back.addEventListener('click', () => goBack());

  // ---------- Masculin / feminin ----------
  function markSex() { for (const [k, b] of Object.entries(sexBtns)) { b.classList.toggle('on', k === sex); b.setAttribute('aria-pressed', String(k === sex)); } }
  function setSex(k, silent) {
    if (k !== 'm' && k !== 'f') return;
    if (k === sex && M.sex === k) { markSex(); return; }
    if (S.focus) goBack();
    sex = k;
    markSex();
    scene.remove(M.root);
    M = buildMannequin(sex);
    ARM = M.joints.arms.armR;
    M.root.rotation.y = S.rotY;
    scene.add(M.root);
    applyTrust(S.trustShown);
    // scurtă revenire la manechinul neutru, apoi transformarea în starea contului
    if (!REDUCED) { tweens.clear(); const t = S.data.trust; S.trustShown = 0.5; applyTrust(0.5); morphTo(t, 1.6); }
    if (!silent && opts.onSexChange) opts.onSexChange(sex);
  }
  markSex();

  // ---------- Bucla de randare ----------
  let last = performance.now(), running = true, visible = true, raf = 0;
  const io = new IntersectionObserver((ents) => { visible = ents.some((e) => e.isIntersecting); if (visible && running) loop(); });
  io.observe(host);
  const onVis = () => { if (!document.hidden && running) loop(); };
  document.addEventListener('visibilitychange', onVis);
  let tAll = 0;
  function frame() {
    const nowT = performance.now();
    const dt = Math.min(0.05, (nowT - last) / 1000);
    last = nowT;
    tAll += dt;
    tweens.update(dt);
    // inerția rotirii + o legănare lentă când nu atinge nimeni
    if (!S.dragging && !S.focus) {
      S.rotY += S.rotVel * dt;
      S.rotVel *= Math.pow(0.04, dt);
      if (Math.abs(S.rotVel) < 0.01 && nowT - S.lastInteract > 5000 && !REDUCED) S.rotY += dt * 0.12;
    }
    M.root.rotation.y = S.rotY;
    // respirație idle
    const br = Math.sin(tAll * 1.6);
    M.joints.chest.scale.set(1 + 0.006 * br, 1 + 0.004 * br, 1 + 0.01 * br);
    M.joints.head.rotation.x = 0.02 * Math.sin(tAll * 0.7);
    M.joints.arms.armL.sh.rotation.z = 0.015 * Math.sin(tAll * 1.1);
    setArm(easeInOut(clamp01(S.armRaise)));
    if (S.armRaise <= 0) M.joints.arms.armR.sh.rotation.z = -0.015 * Math.sin(tAll * 1.1 + 1);
    M.joints.arms.armR.wrist.rotation.x = S.jolt > 0 ? 0.08 * S.jolt * Math.sin(tAll * 60) : 0;
    M.lips.scale.set(1 - 0.15 * S.mouthOpen, 0.42 + 0.55 * S.mouthOpen, 0.55);
    // contururi zone
    const pulse = 0.5 + 0.5 * Math.sin(tAll * 2.4);
    sweep.rotation.z = -tAll * 0.9;
    for (const [zid, g] of Object.entries(glow)) {
      // contur holografic fin permanent pe zonele testate; complet la hover / focus
      const want = S.focus ? g.target : (S.hover === zid ? 1 : 0.12);
      g.level += (want - g.level) * Math.min(1, dt * 8);
      const o = g.level * (S.hover === zid && !S.focus ? 0.75 + 0.25 * pulse : 1);
      M.setGlow(zid, o);
    }
    // inelul de scanare urcă periodic de-a lungul corpului
    const sc = (tAll % 6) / 6;
    scanRing.position.y = 0.05 + sc * 1.8;
    scanRing.material.opacity = S.focus ? 0 : 0.35 * Math.sin(sc * Math.PI);
    stepBreath(dt);
    stepTaps(dt);
    if (S.eye) drawEye(dt);
    // camera + decalajul pentru panou
    S.panelShift += (S.panelShiftTarget - S.panelShift) * Math.min(1, dt * 6);
    camera.position.copy(S.cam.pos);
    camera.lookAt(S.cam.target);
    if (S.panelShift > 0.002) {
      const sx = wide() ? Math.round(180 * S.panelShift) : 0;
      const sy = wide() ? 0 : Math.round(H * 0.26 * S.panelShift);
      camera.setViewOffset(W, H, sx, sy, W, H);
    } else if (camera.view && camera.view.enabled) camera.clearViewOffset();
    renderer.render(scene, camera);
    placeTags();
  }
  function loop() {
    cancelAnimationFrame(raf);
    const tick = () => {
      if (!running || !visible || document.hidden) return;
      frame();
      raf = requestAnimationFrame(tick);
    };
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  // ---------- Start ----------
  if (opts.docks) dockR.append(hud); // factorul de încredere devine ultimul card din dreapta
  renderHud();
  renderTags();
  applyTrust(0.5);
  host.tabIndex = -1;
  loop();
  // transformarea treptată de la manechinul neutru la starea contului
  morphTo(S.data.trust, REDUCED ? 0.6 : 3.2);

  return {
    get docks() { return { left: dockL, right: opts.docks ? slotR : dockR }; },
    setPrimary(p) { go.hidden = !p; if (p) { go.textContent = p.label; go.onclick = () => p.onClick(); } },
    setSex,
    update(nd) {
      S.data = nd;
      renderHud();
      renderTags();
      refreshEyeColor();
      if (!S.focus) morphTo(nd.trust, 2.4);
    },
    focus(zid) { if (zid && S.data.zones[zid]) focusZone(zid); else goBack(); },
    preview(t) { S.data = { ...S.data, trust: t }; renderHud(); tweens.clear(); S.trustShown = t; applyTrust(t); },
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      clearEffects();
      renderer.dispose();
      host.replaceChildren();
    },
  };
}

// ============================================================
//  Portretul de pe ecranul de conectare: jumătate din fața cyborgului,
//  care se uită după cursor; la conectare face zoom out până la manechinul întreg.
// ============================================================
function mountPortrait(host, opts = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'lx-canvas';
  host.append(canvas);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch { canvas.remove(); return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#080b10', 0.085);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
  scene.add(new THREE.HemisphereLight('#cfe6ff', '#141a22', 0.75));
  const key = new THREE.DirectionalLight('#fff1e0', 2.4);
  key.position.set(2.5, 2.6, 2.2);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#5fd8ff', 2.4);
  rim.position.set(-2.6, 2.2, -2.2);
  scene.add(rim);
  const floor = new THREE.PolarGridHelper(1.3, 24, 6, 96, '#2b6c80', '#1c3440');
  floor.material.transparent = true;
  floor.material.opacity = 0.5;
  scene.add(floor);

  const M = buildMannequin(opts.sex === 'f' ? 'f' : 'm');
  // cyborg pe jumătate: capul și brațul drept robotice, restul încă manechin
  M.applyLevels(opts.levels || { head: -1, armR: -1, torso: -0.45 });
  scene.add(M.root);

  const tw = new Tweens();
  const S = { rotY: 0.55, look: { x: 0, y: 0 }, lookT: { x: 0, y: 0 }, zoom: 0, cam: { pos: new THREE.Vector3(), target: new THREE.Vector3() } };
  let W = 1, H = 1;
  const eyesW = () => { M.root.rotation.y = S.rotY; M.root.updateMatrixWorld(true); return M.anchors.eyes.getWorldPosition(new THREE.Vector3()); };
  // cadrul apropiat: fața mare, tăiată de marginea din stânga a ecranului
  function closeCam() {
    const e = eyesW();
    const d = 0.72;
    const visW = 2 * d * Math.tan(THREE.MathUtils.degToRad(15)) * (W / H);
    // scena ocupă tot ecranul; fața stă tăiată de marginea din stânga (pe telefon: sus, în centru-stânga)
    const wide = W > H;
    const shift = visW * (wide ? 0.43 : 0.22);
    const lift = wide ? -0.07 : -0.16;
    return { pos: new THREE.Vector3(e.x + 0.06 + shift, e.y + 0.01, e.z + d), target: new THREE.Vector3(e.x + shift, e.y + lift, e.z) };
  }
  // cadrul de ansamblu (ca pe pagina cu manechinul)
  function wideCam() {
    const aspect = W / H;
    const portrait = aspect < 0.8;
    const fit = portrait ? Math.max(2.12, 0.8 / Math.max(0.3, aspect)) : Math.max(2.0, 0.95 / Math.max(0.3, aspect));
    const dist = (fit / 2) / Math.tan(THREE.MathUtils.degToRad(15));
    return { pos: new THREE.Vector3(0, portrait ? 0.95 : 1.08, dist), target: new THREE.Vector3(0, portrait ? 0.86 : 0.95, 0) };
  }
  function resize() {
    W = Math.max(1, host.clientWidth); H = Math.max(1, host.clientHeight);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    if (!S.zooming) { const c = closeCam(); S.cam.pos.copy(c.pos); S.cam.target.copy(c.target); }
    else if (S.zoom >= 1) { const w = wideCam(); S.cam.pos.copy(w.pos); S.cam.target.copy(w.target); }
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  const onMove = (e) => {
    const r = host.getBoundingClientRect();
    const hx = r.left + r.width * 0.15, hy = r.top + r.height * 0.42;
    S.lookT.x = Math.max(-1, Math.min(1, (e.clientX - hx) / (innerWidth * 0.6)));
    S.lookT.y = Math.max(-1, Math.min(1, (e.clientY - hy) / (innerHeight * 0.6)));
  };
  addEventListener('pointermove', onMove, { passive: true });

  let raf = 0, last = performance.now(), t = 0, alive = true;
  function frame() {
    if (!alive) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now; t += dt;
    tw.update(dt);
    const k = REDUCED ? 1 : Math.min(1, dt * 5);
    S.look.x += (S.lookT.x - S.look.x) * k;
    S.look.y += (S.lookT.y - S.look.y) * k;
    const follow = 1 - S.zoom;
    M.root.rotation.y = S.rotY;
    M.joints.head.rotation.y = 0.32 * S.look.x * follow;
    M.joints.head.rotation.x = (0.16 * S.look.y + 0.015 * Math.sin(t * 0.7)) * follow;
    const br = Math.sin(t * 1.6);
    M.joints.chest.scale.set(1 + 0.006 * br, 1 + 0.004 * br, 1 + 0.01 * br);
    floor.material.opacity = 0.5 * S.zoom;
    camera.position.copy(S.cam.pos);
    camera.lookAt(S.cam.target);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    // zoom out până la manechinul întreg, în cadrul paginii principale
    zoomOut(dur = 1.5) {
      S.zooming = true;
      const p0 = S.cam.pos.clone(), t0 = S.cam.target.clone(), r0 = S.rotY;
      return tw.add(dur, (e) => {
        const w = wideCam();
        S.cam.pos.lerpVectors(p0, w.pos, e);
        S.cam.target.lerpVectors(t0, w.target, e);
        S.rotY = lerp(r0, 0.35, e);
        S.zoom = e;
      }, { ease: easeInOut });
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      removeEventListener('pointermove', onMove);
      scene.remove(M.root);
      renderer.dispose();
      canvas.remove();
    },
  };
}

window.Body3D = { mount, mountPortrait };
window.dispatchEvent(new Event('body3d-ready'));
