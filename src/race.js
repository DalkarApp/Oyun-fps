// Yarış: pistte 3 turluk yarış, kontrol noktaları, geri sayım, yapay zekâ rakipler, sıralama ve ödül.
import * as THREE from 'three';
import { Vehicle } from './vehicles.js';
import { TRACK } from './world/terrain.js';
import { fmtMoney, clamp } from './util.js';

export class Race {
  constructor(game) {
    this.game = game; this.active = false; this.laps = 3;
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffeb3b, transparent: true, opacity: 0.6 });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(7, 0.35, 8, 32), ringMat);
    this.ring.visible = false;
    game.scene.add(this.ring);
  }
  get cps() { return this.game.city.checkpoints; }
  start() {
    const g = this.game, v = g.player.vehicle;
    if (this.active) return;
    if (!v) { g.ui.toast('Yarışa katılmak için bir araçla gelmelisin!'); return; }
    if (!g.economy.pay(500, 'Yarış giriş ücreti')) return;
    const cps = this.cps;
    // başlangıç dizilişi: ilk kontrol noktasının biraz gerisi
    const a0 = -0.12;
    const place = (i, lane) => {
      const a = a0 - i * 0.05;
      const r = 1 + lane * 5 / Math.min(TRACK.rx, TRACK.rz);
      return { x: TRACK.cx + Math.cos(a) * TRACK.rx * r, z: TRACK.cz + Math.sin(a) * TRACK.rz * r, yaw: Math.atan2(Math.sin(a) * TRACK.rx, -Math.cos(a) * TRACK.rz) };
    };
    const p0 = place(0, -0.8);
    v.pos.set(p0.x, TRACK.h + v.T.clearance, p0.z); v.yaw = this._tangentYaw(a0); v.vel.set(0, 0, 0);
    this.rivals = [];
    const names = ['Hızlı Kemal', 'Drift Selin', 'Turbo Ahmet'];
    for (let i = 0; i < 3; i++) {
      const p = place(i + 1, i % 2 ? -0.8 : 0.8);
      const r = new Vehicle(g, i === 0 ? 'race' : 'sports', p.x, p.z, this._tangentYaw(a0 - (i + 1) * 0.05), { ai: { mode: 'race' }, color: [0x1565c0, 0x6a1b9a, 0x00838f][i] });
      r.raceName = names[i]; r.lane = [-3, 3, 0][i]; r.cp = 0; r.lap = 0; r.skill = 0.82 + i * 0.05 + Math.random() * 0.05;
      r.engine = g.audio.createEngine('race');
      g.vehicles.push(r); this.rivals.push(r);
    }
    this.player = { cp: 0, lap: 0 };
    this.countdown = 3.5; this.t = 0; this.lapStart = 0; this.active = true; this.finished = [];
    g.ui.toast('Yarış başlıyor! 3 tur. Sarı halkalardan geç.', 4);
  }
  _tangentYaw(a) {
    const dx = -Math.sin(a) * TRACK.rx, dz = Math.cos(a) * TRACK.rz; // açı artan yönde teğet
    return Math.atan2(-dx, -dz);
  }
  _radius(a) {
    const rx = TRACK.rx, rz = TRACK.rz, s = Math.sin(a), c = Math.cos(a);
    return Math.pow(rx * rx * s * s + rz * rz * c * c, 1.5) / (rx * rz);
  }
  progress(o) { return o.lap * this.cps.length + o.cp; }
  update(dt) {
    if (!this.active) return;
    const g = this.game, cps = this.cps;
    if (this.countdown > 0) {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before) { g.audio.click(after > 0 ? 600 : 1200, 0.2, 0.3); }
      // araçları tut
      for (const r of this.rivals) { r.throttleIn = 0; r.handbrake = true; }
      if (g.player.vehicle) { g.player.vehicle.vel.multiplyScalar(0); }
      return;
    }
    this.t += dt;
    const v = g.player.vehicle;
    if (!v) { this.abort('Araçtan indin, yarış iptal.'); return; }
    // oyuncu kontrol noktası
    const next = cps[this.player.cp % cps.length];
    this.ring.visible = true;
    this.ring.position.set(next.x, TRACK.h + 4, next.z);
    this.ring.rotation.y = this._tangentYaw(next.a);
    if (Math.hypot(v.pos.x - next.x, v.pos.z - next.z) < 11) {
      this.player.cp++; g.audio.click(1500, 0.06, 0.2);
      if (this.player.cp >= cps.length) {
        this.player.cp = 0; this.player.lap++;
        const lapT = this.t - this.lapStart; this.lapStart = this.t;
        if (!g.stats.bestLap || lapT < g.stats.bestLap) { g.stats.bestLap = lapT; g.ui.toast(`Yeni tur rekoru: ${lapT.toFixed(2)} sn!`); }
        if (this.player.lap >= this.laps) { this.finish('player'); }
      }
    }
    // rakipler
    for (const r of this.rivals) {
      if (r.finishedRace) { r.driveTo(r.pos.x - Math.sin(r.yaw) * 20, r.pos.z - Math.cos(r.yaw) * 20, 5, dt); continue; }
      const c = cps[r.cp % cps.length];
      // pist dışına çıkan, hurdaya dönen veya sıkışan rakip son kontrol noktasına geri konur
      r.slowT = r.speed < 2 ? (r.slowT || 0) + dt : 0;
      if (r.dead || r.slowT > 5) {
        const pc = cps[(r.cp + cps.length - 1) % cps.length];
        r.dead = false; r.hp = Math.max(r.hp, r.T.hp * 0.5); r.slowT = 0; r.recoverT = 0;
        r.pos.set(pc.x, TRACK.h + r.T.clearance + 0.3, pc.z); r.vel.set(0, 0, 0); r.yaw = this._tangentYaw(pc.a);
      }
      // hedef: pist orta çizgisinde aracın biraz önündeki nokta (kirişten kestirip iç bariyere çarpmasın)
      const ar = Math.atan2((r.pos.z - TRACK.cz) / TRACK.rz, (r.pos.x - TRACK.cx) / TRACK.rx);
      const look = clamp(12 + r.speed * 0.6, 12, 40) / Math.hypot(TRACK.rx * Math.sin(ar), TRACK.rz * Math.cos(ar));
      const tp = g.city._trackPt(ar + look, r.lane || 0);
      const tx = tp.x, tz = tp.z;
      // virajda güvenli hız: önümüzdeki bölümün eğrilik yarıçapı ve tutuşa göre
      const R = Math.min(this._radius(ar + look), this._radius(ar + look * 2.5));
      const vCorner = Math.sqrt(r.T.grip * 9.8 * R) * 0.95;
      r.driveTo(tx, tz, Math.min(r.T.maxSpeed * r.skill * 0.8, vCorner * r.skill), dt);
      if (Math.hypot(r.pos.x - c.x, r.pos.z - c.z) < 14) { r.cp++; if (r.cp >= cps.length) { r.cp = 0; r.lap++; if (r.lap >= this.laps) { r.finishedRace = true; this.finish(r); } } }
    }
  }
  position() {
    const all = [{ p: this.progress(this.player), me: true }, ...this.rivals.map((r) => ({ p: this.progress(r) }))];
    all.sort((a, b) => b.p - a.p);
    return all.findIndex((x) => x.me) + 1;
  }
  finish(who) {
    const g = this.game;
    this.finished.push(who);
    if (who === 'player') {
      const place = this.finished.length;
      const prize = [5000, 2000, 800, 0][place - 1];
      g.ui.toast(`Yarış bitti! ${place}. oldun. Süre: ${this.t.toFixed(1)} sn`, 6);
      if (prize) g.economy.earn(prize, `yarış ödülü (${place}.)`);
      this.end();
    }
  }
  abort(msg) { this.game.ui.toast(msg); this.end(); }
  end() {
    const g = this.game;
    this.active = false; this.ring.visible = false;
    setTimeout(() => {
      for (const r of this.rivals || []) { r.dispose(); const i = g.vehicles.indexOf(r); if (i >= 0) g.vehicles.splice(i, 1); }
      this.rivals = [];
    }, 4000);
  }
  hudText() {
    if (this.countdown > 0) return `<div style="font-size:64px">${Math.ceil(this.countdown) || 'BAŞLA!'}</div>`;
    return `🏁 Tur ${Math.min(this.player.lap + 1, this.laps)}/${this.laps} · Sıra ${this.position()}/4 · ${this.t.toFixed(1)} sn<br><small>Ödüller: 1. ${fmtMoney(5000)} · 2. ${fmtMoney(2000)} · 3. ${fmtMoney(800)}</small>`;
  }
}
