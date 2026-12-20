// Şehir: yol ızgarası, kaldırımlar, sokak lambaları, apartmanlar, içine girilebilen dükkânlar ve evler,
// hastane, polis merkezi, galeri, emlakçı, av pazarı, satılık dükkânlar, inşaat arsaları,
// park, sahil, göl iskelesi, dağ av kulübesi ve yarış pisti.
import * as THREE from 'three';
import { CITY, CITY_ROADS_X, CITY_ROADS_Z, ROAD_W, SIDEWALK, TRACK, LAKE } from './terrain.js';
import { SHARED } from './environment.js';
import { mulberry32 } from '../util.js';
import { worldPbr, tex as ptex } from '../textures.js';

const H = CITY.h; // şehir zemin yüksekliği
const WALL_T = 0.3;
const nightMats = []; // gece parlayan malzemeler

export function updateCityNight() {
  const n = SHARED.uNight.value;
  for (const m of nightMats) m.emissiveIntensity = m.userData.base * n;
}

// PBR malzeme: dünya koordinatlı döşenmiş doku (sıva, tuğla, ahşap, beton, metal)
function stdMat(color, opts = {}) {
  const { kind: k, tile, ...rest } = opts;
  const kind = k || ((rest.metalness || 0) > 0.3 ? 'metal' : 'plaster');
  return worldPbr(kind, color, tile || (kind === 'metal' ? 1 : kind === 'brick' ? 2.4 : 2), { roughness: 0.85, ...rest });
}
const BRICKS = [0xb5543c, 0xa0522d, 0xc27c5a, 0x9c6b54, 0xd9c3a5];

