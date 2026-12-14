// Trajet planifié et guidage : bulles de prix des péages et tiroir « Bornes à venir ».
// Le calcul d'itinéraire est simulé (ligne droite Paris → Rouen, payante du quart à la moitié du tracé).
import { test, expect } from '@playwright/test';
import { preparer } from './aide.js';

// la carte est dessinée sans carte graphique sur GitHub : 30 à 45 s par test, parfois plus
test.describe.configure({ timeout: 150_000 });

const N = 400, A = [2.3522, 48.8566], B = [1.0993, 49.4431], PEAGE = [100, 200];
const C = Array.from({ length: N + 1 }, (_, i) => [A[0] + (B[0] - A[0]) * i / N, A[1] + (B[1] - A[1]) * i / N]);
const km = (a, b) => Math.hypot((b[0] - a[0]) * 73, (b[1] - a[1]) * 111.2);
// itinéraire demandé par l'appli : lignes droites entre les points (A → B : le tracé ci-dessus) ; 75 km/h
function chemin(points) {
  const c = [points[0]], idx = [0];
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1], b = points[k], n = points.length === 2 && a[0] === A[0] && b[0] === B[0] ? N : Math.max(2, Math.ceil(km(a, b) / .3));
    for (let i = 1; i <= n; i++) c.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
    idx.push(c.length - 1);
  }
  const ins = idx.slice(1).map((z, k) => { const d = km(points[k], points[k + 1]) * 1000; return { sign: k ? 5 : 0, text: 'Continuez', street_name: 'A 13', interval: [idx[k], z], distance: d, time: d * 48 }; });
  const D = ins.reduce((t, x) => t + x.distance, 0), n = c.length - 1;
  return { distance: D, time: D * 48, points: { type: 'LineString', coordinates: c }, snapped_waypoints: { type: 'LineString', coordinates: points },
    instructions: [...ins, { sign: 4, text: 'Arrivée', street_name: '', interval: [n, n], distance: 0, time: 0 }],
    details: { toll: n === N ? [[0, PEAGE[0], 'no'], [...PEAGE, 'all'], [PEAGE[1], N, 'no']] : [[0, n, 'no']], street_ref: [[0, n, 'A 13']], road_class: [], max_speed: [] } };
}

async function ouvrirTrajet(page) {
  const erreurs = await preparer(page);
  await page.route('https://api.lawatture.fr/**', (r) => r.fulfill({ json: { paths: [chemin(JSON.parse(r.request().postData() || '{"points":[]}').points)] }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }));
  await page.addInitScript((pts) => {
    localStorage.setItem('ve:mode', '"ev"');
    if (!sessionStorage.getItem('test')) {
      sessionStorage.setItem('test', '1');
      sessionStorage.setItem('ve:reload', JSON.stringify({ pts, ch: [], planned: true, ok: true }));
    }
  }, [{ name: 'Paris', lon: A[0], lat: A[1] }, { name: 'Rouen', lon: B[0], lat: B[1] }]);
  await page.goto('index.html?sim=1');
  await page.locator('#btnVehOk').click({ timeout: 30_000 });      // fiche Véhicule, proposée au premier trajet
  await expect(page.locator('.rt-toll-tag')).toHaveCount(1, { timeout: 30_000 });
  return erreurs;
}
const demarrer = async (page) => {
  await page.locator('#btnGo').click();
  await expect(page.locator('#nvBat')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#sheetNav')).not.toHaveClass(/hidden/);
};
// position lue en une fois dans la page : la liste des bornes peut être redessinée entre deux appels de Playwright
const cadre = (page, cible) => page.evaluate((c) => { const r = document.querySelector(c).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }, cible);
const glisser = async (page, cible, dy) => {
  const b = await cadre(page, cible), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x, y + dy / 2); await page.mouse.move(x, y + dy); await page.mouse.up();
};

