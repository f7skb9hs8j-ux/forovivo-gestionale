# ForoVivo Gestionale

App di inventario del ristorante ForoVivo (Pompei): PWA statica su GitHub Pages, dati su Firebase (Firestore + Auth), lettura delle foto con Gemini (Firebase AI Logic).

## Le due regole del titolare
1. **Semplice**: meno passaggi e meno cose a schermo. Una modifica che aggiunge un tocco o un campo deve giustificarsi.
2. **Fluido**: niente scatti né attese. Si scrive prima sul telefono (Firestore con cache locale) e si sincronizza dopo; nessuna schermata aspetta il server.

## Come è fatta
- Tutta l'app è in `index.html` (stile in alto, script principale in fondo). `lib/` sono librerie già compilate: non si modificano a mano.
- Testi in italiano, dando del Lei a chi usa l'app. Colori bianco, nero e oro. Si scrive «Dehor», non «Dehors». «Inventario» per tutte le scorte; «magazzino» solo per il deposito rispetto al bar.
- Il testo che arriva da fatture, report, IA o archivio passa sempre da `esc()` prima di finire in `innerHTML`.
- Ogni movimento passa da `muovi()`: un solo `writeBatch` con `increment`, così vale anche offline e con più telefoni.
- Prima di ogni commit che cambia un file dell'app: `./pubblica.sh` (aggiorna le impronte in `sw.js`, altrimenti i telefoni non ricevono la versione nuova).

## Prove
`cd prove && npm install && npm run prova` (servono Node 22 e Java 21). Apre l'app vera in Chromium contro gli emulatori di Firebase e controlla le giacenze dopo accesso, importazione, carico, porta al bar, report, fattura, togli, conta, annullamento, uso senza rete e schermo del telefono. Girano anche su GitHub a ogni push (`.github/workflows/prove.yml`).
Ogni correzione di un errore sulle giacenze arriva con la sua prova in `prove/e2e.mjs`.

## Sicurezza
- `firestore.rules` si incolla nella console di Firebase. Entra solo chi ha un documento `staff/<email>`, creato a mano dalla console: le email del personale non vanno mai in questo repository pubblico.
- `FB_CONFIG` contiene solo valori pubblici di Firebase; nessuna chiave privata nel repository.

## Strumenti ECC utili qui
Con il plugin ECC installato: `ecc:security-reviewer`, `ecc:silent-failure-hunter` e `ecc:performance-optimizer` per rivedere le modifiche; `ecc:e2e-testing` per le prove.
