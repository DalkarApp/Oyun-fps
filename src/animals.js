// Yaban hayatı: geyik, yaban domuzu, tavşan, boz ayı, kurt. Doğal alanlarda dolaşır, otlar,
// oyuncuyu ya da silah sesini fark edince kaçar; ayı/kurt/domuz saldırabilir.
// Vurulan hayvan yüzülerek (E) et ve post elde edilir, pazarda satılır.
import * as THREE from 'three';
import { ANIMALS, makeAnimal } from './characters.js';
import { WATER_LEVEL, HALF, MAP } from './world/terrain.js';
import { rand, pick, angleDiff, clamp } from './util.js';

const MAX_ANIMALS = 34;

export class Animal {
  constructor(game, kind, x, z) {
    this.game = game; this.kind = kind; this.A = ANIMALS[kind];
    const m = makeAnimal(kind);
    this.model = m; this.mesh = m.group;
    game.scene.add(this.mesh);
    this.pos = new THREE.Vector3(x, game.terrain.heightAt(x, z), z);
    this.yaw = rand(0, Math.PI * 2);
    this.hp = this.A.hp; this.dead = false; this.skinned = false;
    this.state = 'wander'; this.stateT = rand(2, 6);
    this.speed = 0; this.phase = 0;
    this.target = null;
    this.soundT = rand(5, 30);
    this.attackT = 0;
    this.deadT = 0;
    this.radius = Math.max(0.4, this.A.size * 0.7);
  }
  get height() { return this.model.height; }
  hit(dmg, from) {
    if (this.dead) return;
    this.hp -= dmg;
    this.game.particles.blood(this.pos.x, this.pos.y + this.height * 0.7, this.pos.z);
    if (this.hp <= 0) { this.die(); return; }
    // yaralı: saldırgan türler saldırır, diğerleri kaçar
    if (this.A.aggressive && Math.random() < this.A.aggressive + 0.3) { this.state = 'attack'; this.stateT = 20; }
    else { this.state = 'flee'; this.stateT = 12; this.fleeFrom = from.clone(); }
    this.game.audio.animal(this.kind, this.pos);
  }
  die() {
    this.dead = true; this.hp = 0; this.speed = 0;
    this.model.die();
    this.game.ui.toast(`${this.A.name} avlandı! Yanına gidip E ile yüz.`);
    this.game.stats.hunted++;
  }
  hear(pos, loud) {
    if (this.dead) return;
    const d = this.pos.distanceTo(pos);
    if (d < loud) {
      if (this.A.aggressive >= 1 && d < 40) { this.state = 'attack'; this.stateT = 15; }
      else { this.state = 'flee'; this.stateT = rand(8, 14); this.fleeFrom = pos.clone(); }
    }
  }
  update(dt) {
    const g = this.game;
    if (this.dead) { this.deadT += dt; return; }
    const p = g.player;
    const pp = p.vehicle ? p.vehicle.pos : p.pos;
    const dPlayer = this.pos.distanceTo(pp);
    this.stateT -= dt;
    // algılama: koşan oyuncu ya da araç daha uzaktan fark edilir
    const noisy = p.vehicle ? 60 : p.crouch ? 10 : p.moving ? 24 : 14;
    if (this.state === 'wander' || this.state === 'graze') {
      if (dPlayer < noisy) {
        if (this.A.aggressive >= 0.8 && Math.random() < dt * 2) { this.state = 'attack'; this.stateT = 15; g.audio.animal(this.kind, this.pos); }
        else if (!this.A.aggressive || this.A.aggressive < 0.8) { this.state = 'flee'; this.stateT = 10; this.fleeFrom = pp.clone(); g.audio.animal(this.kind, this.pos); }
      }
    }
    let targetYaw = this.yaw, targetSpeed = 0;
    switch (this.state) {
      case 'wander':
        targetSpeed = 1.3 * Math.sqrt(this.A.size);
        if (!this.target || this.pos.distanceTo(this.target) < 2) this.target = new THREE.Vector3(this.pos.x + rand(-40, 40), 0, this.pos.z + rand(-40, 40));
        targetYaw = Math.atan2(-(this.target.x - this.pos.x), -(this.target.z - this.pos.z));
        if (this.stateT < 0) { this.state = 'graze'; this.stateT = rand(3, 9); }
        break;
      case 'graze':
        this.model.graze(g.time);
        if (this.stateT < 0) { this.state = 'wander'; this.stateT = rand(4, 10); this.model.reset(); }
        break;
      case 'flee': {
        this.model.reset();
        targetSpeed = this.A.speed;
        const from = this.fleeFrom || pp;
        targetYaw = Math.atan2(this.pos.x - from.x, this.pos.z - from.z);
        if (this.stateT < 0 && dPlayer > 50) { this.state = 'wander'; this.stateT = 5; }
        break;
      }
      case 'attack': {
        this.model.alert();
        targetSpeed = this.A.speed * 0.95;
        targetYaw = Math.atan2(-(pp.x - this.pos.x), -(pp.z - this.pos.z));
        this.attackT -= dt;
        if (dPlayer < 2.2 + this.radius && this.attackT <= 0 && !p.vehicle) {
          this.attackT = 1.2;
          p.hurt(this.kind === 'ayi' ? 28 : this.kind === 'kurt' ? 14 : 18, 'hayvan');
          g.audio.animal(this.kind, this.pos);
          g.ui.toast(`${this.A.name} saldırıyor!`);
        }
        if (dPlayer < 2) targetSpeed = 0;
        if (this.stateT < 0 || dPlayer > 90) { this.state = 'wander'; this.stateT = 5; }
        break;
      }
    }
    // şehirden ve sudan uzak dur
    const ahead = new THREE.Vector3(this.pos.x - Math.sin(targetYaw) * 6, 0, this.pos.z - Math.cos(targetYaw) * 6);
    if (g.terrain.heightAt(ahead.x, ahead.z) < WATER_LEVEL + 0.3 || !g.terrain.isNature(ahead.x, ahead.z) || Math.abs(ahead.x) > 740 || Math.abs(ahead.z) > 740) {
      targetYaw += Math.PI * 0.6; this.target = null;
    }
    this.yaw += clamp(angleDiff(this.yaw, targetYaw), -dt * 4, dt * 4);
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 3);
    let nx = this.pos.x - Math.sin(this.yaw) * this.speed * dt, nz = this.pos.z - Math.cos(this.yaw) * this.speed * dt;
    const res = g.collision.resolve(nx, nz, this.radius, this.pos.y + 0.2, this.height);
    if (res.hit) { this.yaw += rand(0.5, 1.5); this.target = null; }
    this.pos.x = res.x; this.pos.z = res.z;
    this.pos.y = g.terrain.heightAt(this.pos.x, this.pos.z);
    this.phase += this.speed * dt * 2.2 / Math.max(0.4, this.A.size);
    this.model.animate(this.phase, this.speed);
    this.mesh.position.copy(this.pos);
    // eğime uy
    const n = g.terrain.normalAt(this.pos.x, this.pos.z);
    this.mesh.rotation.set(0, this.yaw, 0);
    this.mesh.rotation.x = clamp(-(n.x * -Math.sin(this.yaw) + n.z * -Math.cos(this.yaw)) * 0.8, -0.5, 0.5) * -1;
    this.soundT -= dt;
    if (this.soundT < 0) { this.soundT = rand(15, 50); if (dPlayer < 80) g.audio.animal(this.kind, this.pos); }
  }
  dispose() { this.game.scene.remove(this.mesh); }
}

