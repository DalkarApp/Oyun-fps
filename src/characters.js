// İnsan ve hayvan modelleri: yüksek poligonlu, iskeletli (SkinnedMesh) ve fizik tabanlı (PBR) malzemeli.
// İnsanlar: göz (sklera, iris, göz bebeği), burun, kulak, dudak, parmaklar, kıvrımlı gövde ve uzuvlar;
// eklem bölgelerinde yumuşak ağırlıklarla deforme olur. Saç telleri rüzgârla dalgalanır.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SHARED } from './world/environment.js';
import { pbr } from './textures.js';
import { pick, rand } from './util.js';

const V2 = THREE.Vector2;
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------- Malzemeler ----------------
const matCache = new Map();
function cached(key, make) { if (!matCache.has(key)) matCache.set(key, make()); return matCache.get(key); }
function windHair(m) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: SHARED.uTime, uWind: SHARED.uWind, uWindDir: SHARED.uWindDir });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
uniform float uTime; uniform float uWind; uniform vec2 uWindDir; attribute float aTip;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  if (aTip > 0.0) {
    vec3 wl = normalize((inverse(modelMatrix) * vec4(uWindDir.x, 0.0, uWindDir.y, 0.0)).xyz + vec3(0.0001));
    vec3 org = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
    float ph = org.x*0.37 + org.z*0.61 + position.x*40.0 + position.z*31.0;
    float tip = aTip*aTip;
    float wv = (0.55 + 0.45*sin(uTime*(3.0+uWind*5.0) + ph)) * (0.15 + uWind);
    transformed += wl * wv * tip * 0.07;
    transformed.y += sin(uTime*6.0 + ph) * 0.008 * tip * uWind;
  }`);
  };
  m.customProgramCacheKey = () => 'windhair';
  return m;
}
const MATS = {
  skin: (c) => cached('skin' + c, () => pbr('skin', c, { physical: true, repeat: [4, 4], normalScale: 0.5, sheen: 0.35, sheenColor: new THREE.Color(0xff9e80), sheenRoughness: 0.6, roughness: 0.62 })),
  shirt: (c) => cached('shirt' + c, () => pbr('fabric', c, { physical: true, repeat: [5, 5], sheen: 0.5, sheenColor: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.4), sheenRoughness: 0.8 })),
  pants: (c) => cached('pants' + c, () => pbr('denim', c, { repeat: [4, 6] })),
  shoe: (c) => cached('shoe' + c, () => pbr('leather', c, { repeat: [2, 2], roughness: 0.7 })),
  hair: (c) => cached('hair' + c, () => windHair(pbr('hair', c, { physical: true, repeat: [3, 1], sheen: 0.6, sheenColor: new THREE.Color(c).multiplyScalar(2.2), sheenRoughness: 0.35 }))),
  eyeW: () => cached('eyeW', () => new THREE.MeshPhysicalMaterial({ color: 0xf4f1ea, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 })),
  iris: (c) => cached('iris' + c, () => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.02 })),
  pupil: () => cached('pupil', () => new THREE.MeshPhysicalMaterial({ color: 0x050505, roughness: 0.05, clearcoat: 1 })),
  lip: (c) => cached('lip' + c, () => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.4 })),
  belt: () => cached('belt', () => pbr('leather', 0x3e2723, { repeat: [6, 1] })),
  metal: (c) => cached('metal' + c, () => pbr('metal', c, { metalness: 1, roughness: 0.35, repeat: [2, 2] })),
  gun: () => cached('gunm', () => pbr('metal', 0x2b2b2b, { metalness: 0.9, roughness: 0.4, repeat: [2, 2] })),
  fur: (c) => cached('fur' + c, () => pbr('fur', c, { repeat: [4, 4], roughness: 0.95 })),
  horn: (c) => cached('horn' + c, () => pbr('bark', c, { repeat: [1, 2], roughness: 0.7 })),
  glossy: (c) => cached('glossy' + c, () => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.08, clearcoat: 1 })),
};

export const SKIN = [0xe8b796, 0xd9a07c, 0xc08060, 0x8d5a3c, 0xf2c9ad, 0xa86e4f];
export const HAIR = [0x2b1b0e, 0x111111, 0x5a3a1a, 0xa0703a, 0xd9b26a, 0x777777, 0x3b2314];
export const SHIRT = [0xc0392b, 0x2980b9, 0x27ae60, 0x8e44ad, 0xf39c12, 0x34495e, 0xecf0f1, 0x16a085, 0xd35400, 0x7f8c8d];
export const PANTS = [0x2c3e50, 0x1b2631, 0x5d4037, 0x424242, 0x283593, 0x6d4c41];
const EYES = [0x4e342e, 0x3e2723, 0x1b5e20, 0x1565c0, 0x6d4c41, 0x212121];

// ---------------- Geometri yardımcıları ----------------
// y ekseni boyunca dönel yüzey: profil [[yarıçap, y], ...] (y artan sırada)
function lathe(profile, segs = 28, sx = 1, sz = 1) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new V2(r, y)), segs);
  g.scale(sx, 1, sz);
  return g;
}
// profilin [y0,y1] aralığını (uçları ara değerle) keser
function cut(profile, y0, y1) {
  const at = (y) => { for (let i = 1; i < profile.length; i++) { const [r0, a] = profile[i - 1], [r1, b] = profile[i]; if (y >= a && y <= b) return r0 + (r1 - r0) * ((y - a) / (b - a || 1)); } return profile[y <= profile[0][1] ? 0 : profile.length - 1][0]; };
  const out = [[at(y0), y0]];
  for (const p of profile) if (p[1] > y0 && p[1] < y1) out.push(p);
  out.push([at(y1), y1]);
  return out;
}
function sphere(r, sx, sy, sz, ws = 24, hs = 16, phi0 = 0, phiL = Math.PI * 2, th0 = 0, thL = Math.PI) {
  const g = new THREE.SphereGeometry(r, ws, hs, phi0, phiL, th0, thL); g.scale(sx, sy, sz); return g;
}
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3();
function place(g, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) {
  M4.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(s, s, s)); g.applyMatrix4(M4); return g;
}

// bant ağırlıkları: [[y, kemik], ...] y azalan sırada; aralarda doğrusal karışım
function bands(list) {
  return (x, y) => {
    if (y >= list[0][0]) return [[list[0][1], 1]];
    for (let i = 1; i < list.length; i++) {
      if (y >= list[i][0]) { const t = (y - list[i][0]) / (list[i - 1][0] - list[i][0]); return [[list[i - 1][1], t], [list[i][1], 1 - t]]; }
    }
    return [[list[list.length - 1][1], 1]];
  };
}
// kemik indisleri
const B = { root: 0, hips: 1, spine: 2, chest: 3, neck: 4, head: 5, jaw: 6, armL: 7, foreL: 8, handL: 9, armR: 10, foreR: 11, handR: 12, legL: 13, shinL: 14, footL: 15, legR: 16, shinR: 17, footR: 18 };
const BONE_POS = (f) => {
  const sx = f ? 0.195 : 0.215, sy = f ? 1.41 : 1.43, hx = f ? 0.1 : 0.095;
  return [
    [0, 0, 0, -1], [0, 0.95, 0, 0], [0, 1.08, 0, 1], [0, 1.28, 0, 2], [0, 1.49, 0, 3], [0, 1.6, 0, 4], [0, 1.64, -0.02, 5],
    [-sx, sy, 0, 3], [-sx, sy - 0.29, 0, 7], [-sx, sy - 0.55, 0, 8],
    [sx, sy, 0, 3], [sx, sy - 0.29, 0, 10], [sx, sy - 0.55, 0, 11],
    [-hx, 0.92, 0, 1], [-hx, 0.5, 0, 13], [-hx, 0.08, 0, 14],
    [hx, 0.92, 0, 1], [hx, 0.5, 0, 16], [hx, 0.08, 0, 17],
  ];
};

// Bir insan tipi için birleşik geometri (önbellekli; aynı tip tüm NPC'lerde paylaşılır)
const geoCache = new Map();
function humanGeometry(o) {
  const key = JSON.stringify(o);
  if (geoCache.has(key)) return geoCache.get(key);
  const { female: f, hair: hairStyle, police, beard, longSleeve } = o;
  const parts = []; // {geo, mat, w}
  const add = (geo, mat, w) => { parts.push({ geo, mat, w: typeof w === 'number' ? () => [[w, 1]] : w }); return geo; };
  const bp = BONE_POS(f);
  const sx = bp[B.armR][0], sy = bp[B.armR][1], hx = bp[B.legR][0];

  // Gövde (pantolon alt, gömlek üst)
  const torso = f
    ? [[0.0, 0.8], [0.09, 0.815], [0.16, 0.87], [0.18, 0.93], [0.172, 1.0], [0.135, 1.07], [0.14, 1.15], [0.158, 1.23], [0.165, 1.32], [0.165, 1.4], [0.145, 1.45], [0.07, 1.485], [0.0, 1.49]]
    : [[0.0, 0.8], [0.085, 0.815], [0.15, 0.87], [0.165, 0.92], [0.168, 0.99], [0.155, 1.06], [0.16, 1.15], [0.18, 1.27], [0.19, 1.36], [0.188, 1.42], [0.155, 1.47], [0.07, 1.5], [0.0, 1.505]];
  const tw = bands([[1.22, B.chest], [1.1, B.spine], [0.98, B.hips]]);
  add(lathe(cut(torso, 0.8, 1.0), 32, 1, 0.62), 'pants', tw);
  add(lathe(cut(torso, 0.995, torso[torso.length - 1][1]), 32, 1, 0.62), 'shirt', tw);
  if (f) for (const s of [-1, 1]) add(place(sphere(0.062, 1, 0.9, 0.62, 20, 14), s * 0.07, 1.275, -0.068), 'shirt', B.chest);
  // yaka ve kemer
  add(place(new THREE.TorusGeometry(0.168, 0.018, 8, 40), 0, 1.0, 0, Math.PI / 2).scale(1, 1, 0.64), 'belt', B.hips);
  add(place(new THREE.TorusGeometry(0.065, 0.014, 8, 24), 0, 1.475, 0.0, Math.PI / 2), 'shirt', B.chest);
  // Boyun
  add(lathe([[0.056, 1.46], [0.05, 1.53], [0.052, 1.6]], 20), 'skin', bands([[1.56, B.head], [1.5, B.neck]]));
  // Baş: yumuşak kafatası, daralan çene, öne çıkık burun
  const head = new THREE.SphereGeometry(1, 44, 34);
  const hp = head.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    let x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
    if (y < 0) x *= 1 - 0.3 * Math.pow(-y, 1.4) * (f ? 1.1 : 1);
    if (z > 0) z *= 1.08;
    if (y < -0.55 && z < 0) z -= 0.06 * (f ? 0.6 : 1); // çene
    const brow = Math.exp(-((y - 0.28) ** 2) * 40) * Math.max(0, -z) * (f ? 0.03 : 0.05);
    z -= brow;
    hp.setXYZ(i, x * (f ? 0.088 : 0.092), y * (f ? 0.114 : 0.118), z * (f ? 0.102 : 0.106));
  }
  head.computeVertexNormals(); head.translate(0, 1.665, 0);
  const jawW = (x, y, z) => { const t = z < -0.02 ? smooth(1.648, 1.615, y) : 0; return t > 0 ? [[B.jaw, t], [B.head, 1 - t]] : [[B.head, 1]]; };
  add(head, 'skin', jawW);
  // Gözler: sklera, iris, göz bebeği
  for (const s of [-1, 1]) {
    add(place(sphere(0.0125, 1, 1, 1, 18, 14), s * 0.033, 1.686, -0.084), 'eyeW', B.head);
    add(place(sphere(0.0072, 1, 1, 0.45, 16, 10), s * 0.033, 1.686, -0.0958), 'iris', B.head);
    add(place(sphere(0.0036, 1, 1, 0.45, 12, 8), s * 0.033, 1.686, -0.0975), 'pupil', B.head);
    // kaş (saç)
    add(place(new THREE.CapsuleGeometry(0.0026, 0.022, 4, 8).scale(1, 1, 0.6), s * 0.034, 1.708, -0.0955, 0, 0, Math.PI / 2 + s * 0.12), 'hairC', B.head);
    // kulak
    add(place(sphere(0.012, 0.75, 2.3, 1.45, 16, 12), s * 0.091, 1.67, 0.008, 0, s * 0.35, 0), 'skin', B.head);
  }
  // burun
  add(place(sphere(0.013, 0.7, 1.9, 0.95, 18, 14), 0, 1.663, -0.1, -0.35), 'skin', B.head);
  add(place(sphere(0.0095, 1.1, 0.85, 0.95, 16, 12), 0, 1.646, -0.108), 'skin', B.head);
  for (const s of [-1, 1]) add(place(sphere(0.0058, 1, 0.75, 1, 10, 8), s * 0.0088, 1.643, -0.102), 'skin', B.head);
  // dudaklar
  const lipW = f ? 0.02 : 0.018;
  add(place(new THREE.CapsuleGeometry(0.0045, lipW, 6, 12).scale(1, 1, 0.7), 0, 1.6245, -0.0975, 0, 0, Math.PI / 2), 'lip', B.head);
  add(place(new THREE.CapsuleGeometry(0.005, lipW * 0.85, 6, 12).scale(1, 1, 0.7), 0, 1.6145, -0.0965, 0, 0, Math.PI / 2), 'lip', B.jaw);
  // Saç: kafa derisini örten başlık + (uzun saçta) rüzgârla oynayan teller
  if (!police || hairStyle === 'long') {
    const cap = sphere(1, f ? 0.096 : 0.099, 0.123, f ? 0.11 : 0.113, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.48);
    cap.rotateX(0.5); cap.translate(0, 1.672, 0.004);
    add(cap, 'hairC', B.head);
  }
  if (hairStyle === 'long' && !police) {
    const n = 72;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * 0.5 + (i / (n - 1)) * Math.PI; // yanlardan arkaya
      const len = 0.22 + Math.sin((i / (n - 1)) * Math.PI) * 0.12 + (i % 3) * 0.015;
      const g = new THREE.BoxGeometry(0.022, len, 0.007, 1, 8, 1); g.translate(0, -len / 2, 0);
      const pa = g.attributes.position, tip = new Float32Array(pa.count);
      for (let k = 0; k < pa.count; k++) { const t = -pa.getY(k) / len; tip[k] = t; pa.setX(k, pa.getX(k) * (1 - t * 0.4)); pa.setZ(k, pa.getZ(k) + 0.004 + Math.sin(t * Math.PI) * 0.022 + t * t * 0.03); }
      g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
      const r = 0.1;
      place(g, -Math.sin(a) * r, 1.72 + (i % 2) * 0.012, -Math.cos(a) * r * 1.08 - (i % 2) * 0.004 * Math.cos(a), 0, a + Math.PI, 0);
      add(g, 'hairC', bands([[1.6, B.head], [1.45, B.neck]]));
    }
  } else if (hairStyle === 'short' && !police) {
    for (let i = 0; i < 26; i++) { // kısa kabarık tutamlar
      const a = rand(0, Math.PI * 2), r = rand(0.02, 0.085);
      add(place(sphere(0.022, 1.4, 0.7, 1.2, 10, 6), Math.sin(a) * r, 1.77 + (0.09 - r) * 0.3, Math.cos(a) * r * 0.9 + 0.01, rand(-0.4, 0.4), a, 0), 'hairC', B.head);
    }
  }
  if (beard) add(place(sphere(1, 0.096, 0.121, 0.11, 32, 14, Math.PI, Math.PI, Math.PI * 0.56, Math.PI * 0.34), 0, 1.665, -0.004), 'hairC', B.jaw);
  if (police) {
    add(place(new THREE.CylinderGeometry(0.105, 0.11, 0.075, 32), 0, 1.785, 0.005), 'hat', B.head);
    add(place(new THREE.CylinderGeometry(0.13, 0.12, 0.03, 32), 0, 1.83, 0.0, -0.08), 'hat', B.head);
    add(place(sphere(0.12, 1, 0.18, 0.75, 24, 6, 0, Math.PI, 0, Math.PI * 0.5), 0, 1.755, -0.06, 0, Math.PI, 0), 'pupil', B.head);
    add(place(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 16), -0.09, 1.33, -0.11, Math.PI / 2), 'badge', B.chest);
    add(place(new THREE.CylinderGeometry(0.018, 0.018, 0.004, 16), 0, 1.8, -0.105, Math.PI / 2 - 0.1), 'badge', B.head);
  }
  // Kollar
  for (const s of [-1, 1]) {
    const arm = s < 0 ? B.armL : B.armR, fore = s < 0 ? B.foreL : B.foreR, hand = s < 0 ? B.handL : B.handR;
    const x = s * sx, w = bands([[sy - 0.24, arm], [sy - 0.34, fore], [sy - 0.53, fore], [sy - 0.57, hand]]);
    const prof = [[0.034, sy - 0.56], [0.03, sy - 0.53], [0.038, sy - 0.47], [0.045, sy - 0.38], [0.041, sy - 0.3], [0.042, sy - 0.27], [0.05, sy - 0.17], [0.053, sy - 0.06], [0.056, sy + 0.01], [0.0, sy + 0.05]];
    const sleeveEnd = longSleeve || police ? sy - 0.5 : sy - 0.16;
    const g1 = lathe(cut(prof, sleeveEnd, sy + 0.05), 24); g1.translate(x, 0, 0); add(g1, 'shirt', w);
    const g2 = lathe(cut(prof, sy - 0.56, sleeveEnd + 0.003), 24, 0.98, 0.98); g2.translate(x, 0, 0); add(g2, 'skin', w);
    if (longSleeve || police) add(place(new THREE.TorusGeometry(0.036, 0.007, 6, 20), x, sleeveEnd, 0, Math.PI / 2), 'shirt', fore);
    // el: avuç + 4 parmak + başparmak
    const hy = sy - 0.62;
    add(place(new THREE.CapsuleGeometry(0.03, 0.05, 6, 14).scale(0.55, 1, 1.25), x, hy, 0), 'skin', hand);
    for (let k = 0; k < 4; k++) add(place(new THREE.CapsuleGeometry(0.0085, 0.045 - Math.abs(k - 1.5) * 0.006, 4, 10), x, hy - 0.06 - (1.5 - Math.abs(k - 1.5)) * 0.004, -0.024 + k * 0.016, 0, 0, s * 0.05), 'skin', hand);
    add(place(new THREE.CapsuleGeometry(0.0095, 0.035, 4, 10), x - s * 0.012, hy - 0.015, -0.038, -0.5, 0, -s * 0.3), 'skin', hand);
  }
  // Bacaklar
  for (const s of [-1, 1]) {
    const leg = s < 0 ? B.legL : B.legR, shin = s < 0 ? B.shinL : B.shinR, foot = s < 0 ? B.footL : B.footR;
    const x = s * hx, w = bands([[0.56, leg], [0.44, shin], [0.11, shin], [0.06, foot]]);
    const prof = f
      ? [[0.038, 0.07], [0.036, 0.12], [0.048, 0.28], [0.054, 0.36], [0.05, 0.46], [0.058, 0.52], [0.08, 0.68], [0.094, 0.84], [0.095, 0.95], [0.0, 0.99]]
      : [[0.04, 0.07], [0.038, 0.12], [0.05, 0.28], [0.057, 0.37], [0.052, 0.47], [0.06, 0.53], [0.08, 0.68], [0.092, 0.84], [0.094, 0.95], [0.0, 0.99]];
    const g = lathe(prof, 26, 1, 0.95); g.translate(x, 0, 0); add(g, 'pants', w);
    // ayakkabı: burun, gövde ve taban
    add(place(sphere(0.052, 1, 0.75, 2.3, 22, 14), x, 0.055, -0.04), 'shoe', foot);
    add(place(new THREE.CapsuleGeometry(0.05, 0.16, 6, 16).scale(1.05, 0.3, 1), x, 0.016, -0.035, Math.PI / 2), 'sole', foot);
    add(lathe([[0.046, 0.05], [0.044, 0.1]], 20), 'shoe', foot).translate(x, 0, 0.005);
  }

  // birleştir: her malzeme bir grup
  const order = [];
  for (const p of parts) {
    let g = p.geo;
    if (!g.index) g = g; // tüm yerleşik geometriler indeksli
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'aTip'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.aTip) g.setAttribute('aTip', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
    const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const ws = p.w(g.attributes.position.getX(i), g.attributes.position.getY(i), g.attributes.position.getZ(i));
      for (let k = 0; k < ws.length && k < 4; k++) { si[i * 4 + k] = ws[k][0]; sw[i * 4 + k] = ws[k][1]; }
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    if (!order.includes(p.mat)) order.push(p.mat);
  }
  const byMat = order.map((m) => mergeGeometries(parts.filter((p) => p.mat === m).map((p) => p.geo), false));
  const geo = mergeGeometries(byMat, true);
  geo.computeBoundingSphere(); geo.boundingSphere.radius = 1.3; geo.boundingSphere.center.set(0, 0.9, 0);
  const res = { geo, order };
  geoCache.set(key, res);
  return res;
}

export function makeHuman(opt = {}) {
  const female = opt.female ?? Math.random() < 0.5;
  const police = !!opt.police;
  const skinC = opt.skin ?? pick(SKIN);
  const shirtC = police ? 0x1a2a6c : opt.shirt ?? pick(SHIRT);
  const pantsC = police ? 0x141c3a : opt.pants ?? pick(PANTS);
  const hairC = opt.hair ?? pick(HAIR);
  const hairStyle = female || opt.longHair ? 'long' : 'short';
  const type = { female, hair: hairStyle, police, beard: !female && !police && Math.random() < 0.3, longSleeve: police || Math.random() < 0.4 };
  const { geo, order } = humanGeometry(type);
  const lipC = new THREE.Color(skinC).lerp(new THREE.Color(0xa0453c), female ? 0.55 : 0.3).getHex();
  const matFor = {
    skin: MATS.skin(skinC), shirt: MATS.shirt(shirtC), pants: MATS.pants(pantsC), belt: MATS.belt(), shoe: MATS.shoe(police ? 0x111111 : pick([0x2b2b2b, 0x4e342e, 0x5d4037, 0xeeeeee])),
    sole: MATS.shoe(0x1a1a1a), hairC: MATS.hair(hairC), eyeW: MATS.eyeW(), iris: MATS.iris(pick(EYES)), pupil: MATS.pupil(), lip: MATS.lip(lipC),
    hat: MATS.shirt(0x0d1440), badge: MATS.metal(0xd4af37),
  };
  const mesh = new THREE.SkinnedMesh(geo, order.map((k) => matFor[k]));
  // iskelet
  const bp = BONE_POS(female), bones = [];
  for (let i = 0; i < bp.length; i++) {
    const b = new THREE.Bone(); const [x, y, z, par] = bp[i];
    if (par < 0) b.position.set(x, y, z); else { b.position.set(x - bp[par][0], y - bp[par][1], z - bp[par][2]); bones[par].add(b); }
    bones.push(b);
  }
  mesh.add(bones[0]);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = true; mesh.receiveShadow = true;
  const g = new THREE.Group(); g.add(mesh);
  const sc = (female ? 0.95 : 1) * rand(0.95, 1.06); g.scale.setScalar(sc);
  const bn = (k) => bones[B[k]];
  const hips = bn('hips'), spine = bn('spine'), chest = bn('chest'), head = bn('head'), jaw = bn('jaw');
  const armL = bn('armL'), armR = bn('armR'), foreL = bn('foreL'), foreR = bn('foreR'), legL = bn('legL'), legR = bn('legR'), shinL = bn('shinL'), shinR = bn('shinR'), footL = bn('footL'), footR = bn('footR');
  // elde tabanca (sağ el kemiğine bağlı)
  const gun = new THREE.Group();
  const gm = MATS.gun();
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.17), gm); slide.position.set(0, 0.03, -0.05); gun.add(slide);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.09, 0.035), MATS.shoe(0x222222)); grip.position.set(0, -0.015, 0.01); grip.rotation.x = 0.2; gun.add(grip);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 12), gm); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.035, -0.15); gun.add(barrel);
  gun.rotation.x = -Math.PI / 2; gun.position.set(0, -0.075, -0.01); gun.visible = false;
  bn('handR').add(gun);
  const H0 = hips.position.y;
  const parts = { hips, torso: chest, head, armL, armR, legL, legR, gun };
  let jawOpen = 0;
  return {
    group: g, parts, female, mesh,
    animate(phase, speed, aiming = false) {
      const s = Math.min(speed / 3, 1), run = Math.min(Math.max((speed - 3) / 3, 0), 1);
      const amp = (0.55 + run * 0.35) * s;
      const a = Math.sin(phase) * amp;
      legL.rotation.x = a; legR.rotation.x = -a;
      shinL.rotation.x = -(Math.max(0, -Math.sin(phase)) * (0.9 + run * 0.6) * s + 0.04);
      shinR.rotation.x = -(Math.max(0, Math.sin(phase)) * (0.9 + run * 0.6) * s + 0.04);
      footL.rotation.x = -shinL.rotation.x * 0.3 - a * 0.3; footR.rotation.x = -shinR.rotation.x * 0.3 + a * 0.3;
      armL.rotation.set(-a * 0.8, 0, -0.07); foreL.rotation.x = 0.18 + s * (0.25 + run * 0.6);
      if (aiming) { armR.rotation.set(Math.PI / 2 - 0.05, 0, 0.05); foreR.rotation.x = 0.02; armL.rotation.set(1.35, 0, 0.45); foreL.rotation.x = 0.35; chest.rotation.y = -0.15; }
      else { armR.rotation.set(a * 0.8, 0, 0.07); foreR.rotation.x = 0.18 + s * (0.25 + run * 0.6); chest.rotation.y = 0; }
      spine.rotation.set(run * 0.12, a * 0.12, 0);
      hips.position.y = H0 + Math.abs(Math.cos(phase)) * 0.035 * s - run * 0.03;
      hips.rotation.y = -a * 0.08;
      head.rotation.x = -run * 0.08;
      chest.scale.setScalar(1 + Math.sin(phase * 0.3 + speed) * 0.004);
      jawOpen *= 0.8; jaw.rotation.x = -jawOpen;
      legL.rotation.z = 0; legR.rotation.z = 0;
    },
    sit() {
      legL.rotation.x = legR.rotation.x = Math.PI / 2 - 0.05; shinL.rotation.x = shinR.rotation.x = -Math.PI / 2 + 0.1;
      legL.rotation.z = 0.06; legR.rotation.z = -0.06;
      hips.position.y = 0.55; armL.rotation.set(0.55, 0, -0.1); armR.rotation.set(0.55, 0, 0.1); foreL.rotation.x = foreR.rotation.x = 0.7;
    },
    talk(t) { head.rotation.y = Math.sin(t * 2) * 0.15; jawOpen = Math.abs(Math.sin(t * 14)) * 0.16; jaw.rotation.x = -jawOpen; armL.rotation.x = 0.3 + Math.sin(t * 3) * 0.25; foreL.rotation.x = 0.9; },
    die() {
      g.rotation.x = -Math.PI / 2; g.position.y += 0.12;
      armL.rotation.set(0.2, 0, -1.1); armR.rotation.set(-0.3, 0, 1.0); foreL.rotation.x = 0.3; foreR.rotation.x = 0.1;
      legL.rotation.set(0.1, 0, -0.15); legR.rotation.set(-0.15, 0, 0.12); shinL.rotation.x = -0.4; shinR.rotation.x = -0.1; head.rotation.y = 0.6;
    },
  };
}

// ------- Hayvanlar (yumuşak, yüksek poligonlu gövdeler, kürk dokulu PBR) -------
export const ANIMALS = {
  geyik: { name: 'Geyik', hp: 60, speed: 9, size: 1.0, color: 0x8b5a2b, meat: 'Geyik eti', pelt: 'Geyik postu', meatN: 3, flee: true },
  yabandomuzu: { name: 'Yaban domuzu', hp: 90, speed: 7, size: 0.8, color: 0x3d2b1f, meat: 'Domuz eti', pelt: 'Domuz derisi', meatN: 3, aggressive: 0.4 },
  tavsan: { name: 'Tavşan', hp: 15, speed: 8, size: 0.3, color: 0x9e8b72, meat: 'Tavşan eti', pelt: 'Tavşan kürkü', meatN: 1, flee: true },
  ayi: { name: 'Boz ayı', hp: 260, speed: 8, size: 1.5, color: 0x4a3020, meat: 'Ayı eti', pelt: 'Ayı postu', meatN: 5, aggressive: 1 },
  kurt: { name: 'Kurt', hp: 70, speed: 10, size: 0.8, color: 0x777777, meat: 'Kurt eti', pelt: 'Kurt postu', meatN: 1, aggressive: 0.8 },
};

const capsule = (r, len, rs = 22) => new THREE.CapsuleGeometry(r, Math.max(0.001, len), 10, rs);
export function makeAnimal(kind) {
  const A = ANIMALS[kind];
  const s = A.size;
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  const furM = MATS.fur(A.color);
  const lightM = MATS.fur(new THREE.Color(A.color).lerp(new THREE.Color(0xf5e6cc), 0.45).getHex());
  const darkM = MATS.fur(new THREE.Color(A.color).multiplyScalar(0.55).getHex());
  const mesh = (geo, m, parent, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };
  let bodyLen = 1.3 * s, bodyH = 0.55 * s, legH = 0.75 * s;
  if (kind === 'yabandomuzu') { bodyLen = 1.1 * s * 1.25; bodyH = 0.65 * s * 1.2; legH = 0.4; }
  if (kind === 'tavsan') { bodyLen = 0.45; bodyH = 0.3; legH = 0.12; }
  if (kind === 'ayi') { bodyLen = 1.9; bodyH = 1.0; legH = 0.7; }
  if (kind === 'kurt') { bodyLen = 1.1; bodyH = 0.4; legH = 0.55; }
  // gövde: göğüs daha dolgun, kalça daha dar
  const torsoGeo = capsule(bodyH / 2, bodyLen - bodyH, 28);
  { const p = torsoGeo.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), t = y / (bodyLen / 2); const k = 1 + 0.08 * t; p.setX(i, p.getX(i) * 0.82 * k); p.setZ(i, p.getZ(i) * k * (p.getZ(i) < 0 ? 0.92 : 1)); } torsoGeo.computeVertexNormals(); }
  const torso = mesh(torsoGeo, furM, body, 0, legH + bodyH / 2); torso.rotation.x = Math.PI / 2;
  // boyun ve baş
  const neckP = new THREE.Group(); neckP.position.set(0, legH + bodyH * 0.75, -bodyLen / 2 + bodyH * 0.15); body.add(neckP);
  const neckLen = kind === 'geyik' ? 0.55 : kind === 'tavsan' ? 0.04 : 0.18;
  const nk = mesh(capsule(bodyH * 0.22, neckLen, 18), furM, neckP, 0, neckLen / 2, -0.06); nk.rotation.x = -0.45;
  const headLen = bodyH * (kind === 'yabandomuzu' ? 0.95 : kind === 'tavsan' ? 0.75 : 0.8);
  const hd = mesh(new THREE.SphereGeometry(1, 32, 24), furM, neckP, 0, neckLen, -bodyH * 0.25); hd.scale.set(bodyH * 0.25, bodyH * 0.24, headLen * 0.42);
  const snoutLen = kind === 'tavsan' ? 0.06 : kind === 'yabandomuzu' ? headLen * 0.55 : kind === 'geyik' ? headLen * 0.32 : headLen * 0.5;
  const sn = mesh(capsule(bodyH * (kind === 'yabandomuzu' ? 0.13 : 0.1), snoutLen, 18), kind === 'ayi' || kind === 'kurt' ? lightM : furM, neckP, 0, neckLen - bodyH * 0.06, -bodyH * 0.25 - headLen * 0.45);
  sn.rotation.x = Math.PI / 2 + (kind === 'geyik' ? 0.45 : 0.15);
  const noseM = MATS.glossy(0x111111);
  const nose = mesh(new THREE.SphereGeometry(bodyH * (kind === 'yabandomuzu' ? 0.11 : 0.06), 16, 12), kind === 'yabandomuzu' ? MATS.skin(0x8d6e63) : noseM, neckP, 0, neckLen - bodyH * 0.08, -bodyH * 0.25 - headLen * 0.45 - snoutLen * 0.65);
  nose.scale.set(1, 0.8, 0.6);
  for (const sx of [-1, 1]) {
    const e = mesh(new THREE.SphereGeometry(Math.max(0.012, bodyH * 0.045), 16, 12), MATS.glossy(0x1a0f08), neckP, sx * bodyH * 0.2, neckLen + bodyH * 0.06, -bodyH * 0.25 - headLen * 0.22);
    e.scale.set(0.7, 1, 1);
  }
  const ear = (w, h, y, z, tilt) => { for (const sx of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(1, 16, 12), furM, neckP, sx * bodyH * 0.18, y, z); e.scale.set(w, h, w * 0.35); e.rotation.z = sx * tilt; } };
  if (kind === 'geyik') {
    ear(0.04, 0.09, neckLen + 0.17, -bodyH * 0.12, 0.9);
    const antM = MATS.horn(0xcbb994);
    for (const sx of [-1, 1]) {
      // ana dal; çatallar ana dalın üzerinde, ona bağlı
      const beam = new THREE.Group(); beam.position.set(sx * 0.07, neckLen + 0.16, -bodyH * 0.2); beam.rotation.set(0.35, 0, sx * -0.5); neckP.add(beam);
      const seg = (parent, len, r0, r1, rx, rz) => { const gq = new THREE.Group(); gq.rotation.set(rx, 0, rz); parent.add(gq); mesh(new THREE.CylinderGeometry(r1, r0, len, 12, 3), antM, gq, 0, len / 2, 0); const end = new THREE.Group(); end.position.y = len; gq.add(end); return { gq, end }; };
      const a1 = seg(beam, 0.22, 0.026, 0.021, 0, 0);
      const a2 = seg(a1.end, 0.2, 0.021, 0.016, 0.35, 0);
      const a3 = seg(a2.end, 0.16, 0.016, 0.01, 0.35, 0);
      seg(a1.end, 0.14, 0.014, 0.006, -1.1, 0);
      seg(a2.end, 0.13, 0.012, 0.005, -0.9, sx * 0.2);
      seg(a3.end, 0.09, 0.009, 0.004, -0.6, 0);
    }
  }
  if (kind === 'yabandomuzu') {
    ear(0.04, 0.07, neckLen + 0.15, -bodyH * 0.1, 0.5);
    for (const sx of [-1, 1]) { const t = mesh(new THREE.ConeGeometry(0.018, 0.13, 14), MATS.glossy(0xf0ead6), neckP, sx * 0.07, neckLen - 0.05, -bodyH * 0.25 - headLen * 0.75); t.rotation.set(-2.5, 0, sx * 0.3); }
    const mane = mesh(capsule(bodyH * 0.12, bodyLen * 0.5, 14), darkM, body, 0, legH + bodyH * 0.98, -bodyLen * 0.1); mane.rotation.x = Math.PI / 2; mane.scale.set(0.6, 1, 1);
  }
  if (kind === 'tavsan') {
    for (const sx of [-1, 1]) { const e = mesh(capsule(0.025, 0.15, 14), furM, neckP, sx * 0.035, neckLen + 0.15, -0.05); e.scale.set(1, 1, 0.45); e.rotation.set(0.25, 0, sx * 0.15); }
    mesh(new THREE.SphereGeometry(0.045, 16, 12), MATS.fur(0xffffff), body, 0, legH + bodyH * 0.7, bodyLen / 2);
  }
  if (kind === 'kurt' || kind === 'ayi') ear(kind === 'kurt' ? 0.05 : 0.07, kind === 'kurt' ? 0.08 : 0.06, neckLen + bodyH * 0.22, -bodyH * 0.18, kind === 'kurt' ? 0.25 : 0.6);
  if (kind === 'kurt' || kind === 'geyik') {
    const tl = kind === 'kurt' ? 0.42 : 0.12;
    const t = mesh(capsule(kind === 'kurt' ? 0.055 : 0.04, tl, 14), kind === 'geyik' ? MATS.fur(0xf5efe6) : furM, body, 0, legH + bodyH * 0.62, bodyLen / 2 + tl / 2);
    t.rotation.x = kind === 'kurt' ? 1.1 : 0.4;
  }
  if (kind === 'ayi') { const hump = mesh(new THREE.SphereGeometry(bodyH * 0.35, 24, 16), furM, body, 0, legH + bodyH * 0.85, -bodyLen * 0.25); hump.scale.set(1, 0.7, 1.2); }
  // bacaklar: üst (kalın) ve alt (ince) bölüm, toynak/pati
  const legs = [];
  const lw = Math.max(0.035, bodyH * 0.12);
  const hoof = kind === 'geyik' || kind === 'yabandomuzu';
  for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const p = new THREE.Group(); p.position.set(lx * bodyH * 0.26, legH + bodyH * 0.1, lz * bodyLen * 0.36);
    const up = mesh(capsule(lw * (lz > 0 ? 1.5 : 1.3), legH * 0.42, 16), furM, p, 0, -legH * 0.3, 0); up.scale.set(1, 1, lz > 0 ? 1.4 : 1.1);
    const lo = mesh(capsule(lw * 0.75, legH * 0.5, 14), furM, p, 0, -legH * 0.72, lz > 0 ? 0.03 : 0);
    if (hoof) mesh(new THREE.CylinderGeometry(lw * 0.7, lw * 0.95, 0.06, 16), MATS.glossy(0x1a1a1a), p, 0, -legH - bodyH * 0.07, 0);
    else { const paw = mesh(new THREE.SphereGeometry(lw * 1.25, 16, 10), darkM, p, 0, -legH - bodyH * 0.07, -lw * 0.4); paw.scale.set(1, 0.55, 1.3); }
    void lo; body.add(p); legs.push(p);
  }
  return {
    group: g, height: legH + bodyH,
    animate(phase, speed) {
      const a = Math.sin(phase) * Math.min(speed / 4, 1) * 0.6;
      legs[0].rotation.x = a; legs[3].rotation.x = a; legs[1].rotation.x = -a; legs[2].rotation.x = -a;
      body.position.y = Math.abs(Math.sin(phase)) * 0.05 * Math.min(speed / 4, 1) * (kind === 'tavsan' ? 3 : 1);
      torso.scale.x = 1 + Math.sin(phase * 0.5 + speed) * 0.01;
    },
    graze(t) { neckP.rotation.x = 0.9 + Math.sin(t * 2) * 0.1; },
    alert() { neckP.rotation.x = -0.2; },
    reset() { neckP.rotation.x = 0; },
    die() { g.rotation.z = Math.PI / 2; g.position.y += bodyH * 0.3; },
  };
}
