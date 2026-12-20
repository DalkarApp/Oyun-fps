// Arazi: yükseklik haritası, zemin türleri (çim, çamur, kaya, kum, asfalt, toprak yol, kar),
// arazi ağı ve çim/ağaç gölgelendiricileri için yükseklik dokusu.
import * as THREE from 'three';
import { makeNoise2D, smoothstep, clamp, lerp } from '../util.js';
import { tex } from '../textures.js';

export const MAP = 1600;            // metre, -800..800
export const HALF = MAP / 2;
export const CELL = 2;              // ızgara çözünürlüğü (m)
export const N = MAP / CELL;        // 800
export const WATER_LEVEL = 0;
export const CITY = { x0: -80, x1: 380, z0: -60, z1: 380, h: 8 };
export const TRACK = { cx: 600, cz: 150, rx: 150, rz: 85, h: 8 };
export const LAKE = { x: -380, z: 120, r: 115 };

export const SURF = { GRASS: 0, MUD: 1, ROCK: 2, SAND: 3, ASPHALT: 4, DIRT: 5, SNOW: 6, CONCRETE: 7, WATER: 8 };
export const SURF_NAME = ['Çim', 'Çamur', 'Kaya', 'Kum', 'Asfalt', 'Toprak yol', 'Kar', 'Beton', 'Su'];
// Araç fiziği için: tutunma, yuvarlanma direnci, sarsıntı
export const SURF_PHYS = [
  { grip: 0.85, drag: 0.9, bump: 0.15 },  // çim
  { grip: 0.35, drag: 3.2, bump: 0.25 },  // çamur
  { grip: 0.7, drag: 1.4, bump: 1.0 },    // kaya
  { grip: 0.55, drag: 2.0, bump: 0.1 },   // kum
  { grip: 1.0, drag: 0.35, bump: 0.0 },   // asfalt
  { grip: 0.75, drag: 0.8, bump: 0.35 },  // toprak yol
  { grip: 0.4, drag: 1.6, bump: 0.1 },    // kar
  { grip: 0.95, drag: 0.4, bump: 0.0 },   // beton
  { grip: 0.2, drag: 6.0, bump: 0.0 },    // su
];

// Şehir yolları
export const CITY_ROADS_X = [-40, 40, 120, 200, 280, 360]; // z sabit, x boyunca uzanan
export const CITY_ROADS_Z = [-60, 20, 100, 180, 260, 340]; // x sabit
export const ROAD_W = 12;
export const SIDEWALK = 3;

// Şehir dışı yollar (çoklu çizgiler): [genişlik, tür, noktalar]
export const ROADS = [
  { w: 10, type: SURF.ASPHALT, pts: [[380, 120], [450, 140], [450, 150]] },            // pist bağlantısı
  { w: 7, type: SURF.DIRT, pts: [[100, -60], [90, -140], [40, -230], [60, -330], [10, -430], [-60, -520], [-40, -600]] }, // dağ yolu
  { w: 8, type: SURF.ASPHALT, pts: [[-80, 120], [-160, 125], [-240, 120]] },           // göl yolu
  { w: 8, type: SURF.ASPHALT, pts: [[180, 380], [190, 440], [200, 480]] },             // sahil yolu
  { w: 6, type: SURF.DIRT, pts: [[-240, 120], [-300, 30], [-300, -120], [-200, -260], [-100, -330], [40, -230]] }, // orman yolu
];

const nA = makeNoise2D(1337), nB = makeNoise2D(4242), nC = makeNoise2D(9001), nD = makeNoise2D(77);

