// Şehir hayatı: yayalar (kaldırımlarda yürür, birbiriyle Türkçe sohbet eder, bankta oturur, kafeye gider),
// dükkân çalışanları, serseriler (geceleri saldırabilir), polis (aranma seviyesi, sirenli araçlar,
// tutuklama, ateş açma) ve trafik.
import * as THREE from 'three';
import { makeHuman } from './characters.js';
import { Vehicle } from './vehicles.js';
import { CITY, CITY_ROADS_X, CITY_ROADS_Z } from './world/terrain.js';
import { CONVERSATIONS, REACTIONS, ROLE_LINES, npcName } from './dialogue.js';
import { rand, pick, angleDiff, clamp } from './util.js';

const H = CITY.h;
let NPC_ID = 1;

export class NPC {
  constructor(game, opts) {
    this.game = game;
    this.id = NPC_ID++;
    this.role = opts.role || 'yaya';
    this.police = this.role === 'polis_memur';
    const female = opts.female ?? (this.police ? Math.random() < 0.25 : Math.random() < 0.5);
    this.model = makeHuman({ female, police: this.police, shirt: this.role === 'serseri' ? 0x111111 : undefined });
    this.mesh = this.model.group;
    game.scene.add(this.mesh);
    this.name = opts.name || npcName(female);
    this.pos = new THREE.Vector3(opts.x, opts.y ?? H, opts.z);
    this.yaw = opts.yaw ?? rand(0, 6.28);
    this.hp = this.police ? 120 : 100;
    this.dead = false;
    this.state = opts.state || 'walk';
    this.speed = 0; this.phase = rand(0, 6);
    this.node = opts.node ?? null; this.target = null;
    this.armed = this.police || this.role === 'serseri' || Math.random() < 0.12;
    this.brave = this.armed || Math.random() < 0.25;
    this.say = null; this.sayT = 0;
    this.convo = null;
    this.stateT = rand(3, 10);
    this.attackT = 0;
    this.home = opts.home || null;   // çalışanlar için sabit nokta
    this.radius = 0.35;
    this.money = Math.floor(rand(20, 400));
    this.angry = 0;
    if (this.armed) this.model.parts.gun.visible = this.police || this.role === 'serseri';
  }
  speak(text, dur = 3.5) { this.say = text; this.sayT = dur; }

  hit(dmg, attacker = 'player') {
    if (this.dead) return;
    this.hp -= dmg;
    const g = this.game;
    g.particles.blood(this.pos.x, this.pos.y + 1.2, this.pos.z);
    g.audio.scream(this.pos);
    if (this.hp <= 0) { this.die(); return; }
    this.speak(pick(REACTIONS.hurt), 2);
    if (attacker === 'player') {
      if (this.brave) { this.state = 'fight'; this.stateT = 40; this.speak(pick(REACTIONS.fight)); this.model.parts.gun.visible = this.armed; }
      else { this.state = 'flee'; this.stateT = 15; }
    }
  }
  die() {
    this.dead = true; this.state = 'dead'; this.hp = 0; this.say = null;
    this.model.die();
    this.mesh.position.y = this.pos.y + 0.15;
    this.deadT = 0;
  }

