# Açık Dünya FPS (Oyun-fps)

Tarayıcıda çalışan, three.js ile yazılmış açık dünya FPS. Ana döngü şöyle: 4x4 aracınla dağa çık, hayvan avla, eti ve postu Av Pazarı'nda sat. Kazandığın parayla yeni araba, ev, silah ve dükkân al.

## Çalıştırma

```bash
npm install
npm start
```

Sonra tarayıcıda **http://localhost:8080** adresini aç. Çok oyunculu mod için başka oyuncular da aynı sunucuya bağlanır (aynı ağda `http://<bilgisayar-ip>:8080`). Menüde "Çok oyunculu" kutusunu işaretle.

> Not: Çok oyunculu mod Node sunucusu (`server/server.js`) gerektirir. Oyun GitHub Pages gibi sadece statik dosya sunan yerlerde tek oyunculu çalışır.

## Kontroller

| Tuş | İşlev |
|---|---|
| W A S D | Yürü / araç sür |
| Fare | Bak, nişan al |
| Sol tık / Sağ tık | Ateş et / nişan al (av tüfeğinde dürbün) |
| Shift | Koş |
| Ctrl / C | Çömel |
| Space | Zıpla (araçta el freni) |
| 1–5 | Silah seç |
| R | Şarjör değiştir |
| E | Etkileşim (konuş, alışveriş, kapı, yüzme, satın alma) |
| F | Araca bin / in (polis arabası çalınabilir) |
| H | Korna |
| V | Araç kamerası (dış / kokpit) |
| Q | Hızlı ilaç (bandaj, ilk yardım, ağrı kesici) |
| I / Tab | Envanter (yemek ye, ilaç kullan) |
| M | Büyük harita (tıklayınca hedef işareti koyar) |
| P | Telefon (aracı çağır, taksi, ambulans, kaydet) |
| O | Ayarlar (hassasiyet, ses, grafik kalitesi, mevsim, hava, saat) |
| T / Enter | Sohbet (çok oyunculu) |
| Esc | Menü / pencereyi kapat |

## Neler var

- **Dünya:** 1,6 km × 1,6 km arazi var. Dağlar, kayalık, çamurlu ve karlı zemin, orman, göl ve deniz bulunur. Zemin türü araç tutuşunu ve sürtünmesini değiştirir.
- **Doğa:** Çimen rüzgârla eğilir ve oyuncu geçerken yana yatar. Ağaç yaprakları sallanır. Kışın yapraklar dökülür, sonbaharda yerde yapraklar uçuşur.
  - Göl ve deniz rüzgârla dalgalanır, güneş ve gökyüzü suda yansır.
  - İnsanların saçı rüzgârda oynar.
- **Hava ve mevsim:** Gün döngüsü var (1 oyun saati = 1 gerçek dakika). Dört mevsim var, her biri 3 gün sürer.
  - Hava türleri: açık, bulutlu, yağmur, fırtına (şimşek ve gök gürültüsü), sis, kar.
- **Araçlar:** 7 araç var: arazi 4x4, pikap, sedan, spor araba, yarış arabası, polis, taksi.
  - Her tekerlekte ayrı süspansiyon var. 4x4'ler çamurda daha iyi tutar, spor araba arazide zorlanır.
  - Araçlar hasar alır, çamurla kirlenir ve suda batar. Parlak boya güneşi yansıtır.
- **Silahlar:** yumruk, bıçak, tabanca, pompalı, dürbünlü av tüfeği, piyade tüfeği. Şarjör, mermi, geri tepme ve menzille azalan hasar var.
- **Av:** geyik, yaban domuzu, tavşan, ayı, kurt. Ayı ve kurt saldırır. Bıçakla yüzülür, Av Pazarı'nda satılır.
- **Şehir:** market, eczane, kafe, silahçı, hastane, polis karakolu, oto galeri, emlakçı, Av Pazarı, park, apartmanlar. Evlerin içine girilebilir.
- **Hayatta kalma:** can, açlık, susuzluk ve dayanıklılık takip edilir. Kanama, bacak yaralanması ve düşme hasarı var.
  - Marketten alınan yiyecek yenir, eczaneden alınan ilaç kullanılır.
  - Ölünce hastanede uyanırsın ve fatura ödersin.
