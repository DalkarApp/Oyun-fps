// Araçlar: 4x4 arazi aracı, pikap, sedan, spor araba, yarış arabası, polis arabası.
// Kendi yazdığımız araç fiziği: dört tekerlekte süspansiyon (yaylanma, yunuslama, yalpa),
// zemine göre tutunma (çamur, kaya, kum, kar, asfalt), 4x4 çekiş avantajı, eğimde yerçekimi,
// kayma/drift, havada kalma, çarpışma hasarı, suya batma, çamurla kirlenme.
import * as THREE from 'three';
import { SURF, SURF_PHYS, WATER_LEVEL } from './world/terrain.js';
import { SHARED } from './world/environment.js';
import { makeHuman } from './characters.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { pbr, tex } from './textures.js';
import { clamp, lerp, rand, angleDiff } from './util.js';

export const VEHICLE_TYPES = {
  offroad: { name: 'Arazi Kurdu 4x4', price: 38000, force: 15, maxSpeed: 42, mass: 2100, awd: true, clearance: 0.75, wheelR: 0.48, wb: 2.8, track: 1.75, len: 4.6, wid: 2.0, hgt: 1.5, grip: 1.0, color: 0x2e5d34, steer: 0.6, hp: 220 },
  pickup: { name: 'Dağ Keçisi Pikap 4x4', price: 32000, force: 13, maxSpeed: 40, mass: 2300, awd: true, clearance: 0.7, wheelR: 0.46, wb: 3.1, track: 1.75, len: 5.2, wid: 2.0, hgt: 1.3, grip: 0.95, color: 0x8b1a1a, steer: 0.55, hp: 240 },
  sedan: { name: 'Şehir Sedan', price: 18000, force: 11, maxSpeed: 48, mass: 1400, awd: false, clearance: 0.45, wheelR: 0.34, wb: 2.7, track: 1.6, len: 4.5, wid: 1.8, hgt: 1.0, grip: 1.0, color: 0x9e9e9e, steer: 0.6, hp: 150 },
  sports: { name: 'Şimşek GT (spor)', price: 120000, force: 22, maxSpeed: 78, mass: 1350, awd: false, clearance: 0.32, wheelR: 0.35, wb: 2.6, track: 1.7, len: 4.4, wid: 1.95, hgt: 0.85, grip: 1.25, color: 0xf2c200, steer: 0.55, hp: 140 },
  race: { name: 'Kartal R (yarış)', price: 240000, force: 28, maxSpeed: 92, mass: 1100, awd: true, clearance: 0.28, wheelR: 0.36, wb: 2.7, track: 1.8, len: 4.6, wid: 2.0, hgt: 0.8, grip: 1.4, color: 0xd50000, steer: 0.5, hp: 130 },
  police: { name: 'Polis Arabası', price: 0, force: 18, maxSpeed: 62, mass: 1600, awd: true, clearance: 0.45, wheelR: 0.36, wb: 2.8, track: 1.65, len: 4.7, wid: 1.85, hgt: 1.05, grip: 1.15, color: 0xffffff, steer: 0.6, hp: 220 },
  taxi: { name: 'Taksi', price: 0, force: 11, maxSpeed: 46, mass: 1400, awd: false, clearance: 0.45, wheelR: 0.34, wb: 2.7, track: 1.6, len: 4.5, wid: 1.8, hgt: 1.0, grip: 1.0, color: 0xffcc00, steer: 0.6, hp: 150 },
};
export const SHOP_VEHICLES = ['sedan', 'pickup', 'offroad', 'sports', 'race'];

const G = 9.81;
const tmpV = new THREE.Vector3();

function paintMat(color) {
  // metalik boya: pul (flake) normal haritası + şeffaf vernik katmanı
  return new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.38, normalMap: tex('paint').normalMap, normalScale: new THREE.Vector2(0.12, 0.12), clearcoat: 1, clearcoatRoughness: 0.04 });
}

