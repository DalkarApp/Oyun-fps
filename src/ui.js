// Arayüz: HUD (can, açlık, susuzluk, dayanıklılık, para, aranma yıldızları, saat/mevsim/hava, silah),
// mini harita ve büyük harita, etkileşim ipuçları, bildirimler, konuşma balonları, diyalog ve dükkân
// pencereleri, envanter, telefon, ayarlar, dürbün, ölüm ekranı ve sohbet.
import * as THREE from 'three';
import { fmtMoney, clamp } from './util.js';
import { SEASON_NAME, WEATHER_NAME } from './world/environment.js';
import { CITY, CITY_ROADS_X, CITY_ROADS_Z, ROADS, TRACK, LAKE, HALF, MAP } from './world/terrain.js';
import { FOOD, MEDS } from './economy.js';
import { VEHICLE_TYPES } from './vehicles.js';
import { WEAPONS } from './weapons.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(game) {
    this.game = game;
    this.modal = null;
    this.toasts = [];
    this.bubbleEls = new Map();
    this.waypoint = null;
    this._buildMapImage();
    this.mini = $('minimap').getContext('2d');
    this.big = $('bigmap').getContext('2d');
    $('chatInput').addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { const t = e.target.value.trim(); if (t) game.mp.sendChat(t); e.target.value = ''; this.closeChat(); }
      if (e.key === 'Escape') this.closeChat();
    });
  }

  get open() { return !!this.modal; }

  // ------------- HUD -------------
  update(dt) {
    const g = this.game, p = g.player, e = g.env;
    const bar = (id, v) => { $(id).style.width = clamp(v, 0, 100) + '%'; };
    bar('hpBar', p.health); bar('foodBar', p.hunger); bar('waterBar', p.thirst); bar('stBar', p.stamina);
    $('hpBar').style.background = p.health < 30 ? '#e53935' : '#43a047';
    $('money').textContent = fmtMoney(g.economy.money);
    $('stars').textContent = '★★★★★'.slice(0, g.police.wanted) + '☆☆☆☆☆'.slice(0, 5 - g.police.wanted);
    $('stars').style.color = g.police.wanted ? (Math.floor(g.time * 3) % 2 ? '#ff5252' : '#448aff') : '#666';
    $('clock').textContent = `${e.timeString()}  ·  ${SEASON_NAME[e.season]} ${e.day}. gün  ·  ${WEATHER_NAME[e.weather]}  ·  Rüzgâr ${Math.round(e.windSpeedKmh())} km/sa`;
    const status = [];
    if (p.bleeding > 0) status.push('🩸 Kanama');
    if (p.legInjury > 0.2) status.push('🦵 Bacak yaralı');
    if (p.painkiller > 0) status.push('💊 Ağrı kesici');
    if (p.hunger < 20) status.push('🍞 Açsın');
    if (p.thirst < 20) status.push('💧 Susadın');
    if (p.swimming) status.push('🏊 Yüzüyorsun');
    if (g.indoor) status.push('🏠 ' + g.indoor.name);
    if (g.economy.inv.package) status.push('📦 Paket');
    $('status').textContent = status.join('   ');
    // araç HUD'u
    if (p.vehicle) {
      const v = p.vehicle;
      $('vehHud').style.display = 'block';
      $('speed').textContent = Math.round(v.speed * 3.6);
      $('vehName').textContent = `${v.T.name} · ${['Çim', 'Çamur', 'Kaya', 'Kum', 'Asfalt', 'Toprak', 'Kar', 'Beton', 'Su'][v.surf ?? 0]}${v.airborne ? ' · HAVADA!' : ''}`;
      $('vehHp').style.width = (v.hp / v.T.hp * 100) + '%';
      $('weapon').textContent = '';
    } else {
      $('vehHud').style.display = 'none';
      $('weapon').textContent = g.weapons.ammoText();
    }
    $('crosshair').style.display = p.vehicle || g.weapons.aim > 0.9 && g.weapons.def.scope ? 'none' : 'block';
    $('scope').style.display = !p.vehicle && g.weapons.def.scope && g.weapons.aim > 0.9 ? 'block' : 'none';
    // görevler
    const q = g.economy.quests;
    $('quests').innerHTML = q.length ? '<b>Görevler</b><br>' + q.map((x) => `• ${x.text} <span style="color:#ffd54f">${fmtMoney(x.reward)}</span>`).join('<br>') : '';
    // yarış
    if (g.race.active) { $('raceHud').style.display = 'block'; $('raceHud').innerHTML = g.race.hudText(); } else $('raceHud').style.display = 'none';
    // tutuklama
    $('arrest').style.display = g.police.arrestT > 0 ? 'block' : 'none';
    $('arrestBar').style.width = (g.police.arrestT / 2.5 * 100) + '%';
    // hasar ekranı
    this.hurtA = Math.max(0, (this.hurtA || 0) - dt * 1.5);
    const low = p.health < 25 ? 0.25 + Math.sin(g.time * 4) * 0.1 : 0;
    $('hurt').style.opacity = Math.max(this.hurtA, low);
    // toasts
    this.toasts = this.toasts.filter((t) => { t.t -= dt; if (t.t <= 0) { t.el.remove(); return false; } t.el.style.opacity = Math.min(1, t.t); return true; });
    this._minimap();
    this._bubbles();
    $('mpInfo').textContent = g.mp.connected ? `🌐 Çevrimiçi: ${g.mp.count + 1} oyuncu` : '🌐 Tek oyunculu';
  }

  prompt(text) { const el = $('prompt'); el.style.display = text ? 'block' : 'none'; if (text) el.innerHTML = text; }
  hurtFlash(n) { this.hurtA = Math.min(0.8, (this.hurtA || 0) + n / 40); }
  toast(text, sec = 4) {
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = text;
    $('toasts').prepend(el);
    this.toasts.push({ el, t: sec });
    if (this.toasts.length > 6) { const o = this.toasts.shift(); o.el.remove(); }
  }
  setWaypoint(x, z, name) { this.waypoint = x == null ? null : { x, z, name }; if (x != null) this.toast(`Haritada işaretlendi: ${name}`); }

  // ------------- Konuşma balonları -------------
  _bubbles() {
    const g = this.game, cam = g.camera, seen = new Set();
    const v = new THREE.Vector3();
    const speakers = [...g.npcs.list, ...g.mp.remoteList()];
    for (const n of speakers) {
      if (!n.say || n.dead) continue;
      const d = cam.position.distanceTo(n.pos);
      if (d > 30) continue;
      v.set(n.pos.x, n.pos.y + 2.2, n.pos.z).project(cam);
      if (v.z > 1) continue;
      seen.add(n);
      let el = this.bubbleEls.get(n);
      if (!el) { el = document.createElement('div'); el.className = 'bubble'; $('bubbles').appendChild(el); this.bubbleEls.set(n, el); }
      el.innerHTML = `<b>${n.name}</b><br>${n.say}`;
      el.style.left = ((v.x + 1) / 2 * innerWidth) + 'px';
      el.style.top = ((1 - v.y) / 2 * innerHeight) + 'px';
      el.style.opacity = clamp(1.4 - d / 25, 0.3, 1);
    }
    for (const [n, el] of this.bubbleEls) if (!seen.has(n)) { el.remove(); this.bubbleEls.delete(n); }
  }

  // ------------- Harita -------------
  _buildMapImage() {
    const S = 512, c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    const terr = this.game.terrain;
    const img = ctx.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -HALF + (i + 0.5) / S * MAP, z = -HALF + (j + 0.5) / S * MAP;
      const h = terr.heightAt(x, z), s = terr.surfaceAt(x, z);
      let col;
      if (h < 0) col = [40, 90, 140];
      else if (s === 4) col = [60, 60, 65];
      else if (s === 7) col = [140, 140, 135];
      else if (s === 1) col = [95, 70, 45];
      else if (s === 2) col = [120, 115, 110];
      else if (s === 3) col = [210, 190, 140];
      else if (s === 5) col = [150, 120, 80];
      else if (s === 6 || h > 145) col = [235, 238, 245];
      else { const k = clamp(h / 150, 0, 1); col = [70 + k * 40, 120 - k * 20, 50 + k * 20]; }
      const shade = clamp(1 + (terr.heightAt(x - 3, z - 3) - h) * 0.05, 0.6, 1.3);
      const o = (j * S + i) * 4;
      img.data[o] = col[0] * shade; img.data[o + 1] = col[1] * shade; img.data[o + 2] = col[2] * shade; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    this.mapImg = c;
  }
  w2m(x, z, S) { return [(x + HALF) / MAP * S, (z + HALF) / MAP * S]; }
  _markers() {
    const g = this.game, c = g.city, m = [];
    m.push({ x: c.hospital.x, z: c.hospital.z, icon: '✚', col: '#e53935', name: 'Hastane' });
    m.push({ x: c.police.x, z: c.police.z, icon: '★', col: '#1e88e5', name: 'Polis' });
    m.push({ x: c.dealer.x, z: c.dealer.z, icon: '🚗', col: '#ffd600', name: 'Oto galeri' });
    m.push({ x: c.cabin.x, z: c.cabin.z, icon: '⌂', col: '#a1887f', name: 'Av kulübesi' });
    m.push({ x: c.raceStart.x, z: c.raceStart.z, icon: '🏁', col: '#fff', name: 'Yarış pisti' });
    for (const it of c.interactables) {
      if (it.type !== 'shop') continue;
      const icons = { market: ['🛒', '#c0392b', 'Market'], eczane: ['💊', '#2e7d32', 'Eczane'], kafe: ['☕', '#8d6e63', 'Kafe'], silah: ['🔫', '#ff9800', 'Silahçı'], emlak: ['🏠', '#1b5e20', 'Emlakçı'], avpazari: ['🦌', '#ffcc80', 'Av pazarı'] }[it.data.shop];
      if (icons) m.push({ x: it.x, z: it.z, icon: icons[0], col: icons[1], name: icons[2] });
    }
    for (const h of c.houses) if (g.economy.houses[h.id]) m.push({ x: h.x, z: h.z, icon: '⌂', col: '#66bb6a', name: h.name + ' (senin)' });
    for (const id in g.economy.businesses) { const s = c.shopsForSale.find((x) => x.id === id); m.push({ x: s.x, z: s.z, icon: '$', col: '#66bb6a', name: g.economy.businesses[id].name }); }
    for (const v of g.vehicles) if (v.owner === 'player' && v !== g.player.vehicle) m.push({ x: v.pos.x, z: v.pos.z, icon: '▣', col: '#4fc3f7', name: v.T.name });
    for (const r of g.mp.remoteList()) m.push({ x: r.pos.x, z: r.pos.z, icon: '●', col: '#e040fb', name: r.name });
    for (const u of g.police.units) m.push({ x: u.pos.x, z: u.pos.z, icon: '●', col: Math.floor(g.time * 4) % 2 ? '#f44336' : '#2196f3', name: 'Polis' });
    if (this.waypoint) m.push({ x: this.waypoint.x, z: this.waypoint.z, icon: '◆', col: '#ffeb3b', name: this.waypoint.name });
    return m;
  }
  _minimap() {
    const g = this.game, ctx = this.mini, S = 200;
    const pp = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
    const yaw = g.player.vehicle ? g.player.vehicle.yaw : g.player.yaw;
    const zoom = g.player.vehicle ? 2.2 : 3.2; // piksel/metre * (512/1600)
    ctx.save();
    ctx.clearRect(0, 0, S, S);
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); ctx.clip();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(yaw);
    const [mx, my] = this.w2m(pp.x, pp.z, 512);
    ctx.scale(zoom, zoom);
    ctx.drawImage(this.mapImg, -mx, -my);
    ctx.restore();
    // işaretler
    ctx.save(); ctx.translate(S / 2, S / 2);
    const k = zoom * 512 / MAP;
    for (const m of this._markers()) {
      let dx = (m.x - pp.x) * k, dz = (m.z - pp.z) * k;
      const cs = Math.cos(yaw), sn = Math.sin(yaw);
      let rx = dx * cs - dz * sn, rz = dx * sn + dz * cs;
      const d = Math.hypot(rx, rz);
      if (d > S / 2 - 10) { rx = rx / d * (S / 2 - 10); rz = rz / d * (S / 2 - 10); }
      ctx.fillStyle = m.col; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(m.icon, rx, rz);
    }
    // oyuncu oku
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(0, 3); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); ctx.stroke();
    // kuzey işareti
    ctx.fillStyle = '#ff5252'; ctx.font = 'bold 12px sans-serif';
    ctx.fillText('K', S / 2 + Math.sin(yaw) * (S / 2 - 12), S / 2 - Math.cos(yaw) * (S / 2 - 12));
  }
  toggleMap() {
    const el = $('bigmapWrap');
    if (el.style.display === 'block') { el.style.display = 'none'; this.modal = null; this.game.lockPointer(); return; }
    this.modal = 'map'; el.style.display = 'block'; document.exitPointerLock();
    const ctx = this.big, S = 760;
    ctx.drawImage(this.mapImg, 0, 0, S, S);
    const k = S / MAP;
    ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const m of this._markers()) {
      const [x, y] = this.w2m(m.x, m.z, S);
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x - 9, y - 9, 18, 18);
      ctx.fillStyle = m.col; ctx.fillText(m.icon, x, y);
      ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif'; ctx.fillText(m.name, x, y + 14); ctx.font = 'bold 15px sans-serif';
    }
    const pp = this.game.player.vehicle ? this.game.player.vehicle.pos : this.game.player.pos;
    const [px, py] = this.w2m(pp.x, pp.z, S);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#000'; ctx.fillText('S', px, py);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 18px sans-serif';
    ctx.fillText('Kuzey Dağları (av bölgesi)', S / 2, 80); ctx.fillText('Deniz', S / 2, S - 40); ctx.fillText('Göl', (LAKE.x + HALF) * k, (LAKE.z + HALF) * k - 40); ctx.fillText('Şehir', (CITY.x0 + CITY.x1 + MAP) / 2 * k, (CITY.z0 + HALF) * k - 12);
    void CITY_ROADS_X; void CITY_ROADS_Z; void ROADS; void TRACK;
    $('bigmap').onclick = (e) => {
      const r = e.target.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width * MAP - HALF, z = (e.clientY - r.top) / r.height * MAP - HALF;
      this.setWaypoint(x, z, 'İşaret');
      this.toggleMap(); this.toggleMap();
    };
  }

  // ------------- Pencereler -------------
  _openModal(html) {
    this.closeModal(true);
    const el = $('modal'); el.innerHTML = html; el.style.display = 'block';
    this.modal = 'modal';
    document.exitPointerLock();
    this.game.audio.ui();
  }
  closeModal(silent) {
    $('modal').style.display = 'none'; $('modal').innerHTML = '';
    const was = this.modal; this.modal = null;
    if (!silent && was) this.game.lockPointer();
  }
  dialog({ title, text, options }) {
    const html = `<div class="win"><h2>${title}</h2><p>${text}</p><div class="opts">${options.map((o, i) => `<button data-i="${i}" ${o.color !== undefined ? `style="border-left:14px solid #${o.color.toString(16).padStart(6, '0')}"` : ''}>${i + 1}. ${o.label}</button>`).join('')}</div></div>`;
    this._openModal(html);
    this._dialogOpts = options;
    $('modal').querySelectorAll('button').forEach((b) => b.onclick = () => { const r = options[+b.dataset.i].action(); if (r) this.closeModal(); });
  }
  shop(title, intro, items) {
    const rows = items.map((it, i) => it.header ? `<tr class="hdr"><td colspan="3">${it.header}</td></tr>` :
      `<tr class="${it.disabled ? 'dis' : ''}"><td><b>${it.label}</b><br><small>${it.info || ''}</small></td><td class="pr">${it.price ? (it.sell ? '+' : '') + fmtMoney(it.price) : ''}</td><td><button data-i="${i}" ${it.disabled ? 'disabled' : ''}>${it.sell ? 'Sat' : it.price ? 'Al' : 'Seç'}</button></td></tr>`).join('');
    this._openModal(`<div class="win wide"><h2>${title}</h2><p>${intro}</p><p class="money">Paran: ${fmtMoney(this.game.economy.money)}</p><div class="scroll"><table>${rows}</table></div><button class="close">Kapat (Esc)</button></div>`);
    $('modal').querySelectorAll('button[data-i]').forEach((b) => b.onclick = () => { items[+b.dataset.i].buy(); const m = $('modal').querySelector('.money'); if (m) m.textContent = 'Paran: ' + fmtMoney(this.game.economy.money); });
    $('modal').querySelector('.close').onclick = () => this.closeModal();
  }
  inventory() {
    const g = this.game, inv = g.economy.inv;
    const items = [];
    items.push({ header: 'YİYECEK VE İÇECEK' });
    for (const id in inv.food) items.push({ label: `${FOOD[id].name} ×${inv.food[id]}`, info: [FOOD[id].hunger && `açlık +${FOOD[id].hunger}`, FOOD[id].thirst && `susuzluk +${FOOD[id].thirst}`].filter(Boolean).join(', '), price: 0, buy: () => { g.economy.useFood(id); this.inventory(); } });
    items.push({ header: 'İLAÇLAR' });
    for (const id in inv.meds) items.push({ label: `${MEDS[id].name} ×${inv.meds[id]}`, info: MEDS[id].desc, price: 0, buy: () => { g.economy.useMed(id); this.inventory(); } });
    items.push({ header: 'AV ÜRÜNLERİ (pazarda sat)' });
    for (const id in inv.game) items.push({ label: `${id} ×${inv.game[id]}`, info: '', price: 0, disabled: true, buy: () => {} });
    items.push({ header: 'SİLAHLAR VE CEPHANE' });
    for (const w of inv.weapons) items.push({ label: (w === g.weapons.current ? '▶ ' : '') + WEAPONS[w].name, info: `tuş ${WEAPONS[w].slot}`, price: 0, buy: () => { g.weapons.select(w); this.closeModal(); } });
    items.push({ label: 'Cephane: ' + Object.entries(inv.ammo).map(([k, v]) => `${k}: ${v}`).join(', '), disabled: true, price: 0, buy: () => {} });
    if (inv.armor) items.push({ label: 'Çelik yelek (giyili)', disabled: true, price: 0, buy: () => {} });
    this.shop('Envanter', `Para: ${fmtMoney(g.economy.money)} · Avlanan: ${g.stats.hunted} · Tamamlanan görev: ${g.stats.quests}`, items);
  }
  phone() {
    const g = this.game, e = g.economy;
    const items = [{ header: 'ARAÇLARIM (çağır: yanına getirilir, 200 ₺)' }];
    const mine = g.vehicles.filter((v) => v.owner === 'player');
    if (!mine.length) items.push({ label: 'Henüz aracın yok. Oto galeriden alabilirsin.', disabled: true, price: 0, buy: () => {} });
    for (const v of mine) items.push({ label: `${v.T.name} – %${Math.round(v.hp / v.T.hp * 100)}${v.sunk ? ' (suda)' : ''}`, info: `${Math.round(v.pos.distanceTo(g.player.pos))} m uzakta`, price: 200, buy: () => { if (e.pay(200, 'Vale')) { g.deliverVehicle(v); this.closeModal(); } } });
    items.push({ header: 'İŞLETMELERİM VE MÜLKLERİM' });
    for (const id in e.businesses) { const b = e.businesses[id]; items.push({ label: `${b.name}: kasa ${fmtMoney(b.till)}, stok ${b.stock}, ${b.rating.toFixed(1)}★`, info: 'yönetmek için dükkâna git', price: 0, disabled: true, buy: () => {} }); }
    for (const id in e.houses) { const h = g.city.houses.find((x) => x.id === id); items.push({ label: `${h.name}${e.houses[id].rented ? ' (kirada)' : ''}`, info: 'haritada işaretle', price: 0, buy: () => { this.setWaypoint(h.x, h.z, h.name); this.closeModal(); } }); }
    for (const id in e.plots) { const pl = e.plots[id]; items.push({ label: `Arsa ${id.replace('arsa', '#')}: ${pl.build ? (pl.done ? 'bina hazır' : `inşaat %${Math.round(pl.progress * 100)}`) : 'boş'}`, info: '', price: 0, disabled: true, buy: () => {} }); }
    items.push({ header: 'HİZMETLER' });
    items.push({ label: 'Taksi çağır (haritadaki işarete)', info: this.waypoint ? `işaret: ${this.waypoint.name}` : 'önce haritada (M) bir yere tıkla', price: 400, disabled: !this.waypoint, buy: () => { if (e.pay(400, 'Taksi')) { g.teleportPlayer(this.waypoint.x, this.waypoint.z); this.closeModal(); } } });
    items.push({ label: 'Ambulans çağır (hastaneye git)', info: 'can düşükse', price: 300, buy: () => { if (e.pay(300, 'Ambulans')) { g.teleportPlayer(g.city.hospital.x, g.city.hospital.z); this.closeModal(); } } });
    items.push({ label: 'Oyunu kaydet', price: 0, info: 'evin yoksa da kaydedebilirsin', buy: () => e.save() });
    items.push({ label: 'İstatistikler', price: 0, info: `Av: ${g.stats.hunted} · Av geliri: ${fmtMoney(g.stats.earnedHunting)} · İşletme: ${fmtMoney(g.stats.earnedBusiness)} · Emlak: ${fmtMoney(g.stats.earnedRealEstate)} · En iyi tur: ${g.stats.bestLap ? g.stats.bestLap.toFixed(2) + ' sn' : '-'}`, disabled: true, buy: () => {} });
    this.shop('📱 Telefon', 'Araçlarını çağır, mülklerini takip et.', items);
  }
  settings() {
    const g = this.game;
    this._openModal(`<div class="win"><h2>Ayarlar</h2>
      <label>Fare hassasiyeti <input id="sSens" type="range" min="0.5" max="4" step="0.1" value="${g.sens}"></label>
      <label>Ses <input id="sVol" type="range" min="0" max="1" step="0.05" value="${g.audio.volume}"></label>
      <label>Grafik kalitesi <select id="sQ"><option value="0">Düşük</option><option value="1">Orta</option><option value="2">Yüksek</option></select></label>
      <label>Mevsim <select id="sSeason"><option value="ilkbahar">İlkbahar</option><option value="yaz">Yaz</option><option value="sonbahar">Sonbahar</option><option value="kis">Kış</option></select></label>
      <label>Hava <select id="sWeather"><option value="acik">Açık</option><option value="bulutlu">Bulutlu</option><option value="yagmur">Yağmur</option><option value="firtina">Fırtına</option><option value="kar">Kar</option><option value="sis">Sis</option></select></label>
      <label>Saat <input id="sTime" type="range" min="0" max="23.9" step="0.1" value="${g.env.time}"></label>
      <div class="opts"><button id="sSave">Kaydet</button><button id="sClose">Kapat</button><button id="sReset">Yeni oyun (kaydı sil)</button></div></div>`);
    $('sQ').value = g.quality; $('sSeason').value = g.env.season; $('sWeather').value = g.env.weather;
    $('sSens').oninput = (e) => { g.sens = +e.target.value; try { localStorage.setItem('sens', g.sens); } catch { /* yok */ } };
    $('sVol').oninput = (e) => g.audio.setVolume(+e.target.value);
    $('sQ').onchange = (e) => g.setQuality(+e.target.value);
    $('sSeason').onchange = (e) => g.env.setSeason(e.target.value);
    $('sWeather').onchange = (e) => g.env.setWeather(e.target.value);
    $('sTime').oninput = (e) => { g.env.time = +e.target.value; };
    $('sSave').onclick = () => g.economy.save();
    $('sClose').onclick = () => this.closeModal();
    $('sReset').onclick = () => this.dialog({ title: 'Kaydı sil', text: 'Kayıt silinsin ve oyun baştan başlasın mı?', options: [{ label: 'Evet, sil', action: () => { try { localStorage.removeItem('acikdunya_kayit_v1'); } catch { /* yok */ } location.reload(); return true; } }, { label: 'Vazgeç', action: () => true }] });
  }
  death(cause, bill) {
    this._openModal(`<div class="win"><h2 style="color:#e53935">Bayıldın</h2><p>Sebep: ${cause}. Ambulans seni hastaneye götürdü.</p><p>Hastane faturası: ${fmtMoney(bill)}</p><div class="opts"><button id="dOk">Devam et</button></div></div>`);
    $('dOk').onclick = () => this.closeModal();
  }
  openChat() { $('chatInput').style.display = 'block'; $('chatInput').focus(); this.modal = 'chat'; document.exitPointerLock(); }
  closeChat() { $('chatInput').style.display = 'none'; $('chatInput').blur(); this.modal = null; this.game.lockPointer(); }
  chatLine(name, text) {
    const el = document.createElement('div'); el.textContent = `${name}: ${text}`;
    $('chatLog').appendChild(el);
    while ($('chatLog').children.length > 8) $('chatLog').firstChild.remove();
    setTimeout(() => el.remove(), 30000);
  }
  handleKey(code) {
    // diyaloglarda sayı tuşları
    if (this.modal === 'modal' && this._dialogOpts && /^Digit[1-9]$/.test(code) && document.activeElement?.tagName !== 'INPUT') {
      const i = +code.slice(5) - 1; const b = $('modal').querySelector(`button[data-i="${i}"]`); if (b) b.click();
    }
  }
}
export { VEHICLE_TYPES };
