# Yapılacaklar

Tek kişilik yapılacaklar listesi. Bu depoda yalnızca programın kendisi var; işler burada durmaz.

- İşler tarayıcıda parolayla şifrelenir (AES-GCM, anahtar PBKDF2 ile türetilir) ve ayrı, özel bir depoya yalnızca şifreli metin olarak yazılır.
- Erişim anahtarı ve parola yalnızca kullanılan cihazda saklanır; sayfa `api.github.com` dışında hiçbir yere bağlanmaz.
- Sunucu ve derleme adımı yok: `index.html`, `bicim.css`, `uygulama.js`, `depo.js`.

Yayınlamak için: `./yayinla.sh "ne değişti"`.