function signTexture(text, bg = '#1e3a5f', fg = '#ffffff', w = 512, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = fg; g.font = `bold ${Math.floor(h * 0.5)}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
export function makeSign(text, w, h, bg, fg) {
  const tex = signTexture(text, bg, fg);
  const m = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.2, roughness: 0.6 });
  m.userData.base = 0.9; nightMats.push(m);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.userData.setText = (t2, bg2 = bg, fg2 = fg) => { const nt = signTexture(t2, bg2, fg2); m.map = nt; m.emissiveMap = nt; m.needsUpdate = true; };
  return mesh;
}

function windowTexture(seed, floors, cols, lit = false) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d'); const rnd = mulberry32(seed);
  g.fillStyle = lit ? '#000' : '#bbb'; g.fillRect(0, 0, 256, 256);
  const cw = 256 / cols, ch = 256 / floors;
  for (let f = 0; f < floors; f++) for (let k = 0; k < cols; k++) {
    if (lit) g.fillStyle = rnd() < 0.45 ? `rgb(255,${200 + Math.floor(rnd() * 40)},${120 + Math.floor(rnd() * 60)})` : '#000';
    else g.fillStyle = rnd() < 0.5 ? '#3a4a5a' : '#4a5d70';
    g.fillRect(k * cw + cw * 0.2, f * ch + ch * 0.25, cw * 0.6, ch * 0.5);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class City {
  constructor(scene, terrain, collision) {
    this.scene = scene; this.terrain = terrain; this.col = collision;
    this.group = new THREE.Group(); scene.add(this.group);
    this.interactables = [];   // {x,y,z,r,label,type,data}
    this.interiors = [];       // içeride sayılan alanlar {x0,z0,x1,z1,y0,y1,name}
    this.doors = [];
    this.houses = [];
    this.plots = [];
    this.shopsForSale = [];
    this.parking = [];
    this.sidewalkNodes = [];
    this.npcSpots = [];        // dükkân çalışanları için {x,z,yaw,role}
    this.benches = [];
    this.rnd = mulberry32(2024);
    this._roadsAndSidewalks();
    this._lamps();
    this._buildBlocks();
    this._park();
    this._outskirts();
    this._raceTrack();
    this._sidewalkGraph();
  }

  block(c, r) {
    return { x0: CITY_ROADS_Z[c] + ROAD_W / 2 + SIDEWALK + 1, x1: CITY_ROADS_Z[c + 1] - ROAD_W / 2 - SIDEWALK - 1, z0: CITY_ROADS_X[r] + ROAD_W / 2 + SIDEWALK + 1, z1: CITY_ROADS_X[r + 1] - ROAD_W / 2 - SIDEWALK - 1 };
  }

  _roadsAndSidewalks() {
    // yol şeritleri (kesikli çizgiler) ve kaldırım bordürleri
    const lineMat = stdMat(0xf5f5f5, { roughness: 0.6 });
    const curbMat = stdMat(0x9a9a98, { kind: 'concrete' });
    const lineGeo = new THREE.BoxGeometry(3, 0.02, 0.2);
    const lines = [];
    const len = CITY.x1 - CITY.x0, lenZ = CITY.z1 - CITY.z0;
    for (const rz of CITY_ROADS_X) for (let x = CITY.x0; x < CITY.x1; x += 7) lines.push([x + 2, rz, 0]);
    for (const rx of CITY_ROADS_Z) for (let z = CITY.z0; z < CITY.z1; z += 7) lines.push([rx, z + 2, Math.PI / 2]);
    const im = new THREE.InstancedMesh(lineGeo, lineMat, lines.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    lines.forEach(([x, z, r], i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r); m4.compose(new THREE.Vector3(x, H + 0.03, z), q, one); im.setMatrixAt(i, m4); });
    im.receiveShadow = true; this.group.add(im);
    // kaldırım yükseltisi (görsel ince bordür)
    const curbs = [];
    const e = ROAD_W / 2;
    for (const rz of CITY_ROADS_X) { curbs.push([(CITY.x0 + CITY.x1) / 2, rz - e, len, 0.3]); curbs.push([(CITY.x0 + CITY.x1) / 2, rz + e, len, 0.3]); }
    for (const rx of CITY_ROADS_Z) { curbs.push([rx - e, (CITY.z0 + CITY.z1) / 2, 0.3, lenZ]); curbs.push([rx + e, (CITY.z0 + CITY.z1) / 2, 0.3, lenZ]); }
    for (const [x, z, w, d] of curbs) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(w, 0.15, d), curbMat); c.position.set(x, H + 0.07, z); c.receiveShadow = true; this.group.add(c);
    }
    // yaya geçitleri
    const zebraMat = stdMat(0xffffff, { roughness: 0.6 });
    for (const rz of CITY_ROADS_X) for (const rx of CITY_ROADS_Z) {
      for (let k = -2; k <= 2; k++) {
        const a = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 3), zebraMat); a.position.set(rx + k * 1.2, H + 0.035, rz - e - 2); this.group.add(a);
        const b = new THREE.Mesh(new THREE.BoxGeometry(3, 0.02, 0.6), zebraMat); b.position.set(rx + e + 2, H + 0.035, rz + k * 1.2); this.group.add(b);
      }
    }
  }

  _lamps() {
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 6, 6); poleGeo.translate(0, 3, 0);
    const poleMat = stdMat(0x333333, { metalness: 0.6, roughness: 0.4 });
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff2c0, emissive: 0xffd27a, emissiveIntensity: 0 }); bulbMat.userData.base = 3; nightMats.push(bulbMat);
    const pts = [];
    const o = ROAD_W / 2 + 1;
    for (const rz of CITY_ROADS_X) for (let x = CITY.x0 + 20; x < CITY.x1; x += 30) { pts.push([x, rz - o]); pts.push([x + 15, rz + o]); }
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, pts.length);
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 8, 6), bulbMat, pts.length);
    const m4 = new THREE.Matrix4();
    pts.forEach(([x, z], i) => {
      m4.makeTranslation(x, H, z); poles.setMatrixAt(i, m4);
      m4.makeTranslation(x, H + 6.1, z); bulbs.setMatrixAt(i, m4);
      this.col.addCircle(x, z, 0.15, H, H + 6, 'pole');
    });
    poles.castShadow = true; this.group.add(poles, bulbs);
  }

  // Duvarları, kapı boşluğu, zemin, çatı ve çarpışmaları olan bina
  room(x0, z0, x1, z1, h, door = 's', opts = {}) {
    const wallMat = opts.wallMat || (opts.color === undefined && this.rnd() < 0.45 ? stdMat(BRICKS[Math.floor(this.rnd() * BRICKS.length)], { kind: 'brick' }) : stdMat(opts.color ?? 0xd8cfc0));
    const inMat = opts.inMat || stdMat(opts.inColor ?? 0xefe8dc);
    const g = new THREE.Group(); this.group.add(g);
    const y0 = H + 0.05;
    const doorW = opts.doorW || 2.2, doorH = 2.6;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const addWall = (ax, az, bx, bz, hasDoor) => {
      const horiz = az === bz;
      const L = horiz ? Math.abs(bx - ax) : Math.abs(bz - az);
      const segs = hasDoor ? [[0, L / 2 - doorW / 2], [L / 2 + doorW / 2, L]] : [[0, L]];
      for (const [s0, s1] of segs) {
        const len = s1 - s0, mid = (s0 + s1) / 2;
        const geo = new THREE.BoxGeometry(horiz ? len : WALL_T, h, horiz ? WALL_T : len);
        const mesh = new THREE.Mesh(geo, [wallMat, wallMat, wallMat, wallMat, wallMat, wallMat]);
        const px = horiz ? Math.min(ax, bx) + mid : ax, pz = horiz ? az : Math.min(az, bz) + mid;
        mesh.position.set(px, y0 + h / 2, pz); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh);
        this.col.addBox(px - (horiz ? len / 2 : WALL_T / 2), pz - (horiz ? WALL_T / 2 : len / 2), px + (horiz ? len / 2 : WALL_T / 2), pz + (horiz ? WALL_T / 2 : len / 2), y0 - 1, y0 + h, 'wall');
      }
      if (hasDoor) {
        // kapı üstü lento
        const geo = new THREE.BoxGeometry(horiz ? doorW : WALL_T, h - doorH, horiz ? WALL_T : doorW);
        const lin = new THREE.Mesh(geo, wallMat);
        lin.position.set(horiz ? (ax + bx) / 2 : ax, y0 + doorH + (h - doorH) / 2, horiz ? az : (az + bz) / 2); g.add(lin);
        this.col.addBox(lin.position.x - (horiz ? doorW / 2 : WALL_T / 2), lin.position.z - (horiz ? WALL_T / 2 : doorW / 2), lin.position.x + (horiz ? doorW / 2 : WALL_T / 2), lin.position.z + (horiz ? WALL_T / 2 : doorW / 2), y0 + doorH, y0 + h, 'wall');
        // kapı kanadı (yaklaşınca açılır)
        const pivot = new THREE.Group();
        const dx = horiz ? (ax + bx) / 2 - doorW / 2 : ax, dz = horiz ? az : (az + bz) / 2 - doorW / 2;
        pivot.position.set(dx, y0, dz);
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(horiz ? doorW : 0.08, doorH, horiz ? 0.08 : doorW), stdMat(opts.doorColor ?? 0x6b4423, { roughness: 0.6, kind: 'wood', tile: 1.5 }));
        leaf.position.set(horiz ? doorW / 2 : 0, doorH / 2, horiz ? 0 : doorW / 2); leaf.castShadow = true;
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), stdMat(0xd4af37, { metalness: 0.9, roughness: 0.3 }));
        knob.position.set(horiz ? doorW - 0.2 : 0.08, 1.0, horiz ? 0.08 : doorW - 0.2); leaf.add(knob);
        pivot.add(leaf); g.add(pivot);
        this.doors.push({ pivot, x: horiz ? (ax + bx) / 2 : ax, z: horiz ? az : (az + bz) / 2, open: 0, horiz });
      }
    };
    addWall(x0, z0, x1, z0, door === 'n');
    addWall(x0, z1, x1, z1, door === 's');
    addWall(x0, z0, x0, z1, door === 'w');
    addWall(x1, z0, x1, z1, door === 'e');
    // zemin ve çatı
    const floor = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.1, z1 - z0), opts.floorMat || stdMat(opts.floorColor ?? 0x9c7b5b, { roughness: 0.7, kind: opts.floorColor && opts.floorColor > 0xb00000 ? 'tiles' : 'wood', tile: 3 }));
    floor.position.set(cx, y0, cz); floor.receiveShadow = true; g.add(floor);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 0.6, 0.3, z1 - z0 + 0.6), stdMat(opts.roofColor ?? 0x7a4a3a, { kind: 'concrete', tile: 3 }));
    roof.position.set(cx, y0 + h + 0.15, cz); roof.receiveShadow = true; roof.castShadow = false; g.add(roof);
    // iç tavan (içeriden görünür)
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), inMat); ceil.rotation.x = Math.PI / 2; ceil.position.set(cx, y0 + h - 0.01, cz); g.add(ceil);
    // iç tavan lambası
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 1.5 });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.4), lampMat); lamp.position.set(cx, y0 + h - 0.06, cz); g.add(lamp);
    // pencereler (dış yüzde)
    const winMat = new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.1, metalness: 0.8, emissive: 0xffd28a, emissiveIntensity: 0 });
    winMat.userData.base = 0.8; nightMats.push(winMat);
    const wins = [];
    for (let x = x0 + 2.5; x < x1 - 2; x += 4) { if (door !== 'n' || Math.abs(x - cx) > 2.5) wins.push([x, z0 - 0.17, 0]); if (door !== 's' || Math.abs(x - cx) > 2.5) wins.push([x, z1 + 0.17, 0]); }
    for (let z = z0 + 2.5; z < z1 - 2; z += 4) { if (door !== 'w' || Math.abs(z - cz) > 2.5) wins.push([x0 - 0.17, z, Math.PI / 2]); if (door !== 'e' || Math.abs(z - cz) > 2.5) wins.push([x1 + 0.17, z, Math.PI / 2]); }
    for (const [wx, wz, r] of wins) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 0.05), winMat); w.position.set(wx, y0 + 1.6, wz); w.rotation.y = r; g.add(w);
    }
    this.interiors.push({ x0, z0, x1, z1, y0: y0 - 1, y1: y0 + h, name: opts.name || 'Bina' });
    const doorPos = { n: [cx, z0 - 1.5], s: [cx, z1 + 1.5], w: [x0 - 1.5, cz], e: [x1 + 1.5, cz] }[door];
    return { g, x0, z0, x1, z1, cx, cz, y0, h, door, doorPos, inMat };
  }

  // Bina dış cephesine tabela
  addSign(b, text, bg, fg) {
    const s = makeSign(text, Math.min(8, (b.x1 - b.x0) * 0.7), 1.6, bg, fg);
    const y = b.y0 + b.h - 0.3;
    if (b.door === 'n') { s.position.set(b.cx, y + 1, b.z0 - 0.25); s.rotation.y = Math.PI; }
    else if (b.door === 's') { s.position.set(b.cx, y + 1, b.z1 + 0.25); }
    else if (b.door === 'w') { s.position.set(b.x0 - 0.25, y + 1, b.cz); s.rotation.y = -Math.PI / 2; }
    else { s.position.set(b.x1 + 0.25, y + 1, b.cz); s.rotation.y = Math.PI / 2; }
    b.g.add(s);
    return s;
  }

  counter(b, x, z, w, d, color = 0x5d4037) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(w, 1.05, d), stdMat(color, { roughness: 0.5 }));
    c.position.set(x, b.y0 + 0.52, z); c.castShadow = true; c.receiveShadow = true; b.g.add(c);
    this.col.addBox(x - w / 2, z - d / 2, x + w / 2, z + d / 2, b.y0, b.y0 + 1.05, 'furniture');
    return c;
  }
  shelf(b, x, z, w, d, rot = 0, colors = [0xe74c3c, 0xf1c40f, 0x3498db, 0x2ecc71, 0xffffff]) {
    const g = new THREE.Group(); g.position.set(x, b.y0, z); g.rotation.y = rot; b.g.add(g);
    const frame = stdMat(0xbdbdbd, { metalness: 0.4 });
    for (let k = 0; k < 4; k++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), frame); p.position.y = 0.3 + k * 0.5; g.add(p);
      for (let i = 0; i < Math.floor(w / 0.25); i++) {
        const it = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.18), stdMat(colors[(i + k) % colors.length]));
        it.position.set(-w / 2 + 0.15 + i * 0.25, 0.3 + k * 0.5 + 0.17, 0); g.add(it);
      }
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(w, 2, 0.05), frame); back.position.set(0, 1, d / 2); g.add(back);
    const hw = rot === 0 ? w / 2 : d / 2, hd = rot === 0 ? d / 2 : w / 2;
    this.col.addBox(x - hw, z - hd, x + hw, z + hd, b.y0, b.y0 + 2, 'furniture');
  }
  table(b, x, z, chairs = true) {
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 12), stdMat(0x8d6e63, { roughness: 0.5 }));
    top.position.set(x, b.y0 + 0.75, z); top.castShadow = true; b.g.add(top);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 6), stdMat(0x333333)); leg.position.set(x, b.y0 + 0.37, z); b.g.add(leg);
    this.col.addCircle(x, z, 0.5, b.y0, b.y0 + 0.8, 'furniture');
    if (chairs) for (const [dx, dz] of [[0.85, 0], [-0.85, 0]]) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.45, 0.4), stdMat(0x4e342e)); ch.position.set(x + dx, b.y0 + 0.22, z + dz); b.g.add(ch);
      const bk = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.4), stdMat(0x4e342e)); bk.position.set(x + dx * 1.25, b.y0 + 0.7, z + dz); b.g.add(bk);
    }
  }
  addInteract(x, z, label, type, data = {}, r = 2.2, y = H) { const it = { x, y, z, r, label, type, data }; this.interactables.push(it); return it; }
  staff(x, z, yaw, role, name) { this.npcSpots.push({ x, z, yaw, role, name }); }

  _buildBlocks() {
    const B = (c, r) => this.block(c, r);
    // --- Market (1,2) kuzey yarısı, kapı kuzeyde
    {
      const k = B(1, 2); const b = this.room(k.x0, k.z0, k.x0 + 26, k.z0 + 18, 4.5, 'n', { color: 0xe8e2d0, name: 'Market', floorColor: 0xcfcfcf });
      this.addSign(b, 'MARKET', '#c0392b');
      this.shelf(b, b.cx - 6, b.cz + 2, 6, 0.6); this.shelf(b, b.cx + 4, b.cz + 2, 6, 0.6, 0, [0x8d6e63, 0xffeb3b, 0xff7043]);
      this.shelf(b, b.cx - 6, b.z1 - 1, 8, 0.6, 0, [0x4caf50, 0xffffff, 0x2196f3]); this.shelf(b, b.cx + 5, b.z1 - 1, 8, 0.6, 0, [0xff5722, 0x795548]);
      this.counter(b, b.x0 + 4, b.z0 + 4, 3, 1.2, 0x37474f);
      this.staff(b.x0 + 4, b.z0 + 5.2, Math.PI, 'kasiyer', 'Kasiyer Ayşe');
      this.addInteract(b.x0 + 4, b.z0 + 2.6, 'Market alışverişi', 'shop', { shop: 'market' });
      this.market = b;
    }
    // --- Eczane (1,2) güney yarısı, kapı güneyde
    {
      const k = B(1, 2); const b = this.room(k.x0 + 30, k.z1 - 16, k.x1, k.z1, 4.2, 's', { color: 0xffffff, name: 'Eczane', floorColor: 0xe0f2f1 });
      this.addSign(b, '+ ECZANE', '#2e7d32');
      this.shelf(b, b.cx, b.z0 + 1, 10, 0.6, 0, [0xffffff, 0xe53935, 0x43a047, 0x1e88e5]);
      this.counter(b, b.cx, b.cz + 2, 5, 1, 0xeceff1);
      this.staff(b.cx, b.cz + 0.8, 0, 'eczaci', 'Eczacı Selim');
      this.addInteract(b.cx, b.cz + 3.6, 'Eczane', 'shop', { shop: 'eczane' });
    }
    // --- Kafe (3,2) kuzey, kapı kuzeyde
    {
      const k = B(3, 2); const b = this.room(k.x0, k.z0, k.x0 + 22, k.z0 + 16, 4, 'n', { color: 0xa1887f, name: 'Kafe', floorColor: 0x6d4c41, inColor: 0xfff3e0 });
      this.addSign(b, 'KAFE KÖŞE', '#4e342e', '#ffe0b2');
      this.counter(b, b.x1 - 5, b.cz, 1.2, 6, 0x3e2723);
      for (const [tx, tz] of [[-6, -3], [-6, 3], [-1, -3], [-1, 3]]) this.table(b, b.cx + tx, b.cz + tz);
      const machine = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.5), stdMat(0xb0bec5, { metalness: 0.8, roughness: 0.3 })); machine.position.set(b.x1 - 5, b.y0 + 1.35, b.cz - 2); b.g.add(machine);
      this.staff(b.x1 - 3.8, b.cz, Math.PI / 2 * -1 + Math.PI, 'barista', 'Barista Can');
      this.addInteract(b.x1 - 6.5, b.cz, 'Kafe (sipariş ver)', 'shop', { shop: 'kafe' });
      this.cafe = b;
    }
    // --- Silahçı (3,2) güney
    {
      const k = B(3, 2); const b = this.room(k.x1 - 20, k.z1 - 16, k.x1, k.z1, 4.2, 's', { color: 0x455a64, name: 'Silahçı', floorColor: 0x37474f, inColor: 0x546e7a });
      this.addSign(b, 'AVCI SİLAH', '#212121', '#ff9800');
      this.counter(b, b.cx, b.cz, 8, 1, 0x263238);
      for (let i = 0; i < 6; i++) { const r = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.08), stdMat(0x222222, { metalness: 0.7, roughness: 0.4 })); r.position.set(b.x0 + 3 + i * 2.5, b.y0 + 2.2, b.z0 + 0.3); b.g.add(r); }
      this.staff(b.cx, b.cz - 1.2, Math.PI, 'silahci', 'Silahçı Rıza');
      this.addInteract(b.cx, b.cz + 1.6, 'Silahçı', 'shop', { shop: 'silah' });
    }
    // --- Hastane (2,1) büyük
    {
      const k = B(2, 1); const b = this.room(k.x0 + 4, k.z0 + 6, k.x1 - 4, k.z1 - 4, 6, 's', { color: 0xf5f5f5, name: 'Hastane', floorColor: 0xe3f2fd, roofColor: 0xb0bec5, doorW: 3.5 });
      this.addSign(b, '✚ HASTANE', '#c62828');
      this.counter(b, b.cx, b.z1 - 8, 6, 1.2, 0xeceff1);
      this.staff(b.cx, b.z1 - 9.3, 0, 'doktor', 'Dr. Elif');
      for (let i = 0; i < 6; i++) {
        const bed = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.6, 2.2), stdMat(0xffffff)); bed.position.set(b.x0 + 4 + i * 6, b.y0 + 0.3, b.z0 + 3); b.g.add(bed);
        this.col.addBox(bed.position.x - 0.55, bed.position.z - 1.1, bed.position.x + 0.55, bed.position.z + 1.1, b.y0, b.y0 + 0.6);
      }
      this.addInteract(b.cx, b.z1 - 6.4, 'Hastane (tedavi)', 'shop', { shop: 'hastane' });
      this.hospital = { x: b.cx, z: b.z1 + 4, y: H };
      // ambulans park yeri
      this.parking.push({ x: b.x1 - 6, z: b.z1 + 8, yaw: 0 });
    }
    // --- Polis merkezi (1,1)
    {
      const k = B(1, 1); const b = this.room(k.x0 + 4, k.z0 + 6, k.x1 - 10, k.z1 - 10, 5, 's', { color: 0x1a237e, name: 'Polis Merkezi', floorColor: 0x90a4ae, inColor: 0xcfd8dc, roofColor: 0x263238 });
      this.addSign(b, 'POLİS', '#0d47a1');
      this.counter(b, b.cx, b.cz + 3, 6, 1, 0x37474f);
      this.staff(b.cx, b.cz + 1.8, 0, 'polis', 'Komiser Kemal');
      this.addInteract(b.cx, b.cz + 4.6, 'Polis merkezi (cezayı öde)', 'shop', { shop: 'polis' });
      this.police = { x: b.cx, z: b.z1 + 6, y: H };
    }
    // --- Oto galeri (3,1): vitrin + dış sergi
    {
      const k = B(3, 1); const b = this.room(k.x0, k.z0 + 4, k.x0 + 24, k.z0 + 22, 5, 'e', { color: 0xeceff1, name: 'Oto Galeri', floorColor: 0xfafafa, roofColor: 0x37474f });
      this.addSign(b, 'OTO GALERİ', '#000000', '#ffd600');
      this.counter(b, b.x0 + 4, b.cz, 1.2, 4, 0x212121);
      this.staff(b.x0 + 2.8, b.cz, Math.PI / 2 * -1, 'galerici', 'Galerici Murat');
      this.addInteract(b.x0 + 5.5, b.cz, 'Oto galeri (araç satın al)', 'shop', { shop: 'galeri' });
      this.dealer = { x: k.x1 - 10, z: k.z1 - 6 };
      this.showroom = [{ x: b.cx + 3, z: b.cz - 4, yaw: 0.6 }, { x: b.cx + 3, z: b.cz + 4, yaw: -0.6 }];
      for (let i = 0; i < 5; i++) this.parking.push({ x: k.x1 - 4, z: k.z0 + 6 + i * 6, yaw: Math.PI / 2 });
      this.garageSpots = this.parking.slice(-5);
    }
    // --- Emlakçı ve Av Pazarı (2,3)
    {
      const k = B(2, 3); const b = this.room(k.x0, k.z0, k.x0 + 20, k.z0 + 14, 4, 'n', { color: 0xfff8e1, name: 'Emlakçı', floorColor: 0xbcaaa4 });
      this.addSign(b, 'EMLAK & İNŞAAT', '#1b5e20', '#ffffff');
      this.counter(b, b.cx, b.cz + 1, 5, 1.2, 0x5d4037);
      this.staff(b.cx, b.cz + 2.3, Math.PI, 'emlakci', 'Emlakçı Hakan');
      this.addInteract(b.cx, b.cz - 1, 'Emlakçı (ev, arsa, inşaat)', 'shop', { shop: 'emlak' });
      const m = this.room(k.x1 - 22, k.z1 - 16, k.x1, k.z1, 4.5, 's', { color: 0x8d6e63, name: 'Av Pazarı', floorColor: 0x9e9e9e });
      this.addSign(m, 'AV PAZARI / KASAP', '#3e2723', '#ffcc80');
      this.counter(m, m.cx, m.cz, 8, 1.2, 0xeeeeee);
      this.staff(m.cx, m.cz - 1.3, 0, 'kasap', 'Kasap Osman');
      this.addInteract(m.cx, m.cz + 1.8, 'Av pazarı (et ve post sat)', 'shop', { shop: 'avpazari' });
    }
    // --- Satılık dükkânlar (kafe veya market açmak için)
    const shopLots = [[0, 2, 'n'], [4, 2, 'n'], [2, 4, 'n']];
    shopLots.forEach(([c, r, d], i) => {
      const k = B(c, r); const b = this.room(k.x0 + 6, k.z0, k.x0 + 24, k.z0 + 14, 4, d, { color: 0xb0bec5, name: 'Dükkân', floorColor: 0xbdbdbd });
      const sign = this.addSign(b, 'SATILIK DÜKKÂN', '#b71c1c');
      const lot = { id: 'dukkan' + i, b, sign, price: 45000 + i * 15000, x: b.cx, z: b.cz };
      this.shopsForSale.push(lot);
      this.addInteract(b.cx, b.cz, 'Dükkân', 'business', { id: lot.id }, 3);
    });
    // --- Satılık evler
    const houseDefs = [
      [3, 3, 0, 'Bahçeli ev', 60000], [3, 3, 1, 'Müstakil ev', 85000], [4, 3, 0, 'Villa', 180000], [4, 4, 0, 'Lüks villa', 320000],
      [3, 4, 0, 'Küçük ev', 40000], [3, 4, 1, 'Aile evi', 70000], [4, 3, 1, 'Dubleks', 120000], [0, 3, 0, 'Şehir evi', 55000],
    ];
    const houseColors = [0xffe0b2, 0xc8e6c9, 0xbbdefb, 0xf8bbd0, 0xfff9c4, 0xd7ccc8];
    houseDefs.forEach(([c, r, slot, name, price], i) => {
      const k = B(c, r);
      const big = price > 150000;
      const w = big ? 20 : 13, d = big ? 16 : 11;
      const x0 = slot === 0 ? k.x0 + 3 : k.x1 - 3 - w, z0 = k.z0 + 3;
      const b = this.room(x0, z0, x0 + w, z0 + d, big ? 4.5 : 3.6, 'n', { color: houseColors[i % houseColors.length], name, floorColor: 0xa1887f, roofColor: 0x8d3b2a });
      // çatı (üçgen)
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w, d) / 2 * 1.05, 3, 4), stdMat(0x8d3b2a)); roof.rotation.y = Math.PI / 4; roof.scale.set(w / Math.hypot(w, d) * 1.414, 1, d / Math.hypot(w, d) * 1.414);
      roof.position.set(b.cx, b.y0 + b.h + 1.6, b.cz); roof.castShadow = true; b.g.add(roof);
      // mobilya: yatak, kanepe, mutfak dolabı
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 2.1), stdMat(0x5c6bc0)); bed.position.set(b.x1 - 1.5, b.y0 + 0.25, b.z1 - 1.5); b.g.add(bed);
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.15, 0.4), stdMat(0xffffff)); pillow.position.set(b.x1 - 1.5, b.y0 + 0.57, b.z1 - 0.7); b.g.add(pillow);
      this.col.addBox(b.x1 - 2.3, b.z1 - 2.6, b.x1 - 0.7, b.z1 - 0.4, b.y0, b.y0 + 0.5);
      const sofa = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.8, 0.9), stdMat(0x795548)); sofa.position.set(b.x0 + 2, b.y0 + 0.4, b.cz); sofa.rotation.y = Math.PI / 2; b.g.add(sofa);
      const kitchen = new THREE.Mesh(new THREE.BoxGeometry(3, 0.95, 0.7), stdMat(0xeeeeee)); kitchen.position.set(b.x0 + 2, b.y0 + 0.47, b.z1 - 0.6); b.g.add(kitchen);
      const fridge = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.9, 0.7), stdMat(0xfafafa, { metalness: 0.5, roughness: 0.3 })); fridge.position.set(b.x0 + 4, b.y0 + 0.95, b.z1 - 0.6); b.g.add(fridge);
      const tv = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.7, 1.2), stdMat(0x111111, { roughness: 0.2 })); tv.position.set(b.x0 + 4.5, b.y0 + 1.2, b.cz); b.g.add(tv);
      const sign = makeSign('SATILIK', 2, 0.8, '#b71c1c'); sign.position.set(b.cx + 3, H + 1.4, b.z0 - 2); sign.rotation.y = Math.PI; b.g.add(sign);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, 0.1), stdMat(0x5d4037)); post.position.set(b.cx + 3, H + 0.6, b.z0 - 2); b.g.add(post);
      const house = { id: 'ev' + i, name, price, b, sign, x: b.cx, z: b.cz, bed: { x: b.x1 - 1.5, z: b.z1 - 3 } };
      this.houses.push(house);
      this.addInteract(b.cx + 3, b.z0 - 2.5, name + ' (satılık)', 'house', { id: house.id }, 2.5);
      this.addInteract(house.bed.x, house.bed.z, 'Yatak (uyu / kaydet)', 'bed', { id: house.id }, 1.8);
      this.addInteract(b.x0 + 4, b.z1 - 1.6, 'Buzdolabı', 'fridge', { id: house.id }, 1.6);
    });
    // --- İnşaat arsaları (4,0) ve (0,0)
    for (const [c, r] of [[4, 0], [0, 0], [4, 1]]) {
      const k = B(c, r);
      for (let s = 0; s < 2; s++) {
        const x0 = s === 0 ? k.x0 + 2 : (k.x0 + k.x1) / 2 + 2, x1 = s === 0 ? (k.x0 + k.x1) / 2 - 2 : k.x1 - 2;
        const z0 = k.z0 + 2, z1 = k.z1 - 2;
        const id = 'arsa' + this.plots.length;
        // arsa zemini (toprak) + çit
        const ground = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.06, z1 - z0), stdMat(0x7b5e3b, { roughness: 1 }));
        ground.position.set((x0 + x1) / 2, H + 0.03, (z0 + z1) / 2); ground.receiveShadow = true; this.group.add(ground);
        const sign = makeSign('SATILIK ARSA', 3, 1, '#e65100'); sign.position.set((x0 + x1) / 2, H + 2, z0 - 0.5); sign.rotation.y = Math.PI; this.group.add(sign);
        const plot = { id, x0, z0, x1, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, price: 25000 + this.plots.length * 4000, sign, group: new THREE.Group() };
        this.group.add(plot.group);
        this.plots.push(plot);
        this.addInteract(plot.cx, z0 - 1, 'Arsa', 'plot', { id }, 3);
      }
    }
    // --- Apartmanlar ve diğer binalar (dolgu)
    const used = new Set(['1,2', '3,2', '2,1', '1,1', '3,1', '2,3', '2,2', '3,3', '4,3', '4,4', '3,4', '4,0', '0,0', '4,1']);
    for (let c = 0; c < 5; c++) for (let r = 0; r < 5; r++) {
      const key = c + ',' + r;
      const k = B(c, r);
      if (used.has(key)) {
        // dükkân/ev olan bloklarda kalan alanlara birkaç apartman
        if (['0,2', '4,2', '2,4', '0,3'].includes(key)) this._apartment(k.x1 - 16, k.z1 - 18, k.x1 - 2, k.z1 - 2, 4 + Math.floor(this.rnd() * 6));
        continue;
      }
      if (['0,2', '4,2', '2,4', '0,3'].includes(key)) continue;
      const n = 2 + Math.floor(this.rnd() * 2);
      for (let i = 0; i < n; i++) {
        const w = 14 + this.rnd() * 10, d = 14 + this.rnd() * 10;
        const x0 = i % 2 === 0 ? k.x0 + 1 : k.x1 - 1 - w;
        const z0 = i < 2 ? k.z0 + 1 : k.z1 - 1 - d;
        this._apartment(x0, z0, x0 + w, z0 + d, 3 + Math.floor(this.rnd() * 9));
      }
      if (n === 2) {
        // apartman otoparkı
        this.parking.push({ x: (k.x0 + k.x1) / 2, z: k.z1 - 6, yaw: 0 });
      }
    }
    for (const key of ['0,2', '4,2', '2,4']) {
      const [c, r] = key.split(',').map(Number); const k = B(c, r);
      this._apartment(k.x0 + 2, k.z1 - 20, k.x0 + 18, k.z1 - 2, 5 + Math.floor(this.rnd() * 5));
    }
  }

  _apartment(x0, z0, x1, z1, floors) {
    const h = floors * 3.2;
    const cols = Math.max(2, Math.round((x1 - x0) / 3.5));
    const tex = windowTexture(Math.floor(this.rnd() * 9999), floors, cols);
    const lit = windowTexture(Math.floor(this.rnd() * 9999), floors, cols, true);
    const colors = [0xd7ccc8, 0xcfd8dc, 0xffe0b2, 0xf5f5f5, 0xbcaaa4, 0xc5cae9, 0xb2dfdb];
    const nm = ptex('plaster').normalMap.clone(); nm.repeat.set(cols * 1.5, floors * 1.5);
    const m = new THREE.MeshStandardMaterial({ color: colors[Math.floor(this.rnd() * colors.length)], map: tex, roughnessMap: tex, normalMap: nm, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0, roughness: 1 });
    m.userData.base = 1.0; nightMats.push(m);
    const top = stdMat(0x616161, { kind: 'concrete', tile: 3 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, h, z1 - z0), [m, m, top, top, m, m]);
    mesh.position.set((x0 + x1) / 2, H + h / 2, (z0 + z1) / 2);
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.group.add(mesh);
    this.col.addBox(x0, z0, x1, z1, H - 2, H + h, 'building');
    // çatı detayı
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.5, 8), stdMat(0x90a4ae, { metalness: 0.6 }));
    tank.position.set(x0 + 2, H + h + 0.75, z0 + 2); this.group.add(tank);
  }

  _park() {
    const k = this.block(2, 2);
    const cx = (k.x0 + k.x1) / 2, cz = (k.z0 + k.z1) / 2;
    // çeşme
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.3, 0.8, 24), stdMat(0xbdbdbd)); basin.position.set(cx, H + 0.4, cz); basin.receiveShadow = true; this.group.add(basin);
    this.col.addCircle(cx, cz, 4.3, H, H + 0.8, 'fountain');
    const water = new THREE.Mesh(new THREE.CircleGeometry(3.8, 24), new THREE.MeshStandardMaterial({ color: 0x4fa3c7, roughness: 0.05, metalness: 0.2 })); water.rotation.x = -Math.PI / 2; water.position.set(cx, H + 0.7, cz); this.group.add(water);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, 2.5, 8), stdMat(0x9e9e9e)); pillar.position.set(cx, H + 1.5, cz); this.group.add(pillar);
    // fıskiye parçacıkları
    const n = 200, p = new Float32Array(n * 3); this.fountainP = { p, v: new Float32Array(n * 3), cx, cz };
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.fountainPts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfefff, size: 0.12, transparent: true, opacity: 0.8 }));
    this.fountainPts.frustumCulled = false; this.group.add(this.fountainPts);
    for (let i = 0; i < n; i++) this._resetDrop(i);
    // banklar ve ağaçlar
    const benchMat = stdMat(0x6d4c41);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      const bx = cx + Math.cos(a) * 9, bz = cz + Math.sin(a) * 9;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2, 0.45, 0.6), benchMat); bench.position.set(bx, H + 0.25, bz); bench.rotation.y = -a + Math.PI / 2; bench.castShadow = true; this.group.add(bench);
      this.benches.push({ x: bx, z: bz, yaw: -a - Math.PI / 2 });
    }
    // park ağaçları (ayrı küçük instanced)
    this.parkTrees = [];
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2, r = 20 + (i % 2) * 6;
      this.parkTrees.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, y: H, s: 0.9 });
    }
    // kaldırım ağaçları
    for (const rz of CITY_ROADS_X) for (let x = CITY.x0 + 35; x < CITY.x1 - 10; x += 30) {
      for (const sz of [-1, 1]) {
        const tx = x + (sz > 0 ? 8 : 0), tz = rz + sz * (ROAD_W / 2 + 2.4);
        if (CITY_ROADS_Z.some((rx) => Math.abs(tx - rx) < ROAD_W)) continue;
        this.parkTrees.push({ x: tx, z: tz, y: H, s: 0.55 });
      }
    }
    // çim dokusu için hafif yeşil zemin
    const lawn = new THREE.Mesh(new THREE.BoxGeometry(k.x1 - k.x0, 0.04, k.z1 - k.z0), stdMat(0x4c8c2b, { roughness: 1 }));
    lawn.position.set(cx, H + 0.02, cz); lawn.receiveShadow = true; this.group.add(lawn);
    // bayrak direği (rüzgârla dalgalanan bayrak)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 12, 8), stdMat(0xcccccc, { metalness: 0.8, roughness: 0.3 })); pole.position.set(cx + 14, H + 6, cz - 14); this.group.add(pole);
    this.col.addCircle(cx + 14, cz - 14, 0.15, H, H + 12);
    const flagGeo = new THREE.PlaneGeometry(3, 2, 20, 10); flagGeo.translate(1.5, 0, 0);
    const fc = document.createElement('canvas'); fc.width = 128; fc.height = 86; const fg = fc.getContext('2d');
    fg.fillStyle = '#e30a17'; fg.fillRect(0, 0, 128, 86); fg.fillStyle = '#fff'; fg.beginPath(); fg.arc(48, 43, 22, 0, Math.PI * 2); fg.fill();
    fg.fillStyle = '#e30a17'; fg.beginPath(); fg.arc(54, 43, 18, 0, Math.PI * 2); fg.fill();
    fg.fillStyle = '#fff'; fg.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 4 : 10, a = i * Math.PI / 5 - Math.PI / 2; fg.lineTo(80 + Math.cos(a) * r, 43 + Math.sin(a) * r); } fg.fill();
    const ftex = new THREE.CanvasTexture(fc); ftex.colorSpace = THREE.SRGBColorSpace;
    const flagMat = new THREE.MeshStandardMaterial({ map: ftex, side: THREE.DoubleSide, roughness: 0.7 });
    flagMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime: SHARED.uTime, uWind: SHARED.uWind });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  float k = position.x / 3.0;
  transformed.z += sin(position.x*2.2 - uTime*(3.0+uWind*6.0)) * k * (0.15 + uWind*0.35);
  transformed.y -= k * k * max(0.0, 0.8 - uWind) * 0.6;`);
    };
    this.flag = new THREE.Mesh(flagGeo, flagMat); this.flag.position.set(cx + 14, H + 11, cz - 14); this.group.add(this.flag);
  }
  _resetDrop(i) {
    const f = this.fountainP; f.p.set([f.cx, H + 2.8, f.cz], i * 3);
    const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 1.5;
    f.v.set([Math.cos(a) * s, 4 + Math.random() * 2, Math.sin(a) * s], i * 3);
  }

  _outskirts() {
    // Göl iskelesi
    const dock = new THREE.Mesh(new THREE.BoxGeometry(4, 0.3, 26), stdMat(0x8d6e63)); dock.position.set(LAKE.x + LAKE.r * 0.6, 0.9, LAKE.z); dock.rotation.y = Math.PI / 2; dock.castShadow = true; dock.receiveShadow = true; this.group.add(dock);
    for (let i = 0; i < 6; i++) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 4, 6), stdMat(0x5d4037)); p.position.set(LAKE.x + LAKE.r * 0.6 - 12 + i * 5, -0.8, LAKE.z + 1.8); this.group.add(p); }
    this.dock = { x: LAKE.x + LAKE.r * 0.6, z: LAKE.z, y: 1.05, x0: LAKE.x + LAKE.r * 0.6 - 13, x1: LAKE.x + LAKE.r * 0.6 + 13, z0: LAKE.z - 2, z1: LAKE.z + 2 };
    // Dağ av kulübesi (dağ yolunun ortasında) - et satılabilir ve kaydedilebilir
    const hx = 60, hz = -330, hy = this.terrain.heightAt(hx + 12, hz);
    const cab = this.roomAt(hx + 6, hz - 5, hx + 16, hz + 5, 3.4, 'w', hy, { color: 0x6d4c41, name: 'Av Kulübesi', floorColor: 0x5d4037, roofColor: 0x3e2723 });
    this.addSign(cab, 'AV KULÜBESİ', '#3e2723', '#ffcc80');
    this.addInteract(cab.cx, cab.cz, 'Av kulübesi (av sat / cephane al)', 'shop', { shop: 'kulube' }, 2.5, hy);
    this.staff(cab.cx + 2, cab.cz, -Math.PI / 2, 'avci', 'Avcı Dede Bekir');
    this.cabin = { x: hx, z: hz, y: hy };
    // Sahil şemsiyeleri
    for (let i = 0; i < 10; i++) {
      const x = 80 + i * 22, z = 505 + (i % 3) * 6, y = this.terrain.heightAt(x, z);
      if (y < 0.5) continue;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 6), stdMat(0xffffff)); pole.position.set(x, y + 1.25, z); this.group.add(pole);
      const top = new THREE.Mesh(new THREE.ConeGeometry(1.8, 0.6, 10), stdMat(i % 2 ? 0xe53935 : 0x1e88e5)); top.position.set(x, y + 2.6, z); top.castShadow = true; this.group.add(top);
    }
  }
  // Arazi yüksekliği farklı bir yerde oda kurmak için
  roomAt(x0, z0, x1, z1, h, door, y, opts) {
    const save = CITY.h;
    // room() H sabitini kullanıyor; geçici kaydırma için grubu taşırız
    const r = this.room(x0, z0, x1, z1, h, door, opts);
    const dy = y - save + 0.2;
    r.g.position.y += dy; r.y0 += dy;
    // çarpışma kutularını da kaydır
    for (const b of this.col.boxes.slice(-8)) { if (b.x0 >= x0 - 1 && b.x1 <= x1 + 1 && b.z0 >= z0 - 1 && b.z1 <= z1 + 1) { b.y0 += dy; b.y1 += dy; } }
    const it = this.interiors[this.interiors.length - 1]; it.y0 += dy; it.y1 += dy;
    for (const d of this.doors.slice(-1)) d.y = y;
    return r;
  }

  _raceTrack() {
    // bariyerler: elips iç ve dış kenarı
    const segs = 120;
    const barMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const barMat2 = new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: 0.5 });
    this.checkpoints = [];
    for (let i = 0; i < segs; i++) {
      const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
      for (const off of [-10, 10]) {
        const p0 = this._trackPt(a0, off), p1 = this._trackPt(a1, off);
        const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.8, 0.4), i % 2 ? barMat : barMat2);
        m.position.set((p0.x + p1.x) / 2, TRACK.h + 0.4, (p0.z + p1.z) / 2);
        m.rotation.y = -Math.atan2(p1.z - p0.z, p1.x - p0.x);
        m.castShadow = true; this.group.add(m);
        // çarpışma için küçük daireler
        this.col.addCircle(m.position.x, m.position.z, 0.6, TRACK.h - 1, TRACK.h + 0.8, 'barrier');
      }
      if (i % 10 === 0) this.checkpoints.push({ ...this._trackPt(a0, 0), a: a0 });
    }
    // başlangıç kemeri
    const s = this._trackPt(0, 0);
    const arch = new THREE.Group(); arch.position.set(s.x, TRACK.h, s.z);
    for (const o of [-11, 11]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7, 0.6), stdMat(0x212121)); p.position.set(o, 3.5, 0); arch.add(p); }
    const banner = makeSign('YARIŞ PİSTİ', 22, 2, '#000000', '#ffeb3b'); banner.position.y = 6.5; banner.rotation.y = Math.PI / 2; arch.add(banner);
    const b2 = banner.clone(); b2.rotation.y = -Math.PI / 2; arch.add(b2);
    arch.rotation.y = Math.PI / 2 * 0; this.group.add(arch);
    // damalı başlangıç çizgisi
    const c = document.createElement('canvas'); c.width = 64; c.height = 16; const g = c.getContext('2d');
    for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#000' : '#fff'; g.fillRect(i * 4, j * 4, 4, 4); }
    const tex = new THREE.CanvasTexture(c); tex.magFilter = THREE.NearestFilter;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(18, 2), new THREE.MeshStandardMaterial({ map: tex })); line.rotation.x = -Math.PI / 2; line.rotation.z = Math.PI / 2; line.position.set(s.x, TRACK.h + 0.04, s.z); this.group.add(line);
    // tribün
    const stand = new THREE.Mesh(new THREE.BoxGeometry(40, 6, 8), stdMat(0x78909c)); stand.position.set(TRACK.cx, TRACK.h + 3, TRACK.cz - TRACK.rz - 22); stand.castShadow = true; this.group.add(stand);
    this.col.addBox(TRACK.cx - 20, TRACK.cz - TRACK.rz - 26, TRACK.cx + 20, TRACK.cz - TRACK.rz - 18, TRACK.h - 1, TRACK.h + 6);
    this.raceStart = { x: s.x - 3, z: s.z - 6, yaw: Math.PI };
    this.addInteract(s.x + 13, s.z, 'Yarış (giriş: 500 ₺)', 'race', {}, 4, TRACK.h);
    const kiosk = new THREE.Mesh(new THREE.BoxGeometry(2, 2.5, 2), stdMat(0xffc107)); kiosk.position.set(s.x + 14, TRACK.h + 1.25, s.z); this.group.add(kiosk);
    this.col.addBox(s.x + 13, s.z - 1, s.x + 15, s.z + 1, TRACK.h - 1, TRACK.h + 2.5);
  }
  _trackPt(a, off) {
    const x = Math.cos(a) * TRACK.rx, z = Math.sin(a) * TRACK.rz;
    // normal
    const nx = Math.cos(a) / TRACK.rx, nz = Math.sin(a) / TRACK.rz, nl = Math.hypot(nx, nz);
    return { x: TRACK.cx + x + nx / nl * off, z: TRACK.cz + z + nz / nl * off };
  }

  _sidewalkGraph() {
    // her kavşağın 4 köşesinde düğüm
    const o = ROAD_W / 2 + 1.5;
    const nodes = [];
    const idx = (i, j, q) => (j * CITY_ROADS_Z.length + i) * 4 + q;
    CITY_ROADS_X.forEach((rz, j) => CITY_ROADS_Z.forEach((rx, i) => {
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], q) => nodes[idx(i, j, q)] = { x: rx + sx * o, z: rz + sz * o, n: [] });
    }));
    const link = (a, b) => { if (nodes[a] && nodes[b]) { nodes[a].n.push(b); nodes[b].n.push(a); } };
    for (let j = 0; j < CITY_ROADS_X.length; j++) for (let i = 0; i < CITY_ROADS_Z.length; i++) {
      // kavşak içinde karşıya geçiş
      link(idx(i, j, 0), idx(i, j, 1)); link(idx(i, j, 2), idx(i, j, 3)); link(idx(i, j, 0), idx(i, j, 2)); link(idx(i, j, 1), idx(i, j, 3));
      // komşu kavşaklara kaldırım
      if (i + 1 < CITY_ROADS_Z.length) { link(idx(i, j, 1), idx(i + 1, j, 0)); link(idx(i, j, 3), idx(i + 1, j, 2)); }
      if (j + 1 < CITY_ROADS_X.length) { link(idx(i, j, 2), idx(i, j + 1, 0)); link(idx(i, j, 3), idx(i, j + 1, 1)); }
    }
    this.sidewalkNodes = nodes;
  }

  update(dt, playerPos) {
    // kapılar: yakında biri varsa açılır
    for (const d of this.doors) {
      const near = Math.hypot(playerPos.x - d.x, playerPos.z - d.z) < 3 || (this.npcNear && this.npcNear(d.x, d.z));
      d.open += ((near ? 1 : 0) - d.open) * Math.min(1, dt * 4);
      d.pivot.rotation.y = d.open * 1.5 * (d.horiz ? -1 : 1);
    }
    // çeşme
    if (Math.hypot(playerPos.x - this.fountainP.cx, playerPos.z - this.fountainP.cz) < 150) {
      const f = this.fountainP;
      for (let i = 0; i < f.p.length / 3; i++) {
        f.v[i * 3 + 1] -= 9.8 * dt;
        f.p[i * 3] += f.v[i * 3] * dt; f.p[i * 3 + 1] += f.v[i * 3 + 1] * dt; f.p[i * 3 + 2] += f.v[i * 3 + 2] * dt;
        if (f.p[i * 3 + 1] < H + 0.7) this._resetDrop(i);
      }
      this.fountainPts.geometry.attributes.position.needsUpdate = true;
    }
    updateCityNight();
  }

  interiorAt(x, y, z) {
    for (const r of this.interiors) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && y > r.y0 && y < r.y1) return r;
    return null;
  }
  inCity(x, z) { return x > CITY.x0 && x < CITY.x1 && z > CITY.z0 && z < CITY.z1; }
}