  update(dt) {
    const g = this.game;
    if (this.sayT > 0) { this.sayT -= dt; if (this.sayT <= 0) this.say = null; }
    if (this.dead) { this.deadT += dt; return; }
    const p = g.player;
    const pp = p.vehicle ? p.vehicle.pos : p.pos;
    const dP = Math.hypot(pp.x - this.pos.x, pp.z - this.pos.z);
    this.stateT -= dt;
    let targetSpeed = 0, targetYaw = this.yaw, aiming = false;
    switch (this.state) {
      case 'walk': {
        targetSpeed = 1.35;
        if (!this.target) this._nextNode();
        if (this.target) {
          targetYaw = Math.atan2(-(this.target.x - this.pos.x), -(this.target.z - this.pos.z));
          if (Math.hypot(this.target.x - this.pos.x, this.target.z - this.pos.z) < 1.2) this._nextNode();
        }
        // başka bir yaya ile karşılaşınca sohbet
        if (this.stateT < 0) {
          this.stateT = rand(4, 9);
          const other = g.npcs.list.find((o) => o !== this && !o.dead && o.state === 'walk' && o.role === 'yaya' && Math.hypot(o.pos.x - this.pos.x, o.pos.z - this.pos.z) < 4);
          if (other && Math.random() < 0.5 && this.role === 'yaya') this._startConvo(other);
          else if (Math.random() < 0.08 && g.city.benches.length) { this.state = 'goBench'; this.bench = pick(g.city.benches); }
        }
        break;
      }
      case 'talk': {
        const o = this.convo.other;
        targetYaw = Math.atan2(-(o.pos.x - this.pos.x), -(o.pos.z - this.pos.z));
        this.model.talk(g.time + this.id);
        if (this.convo.leader) {
          this.convo.t -= dt;
          if (this.convo.t <= 0) {
            const lines = this.convo.lines;
            if (this.convo.i >= lines.length || o.dead || o.state !== 'talk') { this._endConvo(); o._endConvo(); break; }
            const speaker = this.convo.i % 2 === 0 ? this : o;
            speaker.speak(lines[this.convo.i], 3.2);
            this.convo.i++; this.convo.t = 3.4;
          }
        }
        break;
      }
      case 'goBench': {
        targetSpeed = 1.3;
        targetYaw = Math.atan2(-(this.bench.x - this.pos.x), -(this.bench.z - this.pos.z));
        if (Math.hypot(this.bench.x - this.pos.x, this.bench.z - this.pos.z) < 0.8) { this.state = 'sit'; this.stateT = rand(15, 40); this.yaw = this.bench.yaw; this.model.sit(); }
        break;
      }
      case 'sit':
        this.mesh.position.set(this.pos.x, this.pos.y - 0.4 + 0.4, this.pos.z);
        if (this.stateT < 0) { this.state = 'walk'; this.target = null; this.node = null; }
        if (dP < 3 && Math.random() < dt * 0.2) this.speak(pick(['Güzel gün değil mi?', 'Biraz dinleniyorum.', 'Kuşlara bak, ne hoş.']));
        this.mesh.rotation.set(0, this.yaw, 0);
        return;
      case 'staff': {
        targetYaw = this.home.yaw;
        if (Math.hypot(this.home.x - this.pos.x, this.home.z - this.pos.z) > 0.5) { targetSpeed = 1.2; targetYaw = Math.atan2(-(this.home.x - this.pos.x), -(this.home.z - this.pos.z)); }
        if (dP < 4 && Math.random() < dt * 0.15) this.speak(pick(ROLE_LINES[this.role] || ['Merhaba.']));
        if (dP < 4) targetYaw = Math.atan2(-(pp.x - this.pos.x), -(pp.z - this.pos.z));
        break;
      }
      case 'chat':
        targetYaw = Math.atan2(-(pp.x - this.pos.x), -(pp.z - this.pos.z));
        this.model.talk(g.time);
        if (dP > 5) this.state = this.home ? 'staff' : 'walk';
        break;
      case 'flee': {
        targetSpeed = 5.5;
        targetYaw = Math.atan2(this.pos.x - pp.x, this.pos.z - pp.z);
        if (Math.random() < dt * 0.4) this.speak(pick(REACTIONS.flee), 2);
        if (this.stateT < 0 && dP > 40) { this.state = this.home ? 'staff' : 'walk'; this.target = null; this.node = null; }
        break;
      }
      case 'fight': case 'mug': {
        targetYaw = Math.atan2(-(pp.x - this.pos.x), -(pp.z - this.pos.z));
        const range = this.armed ? 18 : 1.6;
        if (dP > range * 0.8) targetSpeed = this.armed ? 3 : 4.5;
        this.attackT -= dt;
        if (dP < range && this.attackT <= 0 && !p.dead) {
          if (this.armed) {
            aiming = true;
            this.attackT = rand(0.8, 1.6);
            g.audio.gunshot('pistol', this.pos);
            const acc = clamp(0.55 - dP / 60 - (p.crouch ? 0.15 : 0) - (p.vehicle ? 0.2 : 0), 0.08, 0.6);
            if (Math.random() < acc) { if (p.vehicle) p.vehicle.damage(8); else p.hurt(rand(8, 16), 'mermi'); }
            else g.particles.dust(pp.x + rand(-1, 1), pp.y + rand(0, 1.5), pp.z + rand(-1, 1));
          } else {
            this.attackT = 1.1;
            if (!p.vehicle) { p.hurt(rand(6, 11), 'yumruk'); g.audio.impact(p.pos, true); }
            if (this.state === 'mug' && Math.random() < 0.3) {
              const stolen = Math.min(g.economy.money, Math.floor(rand(50, 300)));
              g.economy.money -= stolen; g.ui.toast(`${this.name} senden ${stolen} ₺ çaldı!`); this.state = 'flee'; this.stateT = 20;
            }
          }
          if (Math.random() < 0.3) this.speak(pick(this.police ? REACTIONS.police : REACTIONS.fight), 2);
        }
        if (this.armed) aiming = dP < range;
        if (this.stateT < 0 || dP > 120) { this.state = this.home ? 'staff' : 'walk'; this.target = null; this.node = null; this.model.parts.gun.visible = false; }
        break;
      }
      case 'police': {
        // polis memuru: aranma seviyesine göre tutuklar veya ateş eder
        const w = g.police.wanted;
        targetYaw = Math.atan2(-(pp.x - this.pos.x), -(pp.z - this.pos.z));
        if (w <= 0) { this.state = 'returnCar'; break; }
        if (w === 1 && !p.vehicle) {
          if (dP > 1.8) targetSpeed = 5;
          else g.police.arrestProgress(dt);
          if (Math.random() < dt * 0.3) this.speak(pick(['Dur! Polis!', 'Ellerini kaldır, tutuklusun!', 'Kıpırdama!']), 2);
        } else {
          const range = 30;
          if (dP > range * 0.6) targetSpeed = 5;
          this.attackT -= dt;
          aiming = dP < range;
          if (dP < range && this.attackT <= 0) {
            this.attackT = rand(0.7, 1.4) / (0.7 + w * 0.15);
            g.audio.gunshot('pistol', this.pos);
            const acc = clamp(0.3 + w * 0.06 - dP / 100 - (p.crouch ? 0.1 : 0) - (p.vehicle ? 0.15 : 0), 0.05, 0.65);
            if (Math.random() < acc) { if (p.vehicle) p.vehicle.damage(10); else p.hurt(rand(9, 17), 'mermi'); }
            if (Math.random() < 0.25) this.speak(pick(REACTIONS.police), 2);
          }
        }
        break;
      }
      case 'returnCar': {
        const car = this.car;
        if (!car || car.dead) { this.state = 'walk'; this.role = 'yaya'; break; }
        targetSpeed = 4;
        targetYaw = Math.atan2(-(car.pos.x - this.pos.x), -(car.pos.z - this.pos.z));
        if (Math.hypot(car.pos.x - this.pos.x, car.pos.z - this.pos.z) < 3) { this.remove = true; car.crew = Math.max(0, (car.crew || 1) - 1); }
        break;
      }
      case 'goTo': {
        targetSpeed = 1.4;
        const t = this.goal;
        targetYaw = Math.atan2(-(t.x - this.pos.x), -(t.z - this.pos.z));
        if (Math.hypot(t.x - this.pos.x, t.z - this.pos.z) < 1) { this.state = 'idle'; this.stateT = rand(8, 20); }
        break;
      }
      case 'idle':
        if (this.stateT < 0) { this.state = 'walk'; this.target = null; this.node = null; }
        break;
    }
    // hareket
    this.yaw += clamp(angleDiff(this.yaw, targetYaw), -dt * 5, dt * 5);
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 5);
    // önündeki araç/oyuncu: yayalar yolda bekler
    let nx = this.pos.x - Math.sin(this.yaw) * this.speed * dt, nz = this.pos.z - Math.cos(this.yaw) * this.speed * dt;
    const res = g.collision.resolve(nx, nz, this.radius, this.pos.y + 0.3, 1.5);
    if (res.hit && this.state === 'walk') { this.yaw += rand(-1, 1); }
    this.pos.x = res.x; this.pos.z = res.z;
    this.pos.y = g.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.5);
    // ezilme: hızlı araç çarpması
    for (const v of g.vehicles) {
      if (v.speed < 5) continue;
      const dx = this.pos.x - v.pos.x, dz = this.pos.z - v.pos.z;
      if (dx * dx + dz * dz > 9) continue;
      const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
      const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;
      if (Math.abs(lx) < v.T.wid / 2 + 0.3 && Math.abs(lz) < v.T.len / 2 + 0.3) {
        this.hit(v.speed * 6, v.occupied ? 'player' : 'car');
        g.audio.crash(this.pos, 0.5);
        if (v.occupied) g.police.crime('ezme', this.pos, this.dead ? 2 : 1);
        this.pos.x += v.vel.x * 0.15; this.pos.z += v.vel.z * 0.15;
      }
    }
    this.phase += this.speed * dt * 3;
    this.model.animate(this.phase, this.speed, aiming);
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.set(0, this.yaw, 0);
  }

  _nextNode() {
    const nodes = this.game.city.sidewalkNodes;
    if (this.node == null) {
      // en yakın düğüm
      let best = 0, bd = Infinity;
      nodes.forEach((n, i) => { const d = Math.hypot(n.x - this.pos.x, n.z - this.pos.z); if (d < bd) { bd = d; best = i; } });
      this.node = best;
    } else {
      const n = nodes[this.node];
      const opts = n.n.filter((k) => k !== this.prevNode);
      this.prevNode = this.node;
      this.node = pick(opts.length ? opts : n.n);
    }
    const t = nodes[this.node];
    this.target = { x: t.x + rand(-0.8, 0.8), z: t.z + rand(-0.8, 0.8) };
  }
  _startConvo(other) {
    const lines = pick(CONVERSATIONS);
    this.state = 'talk'; other.state = 'talk';
    this.convo = { other, lines, i: 0, t: 0.5, leader: true };
    other.convo = { other: this, lines, leader: false };
  }
  _endConvo() { if (this.state === 'talk') { this.state = 'walk'; this.convo = null; this.stateT = rand(6, 12); } }
  dispose() { this.game.scene.remove(this.mesh); }
}

