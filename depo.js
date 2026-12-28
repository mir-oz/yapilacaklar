/* Yapılacaklar — depo katmanı.
   İşleri bu cihazda parolayla şifreler, GitHub'daki özel depoya yalnızca şifreli metni yazar.
   Aynı dosya tarayıcıda (<script>) ve Node'da (require) çalışır: fetch, WebCrypto, CompressionStream.

   Depodaki dosyalar:
     anahtar.json          parola türetme bilgisi (tuz, tur sayısı). Gizli değil.
     acik.sifreli          kategoriler + açık işler
     biten-YYYY-AA.sifreli o ay biten işler
   Her kayıt tek commit'tir; liste başka yerden değiştiyse çekilir, bekleyen işlemler üstüne yeniden uygulanır. */
(function (g) {
'use strict';

const API = 'https://api.github.com';
const TUR = 600000;
const ACIK = 'acik.sifreli', ANAHTAR = 'anahtar.json';
const ONCELIK = ['yuksek', 'orta', 'dusuk'], KIMDE = ['ben', 'claude', 'bekliyor'];
const ALANLAR = ['id', 'baslik', 'kategori', 'detay', 'tarih', 'kimde', 'oncelik', 'bitti', 'bittiTarih', 'olusturma', 'kaynak', 'onceki'];
const enc = new TextEncoder(), dec = new TextDecoder();

class DepoHatasi extends Error {
  constructor(kod, mesaj, durum) { super(mesaj); this.kod = kod; this.durum = durum; }
}

/* ---------- küçük yardımcılar ---------- */
const b64 = {
  yaz(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); },
  oku(s) { const b = atob(String(s).replace(/\s/g, '')); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; },
};
async function akis(u8, Tur) {
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new Tur('gzip'))).arrayBuffer());
}
function simdi() {
  const d = new Date(), i = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + i(d.getMonth() + 1) + '-' + i(d.getDate()) + 'T' + i(d.getHours()) + ':' + i(d.getMinutes()) + ':' + i(d.getSeconds());
}
function yeniKimlik() {
  return 'g' + [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const duz = s => String(s).trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');
function tarihMi(t) {                 // YYYY-AA-GG ve takvimde var olan bir gün
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const [y, a, gun] = t.split('-').map(Number);
  const d = new Date(y, a - 1, gun);
  return d.getFullYear() === y && d.getMonth() === a - 1 && d.getDate() === gun;
}

/* ---------- şifreleme ---------- */
async function anahtarTuret(parola, tuz, tur) {
  const ham = await crypto.subtle.importKey('raw', enc.encode(String(parola).normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt: b64.oku(tuz), iterations: tur},
    ham, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);      // anahtar dışarı çıkarılamaz
}
async function sifrele(anahtar, yol, metin) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sikisik = await akis(enc.encode(metin), CompressionStream);
  const c = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: enc.encode(yol)}, anahtar, sikisik);
  return JSON.stringify({s: 1, iv: b64.yaz(iv), v: b64.yaz(new Uint8Array(c))}) + '\n';
}
async function coz(anahtar, yol, dosya) {
  const o = JSON.parse(dosya);
  const acik = await crypto.subtle.decrypt({name: 'AES-GCM', iv: b64.oku(o.iv), additionalData: enc.encode(yol)}, anahtar, b64.oku(o.v));
  return dec.decode(await akis(new Uint8Array(acik), DecompressionStream));
}

/* ---------- liste durumu: {kategoriler: [ad], gorevler: [iş]} ----------
   Alt kategori ayrı bir alan değil, adın kendisi: "Ana › Alt". Böylece dosya biçimi değişmez, eski sürüm de
   okuyabilir. Tek düzey vardır; alt kategoriler listede ana kategorisinin hemen ardında durur ve tam ad
   en çok 40 karakterdir (eski sürüm 40'tan uzun adı keser). */
