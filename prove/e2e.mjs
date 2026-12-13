// Prove del gestionale: apre l'app vera in Chromium, con Auth e Firestore finti (emulatori di Firebase),
// e controlla che le giacenze tornino dopo ogni operazione. Si lancia con: cd prove && npm i && npm run prova
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const RADICE = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PROGETTO = 'demo-forovivo';
const AUTH = 'http://127.0.0.1:9099', FS = 'http://127.0.0.1:8080';
const DOCS = `${FS}/v1/projects/${PROGETTO}/databases/(default)/documents`;
const PERSONALE = { email: 'barista@forovivo.test', password: 'prova-12345' };
const ESTRANEO = { email: 'estraneo@forovivo.test', password: 'prova-12345' };

let falliti = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) falliti++; };
const vicino = (a, b) => Math.abs(a - b) < 1e-6;

// --- sito statico, come su GitHub Pages ---
const TIPI = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = join(RADICE, p);
    if (!f.startsWith(RADICE) || !(await stat(f)).isFile()) throw 0;
    res.writeHead(200, { 'content-type': TIPI[extname(f)] || 'application/octet-stream' });
    res.end(await readFile(f));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const SITO = `http://127.0.0.1:${server.address().port}/index.html?emu`;

// --- dati finti: due account, uno solo nel personale ---
async function account({ email, password }) {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  if (!r.ok) throw new Error('account non creato: ' + await r.text());
}
const admin = { authorization: 'Bearer owner', 'content-type': 'application/json' };
await fetch(`${DOCS}/staff/${PERSONALE.email}`, { method: 'PATCH', headers: admin, body: JSON.stringify({ fields: { nome: { stringValue: 'Barista di prova' } } }) });
await account(PERSONALE); await account(ESTRANEO);

const valore = v => v.doubleValue ?? (v.integerValue !== undefined ? +v.integerValue : v.stringValue ?? v.booleanValue);
async function prodotto(id) {
  const r = await fetch(`${DOCS}/prodotti/${id}`, { headers: admin });
  if (!r.ok) return null;
  const f = (await r.json()).fields;
  return { giacenza: valore(f.giacenza), dep: valore(f.dep) };
}
// aspetta che sul server (finto) un prodotto arrivi ai numeri attesi
async function aspettaProdotto(id, att, msg) {
  let x;
  for (let i = 0; i < 60; i++) { x = await prodotto(id); if (x && vicino(x.giacenza, att.giacenza) && vicino(x.dep, att.dep)) break; await new Promise(r => setTimeout(r, 150)); }
  ok(x && vicino(x.giacenza, att.giacenza) && vicino(x.dep, att.dep), `${msg}: ${id} totale ${x?.giacenza} (atteso ${att.giacenza}), magazzino ${x?.dep} (atteso ${att.dep})`);
}

const browser = await chromium.launch();
async function entra(pagina, chi) {
  await pagina.goto(SITO);
  await pagina.fill('#aEm', chi.email);
  await pagina.fill('#aPw', chi.password);
  await pagina.click('#aOk');
}

