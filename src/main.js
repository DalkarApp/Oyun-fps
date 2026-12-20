// Ana oyun: tüm sistemleri kurar, girişleri işler, oyun döngüsünü çalıştırır.
import * as THREE from 'three';
import { Terrain, WATER_LEVEL, CITY, SURF } from './world/terrain.js';
import { Environment, SHARED } from './world/environment.js';
import { CollisionWorld } from './world/collision.js';
import { buildGrass, buildTrees, FallingLeaves, mergeGeos } from './world/vegetation.js';
import { buildWater } from './world/water.js';
import { City } from './world/city.js';
import { Audio } from './audio.js';
import { Particles } from './particles.js';
import { Player } from './player.js';
import { WeaponSystem, WEAPONS } from './weapons.js';
import { Vehicle, VEHICLE_TYPES } from './vehicles.js';
import { Wildlife } from './animals.js';
import { NPCManager, Police, Traffic, NPC } from './npcs.js';
import { Economy, BUILD_TYPES } from './economy.js';
import { UI } from './ui.js';
import { Race } from './race.js';
import { Multiplayer } from './multiplayer.js';
import { greeting, SMALLTALK, WEATHER_TALK, REACTIONS } from './dialogue.js';
import { clamp, lerp, rand, pick, fmtMoney } from './util.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// localStorage bazı gömülü sayfalarda kapalı olabilir: hata vermeden çalış
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* yok say */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* yok say */ } },
};

const $ = (id) => document.getElementById(id);

