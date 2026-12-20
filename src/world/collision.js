// Basit çarpışma dünyası: yatay daireler (ağaç, kaya, direk) ve eksen hizalı kutular (bina duvarları).
// Izgara tabanlı uzaysal karma ile hızlı sorgu.
const G = 16;

export class CollisionWorld {
  constructor() { this.cells = new Map(); this.boxes = []; this.circles = []; }
  _key(i, j) { return i * 100003 + j; }
  _insert(obj, x0, z0, x1, z1) {
    const i0 = Math.floor(x0 / G), i1 = Math.floor(x1 / G), j0 = Math.floor(z0 / G), j1 = Math.floor(z1 / G);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = this._key(i, j);
      let c = this.cells.get(k); if (!c) { c = []; this.cells.set(k, c); }
      c.push(obj);
    }
  }
  // y0/y1: dikey aralık (kapı boşlukları, çatı vs. için)
  addBox(x0, z0, x1, z1, y0 = -100, y1 = 1000, tag = null) {
    const b = { type: 'box', x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), y0, y1, tag };
    this.boxes.push(b); this._insert(b, b.x0, b.z0, b.x1, b.z1);
    return b;
  }
  addCircle(x, z, r, y0 = -100, y1 = 1000, tag = null) {
    const c = { type: 'circle', x, z, r, y0, y1, tag };
    this.circles.push(c); this._insert(c, x - r, z - r, x + r, z + r);
    return c;
  }
  remove(obj) {
    obj.removed = true;
  }
  query(x, z, r) {
    const out = [];
    const i0 = Math.floor((x - r) / G), i1 = Math.floor((x + r) / G), j0 = Math.floor((z - r) / G), j1 = Math.floor((z + r) / G);
    const seen = new Set();
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const c = this.cells.get(this._key(i, j));
      if (!c) continue;
      for (const o of c) if (!o.removed && !seen.has(o)) { seen.add(o); out.push(o); }
    }
    return out;
  }
  // Daireyi (x,z,r) dikey aralık [y, y+h] için engellerden dışarı iter. {x,z,hit,nx,nz} döner
  resolve(x, z, r, y, h) {
    let hit = false, nx = 0, nz = 0;
    for (let iter = 0; iter < 2; iter++) {
      for (const o of this.query(x, z, r + 1)) {
        if (y + h < o.y0 || y > o.y1) continue;
        if (o.type === 'circle') {
          const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz), m = r + o.r;
          if (d < m && d > 1e-5) { const p = (m - d); x += dx / d * p; z += dz / d * p; hit = true; nx = dx / d; nz = dz / d; }
        } else {
          const cx = Math.max(o.x0, Math.min(x, o.x1)), cz = Math.max(o.z0, Math.min(z, o.z1));
          const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
          if (d < r) {
            if (d > 1e-5) { x += dx / d * (r - d); z += dz / d * (r - d); nx = dx / d; nz = dz / d; }
            else {
              // merkez kutunun içinde: en kısa eksenden çık
              const l = x - o.x0, rr = o.x1 - x, t = z - o.z0, b = o.z1 - z, m = Math.min(l, rr, t, b);
              if (m === l) { x = o.x0 - r; nx = -1; nz = 0; } else if (m === rr) { x = o.x1 + r; nx = 1; nz = 0; }
              else if (m === t) { z = o.z0 - r; nx = 0; nz = -1; } else { z = o.z1 + r; nx = 0; nz = 1; }
            }
            hit = true;
          }
        }
      }
    }
    return { x, z, hit, nx, nz };
  }
  // Yatay ışın (mermi) ile engelleri test et: ilk çarpışma mesafesi
  rayHit(ox, oy, oz, dx, dy, dz, maxD) {
    let best = maxD;
    const steps = Math.ceil(maxD / 8);
    const visited = new Set();
    for (let s = 0; s <= steps; s++) {
      const px = ox + dx * s * 8, pz = oz + dz * s * 8;
      for (const o of this.query(px, pz, 8)) {
        if (visited.has(o)) continue; visited.add(o);
        const t = o.type === 'box' ? rayBox(ox, oy, oz, dx, dy, dz, o) : rayCyl(ox, oy, oz, dx, dy, dz, o);
        if (t !== null && t < best) best = t;
      }
      if (s * 8 > best) break;
    }
    return best;
  }
}

function rayBox(ox, oy, oz, dx, dy, dz, b) {
  let tmin = 0, tmax = Infinity;
  const axes = [[ox, dx, b.x0, b.x1], [oy, dy, b.y0, b.y1], [oz, dz, b.z0, b.z1]];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-8) { if (o < lo || o > hi) return null; continue; }
    let t1 = (lo - o) / d, t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin;
}
function rayCyl(ox, oy, oz, dx, dy, dz, c) {
  const fx = ox - c.x, fz = oz - c.z;
  const a = dx * dx + dz * dz; if (a < 1e-8) return null;
  const b = 2 * (fx * dx + fz * dz), cc = fx * fx + fz * fz - c.r * c.r;
  const disc = b * b - 4 * a * cc; if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0) return null;
  const y = oy + dy * t;
  if (y < c.y0 || y > c.y1) return null;
  return t;
}
