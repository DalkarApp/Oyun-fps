// Ekonomi: para, envanter, dükkânlar (market, eczane, kafe, silahçı, galeri, hastane, polis, av pazarı,
// av kulübesi, emlakçı), işletmeler (kendi kafeni/marketini aç), emlak alım-satım ve kiralama,
// arsa alıp inşaat yapma, görevler ve kayıt sistemi.
import * as THREE from 'three';
import { WEAPONS, AMMO } from './weapons.js';
import { VEHICLE_TYPES, SHOP_VEHICLES } from './vehicles.js';
import { ANIMALS } from './characters.js';
import { fmtMoney, rand, pick, clamp } from './util.js';
import { CITY } from './world/terrain.js';

export const FOOD = {
  ekmek: { name: 'Ekmek', price: 15, hunger: 25, thirst: -3 },
  simit: { name: 'Simit', price: 10, hunger: 15 },
  peynir: { name: 'Beyaz peynir', price: 60, hunger: 30 },
  elma: { name: 'Elma', price: 8, hunger: 10, thirst: 5 },
  muz: { name: 'Muz', price: 12, hunger: 12, stamina: 10 },
  cikolata: { name: 'Çikolata', price: 25, hunger: 15, stamina: 30 },
  sandvic: { name: 'Sandviç', price: 45, hunger: 40 },
  konserve: { name: 'Ton balığı konserve', price: 40, hunger: 35 },
  su: { name: 'Su (1,5 L)', price: 10, thirst: 40 },
  ayran: { name: 'Ayran', price: 15, thirst: 30, hunger: 5 },
  kola: { name: 'Kola', price: 25, thirst: 25, stamina: 20 },
  meyvesuyu: { name: 'Meyve suyu', price: 20, thirst: 30, hunger: 5 },
  // pişmiş av etleri (kulübede ya da evde pişirilebilir)
  kebap: { name: 'Pişmiş et', price: 0, hunger: 60 },
};
export const MEDS = {
  bandaj: { name: 'Bandaj', price: 60, desc: 'Kanamayı durdurur', use: (p) => { p.bleeding = 0; p.health = Math.min(100, p.health + 5); } },
  agrikesici: { name: 'Ağrı kesici', price: 80, desc: '+10 can, 2 dk topallamayı azaltır', use: (p) => { p.health = Math.min(100, p.health + 10); p.painkiller = 120; } },
  atel: { name: 'Atel', price: 150, desc: 'Bacak yaralanmasını iyileştirir', use: (p) => { p.legInjury = 0; } },
  ilkyardim: { name: 'İlk yardım çantası', price: 350, desc: '+50 can, kanama ve yaralanmayı azaltır', use: (p) => { p.health = Math.min(100, p.health + 50); p.bleeding = 0; p.legInjury *= 0.4; } },
  vitamin: { name: 'Vitamin', price: 50, desc: 'Dayanıklılık dolar', use: (p) => { p.stamina = 100; } },
};
export const CAFE_MENU = {
  cay: { name: 'Çay', price: 10, thirst: 20, stamina: 10 },
  turkkahvesi: { name: 'Türk kahvesi', price: 35, thirst: 10, stamina: 35 },
  latte: { name: 'Latte', price: 55, thirst: 25, stamina: 30 },
  cheesecake: { name: 'Fıstıklı cheesecake', price: 75, hunger: 30 },
  tost: { name: 'Kaşarlı tost', price: 50, hunger: 35 },
  limonata: { name: 'Ev yapımı limonata', price: 40, thirst: 45 },
};
export const PELT_PRICES = {};
for (const k in ANIMALS) {
  const base = { geyik: 450, yabandomuzu: 380, tavsan: 120, ayi: 1800, kurt: 700 }[k];
  PELT_PRICES[ANIMALS[k].meat] = Math.round(base * 0.5);
  PELT_PRICES[ANIMALS[k].pelt] = base;
}
export const BUILD_TYPES = {
  ev: { name: 'Müstakil ev', cost: 40000, hours: 8, value: 95000, h: 4, w: 0.6 },
  villa: { name: 'Villa', cost: 90000, hours: 14, value: 205000, h: 6, w: 0.85 },
  dukkan: { name: 'Dükkân binası', cost: 60000, hours: 10, value: 135000, h: 5, w: 0.8 },
  apartman: { name: 'Apartman', cost: 130000, hours: 22, value: 290000, h: 18, w: 0.8 },
};

