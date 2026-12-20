// Çok oyunculu mod: aynı sunucuya bağlanan gerçek oyuncuları görürsün (konum, araç, isim), sohbet edersin,
// birbirinize ateş edebilirsiniz. Sunucu yoksa oyun tek oyunculu devam eder.
import * as THREE from 'three';
import { makeHuman } from './characters.js';
import { VEHICLE_TYPES } from './vehicles.js';

class Remote {
  constructor(game, id, name) {
    this.game = game; this.id = id; this.name = name;
    this.model = makeHuman({ shirt: 0x6a1b9a, longHair: Math.random() < 0.5 });
    this.mesh = this.model.group; game.scene.add(this.mesh);
    this.pos = new THREE.Vector3(); this.target = new THREE.Vector3(); this.yaw = 0; this.tyaw = 0;
    this.vehicleMesh = null; this.vtype = null; this.phase = 0; this.say = null; this.sayT = 0; this.hp = 100;
    // isim etiketi
    const c = document.createElement('canvas'); c.width = 256; c.height = 48; const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, 0, 256, 48); g.fillStyle = '#e1bee7'; g.font = 'bold 28px sans-serif'; g.textAlign = 'center'; g.fillText(name, 128, 34);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    sp.scale.set(2, 0.38, 1); sp.position.y = 2.3; this.mesh.add(sp);
  }
  setState(s) {
    this.target.set(s.x, s.y, s.z); this.tyaw = s.yaw; this.hp = s.hp;
    if (s.v !== this.vtype) {
      if (this.vehicleMesh) { this.game.scene.remove(this.vehicleMesh); this.vehicleMesh = null; }
      this.vtype = s.v;
      if (s.v && VEHICLE_TYPES[s.v]) {
        const T = VEHICLE_TYPES[s.v];
        const m = new THREE.Mesh(new THREE.BoxGeometry(T.wid, T.hgt, T.len), new THREE.MeshPhysicalMaterial({ color: s.vc || T.color, metalness: 0.6, roughness: 0.3, clearcoat: 1 }));
        m.castShadow = true; this.vehicleMesh = m; this.game.scene.add(m);
      }
    }
  }
  update(dt) {
    const k = Math.min(1, dt * 10);
    const before = this.pos.clone();
    this.pos.lerp(this.target, k);
    this.yaw += (((this.tyaw - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;
    const sp = before.distanceTo(this.pos) / Math.max(dt, 0.001);
    this.phase += sp * dt * 3;
    if (this.vehicleMesh) {
      this.mesh.visible = false;
      this.vehicleMesh.position.copy(this.pos); this.vehicleMesh.rotation.y = this.yaw;
    } else {
      this.mesh.visible = true;
      this.mesh.position.copy(this.pos); this.mesh.rotation.y = this.yaw;
      this.model.animate(this.phase, Math.min(sp, 7));
    }
    if (this.sayT > 0) { this.sayT -= dt; if (this.sayT <= 0) this.say = null; }
  }
  dispose() { this.game.scene.remove(this.mesh); if (this.vehicleMesh) this.game.scene.remove(this.vehicleMesh); }
}

export class Multiplayer {
  constructor(game) {
    this.game = game; this.ws = null; this.connected = false; this.remotes = new Map(); this.sendT = 0;
  }
  get count() { return this.remotes.size; }
  remoteList() { return [...this.remotes.values()]; }
  connect() {
    if (location.protocol === 'file:') return;
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    try { this.ws = new WebSocket(url); } catch (e) { return; }
    this.ws.onopen = () => { this.connected = true; this.ws.send(JSON.stringify({ t: 'hello', name: this.game.playerName })); this.game.ui.toast('Çok oyunculu sunucuya bağlanıldı!'); };
    this.ws.onclose = () => { if (this.connected) this.game.ui.toast('Sunucu bağlantısı koptu.'); this.connected = false; for (const r of this.remotes.values()) r.dispose(); this.remotes.clear(); };
    this.ws.onerror = () => {};
    this.ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.t === 'state') {
        let r = this.remotes.get(m.id);
        if (!r) { r = new Remote(this.game, m.id, m.name || 'Oyuncu'); this.remotes.set(m.id, r); r.pos.set(m.x, m.y, m.z); }
        r.setState(m);
      } else if (m.t === 'leave') {
        const r = this.remotes.get(m.id); if (r) { r.dispose(); this.remotes.delete(m.id); this.game.ui.toast(`${r.name} oyundan ayrıldı.`); }
      } else if (m.t === 'join') this.game.ui.toast(`${m.name} oyuna katıldı!`);
      else if (m.t === 'chat') { this.game.ui.chatLine(m.name, m.text); const r = this.remotes.get(m.id); if (r) { r.say = m.text; r.sayT = 5; } }
      else if (m.t === 'hit' && m.target === this.myId) { this.game.player.hurt(m.dmg, 'mermi'); this.game.ui.toast(`${m.name} seni vurdu!`); }
      else if (m.t === 'shot') this.game.audio.gunshot(m.kind, { x: m.x, y: m.y, z: m.z });
      else if (m.t === 'welcome') { this.myId = m.id; }
    };
  }
  sendChat(text) {
    this.game.ui.chatLine(this.game.playerName, text);
    if (this.connected) this.ws.send(JSON.stringify({ t: 'chat', text: text.slice(0, 200) }));
    else this.game.ui.toast('Sohbet için çok oyunculu sunucuya bağlı olmalısın (npm start).');
  }
  sendHit(id, dmg) { if (this.connected) this.ws.send(JSON.stringify({ t: 'hit', target: id, dmg })); }
  sendShot(pos, kind) { if (this.connected) this.ws.send(JSON.stringify({ t: 'shot', x: pos.x, y: pos.y, z: pos.z, kind })); }
  update(dt) {
    for (const r of this.remotes.values()) r.update(dt);
    if (!this.connected) return;
    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 0.1;
      const p = this.game.player, v = p.vehicle;
      const pos = v ? v.pos : p.pos;
      this.ws.send(JSON.stringify({ t: 'state', x: +pos.x.toFixed(2), y: +(v ? pos.y - v.T.clearance + v.T.hgt * 0.5 : pos.y).toFixed(2), z: +pos.z.toFixed(2), yaw: +(v ? v.yaw : p.yaw).toFixed(3), v: v ? v.type : null, vc: v ? v.baseColor.getHex() : null, hp: Math.round(p.health) }));
    }
  }
}