const AYRAC = ' › ';
const altMi = k => k.includes(AYRAC);
const anaAd = k => altMi(k) ? k.slice(0, k.indexOf(AYRAC)) : k;
const altAd = k => altMi(k) ? k.slice(k.indexOf(AYRAC) + AYRAC.length) : '';
const tamBul = (durum, ad) => durum.kategoriler.find(k => duz(k) === duz(ad)) || null;
function kategoriBul(durum, ad) {     // "Ana/Alt" ve "Ana > Alt" yazımı da kabul edilir
  const a = String(ad == null ? '' : ad);
  return tamBul(durum, a) || (/[\/>›]/.test(a) ? tamBul(durum, a.split(/[\/>›]/).map(x => x.trim()).join(AYRAC)) : null);
}
function varsayilanKategori(durum) { return tamBul(durum, 'Diğer') || durum.kategoriler[0]; }
function duzenliKategoriler(liste) {  // alt kategoriler ana kategorisinin ardına; ana kategorisi eksikse eklenir
  const analar = [];
  for (const k of liste) {
    const a = anaAd(k);
    if (!analar.some(x => duz(x) === duz(a))) analar.push(liste.find(x => !altMi(x) && duz(x) === duz(a)) || a);
  }
  const sonuc = [];
  for (const a of analar) {
    sonuc.push(a);
    for (const k of liste) {
      const tam = a + AYRAC + altAd(k);
      if (altMi(k) && duz(anaAd(k)) === duz(a) && !sonuc.some(x => duz(x) === duz(tam))) sonuc.push(tam);
    }
  }
  return sonuc;
}

function temizDurum(ham) {            // dışarıdan gelen veriyi (içe aktarma, eski dosya) güvenli hâle getirir
  const durum = {kategoriler: [], gorevler: []};
  for (const k of Array.isArray(ham && ham.kategoriler) ? ham.kategoriler : []) {
    const ad = String(k).trim().replace(/\s+/g, ' ').slice(0, 40);
    if (ad && !tamBul(durum, ad)) durum.kategoriler.push(ad);
  }
  const isler = Array.isArray(ham && ham.gorevler) ? ham.gorevler.filter(x => x && typeof x === 'object') : [];
  if (!durum.kategoriler.length) {
    for (const x of isler) { const ad = String(x.kategori || '').trim(); if (ad && !tamBul(durum, ad)) durum.kategoriler.push(ad.slice(0, 40)); }
    if (!durum.kategoriler.length) durum.kategoriler.push('Genel');
  }
  durum.kategoriler = duzenliKategoriler(durum.kategoriler);
  const kimlikler = new Set();
  for (const x of isler) {
    const bitti = !!x.bitti;
    const is = {
      id: x.id && !kimlikler.has(x.id) ? String(x.id) : yeniKimlik(),
      baslik: String(x.baslik || '').trim().slice(0, 300) || '(adsız iş)',
      kategori: kategoriBul(durum, x.kategori || '') || varsayilanKategori(durum),
      detay: String(x.detay || '').slice(0, 5000),
      tarih: x.tarih && tarihMi(String(x.tarih)) ? String(x.tarih) : null,
      kimde: KIMDE.includes(x.kimde) ? x.kimde : 'ben',
      oncelik: ONCELIK.includes(x.oncelik) ? x.oncelik : 'orta',
      bitti,
      bittiTarih: bitti ? String(x.bittiTarih || simdi()) : null,
      olusturma: String(x.olusturma || simdi()),
      kaynak: String(x.kaynak || '').slice(0, 200),
      onceki: x.onceki ? String(x.onceki) : null,
    };
    kimlikler.add(is.id);
    durum.gorevler.push(is);
  }
  for (const is of durum.gorevler) if (is.onceki && (!kimlikler.has(is.onceki) || is.onceki === is.id)) is.onceki = null;
  return durum;
}

