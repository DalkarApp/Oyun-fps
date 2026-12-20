// Türkçe diyalog verisi: NPC selamlaşmaları, NPC'ler arası sohbetler, mesleklere özel cümleler,
// tepki cümleleri ve görev metinleri.
import { pick } from './util.js';

export const NAMES_M = ['Ahmet', 'Mehmet', 'Mustafa', 'Ali', 'Hüseyin', 'Hasan', 'İbrahim', 'Emre', 'Burak', 'Murat', 'Kemal', 'Cem', 'Serkan', 'Oğuz', 'Yusuf', 'Ömer', 'Barış', 'Tolga', 'Kaan', 'Deniz'];
export const NAMES_F = ['Ayşe', 'Fatma', 'Emine', 'Hatice', 'Zeynep', 'Elif', 'Merve', 'Esra', 'Selin', 'Derya', 'Gül', 'Ebru', 'Büşra', 'Ceren', 'Defne', 'Ece', 'Seda', 'Nazlı', 'İrem', 'Sevgi'];
export const SURNAMES = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Yıldız', 'Aydın', 'Öztürk', 'Arslan', 'Doğan', 'Kılıç', 'Aslan', 'Koç', 'Kurt', 'Özdemir'];

export function greeting(ctx) {
  const t = ctx.hour;
  const base = t < 11 ? ['Günaydın!', 'Hayırlı sabahlar.', 'Günaydın, erkencisin bugün.'] : t < 18 ? ['Merhaba!', 'İyi günler.', 'Selam, nasılsın?', 'Hayırlı işler.'] : ['İyi akşamlar.', 'Akşam şerifleriniz hayrolsun.', 'Hayırlı akşamlar.'];
  const extra = [];
  if (ctx.weather === 'yagmur' || ctx.weather === 'firtina') extra.push('Şu yağmura bak, sırılsıklam olduk.', 'Bu havada dışarıda ne işin var?');
  if (ctx.weather === 'kar') extra.push('Kar da amma yağdı ha!', 'Yollar buz tuttu, dikkatli ol.');
  if (ctx.season === 'yaz' && ctx.weather === 'acik') extra.push('Hava çok sıcak bugün.', 'Denize gitmek lazım böyle havada.');
  if (ctx.season === 'sonbahar') extra.push('Yapraklar dökülmeye başladı.');
  if (ctx.wanted > 0) extra.push('Polis seni arıyor galiba…', 'Uzak dur benden, başım derde girmesin!');
  if (ctx.bloody) extra.push('Aman Allahım, kan içindesin! Hastaneye git!');
  if (ctx.rich) extra.push('Maşallah, işler iyi gidiyor herhalde.');
  return pick(base) + (extra.length && Math.random() < 0.7 ? ' ' + pick(extra) : '');
}

export const SMALLTALK = [
  'İyiyim, sağ ol. Sen nasılsın?', 'Şöyle böyle, işler yoğun.', 'Hayat pahalılığı belimizi büktü valla.',
  'Dün akşam maçı izledin mi? Ne gol ama!', 'Kafe Köşe\'nin kahvesi çok güzel, denemelisin.',
  'Dağlarda geyik çoğalmış diyorlar, avcılar sevinir.', 'Yarış pistinde dün biri spor arabayla rekor kırmış.',
  'Emlak fiyatları uçtu, ev almak hayal oldu.', 'Kışın dağ yolu çok tehlikeli olur, 4x4 şart.',
  'Gölde balık tutmak lazım bir ara.', 'Marketten taze simit aldım, hâlâ sıcak.',
];

export const WEATHER_TALK = {
  acik: 'Hava güzel, güneşli. Tam gezmelik.', bulutlu: 'Bulutlu ama yağacağını sanmıyorum.',
  yagmur: 'Yağmur yağıyor, şemsiyeni unutma.', firtina: 'Fırtına var, ağaçların altında durma!',
  kar: 'Kar yağıyor, yollar kaygan.', sis: 'Sis var, göz gözü görmüyor. Araç sürerken dikkat.',
};

