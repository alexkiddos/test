// Outils communs aux tests : erreurs JS de la page, et mode hors ligne facultatif.
import fs from 'node:fs';
import path from 'node:path';

// Hors ligne (LW_VENDOR / LW_DATA) : MapLibre et les données servis depuis des dossiers locaux,
// le reste des requêtes externes (tuiles, polices, recherche) est coupé.
export async function preparer(page) {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  const { LW_VENDOR, LW_DATA } = process.env;
  if (LW_VENDOR || LW_DATA) {
    await page.route('**/*', async (route) => {
      const u = route.request().url();
      if (u.startsWith('http://localhost')) return route.continue();
      if (LW_VENDOR && u.includes('cdn.jsdelivr.net/npm/maplibre-gl')) {
        const nom = u.split('/dist/')[1];
        return route.fulfill({ path: path.join(LW_VENDOR, nom), contentType: nom.endsWith('.css') ? 'text/css' : 'application/javascript' });
      }
      if (LW_DATA && u.includes('raw.githubusercontent.com') && u.includes('/data/')) {
        const f = path.join(LW_DATA, u.split('/data/')[1].split('?')[0]);
        if (fs.existsSync(f)) return route.fulfill({ path: f, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } });
      }
      return route.abort();
    });
  }
  return erreurs;
}