test('prix des péages : au début de la portion payante, masquables dans les options', async ({ page }) => {
  const erreurs = await ouvrirTrajet(page);
  // la bulle est à un quart du trajet (début de la portion), entre le départ et l'arrivée sur la carte
  await page.waitForTimeout(1500);
  const pointe = async (s) => { const b = await page.locator(s).first().boundingBox(); return b.x + b.width / 2; };
  const [xa, xb] = [await pointe('.rt-stop >> nth=0'), await pointe('.rt-stop >> nth=1')], xp = await pointe('.rt-toll-tag');
  expect((xp - xa) / (xb - xa)).toBeGreaterThan(0.2);
  expect((xp - xa) / (xb - xa)).toBeLessThan(0.3);

  await demarrer(page);
  await expect(page.locator('.rt-toll-tag')).toHaveCount(1);
  await page.locator('#nvGrip').click();
  await page.locator('#nvOpts').click();
  const opt = page.locator('#drvOpts [data-d="tolls"]');
  await expect(opt).toHaveAttribute('aria-checked', 'true');
  await opt.click();
  await expect(opt).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.rt-toll-tag')).toHaveCount(0);
  await opt.click();
  await expect(page.locator('.rt-toll-tag')).toHaveCount(1);
  expect(erreurs).toEqual([]);
});

test('tiroir batterie : niveau et prochaine borne, puis toute la fiche', async ({ page }) => {
  const erreurs = await ouvrirTrajet(page);
  await demarrer(page);
  const fiche = page.locator('#sheetNavBat'), lignes = page.locator('#nvUpList .nv-upr:visible'), reglage = fiche.locator('.nv-socrow'), titre = page.locator('#nvBatT');
  await page.locator('#nvBat').click();
  await expect(lignes).toHaveCount(1, { timeout: 20_000 });
  await expect(reglage).toBeVisible();
  await expect(titre).toBeHidden();
  await page.waitForTimeout(400);
  expect((await cadre(page, '#sheetNavBat .nv-socrow')).y).toBeLessThan((await cadre(page, '#nvUpList .nv-upr')).y);      // batterie au-dessus de la borne
  await reglage.locator('[data-soc="-5"]').click();
  await expect(reglage.locator('b')).toHaveText('95 %');
  await glisser(page, '#sheetNavBat .nv-soc', -120);         // la barre règle le niveau, elle ne déplace pas le tiroir
  await expect(lignes).toHaveCount(1);

  await glisser(page, '#nvUpList .nv-upr', -120);            // vers le haut, depuis la ligne : pas d'ouverture de la borne
  await expect(titre).toBeVisible();
  await expect(titre).toHaveText('Bornes à venir');
  expect(await lignes.count()).toBeGreaterThan(1);

  await page.waitForTimeout(400);
  await glisser(page, '#sheetNavBat .handle-zone', 120);     // vers le bas : position basse
  await expect(lignes).toHaveCount(1);
  await page.waitForTimeout(400);
  await page.locator('#sheetNavBat .handle-zone').click();   // toucher la poignée : bascule
  await expect(titre).toBeVisible();
  await page.locator('#sheetNavBat .handle-zone').click();
  await expect(titre).toBeHidden();
  await glisser(page, '#sheetNavBat .handle-zone', 90);      // encore vers le bas : fermée
  await expect(fiche).toHaveClass(/hidden/);

  await page.locator('#nvBat').click();                      // rouverte : toujours en position basse
  await expect(lignes).toHaveCount(1);
  await expect(page.locator('#btnNavBatX')).toBeHidden();    // croix : position haute seulement
  await page.waitForTimeout(400);
  await page.mouse.click(190, 250);                          // toucher au-dessus du tiroir : fermé
  await expect(fiche).toHaveClass(/hidden/);
  expect(erreurs).toEqual([]);
});