function dosyalara(durum) {           // durum → Map(yol → düz metin). Değişmeyen dosya aynı metni verir.
  const m = new Map();
  m.set(ACIK, JSON.stringify({surum: 1, kategoriler: durum.kategoriler, gorevler: durum.gorevler.filter(x => !x.bitti)}));
  const aylar = new Map();
  for (const x of durum.gorevler) {
    if (!x.bitti) continue;
    const ay = /^\d{4}-\d{2}/.test(x.bittiTarih || '') ? x.bittiTarih.slice(0, 7) : '0000-00';
    if (!aylar.has(ay)) aylar.set(ay, []);
    aylar.get(ay).push(x);
  }
  for (const ay of [...aylar.keys()].sort()) m.set('biten-' + ay + '.sifreli', JSON.stringify({surum: 1, gorevler: aylar.get(ay)}));
  return m;
}
function durumdan(metinler) {         // Map(yol → düz metin) → durum
  const acik = metinler.has(ACIK) ? JSON.parse(metinler.get(ACIK)) : {};
  const isler = (acik.gorevler || []).slice();
  for (const yol of [...metinler.keys()].filter(y => y.startsWith('biten-')).sort()) isler.push(...(JSON.parse(metinler.get(yol)).gorevler || []));
  return temizDurum({kategoriler: acik.kategoriler, gorevler: isler});
}