class Game {
  constructor() {
    this.setStage('Grafik motoru başlatılıyor…');
    const canvas = $('game');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.baseFov = 75;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, innerWidth / innerHeight, 0.08, 5000);
    this.scene.add(this.camera);
    this.quality = +(store.get('quality') ?? 1);
    this.sens = +(store.get('sens') ?? 1.6);
    this.time = 0;
    this.vehicles = [];
    this.stats = { hunted: 0, huntedByKind: {}, earnedHunting: 0, earnedBusiness: 0, earnedRealEstate: 0, quests: 0, bestLap: 0, kills: 0 };
    this.playerName = store.get('playerName') || 'Oyuncu';
    this.keys = {}; this.pressed = {};
    this.mouse = { dx: 0, dy: 0, left: false, right: false, leftPressed: false };
    this.camMode = 0; this.camYawOff = 0; this.camPitchOff = 0.25;
    addEventListener('resize', () => this.onResize());
  }
  setStage(t) { const el = $('loadStage'); if (el) el.textContent = t; }

  async build() {
    const step = async (t) => { this.setStage(t); await new Promise((r) => setTimeout(r, 15)); };
    this.audio = new Audio();
    await step('Arazi oluşturuluyor (dağlar, göl, deniz, çamurlu ve kayalık alanlar)…');
    this.terrain = new Terrain();
    this.collision = new CollisionWorld();
    this.scene.add(this.terrain.buildMesh());
    this.terrain.buildDataTexture();
    await step('Gökyüzü, güneş ve hava sistemi kuruluyor…');
    this.env = new Environment(this.scene, this.renderer, this.terrain, this.audio);
    await step('Şehir inşa ediliyor…');
    this.city = new City(this.scene, this.terrain, this.collision);
    await step('Ormanlar ve çimenler ekiliyor…');
    this.trees = buildTrees(this.terrain, this.collision, this.city.parkTrees);
    this.scene.add(this.trees);
    this.grass = buildGrass(this.terrain);
    this.scene.add(this.grass);
    this.leaves = new FallingLeaves(this.scene);
    this.water = buildWater();
    this.scene.add(this.water);
    this.particles = new Particles(this.scene);
    await step('Karakterler ve sistemler hazırlanıyor…');
    this.player = new Player(this);
    this.economy = new Economy(this);
    this.weapons = new WeaponSystem(this);
    this.ui = new UI(this);
    this.npcs = new NPCManager(this);
    this.police = new Police(this);
    this.traffic = new Traffic(this);
    this.wildlife = new Wildlife(this);
    this.race = new Race(this);
    this.mp = new Multiplayer(this);
    this.constructions = {};
    this.businessStaff = {};
    this.setQuality(this.quality);
    this.env.onSeasonChange = (s) => this.ui.toast(`Mevsim değişti: ${{ ilkbahar: 'İlkbahar', yaz: 'Yaz', sonbahar: 'Sonbahar', kis: 'Kış' }[s]}`, 5);
    this.onVehicleCrash = (v, impact) => { if (impact > 12) this.player.hurt((impact - 12) * 2.5, 'kaza'); };
    this._input();
    await step('Hazır!');
  }

  startNew() {
    this.npcs.init(); this.traffic.init(); this.wildlife.init();
    // başlangıç: şehir merkezinde, emektar bir pikap ile
    const p = this.player;
    p.pos.set(140, CITY.h + 0.1, 213); p.yaw = Math.PI;
    const start = this.spawnOwnedVehicle('pickup', 0x6d4c41, 143.2, 214, Math.PI);
    start.dirt = 0.4;
    this.ui.toast(`Hoş geldin ${this.playerName}! Yanındaki eski pikap senin. F ile bin, kuzeydeki dağlara çık, avlan.`, 8);
    this.ui.toast('Avladığın hayvanı E ile yüz, şehirdeki Av Pazarı\'nda sat. Kazandığın parayla araba, ev ve silah al.', 9);
  }
  continueSave() {
    this.npcs.init(); this.traffic.init(); this.wildlife.init();
    if (!this.economy.load()) this.startNew();
    else this.ui.toast('Kayıt yüklendi. Kaldığın yerden devam!', 5);
  }

  setQuality(q) {
    this.quality = q; store.set('quality', q);
    this.setupPost(q);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, [0.75, 1, 1.5][q]));
    const s = [1024, 2048, 4096][q];
    const sh = this.env.sun.shadow;
    if (sh.mapSize.x !== s) { sh.mapSize.set(s, s); if (sh.map) { sh.map.dispose(); sh.map = null; } }
    this.grass.visible = q > 0;
    this.grass.geometry.instanceCount = [0, 0.6, 1][q] * this.grass.geometry.attributes.aOff.count;
    this.camera.far = [1500, 3000, 5000][q]; this.camera.updateProjectionMatrix();
  }
  // Son işleme: ortam perdelemesi (GTAO), parlama (bloom), kenar yumuşatma (SMAA), ton eşleme
  setupPost(q) {
    if (this.composer) { this.composer.dispose(); this.composer = null; }
    if (q === 0) return;
    try {
      const w = innerWidth, h = innerHeight;
      const c = new EffectComposer(this.renderer);
      c.addPass(new RenderPass(this.scene, this.camera));
      if (q >= 2) {
        const ao = new GTAOPass(this.scene, this.camera, w, h);
        ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.0, samples: 12 });
        ao.blendIntensity = 0.85;
        c.addPass(ao);
      }
      // ton eşleme önce: parlama (bloom) yalnızca ekranda gerçekten parlak kalan yerlere uygulanır
      c.addPass(new OutputPass());
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.18, 0.4, 0.88);
      c.addPass(this.bloom);
      c.addPass(new SMAAPass());
      c.setPixelRatio(this.renderer.getPixelRatio());
      c.setSize(w, h);
      this.composer = c;
    } catch (e) { console.warn('Son işleme kapatıldı:', e); this.composer = null; }
  }
  onResize() {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    if (this.composer) this.composer.setSize(innerWidth, innerHeight);
  }

  // ---------------- Giriş ----------------
  lockPointer() {
    if (this.ui.open || !this.started || this.freeLook) return;
    const c = $('game');
    try { const r = c.requestPointerLock?.(); if (r && r.catch) r.catch(() => this.enableFreeLook()); else if (!c.requestPointerLock) this.enableFreeLook(); } catch { this.enableFreeLook(); }
  }
  // Fare kilidi verilmeyen gömülü sayfalarda: fare hareketiyle serbest bakış
  enableFreeLook() {
    if (this.freeLook) return;
    this.freeLook = true; $('paused').style.display = 'none'; $('game').style.cursor = 'none';
    this.ui.toast('Fare kilidi bu sayfada kullanılamıyor: bakmak için fareyi oynatman yeterli.', 6);
  }
  _input() {
    addEventListener('keydown', (e) => {
      if (this.ui.modal === 'chat' || document.activeElement?.tagName === 'INPUT') return;
      if (!this.keys[e.code]) this.pressed[e.code] = true;
      this.keys[e.code] = true;
      if (e.code === 'Escape' && this.ui.open) { if (this.ui.modal === 'map') this.ui.toggleMap(); else this.ui.closeModal(); }
      this.ui.handleKey(e.code);
      if (['Tab', 'Space', 'F1'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    addEventListener('mousemove', (e) => { if (document.pointerLockElement || (this.freeLook && this.started && !this.ui.open)) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; } });
    addEventListener('mousedown', (e) => {
      if (!document.pointerLockElement && !this.freeLook) { if (this.started && !this.ui.open && e.target.id === 'game') this.lockPointer(); return; }
      if (this.freeLook && (this.ui.open || e.target.id !== 'game')) return;
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) this.mouse.right = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.left = false; if (e.button === 2) this.mouse.right = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { if (this.player?.vehicle) this.camDist = clamp((this.camDist || 8) + Math.sign(e.deltaY), 4, 18); });
    document.addEventListener('pointerlockchange', () => {
      $('paused').style.display = !document.pointerLockElement && this.started && !this.ui.open && !this.freeLook ? 'flex' : 'none';
    });
    document.addEventListener('pointerlockerror', () => this.enableFreeLook());
  }
  justPressed(code) { return !!this.pressed[code]; }

  // ---------------- Dünya sorguları ----------------
  onDock(x, z) { const d = this.city.dock; return x > d.x0 && x < d.x1 && z > d.z0 && z < d.z1; }
  groundHeight(x, z, y = 1000) {
    let h = this.terrain.heightAt(x, z);
    const it = this.city.interiorAt(x, y, z);
    if (it) h = Math.max(h, it.y0 + 1.05);
    if (this.onDock(x, z) && y > this.city.dock.y - 1) h = Math.max(h, this.city.dock.y);
    return h;
  }
  aimDir(spread) {
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    if (spread) { d.x += rand(-spread, spread); d.y += rand(-spread, spread); d.z += rand(-spread, spread); d.normalize(); }
    return d;
  }
  // Atış ışını: hayvanlar, insanlar, araçlar, diğer oyuncular, binalar ve arazi
  raycastShot(o, d, range, melee) {
    let best = { dist: range, target: null };
    const sphere = (cx, cy, cz, r) => {
      const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz;
      const b = ox * d.x + oy * d.y + oz * d.z, c = ox * ox + oy * oy + oz * oz - r * r;
      const disc = b * b - c; if (disc < 0) return null;
      const t = -b - Math.sqrt(disc); return t > 0 ? t : null;
    };
    for (const a of this.wildlife.list) {
      if (a.pos.distanceTo(o) > range + 3) continue;
      const s = a.A.size, hh = a.height;
      for (const [off, r] of [[0, hh * 0.45], [-0.45, hh * 0.4], [0.45, hh * 0.4]]) {
        const fx = -Math.sin(a.yaw) * off * (a.kind === 'tavsan' ? 0.3 : 1.2 * Math.max(s, 0.6)), fz = -Math.cos(a.yaw) * off * (a.kind === 'tavsan' ? 0.3 : 1.2 * Math.max(s, 0.6));
        const t = sphere(a.pos.x + fx, a.pos.y + hh * (a.dead ? 0.3 : 0.62), a.pos.z + fz, r);
        if (t !== null && t < best.dist) best = { dist: t, target: a, kind: 'animal' };
      }
    }
    for (const n of this.npcs.list) {
      if (n.dead || n.pos.distanceTo(o) > range + 2) continue;
      const tb = sphere(n.pos.x, n.pos.y + 1.15, n.pos.z, 0.33), tl = sphere(n.pos.x, n.pos.y + 0.55, n.pos.z, 0.3), th = sphere(n.pos.x, n.pos.y + 1.78, n.pos.z, 0.16);
      if (th !== null && th < best.dist) best = { dist: th, target: n, kind: 'npc', head: true };
      for (const t of [tb, tl]) if (t !== null && t < best.dist) best = { dist: t, target: n, kind: 'npc', head: false };
    }
    for (const r of this.mp.remoteList()) {
      const t = sphere(r.pos.x, r.pos.y + 1.0, r.pos.z, 0.5);
      if (t !== null && t < best.dist) best = { dist: t, target: r, kind: 'remote' };
    }
    for (const v of this.vehicles) {
      if (v === this.player.vehicle || v.pos.distanceTo(o) > range + 5) continue;
      for (const off of [-v.T.len * 0.3, 0, v.T.len * 0.3]) {
        const t = sphere(v.pos.x - Math.sin(v.yaw) * off, v.pos.y - v.T.clearance + v.T.hgt * 0.55 + 0.3, v.pos.z - Math.cos(v.yaw) * off, v.T.wid * 0.55);
        if (t !== null && t < best.dist) best = { dist: t, target: v, kind: 'vehicle' };
      }
    }
    if (!melee) {
      const wd = this.collision.rayHit(o.x, o.y, o.z, d.x, d.y, d.z, best.dist);
      if (wd < best.dist) best = { dist: wd, target: null, surfColor: [0.7, 0.7, 0.68] };
      // arazi
      for (let t = 0.5; t < best.dist; t += 1.0) {
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        if (y < this.terrain.heightAt(x, z)) {
          const s = this.terrain.surfaceAt(x, z);
          best = { dist: t, target: null, surfColor: s === SURF.MUD ? [0.3, 0.2, 0.1] : s === SURF.SNOW ? [1, 1, 1] : s === SURF.ROCK ? [0.6, 0.6, 0.6] : [0.45, 0.4, 0.25] };
          break;
        }
        if (y < WATER_LEVEL && d.y < 0) { best = { dist: t, target: null, surfColor: [0.8, 0.9, 1] }; break; }
      }
    }
    if (best.dist >= range && !best.target) return null;
    best.point = new THREE.Vector3().copy(o).addScaledVector(d, best.dist);
    return best;
  }
  applyHit(hit, dmg, weapon) {
    const t = hit.target;
    if (hit.kind === 'animal') { t.hit(dmg * (hit.head ? 2 : 1), this.player.pos); if (t.dead) this.stats.huntedByKind[t.kind] = (this.stats.huntedByKind[t.kind] || 0) + 1; }
    else if (hit.kind === 'npc') {
      const wasAlive = !t.dead;
      t.hit(dmg * (hit.head ? 3 : 1), 'player');
      if (hit.head) this.ui.toast('Kafadan vuruş!', 1.5);
      if (wasAlive) {
        if (t.dead) { this.stats.kills++; this.police.crime(t.police || t.role === 'polis' ? 'polis' : 'cinayet', t.pos, t.police ? 3 : 2); }
        else this.police.crime(t.police ? 'polis' : 'saldiri', t.pos, 1);
        this.npcs.panic(t.pos, 35);
      }
    } else if (hit.kind === 'vehicle') {
      t.damage(dmg * 0.4);
      this.particles.sparks(hit.point.x, hit.point.y, hit.point.z);
      this.audio.impact(hit.point);
      if (t.ai && t.ai.mode === 'traffic') { t.ai.panic = true; }
      if (t.type === 'police') this.police.crime('polis', t.pos, 1);
    } else if (hit.kind === 'remote') { this.mp.sendHit(t.id, dmg); this.particles.blood(hit.point.x, hit.point.y, hit.point.z); }
    void weapon;
  }
  onGunshot(pos, kind) {
    this.wildlife.hearShot(pos);
    this.mp.sendShot(pos, kind);
    if (this.city.inCity(pos.x, pos.z)) {
      const w = this.npcs.panic(pos, 45);
      this.traffic.panic(pos);
      if (w > 0 && this.police.wanted === 0) this.police.crime('ates', pos, 1);
    }
  }

  // ---------------- Araçlar ----------------
  spawnOwnedVehicle(type, color, x, z, yaw) {
    const v = new Vehicle(this, type, x, z, yaw, { owner: 'player', color });
    v.engine = this.audio.enabled ? this.audio.createEngine(type) : null;
    this.vehicles.push(v);
    return v;
  }
  buyVehicle(type, color) {
    const spots = this.city.garageSpots;
    const spot = spots.find((s) => !this.vehicles.some((v) => Math.hypot(v.pos.x - s.x, v.pos.z - s.z) < 4)) || spots[0];
    const v = this.spawnOwnedVehicle(type, color, spot.x, spot.z, spot.yaw);
    this.ui.setWaypoint(spot.x, spot.z, VEHICLE_TYPES[type].name);
    this.ui.toast(`${VEHICLE_TYPES[type].name} galerinin önünde seni bekliyor!`, 5);
    return v;
  }
  nearestOwnedVehicle(r) {
    let best = null, bd = r; const pp = this.player.pos;
    for (const v of this.vehicles) if (v.owner === 'player') { const d = v.pos.distanceTo(pp); if (d < bd) { bd = d; best = v; } }
    return best;
  }
  deliverVehicle(v) {
    const p = this.player;
    const x = p.pos.x + Math.cos(p.yaw) * 5, z = p.pos.z - Math.sin(p.yaw) * 5;
    v.pos.set(x, this.groundHeight(x, z) + v.T.clearance + 0.3, z);
    v.vel.set(0, 0, 0); v.yaw = p.yaw; v.sunk = false; v.vy = 0;
    this.ui.toast(`${v.T.name} yanına getirildi.`);
  }
  enterVehicle(v) {
    const p = this.player;
    if (v.ai && v.ai.mode === 'traffic') {
      // araç hırsızlığı: şoför iner ve kaçar
      const n = new NPC(this, { x: v.pos.x + Math.cos(v.yaw) * -2, z: v.pos.z - Math.sin(v.yaw) * -2, state: 'flee' });
      n.speak(pick(REACTIONS.carjacked), 3); this.npcs.list.push(n);
      v.ai = null; v.driverNpc = false;
      this.police.crime('hirsizlik', v.pos, 1);
    } else if (v.ai && v.ai.mode === 'race') return;
    else if (v.type === 'police') { if (v.ai) { v.ai = null; this.police.units.splice(this.police.units.indexOf(v), 1); } v.driverNpc = false; this.police.crime('hirsizlik', v.pos, 2); }
    if (v.ai) v.ai = null;
    p.vehicle = v; v.setOccupied(true);
    this.camMode = 0; this.camYawOff = 0;
    this.audio.click(300, 0.1, 0.2);
    if (v.owner !== 'player') this.ui.toast(`${v.T.name} (çalıntı)`);
    if (v.dead) this.ui.toast('Bu araç hurda! Galeride tamir ettir.');
  }
  exitVehicle() {
    const p = this.player, v = p.vehicle;
    if (!v) return;
    if (v.speed > 8) { this.ui.toast('Araç çok hızlı, inemezsin!'); return; }
    // sol kapıdan in
    const lx = v.pos.x - Math.cos(v.yaw) * (v.T.wid / 2 + 0.8), lz = v.pos.z + Math.sin(v.yaw) * (v.T.wid / 2 + 0.8);
    const res = this.collision.resolve(lx, lz, 0.4, v.pos.y, 1.5);
    p.pos.set(res.x, this.groundHeight(res.x, res.z, v.pos.y + 1), res.z);
    p.vel.set(0, 0, 0);
    p.yaw = v.yaw; p.pitch = 0;
    v.setOccupied(false);
    v.throttleIn = 0; v.handbrake = true;
    if (v.engine && v.owner !== 'player' && !v.ai) { v.engine.stop(); v.engine = null; }
    p.vehicle = null;
    if (this.race.active) this.race.abort('Araçtan indin, yarış iptal edildi.');
  }

  // ---------------- Mülkler ----------------
  updateOwnership() {
    const e = this.economy;
    for (const h of this.city.houses) h.sign.userData.setText(e.houses[h.id] ? (e.houses[h.id].rented ? 'KİRADA' : 'SENİN EVİN') : 'SATILIK', e.houses[h.id] ? '#2e7d32' : '#b71c1c');
    for (const s of this.city.shopsForSale) { const b = e.businesses[s.id]; s.sign.userData.setText(b ? b.name.toUpperCase() : 'SATILIK DÜKKÂN', b ? (b.type === 'kafe' ? '#4e342e' : '#c0392b') : '#b71c1c', b ? '#ffe0b2' : '#ffffff'); }
    for (const pl of this.city.plots) pl.sign.userData.setText(e.plots[pl.id] ? 'ARSA: ' + this.playerName.toUpperCase() : 'SATILIK ARSA', e.plots[pl.id] ? '#1b5e20' : '#e65100');
  }
  constructionVisual(id) {
    const pl = this.city.plots.find((p) => p.id === id);
    const st = this.economy.plots[id];
    pl.group.clear();
    if (!st || !st.build) return;
    const B = BUILD_TYPES[st.build];
    const w = (pl.x1 - pl.x0) * B.w, d = (pl.z1 - pl.z0) * B.w;
    const H = CITY.h;
    if (!st.done) {
      const hgt = Math.max(0.5, B.h * st.progress);
      const core = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), new THREE.MeshStandardMaterial({ color: 0x9e9e9e, roughness: 1 }));
      core.position.set(pl.cx, H + hgt / 2, pl.cz); core.castShadow = true; pl.group.add(core);
      // iskele
      const pipe = new THREE.MeshStandardMaterial({ color: 0xffa000, metalness: 0.6, roughness: 0.4 });
      const geos = [];
      for (let x = -w / 2 - 1; x <= w / 2 + 1; x += 2) for (const z of [-d / 2 - 1, d / 2 + 1]) { const g = new THREE.CylinderGeometry(0.05, 0.05, hgt + 2, 4); g.translate(pl.cx + x, H + (hgt + 2) / 2, pl.cz + z); geos.push(g.toNonIndexed()); }
      for (let y = 2; y < hgt + 2; y += 2) for (const z of [-d / 2 - 1, d / 2 + 1]) { const g = new THREE.CylinderGeometry(0.05, 0.05, w + 2, 4); g.rotateZ(Math.PI / 2); g.translate(pl.cx, H + y, pl.cz + z); geos.push(g.toNonIndexed()); }
      pl.group.add(new THREE.Mesh(mergeGeos(geos), pipe));
      // vinç
      const crane = new THREE.Mesh(new THREE.BoxGeometry(0.8, B.h + 10, 0.8), pipe); crane.position.set(pl.x1 - 2, H + (B.h + 10) / 2, pl.z0 + 2); pl.group.add(crane);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(18, 0.6, 0.6), pipe); arm.position.set(pl.x1 - 8, H + B.h + 9.5, pl.z0 + 2); arm.rotation.y = this.time * 0.1; pl.group.add(arm);
      if (!pl.colBox) pl.colBox = this.collision.addBox(pl.cx - w / 2, pl.cz - d / 2, pl.cx + w / 2, pl.cz + d / 2, H - 1, H + B.h);
    } else {
      const colors = { ev: 0xffe0b2, villa: 0xfafafa, dukkan: 0xb3e5fc, apartman: 0xd7ccc8 };
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, B.h, d), new THREE.MeshStandardMaterial({ color: colors[st.build], roughness: 0.8 }));
      m.position.set(pl.cx, H + B.h / 2, pl.cz); m.castShadow = true; m.receiveShadow = true; pl.group.add(m);
      const winMat = new THREE.MeshStandardMaterial({ color: 0x223344, metalness: 0.8, roughness: 0.1 });
      for (let y = 1.5; y < B.h - 0.5; y += 3) for (let x = -w / 2 + 1.5; x < w / 2 - 1; x += 3) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.4, 0.1), winMat); win.position.set(pl.cx + x, H + y, pl.cz - d / 2 - 0.05); pl.group.add(win);
      }
      if (st.build === 'ev' || st.build === 'villa') { const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w, d) / 2, 3, 4), new THREE.MeshStandardMaterial({ color: 0x8d3b2a })); roof.rotation.y = Math.PI / 4; roof.position.set(pl.cx, H + B.h + 1.5, pl.cz); pl.group.add(roof); }
      if (!pl.colBox) pl.colBox = this.collision.addBox(pl.cx - w / 2, pl.cz - d / 2, pl.cx + w / 2, pl.cz + d / 2, H - 1, H + B.h);
    }
    if (!st && pl.colBox) { pl.colBox.removed = true; pl.colBox = null; }
  }
  spawnBusinessStaff(id) {
    const s = this.city.shopsForSale.find((x) => x.id === id);
    const n = new NPC(this, { x: s.x + rand(-3, 3), z: s.z + rand(-2, 2), state: 'staff', role: this.economy.businesses[id].type === 'kafe' ? 'barista' : 'kasiyer', y: CITY.h + 0.05 });
    n.home = { x: n.pos.x, z: n.pos.z, yaw: 0 }; n.staff = true; n.business = id;
    this.npcs.list.push(n);
  }
  teleportPlayer(x, z) {
    if (this.player.vehicle) this.exitVehicle();
    this.player.pos.set(x, this.groundHeight(x, z) + 0.1, z);
    this.player.vel.set(0, 0, 0);
  }
  sleep(hours) {
    const p = this.player;
    $('fade').style.opacity = 1;
    setTimeout(() => {
      this.env.skipHours(hours);
      this.economy.tick(hours);
      p.health = Math.min(100, p.health + hours * 8); p.stamina = 100;
      p.hunger = Math.max(5, p.hunger - hours * 3); p.thirst = Math.max(5, p.thirst - hours * 4);
      this.economy.save();
      this.ui.toast(`${hours} saat uyudun. Saat ${this.env.timeString()}.`);
      $('fade').style.opacity = 0;
    }, 900);
  }
  onPlayerDeath(cause) {
    const p = this.player;
    if (p.dead) return;
    p.dead = true;
    if (p.vehicle) { const v = p.vehicle; v.setOccupied(false); p.vehicle = null; }
    if (this.race.active) this.race.end();
    const names = { mermi: 'kurşun yarası', hayvan: 'vahşi hayvan saldırısı', dusme: 'yüksekten düşme', aclik: 'açlık/susuzluk', kanama: 'kan kaybı', bogulma: 'boğulma', arac: 'araç çarpması', kaza: 'trafik kazası', yumruk: 'darp' };
    const bill = Math.min(this.economy.money, 1000 + this.police.wanted * 500);
    $('fade').style.opacity = 1;
    setTimeout(() => {
      this.economy.money -= bill;
      this.police.clear();
      p.dead = false; p.health = 60; p.bleeding = 0; p.legInjury = 0; p.hunger = Math.max(p.hunger, 40); p.thirst = Math.max(p.thirst, 40);
      this.teleportPlayer(this.city.hospital.x, this.city.hospital.z);
      p.yaw = 0;
      $('fade').style.opacity = 0;
      this.ui.death(names[cause] || cause, bill);
    }, 1500);
  }

  // ---------------- Etkileşim ----------------
  findInteraction() {
    const p = this.player;
    if (p.vehicle) {
      const it = this.city.interactables.find((i) => i.type === 'race' && Math.hypot(i.x - p.vehicle.pos.x, i.z - p.vehicle.pos.z) < 16);
      if (it && !this.race.active) return { text: `<b>E</b> – Yarışa katıl (500 ₺)`, act: () => this.race.start() };
      return null;
    }
    const pos = p.pos;
    // leş
    const carcass = this.wildlife.nearestCarcass(pos, 2.8);
    if (carcass) return { text: `<b>E</b> – ${carcass.A.name} yüz (et ve post al)`, act: () => this.skin(carcass) };
    // NPC
    const n = this.npcs.nearest(pos, 2.6);
    if (n && !n.dead) return { text: `<b>E</b> – Konuş: ${n.name}`, act: () => this.talk(n) };
    // nesneler
    let best = null, bd = Infinity;
    for (const it of this.city.interactables) {
      const d = Math.hypot(it.x - pos.x, it.z - pos.z);
      if (d < it.r && d < bd && Math.abs(it.y - pos.y) < 4) { bd = d; best = it; }
    }
    if (best) return { text: `<b>E</b> – ${best.label}`, act: () => this.useInteractable(best) };
    return null;
  }
  findVehicle() {
    const pos = this.player.pos;
    let best = null, bd = 4.2;
    for (const v of this.vehicles) { const d = Math.hypot(v.pos.x - pos.x, v.pos.z - pos.z); if (d < bd && !(v.ai && v.ai.mode === 'race')) { bd = d; best = v; } }
    return best;
  }
  useInteractable(it) {
    const e = this.economy;
    switch (it.type) {
      case 'shop': e.openShop(it.data.shop); break;
      case 'business': e.manageBusiness(it.data.id); break;
      case 'house': {
        const h = this.city.houses.find((x) => x.id === it.data.id);
        if (e.houses[h.id]) this.ui.dialog({ title: h.name, text: 'Bu ev senin. İçeride yatakta uyuyabilir, buzdolabından yemek alabilirsin.', options: [{ label: 'Tamam', action: () => true }] });
        else this.ui.dialog({ title: h.name, text: `Satılık! Fiyat: ${fmtMoney(h.price * e.marketIndex)}. İçeri girip gezebilirsin.`, options: [{ label: 'Satın al', action: () => { if (e.pay(Math.round(h.price * e.marketIndex), h.name)) { e.houses[h.id] = { rented: false }; this.updateOwnership(); } return true; } }, { label: 'Vazgeç', action: () => true }] });
        break;
      }
      case 'bed':
        if (e.houses[it.data.id]) this.ui.dialog({ title: 'Yatak', text: 'Ne kadar uyumak istiyorsun? (oyun kaydedilir)', options: [{ label: '2 saat kestir', action: () => { this.sleep(2); return true; } }, { label: '8 saat uyu', action: () => { this.sleep(8); return true; } }, { label: 'Sadece kaydet', action: () => { e.save(); return true; } }, { label: 'Vazgeç', action: () => true }] });
        else this.ui.toast('Bu ev senin değil. Emlakçıdan ya da kapıdaki tabeladan satın alabilirsin.');
        break;
      case 'fridge':
        if (e.houses[it.data.id]) {
          this.ui.dialog({ title: 'Buzdolabı', text: 'Evdeki buzdolabından ücretsiz atıştırmalık al (günde birkaç kez).', options: [{ label: 'Bir şeyler ye', action: () => { e.eat('sandvic'); return true; } }, { label: 'Su iç', action: () => { e.eat('su'); return true; } }, { label: 'Kapat', action: () => true }] });
        } else this.ui.toast('Başkasının buzdolabını karıştırma!');
        break;
      case 'plot': {
        const pl = this.city.plots.find((x) => x.id === it.data.id);
        const st = e.plots[pl.id];
        if (!st) this.ui.dialog({ title: 'Satılık arsa', text: `Fiyat: ${fmtMoney(pl.price * e.marketIndex)}. Satın alıp üzerine ev, villa, dükkân ya da apartman inşa edebilirsin.`, options: [{ label: 'Satın al', action: () => { if (e.pay(Math.round(pl.price * e.marketIndex), 'Arsa')) { e.plots[pl.id] = { build: null, progress: 0, done: false }; this.updateOwnership(); } return true; } }, { label: 'Emlakçıya git (inşaat)', action: () => { e.openRealEstate(); return false; } }, { label: 'Vazgeç', action: () => true }] });
        else e.openRealEstate();
        break;
      }
      case 'race': this.ui.toast('Yarışa katılmak için bir araçla buraya gel ve E\'ye bas.'); break;
    }
  }
  skin(a) {
    if (!this.economy.inv.weapons.includes('bicak')) { this.ui.toast('Yüzmek için bıçak lazım! Silahçıdan al.'); return; }
    a.skinned = true;
    const n = a.A.meatN;
    this.economy.addItem('game', a.A.meat, n);
    this.economy.addItem('game', a.A.pelt, 1);
    this.particles.blood(a.pos.x, a.pos.y + 0.3, a.pos.z);
    this.audio.impact(a.pos, true);
    a.mesh.visible = false;
    this.ui.toast(`${a.A.meat} ×${n} ve ${a.A.pelt} çantana eklendi. Av Pazarı'nda sat!`, 5);
  }
  talk(n) {
    const g = this, e = this.economy;
    n.state = n.staff ? n.state : 'chat';
    const ctx = { hour: this.env.time, weather: this.env.weather, season: this.env.season, wanted: this.police.wanted, bloody: this.player.bleeding > 0, rich: e.money > 100000 };
    const hello = n.role === 'serseri' ? pick(['Ne istiyorsun?', 'Yolumdan çekil!']) : greeting(ctx);
    n.speak(hello, 4);
    const opts = [];
    if (n.business) opts.push({ label: 'İşletmeyi yönet', action: () => { e.manageBusiness(n.business); return false; } });
    const shopFor = { kasiyer: 'market', eczaci: 'eczane', barista: 'kafe', silahci: 'silah', doktor: 'hastane', polis: 'polis', galerici: 'galeri', emlakci: 'emlak', kasap: 'avpazari', avci: 'kulube' }[n.role];
    if (shopFor && !n.business) opts.push({ label: 'Alışveriş / hizmet', action: () => { e.openShop(shopFor); return false; } });
    opts.push({ label: 'Nasılsın?', action: () => { n.speak(pick(SMALLTALK), 4); return true; } });
    opts.push({ label: 'Hava nasıl olacak?', action: () => { n.speak(WEATHER_TALK[this.env.weather], 4); return true; } });
    opts.push({ label: 'Yol tarifi iste', action: () => { this.directions(n); return false; } });
    if (!n.staff) opts.push({ label: 'İş var mı? (görev)', action: () => {
      if (e.quests.length >= 3) { n.speak('Önce elindeki işleri bitir bakalım.'); return true; }
      const q = e.offerQuest(n);
      this.ui.dialog({ title: n.name, text: `"${q.type === 'getir' ? `Bana ${q.text.replace(' getir', '')} lazım, şehre getirirsen` : q.type === 'teslim' ? `${q.text}, acil` : `${q.text}, köylüleri rahatsız ediyor`}. ${fmtMoney(q.reward)} veririm."`, options: [{ label: 'Kabul et', action: () => { e.acceptQuest(q); n.speak(pick(REACTIONS.thanks)); return true; } }, { label: 'Reddet', action: () => { n.speak('Peki, başka zaman.'); return true; } }] });
      return false;
    } });
    if (!n.staff) opts.push({ label: 'Biraz para ister misin? (50 ₺ ver)', action: () => { if (e.pay(50)) { n.speak(pick(REACTIONS.thanks), 3); } return true; } });
    if (!n.staff) opts.push({ label: 'Para iste', action: () => { if (Math.random() < 0.3) { n.speak(pick(REACTIONS.begYes)); e.earn(20); } else n.speak(pick(REACTIONS.begNo)); return true; } });
    opts.push({ label: 'Hakaret et', action: () => {
      n.speak(pick(REACTIONS.insulted), 3);
      if (n.brave || Math.random() < 0.3) { n.state = 'fight'; n.stateT = 30; n.armed = n.armed && n.role !== 'kasiyer'; n.speak(pick(REACTIONS.fight)); }
      return true;
    } });
    opts.push({ label: 'Hoşça kal', action: () => { n.speak(pick(['Hoşça kal!', 'Görüşürüz.', 'Allah\'a emanet.', 'İyi günler.'])); return true; } });
    this.ui.dialog({ title: `${n.name}${n.role !== 'yaya' ? ' · ' + ({ kasiyer: 'Kasiyer', eczaci: 'Eczacı', barista: 'Barista', silahci: 'Silahçı', doktor: 'Doktor', polis: 'Polis', galerici: 'Galerici', emlakci: 'Emlakçı', kasap: 'Kasap', avci: 'Avcı', serseri: 'Serseri', polis_memur: 'Polis memuru' }[n.role] || '') : ''}`, text: `"${hello}"`, options: opts });
  }
  directions(n) {
    const c = this.city;
    const places = [['Hastane', c.hospital], ['Polis merkezi', c.police], ['Oto galeri', c.dealer], ['Av kulübesi (dağ)', c.cabin], ['Yarış pisti', c.raceStart], ['Göl iskelesi', c.dock]];
    for (const it of c.interactables) if (it.type === 'shop' && ['market', 'eczane', 'kafe', 'silah', 'emlak', 'avpazari'].includes(it.data.shop)) places.push([it.label.split(' (')[0], it]);
    this.ui.dialog({
      title: 'Yol tarifi', text: `${n.name}: "Nereye gitmek istiyorsun?"`,
      options: places.map(([name, p]) => ({ label: name, action: () => {
        const dx = p.x - n.pos.x, dz = p.z - n.pos.z, d = Math.hypot(dx, dz);
        const dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'doğuya' : 'batıya') : (dz > 0 ? 'güneye' : 'kuzeye');
        n.speak(`${name} buradan ${Math.round(d / 10) * 10} metre kadar ${dir} doğru. Haritana işaretledim!`, 5);
        this.ui.setWaypoint(p.x, p.z, name);
        return true;
      } })).concat([{ label: 'Vazgeç', action: () => true }]),
    });
  }

  // ---------------- Döngü ----------------
  loop() {
    const timer = new THREE.Timer(); timer.connect(document);
    let frames = 0, fpsStart = performance.now();
    this.renderer.setAnimationLoop(() => {
      timer.update();
      const dt = Math.min(Math.max(timer.getDelta(), 0), 0.05);
      this.update(dt);
      if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
      frames++;
      const now = performance.now();
      if (now - fpsStart > 1000) { this.fps = Math.round(frames * 1000 / (now - fpsStart)); $('fps').textContent = `${this.fps} FPS`; frames = 0; fpsStart = now; }
      this.pressed = {}; this.mouse.leftPressed = false;
    });
  }

  update(dt) {
    this.time += dt;
    const p = this.player, k = this.keys;
    const playing = this.started && !this.ui.open && (!!document.pointerLockElement || this.forcePlay || this.freeLook);
    // fare
    if (playing) {
      const s = this.sens * 0.0012 * (this.camera.fov / this.baseFov);
      if (p.vehicle && this.camMode === 0) { this.camYawOff -= this.mouse.dx * s; this.camPitchOff = clamp(this.camPitchOff + this.mouse.dy * s, -0.2, 1.2); }
      else { p.yaw -= this.mouse.dx * s; p.pitch -= this.mouse.dy * s; }
    }
    this.mouse.dx = 0; this.mouse.dy = 0;
    const input = playing ? {
      fwd: k.KeyW || k.ArrowUp, back: k.KeyS || k.ArrowDown, left: k.KeyA || k.ArrowLeft, right: k.KeyD || k.ArrowRight,
      run: k.ShiftLeft || k.ShiftRight, crouch: k.KeyC || k.ControlLeft, jump: k.Space, jumpPressed: this.justPressed('Space'),
      fireHeld: this.mouse.left, firePressed: this.mouse.leftPressed, aim: this.mouse.right,
    } : {};

    // tuşlar
    if (this.started && !this.ui.open) {
      if (this.justPressed('KeyM')) this.ui.toggleMap();
      if (this.justPressed('KeyI') || this.justPressed('Tab')) this.ui.inventory();
      if (this.justPressed('KeyP')) this.ui.phone();
      if (this.justPressed('KeyO')) this.ui.settings();
      if (this.justPressed('KeyT') || this.justPressed('Enter')) this.ui.openChat();
      if (this.justPressed('F5')) this.economy.save();
    }
    if (playing) {
      if (this.justPressed('KeyF')) { if (p.vehicle) this.exitVehicle(); else { const v = this.findVehicle(); if (v) this.enterVehicle(v); } }
      if (this.justPressed('KeyE') && this._interaction) this._interaction.act();
      if (this.justPressed('KeyR')) this.weapons.reload();
      if (this.justPressed('KeyV') && p.vehicle) this.camMode = (this.camMode + 1) % 2;
      if (this.justPressed('KeyH') && p.vehicle) this.audio.horn(p.vehicle.pos);
      if (this.justPressed('KeyQ')) { const m = this.economy.inv.meds; if (m.bandaj && p.bleeding > 0) this.economy.useMed('bandaj'); else if (m.ilkyardim) this.economy.useMed('ilkyardim'); else if (m.agrikesici) this.economy.useMed('agrikesici'); else this.ui.toast('Hızlı kullanım için ilacın yok (eczane).'); }
      for (let i = 1; i <= 5; i++) if (this.justPressed('Digit' + i)) this.weapons.selectSlot(i);
    }

    // sistemler
    if (this.started) {
      p.update(dt, input);
      if (p.vehicle) {
        const v = p.vehicle;
        const vin = playing ? { throttle: (input.fwd ? 1 : 0) - (input.back ? 1 : 0), steer: (input.left ? 1 : 0) - (input.right ? 1 : 0), handbrake: !!k.Space } : { throttle: 0, steer: 0, handbrake: true };
        if (v.dead) vin.throttle = 0;
        v.update(dt, vin);
        p.pos.set(v.pos.x, v.pos.y - v.T.clearance, v.pos.z);
        if (v.sunk) { this.ui.toast('Araç suya battı! F ile in ve yüz.'); }
      }
      for (const v of this.vehicles) if (v !== p.vehicle) v.update(dt, v.ai ? null : undefined);
      this.weapons.update(dt, input, !p.vehicle && playing && !p.swimming);
      this.npcs.update(dt);
      this.police.update(dt);
      this.traffic.update(dt);
      this.wildlife.update(dt);
      this.race.update(dt);
      this.mp.update(dt);
      this.economy.tick(dt * this.env.timeScale);
      this._questT = (this._questT || 0) - dt;
      if (this._questT < 0) { this._questT = 2; this.economy.checkQuests(); }
      this._autosave = (this._autosave || 0) + dt;
      if (this._autosave > 180) { this._autosave = 0; this.economy.save(); }
      // inşaat vinçleri döner
      for (const pl of this.city.plots) if (this.economy.plots[pl.id]?.build && !this.economy.plots[pl.id].done) { const arm = pl.group.children[3]; if (arm) arm.rotation.y += dt * 0.15; }
    }
    // kamera
    if (p.vehicle) this._vehicleCamera(dt);
    else p.applyCamera(this.camera);
    const cp = this.camera.position;
    this.indoor = this.city.interiorAt(cp.x, cp.y, cp.z);
    this.env.indoor = !!this.indoor;
    SHARED.uPlayerPos.value.copy(p.vehicle ? p.vehicle.pos : p.pos);
    this.env.update(dt, cp);
    this.terrain.wet.value += (this.env.rainAmt * (this.env.season === 'kis' ? 0.4 : 1) - this.terrain.wet.value) * Math.min(1, dt * 0.04);
    this.city.update(dt, p.vehicle ? p.vehicle.pos : p.pos);
    this.leaves.update(dt, cp, this.env.season, this.terrain.isNature(cp.x, cp.z));
    this.particles.update(dt);
    // ses dinleyicisi
    const L = this.audio.listener; L.x = cp.x; L.y = cp.y; L.z = cp.z; L.yaw = p.vehicle && this.camMode === 0 ? p.vehicle.yaw + this.camYawOff : p.yaw;
    this.audio.updateAmbience(dt, { indoor: !!this.indoor, inVehicle: !!p.vehicle, seaDist: Math.max(0, 470 - cp.z), inCity: this.city.inCity(cp.x, cp.z), nature: this.terrain.isNature(cp.x, cp.z), season: this.env.season });
    // etkileşim ipucu
    if (this.started) {
      this._interaction = this.ui.open ? null : this.findInteraction();
      let text = this._interaction ? this._interaction.text : '';
      if (!p.vehicle && !this.ui.open) { const v = this.findVehicle(); if (v) text += (text ? '<br>' : '') + `<b>F</b> – ${v.T.name}${v.owner === 'player' ? '' : v.ai ? ' (çal!)' : ''} aracına bin`; }
      if (p.vehicle && !text) text = '<b>F</b> in · <b>Space</b> el freni · <b>H</b> korna · <b>V</b> kamera';
      this.ui.prompt(text);
      this.ui.update(dt);
    }
  }

  _vehicleCamera(dt) {
    const v = this.player.vehicle, cam = this.camera;
    if (this.camMode === 1) {
      // kokpit
      const f = new THREE.Vector3(-Math.sin(v.yaw), 0, -Math.cos(v.yaw)), r = new THREE.Vector3(Math.cos(v.yaw), 0, -Math.sin(v.yaw));
      cam.position.copy(v.pos).addScaledVector(r, -v.T.wid * 0.22).add(new THREE.Vector3(0, v.T.hgt * 0.75 + v.T.wheelR * 0.6 - v.T.clearance + 0.6, 0)).addScaledVector(f, -0.1);
      cam.rotation.order = 'YXZ';
      cam.rotation.set(this.player.pitch * 0.5 + v.pitch, v.yaw + clamp(this.player.yaw - v.yaw, -1.5, 1.5) * 0, -v.roll);
      cam.rotation.y = v.yaw;
      cam.fov = lerp(cam.fov, this.baseFov, Math.min(1, dt * 4)); cam.updateProjectionMatrix();
      return;
    }
    // takip kamerası: hızla geri çekilir, fare ile döner
    if (!this.mouse.dx && Math.abs(this.camYawOff) > 0.001 && v.speed > 3) this.camYawOff *= Math.exp(-dt * 0.8);
    const dist = (this.camDist || 8) + v.T.len * 0.3 + Math.min(v.speed * 0.06, 3);
    const yaw = v.yaw + this.camYawOff;
    const pitch = this.camPitchOff;
    const target = new THREE.Vector3(v.pos.x, v.pos.y + 1.2, v.pos.z);
    const want = new THREE.Vector3(target.x + Math.sin(yaw) * Math.cos(pitch) * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    const gh = this.groundHeight(want.x, want.z) + 0.6;
    if (want.y < gh) want.y = gh;
    if (!this._camPos) this._camPos = want.clone();
    this._camPos.lerp(want, Math.min(1, dt * 6));
    cam.position.copy(this._camPos);
    cam.lookAt(target);
    cam.fov = lerp(cam.fov, this.baseFov + Math.min(v.speed * 0.25, 15), Math.min(1, dt * 3)); cam.updateProjectionMatrix();
  }
}

