/* Yapılacaklar — arayüz. Veri katmanı depo.js'te; burada yalnızca giriş ekranı ve liste var. */
(function () {
'use strict';
const {Git, simdi, yeniKimlik, temizDurum, kategoriBul, AYRAC, anaAd, altAd, altMi} = DepoAraclari;
const $ = (s, kok = document) => kok.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kucuk = s => String(s).toLocaleLowerCase('tr');

const YEREL = ['127.0.0.1', 'localhost'].includes(location.hostname);
const AYAR = Object.assign({}, YAPILACAKLAR_AYAR);
if (YEREL) { try { Object.assign(AYAR, JSON.parse(localStorage.getItem('yapilacaklar.ayar') || '{}')); } catch (e) {} }   // yalnızca yerel denemede başka dal/depo

const ONCELIK = {yuksek: 'Yüksek', orta: 'Orta', dusuk: 'Düşük'};
const SIRA = {yuksek: 0, orta: 1, dusuk: 2};
const AYLAR = ['Oca','Şub','Mar','Nis','May','Haz','Tem','Ağu','Eyl','Eki','Kas','Ara'];

let depo = null;
let gorevler = [], kategoriler = [];
let gorunum = hashOku();          // {tur:'g', ad:'hepsi'|'biten'} ya da {tur:'k', ad:<kategori>}
let arama = '';
let acikId = null;
let bekleyenCizim = false, bekleyenAcik = null;
let katEkleniyor = false, katTaslak = '';
let altEkleniyor = false, altTaslak = '';
let silOnayi = false;
let devamOnceki = null;
let kapali = new Set();
try { kapali = new Set(JSON.parse(localStorage.getItem('yapilacaklar.kapali') || '[]')); } catch (e) {}

/* =====================================================================
   Giriş: erişim anahtarı ve parola
   ===================================================================== */
const SAKLA = 'yapilacaklar.anahtar';
function vt() {
  return new Promise((coz, red) => {
    const r = indexedDB.open('yapilacaklar', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('sir');
    r.onsuccess = () => coz(r.result); r.onerror = () => red(r.error);
  });
}
async function sirOku() {            // hatırlanan şifreleme anahtarı (dışarı çıkarılamaz biçimde saklanır)
  try {
    const d = await vt();
    return await new Promise(coz => { const q = d.transaction('sir').objectStore('sir').get('anahtar'); q.onsuccess = () => coz(q.result || null); q.onerror = () => coz(null); });
  } catch (e) { return null; }
}
async function sirYaz(deger) {
  try {
    const d = await vt();
    await new Promise((coz, red) => {
      const t = d.transaction('sir', 'readwrite');
      if (deger) t.objectStore('sir').put(deger, 'anahtar'); else t.objectStore('sir').delete('anahtar');
      t.oncomplete = coz; t.onerror = () => red(t.error);
    });
  } catch (e) {}
}
const anahtarOku = () => { try { return localStorage.getItem(SAKLA) || sessionStorage.getItem(SAKLA) || ''; } catch (e) { return ''; } };
function anahtarYaz(deger, kalici) {
  try {
    localStorage.removeItem(SAKLA); sessionStorage.removeItem(SAKLA);
    if (deger) (kalici ? localStorage : sessionStorage).setItem(SAKLA, deger);
  } catch (e) {}
}

const gf = $('#girisForm');
let adim = 'anahtar', git = null, yoklama = null;
const ADIMLAR = {
  anahtar: {dugme: 'Devam', aciklama: 'İşlerin bu cihazda şifrelenir ve özel bir depoda durur. Başlamak için depoya erişim anahtarını gir.'},
  parola: {dugme: 'Aç', aciklama: 'Listeyi açmak için parolanı gir.'},
  kur: {dugme: 'Listeyi kur', aciklama: 'Bu depoda henüz liste yok. Bir parola belirle: işlerin bu parolayla şifrelenecek. Parolayı unutursan liste açılamaz; bir yere yaz.'},
};
function girisGoster(yeniAdim, hata) {
  adim = yeniAdim;
  $('#kabuk').hidden = true; $('#giris').hidden = false;
  $('#girisAciklama').textContent = ADIMLAR[adim].aciklama;
  $('#girisDugme').textContent = ADIMLAR[adim].dugme; $('#girisDugme').disabled = false;
  $('#anahtarAlani').hidden = adim !== 'anahtar';
  $('#parolaAlani').hidden = adim === 'anahtar';
  $('#parola2Alani').hidden = $('#aktarAlani').hidden = adim !== 'kur';
  $('#hatirlaAlani').hidden = adim === 'anahtar';
  $('#parolaEtiketi').textContent = adim === 'kur' ? 'Parola (en az 10 karakter)' : 'Parola';
  gf.parola.autocomplete = adim === 'kur' ? 'new-password' : 'current-password';
  const h = $('#girisHata'); h.hidden = !hata; h.textContent = hata || '';
  $('#girisNot').innerHTML = adim === 'anahtar'
    ? 'Erişim anahtarını GitHub\'da <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Fine-grained tokens</a> sayfasından alırsın: yalnızca <b>' + esc(AYAR.depo) + '</b> deposu, “Contents: Read and write”. Anahtar ve parola yalnızca bu cihazda saklanır.'
    : 'Parola hiçbir yere gönderilmez. “Bu cihazda hatırla” kapalıysa sekmeyi kapatınca yeniden sorulur.';
  (adim === 'anahtar' ? gf.anahtar : gf.parola).focus();
}
function hataMetni(e) { return e && e.kod ? e.message : 'Beklenmeyen hata: ' + (e && e.message || e); }

async function depoyaBak(anahtar) {     // anahtar geçerli mi, liste kurulu mu
  git = new Git(Object.assign({}, AYAR, {token: anahtar}));
  yoklama = await Depo.yokla(git);
}
async function baslat() {
  const anahtar = anahtarOku();
  if (!anahtar) return girisGoster('anahtar');
  try {
    await depoyaBak(anahtar);
    if (!yoklama.kurulu) return girisGoster('kur');
    const sir = await sirOku();
    if (sir && sir.tuz === yoklama.bilgi.tuz) {
      try { return uygulamayiAc(await Depo.ac(git, sir.anahtar, yoklama)); }
      catch (e) { if (e.kod !== 'parola') throw e; await sirYaz(null); }
    }
    girisGoster('parola');
  } catch (e) {
    if (e.kod === 'anahtar') { anahtarYaz(''); return girisGoster('anahtar', hataMetni(e)); }
    girisGoster('anahtar', hataMetni(e));
    gf.anahtar.value = anahtar;
  }
}
gf.addEventListener('submit', async e => {
  e.preventDefault();
  const dugme = $('#girisDugme');
  if (dugme.disabled) return;
  dugme.disabled = true; $('#girisHata').hidden = true;
  try {
    if (adim === 'anahtar') {
      const anahtar = gf.anahtar.value.trim();
      if (!anahtar) return girisGoster('anahtar', 'Erişim anahtarını gir.');
      await depoyaBak(anahtar);
      return girisGoster(yoklama.kurulu ? 'parola' : 'kur');
    }
    const parola = gf.parola.value, kalici = gf.hatirla.checked;
    let d;
    if (adim === 'kur') {
      if (parola.length < 10) return girisGoster('kur', 'Parola en az 10 karakter olmalı.');
      if (parola !== gf.parola2.value) return girisGoster('kur', 'İki parola aynı değil.');
      let ilk = null;
      if (gf.dosya.files[0]) {
        try { ilk = temizDurum(JSON.parse(await gf.dosya.files[0].text())); }
        catch (err) { return girisGoster('kur', 'Seçilen dosya okunamadı: geçerli bir gorevler.json değil.'); }
      }
      dugme.textContent = 'Kuruluyor…';
      d = await Depo.kur(git, parola, ilk, yoklama);
    } else {
      if (!parola) return girisGoster('parola', 'Parolanı gir.');
      dugme.textContent = 'Açılıyor…';
      d = await Depo.ac(git, parola, yoklama);
    }
    anahtarYaz(git.token, kalici);
    await sirYaz(kalici ? {tuz: d.bilgi.tuz, anahtar: d.anahtar} : null);
    gf.reset();
    uygulamayiAc(d);
  } catch (err) {
    if (err.kod === 'kurulu' || err.kod === 'kurulu-degil') { try { await depoyaBak(git.token); return girisGoster(yoklama.kurulu ? 'parola' : 'kur'); } catch (e2) { err = e2; } }
    girisGoster(err.kod === 'anahtar' || err.kod === 'depo' || err.kod === 'yetki' ? 'anahtar' : adim, hataMetni(err));
  }
});
async function cikis() {
  if (depo && depo.kuyruk.length && !confirm('Kaydedilmemiş değişiklik var. Yine de çıkılsın mı?')) return;
  anahtarYaz(''); await sirYaz(null);
  location.reload();
}

/* =====================================================================
   Liste
   ===================================================================== */
function veriAl() { gorevler = depo.durum.gorevler; kategoriler = depo.durum.kategoriler; }
function islem(op) { depo.islem(op); veriAl(); }           // geçersizse hata fırlatır
const bul = id => gorevler.find(g => g.id === id);
/* alt kategori, adı "Ana › Alt" olan kategoridir (depo.js); ana kategori alt kategorilerindeki işleri de kapsar */
const anaKategoriler = () => kategoriler.filter(k => !altMi(k));
const altlari = ana => kategoriler.filter(k => k.startsWith(ana + AYRAC));
const icinde = (kat, g) => g.kategori === kat || g.kategori.startsWith(kat + AYRAC);

function uygulamayiAc(d) {
  depo = d; veriAl();
  depo.dinle(tur => {
    veriAl(); esitlemeCiz();
    if (tur === 'veri') { if (mesgul()) bekleyenCizim = true; else ciz(); }
  });
  $('#giris').hidden = true; $('#kabuk').hidden = false;
  $('#bugun').textContent = new Date().toLocaleDateString('tr-TR', {day: 'numeric', month: 'long', weekday: 'long'});
  ciz(); formuHazirla(); esitlemeCiz(); sekmeyiGoster();
  setInterval(() => { if (!document.hidden) depo.yenile().catch(() => {}); }, 60000);
  window.addEventListener('focus', () => depo.yenile().catch(() => {}));
}
function esitlemeCiz() {
  const e = $('#esitleme');
  const sorun = depo.hal === 'bekliyor' || depo.hal === 'hata';
  e.classList.toggle('sorun', sorun);
  if (depo.hal === 'kaydediyor' || (depo.hal === 'hazir' && depo.kuyruk.length)) e.textContent = 'Kaydediliyor…';
  else if (depo.hal === 'bekliyor') e.textContent = 'Bağlantı yok; yeniden denenecek';
  else if (depo.hal === 'hata') e.textContent = 'Kaydedilemedi';
  else e.textContent = depo.sonKayit ? 'Kaydedildi ' + depo.sonKayit.toLocaleTimeString('tr-TR', {hour: '2-digit', minute: '2-digit'}) : 'Eşitlendi';
  if (depo.hal === 'hata' && depo.sonHata) hataGoster(depo.sonHata.kod === 'anahtar' ? 'Erişim anahtarı geçersiz ya da süresi dolmuş. Çıkış yapıp yenisini gir.' : hataMetni(depo.sonHata));
}
function hataGoster(mesaj) { const h = $('#hata'); h.textContent = mesaj; h.hidden = false; }
function hataGizle() { $('#hata').hidden = true; }
function mesgul() {
  const a = document.activeElement;
  return !!(a && a.closest && (a.closest('.duzenle') || a.id === 'katAd' || a.classList.contains('alt-ad')));
}

/* ---------- tarih ---------- */
function gunFarki(iso) {
  const [y, a, g] = iso.split('-').map(Number);
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, a - 1, g) - bugun) / 864e5);
}
function tarihYaz(iso, yilli) {    // yilli: içinde bulunulan yıl olsa da yılı yaz
  const [y, a, g] = iso.slice(0, 10).split('-').map(Number);
  return g + ' ' + AYLAR[a - 1] + (yilli || y !== new Date().getFullYear() ? ' ' + y : '');
}
function kalan(k) {
  if (k === 0) return 'bugün';
  if (k === 1) return 'yarın';
  if (k === -1) return 'dün';
  return k > 0 ? k + ' gün kaldı' : -k + ' gün gecikti';
}

