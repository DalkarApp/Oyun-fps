// İnsan ve hayvan modelleri (prosedürel, düşük poligon). İnsan saçları rüzgârla dalgalanır.
import * as THREE from 'three';
import { SHARED } from './world/environment.js';
import { pick, rand } from './util.js';

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const matCache = new Map();
function mat(color, rough = 0.8, metal = 0) {
  const k = color + '_' + rough + '_' + metal;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
  return matCache.get(k);
}

// Saç malzemesi: kökten uca doğru artan rüzgâr dalgalanması (dünya rüzgâr yönünde)
const hairMats = new Map();
function hairMat(color) {
  if (hairMats.has(color)) return hairMats.get(color);
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: SHARED.uTime, uWind: SHARED.uWind, uWindDir: SHARED.uWindDir });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
uniform float uTime; uniform float uWind; uniform vec2 uWindDir; attribute float aTip;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec3 wl = normalize((inverse(modelMatrix) * vec4(uWindDir.x, 0.0, uWindDir.y, 0.0)).xyz + vec3(0.0001));
  vec3 org = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
  float ph = org.x*0.37 + org.z*0.61 + position.x*9.0 + position.z*7.0;
  float tip = aTip*aTip;
  float wv = (0.55 + 0.45*sin(uTime*(3.0+uWind*5.0) + ph)) * (0.15 + uWind);
  transformed += wl * wv * tip * 0.09;
  transformed.y += sin(uTime*6.0 + ph) * 0.01 * tip * uWind;`);
  };
  hairMats.set(color, m);
  return m;
}
function hairStrand(w, h, d, segs = 4) {
  const g = new THREE.BoxGeometry(w, h, d, 1, segs, 1);
  g.translate(0, -h / 2, 0); // kök üstte
  const p = g.attributes.position, tip = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) tip[i] = -p.getY(i) / h;
  g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
  return g;
}

export const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
export const HAIR = [0x2b1b0e, 0x111111, 0x5a3a1a, 0xa0703a, 0xd9b26a, 0x777777];
export const SHIRT = [0xc0392b, 0x2980b9, 0x27ae60, 0x8e44ad, 0xf39c12, 0x34495e, 0xecf0f1, 0x16a085, 0xd35400, 0x7f8c8d];
export const PANTS = [0x2c3e50, 0x1b2631, 0x5d4037, 0x424242, 0x283593, 0x6d4c41];

export function makeHuman(opt = {}) {
  const female = opt.female ?? Math.random() < 0.5;
  const skin = opt.skin ?? pick(SKIN);
  const shirt = opt.shirt ?? pick(SHIRT);
  const pants = opt.pants ?? pick(PANTS);
  const hair = opt.hair ?? pick(HAIR);
  const police = !!opt.police;
  const g = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 0.95; g.add(hips);
  const torso = new THREE.Mesh(box(female ? 0.42 : 0.48, 0.62, 0.26), mat(police ? 0x1a2a6c : shirt));
  torso.position.y = 0.33; hips.add(torso);
  const pelvis = new THREE.Mesh(box(0.42, 0.18, 0.25), mat(pants)); pelvis.position.y = -0.02; hips.add(pelvis);
  const neck = new THREE.Mesh(box(0.12, 0.1, 0.12), mat(skin)); neck.position.y = 0.69; hips.add(neck);
  const head = new THREE.Group(); head.position.y = 0.82; hips.add(head);
  const skull = new THREE.Mesh(box(0.24, 0.27, 0.25), mat(skin)); head.add(skull);
  // yüz: gözler
  const eyeM = mat(0x111111, 0.3);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(box(0.04, 0.03, 0.01), eyeM); e.position.set(s * 0.06, 0.03, -0.127); head.add(e); }
  const mouth = new THREE.Mesh(box(0.08, 0.015, 0.01), mat(0x7a3b2e)); mouth.position.set(0, -0.07, -0.127); head.add(mouth);
  // saç
  const hm = hairMat(hair);
  const hairG = new THREE.Group(); head.add(hairG);
  const cap = new THREE.Mesh(box(0.26, 0.08, 0.27), hm); cap.position.y = 0.15; hairG.add(cap);
  if (police) {
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.1, 10), mat(0x0d1440)); hat.position.y = 0.2; head.add(hat);
    const visor = new THREE.Mesh(box(0.22, 0.02, 0.1), mat(0x111111)); visor.position.set(0, 0.16, -0.15); head.add(visor);
  } else if (female || opt.longHair) {
    // uzun saç telleri: arkada ve yanlarda
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Mesh(hairStrand(0.05, rand(0.3, 0.45), 0.05), hm);
      const a = (i / 8 - 0.5) * 2.6;
      s.position.set(Math.sin(a) * 0.13, 0.13, Math.cos(a) * 0.13);
      hairG.add(s);
    }
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(hairStrand(0.07, rand(0.35, 0.5), 0.04), hm);
      s.position.set((i - 2.5) * 0.045, 0.12, 0.13);
      hairG.add(s);
    }
  } else {
    // kısa saç tutamları
    for (let i = 0; i < 7; i++) {
      const s = new THREE.Mesh(hairStrand(0.06, rand(0.06, 0.11), 0.06, 2), hm);
      s.position.set(rand(-0.1, 0.1), 0.2, rand(-0.1, 0.12));
      s.rotation.x = Math.PI + rand(-0.4, 0.4); s.rotation.z = rand(-0.4, 0.4);
      hairG.add(s);
    }
    const back = new THREE.Mesh(hairStrand(0.25, 0.12, 0.04, 2), hm); back.position.set(0, 0.13, 0.13); hairG.add(back);
  }
  // kollar
  const mkLimb = (w, h, color, color2) => {
    const pivot = new THREE.Group();
    const upper = new THREE.Mesh(box(w, h * 0.5, w), mat(color)); upper.position.y = -h * 0.25; pivot.add(upper);
    const lower = new THREE.Mesh(box(w * 0.9, h * 0.5, w * 0.9), mat(color2)); lower.position.y = -h * 0.75; pivot.add(lower);
    return pivot;
  };
  const armL = mkLimb(0.11, 0.62, police ? 0x1a2a6c : shirt, skin); armL.position.set(-0.3, 0.6, 0); hips.add(armL);
  const armR = mkLimb(0.11, 0.62, police ? 0x1a2a6c : shirt, skin); armR.position.set(0.3, 0.6, 0); hips.add(armR);
  const legL = mkLimb(0.15, 0.9, pants, pants); legL.position.set(-0.11, -0.05, 0); hips.add(legL);
  const legR = mkLimb(0.15, 0.9, pants, pants); legR.position.set(0.11, -0.05, 0); hips.add(legR);
  for (const leg of [legL, legR]) { const shoe = new THREE.Mesh(box(0.16, 0.08, 0.26), mat(0x222222)); shoe.position.set(0, -0.88, -0.04); leg.add(shoe); }
  if (police) { const badge = new THREE.Mesh(box(0.06, 0.06, 0.01), mat(0xd4af37, 0.3, 0.9)); badge.position.set(-0.12, 0.45, -0.135); hips.add(badge); }
  // elinde silah (isteğe bağlı)
  const gun = new THREE.Mesh(box(0.05, 0.1, 0.3), mat(0x222222, 0.4, 0.6)); gun.position.set(0, -0.6, -0.12); gun.visible = false; armR.add(gun);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  const parts = { hips, torso, head, armL, armR, legL, legR, gun };
  return {
    group: g, parts, female,
    animate(phase, speed, aiming = false) {
      const a = Math.sin(phase) * Math.min(speed / 3, 1) * 0.7;
      legL.rotation.x = a; legR.rotation.x = -a;
      armL.rotation.x = -a * 0.8;
      if (aiming) { armR.rotation.x = -Math.PI / 2; armR.rotation.z = 0; }
      else { armR.rotation.x = a * 0.8; armR.rotation.z = 0; }
      hips.position.y = 0.95 + Math.abs(Math.cos(phase)) * 0.04 * Math.min(speed / 3, 1);
    },
    sit() { legL.rotation.x = legR.rotation.x = -Math.PI / 2; hips.position.y = 0.55; armL.rotation.x = armR.rotation.x = -0.9; },
    talk(t) { head.rotation.y = Math.sin(t * 2) * 0.15; mouth.scale.y = 1 + Math.abs(Math.sin(t * 14)) * 3; armL.rotation.x = Math.sin(t * 3) * 0.3 - 0.3; },
    die() { g.rotation.x = -Math.PI / 2; g.position.y += 0.15; },
  };
}

// ------- Hayvanlar -------
export const ANIMALS = {
  geyik: { name: 'Geyik', hp: 60, speed: 9, size: 1.0, color: 0x8b5a2b, meat: 'Geyik eti', pelt: 'Geyik postu', meatN: 3, flee: true },
  yabandomuzu: { name: 'Yaban domuzu', hp: 90, speed: 7, size: 0.8, color: 0x3d2b1f, meat: 'Domuz eti', pelt: 'Domuz derisi', meatN: 3, aggressive: 0.4 },
  tavsan: { name: 'Tavşan', hp: 15, speed: 8, size: 0.3, color: 0x9e8b72, meat: 'Tavşan eti', pelt: 'Tavşan kürkü', meatN: 1, flee: true },
  ayi: { name: 'Boz ayı', hp: 260, speed: 8, size: 1.5, color: 0x4a3020, meat: 'Ayı eti', pelt: 'Ayı postu', meatN: 5, aggressive: 1 },
  kurt: { name: 'Kurt', hp: 70, speed: 10, size: 0.8, color: 0x777777, meat: 'Kurt eti', pelt: 'Kurt postu', meatN: 1, aggressive: 0.8 },
};

export function makeAnimal(kind) {
  const A = ANIMALS[kind];
  const s = A.size;
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  const furM = mat(A.color, 0.95);
  const lightM = mat(new THREE.Color(A.color).multiplyScalar(1.4).getHex(), 0.95);
  let bodyLen = 1.3 * s, bodyH = 0.55 * s, legH = 0.75 * s;
  if (kind === 'yabandomuzu') { bodyLen = 1.1 * s * 1.25; bodyH = 0.65 * s * 1.2; legH = 0.4; }
  if (kind === 'tavsan') { bodyLen = 0.45; bodyH = 0.3; legH = 0.12; }
  if (kind === 'ayi') { bodyLen = 1.9; bodyH = 1.0; legH = 0.7; }
  if (kind === 'kurt') { bodyLen = 1.1; bodyH = 0.4; legH = 0.55; }
  const torso = new THREE.Mesh(box(bodyH * 0.9, bodyH, bodyLen), furM);
  torso.position.y = legH + bodyH / 2; body.add(torso);
  const belly = new THREE.Mesh(box(bodyH * 0.75, bodyH * 0.2, bodyLen * 0.8), lightM);
  belly.position.y = legH + bodyH * 0.08; body.add(belly);
  // baş ve boyun
  const neckP = new THREE.Group(); neckP.position.set(0, legH + bodyH * 0.8, -bodyLen / 2); body.add(neckP);
  const neckLen = kind === 'geyik' ? 0.6 : kind === 'tavsan' ? 0.05 : 0.2;
  const neck = new THREE.Mesh(box(bodyH * 0.4, neckLen, bodyH * 0.4), furM); neck.position.set(0, neckLen / 2, -0.05); neck.rotation.x = -0.4; neckP.add(neck);
  const headM = new THREE.Mesh(box(bodyH * 0.5, bodyH * 0.45, bodyH * (kind === 'yabandomuzu' ? 1.0 : 0.8)), furM);
  headM.position.set(0, neckLen, -bodyH * 0.45); neckP.add(headM);
  const eyeM = mat(0x050505, 0.2);
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(box(0.03, 0.03, 0.03), eyeM); e.position.set(sx * bodyH * 0.25, neckLen + bodyH * 0.07, -bodyH * 0.7); neckP.add(e); }
  if (kind === 'geyik') {
    const antM = mat(0xd8c8a8, 0.8);
    for (const sx of [-1, 1]) {
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.5, 5), antM); a.position.set(sx * 0.12, neckLen + 0.4, -0.25); a.rotation.z = sx * 0.4; neckP.add(a);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.25, 5), antM); b.position.set(sx * 0.25, neckLen + 0.55, -0.3); b.rotation.x = -0.6; neckP.add(b);
    }
    for (const sx of [-1, 1]) { const ear = new THREE.Mesh(box(0.05, 0.14, 0.03), furM); ear.position.set(sx * 0.15, neckLen + 0.2, -0.2); ear.rotation.z = sx * 0.6; neckP.add(ear); }
  }
  if (kind === 'yabandomuzu') {
    const tusk = mat(0xf0ead6, 0.4);
    for (const sx of [-1, 1]) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.15, 5), tusk); t.position.set(sx * 0.12, neckLen - 0.05, -bodyH * 0.9); t.rotation.x = -2.4; neckP.add(t); }
    const snout = new THREE.Mesh(box(0.2, 0.16, 0.1), mat(0x6b4a3a)); snout.position.set(0, neckLen - 0.05, -bodyH * 0.98); neckP.add(snout);
  }
  if (kind === 'tavsan') {
    for (const sx of [-1, 1]) { const ear = new THREE.Mesh(box(0.04, 0.2, 0.02), furM); ear.position.set(sx * 0.05, neckLen + 0.18, -0.1); neckP.add(ear); }
    const tail = new THREE.Mesh(box(0.08, 0.08, 0.08), mat(0xffffff)); tail.position.set(0, legH + bodyH * 0.7, bodyLen / 2); body.add(tail);
  }
  if (kind === 'kurt' || kind === 'ayi') {
    for (const sx of [-1, 1]) { const ear = new THREE.Mesh(box(0.08, 0.1, 0.04), furM); ear.position.set(sx * 0.12, neckLen + bodyH * 0.3, -bodyH * 0.3); neckP.add(ear); }
    const snout = new THREE.Mesh(box(bodyH * 0.25, bodyH * 0.2, bodyH * 0.35), lightM); snout.position.set(0, neckLen - 0.05, -bodyH * 0.85); neckP.add(snout);
  }
  if (kind === 'kurt' || kind === 'geyik') {
    const tail = new THREE.Mesh(box(0.08, 0.08, kind === 'kurt' ? 0.45 : 0.15), furM); tail.position.set(0, legH + bodyH * 0.7, bodyLen / 2 + 0.15); tail.rotation.x = 0.5; body.add(tail);
  }
  // bacaklar
  const legs = [];
  const lw = Math.max(0.06, bodyH * 0.22);
  for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const p = new THREE.Group(); p.position.set(lx * bodyH * 0.3, legH, lz * bodyLen * 0.38);
    const leg = new THREE.Mesh(box(lw, legH, lw), furM); leg.position.y = -legH / 2; p.add(leg);
    const hoof = new THREE.Mesh(box(lw * 1.1, 0.05, lw * 1.2), mat(0x1a1a1a)); hoof.position.y = -legH + 0.02; p.add(hoof);
    body.add(p); legs.push(p);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return {
    group: g, height: legH + bodyH,
    animate(phase, speed) {
      const a = Math.sin(phase) * Math.min(speed / 4, 1) * 0.6;
      legs[0].rotation.x = a; legs[3].rotation.x = a; legs[1].rotation.x = -a; legs[2].rotation.x = -a;
      body.position.y = Math.abs(Math.sin(phase)) * 0.05 * Math.min(speed / 4, 1) * (kind === 'tavsan' ? 3 : 1);
    },
    graze(t) { neckP.rotation.x = 0.9 + Math.sin(t * 2) * 0.1; },
    alert() { neckP.rotation.x = -0.2; },
    reset() { neckP.rotation.x = 0; },
    die() { g.rotation.z = Math.PI / 2; g.position.y += bodyH * 0.3; },
  };
}