// NPC'ler arası sohbet çiftleri [soru, cevap, ...]
export const CONVERSATIONS = [
  ['Selam komşu, ne var ne yok?', 'İyilik sağlık, senden?', 'Bildiğin gibi, işten eve evden işe.', 'Haklısın, hayat böyle.'],
  ['Bu akşam kafeye gidelim mi?', 'Olur, saat kaçta?', 'Sekiz gibi?', 'Tamam, orada buluşuruz.'],
  ['Benzine yine zam gelmiş.', 'Duydum, araba sürmek lüks oldu.', 'Bisiklete binsek mi artık?', 'Bu yokuşlarda mı? Hayır!'],
  ['Geçen hafta dağda ayı görmüşler.', 'Ciddi misin?', 'Evet, avcı Bekir Dede anlattı.', 'Ben oralara yalnız gitmem.'],
  ['Yeni bir ev bakıyorum.', 'Emlakçı Hakan\'a sor, iyi fiyat verir.', 'Teşekkürler, yarın uğrarım.', 'Kolay gelsin.'],
  ['Hastaneye gittin mi?', 'Gittim, Dr. Elif çok ilgilendi.', 'Geçmiş olsun.', 'Sağ ol canım.'],
  ['Şu arabaya bak, ne güzel!', 'Spor araba, galeriden çıkmış.', 'Kim bilir kaç para.', 'Bizim maaşla hayal.'],
  ['Akşam yemekte ne var?', 'Kuru fasulye pilav.', 'Oh, bayılırım!', 'Gel o zaman, sen de ye.'],
  ['Polis yine birini kovalıyordu.', 'Siren sesinden uyuyamadım.', 'Bu şehir eskisi gibi değil.', 'Hem de nasıl.'],
  ['Kafede yeni tatlı çıkmış.', 'Hangisi?', 'Fıstıklı cheesecake.', 'Yarın denerim.'],
  ['Yarış ne zaman?', 'Pistte her gün yarış var.', 'Giriş ücreti ne kadar?', '500 lira, ödülü güzel.'],
  ['Kış geliyor, odun aldın mı?', 'Doğalgaz var bizde.', 'Şanslısın.', 'Faturaya bak bir de.'],
];

export const ROLE_LINES = {
  kasiyer: ['Hoş geldiniz! Ne almak istersiniz?', 'Taze ekmek yeni geldi.', 'Poşet ister misiniz?'],
  eczaci: ['Geçmiş olsun, nasıl yardımcı olabilirim?', 'Bandaj kanamayı durdurur, ağrı kesici acıyı hafifletir.', 'Reçeteniz var mı?'],
  barista: ['Hoş geldin! Kahve mi, çay mı?', 'Türk kahvemiz meşhurdur.', 'Bugünün tatlısı fıstıklı cheesecake.'],
  silahci: ['Avcı mısın? Doğru yere geldin.', 'Av tüfeği uzak mesafede eşsizdir.', 'Ruhsatın var değil mi? Şaka şaka.'],
  doktor: ['Geçmiş olsun, buyurun muayeneye.', 'Kanaman varsa hemen müdahale etmeliyiz.', 'Sağlığınız her şeyden önemli.'],
  polis: ['Buyurun, nasıl yardımcı olabilirim?', 'Şehirde huzuru korumak bizim işimiz.', 'Cezanız varsa buradan ödeyebilirsiniz.'],
  galerici: ['Hoş geldiniz! Hayalinizdeki araç burada.', '4x4 araçlarımız dağda rakipsiz.', 'Spor arabayı bir denesenize.'],
  emlakci: ['Hoş geldiniz! Ev mi, arsa mı?', 'Arsa alıp inşaat yapın, satınca iyi kazanırsınız.', 'Bu bölge değerleniyor.'],
  kasap: ['Avdan mı geldin? Etleri tartalım.', 'Ayı postuna iyi para veririm.', 'Taze et her zaman lazım.'],
  avci: ['Gel evlat, otur şöyle.', 'Geyikler sabah ve akşam otlar, rüzgârı arkana alma.', 'Ayıya yaklaşma, kızarsa kaçamazsın.'],
  serseri: ['Ne bakıyorsun?', 'Cüzdanını ver bakalım!', 'Burası bizim mahalle.'],
};

export const REACTIONS = {
  hurt: ['Ahh!', 'İmdat!', 'Vurdu beni!', 'Yardım edin!', 'Ne yapıyorsun be!'],
  flee: ['Kaçın!', 'Polis! Polis!', 'Delirdi bu adam!', 'Koşun!', 'Allah\'ım kurtar!'],
  fight: ['Sen kimsin lan!', 'Gel bakalım!', 'Bunu ödeyeceksin!', 'Hesabını vereceksin!'],
  insulted: ['Ne dedin sen?', 'Ağzını topla!', 'Terbiyesiz!', 'Hadi oradan!'],
  police: ['Polis! Olduğun yerde kal!', 'Silahını bırak!', 'Ellerini kaldır!', 'Teslim ol!', 'Şüpheli kaçıyor, destek istiyorum!'],
  carjacked: ['Arabam! Hırsız!', 'Dur! O benim arabam!'],
  thanks: ['Çok teşekkürler!', 'Allah razı olsun.', 'Eline sağlık.'],
  begNo: ['Param yok kardeşim.', 'Çalış kazan!', 'Kusura bakma.'],
  begYes: ['Al şu 20 lirayı, bir çay iç.', 'Al bakalım, kolay gelsin.'],
};

export function npcName(female) {
  return pick(female ? NAMES_F : NAMES_M) + ' ' + pick(SURNAMES);
}
