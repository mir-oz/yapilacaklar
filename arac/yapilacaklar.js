#!/usr/bin/env node
/* Yapılacaklar — komut satırı (Terminal ve Claude oturumları için).

   node yapilacaklar.js listele [--kategori K] [--hepsi]
   node yapilacaklar.js ekle "İş adı" [--kategori K] [--tarih YYYY-AA-GG] [--oncelik yuksek|orta|dusuk]
                                      [--detay "..."] [--kaynak "..."] [--onceki <id>]
   node yapilacaklar.js bitir <id>
   node yapilacaklar.js parola        parolayı bir kez sorar, Mac'in Anahtar Zinciri'ne kaydeder

   GitHub'a `gh` oturumuyla bağlanır; parolayı Anahtar Zinciri'nden okur. İkisi de bu bilgisayardan çıkmaz. */
const {execFileSync} = require('node:child_process');
const os = require('node:os');
const AYAR = require('../ayar.js');
const {Depo, Git, simdi, yeniKimlik, kategoriBul, AYRAC} = require('../depo.js');
const SERVIS = 'yapilacaklar-parola';
if (process.env.YAPILACAKLAR_DAL) AYAR.dal = process.env.YAPILACAKLAR_DAL;      // yalnızca deneme için
const BU = 'node ' + __filename;

function cik(mesaj) { console.error(mesaj); process.exit(1); }
function git() {
  let token;
  try { token = String(execFileSync('gh', ['auth', 'token'], {stdio: ['ignore', 'pipe', 'ignore']})).trim(); }
  catch (e) { cik('GitHub oturumu yok. Önce `gh auth login` çalıştır.'); }
  return new Git(Object.assign({}, AYAR, {token}));
}
function parolaOku() {
  if (process.env.YAPILACAKLAR_PAROLA) return process.env.YAPILACAKLAR_PAROLA;   // yalnızca deneme için
  let ham;
  try { ham = String(execFileSync('security', ['find-generic-password', '-s', SERVIS, '-w'], {stdio: ['ignore', 'pipe', 'ignore']})).replace(/\n$/, ''); }
  catch (e) { cik('Parola Anahtar Zinciri\'nde yok. Terminal\'de bir kez şunu çalıştır:\n  ' + BU + ' parola'); }
  return ham.startsWith('b64:') ? Buffer.from(ham.slice(4), 'base64').toString('utf8') : ham;
}
function gizliSor(soru) {
  if (!process.stdin.isTTY) cik('Parola yalnızca Terminal\'de sorulabilir. Terminal\'i açıp şunu çalıştır:\n  ' + BU + ' parola');
  return new Promise(coz => {
    const rl = require('node:readline').createInterface({input: process.stdin, output: process.stdout, terminal: true});
    process.stdout.write(soru);
    rl._writeToOutput = () => {};               // yazılanı ekranda gösterme
    rl.question('', cevap => { rl.close(); process.stdout.write('\n'); coz(cevap); });
  });
}
function secenekler(argv) {
  const s = {_: []};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { s._.push(argv[i]); continue; }
    const ad = argv[i].slice(2);
    if (ad === 'hepsi') s[ad] = true;
    else { if (i + 1 >= argv.length) cik('--' + ad + ' için değer gerekli.'); s[ad] = argv[++i]; }
  }
  return s;
}
async function ac() { return Depo.ac(git(), parolaOku()); }

async function main() {
  const [komut, ...kalan] = process.argv.slice(2);
  const s = secenekler(kalan);
  if (komut === 'parola') {
    const g = git();
    const parola = await gizliSor('Liste parolası: ');
    await Depo.ac(g, parola);                    // yanlışsa burada durur, kaydetmez
    execFileSync('security', ['add-generic-password', '-U', '-a', os.userInfo().username, '-s', SERVIS, '-w', 'b64:' + Buffer.from(parola, 'utf8').toString('base64')]);
    console.log('Parola doğru; Anahtar Zinciri\'ne kaydedildi.');
  } else if (komut === 'listele') {
    const d = await ac();
    let isler = d.durum.gorevler.filter(g => s.hepsi || !g.bitti);
    let kategoriler = d.durum.kategoriler;
    if (s.kategori) {
      const k = kategoriBul(d.durum, s.kategori);
      if (!k) cik('Böyle bir kategori yok: ' + s.kategori + '. Var olanlar: ' + kategoriler.join(', ') + '.');
      kategoriler = kategoriler.filter(x => x === k || x.startsWith(k + AYRAC));      // ana kategori, alt kategorileriyle
    }
    let toplam = 0;
    for (const k of kategoriler) {
      const grup = isler.filter(g => g.kategori === k).sort((a, b) => (a.tarih || '9999').localeCompare(b.tarih || '9999'));
      toplam += grup.length;
      console.log('\n' + k + ' (' + grup.length + ')');
      for (const g of grup) {
        const ek = [g.tarih, g.oncelik === 'yuksek' ? 'yüksek' : null, g.bitti ? 'bitti' : null].filter(Boolean);
        console.log('  ' + g.id + '  ' + g.baslik + (ek.length ? '  [' + ek.join(', ') + ']' : ''));
      }
    }
    console.log('\n' + toplam + ' iş');
  } else if (komut === 'ekle') {
    if (!s._[0]) cik('İş adı gerekli.');
    const d = await ac();
    const id = yeniKimlik();
    d.islem({t: 'ekle', gorev: {id, baslik: s._[0], kategori: s.kategori || '', tarih: s.tarih || null, oncelik: s.oncelik || 'orta',
      detay: s.detay || '', kaynak: s.kaynak || '', onceki: s.onceki || null, olusturma: simdi()}});
    await d.kaydet(true);
    const g = d.durum.gorevler.find(x => x.id === id);
    console.log('Eklendi (' + g.kategori + '): ' + g.id + '  ' + g.baslik);
  } else if (komut === 'bitir') {
    if (!s._[0]) cik('İşin kimliği gerekli (listele gösterir).');
    const d = await ac();
    d.islem({t: 'guncelle', id: s._[0], alanlar: {bitti: true, bittiTarih: simdi()}});
    await d.kaydet(true);
    console.log('Bitti: ' + d.durum.gorevler.find(x => x.id === s._[0]).baslik);
  } else {
    console.log('Kullanım:\n  ' + BU + ' listele [--kategori K] [--hepsi]\n  ' + BU + ' ekle "İş adı" [--kategori K] [--tarih YYYY-AA-GG] [--oncelik yuksek|orta|dusuk] [--detay "..."] [--kaynak "..."] [--onceki <id>]\n  ' + BU + ' bitir <id>\n  ' + BU + ' parola');
  }
}
main().then(() => process.exit(0), e => cik(e && e.kod ? e.message : 'Beklenmeyen hata: ' + (e && e.message || e)));
