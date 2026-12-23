// Prove dell'agente: node --test prove/agente.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {riassunto, riordini, ammanchi, sottoZero, daContare} from '../lib/agente.js';

const oggi = '2026-12-20';
let n = 0;
const riga = (p, q, fonte, x = {}) => ({id: 'm' + ++n, t: n, p, q, fonte, ...x});
const giorno = (g, righe, ann) => ({giorno: g, righe, ...(ann ? {ann} : {})});
const prod = (id, giacenza, scortaMin = 0, x = {}) => ({[id]: {id, nome: id, unita: 'bottiglie', giacenza, scortaMin, ...x}});
const conti = (prodotti, movimenti) => ({prodotti, ...riassunto({prodotti, movimenti, oggi})});

test('ordina chi finisce prima della consegna anche se è sopra la scorta minima', () => {
  const c = conti(prod('birra', 20, 5), [giorno('2026-12-11', [riga('birra', -50, 'report iPratico')]), giorno('2026-12-18', [riga('birra', -50, 'report iPratico')])]);
  assert.equal(c.giorni, 10);
  const [x] = riordini(c);
  assert.equal(x.media, 10); assert.equal(x.restano, 2); assert.equal(x.urgente, true);
  assert.equal(x.q, 65); // 10 al giorno × (7 + 1) + 5 di minimo − 20 che ci sono
});

test('la merce arriva la mattina dopo: con quasi tre giorni di scorta non serve ancora ordinare', () => {
  const c = conti(prod('birra', 28, 5), [giorno('2026-12-11', [riga('birra', -100, 'report iPratico')])]);
  assert.deepEqual(riordini(c), []);
});

test('con meno di 7 giorni di vendite usa solo la scorta minima', () => {
  const P = {...prod('birra', 5, 10), ...prod('vino', 11, 10)};
  const c = conti(P, [giorno('2026-12-19', [riga('birra', -50, 'report iPratico'), riga('vino', -50, 'report iPratico')])]);
  assert.deepEqual(riordini(c).map(x => [x.id, x.q, x.restano]), [['birra', 15, null]]);
});

test('scorte larghe, o senza minimo e senza consumo: niente ordine', () => {
  const c = conti({...prod('birra', 500, 5), ...prod('vecchio', 0, 0)}, [giorno('2026-12-05', [riga('birra', -16, 'report iPratico')])]);
  assert.deepEqual(riordini(c), []);
});

test('le vendite in tempo reale valgono come il report; quelle annullate no', () => {
  const r = riga('birra', -40, 'report iPratico');
  const c = conti(prod('birra', 10, 0), [giorno('2026-12-10', [r], {[r.id]: 1}), giorno('2026-12-11', [riga('birra', 40, 'annullamento', {rif: 'report iPratico'}), riga('birra', -7, 'vendita iPratico')])]);
  assert.equal(c.S.birra.venduto, 7);
});

test('un ammanco si vede dalla conta, con il suo valore', () => {
  const c = conti(prod('gin', 7), [giorno('2026-12-01', [riga('gin', 20, 'fattura')]), giorno('2026-12-10', [riga('gin', -10, 'report iPratico')]), giorno('2026-12-15', [riga('gin', -3, 'inventario')])]);
  assert.deepEqual(ammanchi({...c, costo: () => 12}), [{id: 'gin', manca: 3, quota: .3, valore: 36, conte: 1, ultimaConta: '2026-12-15'}]);
});

test('la prima conta riempie l\'inventario e non nasconde un ammanco successivo', () => {
  const c = conti(prod('gin', 46), [giorno('2026-12-01', [riga('gin', 50, 'inventario')]), giorno('2026-12-15', [riga('gin', -4, 'inventario')])]);
  assert.equal(ammanchi(c)[0].manca, 4);
});

test('uno sbaglio di conta corretto subito dopo, o una conta annullata, non è un ammanco', () => {
  const a = conti(prod('gin', 20), [giorno('2026-12-01', [riga('gin', 20, 'fattura')]), giorno('2026-12-15', [riga('gin', -5, 'inventario'), riga('gin', 5, 'inventario')])]);
  assert.deepEqual(ammanchi(a), []);
  const r = riga('gin', -5, 'inventario');
  const b = conti(prod('gin', 20), [giorno('2026-12-01', [riga('gin', 20, 'fattura')]), giorno('2026-12-15', [r, riga('gin', 5, 'annullamento', {rif: 'inventario'})], {[r.id]: 1})]);
  assert.deepEqual(ammanchi(b), []);
});

test('merce rotta o offerta registrata non è un ammanco; le differenze piccole si tollerano', () => {
  const c = conti({...prod('gin', 17), ...prod('acqua', 98)}, [giorno('2026-12-01', [riga('gin', 20, 'fattura'), riga('acqua', 200, 'fattura')]), giorno('2026-12-10', [riga('gin', -3, 'tolto'), riga('acqua', -100, 'report iPratico'), riga('acqua', -2, 'inventario')])]);
  assert.deepEqual(ammanchi(c), []);
});

test('i movimenti vecchi in litri si leggono in bottiglie', () => {
  const c = conti(prod('gin', 1, 0, {cl: 70}), [giorno('2026-12-10', [riga('gin', -1.4, 'report iPratico', {unita: 'litri'})])]);
  assert.equal(c.S.gin.venduto, 2);
});

test('sotto zero e da contare', () => {
  const c = conti({...prod('a', -3), ...prod('b', 5), ...prod('c', 5)}, [giorno('2026-12-01', [riga('b', 10, 'fattura'), riga('c', 10, 'fattura')]), giorno('2026-12-10', [riga('b', -4, 'report iPratico'), riga('c', -4, 'report iPratico'), riga('b', -1, 'inventario')])]);
  assert.deepEqual(sottoZero(c.prodotti), [{id: 'a', q: -3}]);
  assert.deepEqual(daContare(c), ['c']);
});