try {
  console.log('Accesso');
  {
    const ctx = await browser.newContext(), pg = await ctx.newPage();
    await entra(pg, ESTRANEO);
    await pg.waitForSelector('#stato:has-text("non è autorizzato")', { timeout: 15000 }).catch(() => {});
    ok(/non è autorizzato/.test(await pg.textContent('#stato')), 'un account fuori dal personale non vede i dati');
    await ctx.close();
  }

  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const pg = await ctx.newPage();
  const errori = [];
  pg.on('pageerror', e => errori.push(e.message));
  await entra(pg, PERSONALE);
  await pg.waitForSelector('#nav:not([hidden])');
  ok(true, 'il personale entra');

  console.log('Importazione');
  await pg.goto(SITO.replace('?emu', '?emu#impostazioni'));
  await pg.waitForSelector('#importaB:not([hidden])');
  await pg.click('#importa'); await pg.click('#importa');
  await pg.waitForSelector('#stato:has-text("Importati")', { timeout: 20000 });
  ok(/Importati 237 prodotti/.test(await pg.textContent('#stato')), 'importati i 237 prodotti');
  ok((await prodotto('aperol'))?.giacenza === 0, 'Aperol parte da 0');

  console.log('Carico a mano');
  await pg.goto(SITO.replace('?emu', '?emu#magazzino'));
  await pg.fill('#cerca', 'aperol');
  await pg.click('.tile[data-id="aperol"]');
  await pg.click('#dlgF button[data-a="carica"]');
  await pg.fill('#qC', '10');
  await pg.click('#dOk');
  await aspettaProdotto('aperol', { giacenza: 10, dep: 10 }, 'carico di 10 in magazzino');

  console.log('Porta al bar');
  await pg.goto(SITO.replace('?emu', '?emu#porta'));
  await pg.fill('#portaL input[data-p="aperol"]', '4');
  await pg.click('#portaOk');
  await aspettaProdotto('aperol', { giacenza: 10, dep: 6 }, 'portati 4 al bar');

  console.log('Report della sera');
  await pg.goto(SITO.replace('?emu', '?emu#report'));
  const csv = { name: 'report.csv', mimeType: 'text/csv', buffer: Buffer.from('Prodotto;Quantità\nAperol Spritz;10\nCoperto;20\n') };
  await pg.setInputFiles('#fileR', csv);
  await pg.waitForSelector('#rOk:not([disabled])');
  await pg.click('#rOk');
  await pg.waitForSelector('#outR:has-text("Report scaricato")');
  // 10 spritz × 0,06 l di Aperol escono dal bar (che ne ha 4); il magazzino resta a 6
  await aspettaProdotto('aperol', { giacenza: 9.4, dep: 6 }, 'scaricati 10 Aperol Spritz');
  await aspettaProdotto('tovaglioli', { giacenza: -20, dep: 0 }, 'scaricati 20 coperti');
  await pg.setInputFiles('#fileR', csv);
  await pg.waitForSelector('#outR .msg.err:has-text("già stata scaricata")');
  ok(true, 'un report della stessa giornata viene segnalato');
  await pg.click('#rOk');
  await pg.waitForSelector('#rOk:has-text("Tocchi di nuovo")');
  ok(vicino((await prodotto('aperol')).giacenza, 9.4), 'il primo tocco su una giornata già scaricata non scarica niente');
  await pg.click('#rAnn');
  // un altro giorno, con la quantità scritta con la virgola
  await pg.fill('#rData', '2026-12-01'); await pg.dispatchEvent('#rData', 'change');
  await pg.setInputFiles('#fileR', { name: 'report.csv', mimeType: 'text/csv', buffer: Buffer.from('Prodotto;Quantità\nAperol Spritz;2,5\n') });
  await pg.waitForSelector('#rOk:not([disabled])');
  await pg.click('#rOk');
  await pg.waitForSelector('#outR:has-text("Report scaricato")');
  await aspettaProdotto('aperol', { giacenza: 9.25, dep: 6 }, 'quantità «2,5» letta come due e mezzo');

  console.log('Fattura elettronica');
  const xml = `<?xml version="1.0"?><p:FatturaElettronica xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2"><FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><Anagrafica><Denominazione>Bevande Sud srl</Denominazione></Anagrafica></DatiAnagrafici></CedentePrestatore></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><Data>2026-12-10</Data><Numero>A-77</Numero></DatiGeneraliDocumento></DatiGenerali><DatiBeniServizi><DettaglioLinee><Descrizione>APEROL APERITIVO LT 1</Descrizione><Quantita>6.00</Quantita><PrezzoUnitario>12.50</PrezzoUnitario></DettaglioLinee><DettaglioLinee><Descrizione>OMAGGIO ESPOSITORE</Descrizione><Quantita>0.00</Quantita><PrezzoUnitario>0.00</PrezzoUnitario></DettaglioLinee></DatiBeniServizi></FatturaElettronicaBody></p:FatturaElettronica>`;
  const fattura = { name: 'fattura.xml', mimeType: 'text/xml', buffer: Buffer.from(xml) };
  await pg.goto(SITO.replace('?emu', '?emu#fattura'));
  await pg.setInputFiles('#fileF', fattura);
  await pg.waitForSelector('#fOk:not([disabled])');
  ok(!/OMAGGIO/.test(await pg.textContent('#outF')), 'la riga a quantità zero non entra');
  await pg.click('#fOk');
  await pg.waitForSelector('#outF:has-text("Fattura caricata")');
  await aspettaProdotto('aperol', { giacenza: 15.25, dep: 12 }, 'caricate 6 bottiglie di Aperol');
  await pg.setInputFiles('#fileF', fattura);
  await pg.waitForSelector('#outF .msg.err:has-text("già stata caricata")');
  await pg.click('#fOk');
  await pg.waitForSelector('#fOk:has-text("Tocchi di nuovo")');
  ok(vicino((await prodotto('aperol')).giacenza, 15.25), 'la stessa fattura non si carica due volte con un tocco solo');
  await pg.click('#fAnn');

  console.log('Togli');
  await pg.goto(SITO.replace('?emu', '?emu#magazzino'));
  await pg.fill('#cerca', 'aperol');
  await pg.click('.tile[data-id="aperol"]');
  await pg.click('#dlgF button[data-a="togli"]');
  await pg.click('#dlgF [data-m="Rotto"]');
  await pg.fill('#tQ', '1');
  await pg.selectOption('#tDa', 'dep');
  await pg.click('#dOk');
  await aspettaProdotto('aperol', { giacenza: 14.25, dep: 11 }, 'tolto 1 rotto dal magazzino');

  console.log('Conta tutto');
  await pg.goto(SITO.replace('?emu', '?emu#conta'));
  await pg.fill('#cercaI', 'aperol');
  await pg.waitForSelector('#tabI tr[data-p="aperol"]');
  await pg.fill('#tabI tr[data-p="aperol"] [data-k="d"]', '5');
  await pg.fill('#tabI tr[data-p="aperol"] [data-k="s"]', '2');
  await pg.click('#invOk');
  await aspettaProdotto('aperol', { giacenza: 7, dep: 5 }, 'contati 5 in magazzino e 2 al bar');

  console.log('Annulla un movimento');
  await pg.goto(SITO.replace('?emu', '?emu#movimenti'));
  const annulla = pg.locator('#movs button[data-m]').first();
  await annulla.click(); await annulla.click();
  await aspettaProdotto('aperol', { giacenza: 14.25, dep: 11 }, 'annullata la conta');

  console.log('Senza rete');
  await pg.goto(SITO.replace('?emu', '?emu#porta'));
  await pg.waitForSelector('#portaL input[data-p="aperol"]');
  await ctx.setOffline(true);
  await pg.fill('#portaL input[data-p="aperol"]', '1');
  await pg.click('#portaOk');
  await pg.waitForSelector('#portaN:has-text("Fatto")');
  ok(true, 'senza rete «Porta al bar» risponde subito');
  await pg.waitForSelector('#rete:not([hidden])', { timeout: 8000 }).catch(() => {});
  ok(/1 operazione salvata/.test(await pg.textContent('#rete')), 'senza rete si vede l\'operazione in attesa');
  await ctx.setOffline(false);
  await aspettaProdotto('aperol', { giacenza: 14.25, dep: 10 }, 'tornata la rete, il movimento arriva all\'archivio');
  await pg.waitForSelector('#rete', { state: 'hidden', timeout: 15000 }).catch(() => {});
  ok(await pg.isHidden('#rete'), 'tornata la rete, l\'avviso sparisce');

  console.log('Telefono');
  {
    const tel = await browser.newContext({ ...devices['iPhone 13'] }), t = await tel.newPage();
    await entra(t, PERSONALE);
    await t.waitForSelector('#nav:not([hidden])');
    for (const v of ['oggi', 'magazzino', 'fattura', 'impostazioni', 'conta', 'porta', 'report']) {
      await t.goto(SITO.replace('?emu', '?emu#' + v));
      await t.waitForSelector('#v-' + v + ':not([hidden])');
      const largo = await t.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      ok(largo <= 1, `${v}: niente scorrimento di lato sul telefono`);
    }
    await tel.close();
  }

  ok(!errori.length, 'nessun errore JavaScript' + (errori.length ? ': ' + errori.join(' | ') : ''));
} catch (e) {
  falliti++; console.error('  ✗ prova interrotta:', e.message);
} finally {
  await browser.close(); server.close();
}
console.log(falliti ? `\n${falliti} prove fallite` : '\nTutte le prove passate');
process.exit(falliti ? 1 : 0);
