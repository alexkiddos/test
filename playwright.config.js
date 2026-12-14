// Tests de fumée de LaWatture : `npm test` sert le dépôt en local puis ouvre l'appli dans Chromium
// avec un écran de téléphone.
// Variables facultatives :
//   CHROMIUM_PATH : chemin d'un Chromium déjà installé (sinon `npx playwright install chromium`) ;
//   LW_VENDOR / LW_DATA : hors ligne, dossiers locaux qui remplacent MapLibre (jsDelivr) et les données
//   de la branche `data` (voir tests/aide.js).
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    ...devices['iPhone 13'],
    browserName: 'chromium',
    baseURL: 'http://localhost:8765/',
    locale: 'fr-FR',
    geolocation: { latitude: 48.8566, longitude: 2.3522 },
    permissions: ['geolocation'],
    serviceWorkers: 'block',
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: 'python3 -m http.server 8765',
    url: 'http://localhost:8765/index.html',
    reuseExistingServer: true,
  },
});
