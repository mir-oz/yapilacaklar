/* İşlerin durduğu özel depo. Burada gizli bir şey yok: erişim anahtarı ve parola yalnızca senin cihazında durur. */
(function (g) {
  g.YAPILACAKLAR_AYAR = {sahip: 'mir-oz', depo: 'yapilacaklar-veri', dal: 'main'};
  if (typeof module !== 'undefined' && module.exports) module.exports = g.YAPILACAKLAR_AYAR;
})(typeof globalThis !== 'undefined' ? globalThis : this);