/* ---------- işlemler: listeyi değiştiren her şey buradan geçer ---------- */
function gecersiz(mesaj) { return new DepoHatasi('gecersiz', mesaj); }
function alanlariIsle(durum, is, alanlar) {
  const a = alanlar || {};
  if ('baslik' in a) { const b = String(a.baslik || '').trim(); if (!b) throw gecersiz('İş adı boş olamaz.'); is.baslik = b.slice(0, 300); }
  if ('detay' in a) is.detay = String(a.detay || '').trim().slice(0, 5000);
  if ('kaynak' in a) is.kaynak = String(a.kaynak || '').trim().slice(0, 200);
  if ('kategori' in a) {
    const ad = String(a.kategori || '').trim();
    const k = ad ? kategoriBul(durum, ad) : varsayilanKategori(durum);
    if (!k) throw gecersiz('Böyle bir kategori yok: ' + ad + '. Var olanlar: ' + durum.kategoriler.join(', ') + '.');
    is.kategori = k;
  }
  if ('tarih' in a) {
    const t = a.tarih || null;
    if (t !== null && !tarihMi(String(t))) throw gecersiz('Tarih YYYY-AA-GG biçiminde olmalı.');
    is.tarih = t === null ? null : String(t);
  }
  if ('oncelik' in a) { if (!ONCELIK.includes(a.oncelik)) throw gecersiz('Öncelik yuksek, orta ya da dusuk olmalı.'); is.oncelik = a.oncelik; }
  if ('kimde' in a) { if (!KIMDE.includes(a.kimde)) throw gecersiz('kimde: ben, claude ya da bekliyor olmalı.'); is.kimde = a.kimde; }
  if ('onceki' in a) {
    const o = a.onceki || null;
    if (o !== null && (o === is.id || !durum.gorevler.some(x => x.id === o))) throw gecersiz('Bağlanacak iş bulunamadı.');
    is.onceki = o;
  }
  if ('bitti' in a) {
    const b = !!a.bitti;
    if (b !== is.bitti) { is.bitti = b; is.bittiTarih = b ? String(a.bittiTarih || simdi()) : null; }
  }
}
function uygula(durum, op) {          // saf işlev: yeni durum döner, geçersiz işlemde DepoHatasi fırlatır
  const yeni = {kategoriler: durum.kategoriler.slice(), gorevler: durum.gorevler.slice()};
  if (op.t === 'ekle') {
    if (!op.gorev || !String(op.gorev.baslik || '').trim()) throw gecersiz('İş adı boş olamaz.');
    if (yeni.gorevler.some(x => x.id === op.gorev.id)) return durum;            // aynı ekleme ikinci kez uygulanmaz
    const is = {id: op.gorev.id || yeniKimlik(), baslik: '', kategori: varsayilanKategori(yeni), detay: '', tarih: null, kimde: 'ben',
      oncelik: 'orta', bitti: false, bittiTarih: null, olusturma: String(op.gorev.olusturma || simdi()), kaynak: '', onceki: null};
    alanlariIsle(yeni, is, op.gorev);
    yeni.gorevler.push(is);
  } else if (op.t === 'guncelle') {
    const i = yeni.gorevler.findIndex(x => x.id === op.id);
    if (i < 0) throw new DepoHatasi('yok', 'Bu iş artık listede yok.');
    const is = Object.assign({}, yeni.gorevler[i]);
    alanlariIsle(yeni, is, op.alanlar);
    yeni.gorevler[i] = is;
  } else if (op.t === 'sil') {
    if (!yeni.gorevler.some(x => x.id === op.id)) throw new DepoHatasi('yok', 'Bu iş artık listede yok.');
    yeni.gorevler = yeni.gorevler.filter(x => x.id !== op.id).map(x => x.onceki === op.id ? Object.assign({}, x, {onceki: null}) : x);
  } else if (op.t === 'katEkle') {      // ad "Ana › Alt" biçimindeyse alt kategori
    const parca = String(op.ad || '').split('›').map(x => x.trim().replace(/\s+/g, ' '));
    if (parca.length > 2) throw gecersiz('Alt kategorinin altına kategori açılamaz.');
    if (parca.length === 1) {
      const ad = parca[0].slice(0, 40);
      if (!ad) throw gecersiz('Kategori adı boş olamaz.');
      if (tamBul(yeni, ad)) throw gecersiz('Bu kategori zaten var.');
      yeni.kategoriler.push(ad);
    } else {
      if (!parca[0] || !parca[1]) throw gecersiz('Alt kategori adı boş olamaz.');
      const ust = tamBul(yeni, parca[0]);
      if (!ust || altMi(ust)) throw gecersiz('Böyle bir ana kategori yok: ' + parca[0] + '.');
      const tam = ust + AYRAC + parca[1];
      if (tam.length > 40) throw gecersiz('Alt kategori adı çok uzun: bu kategoride en çok ' + (40 - ust.length - AYRAC.length) + ' karakter olabilir.');
      if (tamBul(yeni, tam)) throw gecersiz('Bu alt kategori zaten var.');
      let yer = yeni.kategoriler.indexOf(ust) + 1;                 // ana kategorinin son alt kategorisinden sonra
      while (yer < yeni.kategoriler.length && yeni.kategoriler[yer].startsWith(ust + AYRAC)) yer++;
      yeni.kategoriler.splice(yer, 0, tam);
    }
  } else if (op.t === 'katSil') {       // alt kategori: işler ana kategoriye; ana kategori: alt kategorileriyle silinir
    const k = kategoriBul(yeni, op.ad);
    if (!k) throw new DepoHatasi('yok', 'Böyle bir kategori yok.');
    const giden = altMi(k) ? x => x === k : x => x === k || x.startsWith(k + AYRAC);
    if (!altMi(k) && yeni.kategoriler.filter(x => !altMi(x)).length === 1) throw gecersiz('Son kategori silinemez.');
    yeni.kategoriler = yeni.kategoriler.filter(x => !giden(x));
    const hedef = altMi(k) ? anaAd(k) : varsayilanKategori(yeni);
    yeni.gorevler = yeni.gorevler.map(x => giden(x.kategori) ? Object.assign({}, x, {kategori: hedef}) : x);
  } else throw gecersiz('Bilinmeyen işlem.');
  return yeni;
}
const sessizUygula = (durum, op) => { try { return uygula(durum, op); } catch (e) { return durum; } };   // çakışma sonrası yeniden uygularken