export class Economy {
  constructor(game) {
    this.game = game;
    this.money = 2500;
    this.inv = { food: { ekmek: 2, su: 2 }, meds: { bandaj: 1 }, game: {}, weapons: ['yumruk', 'bicak', 'tabanca'], ammo: { '9mm': 36 }, armor: 0, package: null };
    this.ownedVehicles = [];   // {id,type,color}
    this.houses = {};          // id -> {rented}
    this.plots = {};           // id -> {build, progress, done, rented}
    this.businesses = {};      // dükkan id -> {type, stock, price, staff, till, rating}
    this.quests = [];
    this.marketIndex = 1.0;    // emlak piyasası
    this.lastDay = 1;
    this.hourAcc = 0;
  }

  canAfford(n) { return this.money >= n; }
  pay(n, what = '') {
    if (this.money < n) { this.game.ui.toast(`Yeterli paran yok! (${fmtMoney(n)} gerekli)`); this.game.audio.empty(); return false; }
    this.money -= n; this.game.audio.cash(); if (what) this.game.ui.toast(`${what} – ${fmtMoney(n)} ödendi`); return true;
  }
  earn(n, what = '') { this.money += n; this.game.audio.cash(); if (what) this.game.ui.toast(`+${fmtMoney(n)} ${what}`); }
  addItem(cat, id, n = 1) { this.inv[cat][id] = (this.inv[cat][id] || 0) + n; }
  removeItem(cat, id, n = 1) { if ((this.inv[cat][id] || 0) < n) return false; this.inv[cat][id] -= n; if (this.inv[cat][id] <= 0) delete this.inv[cat][id]; return true; }

  eat(id, source = FOOD) {
    const f = source[id], p = this.game.player;
    if (f.hunger) p.hunger = clamp(p.hunger + f.hunger, 0, 100);
    if (f.thirst) p.thirst = clamp(p.thirst + f.thirst, 0, 100);
    if (f.stamina) p.stamina = clamp(p.stamina + f.stamina, 0, 100);
    p.health = Math.min(100, p.health + 2);
    this.game.audio.click(300, 0.1, 0.1);
    this.game.ui.toast(`${f.name} afiyetle yendi/içildi.`);
  }
  useFood(id) { if (this.removeItem('food', id)) this.eat(id); }
  useMed(id) { if (this.removeItem('meds', id)) { MEDS[id].use(this.game.player); this.game.ui.toast(`${MEDS[id].name} kullanıldı.`); this.game.audio.click(500, 0.08, 0.1); } }

  // Saatlik işlemler: işletme geliri, kira, inşaat ilerlemesi, piyasa
  tick(dtGameHours) {
    const g = this.game;
    this.hourAcc += dtGameHours;
    if (this.hourAcc < 0.25) return;
    const h = this.hourAcc; this.hourAcc = 0;
    const hour = g.env.time;
    // işletmeler
    for (const id in this.businesses) {
      const b = this.businesses[id];
      const open = hour > 7 && hour < 23;
      if (!open || b.stock <= 0) continue;
      const peak = b.type === 'kafe' ? (hour > 8 && hour < 11 || hour > 15 && hour < 20 ? 1.6 : 1) : (hour > 17 && hour < 21 ? 1.5 : 1);
      const weather = g.env.rainAmt > 0.4 ? (b.type === 'kafe' ? 1.2 : 0.8) : 1;
      const priceF = [1.5, 1, 0.6][b.price];
      const customers = Math.round(rand(2, 5) * h * Math.sqrt(b.staff + 1) * peak * weather * priceF * (0.6 + b.rating * 0.1));
      const sold = Math.min(customers, b.stock);
      const margin = (b.type === 'kafe' ? 28 : 18) * [0.7, 1, 1.5][b.price];
      b.stock -= sold;
      b.till += sold * margin;
      b.served = (b.served || 0) + sold;
      b.rating = clamp(b.rating + (b.staff > 0 ? 0.01 : -0.005) * h + (b.price === 2 ? -0.01 : b.price === 0 ? 0.01 : 0), 1, 5);
      b.wages = (b.wages || 0) + b.staff * 45 * h;
      if (b.stock <= 0) g.ui.toast(`${b.name}: Stok bitti! İşletmene gidip stok almalısın.`);
    }
    // gün değişimi
    if (g.env.day !== this.lastDay) {
      this.lastDay = g.env.day;
      this.marketIndex = clamp(this.marketIndex + rand(-0.08, 0.1), 0.8, 1.4);
      let rent = 0;
      for (const id in this.houses) if (this.houses[id].rented) { const hs = g.city.houses.find((x) => x.id === id); rent += hs.price * 0.012; }
      for (const id in this.plots) if (this.plots[id].done && this.plots[id].rented) rent += BUILD_TYPES[this.plots[id].build].value * 0.012;
      let wages = 0;
      for (const id in this.businesses) { wages += this.businesses[id].wages || 0; this.businesses[id].wages = 0; }
      if (rent > 0) this.earn(Math.round(rent), 'kira geliri');
      if (wages > 0) { this.money -= Math.round(wages); g.ui.toast(`Personel maaşları ödendi: -${fmtMoney(wages)}`); }
      g.ui.toast(`Yeni gün! Emlak piyasa endeksi: ${(this.marketIndex * 100).toFixed(0)}`);
    }
    // inşaat
    for (const id in this.plots) {
      const pl = this.plots[id];
      if (pl.build && !pl.done) {
        pl.progress = Math.min(1, pl.progress + h / BUILD_TYPES[pl.build].hours);
        g.constructionVisual(id);
        if (pl.progress >= 1) { pl.done = true; g.ui.toast(`İnşaat tamamlandı: ${BUILD_TYPES[pl.build].name}! Emlakçıdan satabilir veya kiraya verebilirsin.`, 6); g.constructionVisual(id); }
      }
    }
  }

