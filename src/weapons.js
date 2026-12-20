// Silahlar: yumruk, bıçak, tabanca, pompalı, av tüfeği (dürbünlü), piyade tüfeği (otomatik).
// İsabet anlık ışın (hitscan) ile hesaplanır; geri tepme, mesafeyle hasar düşüşü, kafa vuruşu çarpanı,
// şarjör/doldurma, namlu alevi, isabet efektleri.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { pbr } from './textures.js';
import { clamp, rand } from './util.js';

export const WEAPONS = {
  yumruk: { name: 'Yumruk', slot: 1, dmg: 12, range: 2.2, rate: 2.2, melee: true, price: 0 },
  bicak: { name: 'Av bıçağı', slot: 1, dmg: 35, range: 2.4, rate: 2.0, melee: true, price: 300 },
  tabanca: { name: 'Tabanca', slot: 2, dmg: 28, range: 120, rate: 4, mag: 12, ammo: '9mm', reload: 1.4, spread: 0.012, recoil: 0.035, sound: 'pistol', falloff: 40, price: 2500 },
  pompali: { name: 'Pompalı tüfek', slot: 3, dmg: 14, pellets: 9, range: 45, rate: 1.1, mag: 6, ammo: '12ga', reload: 2.6, spread: 0.07, recoil: 0.11, sound: 'shotgun', falloff: 12, price: 6000 },
  avtufegi: { name: 'Av tüfeği (dürbünlü)', slot: 4, dmg: 95, range: 450, rate: 0.9, mag: 5, ammo: '7.62', reload: 2.8, spread: 0.002, recoil: 0.09, sound: 'hunting', falloff: 250, scope: true, price: 9000 },
  piyade: { name: 'Piyade tüfeği', slot: 5, dmg: 24, range: 220, rate: 10, mag: 30, ammo: '5.56', reload: 2.2, spread: 0.018, recoil: 0.025, sound: 'rifle', falloff: 90, auto: true, price: 16000 },
};
export const AMMO = {
  '9mm': { name: '9mm fişek (24)', n: 24, price: 120 },
  '12ga': { name: 'Saçma fişeği (12)', n: 12, price: 150 },
  '7.62': { name: 'Av fişeği 7.62 (10)', n: 10, price: 220 },
  '5.56': { name: '5.56 fişek (30)', n: 30, price: 260 },
};

function gunModel(id) {
  const g = new THREE.Group();
  const metal = pbr('metal', 0x2c2c2e, { metalness: 0.9, roughness: 0.45, repeat: [2, 2] });
  const wood = pbr('wood', 0x8a5530, { repeat: [1, 2], roughness: 0.8 });
  const skin = pbr('skin', 0xd9a07c, { physical: true, repeat: [3, 3], sheen: 0.3, sheenColor: new THREE.Color(0xff9e80), roughness: 0.6 });
  const sleeve = pbr('fabric', 0x3b4a2f, { repeat: [4, 4] });
  const add = (geo, m, x, y, z) => {
    if (geo.type === 'BoxGeometry') { const p = geo.parameters, mn = Math.min(p.width, p.height, p.depth); geo = new RoundedBoxGeometry(p.width, p.height, p.depth, 3, mn * 0.25); }
    else if (geo.type === 'CylinderGeometry' && geo.parameters.radialSegments < 20) { const p = geo.parameters; geo = new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, 24, 1, p.openEnded); }
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); g.add(mesh); return mesh;
  };
  // eller/kollar
  const hand = add(new THREE.BoxGeometry(0.09, 0.1, 0.12), skin, 0, -0.06, 0.05);
  const arm = add(new THREE.BoxGeometry(0.08, 0.08, 0.22), sleeve, 0.02, -0.08, 0.16);
  if (id === 'yumruk') {
    hand.scale.set(1.1, 1.1, 1); arm.position.set(0, -0.08, 0.15);
    const h2 = add(new THREE.BoxGeometry(0.1, 0.11, 0.11), skin, -0.36, -0.06, 0.05); add(new THREE.BoxGeometry(0.08, 0.08, 0.22), sleeve, -0.36, -0.08, 0.15);
    g.userData.left = h2;
  } else if (id === 'bicak') {
    add(new THREE.BoxGeometry(0.03, 0.04, 0.12), wood, 0, -0.03, -0.02);
    add(new THREE.BoxGeometry(0.01, 0.035, 0.2), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 1, roughness: 0.15 }), 0, -0.02, -0.18);
  } else if (id === 'tabanca') {
    add(new THREE.BoxGeometry(0.04, 0.05, 0.2), metal, 0, 0.0, -0.08);
    add(new THREE.BoxGeometry(0.035, 0.09, 0.05), metal, 0, -0.05, -0.01).rotation.x = 0.25;
  } else {
    const long = id === 'avtufegi' ? 0.95 : id === 'piyade' ? 0.75 : 0.8;
    add(new THREE.BoxGeometry(0.05, 0.07, long * 0.5), id === 'piyade' ? metal : wood, 0, -0.01, -0.1);
    const barrel = add(new THREE.CylinderGeometry(0.014, 0.014, long * 0.6, 8), metal, 0, 0.02, -0.25 - long * 0.3); barrel.rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.045, 0.08, 0.3), id === 'piyade' ? metal : wood, 0, -0.03, 0.2);
    if (id === 'pompali') { const pump = add(new THREE.CylinderGeometry(0.025, 0.025, 0.18, 8), wood, 0, -0.02, -0.45); pump.rotation.x = Math.PI / 2; g.userData.pump = pump; }
    if (id === 'piyade') { add(new THREE.BoxGeometry(0.04, 0.15, 0.06), metal, 0, -0.1, -0.15).rotation.x = 0.2; add(new THREE.BoxGeometry(0.03, 0.04, 0.12), metal, 0, 0.06, -0.12); }
    if (id === 'avtufegi') { const sc = add(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 10), metal, 0, 0.07, -0.12); sc.rotation.x = Math.PI / 2; }
    const left = add(new THREE.BoxGeometry(0.08, 0.08, 0.1), skin, -0.02, -0.06, -0.35);
    add(new THREE.BoxGeometry(0.08, 0.08, 0.3), sleeve, -0.1, -0.09, -0.2).rotation.y = -0.5;
    g.userData.left = left;
  }
  // namlu alevi
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffcc55, transparent: true, opacity: 0.9 }));
  flash.position.set(0, 0.02, id === 'tabanca' ? -0.22 : -0.75); flash.visible = false; g.add(flash);
  g.userData.flash = flash;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.renderOrder = 10; } });
  return g;
}