// Modifier le trajet pendant le guidage : tous les affichages donnent les mêmes chiffres (batterie, heure, recharge).
test('trajet modifié en route : mêmes prévisions partout', async ({ page }) => {
  test.setTimeout(240_000);
  const erreurs = await ouvrirTrajet(page);
  await demarrer(page);
  await page.evaluate(() => { const m = window.__nav.S.sim; m.s = 40000; m.paused = true; });   // voiture arrêtée au km 40 : chiffres stables
  await page.waitForTimeout(4500);
  const txt = (q) => page.locator(q).textContent().then((t) => t.replace(/\u00a0/g, ' '));
  const pc = (t) => (t.match(/[−-]?\d+ %/g) || []).map((x) => x.replace('−', '-'));
  const minutes = (t) => { const [, h, m] = t.match(/(\d\d):(\d\d)/); return h * 60 + +m; };
  const fermer = async () => { await page.mouse.click(190, 60); await expect(page.locator('.ov-sheet:not(.hidden)')).toHaveCount(0); await page.waitForTimeout(350); };
  const plier = async (on) => { const n = page.locator('#sheetNav'); if ((await n.getAttribute('class')).includes('expanded') !== on) await page.locator('#nvGrip').click(); await page.waitForTimeout(450); };

  // relève tous les affichages et les compare ; borne : une recharge est prévue
  async function comparer(borne) {
    await plier(false);
    const niveau = pc(await txt('#nvBat'))[0], suivant = pc(await txt('#nvNext'))[0];
    await plier(true);
    const lignes = (await page.locator('#nvCard .nv-row').allTextContents()).map((t) => t.replace(/\u00a0/g, ' ')), arrivee = lignes.at(-1);
    expect(pc(await txt('#sheetNav .nv-soc b'))[0]).toBe(niveau);
    expect(pc(lignes[0])[0]).toBe(suivant);
    // aperçu du trajet complet : tuile de l'arrivée
    await page.locator('#nvCard [data-nv-trip]').click();
    await page.waitForTimeout(900);
    expect(pc(await txt('#nvNext'))[0]).toBe(pc(arrivee)[0]);
    // une minute d'écart admise : l'horloge peut changer de minute entre les deux lectures
    expect([0, 1]).toContain((minutes(await txt('#nvSub')) - minutes(arrivee) + 1440) % 1440);
    await page.locator('#nvView').click(); await page.waitForTimeout(300);
    const r = { niveau, suivant, arrivee: pc(arrivee)[0] };
    await page.locator('#nvBat').click(); await page.waitForTimeout(400);
    expect(pc(await txt('#sheetNavBat .nv-soc b'))[0]).toBe(niveau);
    const prevue = page.locator('#nvUpList [data-plan]');
    if (borne) {
      r.cible = pc(lignes[0])[1]; r.duree = lignes[0].match(/~(\d+) min/)[1];
      const p = await prevue.textContent();
      expect(pc(p.replace(/\u00a0/g, ' '))[0]).toBe(suivant);
      // bornes suivantes : batterie après la recharge prévue
      for (const t of await page.locator('#nvUpList [data-plan] ~ .nv-upr .usoc').allTextContents()) expect(parseInt(t)).toBeGreaterThan(parseInt(r.cible) - 25);
      await prevue.evaluate((b) => b.click());
      await page.waitForTimeout(400);
      const f = (await page.locator('#chgBox b').allTextContents()).map((t) => t.replace(/\u00a0/g, ' '));
      expect(f).toEqual([suivant, r.cible, `${r.duree} min`]);
    } else await expect(prevue).toHaveCount(0);
    await fermer();
    return r;
  }
  // liste des bornes du trajet : « + » sur la énième borne à plus d'un kilomètre
  async function choisir(rang) {
    return page.evaluate((n) => {
      const l = [...document.querySelectorAll('#cards [data-go]')].filter((e) => { return / km$/.test(e.querySelector('.go small b').textContent) && !e.classList.contains('added'); });
      const p = parseInt(l[n].querySelector('.soc-p').textContent.replace('−', '-'));
      l[n].querySelector('[data-add]').click();
      return p;
    }, rang);
  }
  const depart = await comparer(false);

  // recharge ajoutée
  await page.locator('#nvBat').click();
  await page.evaluate(() => document.querySelector('#btnNvUpAll').click());
  await expect(page.locator('#cards [data-go]').first()).toBeVisible();
  await choisir(0);
  await expect(page.locator('#toast')).toContainText('Recharge ajoutée', { timeout: 15_000 });
  const ajout = await comparer(true);
  expect(ajout.cible).toBeTruthy();

  // niveau actuel baissé : tout suit
  await page.evaluate(() => { for (let i = 0; i < 8; i++) document.querySelector('#sheetNavBat [data-soc="-5"]').click(); });
  const baisse = await comparer(true);
  expect(baisse.niveau).not.toBe(ajout.niveau);
  expect(baisse.suivant).not.toBe(ajout.suivant);

  // niveau visé à la borne, fiche ouverte
  await plier(true);
  await page.locator('#nvCard [data-nv-chg]').click();
  await page.waitForTimeout(400);
  await page.locator('#chgBox [data-chgb="5"]').click();
  await page.locator('#chgBox [data-chgb="5"]').click();
  await fermer();
  const vise = await comparer(true);
  expect(parseInt(vise.cible)).toBe(parseInt(baisse.cible) + 10);
  expect(parseInt(vise.arrivee)).toBe(parseInt(baisse.arrivee) + 10);

  // recharge remplacée : la liste montre la recharge prévue avec les chiffres du panneau
  await plier(true);
  await page.locator('#nvCard [data-nv-chg]').click();
  await page.waitForTimeout(400);
  await page.locator('#btnChgOther').click();
  const prevue = page.locator('#cards .ccard.added');
  await expect(prevue).toHaveCount(1);
  expect(pc((await prevue.locator('.go small').textContent()).replace(/\u00a0/g, ' '))[0]).toBe(vise.suivant);
  // bornes suivantes : batterie sans la recharge à remplacer (jamais plus qu'à la recharge prévue)
  const suite = (await page.locator('#cards .ccard.added ~ .ccard .soc-p').allTextContents()).map((t) => parseInt(t.replace('−', '-')));
  expect(suite.length).toBeGreaterThan(5);
  expect(Math.max(...suite)).toBeLessThanOrEqual(parseInt(vise.suivant));
  const annonce = await choisir(1);
  await expect(page.locator('#toast')).toContainText('Recharge remplacée', { timeout: 15_000 });
  const remplace = await comparer(true);
  expect(Math.abs(parseInt(remplace.suivant) - annonce)).toBeLessThanOrEqual(1);      // le % de la liste est celui du trajet obtenu
  expect(remplace.cible).toBe(vise.cible);

  // recalcul complet (options du trajet, étape retirée…)
  await page.evaluate(() => window.__nav.S.reroute());
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.__nav.S.sim.paused = true; });
  const recalcul = await comparer(true);
  expect(recalcul.cible).toBe(remplace.cible);

  // recharge retirée : retour aux prévisions sans borne
  await plier(true);
  await page.locator('#nvCard [data-nv-chg]').click();
  await page.waitForTimeout(400);
  await page.locator('#btnChgDel').click();
  await expect(page.locator('#toast')).toContainText('Recharge retirée');
  const retrait = await comparer(false);
  expect(parseInt(retrait.arrivee)).toBe(parseInt(depart.arrivee) - 40);
  expect(erreurs).toEqual([]);

  // à la borne : bandeau, fiche et panneau donnent la même prévision pour l'arrêt suivant, aussi après une modification
  await page.locator('#nvBat').click();
  await page.evaluate(() => document.querySelector('#btnNvUpAll').click());
  await expect(page.locator('#cards [data-go]').first()).toBeVisible();
  await choisir(0);
  await expect(page.locator('#toast')).toContainText('Recharge ajoutée', { timeout: 15_000 });
  await page.evaluate(() => { const S = window.__nav.S; S.sim.s = S.remainingStops()[0].d - 60; S.sim.paused = false; });
  await expect(page.locator('#nvBatT')).toHaveText('Batterie à la borne', { timeout: 20_000 });
  const aLaBorne = async () => {
    await page.waitForTimeout(1300);
    const suivant = pc(await txt('#nvNext'))[0], fiche = pc(await txt('#nvBatHint')).at(-1), bandeau = await txt('#nvIn');
    expect(fiche).toBe(suivant);
    if (bandeau.includes('suffisante')) expect(pc(bandeau)[0]).toBe(suivant); else expect(pc(bandeau)[0]).toBe(pc(await txt('#nvBatHint'))[0]);
    return suivant;
  };
  const s1 = await aLaBorne();
  await page.locator('#sheetNavBat [data-soc="5"]').click();
  expect(await aLaBorne()).not.toBe(s1);
  await page.evaluate(() => window.__nav.S.reroute());
  await aLaBorne();
  expect(erreurs).toEqual([]);
});