  // ---------------- Dükkân pencereleri ----------------
  openShop(kind) {
    const g = this.game, ui = g.ui;
    const sellAll = (mult) => {
      this.checkQuests(); // önce sipariş görevleri teslim edilir
      let total = 0;
      for (const id in this.inv.game) { total += (PELT_PRICES[id] || 50) * this.inv.game[id] * mult; }
      if (total <= 0) { ui.toast('Satacak avın yok. Dağlara git, avlan!'); return; }
      this.inv.game = {}; this.earn(Math.round(total), 'av satışı');
      g.stats.earnedHunting += Math.round(total);
    };
    switch (kind) {
      case 'market': {
        const items = Object.entries(FOOD).filter(([, f]) => f.price > 0).map(([id, f]) => ({ label: `${f.name}`, price: f.price, info: [f.hunger && `açlık +${f.hunger}`, f.thirst && `susuzluk +${f.thirst}`, f.stamina && `enerji +${f.stamina}`].filter(Boolean).join(', '), buy: () => { if (this.pay(f.price)) { this.addItem('food', id); ui.toast(`${f.name} çantana eklendi. (I: envanter)`); } } }));
        ui.shop('Market', 'Kasiyer Ayşe: "Hoş geldiniz! Aldıklarınızı envanterden (I) yiyip içebilirsiniz."', items);
        break;
      }
      case 'eczane': {
        const items = Object.entries(MEDS).map(([id, m]) => ({ label: m.name, price: m.price, info: m.desc, buy: () => { if (this.pay(m.price)) this.addItem('meds', id); } }));
        ui.shop('Eczane', 'Eczacı Selim: "Geçmiş olsun! İlaçları envanterden kullanabilirsiniz."', items);
        break;
      }
      case 'kafe': {
        const items = Object.entries(CAFE_MENU).map(([id, m]) => ({ label: m.name, price: m.price, info: 'Hemen servis edilir', buy: () => { if (this.pay(m.price)) this.eat(id, CAFE_MENU); } }));
        ui.shop('Kafe Köşe', 'Barista Can: "Ne alırsınız? Siparişiniz hemen geliyor."', items);
        break;
      }
      case 'silah': {
        const items = [];
        for (const [id, w] of Object.entries(WEAPONS)) {
          if (!w.price) continue;
          const own = this.inv.weapons.includes(id);
          items.push({ label: w.name + (own ? ' (sende var)' : ''), price: own ? 0 : w.price, info: w.melee ? `hasar ${w.dmg}` : `hasar ${w.dmg}${w.pellets ? '×' + w.pellets : ''}, menzil ${w.range} m, şarjör ${w.mag}`, disabled: own, buy: () => { if (this.pay(w.price, w.name)) { this.inv.weapons.push(id); g.weapons.select(id); } } });
        }
        for (const [id, a] of Object.entries(AMMO)) items.push({ label: a.name, price: a.price, info: 'cephane', buy: () => { if (this.pay(a.price)) this.inv.ammo[id] = (this.inv.ammo[id] || 0) + a.n; } });
        items.push({ label: 'Çelik yelek' + (this.inv.armor ? ' (giyili)' : ''), price: 4000, info: 'Alınan hasarı %50 azaltır', disabled: this.inv.armor > 0, buy: () => { if (this.pay(4000, 'Çelik yelek')) this.inv.armor = 1; } });
        ui.shop('Avcı Silah', 'Silahçı Rıza: "Av için av tüfeği, şehir için tabanca. Cephaneyi unutma!"', items);
        break;
      }
      case 'galeri': {
        const items = SHOP_VEHICLES.map((t) => {
          const T = VEHICLE_TYPES[t];
          return { label: T.name, price: T.price, info: `${T.awd ? '4x4' : 'arkadan itiş'}, azami ${Math.round(T.maxSpeed * 3.6)} km/sa${T.clearance > 0.6 ? ', arazi canavarı' : T.clearance < 0.35 ? ', sadece asfalt' : ''}`, buy: () => this.chooseColorAndBuy(t) };
        });
        const near = g.nearestOwnedVehicle(40);
        items.push({ label: 'Araç tamiri (yakındaki aracın)', price: 800, info: near ? `${near.T.name}: %${Math.round(near.hp / near.T.hp * 100)}` : 'Yakında aracın yok', disabled: !near, buy: () => { if (near && this.pay(800, 'Tamir')) { near.hp = near.T.hp; near.dead = false; near.sunk = false; } } });
        items.push({ label: 'Oto yıkama', price: 100, info: 'Çamuru temizler', disabled: !near, buy: () => { if (near && this.pay(100, 'Yıkama')) near.dirt = 0; } });
        ui.shop('Oto Galeri', 'Galerici Murat: "4x4 alırsan dağa çıkarsın, spor araba alırsan pistte uçarsın. Aldığın araç hemen dışarıda!"', items);
        break;
      }
      case 'hastane': {
        const p = g.player;
        const cost = Math.round(100 + (100 - p.health) * 8 + p.bleeding * 300 + p.legInjury * 600);
        ui.shop('Hastane', `Dr. Elif: "Sağlığınız: %${Math.round(p.health)}${p.bleeding > 0 ? ', kanaman var' : ''}${p.legInjury > 0.1 ? ', bacağın yaralı' : ''}."`, [
          { label: 'Tam tedavi', price: cost, info: 'Can %100, kanama ve yaralanma iyileşir', buy: () => { if (this.pay(cost, 'Tedavi')) { p.health = 100; p.bleeding = 0; p.legInjury = 0; } } },
          { label: 'Check-up', price: 50, info: 'Durumunu öğren', buy: () => { if (this.pay(50)) ui.toast(`Açlık %${Math.round(p.hunger)}, susuzluk %${Math.round(p.thirst)}, dayanıklılık %${Math.round(p.stamina)}`); } },
        ]);
        break;
      }
      case 'polis': {
        const w = g.police.wanted;
        const fine = w * 2000;
        ui.shop('Polis Merkezi', w ? `Komiser Kemal: "Aranıyorsun! ${fine.toLocaleString('tr-TR')} ₺ ceza öde, dosyanı kapatalım."` : 'Komiser Kemal: "Hakkında kayıt yok. İyi günler."', [
          { label: 'Cezayı öde', price: fine, info: w ? '★'.repeat(w) : 'Ceza yok', disabled: !w, buy: () => { if (this.pay(fine, 'Ceza')) g.police.clear(); } },
        ]);
        break;
      }
      case 'avpazari': case 'kulube': {
        this.checkQuests();
        const mult = kind === 'kulube' ? 0.8 : 1;
        const items = [];
        let total = 0;
        for (const id in this.inv.game) { const pr = Math.round((PELT_PRICES[id] || 50) * mult); total += pr * this.inv.game[id]; items.push({ label: `${id} ×${this.inv.game[id]}`, price: pr, info: 'adet fiyatı', sell: true, buy: () => { this.inv.game[id]--; if (this.inv.game[id] <= 0) delete this.inv.game[id]; this.earn(pr); g.stats.earnedHunting += pr; this.openShop(kind); } }); }
        items.unshift({ label: 'HEPSİNİ SAT', price: total, info: total ? 'tüm av ürünleri' : 'satacak avın yok', sell: true, disabled: !total, buy: () => { sellAll(mult); this.openShop(kind); } });
        if (kind === 'kulube') {
          items.push({ label: 'Av fişeği 7.62 (10)', price: 260, info: 'cephane', buy: () => { if (this.pay(260)) this.inv.ammo['7.62'] = (this.inv.ammo['7.62'] || 0) + 10; } });
          items.push({ label: 'Sandviç', price: 55, info: 'açlık +40', buy: () => { if (this.pay(55)) this.addItem('food', 'sandvic'); } });
          items.push({ label: 'Su', price: 15, info: 'susuzluk +40', buy: () => { if (this.pay(15)) this.addItem('food', 'su'); } });
          items.push({ label: 'Eti ocakta pişir', price: 0, info: 'çantadaki 1 eti pişmiş ete çevirir', disabled: !Object.keys(this.inv.game).some((k) => k.includes('eti')), buy: () => { const k = Object.keys(this.inv.game).find((x) => x.includes('eti')); if (k) { this.inv.game[k]--; if (!this.inv.game[k]) delete this.inv.game[k]; this.addItem('food', 'kebap'); ui.toast('Et pişti! Envanterden yiyebilirsin.'); this.openShop(kind); } } });
          items.push({ label: 'Kulübede dinlen (kaydet)', price: 0, info: '4 saat dinlen, oyunu kaydet', buy: () => { g.sleep(4); } });
        }
        ui.shop(kind === 'kulube' ? 'Av Kulübesi' : 'Av Pazarı', kind === 'kulube' ? 'Avcı Dede Bekir: "Şehirdeki kasap daha iyi fiyat verir ama yolu uzun. Burada %80 veririm."' : 'Kasap Osman: "Postlar ve etler için en iyi fiyat burada!"', items);
        break;
      }
      case 'emlak': this.openRealEstate(); break;
    }
  }