export class Wildlife {
  constructor(game) { this.game = game; this.list = []; this.spawnT = 0; }
  spawnNear(center, minD, maxD) {
    const g = this.game;
    for (let tries = 0; tries < 20; tries++) {
      const a = rand(0, Math.PI * 2), d = rand(minD, maxD);
      const x = center.x + Math.cos(a) * d, z = center.z + Math.sin(a) * d;
      if (Math.abs(x) > 730 || Math.abs(z) > 730) continue;
      if (!g.terrain.isNature(x, z)) continue;
      const h = g.terrain.heightAt(x, z);
      if (h < 2 || h > 170) continue;
      // türü yüksekliğe göre seç
      const high = h > 50, mid = h > 20;
      const r = Math.random();
      let kind;
      if (high) kind = r < 0.35 ? 'geyik' : r < 0.55 ? 'kurt' : r < 0.72 ? 'ayi' : r < 0.85 ? 'yabandomuzu' : 'tavsan';
      else if (mid) kind = r < 0.45 ? 'geyik' : r < 0.7 ? 'yabandomuzu' : r < 0.9 ? 'tavsan' : 'kurt';
      else kind = r < 0.4 ? 'tavsan' : r < 0.75 ? 'geyik' : 'yabandomuzu';
      if (g.env.season === 'kis' && kind === 'ayi') kind = 'kurt'; // ayılar kış uykusunda
      // sürü
      const n = kind === 'geyik' ? Math.floor(rand(1, 4)) : kind === 'kurt' ? Math.floor(rand(2, 4)) : 1;
      for (let i = 0; i < n && this.list.length < MAX_ANIMALS; i++) this.list.push(new Animal(g, kind, x + rand(-5, 5), z + rand(-5, 5)));
      return;
    }
  }
  init() {
    // başlangıçta haritaya dağıt
    for (let i = 0; i < 26; i++) this.spawnNear(new THREE.Vector3(rand(-600, 600), 0, rand(-650, 100)), 0, 150);
  }
  update(dt) {
    const g = this.game;
    const pp = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
    for (const a of this.list) {
      const d = a.pos.distanceTo(pp);
      if (d < 260 || a.state === 'attack') a.update(dt);
      a.mesh.visible = d < 400;
    }
    // uzak/çürüyen leşleri kaldır, yenilerini doğur
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      const d = a.pos.distanceTo(pp);
      if ((a.dead && (a.skinned || a.deadT > 300) && d > 30) || d > 650) { a.dispose(); this.list.splice(i, 1); }
    }
    this.spawnT -= dt;
    if (this.spawnT < 0 && this.list.length < MAX_ANIMALS) { this.spawnT = 4; this.spawnNear(pp, 140, 300); }
  }
  hearShot(pos) { for (const a of this.list) a.hear(pos, 140); }
  nearestCarcass(pos, r = 3) {
    let best = null, bd = r;
    for (const a of this.list) if (a.dead && !a.skinned) { const d = a.pos.distanceTo(pos); if (d < bd) { bd = d; best = a; } }
    return best;
  }
}
export { HALF, MAP, pick };