/* ---------- GitHub ---------- */
class Git {
  constructor(a) { this.sahip = a.sahip; this.depo = a.depo; this.dal = a.dal || 'main'; this.token = a.token; }
  async istek(yontem, yol, govde) {
    let y;
    try {
      y = await fetch(API + '/repos/' + this.sahip + '/' + this.depo + yol, {
        method: yontem, cache: 'no-store',
        headers: Object.assign({Authorization: 'Bearer ' + this.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'},
          govde ? {'Content-Type': 'application/json'} : {}),
        body: govde ? JSON.stringify(govde) : undefined,
      });
    } catch (e) { throw new DepoHatasi('ag', 'GitHub\'a ulaşılamıyor. İnternet bağlantını denetle.'); }
    if (y.ok) return y.status === 204 ? null : y.json();
    let mesaj = '';
    try { mesaj = (await y.json()).message || ''; } catch (e) {}
    if (y.status === 401) throw new DepoHatasi('anahtar', 'Erişim anahtarı geçersiz ya da süresi dolmuş.', 401);
    if (y.status === 404) throw new DepoHatasi('depo', 'Depo bulunamadı ya da anahtarın bu depoya yetkisi yok.', 404);
    if (y.status === 403 || y.status === 429)
      throw new DepoHatasi(/rate limit/i.test(mesaj) ? 'sinir' : 'yetki', /rate limit/i.test(mesaj) ? 'GitHub istek sınırı doldu, biraz sonra yeniden dene.' : 'Anahtarın bu işleme yetkisi yok (İçerik: okuma ve yazma gerekli).', y.status);
    throw new DepoHatasi('sunucu', 'GitHub hatası (' + y.status + ')' + (mesaj ? ': ' + mesaj : ''), y.status);
  }
  async bas() { return (await this.istek('GET', '/git/ref/heads/' + encodeURIComponent(this.dal))).object.sha; }
  async agac(commit) {
    const r = await this.istek('GET', '/git/trees/' + commit);
    return {sha: r.sha, dosyalar: new Map(r.tree.filter(e => e.type === 'blob').map(e => [e.path, e.sha]))};
  }
  async blob(sha) { return dec.decode(b64.oku((await this.istek('GET', '/git/blobs/' + sha)).content)); }
  async yaz(ust, agacSha, degisen, mesaj) {      // degisen: Map(yol → metin | null). Tek commit; dal ilerlemişse 'cakisma'.
    const tree = [...degisen].map(([path, content]) => content === null
      ? {path, mode: '100644', type: 'blob', sha: null} : {path, mode: '100644', type: 'blob', content});
    const a = await this.istek('POST', '/git/trees', {base_tree: agacSha, tree});
    const c = await this.istek('POST', '/git/commits', {message: mesaj, tree: a.sha, parents: [ust]});
    try { await this.istek('PATCH', '/git/refs/heads/' + encodeURIComponent(this.dal), {sha: c.sha, force: false}); }
    catch (e) { if (e.durum === 422 || e.durum === 409) throw new DepoHatasi('cakisma', 'Liste başka bir yerden değişmiş.'); throw e; }
    return {bas: c.sha, agac: a.sha, dosyalar: new Map(a.tree.filter(e => e.type === 'blob').map(e => [e.path, e.sha]))};
  }
}

/* ---------- depo ---------- */
class Depo {
  constructor(git, anahtar, bilgi) {
    this.git = git; this.anahtar = anahtar; this.bilgi = bilgi;
    this.uzak = {kategoriler: [], gorevler: []};   // GitHub'daki son bilinen durum
    this.kuyruk = [];                              // henüz kaydedilmemiş işlemler
    this.durum = this.uzak;                        // ekranda görünen: uzak + kuyruk
    this.bas = null; this.agacSha = null; this.shalar = new Map(); this.metinler = new Map();
    this.hal = 'hazir';                            // hazir | kaydediyor | bekliyor | hata
    this.sonHata = null; this.sonKayit = null;
    this.dinleyiciler = []; this.mesgul = false; this.zaman = null;
  }