function buildModel(type, color) {
  const T = VEHICLE_TYPES[type];
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  const paint = paintMat(color ?? T.color);
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x223344, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.55, clearcoat: 1 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 1, roughness: 0.15 });
  const L = T.len, W = T.wid, Hh = T.hgt;
  const base = T.wheelR * 0.9;
  const add = (geo, m, x, y, z) => {
    if (geo.type === 'BoxGeometry' && (m === paint || m === glass || m === dark)) {
      const p = geo.parameters, mn = Math.min(p.width, p.height, p.depth);
      if (mn > 0.04) geo = new RoundedBoxGeometry(p.width, p.height, p.depth, 4, Math.min(0.14, mn * 0.3));
    }
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; body.add(mesh); return mesh; };
  if (type === 'sports' || type === 'race') {
    add(new THREE.BoxGeometry(W, Hh * 0.45, L), paint, 0, base + Hh * 0.22, 0);
    const nose = add(new THREE.BoxGeometry(W * 0.95, Hh * 0.2, L * 0.3), paint, 0, base + Hh * 0.5, -L * 0.33); nose.rotation.x = 0.12;
    add(new THREE.BoxGeometry(W * 0.8, Hh * 0.38, L * 0.38), glass, 0, base + Hh * 0.6, L * 0.02);
    add(new THREE.BoxGeometry(W * 0.78, 0.05, L * 0.3), paint, 0, base + Hh * 0.8, L * 0.05);
    if (type === 'race') {
      add(new THREE.BoxGeometry(W, 0.06, 0.45), dark, 0, base + Hh * 1.05, L * 0.46);
      for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.4, 0.3), dark, s * W * 0.4, base + Hh * 0.85, L * 0.46);
      add(new THREE.BoxGeometry(0.3, 0.02, L * 0.99), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), 0, base + Hh * 0.46, 0);
    }
  } else if (type === 'pickup') {
    add(new THREE.BoxGeometry(W, Hh * 0.55, L), paint, 0, base + Hh * 0.32, 0);
    add(new THREE.BoxGeometry(W * 0.98, Hh * 0.6, L * 0.38), paint, 0, base + Hh * 0.85, -L * 0.1);
    add(new THREE.BoxGeometry(W * 0.9, Hh * 0.42, L * 0.36), glass, 0, base + Hh * 0.88, -L * 0.1);
    // kasa
    add(new THREE.BoxGeometry(W * 0.9, 0.05, L * 0.38), dark, 0, base + Hh * 0.6, L * 0.28);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.35, L * 0.38), paint, s * W * 0.47, base + Hh * 0.78, L * 0.28);
    add(new THREE.BoxGeometry(W * 0.9, 0.35, 0.06), paint, 0, base + Hh * 0.78, L * 0.47);
    add(new THREE.BoxGeometry(W * 1.02, 0.12, 0.2), chrome, 0, base + Hh * 0.2, -L * 0.5);
  } else {
    // SUV / sedan / polis / taksi
    const tall = type === 'offroad';
    add(new THREE.BoxGeometry(W, Hh * 0.5, L), paint, 0, base + Hh * 0.3, 0);
    const cabL = tall ? L * 0.7 : L * 0.5;
    add(new THREE.BoxGeometry(W * 0.95, Hh * 0.5, cabL), paint, 0, base + Hh * 0.78, tall ? L * 0.08 : L * 0.02);
    add(new THREE.BoxGeometry(W * 0.96, Hh * 0.36, cabL * 0.96), glass, 0, base + Hh * 0.8, tall ? L * 0.08 : L * 0.02);
    if (tall) {
      // tavan bagajı, yedek lastik, çamurluklar
      for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.08, cabL * 0.9), chrome, s * W * 0.4, base + Hh * 1.08, L * 0.08);
      const spare = add(new THREE.CylinderGeometry(T.wheelR, T.wheelR, 0.25, 14), dark, 0, base + Hh * 0.6, L * 0.52); spare.rotation.x = Math.PI / 2;
      add(new THREE.BoxGeometry(W * 1.05, 0.18, 0.25), dark, 0, base + Hh * 0.15, -L * 0.5);
      for (const s of [-1, 1]) for (const z of [-1, 1]) add(new THREE.BoxGeometry(0.2, 0.12, T.wheelR * 2.4), dark, s * W * 0.5, base + T.wheelR * 0.9, z * T.wb / 2);
    }
    if (type === 'taxi') add(new THREE.BoxGeometry(0.6, 0.2, 0.3), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffee88, emissiveIntensity: 0.5 }), 0, base + Hh * 1.1, 0);
    if (type === 'police') {
      for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.04, Hh * 0.3, L * 0.6), new THREE.MeshStandardMaterial({ color: 0x0d47a1 }), s * W * 0.505, base + Hh * 0.35, 0);
    }
  }
  // farlar ve stop lambaları
  const headM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6d5, emissiveIntensity: 0.2 });
  const tailM = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff0000, emissiveIntensity: 0.3 });
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.35, 0.15, 0.05), headM, s * W * 0.35, base + Hh * 0.4, -L / 2 - 0.02);
    add(new THREE.BoxGeometry(0.35, 0.12, 0.05), tailM, s * W * 0.35, base + Hh * 0.4, L / 2 + 0.02);
  }
  // polis tepe lambası
  let lightbar = null;
  if (type === 'police') {
    const red = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff0000, emissiveIntensity: 0 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x000055, emissive: 0x0044ff, emissiveIntensity: 0 });
    const lb = new THREE.Group(); lb.position.set(0, base + Hh * 1.06, L * 0.02); body.add(lb);
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.25), red); r.position.x = -0.3; lb.add(r);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.25), blue); b.position.x = 0.3; lb.add(b);
    lightbar = { red, blue };
  }
  // tekerlekler
  const wheels = [];
  const tire = pbr('tread', 0x222222, { repeat: [10, 1], normalScale: type === 'offroad' || type === 'pickup' ? 1.6 : 0.8, roughness: 0.95 });
  const rim = pbr('metal', type === 'sports' || type === 'race' ? 0x2a2a2a : 0xcfd2d6, { metalness: 1, roughness: 0.3 });
  const tw = type === 'offroad' || type === 'pickup' ? 0.38 : 0.28;
  const wGeo = new THREE.CylinderGeometry(T.wheelR, T.wheelR, tw, 40, 1); wGeo.rotateZ(Math.PI / 2);
  const swGeo = new THREE.TorusGeometry(T.wheelR * 0.86, T.wheelR * 0.14, 10, 40); swGeo.rotateY(Math.PI / 2);
  const rGeo = new THREE.CylinderGeometry(T.wheelR * 0.6, T.wheelR * 0.6, 0.3, 28); rGeo.rotateZ(Math.PI / 2);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * T.track / 2, T.wheelR, sz * T.wb / 2); g.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    const w = new THREE.Mesh(wGeo, tire); w.castShadow = true; spin.add(w);
    for (const o of [-1, 1]) { const sw = new THREE.Mesh(swGeo, tire); sw.position.x = o * tw * 0.42; spin.add(sw); }
    const rm = new THREE.Mesh(rGeo, rim); rm.position.x = sx * 0.05; spin.add(rm);
    // jant kolları (dönüşü görünür kılmak için)
    for (let k = 0; k < 3; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.32, T.wheelR * 1.1, 0.06), rim); sp.rotation.x = k * Math.PI / 3; sp.position.x = sx * 0.06; spin.add(sp); }
    wheels.push({ pivot, spin, sx, sz, comp: 0 });
  }
  // şoför
  const driver = makeHuman({ shirt: 0x333333 });
  driver.sit();
  driver.group.scale.setScalar(0.95);
  driver.group.position.set(-W * 0.22, base + Hh * 0.05, type === 'offroad' ? L * 0.02 : 0);
  driver.group.visible = false;
  body.add(driver.group);
  return { g, body, wheels, paint, headM, tailM, lightbar, driver };
}

