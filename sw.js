// ForoVivo Gestionale: l'app si apre dalla memoria del dispositivo, subito e anche senza rete.
// FILE elenca i file dell'app con la loro impronta: lo riscrive pubblica.sh a ogni pubblicazione.
// Quando un'impronta cambia, si scarica solo quel file; gli altri restano quelli già in memoria.
const FILE={'icone/apple-touch-icon.png':'5e9103a11980','icone/icona-192.png':'7e4a3eb67540','icone/icona-512.png':'7ce6c7e788c5','icone/icona-maskable-512.png':'91809da1e870','index.html':'0c566c10779a','lib/agente.js':'8a1a55e1233f','lib/ai.js':'d9fdbf4b7c2f','lib/comune.js':'646bae060f2a','lib/firebase.js':'2c0d94dd0094','lib/pdf.min.js':'5b5799e6f8c6','lib/pdf.worker.min.js':'feabdf309770','lib/xlsx.full.min.js':'c9506197caf8','manifest.webmanifest':'25c230fd90b0'};
// scaricati all'installazione; gli altri (lettura PDF, Excel, foto) al primo uso
const SUBITO=['index.html','manifest.webmanifest','lib/firebase.js','lib/comune.js','lib/agente.js','icone/icona-192.png','icone/apple-touch-icon.png'];
const CACHE='fv-file',FONT='fv-font';
// le icone dei prodotti si scaricano la prima volta che si vedono e poi restano in memoria;
// PRODOTTI è l'impronta di tutte le icone (la scrive pubblica.sh): se cambia, le icone vecchie si buttano
const PRODOTTI='fdec440af63a';
const ICO='fv-prodotti-'+PRODOTTI;
const BASE=new URL(self.registration.scope);
const chiave=f=>new URL(f+'?v='+FILE[f],BASE).href;
async function impronta(b){const h=new Uint8Array(await crypto.subtle.digest('SHA-256',b));return [...h.slice(0,6)].map(x=>x.toString(16).padStart(2,'0')).join('')}
// scarica un file e lo tiene solo se è proprio quello dell'elenco: prima prova la copia già scaricata dal browser,
// se è vecchia la chiede di nuovo al sito
async function scarica(c,f){
  for(const modo of ['default','no-cache']){
    const r=await fetch(new URL(f,BASE),{cache:modo});
    if(r.ok&&await impronta(await r.clone().arrayBuffer())===FILE[f]){await c.put(chiave(f),r.clone());return r}
  }
  throw new Error(f+': versione diversa da quella attesa');
}
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const c=await caches.open(CACHE);
  await Promise.all(SUBITO.map(async f=>{if(!await c.match(chiave(f)))await scarica(c,f)}));
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  const validi=new Set(Object.keys(FILE).map(chiave)),c=await caches.open(CACHE);
  for(const r of await c.keys())if(!validi.has(r.url))await c.delete(r);
  for(const k of await caches.keys())if(k!==CACHE&&k!==FONT&&k!==ICO)await caches.delete(k);
  await self.clients.claim();
})()));
// la versione nuova aspetta il tocco su «Aggiorna», per non interrompere un lavoro a metà
self.addEventListener('message',e=>{if(e.data==='attiva')self.skipWaiting()});
async function dallaMemoria(f,r){
  const c=await caches.open(CACHE),m=await c.match(chiave(f));
  if(m)return m;
  try{return await scarica(c,f)}catch{return fetch(r)}
}
async function icona(r){
  const c=await caches.open(ICO),m=await c.match(r.url);
  if(m)return m;
  const n=await fetch(r);if(n.ok)await c.put(r.url,n.clone());
  return n;
}
async function font(r){
  const c=await caches.open(FONT),m=await c.match(r);
  if(m)return m;
  const n=await fetch(r);if(n.ok)c.put(r,n.clone());
  return n;
}
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  if(u.origin===BASE.origin&&u.pathname.startsWith(BASE.pathname)){
    let f=decodeURIComponent(u.pathname.slice(BASE.pathname.length));if(f==='')f='index.html';
    if(FILE[f])e.respondWith(dallaMemoria(f,r));
    else if(f.startsWith('prodotti/'))e.respondWith(icona(r));
    return;// file fuori elenco (es. dati-iniziali.json): sempre dalla rete
  }
  if(u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com')e.respondWith(font(r));
});