// ------------------------------------------------------------------------
export class NPCManager {
  constructor(game) {
    this.game = game; this.list = [];
    this.maxPeds = 46;
    this.spawnT = 0;
    this.thugT = 30;
  }
  init() {
    const city = this.game.city;
    // dükkân çalışanları
    for (const s of city.npcSpots) {
      const n = new NPC(this.game, { x: s.x, z: s.z, role: s.role, name: s.name, state: 'staff', home: s, yaw: s.yaw, y: s.role === 'avci' ? city.cabin.y + 0.2 : H + 0.05 });
      n.staff = true; n.brave = s.role === 'silahci' || s.role === 'polis' || s.role === 'avci'; n.armed = n.brave;
      this.list.push(n);
    }
    for (let i = 0; i < this.maxPeds; i++) this.spawnPed(true);
    city.npcNear = (x, z) => this.list.some((n) => !n.dead && Math.abs(n.pos.x - x) < 2 && Math.abs(n.pos.z - z) < 2);
  }
  spawnPed(anywhere = false) {
    const nodes = this.game.city.sidewalkNodes;
    const p = this.game.player.pos;
    for (let k = 0; k < 10; k++) {
      const i = Math.floor(Math.random() * nodes.length);
      const nd = nodes[i];
      const d = Math.hypot(nd.x - p.x, nd.z - p.z);
      if (!anywhere && (d < 60 || d > 220)) continue;
      const n = new NPC(this.game, { x: nd.x + rand(-1, 1), z: nd.z + rand(-1, 1), node: i });
      this.list.push(n);
      return n;
    }
    return null;
  }
  spawnThug() {
    const p = this.game.player.pos;
    const a = rand(0, Math.PI * 2);
    const x = p.x + Math.cos(a) * 35, z = p.z + Math.sin(a) * 35;
    if (!this.game.city.inCity(x, z)) return;
    const n = new NPC(this.game, { x, z, role: 'serseri', female: false });
    n.name = 'Serseri ' + n.name.split(' ')[0];
    n.state = 'mug'; n.stateT = 60; n.armed = Math.random() < 0.4; n.brave = true;
    n.model.parts.gun.visible = n.armed;
    n.speak(pick(ROLE_LINES.serseri), 4);
    this.list.push(n);
    this.game.ui.toast('Bir serseri sana doğru geliyor! Dikkat!');
  }
  update(dt) {
    const g = this.game;
    const pp = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
    const inCity = g.city.inCity(pp.x, pp.z);
    for (const n of this.list) {
      const d = Math.hypot(n.pos.x - pp.x, n.pos.z - pp.z);
      if (d < 200 || n.state === 'police' || n.state === 'fight') n.update(dt);
      n.mesh.visible = d < 260;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const n = this.list[i];
      const d = Math.hypot(n.pos.x - pp.x, n.pos.z - pp.z);
      if (n.remove || (n.dead && n.deadT > 60 && d > 40) || (!n.staff && !n.police && d > 300 && inCity)) { n.dispose(); this.list.splice(i, 1); }
    }
    const peds = this.list.filter((n) => !n.staff && !n.police && n.role === 'yaya').length;
    this.spawnT -= dt;
    const night = g.env.time < 6 || g.env.time > 22;
    const want = night ? this.maxPeds * 0.4 : g.env.rainAmt > 0.5 ? this.maxPeds * 0.6 : this.maxPeds;
    if (this.spawnT < 0 && peds < want) { this.spawnT = 0.5; this.spawnPed(); }
    // geceleri serseriler
    this.thugT -= dt;
    if (this.thugT < 0) { this.thugT = rand(90, 200); if (night && inCity && !g.player.vehicle && Math.random() < 0.6) this.spawnThug(); }
  }
  // silah sesi: yakındakiler kaçar, cesurlar saldırabilir
  panic(pos, radius = 45) {
    let witnesses = 0;
    for (const n of this.list) {
      if (n.dead || n.police || n.state === 'police') continue;
      const d = n.pos.distanceTo(pos);
      if (d < radius) {
        witnesses++;
        if (n.staff) { if (Math.random() < 0.5) n.speak(pick(REACTIONS.flee), 2); continue; }
        if (n.state !== 'fight' && n.state !== 'mug') { n.state = 'flee'; n.stateT = rand(10, 20); n.convo = null; }
      }
    }
    return witnesses;
  }
  nearest(pos, r = 3, filter = () => true) {
    let best = null, bd = r;
    for (const n of this.list) { if (n.dead || !filter(n)) continue; const d = Math.hypot(n.pos.x - pos.x, n.pos.z - pos.z); if (d < bd) { bd = d; best = n; } }
    return best;
  }
}

