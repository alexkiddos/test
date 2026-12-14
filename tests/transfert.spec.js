// Transfert de données entre appareils : lien « #import=… » (js/transfert.js).
import { test, expect } from '@playwright/test';
import { preparer } from './aide.js';

const FAV = [{ id: 'b1', kind: 'home', name: 'Maison', label: 'Maison', lon: 2.35, lat: 48.85 }, { id: 'b2', kind: 'other', name: 'Café', label: 'Café', lon: 2.4, lat: 48.9 }];
const PLANS = [{ key: 'p1', title: 'Paris → Lyon', pts: [{ name: 'Paris', lon: 2.35, lat: 48.85 }, { name: 'Lyon', lon: 4.83, lat: 45.76 }], ch: [], t: 1000 }];
const VOIT = { active: 'c1', list: [{ id: 'c1', name: 'Zoé', kwh: 52, wh: {}, curve: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }] };

test('le lien de transfert recrée favoris, trajets et véhicule sur un autre appareil', async ({ page, browser }) => {
  const erreurs = await preparer(page);
  await page.addInitScript(([f, p, c]) => { if (!localStorage.getItem('ve:bookmarks')) { localStorage.setItem('ve:bookmarks', JSON.stringify(f)); localStorage.setItem('ve:plans', JSON.stringify(p)); localStorage.setItem('ve:cars', JSON.stringify(c)); localStorage.setItem('ve:theme', '"night"'); localStorage.setItem('ve:navSave', '{"t":1}'); } }, [FAV, PLANS, VOIT]);
  await page.goto('index.html');
  const lien = await page.evaluate(() => window.LWTransfert.lien());
  expect(lien).toContain('#import=LW1.');
  expect(lien).not.toContain('navSave');

  // second appareil : stockage vide, avec un favori propre
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p2 = await ctx.newPage(); const err2 = await preparer(p2);
  await p2.addInitScript(() => { if (!localStorage.getItem('ve:bookmarks')) localStorage.setItem('ve:bookmarks', JSON.stringify([{ id: 'b9', kind: 'other', name: 'Local', label: 'Local', lon: 1, lat: 1 }])); });
  await p2.goto(lien.replace(/^https?:\/\/[^/]+\//, '/'));
  await expect(p2.locator('#sheetTransfert')).toBeVisible({ timeout: 10_000 });
  await expect(p2.locator('#trTxt')).toContainText('2 favoris');
  await expect(p2.locator('#trTxt')).toContainText('1 trajet');
  expect(p2.url()).not.toContain('#import');                       // le fragment est retiré de l'adresse
  await p2.locator('#btnTrFus').click();
  await expect(p2.locator('#btnMenu')).toBeVisible();
  await expect.poll(() => p2.evaluate(() => JSON.parse(localStorage.getItem('ve:bookmarks')).map(b => b.id).sort().join())).toBe('b1,b2,b9');
  expect(await p2.evaluate(() => JSON.parse(localStorage.getItem('ve:plans'))[0].title)).toBe('Paris → Lyon');
  expect(await p2.evaluate(() => JSON.parse(localStorage.getItem('ve:cars')).list[0].name)).toBe('Zoé');
  expect(await p2.evaluate(() => localStorage.getItem('ve:navSave'))).toBeNull();
  const propres = e => e.filter(x => !/Failed to fetch/.test(x));   // réseau coupé en test hors ligne
  expect(propres(err2)).toEqual([]); expect(propres(erreurs)).toEqual([]);
  await ctx.close();
});

test('code collé dans le menu : illisible refusé, valide importé en remplaçant', async ({ page }) => {
  await preparer(page);
  await page.goto('index.html');
  const code = await page.evaluate(async (f) => window.LWTransfert.creer({ bookmarks: f }), FAV);
  await page.locator('#btnMenu').click();
  await page.locator('#btnTrImporter').click();
  await page.locator('#trCode').fill('n\'importe quoi');
  await expect(page.locator('#trTxt')).toContainText('illisible');
  await expect(page.locator('#btnTrRem')).toBeHidden();
  await page.locator('#trCode').fill(code);
  await expect(page.locator('#trTxt')).toContainText('2 favoris');
  await page.locator('#btnTrRem').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ve:bookmarks') || '[]').length)).toBe(2);
});
