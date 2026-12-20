// Birinci şahıs oyuncu: yürüme, koşma, çömelme, zıplama, yüzme, düşme hasarı, ayak sesleri,
// sağlık, açlık, susuzluk, dayanıklılık, kanama, bacak yaralanması, ağrı kesici etkisi.
import * as THREE from 'three';
import { WATER_LEVEL, SURF } from './world/terrain.js';
import { clamp, lerp } from './util.js';

const G = 22;

export class Player {
  constructor(game) {
    this.game = game;
    this.pos = new THREE.Vector3(150, 9, 220);
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.onGround = false; this.crouch = false; this.swimming = false;
    this.eye = 1.65;
    this.health = 100; this.hunger = 100; this.thirst = 100; this.stamina = 100;
    this.bleeding = 0;     // saniyede kaybedilen can
    this.legInjury = 0;    // 0..1 topallama
    this.painkiller = 0;   // saniye
    this.bobT = 0; this.bobAmt = 0;
    this.stepT = 0; this.moving = false;
    this.dead = false;
    this.vehicle = null;
    this.radius = 0.35;
    this.lastHurt = 0;
    this.fallStartY = null;
  }

  get eyePos() { return new THREE.Vector3(this.pos.x, this.pos.y + this.eye, this.pos.z); }

  hurt(n, cause = '') {
    if (this.dead || this.game.godMode) return;
    const armor = this.game.economy.inv.armor || 0;
    const real = n * (1 - armor * 0.5);
    this.health -= real;
    this.lastHurt = 0;
    this.game.ui.hurtFlash(real);
    this.game.audio.hurt();
    if (cause === 'mermi' || cause === 'hayvan' || cause === 'bicak') this.bleeding = Math.min(3, this.bleeding + real * 0.03);
    if (cause === 'dusme' && real > 15) this.legInjury = Math.min(1, this.legInjury + real / 50);
    if (this.health <= 0) { this.health = 0; this.game.onPlayerDeath(cause); }
  }