  /* Depoya bakar: anahtar geçerli mi, liste kurulmuş mu. */
  static async yokla(git) {
    const bas = await git.bas();
    const agac = await git.agac(bas);
    let bilgi = null;
    if (agac.dosyalar.has(ANAHTAR)) {
      try { bilgi = JSON.parse(await git.blob(agac.dosyalar.get(ANAHTAR))); } catch (e) { throw new DepoHatasi('bozuk', 'anahtar.json okunamıyor.'); }
      if (!bilgi || !bilgi.tuz || !(bilgi.tur > 0)) throw new DepoHatasi('bozuk', 'anahtar.json beklenen biçimde değil.');
    }
    return {bas, agac, bilgi, kurulu: !!bilgi};
  }

  /* Kurulu listeyi açar. sir: parola (metin) ya da daha önce türetilmiş anahtar (CryptoKey). */
  static async ac(git, sir, yoklama) {
    const y = yoklama || await Depo.yokla(git);
    if (!y.kurulu) throw new DepoHatasi('kurulu-degil', 'Bu depoda henüz liste yok.');
    const anahtar = typeof sir === 'string' ? await anahtarTuret(sir, y.bilgi.tuz, y.bilgi.tur) : sir;
    const d = new Depo(git, anahtar, y.bilgi);
    await d._yukle(y.bas, y.agac);
    return d;
  }

  /* Boş depoda listeyi kurar: parola bilgisini ve (varsa içe aktarılan) ilk işleri tek commit'le yazar. */
  static async kur(git, parola, ilk, yoklama) {
    const y = yoklama || await Depo.yokla(git);
    if (y.kurulu) throw new DepoHatasi('kurulu', 'Bu depoda zaten bir liste var.');
    const bilgi = {s: 1, kdf: 'PBKDF2-SHA256', tur: TUR, tuz: b64.yaz(crypto.getRandomValues(new Uint8Array(16)))};
    const anahtar = await anahtarTuret(parola, bilgi.tuz, bilgi.tur);
    const d = new Depo(git, anahtar, bilgi);
    const hedef = temizDurum(ilk || {});
    const metinler = dosyalara(hedef);
    const degisen = new Map([[ANAHTAR, JSON.stringify(bilgi, null, 1) + '\n']]);
    for (const [yol, metin] of metinler) degisen.set(yol, await sifrele(anahtar, yol, metin));
    const s = await git.yaz(y.bas, y.agac.sha, degisen, 'Liste kuruldu');
    d.bas = s.bas; d.agacSha = s.agac; d.shalar = s.dosyalar; d.metinler = metinler; d.sonKayit = new Date();
    d.uzak = d.durum = durumdan(metinler);          // sıra, yeniden açıldığındakiyle aynı olsun
    return d;
  }

  dinle(fn) { this.dinleyiciler.push(fn); }
  /* tur: 'islem' (bu cihazdaki değişiklik), 'veri' (uzaktan gelen değişiklik), 'hal' (kayıt durumu) */
  _bildir(tur) { for (const fn of this.dinleyiciler) { try { fn(tur, this); } catch (e) {} } }
  _halYap(hal, hata) { this.hal = hal; this.sonHata = hata || null; this._bildir('hal'); }

  async _yukle(bas, agac) {           // değişen dosyaları indirip çözer
    const yeni = new Map();
    await Promise.all([...agac.dosyalar].filter(([yol]) => yol.endsWith('.sifreli')).map(async ([yol, sha]) => {
      if (this.shalar.get(yol) === sha && this.metinler.has(yol)) { yeni.set(yol, this.metinler.get(yol)); return; }
      const dosya = await this.git.blob(sha);
      try { yeni.set(yol, await coz(this.anahtar, yol, dosya)); }
      catch (e) { throw new DepoHatasi('parola', 'Parola yanlış.'); }
    }));
    this.metinler = new Map([...yeni].sort((a, b) => a[0] < b[0] ? -1 : 1)); this.shalar = agac.dosyalar; this.bas = bas; this.agacSha = agac.sha;
    this.uzak = durumdan(this.metinler);
    this.durum = this.kuyruk.reduce(sessizUygula, this.uzak);
  }