// ------------------------------------------------------------------------
// Polis: aranma seviyesi (yıldız), suç bildirimi, devriye/kovalamaca araçları, tutuklama
export class Police {
  constructor(game) {
    this.game = game; this.wanted = 0; this.heat = 0; this.units = []; this.officers = [];
    this.lostT = 0; this.arrestT = 0; this.dispatchT = 0;
    this.patrols = [];
  }
  crime(type, pos, level = 1) {
    const g = this.game;
    // tanık var mı? (şehirde neredeyse her zaman, doğada sadece polis görürse)
    const inCity = g.city.inCity(pos.x, pos.z);
    const copNear = this.units.some((u) => u.pos.distanceTo(pos) < 80) || this.officers.some((o) => !o.dead && o.pos.distanceTo(pos) < 60);
    const witnesses = g.npcs.list.filter((n) => !n.dead && n.pos.distanceTo(pos) < 50).length;
    if (!inCity && !copNear && witnesses === 0) return;
    const before = this.wanted;
    this.wanted = Math.min(5, Math.max(this.wanted, 0) + level);
    this.lostT = 0;
    if (this.wanted > before) {
      g.ui.toast(`Aranıyorsun! ${'★'.repeat(this.wanted)}  (${({ saldiri: 'saldırı', cinayet: 'cinayet', ates: 'ateş açma', ezme: 'yaya ezme', hirsizlik: 'araç hırsızlığı', polis: 'polise saldırı' })[type] || type})`);
      if (this.wanted >= 1 && before === 0) g.audio.horn && 0;
    }
  }
  arrestProgress(dt) {
    this.arrestT += dt;
    if (this.arrestT > 2.5) {
      const g = this.game;
      const fine = 1500 * Math.max(1, this.wanted);
      g.economy.money = Math.max(0, g.economy.money - fine);
      this.clear();
      const ps = g.city.police;
      g.teleportPlayer(ps.x, ps.z + 2);
      g.ui.toast(`Tutuklandın! ${fine.toLocaleString('tr-TR')} ₺ ceza ödedin ve karakoldan serbest bırakıldın.`, 6);
      g.ui.dialog({ title: 'Tutuklandın', text: `Komiser Kemal: "Bu sefer cezayla kurtuldun. ${fine.toLocaleString('tr-TR')} ₺ ödedin. Bir daha görmeyelim seni burada!"`, options: [{ label: 'Tamam', action: () => true }] });
    }
  }
  clear() {
    this.wanted = 0; this.arrestT = 0;
    for (const o of this.officers) if (!o.dead) o.state = 'returnCar';
    for (const u of this.units) { u.sirenOn = false; u.ai.mode = 'leave'; }
  }
  update(dt) {
    const g = this.game;
    const p = g.player;
    const pp = p.vehicle ? p.vehicle.pos : p.pos;
    if (this.wanted > 0) {
      // görüş: yakın polis varsa aranma süresi sıfırlanır
      const seen = this.units.some((u) => !u.dead && u.pos.distanceTo(pp) < 90) || this.officers.some((o) => !o.dead && o.pos.distanceTo(pp) < 70);
      if (seen) this.lostT = 0; else this.lostT += dt;
      if (this.lostT > 25 + this.wanted * 6) { this.wanted--; this.lostT = 0; g.ui.toast(this.wanted > 0 ? `Aranma seviyesi düştü: ${'★'.repeat(this.wanted)}` : 'Polisi atlattın!'); if (this.wanted === 0) this.clear(); }
      // birim gönder
      this.dispatchT -= dt;
      const alive = this.units.filter((u) => !u.dead && u.ai.mode !== 'leave');
      if (this.dispatchT < 0 && alive.length < Math.min(5, this.wanted + (this.wanted > 2 ? 1 : 0))) { this.dispatchT = 6; this.spawnUnit(pp); }
    }
    if (this.arrestT > 0 && (this.wanted !== 1 || !this.officers.some((o) => !o.dead && o.pos.distanceTo(pp) < 2.2))) this.arrestT = Math.max(0, this.arrestT - dt * 2);
    // araçları yönet
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      const d = u.pos.distanceTo(pp);
      if (u.ai.mode === 'chase' && !u.dead) {
        u.sirenOn = true;
        u.ai.chaseT = (u.ai.chaseT || 0) + dt;
        const onFoot = !p.vehicle;
        if (onFoot && !u.ai.deployed && (d < 22 || (d < 70 && u.speed < 3 && u.ai.chaseT > 4))) {
          // memurlar iner
          u.ai.deployed = true; u.ai.mode = 'parked';
          for (let k = 0; k < 2; k++) {
            const o = new NPC(g, { x: u.pos.x + (k ? 2 : -2), z: u.pos.z + rand(-1, 1), role: 'polis_memur', state: 'police', y: u.pos.y - u.T.clearance });
            o.car = u; o.brave = true; o.armed = true; o.model.parts.gun.visible = true;
            g.npcs.list.push(o); this.officers.push(o);
            o.speak(pick(REACTIONS.police), 3);
          }
          u.crew = 2;
        } else {
          const tgt = p.vehicle ? { x: pp.x + p.vehicle.vel.x * 0.8, z: pp.z + p.vehicle.vel.z * 0.8 } : pp;
          const way = this.route(u, tgt);
          u.driveTo(way.x, way.z, d < 12 ? 4 : way.slow ? 14 : 30, dt);
        }
      } else if (u.ai.mode === 'parked') {
        u.throttleIn = 0; u.handbrake = true;
        if (p.vehicle && this.wanted > 0 && (u.crew || 0) === 0) { u.ai.mode = 'chase'; u.ai.deployed = false; }
        if ((u.crew || 0) === 0 && this.wanted === 0) u.ai.mode = 'leave';
        if (p.vehicle && this.wanted > 0 && d > 40) { u.ai.mode = 'chase'; u.ai.deployed = false; for (const o of this.officers) if (o.car === u && !o.dead) o.remove = true; u.crew = 0; }
      } else if (u.ai.mode === 'leave') {
        u.sirenOn = false;
        u.driveTo(u.pos.x - Math.sin(u.yaw) * 50, u.pos.z - Math.cos(u.yaw) * 50, 14, dt);
        if (d > 200) { u.dispose(); g.vehicles.splice(g.vehicles.indexOf(u), 1); this.units.splice(i, 1); continue; }
      }
      if (u.dead && d > 150) { u.dispose(); g.vehicles.splice(g.vehicles.indexOf(u), 1); this.units.splice(i, 1); }
    }
    this.officers = this.officers.filter((o) => !o.remove && !(o.dead && o.deadT > 60));
  }
  // Şehirde kavşak ızgarası üzerinden rota: binaların içinden geçmeye çalışmaz
  route(u, tgt) {
    const g = this.game;
    const inC = (x, z) => g.city.inCity(x, z);
    const d = Math.hypot(tgt.x - u.pos.x, tgt.z - u.pos.z);
    if (!inC(u.pos.x, u.pos.z) && !inC(tgt.x, tgt.z)) return tgt;
    const near = (x, z) => [CITY_ROADS_Z.reduce((bi, v, i) => (Math.abs(v - x) < Math.abs(CITY_ROADS_Z[bi] - x) ? i : bi), 0), CITY_ROADS_X.reduce((bj, v, j) => (Math.abs(v - z) < Math.abs(CITY_ROADS_X[bj] - z) ? j : bj), 0)];
    // aynı yol üzerindeyse ya da çok yakınsa doğrudan git
    const onRoad = (x, z) => CITY_ROADS_Z.some((rx) => Math.abs(x - rx) < 7) || CITY_ROADS_X.some((rz) => Math.abs(z - rz) < 7);
    const sameStreet = CITY_ROADS_Z.some((rx) => Math.abs(u.pos.x - rx) < 7 && Math.abs(tgt.x - rx) < 7) || CITY_ROADS_X.some((rz) => Math.abs(u.pos.z - rz) < 7 && Math.abs(tgt.z - rz) < 7);
    if (d < 25 || sameStreet) return tgt;
    const [ti, tj] = near(tgt.x, tgt.z);
    if (!u.ai.node) u.ai.node = near(u.pos.x, u.pos.z);
    let [ni, nj] = u.ai.node;
    const nx = CITY_ROADS_Z[ni], nz = CITY_ROADS_X[nj];
    if (Math.hypot(nx - u.pos.x, nz - u.pos.z) < 9 || !onRoad(u.pos.x, u.pos.z) && Math.hypot(nx - u.pos.x, nz - u.pos.z) > 120) {
      if (ni === ti && nj === tj) return tgt;
      // hedefe doğru bir adım (önce uzak eksen)
      if (Math.abs(ti - ni) >= Math.abs(tj - nj) && ti !== ni) ni += Math.sign(ti - ni); else if (tj !== nj) nj += Math.sign(tj - nj); else ni += Math.sign(ti - ni);
      u.ai.node = [ni, nj];
    }
    return { x: CITY_ROADS_Z[u.ai.node[0]], z: CITY_ROADS_X[u.ai.node[1]], slow: Math.hypot(CITY_ROADS_Z[u.ai.node[0]] - u.pos.x, CITY_ROADS_X[u.ai.node[1]] - u.pos.z) < 20 };
  }
  spawnUnit(pp) {
    const g = this.game;
    // oyuncudan 120-180 m uzakta yol üzerinde bir nokta
    let x, z;
    for (let k = 0; k < 20; k++) {
      const a = rand(0, Math.PI * 2), d = rand(110, 170);
      x = pp.x + Math.cos(a) * d; z = pp.z + Math.sin(a) * d;
      if (Math.abs(x) < 760 && Math.abs(z) < 760 && g.terrain.heightAt(x, z) > 1) break;
    }
    if (g.city.inCity(pp.x, pp.z)) {
      // en yakın şehir yoluna hizala
      x = CITY_ROADS_Z.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a)) + 3;
      z = CITY_ROADS_X.reduce((a, b) => (Math.abs(b - z) < Math.abs(a - z) ? b : a));
    }
    const yaw = Math.atan2(-(pp.x - x), -(pp.z - z));
    const u = new Vehicle(g, 'police', x, z, yaw, { ai: { mode: 'chase' } });
    u.siren = g.audio.createSiren();
    u.engine = g.audio.createEngine('police');
    u.sirenOn = true;
    g.vehicles.push(u); this.units.push(u);
  }
}

