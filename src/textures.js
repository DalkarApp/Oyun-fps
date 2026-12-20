// Prosedürel PBR doku üretici: her yüzey türü için renk (albedo), normal ve pürüzlülük haritası.
// Tüm dokular kodla üretilir ve döşenebilir (tileable). Dış dosya gerekmez.
import * as THREE from 'three';

// ---- döşenebilir gürültü ----
function hash2(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, P, s, Q = P) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a) => ((a % P) + P) % P, n = (a) => ((a % Q) + Q) % Q;
  const a = hash2(m(xi), n(yi), s), b = hash2(m(xi + 1), n(yi), s), c = hash2(m(xi), n(yi + 1), s), d = hash2(m(xi + 1), n(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, P, oct = 5, s = 1, gain = 0.5, Q = P) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) { sum += amp * vnoise(x * f, y * f, P * f, s + i * 17, Q * f); norm += amp; amp *= gain; f *= 2; }
  return sum / norm;
}
// Worley (hücresel) gürültü: en yakın iki nokta mesafesi
function worley(x, y, P, s = 3) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, mx = ((cx % P) + P) % P, my = ((cy % P) + P) % P;
    const px = cx + hash2(mx, my, s), py = cy + hash2(mx, my, s + 7);
    const d = Math.hypot(px - x, py - y);
    if (d < d1) { d2 = d1; d1 = d; id = hash2(mx, my, s + 13); } else if (d < d2) d2 = d;
  }
  return { d1, d2, id };
}
const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---- yüzey tanımları: u,v [0,1) → yükseklik, renk, pürüzlülük ----
const DEFS = {
  ground: { size: 512, strength: 3.0, f(u, v) {
    const n = fbm(u * 8, v * 8, 8, 6, 1);
    const w = worley(u * 24, v * 24, 24, 5);
    const peb = sstep(0.35, 0.05, w.d1) * (w.id > 0.6 ? 1 : 0);
    const h = n * 0.7 + peb * 0.5;
    const c = 0.62 + n * 0.45 + peb * 0.15;
    return { h, c: [c, c, c], r: 0.88 + (1 - n) * 0.1 - peb * 0.2 };
  } },
  rock: { size: 512, strength: 4.5, f(u, v) {
    const w = worley(u * 6, v * 6, 6, 9);
    const crack = sstep(0.0, 0.12, w.d2 - w.d1);
    const n = fbm(u * 16, v * 16, 16, 5, 4);
    const h = crack * 0.6 + n * 0.4 + w.id * 0.15;
    const c = 0.55 + n * 0.35 + w.id * 0.15 - (1 - crack) * 0.25;
    return { h, c: [c, c * 0.98, c * 0.95], r: 0.7 + n * 0.25 };
  } },
  asphalt: { size: 512, strength: 1.6, f(u, v) {
    const g = hash2(Math.floor(u * 512), Math.floor(v * 512), 3);
    const w = worley(u * 90, v * 90, 90, 2);
    const agg = sstep(0.3, 0.1, w.d1);
    const n = fbm(u * 6, v * 6, 6, 4, 8);
    const crk = sstep(0.025, 0.0, Math.abs(fbm(u * 3, v * 3, 3, 4, 21) - 0.5)) * 0.8;
    const h = agg * 0.5 + g * 0.15 + n * 0.2 - crk * 0.6;
    const c = 0.16 + agg * w.id * 0.18 + g * 0.05 + n * 0.08 - crk * 0.08;
    return { h, c: [c, c, c * 1.03], r: 0.8 + g * 0.15 - agg * 0.15 };
  } },
  concrete: { size: 256, strength: 1.4, f(u, v) {
    const n = fbm(u * 8, v * 8, 8, 5, 31);
    const pore = sstep(0.12, 0.04, worley(u * 50, v * 50, 50, 4).d1);
    const joint = Math.min(Math.abs(u - 0.5), Math.abs(v - 0.5)) < 0.006 ? 1 : 0;
    const h = n * 0.5 - pore * 0.4 - joint * 0.8;
    const c = 0.72 + n * 0.25 - pore * 0.2 - joint * 0.3;
    return { h, c: [c, c, c * 0.98], r: 0.85 + pore * 0.1 };
  } },
  brick: { size: 512, strength: 3.5, f(u, v) {
    const rows = 8, cols = 4;
    const ry = v * rows, row = Math.floor(ry);
    const rx = u * cols + (row % 2) * 0.5, col = Math.floor(rx);
    const fx = rx - col, fy = ry - row;
    const mort = Math.min(fx, 1 - fx) * 2.5 < 0.06 || Math.min(fy, 1 - fy) < 0.07;
    const id = hash2(((col % cols) + cols) % cols, row, 5);
    const n = fbm(u * 16, v * 16, 16, 4, 6);
    const edge = sstep(0.0, 0.12, Math.min(Math.min(fx, 1 - fx) * 2.5, Math.min(fy, 1 - fy)));
    if (mort) return { h: 0.1 + n * 0.1, c: [0.78, 0.76, 0.72], r: 0.95 };
    const c = 0.75 + id * 0.25 + (n - 0.5) * 0.25;
    return { h: 0.6 + edge * 0.3 + n * 0.15, c: [c, c * (0.92 + id * 0.08), c * (0.88 + id * 0.1)], r: 0.85 + n * 0.1 };
  } },
  plaster: { size: 256, strength: 1.8, f(u, v) {
    const n = fbm(u * 12, v * 12, 12, 5, 41);
    const fine = hash2(Math.floor(u * 256), Math.floor(v * 256), 9);
    const h = n * 0.8 + fine * 0.2;
    const c = 0.86 + n * 0.14;
    return { h, c: [c, c, c], r: 0.9 };
  } },
  wood: { size: 512, strength: 1.6, f(u, v) {
    const planks = 6, p = Math.floor(u * planks), fx = u * planks - p;
    const id = hash2(p, 0, 12), off = id * 10;
    const grain = Math.sin((u * 140 + fbm(u * 4, ((v + off) % 1) * 2, 4, 4, 3, 0.5, 2) * 8) ) * 0.5 + 0.5;
    const seam = Math.min(fx, 1 - fx) < 0.025 || (Math.abs(((v + id) % 1) - 0.5) < 0.004);
    const c = (0.55 + grain * 0.2 + id * 0.2) * (seam ? 0.5 : 1);
    return { h: seam ? 0 : 0.5 + grain * 0.15, c: [c, c * 0.72, c * 0.48], r: seam ? 0.9 : 0.55 + grain * 0.15 };
  } },
  tiles: { size: 256, strength: 2.5, f(u, v) {
    const n = 4, fx = (u * n) % 1, fy = (v * n) % 1;
    const grout = Math.min(fx, 1 - fx) < 0.03 || Math.min(fy, 1 - fy) < 0.03;
    const id = hash2(Math.floor(u * n), Math.floor(v * n), 4);
    const c = grout ? 0.6 : 0.88 + id * 0.1;
    return { h: grout ? 0 : 0.6, c: [c, c, c], r: grout ? 0.9 : 0.25 + id * 0.1 };
  } },
  rooftile: { size: 256, strength: 3.5, f(u, v) {
    const rows = 6, ry = v * rows, row = Math.floor(ry), fy = ry - row;
    const rx = u * 6 + (row % 2) * 0.5, fx = rx - Math.floor(rx);
    const curve = Math.sin(fx * Math.PI) * 0.6 + fy * 0.4;
    const id = hash2(Math.floor(rx) % 6, row, 8);
    const c = 0.7 + id * 0.2 + fy * 0.1;
    return { h: curve, c: [c, c * 0.95, c * 0.92], r: 0.75 };
  } },
  fabric: { size: 256, strength: 1.2, f(u, v) {
    const t = 64, a = Math.sin(u * t * Math.PI * 2) * 0.5 + 0.5, b = Math.sin(v * t * Math.PI * 2) * 0.5 + 0.5;
    const weave = ((Math.floor(u * t) + Math.floor(v * t)) % 2) ? a : b;
    const n = fbm(u * 8, v * 8, 8, 4, 55);
    const c = 0.82 + weave * 0.1 + n * 0.08;
    return { h: weave * 0.6 + n * 0.4, c: [c, c, c], r: 0.85 + weave * 0.1 };
  } },
  denim: { size: 256, strength: 1.4, f(u, v) {
    const t = 48, d = Math.sin((u + v) * t * Math.PI * 2) * 0.5 + 0.5;
    const n = fbm(u * 6, v * 6, 6, 4, 61), fl = hash2(Math.floor(u * 256), Math.floor(v * 256), 2);
    const c = 0.72 + d * 0.12 + n * 0.1 + fl * 0.08;
    return { h: d * 0.6 + n * 0.3, c: [c, c, c], r: 0.9 };
  } },
  skin: { size: 256, strength: 0.6, f(u, v) {
    const pore = sstep(0.18, 0.05, worley(u * 64, v * 64, 64, 71).d1);
    const n = fbm(u * 6, v * 6, 6, 4, 73);
    const c = 0.93 + n * 0.07 - pore * 0.04;
    return { h: n * 0.5 - pore * 0.5, c: [c, c * 0.985, c * 0.98], r: 0.5 + pore * 0.2 + n * 0.1 };
  } },
  fur: { size: 256, strength: 2.2, f(u, v) {
    const s = fbm(u * 64, v * 4, 64, 4, 81, 0.5, 4), n = fbm(u * 6, v * 6, 6, 3, 83);
    const c = 0.7 + s * 0.3 + (n - 0.5) * 0.3;
    return { h: s, c: [c, c, c], r: 0.9 };
  } },
  hair: { size: 256, strength: 2.0, f(u, v) {
    const s = fbm(u * 96, v * 3, 96, 4, 91, 0.5, 3);
    const c = 0.65 + s * 0.4;
    return { h: s, c: [c, c, c], r: 0.35 + (1 - s) * 0.25 };
  } },
  leather: { size: 256, strength: 1.8, f(u, v) {
    const w = worley(u * 20, v * 20, 20, 33), cr = sstep(0.0, 0.08, w.d2 - w.d1);
    const n = fbm(u * 10, v * 10, 10, 4, 34), c = 0.75 + n * 0.2 + cr * 0.08;
    return { h: cr * 0.7 + n * 0.3, c: [c, c, c], r: 0.55 + n * 0.2 };
  } },
  bark: { size: 256, strength: 4.0, f(u, v) {
    const r = fbm(u * 12, v * 2, 12, 5, 51, 0.5, 2);
    const ridges = Math.pow(Math.abs(Math.sin((u * 10 + r * 2.5) * Math.PI)), 0.6);
    const c = 0.55 + ridges * 0.35 + r * 0.1;
    return { h: ridges * 0.8 + r * 0.2, c: [c, c * 0.9, c * 0.82], r: 0.95 };
  } },
  metal: { size: 256, strength: 0.5, f(u, v) {
    const br = fbm(u * 2, v * 128, 2, 3, 101, 0.5, 128);
    const sc = sstep(0.006, 0.0, Math.abs(fbm(u * 5, v * 5, 5, 3, 107) - 0.5));
    const c = 0.85 + br * 0.15;
    return { h: br * 0.4 - sc * 0.4, c: [c, c, c], r: 0.25 + br * 0.15 + sc * 0.3 };
  } },
  tread: { size: 256, strength: 4.0, f(u, v) {
    const fy = (v * 16) % 1, fx = (u * 4) % 1;
    const groove = Math.abs(fy - 0.5) < 0.12 || (Math.abs(fx - 0.5) < 0.06 && fy < 0.5);
    const n = fbm(u * 8, v * 8, 8, 3, 111);
    return { h: groove ? 0 : 0.8 + n * 0.1, c: [0.9, 0.9, 0.9], r: 0.9 };
  } },
  paint: { size: 256, strength: 0.25, f(u, v) {
    const n = fbm(u * 24, v * 24, 24, 4, 121);
    return { h: n, c: [1, 1, 1], r: 0.3 + n * 0.1 };
  } },
};