- **NPC'ler:** Türkçe konuşurlar, birbirleriyle de sohbet ederler. Onlarla konuşabilir, yol tarifi ve görev alabilirsin.
  - Saldırırsan karşılık verirler. Gece şehirde kapkaççılar dolaşır.
- **Polis:** suç işleyince aranma seviyen artar ve polisler sirenle gelir. 1 yıldızda tutuklarlar, daha yüksek seviyelerde ateş ederler.
- **Ekonomi:**
  - Ev alıp uyuyabilir, ev kiraya verebilirsin.
  - Kafe veya market açıp yönetebilirsin: fiyat koyar, personel tutar, servis yaparsın.
  - Emlakçıdan arsa alıp inşaat yapabilir, binayı satabilirsin.
- **Yarış pisti:** 3 tur yarışılır, 3 yapay zekâ rakip vardır, para ödülü verilir.
- **Kayıt:** oyun tarayıcıya (localStorage) kaydedilir.
- **Grafik (PBR):** Tüm yüzeyler fiziksel tabanlı işleme (PBR) kullanır. Kodda üretilen albedo, normal ve pürüzlülük (roughness) kaplamaları vardır: asfalt, beton, tuğla, sıva, ahşap, fayans, kiremit, kabuk, kaya, metal, kumaş, deri, kürk.
  - Karakterler yüksek poligonlu, iskeletli (19 kemik) modellerdir: göz (iris, göz bebeği), burun, kulak, dudak, parmaklar, rüzgârda oynayan tel tel saç. Cilt ışığı yumuşak yansıtır (sheen).
  - Hayvanlar pürüzsüz gövdeli ve kürk kaplamalıdır.
  - Gerçekçi ışık: gökyüzünden üretilen ortam yansıması (PMREM), ACES ton eşleme, yumuşak gölgeler, bloom, SMAA kenar yumuşatma. "Yüksek" grafik ayarında ortam örtüsü (GTAO) da açılır.
  - Yağmurda yollar ıslanır, parlar ve su birikintileri oluşur. Araç boyasında metalik pul ve vernik (clearcoat) vardır.
- **Ses:** tüm sesler Web Audio ile kodda üretilir: motor, silah, siren, hayvan, rüzgâr, yağmur, şehir.

## Sınırlamalar

- Modeller ve kaplamalar kodla üretilir (dışarıdan model/fotoğraf kaplama yoktur). Bu yüzden görünüm gerçekçi ama fotogerçekçi AAA düzeyinde değildir.
- "Yüksek" grafik ayarı güçlü bir ekran kartı ister. Yavaş bilgisayarda ayarlardan (O) "Düşük" ya da "Orta" seç.
- Masaüstü ve klavye/fare içindir. Dokunmatik ve gamepad desteği yoktur.
- Çok oyunculu mod basit bir aktarma sunucusudur. Oyuncular birbirini görür, sohbet eder ve birbirine ateş edebilir. Dünya (NPC, araç trafiği, ekonomi) ise her oyuncuda ayrı çalışır.

## Teknik yapı

- `index.html`, `style.css`: arayüz
- `src/main.js`: oyun döngüsü ve sistemlerin bağlantısı
- `src/world/`: arazi, gökyüzü/hava/mevsim, bitki örtüsü, su, şehir, çarpışma
- `src/textures.js`: prosedürel PBR kaplama üretici
- `src/characters.js`: iskeletli insan ve hayvan modelleri
- `src/vehicles.js`, `src/weapons.js`, `src/player.js`, `src/animals.js`, `src/npcs.js`, `src/economy.js`, `src/race.js`, `src/ui.js`, `src/audio.js`
- `server/server.js`: statik dosya + WebSocket sunucusu
- `vendor/three/`: three.js r187 (paketleyici gerekmez)