/* ---------- görünüm ---------- */
function hashOku() {
  let h = '';
  try { h = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
  if (h.startsWith('k/') && h.length > 2) return {tur: 'k', ad: h.slice(2)};
  if (h === 'g/biten') return {tur: 'g', ad: 'biten'};
  return {tur: 'g', ad: 'hepsi'};
}
function karsilastir(a, b) {
  const ka = a.tarih ? gunFarki(a.tarih) : null, kb = b.tarih ? gunFarki(b.tarih) : null;
  const ya = ka !== null && ka <= 14 ? 0 : 1, yb = kb !== null && kb <= 14 ? 0 : 1;
  if (ya !== yb) return ya - yb;                       // iki hafta içindekiler en üstte
  if (ya === 0 && ka !== kb) return ka - kb;
  if (SIRA[a.oncelik] !== SIRA[b.oncelik]) return SIRA[a.oncelik] - SIRA[b.oncelik];
  if (ka !== kb) return ka === null ? 1 : kb === null ? -1 : ka - kb;
  return String(a.olusturma || '').localeCompare(String(b.olusturma || ''));
}
const bitisSirasi = (a, b) => String(b.bittiTarih || '').localeCompare(String(a.bittiTarih || ''));
function gorunen() {
  if (arama) {
    const a = kucuk(arama);
    return gorevler.filter(g => kucuk(g.baslik + ' ' + (g.detay || '') + ' ' + g.kategori).includes(a));
  }
  if (gorunum.tur === 'k') return gorevler.filter(g => !g.bitti && icinde(gorunum.ad, g));
  if (gorunum.ad === 'biten') return gorevler.filter(g => g.bitti);
  return gorevler.filter(g => !g.bitti);
}
function altGruplar(ana, isler, sirala, onEk) {     // bir ana kategorinin, içinde iş olan alt kategorileri
  return altlari(ana).map(k => ({ad: altAd(k), anahtar: onEk + k, isler: isler.filter(g => g.kategori === k).sort(sirala)})).filter(a => a.isler.length);
}
function agac(isler, sirala, onEk) {                // ana kategori başlıkları, içlerinde alt kategori başlıkları
  return anaKategoriler().map(ana => ({ad: ana, anahtar: onEk + ana, isler: isler.filter(g => g.kategori === ana).sort(sirala), altlar: altGruplar(ana, isler, sirala, onEk)}))
    .filter(gr => gr.isler.length || gr.altlar.length);
}
function gruplar(isler) {
  if (!isler.length) return [];
  if (arama || (gorunum.tur === 'g' && gorunum.ad === 'hepsi')) return agac(isler, (a, b) => (a.bitti - b.bitti) || karsilastir(a, b), '');
  if (gorunum.tur === 'g' && gorunum.ad === 'biten') return agac(isler, bitisSirasi, 'biten:');      // en son biten üstte
  // kategori görünümü: önce doğrudan kategorideki işler, ardından alt kategoriler
  return [{ad: '', isler: isler.filter(g => g.kategori === gorunum.ad).sort(karsilastir), altlar: altGruplar(gorunum.ad, isler, karsilastir, '')}];
}
function tasimaHedefi(ad) {        // depo katmanındaki kuralla aynı: alt kategori → ana kategorisi; ana kategori → varsa Diğer, yoksa ilk kategori
  if (altMi(ad)) return anaAd(ad);
  const kalanlar = anaKategoriler().filter(k => k !== ad);
  return kalanlar.find(k => kucuk(k) === 'diğer') || kalanlar[0];
}

/* ---------- çizim ---------- */
function satirHtml(g) {
  const e = [];
  if (g.bitti) {
    if (g.bittiTarih) e.push('<span class="etiket">' + tarihYaz(g.bittiTarih) + ' bitti</span>');
  } else if (g.tarih) {
    const k = gunFarki(g.tarih);
    e.push('<span class="etiket ' + (k < 0 ? 'gecikti' : k <= 7 ? 'yakin' : '') + '">' + tarihYaz(g.tarih) + ' · ' + kalan(k) + '</span>');
  }
  return '<label class="kutu"><input type="checkbox" data-is="bitir"' + (g.bitti ? ' checked' : '') +
    ' aria-label="' + esc(g.baslik) + ': bitti"><span></span></label>' +
    '<button type="button" class="govde" data-is="ac" aria-expanded="' + (acikId === g.id) + '">' +
    '<span class="ad">' + esc(g.baslik) + '</span>' +
    (e.length ? '<span class="etiketler">' + e.join('') + '</span>' : '') + '</button>';
}
function secimHtml(ad, secenekler, secili) {
  return '<div class="secim">' + Object.keys(secenekler).map(k =>
    '<label><input type="radio" name="' + ad + '" value="' + k + '"' + (k === secili ? ' checked' : '') + '><span>' + secenekler[k] + '</span></label>').join('') + '</div>';
}
function kategoriSecenekleri(secili) {
  return kategoriler.map(k => '<option' + (k === secili ? ' selected' : '') + '>' + esc(k) + '</option>').join('');
}
function gecmis(g) {              // bu işin devamı olduğu işler, en yakından en eskiye
  const liste = [], gorulen = new Set([g.id]);
  let x = g;
  while (x.onceki && !gorulen.has(x.onceki)) {
    const o = bul(x.onceki);
    if (!o) break;
    liste.push(o); gorulen.add(o.id); x = o;
  }
  return liste;
}
function gecmisHtml(g) {          // açılan işin altında girintili satırlar; her eski iş bir öncekinden biraz içeride
  const l = gecmis(g);
  if (!l.length) return '';
  return '<div class="gecmis">' + l.map((o, i) =>
    '<button type="button" data-is="git" data-hedef="' + esc(o.id) + '" title="Önceki işi aç" class="kat-' + Math.min(i, 6) + (o.bitti ? ' bitmis' : '') + '">' +
    '<span class="tik" aria-hidden="true"></span><span class="eski">' + esc(o.baslik) + '</span>' +
    (o.bitti && o.bittiTarih ? '<span class="etiket">' + tarihYaz(o.bittiTarih) + ' bitti</span>' : '') + '</button>').join('') + '</div>';
}
function bagHtml(g) {             // biten işin altında: devamı hangi iş
  const h = gorevler.filter(x => x.onceki === g.id).map(x =>
    '<p>Devamı: <button type="button" data-is="git" data-hedef="' + esc(x.id) + '">' + esc(x.baslik) + '</button></p>').join('');
  return h ? '<div class="baglar">' + h + '</div>' : '';
}
function duzenleHtml(g) {
  const bilgi = [];
  if (/^\d{4}-\d{2}-\d{2}/.test(g.olusturma || '')) bilgi.push('Oluşturuldu: ' + tarihYaz(g.olusturma, true));
  if (g.kaynak) bilgi.push('Kaynak: ' + esc(g.kaynak));
  return '<div class="duzenle">' +
    '<label class="alan"><span>İş</span><input type="text" name="baslik" maxlength="300" value="' + esc(g.baslik) + '"></label>' +
    '<label class="alan"><span>Not</span><textarea name="detay" rows="3">' + esc(g.detay || '') + '</textarea></label>' +
    '<div class="sira">' +
      '<label class="alan kategori"><span>Kategori</span><select name="kategori">' + kategoriSecenekleri(g.kategori) + '</select></label>' +
      '<label class="alan tarih"><span>Tarih</span><input type="date" name="tarih" value="' + esc(g.tarih || '') + '"></label>' +
      '<fieldset class="alan"><legend>Öncelik</legend>' + secimHtml('oncelik', ONCELIK, g.oncelik) + '</fieldset>' +
    '</div>' + bagHtml(g) +
    '<div class="alt"><span class="kaynak">' + bilgi.join(' · ') + '</span>' +
      '<button type="button" class="sil" data-is="sil">Sil</button>' +
      '<button type="button" data-is="kapat">Kapat</button></div>' +
    '</div>';
}
function liSinif(g) { return 'onc-' + g.oncelik + (g.bitti ? ' bitti' : '') + (acikId === g.id ? ' acik' : ''); }
function gorevHtml(g) {
  return '<li data-id="' + esc(g.id) + '" class="' + liSinif(g) + '"><div class="satir">' + satirHtml(g) + '</div>' +
    (acikId === g.id ? gecmisHtml(g) + duzenleHtml(g) : '') + '</li>';
}
function grupHtml(gr, alt) {
  const anahtar = gr.anahtar || gr.ad;      // Bitenler'deki başlık ayrı açılıp kapanır
  const k = gr.ad && kapali.has(anahtar) && !arama;
  const altlar = gr.altlar || [];
  const sayi = gr.isler.length + altlar.reduce((t, a) => t + a.isler.length, 0);
  const baslik = !gr.ad ? '' :
    '<h3><button type="button" data-is="grup" data-ad="' + esc(anahtar) + '" aria-expanded="' + !k + '"><span class="ok"></span>' +
    esc(gr.ad) + ' <span class="say">' + sayi + '</span></button></h3>';
  return '<section class="grup' + (alt === true ? ' altgrup' : '') + (k ? ' kapali' : '') + '">' + baslik +
    (gr.isler.length ? '<ul>' + gr.isler.map(gorevHtml).join('') + '</ul>' : '') +
    altlar.map(a => grupHtml(a, true)).join('') + '</section>';
}
function yanCiz() {
  const odak = document.activeElement;
  if (odak && (odak.id === 'katAd' || odak.classList.contains('alt-ad'))) return;        // kategori adı yazılırken menüye dokunma
  const sec = (tur, ad) => !arama && gorunum.tur === tur && gorunum.ad === ad ? ' class="secili" aria-current="page"' : '';
  const acik = gorevler.filter(g => !g.bitti);
  const geciken = acik.filter(g => g.tarih && gunFarki(g.tarih) < 0).length;
  let h = '<a href="#g/hepsi"' + sec('g', 'hepsi') + '><span>Tüm işler</span>' +
    (geciken ? '<i title="' + geciken + ' iş gecikti"></i>' : '') + '<b>' + acik.length + '</b></a>';
  const suAna = !arama && gorunum.tur === 'k' ? anaAd(gorunum.ad) : null;      // açık olan ana kategori (alt kategorisindeyken de)
  const bag = (k, yazi, n, sinif) => '<a href="#k/' + encodeURIComponent(k) + '"' + sinif + '><span>' + esc(yazi) + '</span><b>' + n + '</b></a>';
  const altBaglar = ana => altlari(ana).map(k => bag(k, altAd(k), acik.filter(g => g.kategori === k).length, sec('k', k))).join('');
  const altForm = () => '<form class="alt-form"><input class="alt-ad" maxlength="' + Math.max(1, 40 - suAna.length - AYRAC.length) +
    '" placeholder="Alt kategori adı" aria-label="Yeni alt kategori adı" value="' + esc(altTaslak) + '"></form>';
  h += '<div class="dallar">' + anaKategoriler().map(ana => {
    const ic = altBaglar(ana) + (suAna === ana && altEkleniyor ? altForm() : '');
    return bag(ana, ana, acik.filter(g => icinde(ana, g)).length, sec('k', ana) || (suAna === ana ? ' class="icinde"' : '')) +
      (ic ? '<div class="altlar">' + ic + '</div>' : '');
  }).join('');
  h += katEkleniyor
    ? '<form id="katForm"><input id="katAd" maxlength="40" placeholder="Kategori adı" aria-label="Yeni kategori adı" value="' + esc(katTaslak) + '"></form>'
    : '<button type="button" class="kat-ekle" id="katEkle">+ Kategori ekle</button>';
  h += '</div><hr><a href="#g/biten"' + sec('g', 'biten') + '><span>Bitenler</span><b>' + (gorevler.length - acik.length) + '</b></a>';
  $('#nav').innerHTML = h;
  // dar ekranda alt kategoriler, sekmelerin altında ikinci bir şerittir
  const serit = $('#altNav');
  serit.hidden = !(suAna && (altlari(suAna).length || altEkleniyor));
  serit.innerHTML = serit.hidden ? '' : '<a href="#k/' + encodeURIComponent(suAna) + '"' + sec('k', suAna) + '><span>Hepsi</span></a>' +
    altBaglar(suAna) + (altEkleniyor ? altForm() : '');
}
const DAR = matchMedia('(max-width:860px)');
function sekmeyiGoster() {         // dar ekranda kategoriler yana kayan sekmedir: seçili olan görünür kalsın
  for (const n of [$('#nav'), $('#altNav')]) {
    const s = [...n.querySelectorAll('a.secili, a.icinde')].find(e => e.offsetParent);
    if (!s || n.scrollWidth <= n.clientWidth) continue;
    const nr = n.getBoundingClientRect(), sr = s.getBoundingClientRect();
    if (sr.left < nr.left + 16 || sr.right > nr.right - 16) n.scrollLeft += sr.left - nr.left - (nr.width - sr.width) / 2;
  }
}
function ciz() {
  bekleyenCizim = false;
  if (gorunum.tur === 'k' && kategoriler.length && !kategoriler.includes(gorunum.ad)) {   // silinmiş kategori
    gorunum = {tur: 'g', ad: 'hepsi'}; history.replaceState(null, '', '#g/hepsi');
  }
  yanCiz();
  const isler = gorunen();
  const ad = arama ? '“' + arama + '”' : gorunum.tur === 'k' ? gorunum.ad : gorunum.ad === 'biten' ? 'Bitenler' : 'Tüm işler';
  $('#baslik').textContent = ad;
  $('#sayi').textContent = isler.length ? isler.length + ' iş' : '';
  document.title = (arama ? 'Arama' : ad) + ' · Yapılacaklar';

  const katGorunumu = !arama && gorunum.tur === 'k';
  const altGorunumu = katGorunumu && altMi(gorunum.ad);
  const silDugme = $('#katSil');
  silDugme.textContent = altGorunumu ? 'Alt kategoriyi sil' : 'Kategoriyi sil';
  silDugme.hidden = !(katGorunumu && (altGorunumu || anaKategoriler().length > 1)) || silOnayi;
  $('#altEkle').hidden = !katGorunumu || altGorunumu || silOnayi || altEkleniyor;       // alt kategorinin altına açılmaz
  const onay = $('#katOnay');
  onay.hidden = !(katGorunumu && silOnayi);
  if (!onay.hidden) {
    const n = gorevler.filter(g => icinde(gorunum.ad, g)).length, a = altGorunumu ? 0 : altlari(gorunum.ad).length;
    $('span', onay).textContent = '“' + (altGorunumu ? altAd(gorunum.ad) : gorunum.ad) + '” ' + (altGorunumu ? 'alt kategorisi' : 'kategorisi') + ' silinsin mi?' +
      (a ? ' ' + a + ' alt kategorisi de silinir.' : '') +
      (n ? ' İçindeki ' + n + ' iş “' + tasimaHedefi(gorunum.ad) + '” kategorisine taşınır.' : '');
  }

  const secim = form.kategori, onceki = secim.value;
  secim.innerHTML = kategoriSecenekleri(kategoriler.includes(onceki) ? onceki : kategoriler[0]);

  const gr = gruplar(isler);
  let bos = 'Burada iş yok.';
  if (arama) bos = 'Bu aramaya uyan iş yok.';
  else if (gorunum.tur === 'g' && gorunum.ad === 'hepsi') bos = 'Açık iş yok. “Yeni iş” alanından ekleyebilirsin.';
  else if (gorunum.tur === 'g' && gorunum.ad === 'biten') bos = 'Henüz biten iş yok.';
  $('#liste').innerHTML = gr.length ? gr.map(grupHtml).join('') : '<p class="bos">' + bos + '</p>';
  const alan = $('#liste textarea');
  if (alan) boyla(alan);
}
function boyla(alan) { alan.style.height = 'auto'; alan.style.height = Math.min(alan.scrollHeight + 2, 420) + 'px'; }
function liBul(id) { return [...document.querySelectorAll('#liste li')].find(li => li.dataset.id === id); }

/* ---------- işlemler ---------- */
function dene(fn) {               // geçersiz işlemde hatayı gösterir, false döner
  try { fn(); hataGizle(); return true; } catch (e) { hataGoster(hataMetni(e)); return false; }
}
function alanKaydet(id, alanlar) {
  if (!dene(() => islem({t: 'guncelle', id, alanlar}))) return;
  const g = bul(id), li = liBul(id);
  if (li && g) { li.className = liSinif(g); $('.satir', li).innerHTML = satirHtml(g); }
  yanCiz();
  bekleyenCizim = true;        // kategori ya da tarih değiştiyse sıra, düzenleme kapanınca güncellenir
}
function bitir(id, deger) {
  if (!dene(() => islem({t: 'guncelle', id, alanlar: {bitti: deger, bittiTarih: simdi()}}))) return ciz();
  const g = bul(id);
  if (acikId === id) acikId = null;
  const li = liBul(id);
  if (li) li.classList.add('gidiyor');
  setTimeout(ciz, 220);
  if (deger) bildir('Bitti: ' + g.baslik, [
    {ad: 'Devamını ekle', islem: () => devamAc(bul(id) || g)},
    {ad: 'Geri al', islem: () => bitir(id, false)},
  ]);
  else bildirKapat();
}
function sil(id) {
  if (!dene(() => islem({t: 'sil', id}))) return;
  acikId = null; ciz();
}
function kategoriEkle(ad) {
  if (!dene(() => islem({t: 'katEkle', ad}))) return;
  katEkleniyor = false; katTaslak = '';
  if ($('#katAd')) $('#katAd').blur();
  location.hash = '#k/' + encodeURIComponent(kategoriBul(depo.durum, ad));
}
function kategoriSil(ad) {
  const n = gorevler.filter(g => icinde(ad, g)).length, hedef = tasimaHedefi(ad), alt = altMi(ad);
  if (!dene(() => islem({t: 'katSil', ad}))) return;
  silOnayi = false; acikId = null;
  bildir('“' + (alt ? altAd(ad) : ad) + '” silindi' + (n ? ', ' + n + ' iş “' + hedef + '” kategorisine taşındı.' : '.'));
  const donus = alt ? '#k/' + encodeURIComponent(hedef) : '#g/hepsi';      // alt kategori silinince ana kategorisine dönülür
  if (location.hash === donus) ciz(); else location.hash = donus;
}
function altKategoriEkle(ad) {
  const tam = anaAd(gorunum.ad) + AYRAC + ad;
  if (!dene(() => islem({t: 'katEkle', ad: tam}))) return;
  altEkleniyor = false; altTaslak = '';
  if (document.activeElement && document.activeElement.classList.contains('alt-ad')) document.activeElement.blur();
  location.hash = '#k/' + encodeURIComponent(kategoriBul(depo.durum, tam));
}
let bildirimZamani;
function bildir(metin, dugmeler) {
  const b = $('#bildirim');
  b.innerHTML = '<span></span>';
  $('span', b).textContent = metin;
  (dugmeler || []).forEach(d => {
    const el = document.createElement('button');
    el.type = 'button'; el.textContent = d.ad;
    el.onclick = () => { bildirKapat(); d.islem(); };
    b.appendChild(el);
  });
  b.hidden = false;
  clearTimeout(bildirimZamani);
  bildirimZamani = setTimeout(bildirKapat, dugmeler ? 10000 : 5000);
}
function bildirKapat() { $('#bildirim').hidden = true; }

/* ---------- biten işin devamı ---------- */
function devamAc(g) {             // eski ad seçili gelir: yazınca silinir, ok tuşuyla düzeltilir
  devamOnceki = g;
  const f = $('#devam');
  f.baslik.value = g.baslik; f.tarih.value = '';
  f.hidden = false;
  f.baslik.focus(); f.baslik.setSelectionRange(0, f.baslik.value.length, 'backward');
  f.baslik.scrollLeft = 0;          // dar alanda da adın başı görünsün
}
function devamKapat() { $('#devam').hidden = true; devamOnceki = null; }
function kaydir(id) {
  const li = liBul(id);
  if (!li) return;
  li.scrollIntoView({block: 'center'});
  $('.govde', li).focus({preventScroll: true});
}
function isiGoster(id) {          // bağlantılı işi kendi görünümünde açar
  const g = bul(id);
  if (!g) return;
  if (arama) { arama = ''; $('#ara').value = ''; }
  const ayni = g.bitti ? gorunum.tur === 'g' && gorunum.ad === 'biten' : gorunum.tur === 'k' && gorunum.ad === g.kategori;
  if (ayni) { acikId = id; ciz(); kaydir(id); }
  else { bekleyenAcik = id; location.hash = g.bitti ? '#g/biten' : '#k/' + encodeURIComponent(g.kategori); }
}

/* ---------- olaylar: liste ---------- */
$('#liste').addEventListener('click', e => {
  const hedef = e.target.closest('[data-is]');
  if (!hedef || hedef.dataset.is === 'bitir') return;
  const li = hedef.closest('li');
  const id = li && li.dataset.id;
  const is = hedef.dataset.is;
  if (is === 'grup') {
    const ad = hedef.dataset.ad;
    if (kapali.has(ad)) kapali.delete(ad); else kapali.add(ad);
    try { localStorage.setItem('yapilacaklar.kapali', JSON.stringify([...kapali])); } catch (err) {}
    ciz();
  } else if (is === 'ac') {
    acikId = acikId === id ? null : id;
    ciz();
    const yeniLi = acikId && liBul(acikId);
    if (yeniLi) { $('.govde', yeniLi).focus(); if (DAR.matches) yeniLi.scrollIntoView({block: 'nearest'}); }
  } else if (is === 'kapat') {
    acikId = null; ciz();
    const eski = liBul(id);
    if (eski) $('.govde', eski).focus();
  } else if (is === 'git') {
    isiGoster(hedef.dataset.hedef);
  } else if (is === 'sil') {
    if (hedef.classList.contains('onayli')) return sil(id);
    hedef.classList.add('onayli'); hedef.textContent = 'Silinsin mi?';
    setTimeout(() => { if (hedef.isConnected) { hedef.classList.remove('onayli'); hedef.textContent = 'Sil'; } }, 3500);
  }
});
$('#liste').addEventListener('change', e => {
  const li = e.target.closest('li');
  if (!li) return;
  if (e.target.dataset.is === 'bitir') return bitir(li.dataset.id, e.target.checked);
  if (!e.target.closest('.duzenle') || !e.target.name) return;
  let deger = e.target.value;
  if (e.target.name === 'baslik' && !deger.trim()) {       // boş başlık kaydedilmez, eskisi geri gelir
    const g = bul(li.dataset.id);
    e.target.value = g ? g.baslik : '';
    return;
  }
  if (e.target.name === 'tarih' && !deger) deger = null;
  alanKaydet(li.dataset.id, {[e.target.name]: deger});
});
$('#liste').addEventListener('input', e => { if (e.target.tagName === 'TEXTAREA') boyla(e.target); });
$('#liste').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') e.target.blur();
});
document.addEventListener('focusout', () => setTimeout(() => {
  if (depo && bekleyenCizim && !mesgul() && !acikId) ciz();
}, 60));