  chooseColorAndBuy(type) {
    const g = this.game, T = VEHICLE_TYPES[type];
    const colors = [['Kırmızı', 0xb71c1c], ['Siyah', 0x111111], ['Beyaz', 0xf5f5f5], ['Mavi', 0x0d47a1], ['Yeşil', 0x2e5d34], ['Sarı', 0xf2c200], ['Gri', 0x757575], ['Turuncu', 0xe65100]];
    g.ui.dialog({
      title: T.name, text: `Renk seçin. Fiyat: ${fmtMoney(T.price)}`,
      options: colors.map(([n, c]) => ({ label: n, color: c, action: () => { if (this.pay(T.price, T.name)) { g.buyVehicle(type, c); } return true; } })).concat([{ label: 'Vazgeç', action: () => true }]),
    });
  }

  openRealEstate() {
    const g = this.game, ui = g.ui, mi = this.marketIndex;
    const items = [];
    items.push({ header: `Piyasa endeksi: ${(mi * 100).toFixed(0)} (alış/satış fiyatlarını etkiler)` });
    items.push({ header: 'EVLER' });
    for (const h of g.city.houses) {
      const own = this.houses[h.id];
      const price = Math.round(h.price * mi);
      if (!own) items.push({ label: `${h.name}`, price, info: 'satın al (uyuma/kayıt noktası, kiraya verilebilir)', buy: () => { if (this.pay(price, h.name)) { this.houses[h.id] = { rented: false }; g.updateOwnership(); ui.toast(`${h.name} artık senin! Haritada ev simgesi var.`); this.openRealEstate(); } } });
      else {
        items.push({ label: `${h.name} (senin)${own.rented ? ' – kirada' : ''}`, price: Math.round(price * 0.95), sell: true, info: 'sat (%5 komisyon)', buy: () => { delete this.houses[h.id]; this.earn(Math.round(price * 0.95), h.name + ' satıldı'); g.updateOwnership(); this.openRealEstate(); } });
        items.push({ label: `  ↳ ${own.rented ? 'Kiracıyı çıkar' : 'Kiraya ver'}`, price: 0, info: `günlük ${fmtMoney(h.price * 0.012)} kira`, buy: () => { own.rented = !own.rented; this.openRealEstate(); } });
      }
    }
    items.push({ header: 'ARSALAR VE İNŞAAT' });
    for (const pl of g.city.plots) {
      const own = this.plots[pl.id];
      const price = Math.round(pl.price * mi);
      if (!own) items.push({ label: `Arsa ${pl.id.replace('arsa', '#')}`, price, info: 'satın al ve inşaat yap', buy: () => { if (this.pay(price, 'Arsa')) { this.plots[pl.id] = { build: null, progress: 0, done: false }; g.updateOwnership(); this.openRealEstate(); } } });
      else if (!own.build) {
        for (const [bid, b] of Object.entries(BUILD_TYPES)) items.push({ label: `  ↳ Arsa ${pl.id.replace('arsa', '#')}: ${b.name} inşa et`, price: b.cost, info: `${b.hours} oyun saati, değeri ≈ ${fmtMoney(b.value * mi)}`, buy: () => { if (this.pay(b.cost, b.name + ' inşaatı başladı')) { own.build = bid; own.progress = 0; g.constructionVisual(pl.id); this.openRealEstate(); } } });
        items.push({ label: `  ↳ Arsa ${pl.id.replace('arsa', '#')} sat`, price: Math.round(price * 0.95), sell: true, info: 'boş arsa', buy: () => { delete this.plots[pl.id]; this.earn(Math.round(price * 0.95), 'Arsa satıldı'); g.constructionVisual(pl.id); g.updateOwnership(); this.openRealEstate(); } });
      } else if (!own.done) {
        items.push({ label: `Arsa ${pl.id.replace('arsa', '#')}: ${BUILD_TYPES[own.build].name} inşaatı %${Math.round(own.progress * 100)}`, price: 0, info: 'devam ediyor', disabled: true, buy: () => {} });
        const rush = Math.round(BUILD_TYPES[own.build].cost * 0.3 * (1 - own.progress));
        items.push({ label: '  ↳ Ek işçi tut (hemen bitir)', price: rush, info: '%30 ek maliyet', buy: () => { if (this.pay(rush, 'Ek işçiler')) { own.progress = 0.999; this.tick(0.3); this.openRealEstate(); } } });
      } else {
        const val = Math.round(BUILD_TYPES[own.build].value * mi);
        items.push({ label: `${BUILD_TYPES[own.build].name} (senin)${own.rented ? ' – kirada' : ''}`, price: val, sell: true, info: 'binayı arsasıyla sat', buy: () => { delete this.plots[pl.id]; this.earn(val, 'Bina satıldı'); g.stats.earnedRealEstate += val; g.constructionVisual(pl.id); g.updateOwnership(); this.openRealEstate(); } });
        items.push({ label: `  ↳ ${own.rented ? 'Kiracıyı çıkar' : 'Kiraya ver'}`, price: 0, info: `günlük ${fmtMoney(BUILD_TYPES[own.build].value * 0.012)}`, buy: () => { own.rented = !own.rented; this.openRealEstate(); } });
      }
    }
    items.push({ header: 'DÜKKÂNLAR (kafe veya market aç)' });
    for (const s of g.city.shopsForSale) {
      const b = this.businesses[s.id];
      if (!b) items.push({ label: `Satılık dükkân #${s.id.slice(-1)}`, price: Math.round(s.price * mi), info: 'satın al, kafe veya market aç', buy: () => this.buyShop(s) });
      else items.push({ label: `${b.name} (senin işletmen)`, price: Math.round(s.price * mi * 1.2 + b.rating * 5000), sell: true, info: 'işletmeyi devret', buy: () => { const v = Math.round(s.price * mi * 1.2 + b.rating * 5000); delete this.businesses[s.id]; this.earn(v, 'İşletme satıldı'); g.updateOwnership(); this.openRealEstate(); } });
    }
    ui.shop('Emlak & İnşaat', 'Emlakçı Hakan: "Ucuzken al, endeks yükselince sat! Arsaya bina dikip satarsan iki katı kazanırsın."', items);
  }