const cache = new Map();
function build(kind) {
  const D = DEFS[kind], S = D.size;
  const H = new Float32Array(S * S), alb = new Uint8Array(S * S * 4), rough = new Uint8Array(S * S * 4), nor = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const r = D.f(x / S, y / S), i = y * S + x;
    H[i] = r.h;
    alb[i * 4] = sat(r.c[0]) * 255; alb[i * 4 + 1] = sat(r.c[1]) * 255; alb[i * 4 + 2] = sat(r.c[2]) * 255; alb[i * 4 + 3] = 255;
    const rr = sat(r.r) * 255; rough[i * 4] = rr; rough[i * 4 + 1] = rr; rough[i * 4 + 2] = rr; rough[i * 4 + 3] = 255;
  }
  const st = D.strength;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const dx = H[y * S + ((x + 1) % S)] - H[y * S + ((x - 1 + S) % S)];
    const dy = H[((y + 1) % S) * S + x] - H[((y - 1 + S) % S) * S + x];
    let nx = -dx * st, ny = -dy * st, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    nor[i * 4] = (nx * 0.5 + 0.5) * 255; nor[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; nor[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; nor[i * 4 + 3] = 255;
  }
  const mk = (data, srgb) => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
    return t;
  };
  // ayrıntı dokusu: RGB = normal, A = albedo parlaklığı (arazi gölgelendiricisi için tek örnekleme)
  const det = new Uint8Array(nor); for (let i = 0; i < S * S; i++) det[i * 4 + 3] = (alb[i * 4] * 0.3 + alb[i * 4 + 1] * 0.59 + alb[i * 4 + 2] * 0.11);
  return { map: mk(alb, true), normalMap: mk(nor, false), roughnessMap: mk(rough, false), detail: mk(det, false) };
}
export function tex(kind) { if (!cache.has(kind)) cache.set(kind, build(kind)); return cache.get(kind); }
export function preloadTextures(kinds) { for (const k of kinds) tex(k); }