/* ---------- olaylar: kategoriler ---------- */
const nav = $('#nav');
nav.addEventListener('click', e => {
  if (!e.target.closest('#katEkle')) return;
  katEkleniyor = true; katTaslak = '';
  yanCiz();
  $('#katAd').focus();
});
nav.addEventListener('input', e => { if (e.target.id === 'katAd') katTaslak = e.target.value; });
nav.addEventListener('submit', e => {
  if (e.target.id !== 'katForm') return;
  e.preventDefault();
  const ad = katTaslak.trim();
  if (ad) kategoriEkle(ad);
});
/* alt kategori: düğme görünüm başlığında; ad alanı masaüstünde yan sütunda, dar ekranda alt şeritte açılır */
$('#altEkle').addEventListener('click', () => {
  altEkleniyor = true; altTaslak = '';
  ciz();
  const alan = [...document.querySelectorAll('.alt-ad')].find(e => e.offsetParent);
  if (alan) alan.focus();
});
const yan = $('.yan');
yan.addEventListener('input', e => { if (e.target.classList.contains('alt-ad')) altTaslak = e.target.value; });
yan.addEventListener('submit', e => {
  if (!e.target.classList.contains('alt-form')) return;
  e.preventDefault();
  const ad = altTaslak.trim();
  if (ad) altKategoriEkle(ad);
});
yan.addEventListener('focusout', e => {
  if (!e.target.classList.contains('alt-ad')) return;
  setTimeout(() => { if (altEkleniyor && !altTaslak.trim()) { altEkleniyor = false; ciz(); } }, 80);
});
nav.addEventListener('focusout', e => {
  if (e.target.id !== 'katAd') return;
  setTimeout(() => { if (katEkleniyor && !katTaslak.trim()) { katEkleniyor = false; yanCiz(); } }, 80);
});
$('#katSil').addEventListener('click', () => { silOnayi = true; ciz(); $('#katOnayHayir').focus(); });
$('#katOnayHayir').addEventListener('click', () => { silOnayi = false; ciz(); $('#katSil').focus(); });
$('#katOnayEvet').addEventListener('click', () => { if (gorunum.tur === 'k') kategoriSil(gorunum.ad); });
$('#cikis').addEventListener('click', cikis);
$('#cikisAlt').addEventListener('click', e => {      // telefonda sayfanın sonunda; yanlış dokunuşla çıkılmasın diye iki adım
  const d = e.currentTarget;
  if (d.classList.contains('onayli')) return cikis();
  d.classList.add('onayli'); d.textContent = 'Çıkılsın mı? Anahtar ve parola bu cihazdan silinir.';
  setTimeout(() => { d.classList.remove('onayli'); d.textContent = 'Çıkış'; }, 4000);
});

