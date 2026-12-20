// Bitki örtüsü: oyuncunun etrafında rüzgârla dalgalanan çim, rüzgârda sallanan ağaçlar (yaprak titreşimi,
// mevsime göre renk ve yaprak dökümü), çam ağaçları ve kayalar.
import * as THREE from 'three';
import { pbr, tex } from '../textures.js';
import { SHARED } from './environment.js';
import { HALF, MAP, SURF } from './terrain.js';
import { mulberry32 } from '../util.js';

const WIND_GLSL = `
uniform float uTime; uniform float uWind; uniform vec2 uWindDir;
float whash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
`;

export function buildGrass(terrain) {
  const R = 48;              // çim alanı yarıçapı (m)
  const SP = 0.42;           // aralık
  const side = Math.floor((R * 2) / SP);
  const count = side * side;
  // 3 çapraz yapraktan oluşan küme
  const blade = new THREE.BufferGeometry();
  const pos = [], uv = [], nor = [];
  for (let b = 0; b < 3; b++) {
    const a = b * Math.PI / 3 + 0.3;
    const cx = Math.cos(a) * 0.09, cz = Math.sin(a) * 0.09;
    const ox = Math.cos(a + 1.2) * 0.06, oz = Math.sin(a + 1.2) * 0.06;
    const h = 0.55 + b * 0.12;
    // iki üçgen + uç
    pos.push(ox - cx, 0, oz - cz, ox + cx, 0, oz + cz, ox + cx * 0.5, h * 0.55, oz + cz * 0.5);
    pos.push(ox - cx, 0, oz - cz, ox + cx * 0.5, h * 0.55, oz + cz * 0.5, ox - cx * 0.5, h * 0.55, oz - cz * 0.5);
    pos.push(ox - cx * 0.5, h * 0.55, oz - cz * 0.5, ox + cx * 0.5, h * 0.55, oz + cz * 0.5, ox + cx * 0.1, h, oz + cz * 0.1);
    uv.push(0, 0, 1, 0, 1, 0.55, 0, 0, 1, 0.55, 0, 0.55, 0, 0.55, 1, 0.55, 0.5, 1);
    for (let k = 0; k < 9; k++) nor.push(0, 1, 0);
  }
  blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  blade.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const offsets = new Float32Array(count * 3);
  const rnd = mulberry32(5);
  let k = 0;
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    offsets[k++] = -R + i * SP + (rnd() - 0.5) * SP;
    offsets[k++] = -R + j * SP + (rnd() - 0.5) * SP;
    offsets[k++] = rnd();
  }
  // Sırayı karıştır: kalite ayarı ile örnek sayısı azaltılınca çim şerit değil, seyrek görünsün
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    for (let c = 0; c < 3; c++) { const t = offsets[i * 3 + c]; offsets[i * 3 + c] = offsets[j * 3 + c]; offsets[j * 3 + c] = t; }
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = null;
  geo.setAttribute('position', blade.attributes.position);
  geo.setAttribute('uv', blade.attributes.uv);
  geo.setAttribute('normal', blade.attributes.normal);
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(offsets, 3));
  geo.instanceCount = count;

  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uTime: SHARED.uTime, uWind: SHARED.uWind, uWindDir: SHARED.uWindDir, uPlayerPos: SHARED.uPlayerPos,
      uData: { value: terrain.dataTex }, uGrass: SHARED.uGrass, uGrassTip: SHARED.uGrassTip, uSnow: SHARED.uSnow,
      uR: { value: R }, uHalf: { value: HALF }, uMap: { value: MAP },
    });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