// Avant le départ : la liste « Remplacer la recharge » ignore la recharge à remplacer.
test('remplacer une recharge avant le départ : batterie sans cette recharge', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ve:navSoc', '60'));        // départ à 60 %, recharge prévue jusqu'à 80 %
  const erreurs = await ouvrirTrajet(page);
  const niveaux = (l) => l.allTextContents().then((x) => x.map((t) => parseInt(t.replace('−', '-'))));
  await page.evaluate(() => document.querySelector('#btnPlChargers').click());
  await expect(page.locator('#cards .ccard .soc-p').first()).toBeVisible();
  await page.evaluate(() => { const l = [...document.querySelectorAll('#cards .ccard')]; l[Math.floor(l.length / 2)].querySelector('[data-add]').click(); });
  await expect(page.locator('#toast')).toContainText('Recharge ajoutée');
  const prevue = page.locator('#cards .ccard.added'), suite = page.locator('#cards .ccard.added ~ .ccard .soc-p');
  await page.evaluate(() => document.querySelector('#btnPlChargers').click());
  await expect(prevue).toHaveCount(1, { timeout: 15_000 });
  expect(Math.max(...await niveaux(suite))).toBeGreaterThan(60);                  // liste ordinaire : recharge comprise

  await page.evaluate(() => document.querySelector('[data-chg]').click());
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('#btnChgOther').click());
  await expect(page.locator('#cards .route-sum')).toContainText('sans cette recharge');
  const [ici] = await niveaux(prevue.locator('.soc-p')), apres = await niveaux(suite);
  expect(apres.length).toBeGreaterThan(5);
  expect(Math.max(...apres)).toBeLessThanOrEqual(ici + 1);                        // + 1 : détour propre à chaque borne
  expect(erreurs).toEqual([]);
});