  update(dt, input) {
    if (this.carHitT > 0) this.carHitT -= dt;
    const g = this.game;
    if (this.dead) return;
    // istatistikler
    const exertion = this.moving ? (input.run ? 2.2 : 1) : 0.5;
    this.hunger = Math.max(0, this.hunger - dt * 0.028 * exertion);
    this.thirst = Math.max(0, this.thirst - dt * 0.04 * exertion * (g.env.season === 'yaz' ? 1.4 : 1));
    if (this.hunger <= 0 || this.thirst <= 0) this.hurt(dt * 0.8, 'aclik');
    if (this.bleeding > 0) { this.health -= this.bleeding * dt; this.bleeding = Math.max(0, this.bleeding - dt * 0.01); if (Math.random() < dt * 2) g.particles.blood(this.pos.x, this.pos.y + 0.8, this.pos.z); if (this.health <= 0) { this.health = 0; g.onPlayerDeath('kanama'); return; } }
    this.lastHurt += dt;
    if (this.lastHurt > 8 && this.bleeding <= 0 && this.hunger > 40 && this.thirst > 40) this.health = Math.min(100, this.health + dt * 0.6);
    if (this.painkiller > 0) this.painkiller -= dt;
    this.legInjury = Math.max(0, this.legInjury - dt * 0.002);
    // soğuk: kışın dışarıda dağlarda
    if (g.env.season === 'kis' && this.pos.y > 100 && !g.indoor && !this.vehicle) this.stamina = Math.max(0, this.stamina - dt * 1.5);

    if (this.vehicle) return;

    // bakış
    this.pitch = clamp(this.pitch, -1.5, 1.5);
    // hareket
    const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const r = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3();
    if (input.fwd) wish.add(f); if (input.back) wish.sub(f);
    if (input.right) wish.add(r); if (input.left) wish.sub(r);
    if (wish.lengthSq() > 0) wish.normalize();
    this.crouch = input.crouch && !this.swimming;
    const limp = this.painkiller > 0 ? this.legInjury * 0.3 : this.legInjury;
    const canRun = input.run && this.stamina > 5 && !this.crouch && limp < 0.6 && input.fwd;
    let speed = this.crouch ? 2 : canRun ? 7.2 : 4.2;
    speed *= 1 - limp * 0.5;
    const surf = g.terrain.surfaceAt(this.pos.x, this.pos.z);
    if (surf === SURF.MUD && !g.indoor) speed *= 0.75;
    if (surf === SURF.SNOW && !g.indoor) speed *= 0.8;
    if (this.swimming) speed = canRun ? 3.2 : 2.2;
    if (g.weapons.aim > 0.5) speed *= 0.55;
    this.moving = wish.lengthSq() > 0;
    if (canRun && this.moving) this.stamina = Math.max(0, this.stamina - dt * 14);
    else this.stamina = Math.min(100, this.stamina + dt * (this.hunger > 20 ? 9 : 3));
    if (this.swimming && this.moving) this.stamina = Math.max(0, this.stamina - dt * 4);

    const accel = this.onGround || this.swimming ? 12 : 2;
    this.vel.x = lerp(this.vel.x, wish.x * speed, Math.min(1, accel * dt));
    this.vel.z = lerp(this.vel.z, wish.z * speed, Math.min(1, accel * dt));

    const groundY = g.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.5);
    const waterDepth = WATER_LEVEL - groundY;
    this.swimming = waterDepth > 1.35 && this.pos.y < WATER_LEVEL - 0.9 + 0.3 && !g.onDock(this.pos.x, this.pos.z);
    if (this.swimming) {
      // su yüzeyinde yüz
      const targetY = WATER_LEVEL - 1.35;
      this.vel.y = lerp(this.vel.y, (targetY - this.pos.y) * 3 + (input.jump ? 2 : 0), Math.min(1, dt * 4));
      if (this.stamina <= 0) this.hurt(dt * 6, 'bogulma');
      this.onGround = false;
      if (!this.wasSwimming) g.audio.splash();
    } else {
      this.vel.y -= G * dt;
      if (input.jumpPressed && this.onGround && this.stamina > 8) { this.vel.y = 7.5 * (1 - limp * 0.4); this.onGround = false; this.stamina -= 8; }
    }
    this.wasSwimming = this.swimming;
    // eğim: çok dik yamaçta kayar
    if (this.onGround && !this.swimming && !g.indoor) {
      const n = g.terrain.normalAt(this.pos.x, this.pos.z);
      if (n.y < 0.62) { this.vel.x += n.x * 18 * dt; this.vel.z += n.z * 18 * dt; }
    }
    // hareket ve çarpışma
    let nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    const res = g.collision.resolve(nx, nz, this.radius, this.pos.y + 0.3, this.crouch ? 1.0 : 1.5);
    nx = res.x; nz = res.z;
    // araçlarla çarpışma
    for (const v of g.vehicles) {
      const dx = nx - v.pos.x, dz = nz - v.pos.z, d = Math.hypot(dx, dz), m = v.T.wid * 0.5 + this.radius + 0.3;
      if (d < v.T.len * 0.55 + this.radius && d > 0.01) {
        // aracın yerel koordinatında kutu testi
        const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
        const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;
        const hx = v.T.wid / 2 + this.radius, hz = v.T.len / 2 + this.radius;
        if (Math.abs(lx) < hx && Math.abs(lz) < hz && this.pos.y < v.pos.y + v.T.hgt) {
          const px = hx - Math.abs(lx), pz = hz - Math.abs(lz);
          let ox = 0, oz = 0;
          if (px < pz) ox = Math.sign(lx) * px; else oz = Math.sign(lz) * pz;
          nx += ox * cy + oz * sy; nz += -ox * sy + oz * cy;
          // hızlı araç çarparsa hasar
          if (v.speed > 6 && v !== this.vehicle && !(this.carHitT > 0)) { this.carHitT = 1.2; this.hurt(Math.min(70, (v.speed - 4) * 2.2), 'arac'); if (v.ai) { v.vel.x *= 0.4; v.vel.z *= 0.4; } this.vel.x += v.vel.x * 0.6; this.vel.y = 4; this.vel.z += v.vel.z * 0.6; }
        }
        void m;
      }
    }
    this.pos.x = clamp(nx, -785, 785); this.pos.z = clamp(nz, -785, 785);
    this.pos.y += this.vel.y * dt;
    const gy = g.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.5);
    if (this.pos.y <= gy) {
      if (!this.onGround && !this.swimming) {
        const impact = -this.vel.y;
        if (impact > 13) this.hurt((impact - 13) * 6, 'dusme');
        if (impact > 4) g.audio.step(g.terrain.surfaceAt(this.pos.x, this.pos.z), true);
      }
      this.pos.y = gy; this.vel.y = Math.max(0, this.vel.y); this.onGround = true;
    } else if (this.pos.y - gy > 0.3) {
      // basamak/küçük inişlerde yere yapış
      if (this.onGround && this.pos.y - gy < 0.6 && this.vel.y <= 0) this.pos.y = gy;
      else this.onGround = false;
    }
    // yürüme sallantısı ve ayak sesleri
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.bobAmt = lerp(this.bobAmt, this.onGround ? Math.min(hs / 4, 1.6) : 0, Math.min(1, dt * 8));
    this.bobT += dt * hs * 1.8;
    this.stepT -= dt * hs;
    if (this.stepT <= 0 && this.onGround && hs > 0.5) {
      this.stepT = 2.1;
      const s = g.indoor ? 7 : g.terrain.surfaceAt(this.pos.x, this.pos.z);
      g.audio.step(s, canRun);
      if (!g.indoor && (s === SURF.MUD || s === SURF.SNOW || s === SURF.SAND)) g.particles.dust(this.pos.x, this.pos.y + 0.05, this.pos.z, s === SURF.MUD ? [0.3, 0.2, 0.1] : s === SURF.SNOW ? [0.95, 0.95, 1] : [0.8, 0.72, 0.5]);
    }
    if (this.swimming && Math.random() < dt * 3 && this.moving) g.audio.splash();
    this.eye = lerp(this.eye, this.crouch ? 1.05 : this.swimming ? 1.55 : 1.65, Math.min(1, dt * 10));
  }

  applyCamera(cam) {
    const limpBob = this.legInjury > 0.3 && this.moving ? Math.sin(this.bobT * 0.5) * 0.05 * this.legInjury : 0;
    cam.position.set(this.pos.x, this.pos.y + this.eye + Math.sin(this.bobT * 2) * 0.04 * this.bobAmt + limpBob, this.pos.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.set(this.pitch, this.yaw, Math.sin(this.bobT) * 0.006 * this.bobAmt);
  }
}