  buyShop(s) {
    const g = this.game, price = Math.round(s.price * this.marketIndex);
    g.ui.dialog({
      title: 'Dükkân satın al', text: `Fiyat: ${fmtMoney(price)}. Ne açmak istiyorsun?`,
      options: [
        { label: '☕ Kafe aç', action: () => { if (this.pay(price, 'Dükkân')) this._openBusiness(s, 'kafe'); return true; } },
        { label: '🛒 Market aç', action: () => { if (this.pay(price, 'Dükkân')) this._openBusiness(s, 'market'); return true; } },
        { label: 'Vazgeç', action: () => true },
      ],
    });
  }
  _openBusiness(s, type) {
    const name = type === 'kafe' ? 'Benim Kafem' : 'Benim Marketim';
    this.businesses[s.id] = { type, name, stock: 20, price: 1, staff: 0, till: 0, rating: 3, served: 0 };
    this.game.updateOwnership();
    this.game.ui.toast(`${name} açıldı! Dükkâna gidip E ile yönet: stok al, fiyat belirle, personel tut, kasada çalış.`, 7);
  }

  manageBusiness(id) {
    const g = this.game, ui = g.ui, s = g.city.shopsForSale.find((x) => x.id === id);
    const b = this.businesses[id];
    if (!b) {
      ui.shop('Satılık dükkân', `Bu dükkân satılık. Fiyat: ${fmtMoney(s.price * this.marketIndex)}`, [{ label: 'Satın al', price: Math.round(s.price * this.marketIndex), info: 'kafe veya market aç', buy: () => this.buyShop(s) }]);
      return;
    }
    const stockCost = b.type === 'kafe' ? 12 : 9;
    ui.shop(b.name, `Kasa: ${fmtMoney(b.till)} | Stok: ${b.stock} | Personel: ${b.staff} | Puan: ${b.rating.toFixed(1)}★ | Fiyat: ${['Ucuz', 'Normal', 'Pahalı'][b.price]} | Toplam müşteri: ${b.served}`, [
      { label: 'Kasadaki parayı al', price: Math.round(b.till), sell: true, disabled: b.till < 1, info: 'günlük hasılat', buy: () => { this.earn(Math.round(b.till), 'işletme hasılatı'); g.stats.earnedBusiness += Math.round(b.till); b.till = 0; this.manageBusiness(id); } },
      { label: `Stok al (+50 ${b.type === 'kafe' ? 'kahve/süt/tatlı' : 'ürün'})`, price: 50 * stockCost, info: 'müşterilere satılacak', buy: () => { if (this.pay(50 * stockCost)) { b.stock += 50; this.manageBusiness(id); } } },
      { label: `Stok al (+200)`, price: 200 * stockCost * 0.9, info: 'toptan %10 indirim', buy: () => { if (this.pay(200 * stockCost * 0.9)) { b.stock += 200; this.manageBusiness(id); } } },
      { label: `Fiyatları değiştir (şu an: ${['Ucuz', 'Normal', 'Pahalı'][b.price]})`, price: 0, info: 'ucuz = çok müşteri az kâr', buy: () => { b.price = (b.price + 1) % 3; this.manageBusiness(id); } },
      { label: 'Personel işe al', price: 1500, info: 'müşteri artar, saatlik 45 ₺ maaş', disabled: b.staff >= 4, buy: () => { if (this.pay(1500, 'İşe alım')) { b.staff++; g.spawnBusinessStaff(id); this.manageBusiness(id); } } },
      { label: 'Personel çıkar', price: 0, disabled: b.staff <= 0, info: '', buy: () => { b.staff--; this.manageBusiness(id); } },
      { label: '🧑‍🍳 Kasada çalış (müşteriye servis yap)', price: 0, info: 'doğru siparişi ver, bahşiş kazan', disabled: b.stock <= 0, buy: () => this.serveMinigame(id, 0) },
      { label: 'İşletmenin adını değiştir', price: 0, info: '', buy: () => {
        const esc = b.name.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
        ui.dialog({ title: 'İşletmenin adı', text: `<input id="bizName" maxlength="20" value="${esc}" style="width:100%;font-size:16px;padding:8px">`, options: [
          { label: 'Kaydet', action: () => { const n = document.getElementById('bizName').value.trim(); if (n) { b.name = n.slice(0, 20); g.updateOwnership(); } this.manageBusiness(id); return false; } },
          { label: 'Vazgeç', action: () => { this.manageBusiness(id); return false; } }] });
        setTimeout(() => document.getElementById('bizName')?.focus(), 50);
      } },
    ]);
  }

