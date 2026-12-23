// L'agente dell'inventario: cosa riordinare e cosa manca all'appello.
// Solo funzioni pure: ricevono i dati dell'app e fanno i conti. L'intelligenza artificiale non calcola niente, legge questi risultati.
export const GIORNI = 28;      // quanti giorni di movimenti si guardano
export const MIN_GIORNI = 7;   // con meno giorni di vendite il ritmo non è affidabile: si usa la scorta minima
export const CONSEGNA = 1;     // si ordina la sera e la merce arriva la mattina dopo

const r3 = n => Math.round((+n || 0) * 1000) / 1000;
const gma = (g, k) => { const d = new Date(g + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10); };
const traGiorni = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const VENDITA = new Set(['report iPratico', 'vendita iPratico']);
const bottigliaCl = p => p?.unita === 'bottiglie' && +p.cl > 0;
const sfuso = p => /^(kg|litri|l|lt)$/i.test(p?.unita || '');
// i movimenti vecchi di un liquore possono essere in litri: si riportano in bottiglie, come fa l'app
const quantita = (r, p) => { const v = +r.q || 0; return r.unita === 'litri' && bottigliaCl(p) ? v * 100 / p.cl : v; };

// Per ogni prodotto: venduto, tolto (rotto, scaduto, offerto) e differenze trovate contando. Le righe annullate non valgono.
export function riassunto({prodotti, movimenti, oggi}) {
  const da = gma(oggi, GIORNI - 1), S = {};
  let primo = '';
  const righe = {};
  for (const d of movimenti) for (const r of d.righe || []) {
    const p = prodotti[r.p]; if (!p) continue;
    (righe[r.p] = righe[r.p] || []).push({t: +r.t || 0, giorno: d.giorno, fonte: r.fonte, q: quantita(r, p), annullata: !!d.ann?.[r.id]});
  }
  for (const [id, p] of Object.entries(prodotti)) {
    const s = S[id] = {venduto: 0, tolto: 0, diff: 0, conte: 0, ultimaConta: ''};
    // si torna indietro dalla giacenza di adesso: «prima» è quanto risultava all'app appena prima di ogni movimento
    let prima = +p.giacenza || 0;
    for (const r of (righe[id] || []).sort((a, b) => b.giorno.localeCompare(a.giorno) || b.t - a.t)) {
      prima = r3(prima - r.q);
      if (r.giorno < da || r.annullata || r.fonte === 'annullamento') continue;
      if (VENDITA.has(r.fonte)) { s.venduto -= r.q; if (!primo || r.giorno < primo) primo = r.giorno; }
      else if (r.fonte === 'tolto') s.tolto -= r.q;
      else if (r.fonte === 'inventario' && r.q) {
        if (r.giorno > s.ultimaConta) s.ultimaConta = r.giorno;
        // la prima conta di un prodotto (l'app diceva zero o meno) riempie l'inventario: non è una differenza
        if (r.q > 0 && prima <= 0) continue;
        s.diff += r.q; s.conte++;
      }
    }
    for (const k of ['venduto', 'tolto', 'diff']) s[k] = r3(s[k]);
  }
  return {S, giorni: primo ? traGiorni(primo, oggi) + 1 : 0};
}

// Cosa ordinare: chi è alla scorta minima e chi, a questo ritmo, finisce prima che arrivi la consegna.
export function riordini({prodotti, S, giorni, copertura = 7}) {
  const xs = [], affidabile = giorni >= MIN_GIORNI;
  for (const [id, p] of Object.entries(prodotti)) {
    const s = S[id], g = Math.max(0, +p.giacenza || 0), min = +p.scortaMin || 0;
    // chi non è collegato alle vendite cala solo quando si conta: vale quello
    const uscito = s.venduto > 0 ? s.venduto + s.tolto : s.tolto + Math.max(0, -s.diff);
    const media = affidabile ? Math.max(0, uscito) / giorni : 0;
    const restano = media > 0 ? g / media : null;
    const basso = (+p.giacenza || 0) <= min, finisce = restano != null && restano <= CONSEGNA + 1;
    if (!basso && !finisce) continue;
    if (basso && !min && !media) continue; // niente minimo e niente consumo: non c'è motivo di ordinarlo
    const serve = media > 0 ? media * (copertura + CONSEGNA) + min - g : min * 2 - g;
    xs.push({id, q: Math.max(1, Math.ceil(serve - 1e-9)), media: r3(media), restano: restano == null ? null : r3(restano), urgente: g <= 0 || finisce});
  }
  return xs.sort((a, b) => b.urgente - a.urgente || (a.restano ?? 999) - (b.restano ?? 999) || prodotti[a.id].nome.localeCompare(prodotti[b.id].nome));
}

// Cosa manca: le differenze tra quello che risultava e quello che si è contato, oltre una tolleranza.
// costo(id) = costo d'acquisto per unità, o null se non si conosce.
export function ammanchi({prodotti, S, costo = () => null}) {
  const xs = [];
  for (const [id, p] of Object.entries(prodotti)) {
    const s = S[id], manca = r3(-s.diff); if (manca <= 0) continue;
    const minimo = bottigliaCl(p) ? .5 : sfuso(p) ? .3 : 1;
    if (manca < Math.max(minimo, s.venduto * .05)) continue;
    const k = costo(id);
    xs.push({id, manca, quota: s.venduto > 0 ? manca / s.venduto : null, valore: k == null ? null : Math.round(manca * k * 100) / 100, conte: s.conte, ultimaConta: s.ultimaConta});
  }
  return xs.sort((a, b) => (b.valore ?? -1) - (a.valore ?? -1) || b.manca - a.manca);
}

// Giacenza sotto zero: è uscito più di quanto risulta entrato.
export const sottoZero = prodotti => Object.values(prodotti).filter(p => (+p.giacenza || 0) < -.001).map(p => ({id: p.id, q: r3(p.giacenza)})).sort((a, b) => a.q - b.q);

// Da contare per primi: i più venduti (in valore, se i costi si conoscono) su cui nessuna conta ha lasciato traccia.
export function daContare({prodotti, S, costo = () => null, max = 5}) {
  return Object.keys(prodotti).filter(id => S[id].venduto > 0 && !S[id].ultimaConta)
    .map(id => ({id, peso: S[id].venduto * (costo(id) ?? 1)})).sort((a, b) => b.peso - a.peso).slice(0, max).map(x => x.id);
}