${WIND_GLSL}
attribute vec3 aOff; uniform vec3 uPlayerPos; uniform sampler2D uData; uniform float uR, uHalf, uMap;
uniform vec3 uGrass, uGrassTip; uniform float uSnow; varying vec3 vGCol;`)
      .replace('#include <begin_vertex>', `
  vec2 cam = uPlayerPos.xz;
  vec2 wp = cam + mod(aOff.xy - cam + uR, 2.0*uR) - uR;
  vec2 tuv = (wp + uHalf) / uMap;
  vec4 d = texture2D(uData, tuv);
  float dens = d.g;
  float rnd = whash(floor(wp*3.0));
  float edge = 1.0 - smoothstep(uR*0.7, uR, length(wp-cam));
  float sc = (rnd < dens ? 1.0 : 0.0) * (0.6 + aOff.z*0.8) * mix(1.0, 0.35, uSnow) * (0.3 + 0.7*edge);
  float ang = aOff.z * 6.2831;
  vec3 p = position * sc;
  p.xz = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xz;
  float hgt = uv.y;
  // rüzgâr: büyük dalgalar + titreşim
  float wave = sin(dot(wp, uWindDir)*0.35 - uTime*(1.2+uWind*2.0)) * 0.5 + 0.5;
  float flutter = sin(uTime*7.0 + rnd*30.0) * 0.08;
  float bend = (wave*0.55 + 0.25 + flutter) * uWind * hgt * hgt;
  p.xz += uWindDir * bend * 0.9;
  p.y -= bend * 0.25;
  // oyuncu çimi ezer/iter
  vec2 away = wp - cam; float pd = length(away);
  if (pd < 1.2 && pd > 0.01) { p.xz += normalize(away) * (1.2-pd) * 0.6 * hgt; p.y *= 0.5 + pd*0.4; }
  vec3 transformed = vec3(wp.x + p.x, d.r + p.y - 0.05, wp.y + p.z);
  vGCol = mix(uGrass*(0.7+rnd*0.3), uGrassTip, hgt) * mix(0.45, 1.0, smoothstep(0.0, 0.6, hgt));
  vGCol = mix(vGCol, vec3(0.9,0.92,0.95), uSnow*hgt*0.8);`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0,1.0,0.0);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGCol;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = vGCol;');
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

// Ağaç yaprakları ve gövdeler için ortak rüzgâr deformasyonu
function treeWindPatch(mat, isLeaves, isPine) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uTime: SHARED.uTime, uWind: SHARED.uWind, uWindDir: SHARED.uWindDir,
      uLeaf: SHARED.uLeaf, uLeaf2: SHARED.uLeaf2, uSnow: SHARED.uSnow, uLeafDensity: SHARED.uLeafDensity,
    });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
${WIND_GLSL}
attribute float aBlob; uniform float uLeafDensity; varying float vLeafMix; varying float vTop;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec3 ipos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  float ph = whash(ipos.xz) * 6.2831;
  vLeafMix = fract(aBlob + whash(ipos.xz) * 0.37);
  vTop = normal.y;
  ${isLeaves && !isPine ? `
  // kışın yaprak kümeleri küçülür ve kaybolur
  float keep = step(vLeafMix, uLeafDensity + 0.05);
  transformed *= mix(0.0, 1.0, keep) * mix(0.55, 1.0, uLeafDensity);` : ''}
  float hgt = max(position.y, 0.0);
  float sway = (sin(uTime*(0.9+uWind*0.8) + ph) * 0.6 + sin(uTime*2.1 + ph*1.7) * 0.25 + 0.6) * uWind;
  transformed.xz += uWindDir * sway * hgt * hgt * 0.012;
  ${isLeaves ? `
  // yaprak titreşimi
  float fl = sin(uTime*9.0 + position.x*4.0 + position.z*3.0 + ph) * cos(uTime*6.5 + position.y*5.0);
  transformed += normal * fl * 0.06 * (0.3 + uWind);` : ''}`);
    if (isLeaves) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform vec3 uLeaf, uLeaf2; uniform float uSnow; varying float vLeafMix; varying float vTop;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  ${isPine ? 'diffuseColor.rgb = vec3(0.10,0.26,0.12) * (0.8+vLeafMix*0.4);' : 'diffuseColor.rgb = mix(uLeaf, uLeaf2, step(0.72, vLeafMix)) * (0.8+vLeafMix*0.35);'}
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93,0.95,0.98), uSnow * smoothstep(0.2, 0.8, vTop) * 0.85);`);
    }
  };
}

export function buildTrees(terrain, collision, extra = []) {
  const rnd = mulberry32(99);
  const decid = [], pines = [];
  const tries = 26000;
  for (let n = 0; n < tries; n++) {
    const x = -HALF + 40 + rnd() * (MAP - 80), z = -HALF + 40 + rnd() * (MAP - 80);
    const s = terrain.surf[terrain.idx(Math.round((x + HALF) / 2), Math.round((z + HALF) / 2))];
    if (s !== SURF.GRASS && s !== SURF.MUD) continue;
    if (!terrain.isNature(x, z)) continue;
    const h = terrain.heightAt(x, z);
    if (h < 1.5 || h > 135) continue;
    // orman yoğunluğu: dağ eteklerinde ve batıda daha fazla
    const forest = (z < -120 ? 0.7 : 0.18) + (x < -150 ? 0.25 : 0);
    if (rnd() > forest) continue;
    const pine = h > 45 || rnd() < 0.3;
    const sc = 0.8 + rnd() * 0.7;
    (pine ? pines : decid).push({ x, z, y: h - 0.2, s: sc, r: rnd() * 6.28 });
  }
  // Şehir parkı ve kaldırım ağaçları
  for (const e of extra) decid.push({ x: e.x, z: e.z, y: e.y, s: e.s || 0.8, r: rnd() * 6.28 });
  const group = new THREE.Group();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();

  // Yaprak döken ağaç
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 5, 7); trunkGeo.translate(0, 2.5, 0);
  trunkGeo.setAttribute('aBlob', new THREE.BufferAttribute(new Float32Array(trunkGeo.attributes.position.count).fill(0.5), 1));
  const leafGeo = mergeLeafBlobs();
  const trunkMat = pbr('bark', 0x6a4c38, { repeat: [2, 3], roughness: 1 });
  treeWindPatch(trunkMat, false, false);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, flatShading: true, normalMap: tex('fur').normalMap, normalScale: new THREE.Vector2(1.5, 1.5) });
  treeWindPatch(leafMat, true, false);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, decid.length);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, decid.length);
  decid.forEach((t, i) => {
    q.setFromAxisAngle(v.set(0, 1, 0), t.r); sc.setScalar(t.s);
    m4.compose(v.set(t.x, t.y, t.z), q, sc);
    trunks.setMatrixAt(i, m4); leaves.setMatrixAt(i, m4);
    collision.addCircle(t.x, t.z, 0.35 * t.s, t.y - 1, t.y + 6, 'tree');
  });
  // Çam
  const pTrunkGeo = new THREE.CylinderGeometry(0.15, 0.3, 4, 6); pTrunkGeo.translate(0, 2, 0);
  pTrunkGeo.setAttribute('aBlob', new THREE.BufferAttribute(new Float32Array(pTrunkGeo.attributes.position.count).fill(0.5), 1));
  const pineGeo = mergePineCones();
  const pTrunkMat = pbr('bark', 0x5a3c2a, { repeat: [2, 3], roughness: 1 });
  treeWindPatch(pTrunkMat, false, true);
  const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true, normalMap: tex('fur').normalMap, normalScale: new THREE.Vector2(1.5, 1.5) });
  treeWindPatch(pineMat, true, true);
  const pTrunks = new THREE.InstancedMesh(pTrunkGeo, pTrunkMat, pines.length);
  const pLeaves = new THREE.InstancedMesh(pineGeo, pineMat, pines.length);
  pines.forEach((t, i) => {
    q.setFromAxisAngle(v.set(0, 1, 0), t.r); sc.setScalar(t.s * 1.2);
    m4.compose(v.set(t.x, t.y, t.z), q, sc);
    pTrunks.setMatrixAt(i, m4); pLeaves.setMatrixAt(i, m4);
    collision.addCircle(t.x, t.z, 0.35 * t.s, t.y - 1, t.y + 8, 'tree');
  });
  const leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  treeWindPatch(leafDepth, true, false);
  leaves.customDepthMaterial = leafDepth;
  for (const m of [trunks, leaves, pTrunks, pLeaves]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); group.add(m); }
  group.userData.count = decid.length + pines.length;

  // Kayalar
  const rocks = [];
  for (let n = 0; n < 9000 && rocks.length < 900; n++) {
    const x = -HALF + 30 + rnd() * (MAP - 60), z = -HALF + 30 + rnd() * (MAP - 60);
    const s = terrain.surf[terrain.idx(Math.round((x + HALF) / 2), Math.round((z + HALF) / 2))];
    if (s !== SURF.ROCK && !(s === SURF.GRASS && rnd() < 0.04)) continue;
    if (!terrain.isNature(x, z)) continue;
    const h = terrain.heightAt(x, z);
    if (h < 1) continue;
    rocks.push({ x, z, y: h, s: 0.5 + rnd() * rnd() * 3.5, r: rnd() * 6.28 });
  }
  const rockGeo = new THREE.DodecahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const k = 1 + (Math.sin(rp.getX(i) * 5.1) * Math.cos(rp.getZ(i) * 4.3)) * 0.18;
    rp.setXYZ(i, rp.getX(i) * k * 1.2, rp.getY(i) * k * 0.7, rp.getZ(i) * k);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a8680, roughness: 0.92, flatShading: true });
  rockMat.onBeforeCompile = (sh) => {
    sh.uniforms.uSnow = SHARED.uSnow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = normal.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSnow; varying float vUp;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94,0.95,0.98), uSnow*smoothstep(0.3,0.8,vUp));');
  };
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
  rocks.forEach((r, i) => {
    q.setFromEuler(new THREE.Euler(rnd() * 0.4, r.r, rnd() * 0.4)); sc.setScalar(r.s);
    m4.compose(v.set(r.x, r.y - r.s * 0.25, r.z), q, sc);
    rockMesh.setMatrixAt(i, m4);
    if (r.s > 0.8) collision.addCircle(r.x, r.z, r.s * 1.0, r.y - 2, r.y + r.s * 0.6, 'rock');
  });
  rockMesh.castShadow = true; rockMesh.receiveShadow = true;
  group.add(rockMesh);
  return group;
}

function mergeLeafBlobs() {
  const parts = [];
  const rnd = mulberry32(3);
  const blobs = [[0, 5.6, 0, 1.9], [1.1, 5.0, 0.4, 1.3], [-1.0, 5.1, -0.5, 1.4], [0.3, 6.6, -0.3, 1.3], [-0.4, 4.6, 1.0, 1.2], [0.6, 4.7, -1.0, 1.2]];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.userData.blob = rnd();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 0.85 + rnd() * 0.3; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
    g.translate(x, y, z);
    const ng = g.toNonIndexed(); ng.userData.blob = g.userData.blob;
    parts.push(ng);
  }
  return mergeGeos(parts);
}
function mergePineCones() {
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.ConeGeometry(2.2 - i * 0.45, 2.6, 8);
    g.translate(0, 3.2 + i * 1.5, 0);
    const ng = g.toNonIndexed(); ng.userData.blob = 0.2 + i * 0.2;
    parts.push(ng);
  }
  return mergeGeos(parts);
}
export function mergeGeos(geos) {
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), blob = new Float32Array(total), uvs = new Float32Array(total * 2);
  let o = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    blob.fill(g.userData.blob ?? 0.5, o, o + g.attributes.position.count);
    if (g.attributes.uv) uvs.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('aBlob', new THREE.BufferAttribute(blob, 1));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return out;
}

// Sonbaharda/rüzgârda uçuşan yapraklar
export class FallingLeaves {
  constructor(scene) {
    const n = 400;
    this.p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.p.set([Math.random() * 60 - 30, Math.random() * 12, Math.random() * 60 - 30], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    this.mat = new THREE.PointsMaterial({ color: 0xc0601a, size: 0.18 });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false;
    scene.add(this.pts);
  }
  update(dt, cam, season, nature) {
    const show = (season === 'sonbahar' || (season === 'yaz' && SHARED.uWind.value > 1)) && nature;
    this.pts.visible = show;
    if (!show) return;
    this.mat.color.copy(SHARED.uLeaf.value);
    const w = SHARED.uWindDir.value, ws = SHARED.uWind.value, t = SHARED.uTime.value, p = this.p;
    for (let i = 0; i < p.length; i += 3) {
      p[i] += (w.x * ws * 2.5 + Math.sin(t * 2 + i) * 0.6) * dt;
      p[i + 2] += (w.y * ws * 2.5 + Math.cos(t * 1.7 + i) * 0.6) * dt;
      p[i + 1] -= (0.6 + Math.sin(t * 3 + i) * 0.4) * dt;
      if (p[i + 1] < cam.y - 3 || Math.abs(p[i] - cam.x) > 30 || Math.abs(p[i + 2] - cam.z) > 30) {
        p[i] = cam.x + Math.random() * 60 - 30; p[i + 1] = cam.y + 4 + Math.random() * 8; p[i + 2] = cam.z + Math.random() * 60 - 30;
      }
    }
    this.pts.geometry.attributes.position.needsUpdate = true;
  }
}