  serveMinigame(id, streak) {
    const g = this.game, b = this.businesses[id];
    const menu = b.type === 'kafe' ? Object.values(CAFE_MENU).map((m) => m.name) : Object.values(FOOD).filter((f) => f.price).map((f) => f.name);
    const want = pick(menu);
    const opts = [want]; while (opts.length < 4) { const o = pick(menu); if (!opts.includes(o)) opts.push(o); }
    opts.sort(() => Math.random() - 0.5);
    const customer = pick(['Ayşe Hanım', 'Mehmet Bey', 'Öğrenci Kaan', 'Turist Anna', 'Esnaf Hüseyin', 'Zeynep', 'Polis memuru Ali']);
    const t0 = performance.now();
    g.ui.dialog({
      title: `${b.name} – Servis (seri: ${streak})`, text: `${customer}: "Bir ${want} alabilir miyim lütfen?"`,
      options: opts.map((o) => ({ label: o, action: () => {
        const fast = performance.now() - t0 < 3000;
        if (o === want && b.stock > 0) {
          const tip = Math.round((b.type === 'kafe' ? 35 : 25) * (fast ? 1.5 : 1) * (1 + streak * 0.1));
          b.stock--; b.till += tip; b.served++; b.rating = Math.min(5, b.rating + 0.02);
          g.audio.cash();
          g.ui.toast(`${customer}: "${pick(['Teşekkürler!', 'Elinize sağlık!', 'Harika!'])}" +${tip} ₺ kasaya${fast ? ' (hızlı servis bahşişi!)' : ''}`);
          setTimeout(() => this.serveMinigame(id, streak + 1), 50);
        } else { b.rating = Math.max(1, b.rating - 0.05); g.ui.toast(`${customer}: "Ben ${want} istemiştim!" (puan düştü)`); setTimeout(() => this.serveMinigame(id, 0), 50); }
        return false;
      } })).concat([{ label: 'Servisi bitir', action: () => true }]),
    });
  }

