// Nombre de requêtes GraphHopper par calcul d'itinéraire : pas de navigateur, fetch simulé.
// Réglages par défaut (CH) : rapide + court (+ autres avec 2 points), puis eco seulement si le tracé rapide a un péage.
// Réglages flexibles (custom_model, étapes de passage) : une seule requête.
import { test, expect } from '@playwright/test';

globalThis.window = globalThis.window || {};
let requetes = [], peage = true;

// type de variante reconnu à partir de la charge envoyée
const genre = (p) => p.algorithm === 'alternative_route' ? 'autres'
  : p.custom_model?.distance_influence ? 'court'
    : p.custom_model?.priority?.some((x) => x.if === 'toll == ALL' && x.multiply_by === '0.02') ? 'eco'
      : p.custom_model ? 'flex' : 'rapide';

globalThis.fetch = async (url, init) => {
  const charge = JSON.parse(init.body);
  requetes.push({ genre: genre(charge), charge });
  const chemin = { distance: 1000, time: 60000, points: { type: 'LineString', coordinates: charge.points },
    instructions: [], details: { toll: [[0, 1, peage ? 'all' : 'no']] } };
  return { ok: true, status: 200, json: async () => ({ paths: [chemin, chemin, chemin] }) };
};
await import('../js/routage.js');
const R = window.LW2.routage;

const A = { lat: 48.85, lng: 2.35 }, B = { lat: 49.44, lng: 1.1 }, C = { lat: 49.0, lng: 2.0 };
const genres = () => requetes.map((r) => r.genre).sort();
const lancer = async (points, o) => { requetes = []; return R.variantes(points, o); };

test.beforeEach(() => { peage = true; });

test('réglages par défaut, tracé à péage : rapide, court, autres puis eco', async () => {
  const v = await lancer([A, B], {});
  expect(genres()).toEqual(['autres', 'court', 'eco', 'rapide']);
  expect(v.map((x) => x.id)).toContain('eco');
});

test('réglages par défaut, tracé sans péage : pas de requête eco', async () => {
  peage = false;
  const v = await lancer([A, B], {});
  expect(genres()).toEqual(['autres', 'court', 'rapide']);
  expect(v.map((x) => x.id)).not.toContain('eco');
});

test('avec étape (3 points), sans péage : rapide et court seulement', async () => {
  peage = false;
  await lancer([A, C, B], {});
  expect(genres()).toEqual(['court', 'rapide']);
});

test('éviter les péages : une seule requête', async () => {
  const v = await lancer([A, B], { eviterPeages: true });
  expect(requetes).toHaveLength(1);
  expect(v).toHaveLength(1);
  expect(v[0].id).toBe('rapide');
});

test('éviter les autoroutes ou les ferries : une seule requête', async () => {
  await lancer([A, B], { eviterAutoroutes: true });
  expect(requetes).toHaveLength(1);
  await lancer([A, B], { eviterFerries: true });
  expect(requetes).toHaveLength(1);
});

test('vitesse plafonnée : une seule requête', async () => {
  await lancer([A, B], { limite: 110 });
  expect(requetes).toHaveLength(1);
});

test('étape de passage : une seule requête', async () => {
  await lancer([A, { ...C, kind: 'pass' }, B], {});
  expect(requetes).toHaveLength(1);
});

test('flexible() suit les réglages', () => {
  expect(R.flexible([A, B], {})).toBe(false);
  expect(R.flexible([A, B], { limite: 0 })).toBe(false);
  expect(R.flexible([A, B], { limite: 90 })).toBe(true);
  expect(R.flexible([A, B], { eviterPeages: true })).toBe(true);
  expect(R.flexible([A, { ...C, kind: 'pass' }, B], {})).toBe(true);
});

test('erreur du serveur : variantes() lève l\'erreur', async () => {
  const f = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 429, json: async () => ({ message: 'trop de requêtes' }) });
  try { await expect(R.variantes([A, B], {})).rejects.toThrow('trop de requêtes'); }
  finally { globalThis.fetch = f; }
});