export class WeaponSystem {
  constructor(game) {
    this.game = game;
    this.current = 'yumruk';
    this.mag = {};          // silah başına şarjördeki mermi
    this.cooldown = 0;
    this.reloading = 0;
    this.recoil = 0;
    this.kick = 0;
    this.aim = 0;
    this.swing = 0;
    this.holder = new THREE.Group();
    this.holder.scale.setScalar(0.62);
    game.camera.add(this.holder);
    this.models = {};
    this.flashLight = new THREE.PointLight(0xffaa44, 0, 8);
    game.camera.add(this.flashLight); this.flashLight.position.set(0.2, -0.1, -0.8);
    this.select('yumruk');
  }
  owned() { return this.game.economy.inv.weapons; }
  select(id) {
    if (!this.owned().includes(id)) return;
    this.current = id;
    for (const k in this.models) this.models[k].visible = false;
    if (!this.models[id]) { this.models[id] = gunModel(id); this.holder.add(this.models[id]); }
    this.models[id].visible = true;
    if (this.mag[id] === undefined && WEAPONS[id].mag) this.mag[id] = 0;
    this.reloading = 0;
    this.game.audio.click(600, 0.05, 0.15);
    this.swing = 0.4;
  }
  selectSlot(n) {
    const list = this.owned().filter((w) => WEAPONS[w].slot === n);
    if (!list.length) return;
    const i = list.indexOf(this.current);
    this.select(list[(i + 1) % list.length]);
  }
  get def() { return WEAPONS[this.current]; }
  reload() {
    const d = this.def;
    if (!d.mag || this.reloading > 0) return;
    const reserve = this.game.economy.inv.ammo[d.ammo] || 0;
    if (reserve <= 0 || this.mag[this.current] >= d.mag) return;
    this.reloading = d.reload;
    this.game.audio.reload();
  }
  _finishReload() {
    const d = this.def, inv = this.game.economy.inv.ammo;
    const need = d.mag - this.mag[this.current];
    const take = Math.min(need, inv[d.ammo] || 0);
    this.mag[this.current] += take; inv[d.ammo] -= take;
  }