  // ---------------- Görevler ----------------
  offerQuest(npc) {
    const g = this.game;
    const r = Math.random();
    let q;
    if (r < 0.35) {
      const kinds = ['geyik', 'yabandomuzu', 'tavsan', 'kurt'];
      const k = pick(kinds), A = ANIMALS[k], n = k === 'tavsan' ? 2 : 1 + Math.floor(Math.random() * 2);
      q = { type: 'getir', item: A.meat, n, reward: Math.round((PELT_PRICES[A.meat] * n) * 2.2), text: `${A.meat} ×${n} getir`, giver: npc.name };
    } else if (r < 0.7) {
      const places = [['Hastane', g.city.hospital], ['Polis merkezi', g.city.police], ['Av kulübesi', g.city.cabin], ['Yarış pisti', g.city.raceStart], ['Göl iskelesi', g.city.dock]];
      const [pn, pos] = pick(places);
      const dist = Math.hypot(pos.x - npc.pos.x, pos.z - npc.pos.z);
      q = { type: 'teslim', place: pn, x: pos.x, z: pos.z, reward: Math.round(200 + dist * 2.5), text: `Paketi ${pn}'ye götür`, giver: npc.name };
      this.inv.package = q.text;
    } else {
      const k = pick(['ayi', 'kurt', 'geyik']);
      q = { type: 'avla', kind: k, startCount: g.stats.huntedByKind[k] || 0, reward: k === 'ayi' ? 5000 : k === 'kurt' ? 1800 : 1200, text: `Bir ${ANIMALS[k].name} avla`, giver: npc.name };
    }
    return q;
  }
  acceptQuest(q) { this.quests.push(q); this.game.ui.toast(`Yeni görev: ${q.text} (ödül ${fmtMoney(q.reward)})`, 5); if (q.type === 'teslim') this.game.ui.setWaypoint(q.x, q.z, q.place); }
  checkQuests() {
    const g = this.game;
    for (let i = this.quests.length - 1; i >= 0; i--) {
      const q = this.quests[i];
      let done = false;
      const pp0 = g.player.vehicle ? g.player.vehicle.pos : g.player.pos;
      if (q.type === 'getir' && (this.inv.game[q.item] || 0) >= q.n && g.city.inCity(pp0.x, pp0.z)) { // şehre dönünce sipariş sahibine teslim edilir
        this.inv.game[q.item] -= q.n; if (this.inv.game[q.item] <= 0) delete this.inv.game[q.item]; done = true; }
      if (q.type === 'teslim') { const pp = pp0; if (Math.hypot(pp.x - q.x, pp.z - q.z) < 12) { done = true; this.inv.package = null; g.ui.setWaypoint(null); } }
      if (q.type === 'avla' && (g.stats.huntedByKind[q.kind] || 0) > q.startCount) done = true;
      if (done) { this.quests.splice(i, 1); this.earn(q.reward, `görev tamamlandı: ${q.text}`); g.stats.quests++; }
    }
  }

