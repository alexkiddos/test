// Tests de fumée : l'appli démarre, la liste des bornes s'affiche avec ses adresses,
// et une source de données étrangère (?data=) est ignorée.
import { test, expect } from '@playwright/test';
import { preparer } from './aide.js';

test('démarre sans erreur JavaScript', async ({ page }) => {
  const erreurs = await preparer(page);
  await page.goto('index.html');
  await expect(page.locator('#btnMenu')).toBeVisible();
  await page.waitForTimeout(2000);
  expect(erreurs).toEqual([]);
});

test('raccourci « Bornes autour de moi » : cartes avec adresses', async ({ page }) => {
  const erreurs = await preparer(page);
  await page.goto('index.html?vue=bornes');
  const cartes = page.locator('#cards .ccard');
  await expect(cartes.first()).toBeVisible({ timeout: 20_000 });
  // régression : la liste ouverte avant la fin du chargement gardait « — » à la place des adresses
  await expect(cartes.first().locator('.addr')).not.toHaveText('—', { timeout: 20_000 });
  expect(erreurs).toEqual([]);
});

test('fiche d\'une borne depuis la liste', async ({ page }) => {
  await preparer(page);
  await page.goto('index.html?vue=bornes');
  await page.locator('#cards [data-go]').first().click({ timeout: 20_000 });
  await expect(page.locator('#stName')).not.toBeEmpty();
});

test('?data= vers un autre site est ignoré', async ({ page }) => {
  await preparer(page);
  const demandes = [];
  page.on('request', (r) => demandes.push(r.url()));
  await page.goto('index.html?vue=bornes&data=https://exemple.invalid/');
  await expect(page.locator('#cards .ccard').first()).toBeVisible({ timeout: 20_000 });
  expect(demandes.some((u) => new URL(u).hostname === 'exemple.invalid')).toBe(false);
  expect(demandes.some((u) => u.includes('raw.githubusercontent.com/alexkiddos/LaWatture/data/stations.json'))).toBe(true);
});

// Détails par tuiles (details/X_Y.json) : seules les tuiles des bornes affichées sont téléchargées.
// Ignoré tant que la branche `data` n'a pas encore de tuiles (premier passage après la fusion).
test('adresses chargées par tuiles, sans details.json entier', async ({ page, request }) => {
  const enLigne = !process.env.LW_DATA;
  if (enLigne) {
    const r = await request.get('https://raw.githubusercontent.com/alexkiddos/LaWatture/data/details/4_97.json');
    test.skip(!r.ok(), 'tuiles pas encore publiées sur la branche data');
  }
  await preparer(page);
  const demandes = [];
  page.on('request', (r) => demandes.push(r.url()));
  await page.goto('index.html?vue=bornes');
  await expect(page.locator('#cards .ccard').first().locator('.addr')).not.toHaveText('—', { timeout: 20_000 });
  expect(demandes.some((u) => /\/data\/details\/-?\d+_-?\d+\.json/.test(u))).toBe(true);
  expect(demandes.some((u) => /\/data\/details\.json/.test(u))).toBe(false);
});

test('repli sur details.json quand les tuiles manquent', async ({ page }) => {
  await preparer(page);
  await page.route(/\/data\/details\/-?\d+_-?\d+\.json/, (r) => r.fulfill({ status: 404, body: '404: Not Found' }));
  const demandes = [];
  page.on('request', (r) => demandes.push(r.url()));
  await page.goto('index.html?vue=bornes');
  await expect(page.locator('#cards .ccard').first().locator('.addr')).not.toHaveText('—', { timeout: 20_000 });
  expect(demandes.some((u) => /\/data\/details\.json/.test(u))).toBe(true);
});

test('police Inter servie par l\'appli, aucune requête vers Google Fonts', async ({ page }) => {
  await preparer(page);
  const demandes = [];
  page.on('request', (r) => demandes.push(r.url()));
  await page.goto('index.html');
  await expect(page.locator('#btnMenu')).toBeVisible();
  const ok = await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('600 16px Inter'); });
  expect(ok).toBe(true);
  expect(demandes.some((u) => /fonts\.(googleapis|gstatic)\.com/.test(u))).toBe(false);
});