/* ---------- olaylar: ekleme, arama, klavye ---------- */
const form = $('#ekle');
form.addEventListener('input', () => form.classList.toggle('dolu', !!form.baslik.value.trim()));
form.addEventListener('submit', e => {
  e.preventDefault();
  const baslik = form.baslik.value.trim();
  if (!baslik) return form.baslik.focus();
  const id = yeniKimlik();
  if (!dene(() => islem({t: 'ekle', gorev: {id, baslik, kategori: form.kategori.value, tarih: form.tarih.value || null, olusturma: simdi()}}))) return;
  form.baslik.value = ''; form.tarih.value = ''; form.classList.remove('dolu');
  ciz();
  form.baslik.focus();
  if (!gorunen().some(g => g.id === id)) bildir('“' + bul(id).kategori + '” kategorisine eklendi.');
});
$('#devam').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.currentTarget, onceki = devamOnceki;
  const baslik = f.baslik.value.trim();
  if (!baslik || !onceki) return f.baslik.focus();
  const id = yeniKimlik();
  if (!dene(() => islem({t: 'ekle', gorev: {id, baslik, tarih: f.tarih.value || null, onceki: onceki.id,
    kategori: kategoriler.includes(onceki.kategori) ? onceki.kategori : '', olusturma: simdi()}}))) return;
  devamKapat(); ciz();
  bildir('Devamı eklendi: ' + baslik);
});
$('#devamKapat').addEventListener('click', devamKapat);
function formuHazirla() {      // kategori görünümündeyken yeni iş o kategoriye girer
  if (gorunum.tur === 'k' && kategoriler.includes(gorunum.ad)) form.kategori.value = gorunum.ad;
}