  // ---------------- Kayıt ----------------
  serialize() {
    const g = this.game, p = g.player;
    return {
      v: 1, money: this.money, inv: this.inv, houses: this.houses, plots: this.plots, businesses: this.businesses, quests: this.quests,
      marketIndex: this.marketIndex, lastDay: this.lastDay, mag: g.weapons.mag,
      vehicles: g.vehicles.filter((v) => v.owner === 'player').map((v) => ({ type: v.type, color: v.baseColor.getHex(), x: v.pos.x, z: v.pos.z, yaw: v.yaw, hp: v.hp, dirt: v.dirt })),
      player: { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, health: p.health, hunger: p.hunger, thirst: p.thirst, stamina: p.stamina, legInjury: p.legInjury },
      env: { time: g.env.time, day: g.env.day, season: g.env.seasonIndex }, stats: g.stats, name: g.playerName,
    };
  }
  save() {
    try { localStorage.setItem('acikdunya_kayit_v1', JSON.stringify(this.serialize())); this.game.ui.toast('Oyun kaydedildi.'); return true; } catch (e) { this.game.ui.toast('Kayıt başarısız: ' + e.message); return false; }
  }
  load() {
    let d;
    try { d = JSON.parse(localStorage.getItem('acikdunya_kayit_v1')); } catch (e) { return false; }
    if (!d || d.v !== 1) return false;
    const g = this.game;
    Object.assign(this, { money: d.money, inv: d.inv, houses: d.houses, plots: d.plots, businesses: d.businesses, quests: d.quests || [], marketIndex: d.marketIndex, lastDay: d.lastDay });
    g.weapons.mag = d.mag || {};
    Object.assign(g.player, d.player); g.player.pos.set(d.player.x, d.player.y, d.player.z);
    g.env.time = d.env.time; g.env.day = d.env.day; g.env.seasonIndex = d.env.season; g.env.applySeason(true);
    Object.assign(g.stats, d.stats || {});
    if (d.name) g.playerName = d.name;
    for (const v of d.vehicles || []) { const veh = g.spawnOwnedVehicle(v.type, v.color, v.x, v.z, v.yaw); veh.hp = v.hp; veh.dirt = v.dirt || 0; }
    for (const id in this.plots) g.constructionVisual(id);
    for (const id in this.businesses) for (let k = 0; k < this.businesses[id].staff; k++) g.spawnBusinessStaff(id);
    g.updateOwnership();
    g.weapons.select(this.inv.weapons.includes('tabanca') ? 'tabanca' : 'yumruk');
    return true;
  }
}
export { CITY, THREE };