function fbm(n, x, z, oct, lac = 2, gain = 0.5) {
  let a = 1, f = 1, s = 0, t = 0;
  for (let i = 0; i < oct; i++) { s += a * n(x * f, z * f); t += a; a *= gain; f *= lac; }
  return s / t;
}
function ridged(n, x, z, oct) {
  let a = 1, f = 1, s = 0, t = 0;
  for (let i = 0; i < oct; i++) { const v = 1 - Math.abs(n(x * f, z * f)); s += a * v * v; t += a; a *= 0.5; f *= 2.1; }
  return s / t;
}
function distToRect(x, z, r) {
  const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz);
}
function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, wx = px - ax, wz = pz - az;
  const t = clamp((wx * vx + wz * vz) / (vx * vx + vz * vz), 0, 1);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}
export function roadDist(x, z, road) {
  let d = Infinity;
  for (let i = 0; i < road.pts.length - 1; i++) {
    const a = road.pts[i], b = road.pts[i + 1];
    d = Math.min(d, segDist(x, z, a[0], a[1], b[0], b[1]));
  }
  return d;
}
export function trackDist(x, z) {
  // elips pist merkez hattına yaklaşık uzaklık
  const dx = (x - TRACK.cx) / TRACK.rx, dz = (z - TRACK.cz) / TRACK.rz;
  const r = Math.hypot(dx, dz);
  return Math.abs(r - 1) * Math.min(TRACK.rx, TRACK.rz);
}

function rawHeight(x, z) {
  let h = 9 + fbm(nA, x * 0.0025, z * 0.0025, 5) * 9 + fbm(nB, x * 0.012, z * 0.012, 3) * 1.6;
  // Kuzey dağları
  const m = smoothstep(-120, -620, z) * (0.55 + 0.45 * smoothstep(-760, -300, Math.abs(x) * -1 - 300));
  h += m * (ridged(nC, x * 0.0032, z * 0.0032, 5) * 230 + 20);
  h += smoothstep(-100, -600, z) * smoothstep(500, 780, Math.abs(x)) * 60;
  // Şehir düzlüğü
  const fc = 1 - smoothstep(0, 60, distToRect(x, z, CITY));
  h = lerp(h, CITY.h, fc);
  // Yarış pisti düzlüğü
  const tr = { x0: TRACK.cx - TRACK.rx - 25, x1: TRACK.cx + TRACK.rx + 25, z0: TRACK.cz - TRACK.rz - 25, z1: TRACK.cz + TRACK.rz + 25 };
  const ft = 1 - smoothstep(0, 50, distToRect(x, z, tr));
  h = lerp(h, TRACK.h, ft);
  // Göl
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z) + nD(x * 0.02, z * 0.02) * 14;
  h = lerp(h, -7, 1 - smoothstep(LAKE.r * 0.55, LAKE.r * 1.25, dl));
  // Deniz (güney)
  const s = smoothstep(450, 580, z + nD(x * 0.006, 3) * 30);
  h = lerp(h, -14, s);
  // Harita kenarı: yüksek duvar dağlar
  const edge = Math.max(Math.abs(x), Math.abs(z) * (z < 0 ? 1 : 0));
  h += smoothstep(700, 790, edge) * 120;
  return h;
}