// ---------------- Başlangıç ----------------
const game = new Game();
window.game = game; // hata ayıklama için
(async () => {
  try {
    await game.build();
  } catch (err) {
    $('loadStage').textContent = 'Hata: ' + err.message;
    console.error(err);
    return;
  }
  game.loop();
  $('loading').style.display = 'none';
  $('menu').style.display = 'flex';
  $('nameInput').value = game.playerName;
  // çok oyunculu sunucu yoksa (ör. tek sayfalık sürüm) seçeneği gizle
  fetch('api/ping').then((r) => r.text()).then((t) => { if (t !== 'acikdunya-ok') throw 0; }).catch(() => {
    $('mpCheck').checked = false; $('mpRow').innerHTML = '<small>Tek oyunculu sürüm. Çok oyunculu için oyunu kendi bilgisayarında <b>npm start</b> ile çalıştır.</small>';
  });
  const hasSave = !!store.get('acikdunya_kayit_v1');
  $('btnContinue').style.display = hasSave ? 'block' : 'none';
  const begin = (cont) => {
    game.playerName = ($('nameInput').value.trim() || 'Oyuncu').slice(0, 20);
    store.set('playerName', game.playerName);
    game.audio.init();
    for (const v of game.vehicles) if (!v.engine && (v.owner || v.ai)) v.engine = game.audio.createEngine(v.type);
    $('menu').style.display = 'none';
    $('hud').style.display = 'block';
    game.started = true;
    if (cont) game.continueSave(); else { store.del('acikdunya_kayit_v1'); game.startNew(); }
    if ($('mpCheck').checked) game.mp.connect();
    game.lockPointer();
  };
  $('btnNew').onclick = () => begin(false);
  $('btnContinue').onclick = () => begin(true);
  $('paused').onclick = () => game.lockPointer();
})();
export { WEAPONS };