export class Vehicle {
  constructor(world, type, x, z, yaw = 0, opts = {}) {
    this.world = world; this.type = type; this.T = VEHICLE_TYPES[type];
    const m = buildModel(type, opts.color);
    Object.assign(this, m);
    this.mesh = m.g;
    world.scene.add(this.mesh);
    this.pos = new THREE.Vector3(x, world.terrain.heightAt(x, z) + this.T.clearance + 0.5, z);
    this.vel = new THREE.Vector3();
    this.yaw = yaw; this.yawRate = 0; this.pitch = 0; this.roll = 0; this.vy = 0;
    this.steer = 0; this.throttle = 0; this.brake = 0; this.handbrake = false;
    this.wheelSpin = 0; this.rpm = 0;
    this.hp = this.T.hp; this.dead = false; this.sunk = false;
    this.dirt = 0;
    this.baseColor = new THREE.Color(opts.color ?? this.T.color);
    this.owner = opts.owner || null;     // 'player' veya null
    this.ai = opts.ai || null;           // {mode:'traffic'|'police', ...}
    this.driverNpc = !!opts.ai;
    this.driver.group.visible = this.driverNpc;
    this.sirenOn = false;
    this.engine = null;
    this.airborne = false;
    this.skid = 0;
    this.id = opts.id || Math.random().toString(36).slice(2);
    this.smokeT = 0;
    this.lightT = 0;
  }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get forward() { return tmpV.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  setOccupied(byPlayer) {
    this.occupied = byPlayer;
    this.driver.group.visible = byPlayer || this.driverNpc;
    if (byPlayer && !this.engine) this.engine = this.world.audio.createEngine(this.type);
  }

  wheelWorld(w) {
    const T = this.T;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const lx = w.sx * T.track / 2, lz = w.sz * T.wb / 2;
    return { x: this.pos.x + lx * cy + lz * sy, z: this.pos.z - lx * sy + lz * cy };
  }

  // input: {throttle -1..1, steer -1..1, handbrake}
  update(dt, input) {
    if (input) { this.throttleIn = input.throttle; this.steerIn = input.steer; this.handbrake = input.handbrake; }
    else if (!this.ai) { this.throttleIn = 0; this.steerIn = 0; this.handbrake = true; }
    if (this.dead || this.sunk) { this.throttleIn = 0; }
    const sub = Math.ceil(dt / (1 / 90));
    const h = dt / sub;
    for (let i = 0; i < sub; i++) this._step(h);
    this._visual(dt);
  }

  _step(dt) {
    const T = this.T, terr = this.world.terrain;
    // tekerlek yer yükseklikleri
    let hs = [], sumH = 0;
    for (const w of this.wheels) { const p = this.wheelWorld(w); const gh = this.world.groundHeight(p.x, p.z, this.pos.y); hs.push(gh); sumH += gh; }
    const avgH = sumH / 4;
    const front = (hs[0] + hs[1]) / 2, rear = (hs[2] + hs[3]) / 2, left = (hs[0] + hs[2]) / 2, right = (hs[1] + hs[3]) / 2;
    const tPitch = Math.atan2(front - rear, T.wb);   // + burun yukarı
    const tRoll = Math.atan2(left - right, T.track);
    const surf = terr.surfaceAt(this.pos.x, this.pos.z);
    const sp = SURF_PHYS[surf];
    const offroad = surf === SURF.MUD || surf === SURF.ROCK || surf === SURF.SAND || surf === SURF.SNOW || surf === SURF.GRASS;
    let grip = sp.grip * T.grip, drag = sp.drag;
    if (offroad) {
      if (T.awd && T.clearance > 0.6) { grip *= 1.35; drag *= 0.45; }       // gerçek 4x4: çamurda/kayada üstün
      else if (T.awd) { grip *= 1.1; drag *= 0.8; }
      else if (T.clearance < 0.35) { grip *= 0.55; drag *= 2.2; }           // spor araba arazide zorlanır
      else { grip *= 0.8; drag *= 1.3; }
    }
    // yağmurda/karda yollar kayar
    const wet = this.world.env.rainAmt * 0.25 + (this.world.env.season === 'kis' ? 0.25 : 0);
    if (surf === SURF.ASPHALT || surf === SURF.CONCRETE) grip *= 1 - wet;

    // dikey: süspansiyon
    const target = avgH + T.clearance;
    const gap = this.pos.y - target;
    this.airborne = gap > 0.35;
    if (this.airborne) {
      this.vy -= G * dt;
    } else {
      const k = 60, c = 9;
      this.vy += (-k * gap - c * this.vy) * dt;
      this.vy -= G * dt * 0.15;
      if (gap < -0.3) { this.pos.y = target - 0.3; if (this.vy < 0) this.vy = 0; }
    }
    // kayalık zemin sarsıntısı
    const spd = this.speed;
    if (!this.airborne && sp.bump > 0 && spd > 1) {
      const bump = sp.bump * Math.min(spd / 15, 1.5) * (T.clearance > 0.6 ? 0.5 : 1.0);
      if (Math.random() < dt * 8 * bump) { this.vy += rand(0.5, 1.5) * bump; this.roll += rand(-0.04, 0.04) * bump; this.pitch += rand(-0.03, 0.03) * bump; }
    }
    this.pos.y += this.vy * dt;
    const pk = this.airborne ? 0.5 : 10;
    this.pitch = lerp(this.pitch, tPitch, Math.min(1, pk * dt));
    this.roll = lerp(this.roll, tRoll, Math.min(1, pk * dt));

    // yatay
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let vLong = this.vel.x * fx + this.vel.z * fz;
    let vLat = this.vel.x * rx + this.vel.z * rz;
    const thr = clamp(this.throttleIn || 0, -1, 1);
    // motor
    let accel = 0;
    if (!this.airborne) {
      const driveGrip = Math.min(1, grip * (T.awd ? 1.1 : 0.85));
      if (thr > 0) {
        if (vLong < -0.5) accel += 14 * thr;                                       // geri giderken fren
        else accel += T.force * thr * Math.max(0, 1 - vLong / T.maxSpeed) * driveGrip;
      } else if (thr < 0) {
        if (vLong > 0.5) accel += 14 * thr;                                        // fren
        else accel += T.force * 0.5 * thr * Math.max(0, 1 + vLong / (T.maxSpeed * 0.3)) * driveGrip;
      }
      // eğim: yerçekimi bileşeni
      accel -= G * Math.sin(this.pitch);
      // zemin direnci + hava direnci
      accel -= vLong * drag * 0.12 + vLong * Math.abs(vLong) * 0.0009;
      if (this.handbrake) accel -= Math.sign(vLong) * Math.min(Math.abs(vLong) / dt, 9 * grip);
      if (thr === 0 && Math.abs(vLong) < 0.3 && Math.abs(Math.sin(this.pitch)) < 0.25 * grip) vLong *= 0.5; // dur
    }
    vLong += accel * dt;
    // yanal kayma: lastik tutunması
    if (!this.airborne) {
      const latGrip = grip * (this.handbrake ? 2.0 : 9.0);
      const before = vLat;
      vLat -= vLat * Math.min(1, latGrip * dt);
      this.skid = clamp(Math.abs(before) / 6, 0, 1) * (spd > 4 ? 1 : 0);
      // yan eğimde kayma
      vLat += G * Math.sin(this.roll) * 0.6 * dt;
    }
    this.vel.x = fx * vLong + rx * vLat;
    this.vel.z = fz * vLong + rz * vLat;
    // direksiyon
    const maxSteer = T.steer * (1 - Math.min(Math.abs(vLong) / (T.maxSpeed * 1.3), 0.7));
    this.steer = lerp(this.steer, clamp(this.steerIn || 0, -1, 1) * maxSteer, Math.min(1, dt * 6));
    if (!this.airborne) {
      const turn = vLong / T.wb * Math.tan(this.steer) * Math.min(1, grip * 1.2);
      this.yawRate = lerp(this.yawRate, turn, Math.min(1, dt * 10 * Math.min(1, grip + 0.2)));
    } else this.yawRate *= 1 - dt * 0.5;
    this.yaw += this.yawRate * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.wheelSpin += vLong * dt / T.wheelR;
    this.rpm = clamp(Math.abs(vLong) / T.maxSpeed, 0, 1) * 0.8 + Math.abs(thr) * 0.2;
    this.surf = surf;

    // su
    const wh = terr.heightAt(this.pos.x, this.pos.z);
    if (wh < WATER_LEVEL - 0.6 && !this.world.onDock(this.pos.x, this.pos.z)) {
      const depth = WATER_LEVEL - wh;
      this.vel.multiplyScalar(1 - Math.min(1, dt * 2.5));
      if (depth > T.clearance + T.hgt * 0.6) { if (!this.sunk) { this.sunk = true; this.onSink && this.onSink(this); } }
      if (Math.random() < dt * 20 && spd > 2) this.world.particles.burst(this.pos.x, WATER_LEVEL + 0.2, this.pos.z, 3, 3, 3, [0.8, 0.9, 1], 0.6, 0.15);
    }
    // çarpışma: iki daire (ön/arka)
    this._collide(dt);
    // harita sınırı
    const B = 780;
    if (Math.abs(this.pos.x) > B) { this.pos.x = Math.sign(this.pos.x) * B; this.vel.x *= -0.3; }
    if (Math.abs(this.pos.z) > B) { this.pos.z = Math.sign(this.pos.z) * B; this.vel.z *= -0.3; }
  }

  _collide(dt) {
    const T = this.T;
    const r = T.wid * 0.5;
    const offs = [-(T.len / 2 - r), 0, T.len / 2 - r];
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    for (const o of offs) {
      const cx = this.pos.x - fx * o, cz = this.pos.z - fz * o;
      const res = this.world.collision.resolve(cx, cz, r, this.pos.y - T.clearance + 0.3, T.hgt);
      if (res.hit) {
        const dx = res.x - cx, dz = res.z - cz;
        this.pos.x += dx; this.pos.z += dz;
        const vn = this.vel.x * res.nx + this.vel.z * res.nz;
        if (vn < 0) {
          this.vel.x -= res.nx * vn * 1.3; this.vel.z -= res.nz * vn * 1.3;
          this.vel.multiplyScalar(0.85);
          const impact = -vn;
          if (impact > 5) this.damage((impact - 5) * (this.ai ? 2 : 4), true);
          if (impact > 3 && this.occupied) this.world.onVehicleCrash && this.world.onVehicleCrash(this, impact);
        }
      }
    }
  }

  damage(n, crash = false) {
    if (this.dead) return;
    this.hp -= n;
    if (crash) this.world.audio.crash(this.pos, Math.min(1.2, n / 40));
    if (this.hp <= 0) { this.hp = 0; this.dead = true; this.world.particles.burst(this.pos.x, this.pos.y + 1, this.pos.z, 40, 6, 6, [1, 0.5, 0.1], 1, 0.4); this.world.audio.crash(this.pos, 1.2); }
  }

  _visual(dt) {
    const T = this.T;
    this.mesh.position.copy(this.pos);
    this.mesh.position.y -= T.clearance;
    this.mesh.rotation.set(0, 0, 0);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.y = this.yaw;
    this.mesh.rotation.x = this.pitch;
    this.mesh.rotation.z = -this.roll;
    // gövde hafif sallanır (süspansiyon)
    this.body.position.y = clamp(-this.vy * 0.03, -0.1, 0.1);
    this.body.rotation.x = clamp(-(this.throttleIn || 0) * 0.02 * Math.min(this.speed / 5, 1), -0.04, 0.04);
    for (const w of this.wheels) {
      w.spin.rotation.x = -this.wheelSpin;
      if (w.sz < 0) w.pivot.rotation.y = this.steer;
      const p = this.wheelWorld(w);
      const gh = this.world.groundHeight(p.x, p.z, this.pos.y);
      const local = gh - (this.pos.y - T.clearance);
      w.pivot.position.y = clamp(T.wheelR + local * 0.6, T.wheelR - 0.25, T.wheelR + 0.3);
    }
    // ışıklar: gece farlar, frende stop
    const night = SHARED.uNight.value;
    this.headM.emissiveIntensity = 0.2 + night * 2.5;
    this.tailM.emissiveIntensity = 0.3 + night * 0.8 + ((this.throttleIn || 0) < 0 || this.handbrake ? 1.5 : 0);
    if (this.lightbar) {
      this.lightT += dt;
      const on = this.sirenOn;
      const ph = Math.floor(this.lightT * 6) % 2;
      this.lightbar.red.emissiveIntensity = on && ph ? 4 : 0;
      this.lightbar.blue.emissiveIntensity = on && !ph ? 4 : 0;
    }
    // çamur/toz parçacıkları ve kirlenme
    const spd = this.speed;
    if (!this.airborne && spd > 3 && this.surf !== undefined) {
      const s = this.surf;
      const col = s === SURF.MUD ? [0.25, 0.17, 0.09] : s === SURF.DIRT || s === SURF.SAND ? [0.6, 0.52, 0.38] : s === SURF.SNOW ? [0.95, 0.95, 1] : null;
      if (col && Math.random() < dt * spd * 1.2) {
        for (const w of [this.wheels[2], this.wheels[3]]) {
          const p = this.wheelWorld(w);
          const b = this.forward;
          this.world.particles.emit(p.x, this.pos.y - T.clearance + 0.2, p.z, -b.x * spd * 0.3 + rand(-1, 1), rand(1, 3) + spd * 0.08, -b.z * spd * 0.3 + rand(-1, 1), col[0], col[1], col[2], 0.9, s === SURF.MUD ? 0.14 : 0.3, s === SURF.MUD ? 9 : 2);
        }
      }
      if (s === SURF.MUD) this.dirt = Math.min(1, this.dirt + dt * spd * 0.004);
    }
    if (this.world.env.rainAmt > 0.3) this.dirt = Math.max(0, this.dirt - dt * 0.01);
    this.paint.color.copy(this.baseColor).lerp(new THREE.Color(0.28, 0.2, 0.12), this.dirt * 0.75);
    this.paint.roughness = 0.28 + this.dirt * 0.6;
    this.paint.clearcoat = 1 - this.dirt;
    // hasar dumanı
    if (this.hp < this.T.hp * 0.35) {
      this.smokeT -= dt;
      if (this.smokeT < 0) {
        this.smokeT = this.dead ? 0.03 : 0.12;
        const f = this.forward;
        const c = this.dead ? [0.15, 0.15, 0.15] : [0.5, 0.5, 0.5];
        this.world.particles.emit(this.pos.x + f.x * T.len * 0.35, this.pos.y + 0.4, this.pos.z + f.z * T.len * 0.35, rand(-0.3, 0.3), 1.5, rand(-0.3, 0.3), c[0], c[1], c[2], 2, 0.4, -0.5);
        if (this.dead && Math.random() < 0.5) this.world.particles.emit(this.pos.x, this.pos.y + 0.2, this.pos.z, rand(-0.5, 0.5), 2, rand(-0.5, 0.5), 1, 0.45, 0.05, 0.5, 0.35, -1);
      }
    }
    // ses
    if (this.engine) this.engine.update(this.dead ? 0 : this.rpm, this.dead ? 0 : Math.abs(this.throttleIn || 0), this.occupied ? null : this.pos, this.skid, this.occupied ? 1 : 0.6);
    if (this.siren) this.siren.update(this.pos, this.sirenOn);
  }

  dispose() {
    this.world.scene.remove(this.mesh);
    if (this.engine) this.engine.stop();
    if (this.siren) this.siren.stop();
    this.engine = null; this.siren = null;
  }

  // Yapay zekâ sürüşü: hedef noktaya yönel
  driveTo(tx, tz, targetSpeed, dt) {
    // sıkışma kurtarma: gaz verdiği halde ilerleyemiyorsa geri vitesle manevra yap
    if (this.recoverT > 0) {
      this.recoverT -= dt;
      this.throttleIn = -0.8; this.steerIn = this.recoverSteer; this.handbrake = false;
      return;
    }
    if (targetSpeed > 3 && this.speed < 1.2) { this.stuckT = (this.stuckT || 0) + dt; if (this.stuckT > 1.5) { this.stuckT = 0; this.recoverT = 1.3; this.recoverSteer = Math.random() < 0.5 ? 1 : -1; } }
    else this.stuckT = 0;
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const desired = Math.atan2(-dx, -dz);
    const diff = angleDiff(this.yaw, desired);
    const vLong = this.vel.x * -Math.sin(this.yaw) + this.vel.z * -Math.cos(this.yaw);
    const reverse = Math.abs(diff) > 2.2 && Math.hypot(dx, dz) < 25;
    let steer = clamp(diff * 2.2, -1, 1);
    let thr;
    const sp = targetSpeed * (1 - Math.min(Math.abs(diff), 1.2) * 0.55);
    if (reverse) { thr = -0.7; steer = -steer; }
    else thr = vLong < sp ? clamp((sp - vLong) * 0.4, 0.2, 1) : clamp((sp - vLong) * 0.3, -1, 0);
    this.throttleIn = thr; this.steerIn = steer; this.handbrake = false;
  }
}