export class Terrain {
  constructor() {
    this.heights = new Float32Array((N + 1) * (N + 1));
    this.surf = new Uint8Array((N + 1) * (N + 1));
    this.season = 'yaz';
    this.snowCover = 0; // 0..1 kış örtüsü
    this._build();
  }
  idx(i, j) { return j * (N + 1) + i; }
  _build() {
    // Yükseklik
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL;
      this.heights[this.idx(i, j)] = rawHeight(x, z);
    }
    // Yollar boyunca yükseklik yumuşatma (dağ yolunda aracın gidebilmesi için)
    for (const road of ROADS) {
      if (road.type !== SURF.DIRT) continue;
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
        const x = -HALF + i * CELL, z = -HALF + j * CELL;
        const d = roadDist(x, z, road);
        if (d < road.w * 2) {
          // komşu ortalamasına doğru çek
          const k = this.idx(i, j);
          let s = 0, c = 0;
          for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
            const ii = clamp(i + di, 0, N), jj = clamp(j + dj, 0, N);
            s += this.heights[this.idx(ii, jj)]; c++;
          }
          const t = 1 - smoothstep(road.w * 0.5, road.w * 2, d);
          this.heights[k] = lerp(this.heights[k], s / c, t * 0.85);
        }
      }
    }
    // Zemin türleri
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL;
      this.surf[this.idx(i, j)] = this._classify(x, z, i, j);
    }
  }
  _classify(x, z, i, j) {
    const h = this.heights[this.idx(i, j)];
    // şehir
    if (x > CITY.x0 && x < CITY.x1 && z > CITY.z0 && z < CITY.z1) {
      for (const rz of CITY_ROADS_X) { if (Math.abs(z - rz) < ROAD_W / 2) return SURF.ASPHALT; }
      for (const rx of CITY_ROADS_Z) { if (Math.abs(x - rx) < ROAD_W / 2) return SURF.ASPHALT; }
      for (const rz of CITY_ROADS_X) { if (Math.abs(z - rz) < ROAD_W / 2 + SIDEWALK) return SURF.CONCRETE; }
      for (const rx of CITY_ROADS_Z) { if (Math.abs(x - rx) < ROAD_W / 2 + SIDEWALK) return SURF.CONCRETE; }
      return SURF.GRASS;
    }
    if (trackDist(x, z) < 9) return SURF.ASPHALT;
    for (const road of ROADS) { if (roadDist(x, z, road) < road.w / 2) return road.type; }
    if (h < 1.2) return h < WATER_LEVEL - 0.3 ? SURF.WATER : SURF.SAND;
    if (h < 2.6 && z > 380) return SURF.SAND;
    const slope = this._slopeIdx(i, j);
    if (h > 150) return SURF.SNOW;
    if (slope > 0.75) return SURF.ROCK;
    const rn = nB(x * 0.02, z * 0.02);
    if (h > 40 && rn > 0.15) return SURF.ROCK;
    // çamur yamaları: alçak, düz, nemli bölgeler ve göl kıyısı
    const mud = nC(x * 0.012 + 50, z * 0.012 - 30);
    const nearLake = Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r * 1.5;
    if ((mud > 0.45 && h < 40) || (nearLake && mud > 0.05)) return SURF.MUD;
    if (rn < -0.62 && h < 60) return SURF.ROCK;
    return SURF.GRASS;
  }
  _slopeIdx(i, j) {
    const a = this.heights[this.idx(clamp(i + 1, 0, N), j)] - this.heights[this.idx(clamp(i - 1, 0, N), j)];
    const b = this.heights[this.idx(i, clamp(j + 1, 0, N))] - this.heights[this.idx(i, clamp(j - 1, 0, N))];
    return Math.hypot(a, b) / (CELL * 2);
  }
  heightAt(x, z) {
    const fx = clamp((x + HALF) / CELL, 0, N - 0.001), fz = clamp((z + HALF) / CELL, 0, N - 0.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const h00 = this.heights[this.idx(i, j)], h10 = this.heights[this.idx(i + 1, j)];
    const h01 = this.heights[this.idx(i, j + 1)], h11 = this.heights[this.idx(i + 1, j + 1)];
    // ağın üçgenleriyle aynı enterpolasyon
    if (tx + tz < 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  }
  normalAt(x, z, out = new THREE.Vector3()) {
    const e = 1.0;
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
    return out.set(hl - hr, 2 * e, hd - hu).normalize();
  }
  surfaceAt(x, z) {
    const i = clamp(Math.round((x + HALF) / CELL), 0, N), j = clamp(Math.round((z + HALF) / CELL), 0, N);
    const s = this.surf[this.idx(i, j)];
    if (this.snowCover > 0.6 && (s === SURF.GRASS || s === SURF.DIRT)) return SURF.SNOW;
    return s;
  }
  isNature(x, z) { return distToRect(x, z, CITY) > 40 && trackDist(x, z) > 40; }

  buildMesh() {
    const SEG = 400;
    const geo = new THREE.PlaneGeometry(MAP, MAP, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) pos.setY(k, this.heightAt(pos.getX(k), pos.getZ(k)));
    geo.computeVertexNormals();
    this.colors = new Float32Array(pos.count * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const sw = new Float32Array(pos.count * 4);
    for (let k = 0; k < pos.count; k++) {
      const s = this.surfaceAt(pos.getX(k), pos.getZ(k));
      sw[k * 4 + (s === SURF.ASPHALT ? 0 : s === SURF.CONCRETE ? 1 : s === SURF.ROCK ? 2 : 3)] = 1;
    }
    geo.setAttribute('aSurfW', new THREE.BufferAttribute(sw, 4));
    this.geo = geo;
    this.recolor();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0 });
    // PBR ayrıntı: toprak/çim, kaya, asfalt ve beton için normal haritası, albedo ayrıntısı ve pürüzlülük;
    // yağmurda zemin ıslanır (daha parlak ve koyu, gökyüzünü yansıtır)
    this.wet = { value: 0 };
    const U = { tGround: { value: tex('ground').detail }, tRock: { value: tex('rock').detail }, tAsph: { value: tex('asphalt').detail }, tConc: { value: tex('concrete').detail }, uWet: this.wet };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWN; attribute vec4 aSurfW; varying vec4 vSurfW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal); vSurfW = aSurfW;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWPos; varying vec3 vWN; varying vec4 vSurfW;
uniform sampler2D tGround, tRock, tAsph, tConc; uniform float uWet;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
vec4 gDet; float gRough;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 N = normalize(vWN);
    float slope = 1.0 - N.y;
    vec4 w = vSurfW;                      // x: asfalt, y: beton, z: kaya, w: diğer (toprak/çim/çamur/kum)
    float rockW = clamp(w.z + smoothstep(0.25, 0.45, slope) * w.w, 0.0, 1.0);
    float other = max(w.w - smoothstep(0.25, 0.45, slope) * w.w, 0.0);
    // iki ölçekte örnekleme: yakında ince ayrıntı, uzakta tekrar hissini kıran büyük ölçek
    vec4 g = mix(texture2D(tGround, vWPos.xz / 3.0), texture2D(tGround, vWPos.xz / 23.0), 0.35);
    vec2 ruv = abs(N.x) > abs(N.z) ? vWPos.zy : vWPos.xy;
    vec4 r = mix(texture2D(tRock, mix(vWPos.xz, ruv, smoothstep(0.3, 0.7, slope)) / 6.0), texture2D(tRock, vWPos.xz / 31.0), 0.3);
    vec4 a = texture2D(tAsph, vWPos.xz / 4.0);
    vec4 c = texture2D(tConc, vWPos.xz / 2.5);
    float tot = w.x + w.y + rockW + other + 1e-4;
    gDet = (a * w.x + c * w.y + r * rockW + g * other) / tot;
    float lum = gDet.a / (( 0.22 * w.x + 0.8 * w.y + 0.6 * rockW + 0.8 * other) / tot);
    float dn = vnoise(vWPos.xz*0.08)*0.6 + vnoise(vWPos.xz*0.6)*0.4;
    diffuseColor.rgb *= clamp(lum, 0.45, 1.6) * (0.86 + dn*0.28);
    gRough = (0.9 * w.x + 0.88 * w.y + 0.78 * rockW + 0.96 * other) / tot;
    // ıslaklık: düz yüzeylerde su birikintisi
    float puddle = smoothstep(0.55, 0.75, vnoise(vWPos.xz*0.25)) * (1.0 - smoothstep(0.02, 0.1, slope));
    float wet = uWet * (0.55 + puddle * 0.45);
    diffuseColor.rgb *= 1.0 - wet * 0.35;
    gRough = mix(gRough, 0.08, wet * (0.6 + puddle * 0.4));
  }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = gRough;')
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
  {
    vec3 tn = gDet.xyz * 2.0 - 1.0;
    tn.xy *= 1.0 - uWet * 0.5;
    vec3 N = normalize(vWN);
    vec3 T = normalize(vec3(1.0, 0.0, 0.0) - N * N.x);
    vec3 Bv = normalize(vec3(0.0, 0.0, 1.0) - N * N.z);
    vec3 nW = normalize(T * tn.x + Bv * tn.y + N * max(tn.z, 0.2));
    normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  }`);
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.mesh = mesh;
    return mesh;
  }

  recolor() {
    const pos = this.geo.attributes.position;
    const c = new THREE.Color();
    const snow = this.snowCover;
    const seasonGrass = {
      ilkbahar: [0.30, 0.55, 0.18], yaz: [0.36, 0.52, 0.17], sonbahar: [0.55, 0.47, 0.20], kis: [0.42, 0.45, 0.30],
    }[this.season] || [0.36, 0.52, 0.17];
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k), y = pos.getY(k);
      const s = this.surfaceAt(x, z);
      const v = nD(x * 0.05, z * 0.05) * 0.06;
      switch (s) {
        case SURF.GRASS: c.setRGB(seasonGrass[0] + v, seasonGrass[1] + v, seasonGrass[2]); break;
        case SURF.MUD: c.setRGB(0.27 + v, 0.19 + v, 0.11); break;
        case SURF.ROCK: c.setRGB(0.42 + v, 0.40 + v, 0.38 + v); break;
        case SURF.SAND: c.setRGB(0.80 + v, 0.72 + v, 0.52); break;
        case SURF.ASPHALT: c.setRGB(0.24, 0.24, 0.25); break;
        case SURF.DIRT: c.setRGB(0.45 + v, 0.35 + v, 0.22); break;
        case SURF.SNOW: c.setRGB(0.93, 0.95, 0.98); break;
        case SURF.CONCRETE: c.setRGB(0.55, 0.55, 0.53); break;
        case SURF.WATER: c.setRGB(0.35, 0.33, 0.25); break;
      }
      // Kış: düz ve yüksek yerlere kar örtüsü
      if (snow > 0 && s !== SURF.ASPHALT && s !== SURF.WATER && s !== SURF.CONCRETE && y > 1.5) {
        const t = snow * (s === SURF.ROCK ? 0.55 : 0.95);
        c.lerp(new THREE.Color(0.92, 0.94, 0.97), t);
      } else if (snow > 0 && s === SURF.CONCRETE) c.lerp(new THREE.Color(0.85, 0.86, 0.88), snow * 0.5);
      // dağ yükseklerinde her mevsim kar
      if (y > 140) c.lerp(new THREE.Color(0.95, 0.96, 0.99), smoothstep(140, 175, y));
      c.convertSRGBToLinear();
      this.colors[k * 3] = c.r; this.colors[k * 3 + 1] = c.g; this.colors[k * 3 + 2] = c.b;
    }
    this.geo.attributes.color.needsUpdate = true;
  }

  // Çim ve ağaç gölgelendiricileri için: R = yükseklik, G = çim yoğunluğu
  buildDataTexture() {
    const S = 512;
    const data = new Uint16Array(S * S * 4);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -HALF + (i + 0.5) / S * MAP, z = -HALF + (j + 0.5) / S * MAP;
      const k = (j * S + i) * 4;
      const h = this.heightAt(x, z);
      data[k] = THREE.DataUtils.toHalfFloat(h);
      const s = this.surf[this.idx(clamp(Math.round((x + HALF) / CELL), 0, N), clamp(Math.round((z + HALF) / CELL), 0, N))];
      let g = 0;
      if (s === SURF.GRASS) g = h > 120 ? 0.3 : 1;
      else if (s === SURF.MUD) g = 0.25;
      else if (s === SURF.DIRT) g = 0.1;
      data[k + 1] = THREE.DataUtils.toHalfFloat(g);
      data[k + 3] = THREE.DataUtils.toHalfFloat(1);
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.dataTex = tex;
    return tex;
  }
}
