#!/bin/zsh
# Programdaki değişiklikleri yayınlar: sürüm damgasını yeniler, commit atar, GitHub'a gönderir.
# Site birkaç dakika içinde güncellenir.  Kullanım: ./yayinla.sh "ne değişti"
cd "$(dirname "$0")" || exit 1
damga=$(date +%Y%m%d%H%M%S)
/usr/bin/sed -i '' -E "s/\?s=[0-9]+/?s=$damga/g" index.html
git add -A
if git diff --cached --quiet; then echo "Gönderilecek değişiklik yok."; exit 0; fi
git commit -q -m "${1:-Güncelleme}" && git push -q && echo "Gönderildi ($damga). Site birkaç dakika içinde güncellenir."