  /* Listeyi değiştirir: önce ekranda, sonra (kısa bir bekleyişle toplu) GitHub'da. Geçersizse hata fırlatır. */
  islem(op) {
    this.durum = uygula(this.durum, op);
    this.kuyruk.push(op);
    this._bildir('islem');
    clearTimeout(this.zaman);
    this.zaman = setTimeout(() => this.kaydet().catch(() => {}), 700);
    return this.durum;
  }

  /* Bekleyen işlemleri yazar. firlat: hata olursa çağırana da bildir (komut satırı için). */
  async kaydet(firlat) {
    clearTimeout(this.zaman);
    if (this.mesgul) { this.yeniden = true; return; }
    this.mesgul = true;
    let cakisma = 0;
    try {
      while (this.kuyruk.length) {
        const n = this.kuyruk.length;
        const hedef = this.kuyruk.slice(0, n).reduce(sessizUygula, this.uzak);
        const metinler = dosyalara(hedef);
        const degisen = new Map();
        for (const [yol, metin] of metinler) if (this.metinler.get(yol) !== metin) degisen.set(yol, await sifrele(this.anahtar, yol, metin));
        for (const yol of this.metinler.keys()) if (!metinler.has(yol)) degisen.set(yol, null);
        if (!degisen.size) { this.kuyruk.splice(0, n); continue; }
        if (this.hal !== 'kaydediyor') this._halYap('kaydediyor');
        try {
          const s = await this.git.yaz(this.bas, this.agacSha, degisen, 'Liste güncellendi');
          this.bas = s.bas; this.agacSha = s.agac; this.shalar = s.dosyalar; this.metinler = metinler; this.uzak = hedef;
          this.kuyruk.splice(0, n);
          this.durum = this.kuyruk.reduce(sessizUygula, this.uzak);
          this.sonKayit = new Date();
        } catch (e) {
          if (e.kod !== 'cakisma' || ++cakisma > 5) throw e;
          const b = await this.git.bas();             // başka yerden değişmiş: çek, bekleyenleri üstüne yeniden uygula
          await this._yukle(b, await this.git.agac(b));
          this._bildir('veri');
        }
      }
      this._halYap('hazir');
    } catch (e) {
      this._halYap(e.kod === 'ag' ? 'bekliyor' : 'hata', e);
      if (e.kod === 'ag' || e.kod === 'sinir' || e.kod === 'sunucu') this.zaman = setTimeout(() => this.kaydet().catch(() => {}), 8000);
      if (firlat) throw e;
    } finally {
      this.mesgul = false;
      if (this.yeniden) { this.yeniden = false; this.zaman = setTimeout(() => this.kaydet().catch(() => {}), 50); }
    }
  }

  /* Başka cihazdan ya da komut satırından gelen değişiklikleri çeker. Değiştiyse true döner. */
  async yenile() {
    if (this.mesgul) return false;
    this.mesgul = true;
    try {
      const bas = await this.git.bas();
      if (bas === this.bas) { if (this.hal === 'bekliyor' && !this.kuyruk.length) this._halYap('hazir'); return false; }
      await this._yukle(bas, await this.git.agac(bas));
      this._bildir('veri');
      return true;
    } finally {
      this.mesgul = false;
      if (this.kuyruk.length) this.zaman = setTimeout(() => this.kaydet().catch(() => {}), 50);
    }
  }
}

g.Depo = Depo;
g.DepoAraclari = {Git, DepoHatasi, anahtarTuret, sifrele, coz, uygula, temizDurum, dosyalara, durumdan, simdi, yeniKimlik, kategoriBul, varsayilanKategori, AYRAC, anaAd, altAd, altMi, ACIK, ANAHTAR};
if (typeof module !== 'undefined' && module.exports) module.exports = {Depo, ...g.DepoAraclari};
})(typeof globalThis !== 'undefined' ? globalThis : this);