const rep = (t, rx, ry) => { if (rx === 1 && ry === 1) return t; const c = t.clone(); c.repeat.set(rx, ry); return c; };

// PBR malzeme: color doku rengini çarpar. repeat = UV tekrar sayısı.
export function pbr(kind, color = 0xffffff, opts = {}) {
  const T = tex(kind);
  const { repeat = [1, 1], normalScale = 1, physical = false, ...rest } = opts;
  const P = {
    color, map: rep(T.map, repeat[0], repeat[1]), normalMap: rep(T.normalMap, repeat[0], repeat[1]),
    roughnessMap: rep(T.roughnessMap, repeat[0], repeat[1]), normalScale: new THREE.Vector2(normalScale, normalScale), roughness: 1, ...rest,
  };
  return physical ? new THREE.MeshPhysicalMaterial(P) : new THREE.MeshStandardMaterial(P);
}

// Dünya koordinatından UV: kutu şeklindeki binalarda dokular gerilmeden döşenir (tile = metre).
export function worldUV(mat, tile = 2) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTpW; varying vec3 vTpN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  { vec4 tw = vec4(transformed, 1.0); vec3 tn = objectNormal;
  #ifdef USE_INSTANCING
    tw = instanceMatrix * tw; tn = mat3(instanceMatrix) * tn;
  #endif
    vTpW = (modelMatrix * tw).xyz; vTpN = normalize(mat3(modelMatrix) * tn); }`);
    const sw = (chunk, uvName) => THREE.ShaderChunk[chunk].replaceAll(uvName, 'tpUv');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTpW; varying vec3 vTpN;')
      .replace('void main() {', `void main() {
  vec3 tpA = abs(vTpN);
  vec2 tpUv = (tpA.y > max(tpA.x, tpA.z) ? vTpW.xz : (tpA.x > tpA.z ? vec2(vTpW.z, vTpW.y) : vTpW.xy)) / ${tile.toFixed(3)};`)
      .replace('#include <map_fragment>', sw('map_fragment', 'vMapUv'))
      .replace('#include <normal_fragment_maps>', sw('normal_fragment_maps', 'vNormalMapUv'))
      .replace('#include <roughnessmap_fragment>', sw('roughnessmap_fragment', 'vRoughnessMapUv'));
  };
  mat.customProgramCacheKey = () => 'wuv' + tile + (prev ? prev.toString().length : 0);
  return mat;
}
export function worldPbr(kind, color, tile = 2, opts = {}) { return worldUV(pbr(kind, color, opts), tile); }