$('#ara').addEventListener('input', e => { arama = e.target.value.trim(); acikId = null; silOnayi = false; ciz(); });
window.addEventListener('hashchange', () => {
  gorunum = hashOku(); acikId = bekleyenAcik; bekleyenAcik = null; silOnayi = false; altEkleniyor = false; altTaslak = '';
  if (!depo) return;
  if (arama) { arama = ''; $('#ara').value = ''; }
  ciz(); formuHazirla(); sekmeyiGoster();
  if (acikId) kaydir(acikId); else window.scrollTo(0, 0);
});
document.addEventListener('keydown', e => {
  if (!depo) return;
  const t = e.target;
  const yaziyor = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
  if (e.key === 'Escape') {
    if (!$('#devam').hidden) devamKapat();
    else if (t.id === 'katAd') { katEkleniyor = false; katTaslak = ''; t.blur(); yanCiz(); }
    else if (t.classList.contains('alt-ad')) { altEkleniyor = false; altTaslak = ''; t.blur(); ciz(); }
    else if (t.id === 'ara' && arama) { t.value = ''; arama = ''; ciz(); }
    else if (silOnayi) { silOnayi = false; ciz(); }
    else if (acikId) { const id = acikId; acikId = null; ciz(); const li = liBul(id); if (li) $('.govde', li).focus(); }
    else if (yaziyor) t.blur();
    return;
  }
  if (yaziyor || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); $('#yeni').focus(); }
  else if (e.key === '/') { e.preventDefault(); $('#ara').focus(); }
});
window.addEventListener('beforeunload', e => { if (depo && depo.kuyruk.length) { e.preventDefault(); e.returnValue = ''; } });

baslat();
})();