// ------------------------------------------------------------------------
// Trafik: şehir yollarında sağdan akan araçlar
export class Traffic {
  constructor(game) { this.game = game; this.cars = []; this.max = 14; }
  nodePos(i, j) { return { x: CITY_ROADS_Z[i], z: CITY_ROADS_X[j] }; }
  init() { for (let k = 0; k < this.max; k++) this.spawn(true); }
  spawn(anywhere) {
    const g = this.game;
    const pp = g.player.pos;
    for (let t = 0; t < 10; t++) {
      const i = Math.floor(rand(0, CITY_ROADS_Z.length)), j = Math.floor(rand(0, CITY_ROADS_X.length));
      const nb = this.neighbors(i, j); const [ni, nj] = pick(nb);
      const a = this.nodePos(i, j), b = this.nodePos(ni, nj);
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      const d = Math.hypot(mx - pp.x, mz - pp.z);
      if (!anywhere && (d < 70 || d > 250)) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const off = this._rightOff(dx, dz);
      const yaw = Math.atan2(-dx, -dz);
      const type = pick(['sedan', 'sedan', 'taxi', 'pickup', 'offroad', 'sedan', 'sports']);
      const colors = [0x9e9e9e, 0x1565c0, 0x2e7d32, 0x212121, 0xffffff, 0x6d4c41, 0xb71c1c, 0x546e7a];
      const v = new Vehicle(g, type, mx + off.x, mz + off.z, yaw, { ai: { mode: 'traffic', from: [i, j], to: [ni, nj] }, color: type === 'taxi' ? undefined : pick(colors) });
      v.engine = g.audio.createEngine(type);
      g.vehicles.push(v); this.cars.push(v);
      return v;
    }
  }
  _rightOff(dx, dz) { const L = Math.hypot(dx, dz) || 1; return { x: -dz / L * 3, z: dx / L * 3 }; } // gidiş yönünün sağ şeridi
  neighbors(i, j) {
    const out = [];
    if (i > 0) out.push([i - 1, j]); if (i < CITY_ROADS_Z.length - 1) out.push([i + 1, j]);
    if (j > 0) out.push([i, j - 1]); if (j < CITY_ROADS_X.length - 1) out.push([i, j + 1]);
    return out;
  }
  update(dt) {
    const g = this.game;
    const pp = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
    for (let k = this.cars.length - 1; k >= 0; k--) {
      const v = this.cars[k];
      if (!v.ai || v.ai.mode !== 'traffic') { this.cars.splice(k, 1); continue; }
      const d = v.pos.distanceTo(pp);
      if (d > 320 || v.dead && d > 100) {
        if (!v.owner && !v.occupied) { v.dispose(); g.vehicles.splice(g.vehicles.indexOf(v), 1); }
        this.cars.splice(k, 1); continue;
      }
      if (v.ai.panic) { v.driveTo(v.pos.x - Math.sin(v.yaw) * 60, v.pos.z - Math.cos(v.yaw) * 60, 25, dt); continue; }
      const a = this.nodePos(...v.ai.from), b = this.nodePos(...v.ai.to);
      const dx = b.x - a.x, dz = b.z - a.z;
      const off = this._rightOff(dx, dz);
      const tx = b.x + off.x, tz = b.z + off.z;
      const dist = Math.hypot(tx - v.pos.x, tz - v.pos.z);
      // önünde engel var mı?
      let blocked = false;
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      const check = (px, pz) => { const rx = px - v.pos.x, rz = pz - v.pos.z; const fwd = rx * fx + rz * fz; const lat = Math.abs(rx * -fz + rz * fx); return fwd > 0 && fwd < 9 + v.speed * 0.6 && lat < 2.2; };
      if (check(g.player.pos.x, g.player.pos.z) && !g.player.vehicle) blocked = true;
      for (const o of g.vehicles) if (o !== v && check(o.pos.x, o.pos.z)) { blocked = true; break; }
      if (!blocked) for (const n of g.npcs.list) if (!n.dead && check(n.pos.x, n.pos.z)) { blocked = true; break; }
      const sp = blocked ? 0 : dist < 14 ? 6 : 11;
      v.driveTo(tx, tz, sp, dt);
      if (blocked) { v.throttleIn = v.speed > 0.5 ? -1 : 0; v.blockT = (v.blockT || 0) + dt; if (v.blockT > 4 && check(g.player.pos.x, g.player.pos.z)) { g.audio.horn(v.pos); v.blockT = 0; } }
      else v.blockT = 0;
      if (dist < 4) {
        const nb = this.neighbors(...v.ai.to).filter(([i, j]) => !(i === v.ai.from[0] && j === v.ai.from[1]));
        v.ai.from = v.ai.to; v.ai.to = pick(nb.length ? nb : this.neighbors(...v.ai.to));
      }
    }
    if (this.cars.length < this.max && g.city.inCity(pp.x, pp.z) && Math.random() < dt) this.spawn(false);
  }
  panic(pos) { for (const v of this.cars) if (v.pos.distanceTo(pos) < 50) v.ai.panic = true; }
}