test('zoom de la page bloqué (viewport et Ctrl + molette hors carte)', async ({ page }) => {
  await preparer(page);
  await page.goto('index.html');
  await expect(page.locator('#btnMenu')).toBeVisible();
  expect(await page.locator('meta[name=viewport]').getAttribute('content')).toContain('maximum-scale=1');
  const bloque = await page.evaluate(() => {
    const e = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
    document.querySelector('#btnMenu').dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect(bloque).toBe(true);
});

test('fiche d\'une borne : positions basse et haute, croix toujours visible en défilant', async ({ page }) => {
  const erreurs = await preparer(page);
  await page.setViewportSize({ width: 360, height: 715 });
  await page.goto('index.html?vue=bornes');
  const carte = page.locator('#cards .ccard').first();
  await expect(carte.locator('.addr')).not.toHaveText('—', { timeout: 30_000 });       // adresses arrivées : liste stable
  await carte.locator('[data-go]').click();
  const fiche = page.locator('#sheetStation');
  const plus = page.locator('#stMore'), poignee = fiche.locator('.handle-zone');
  const glisser = async (cible, dy) => {
    await page.waitForTimeout(500);
    const r = await cible.boundingBox(), x = r.x + r.width / 2, y0 = r.y + r.height / 2;
    await page.mouse.move(x, y0); await page.mouse.down(); await page.mouse.move(x, y0 + dy / 2); await page.mouse.move(x, y0 + dy); await page.mouse.up();
  };
  // à l'ouverture, position basse : rien sous le bouton « Itinéraire »
  await expect(page.locator('#btnNav')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#stMore .st-rows').first()).toBeAttached();
  await expect(plus).toBeHidden();
  await glisser(page.locator('#btnNav'), -120);                     // depuis le bouton : agrandit, ne lance pas l'itinéraire
  await expect(plus).toBeVisible();
  await expect(fiche).not.toHaveClass(/hidden/);
  await glisser(poignee, 120);
  await expect(plus).toBeHidden();
  await page.waitForTimeout(400);
  // toucher la poignée (doigt) : la fiche s'agrandit, sans clic sur ce qui arrive sous le doigt
  await page.evaluate(() => { window.__clics = 0; document.addEventListener('click', (e) => { if (e.isTrusted) window.__clics++; }, true); });
  const p = await poignee.boundingBox();
  await page.touchscreen.tap(p.x + p.width / 2, p.y + p.height / 2);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__clics)).toBe(0);
  await expect(plus).toBeVisible();
  await page.waitForTimeout(600);
  const y = () => page.evaluate(() => ({ haut: document.querySelector('#sheetStation').getBoundingClientRect().top, croix: document.querySelector('#sheetStation [data-close]').getBoundingClientRect().top, nom: document.querySelector('#stName').getBoundingClientRect().top, defile: document.querySelector('#sheetStation').scrollTop }));
  const avant = await y();
  const b = await page.locator('#stMore').boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + 40); await page.mouse.wheel(0, 3000);      // doigt ou molette sur le bas de la fiche
  await page.waitForTimeout(400);
  const apres = await y();
  expect(apres.defile).toBeGreaterThan(50);
  expect(apres.nom).toBeLessThan(avant.nom - 50);
  expect(Math.abs(apres.croix - avant.croix)).toBeLessThan(1);
  // tout en bas : la dernière ligne est entièrement visible
  const fin = await page.evaluate(() => document.querySelector('#stMore').lastElementChild.getBoundingClientRect().bottom);
  expect(fin).toBeLessThanOrEqual(715);

  await fiche.locator('#stMore [data-near]').first().click();       // « À proximité »
  await page.waitForTimeout(400);
  expect((await y()).defile).toBe(0);
  await expect(plus).toBeVisible();                                 // position gardée d'une borne à l'autre
  await glisser(poignee, 120);
  await expect(plus).toBeHidden();
  await glisser(poignee, 90);                                       // encore vers le bas : fermée
  await expect(fiche).toHaveClass(/hidden/);
  expect(erreurs).toEqual([]);
});