  update(dt, input, active) {
    this.holder.visible = active;
    const d = this.def;
    this.cooldown -= dt;
    if (this.reloading > 0) { this.reloading -= dt; if (this.reloading <= 0) this._finishReload(); }
    const wantAim = active && input.aim && !d.melee && this.reloading <= 0;
    this.aim += ((wantAim ? 1 : 0) - this.aim) * Math.min(1, dt * 12);
    this.recoil *= Math.exp(-dt * 10);
    this.kick *= Math.exp(-dt * 14);
    this.swing = Math.max(0, this.swing - dt * 2);
    // görünüm modeli konumu
    const p = this.game.player;
    const bob = p.bobAmt;
    const m = this.models[this.current];
    const hip = new THREE.Vector3(0.24, -0.22, -0.42), ads = new THREE.Vector3(0, -0.07, -0.32);
    if (d.melee) hip.set(0.24, -0.27, -0.62);
    m.position.lerpVectors(hip, ads, this.aim);
    m.position.x += Math.sin(p.bobT) * 0.012 * bob * (1 - this.aim * 0.8);
    m.position.y += Math.abs(Math.cos(p.bobT)) * 0.012 * bob * (1 - this.aim * 0.8) - this.swing * 0.3 - (this.reloading > 0 ? 0.12 : 0);
    m.position.z += this.kick * 0.08;
    m.rotation.set(this.kick * 0.25 + (this.reloading > 0 ? 0.6 : 0), 0, 0);
    if (d.melee && this.meleeT > 0) { this.meleeT -= dt; m.position.z -= Math.sin(this.meleeT * 12) * 0.25; m.rotation.x = -Math.sin(this.meleeT * 12) * 0.6; }
    if (d.scope && this.aim > 0.9) m.visible = false; else m.visible = active;
    // FOV
    const zoom = d.scope ? 4.5 : 1.35;
    this.game.camera.fov = this.game.baseFov / (1 + (zoom - 1) * this.aim);
    this.game.camera.updateProjectionMatrix();
    // namlu alevi
    const fl = m.userData.flash;
    if (fl) { fl.visible = this.flashT > 0; }
    this.flashT = (this.flashT || 0) - dt;
    this.flashLight.intensity = this.flashT > 0 ? 8 : 0;
    if (!active) return;
    // ateş
    const trig = d.auto ? input.fireHeld : input.firePressed;
    if (trig && this.cooldown <= 0 && this.reloading <= 0) this.fire();
  }

  fire() {
    const d = this.def, g = this.game;
    if (d.melee) {
      this.cooldown = 1 / d.rate; this.meleeT = 0.25;
      g.audio.click(200, 0.08, 0.2);
      const hit = g.raycastShot(g.camera.position, g.aimDir(0), d.range, true);
      if (hit && hit.target) { g.applyHit(hit, d.dmg, 'melee'); g.audio.impact(hit.point, true); }
      return;
    }
    if (this.mag[this.current] <= 0) { g.audio.empty(); this.cooldown = 0.25; this.reload(); return; }
    this.mag[this.current]--;
    this.cooldown = 1 / d.rate;
    this.flashT = 0.05; this.kick = 1;
    if (this.models[this.current].userData.pump) setTimeout(() => g.audio.click(400, 0.08, 0.2), 350);
    g.audio.gunshot(d.sound);
    const pellets = d.pellets || 1;
    const spread = d.spread * (1 - this.aim * 0.7) * (g.player.moving ? 1.8 : 1) * (g.player.crouch ? 0.6 : 1);
    for (let i = 0; i < pellets; i++) {
      const dir = g.aimDir(spread);
      const hit = g.raycastShot(g.camera.position, dir, d.range, false);
      if (!hit) continue;
      const dist = hit.dist;
      const fall = clamp(1 - Math.max(0, dist - d.falloff) / (d.range - d.falloff + 1), 0.25, 1);
      if (hit.target) g.applyHit(hit, d.dmg * fall, this.current);
      else {
        g.particles.dust(hit.point.x, hit.point.y, hit.point.z, hit.surfColor || [0.6, 0.55, 0.45]);
        if (i === 0) g.audio.impact(hit.point);
      }
    }
    // geri tepme kamerayı kaldırır
    const r = d.recoil * (1 - this.aim * 0.4) * (g.player.crouch ? 0.7 : 1);
    g.player.pitch += r; g.player.yaw += rand(-r, r) * 0.4;
    this.recoil += r;
    g.onGunshot(g.player.pos, d.sound);
    if (this.mag[this.current] === 0) setTimeout(() => this.reload(), 250);
  }
  ammoText() {
    const d = this.def;
    if (d.melee) return d.name;
    const inv = this.game.economy.inv.ammo[d.ammo] || 0;
    return `${d.name}  ${this.mag[this.current] || 0} / ${inv}${this.reloading > 0 ? '  (dolduruluyor…)' : ''}`;
  }
}
