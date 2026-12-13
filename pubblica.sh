#!/usr/bin/env bash
# Da eseguire prima di ogni pubblicazione: scrive in sw.js l'elenco dei file dell'app con la loro impronta.
# Così chi ha l'app installata riceve la versione nuova e scarica solo i file cambiati.
set -euo pipefail
cd "$(dirname "$0")"
elenco=""
while IFS= read -r f; do
  elenco+="'$f':'$(sha256sum "$f" | cut -c1-12)',"
done < <(find index.html manifest.webmanifest lib icone -type f \( -name '*.html' -o -name '*.js' -o -name '*.webmanifest' -o -name '*.png' \) | LC_ALL=C sort)
elenco="${elenco%,}"
awk -v riga="const FILE={${elenco}};" '/^const FILE=/{print riga;next}{print}' sw.js > sw.js.nuovo
mv sw.js.nuovo sw.js
# impronta di tutte le icone dei prodotti: quando cambia un'icona, l'app installata le riscarica
impronta=$(find prodotti -type f -name '*.webp' | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-12)
awk -v riga="const PRODOTTI='${impronta}';" '/^const PRODOTTI=/{print riga;next}{print}' sw.js > sw.js.nuovo
mv sw.js.nuovo sw.js
grep -q "^const PRODOTTI='${impronta}';" sw.js
grep -q "^const FILE={'icone/" sw.js
echo "Elenco aggiornato: $(grep -o "':'" sw.js | wc -l) file, $(find prodotti -type f -name '*.webp' | wc -l) icone dei prodotti."