// Toucher une poignée (doigt) : la tuile bouge, et aucun clic n'arrive sur ce qui se retrouve sous le doigt.
test('poignées des tiroirs : pas de faux clic dans la tuile', async ({ page }) => {
  const erreurs = await ouvrirTrajet(page);
  await page.evaluate(() => { window.__clics = []; document.addEventListener('click', (e) => { if (e.isTrusted) window.__clics.push(e.target.outerHTML.slice(0, 80)); }, true); });
  const toucher = async (cible, classe, sheet) => {
    await page.waitForTimeout(600);
    const etat = () => page.locator(sheet).evaluate((el, c) => el.classList.contains(c), classe);
    // un message temporaire peut passer devant la poignée
    await page.waitForFunction((q) => { const r = document.querySelector(q).getBoundingClientRect(); return !document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#toast'); }, cible);
    const avant = await etat(), r = await page.locator(cible).boundingBox();
    await page.evaluate(() => { window.__clics = []; });
    await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    await page.waitForTimeout(500);
    expect(await etat(), cible).toBe(!avant);
    expect(await page.evaluate(() => window.__clics), cible).toEqual([]);
  };
  for (let i = 0; i < 2; i++) await toucher('#rtGrip', 'expanded', '#sheetRoute');
  await demarrer(page);
  for (let i = 0; i < 2; i++) await toucher('#nvGrip', 'expanded', '#sheetNav');
  await page.locator('#nvBat').tap();
  for (let i = 0; i < 2; i++) await toucher('#sheetNavBat .handle-zone', 'low', '#sheetNavBat');
  expect(erreurs).toEqual([]);
});
