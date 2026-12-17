// «Porta d'ingresso» delle vendite di iPratico.
// iPratico manda ogni vendita a questo indirizzo; la funzione scala l'inventario con i collegamenti dell'app,
// con le stesse regole del report di fine serata (prima il bar, poi il magazzino; la cucina tutta dal magazzino).
// Resta spenta finché il titolare non la accende dall'app (Impostazioni → Vendite in tempo reale da iPratico).
const {onRequest} = require('firebase-functions/v2/https');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore, FieldValue} = require('firebase-admin/firestore');
const crypto = require('crypto');

initializeApp();
const db = getFirestore();

// --- funzioni pure (le stesse regole di index.html) ---
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const r3 = n => Math.round((+n || 0) * 1000) / 1000;
const dep = p => Math.max(0, +p.dep || 0), srv = p => r3((+p.giacenza || 0) - dep(p));
const cucina = p => p?.reparto === 'cucina';
const giornoRoma = (d = new Date()) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Rome'}).format(d);

// Il formato di iPratico non si conosce ancora: tutto quello che dipende da loro sta qui.
// Oggi accetta {id, data?, righe:[{voce, qta}]}; dopo il colloquio si adatta solo questa funzione.
function leggiVendita(corpo) {
  if (!corpo || typeof corpo !== 'object') throw new Error('corpo mancante');
  const id = String(corpo.id ?? '').trim();
  if (!/^[A-Za-z0-9_.:-]{1,100}$/.test(id)) throw new Error('id della vendita mancante o non valido');
  const data = corpo.data == null ? giornoRoma() : String(corpo.data).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('data non valida (AAAA-MM-GG)');
  if (!Array.isArray(corpo.righe) || !corpo.righe.length || corpo.righe.length > 200) throw new Error('righe mancanti');
  const righe = corpo.righe.map(r => ({voce: String(r?.voce ?? '').trim().slice(0, 200), qta: +r?.qta}));
  if (righe.some(r => !r.voce || !Number.isFinite(r.qta) || r.qta === 0 || Math.abs(r.qta) > 1000)) throw new Error('riga non valida: servono voce e qta');
  return {id, data, righe};
}

// Cosa scaricare: per ogni prodotto la quantità totale (negativa = esce). Le voci senza collegamento si segnano a parte.
// L: collegamenti indicizzati per k; le voci con «ignora» si riconoscono e non scaricano niente.
function scarichiDa(righe, L) {
  const tot = {}, sconosciute = [];
  for (const r of righe) {
    const l = L[norm(r.voce)];
    if (!l) { sconosciute.push(r.voce); continue; }
    if (l.ignora) continue;
    for (const x of l.righe || []) if (x.p && +x.q) tot[x.p] = r3((tot[x.p] || 0) - (+x.q) * r.qta);
  }
  return {tot, sconosciute: [...new Set(sconosciute)]};
}

// Come muovi() dell'app: quanto della variazione tocca il magazzino (d) e la giacenza nuova.
function applica(p, q) {
  const d = q < 0 ? -Math.min(dep(p), Math.max(0, -q - Math.max(0, srv(p)))) : 0;
  const dd = cucina(p) ? r3(Math.max(0, r3((+p.giacenza || 0) + q)) - dep(p)) : Math.max(-dep(p), r3(d));
  return {q: r3(q), d: r3(d), dd: r3(dd)};
}

// collegamenti in memoria per un minuto: non serve rileggerli a ogni scontrino
let cacheL = null, cacheT = 0;
async function collegamenti() {
  if (cacheL && Date.now() - cacheT < 60000) return cacheL;
  const s = await db.collection('collegamenti').get(), L = {};
  for (const d of s.docs) { const x = d.data(); L[x.k || norm(x.voce)] = x; }
  cacheL = L; cacheT = Date.now(); return L;
}

const uguale = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

async function riceviVendita(req, res) {
  if (req.method !== 'POST') return res.status(405).json({errore: 'serve una richiesta POST'});
  const cfg = (await db.doc('ipratico/config').get()).data();
  const chiave = String(req.get('x-chiave') || (req.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!cfg?.chiave || !chiave || !uguale(chiave, cfg.chiave)) return res.status(401).json({errore: 'chiave non valida'});
  if (!cfg.attivo) return res.status(403).json({errore: 'la porta è spenta: il titolare la accende dall\'app'});
  let v;
  try { v = leggiVendita(req.body); } catch (e) { return res.status(400).json({errore: e.message}); }
  const L = await collegamenti(), {tot, sconosciute} = scarichiDa(v.righe, L);
  const ref = db.doc('vendite/' + v.id);
  const esito = await db.runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return {nuova: false};
    const ids = Object.keys(tot), prs = ids.length ? await tx.getAll(...ids.map(id => db.doc('prodotti/' + id))) : [];
    const t = Date.now(), mov = [], scarichi = {};
    prs.forEach((s, i) => {
      if (!s.exists) return;
      const p = s.data(), id = ids[i], m = applica(p, tot[id]);
      tx.update(s.ref, {giacenza: FieldValue.increment(m.q), dep: FieldValue.increment(m.dd)});
      scarichi[id] = r3(-m.q);
      mov.push({t, id: crypto.randomBytes(4).toString('hex'), p: id, nome: p.nome || id, unita: p.unita || '', q: m.q, d: m.d, tipo: 'scarico', fonte: 'vendita iPratico', rif: 'Vendita ' + v.id});
    });
    if (mov.length) tx.set(db.doc('movimenti/' + v.data), {giorno: v.data, righe: FieldValue.arrayUnion(...mov)}, {merge: true});
    tx.set(ref, {id: v.id, data: v.data, t, righe: v.righe, scarichi, sconosciute});
    return {nuova: true, prodotti: mov.length};
  });
  res.json({ok: true, ...esito, sconosciute});
}

exports.vendita = onRequest({region: 'europe-west1', cors: false, maxInstances: 5}, (req, res) =>
  riceviVendita(req, res).catch(e => { console.error(e); res.status(500).json({errore: 'errore interno'}); }));
exports._prova = {leggiVendita, scarichiDa, applica, norm};
