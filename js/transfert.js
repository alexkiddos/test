/* ============================================================================
   transfert.js — transfert des données d'un appareil à l'autre, sans serveur ni fichier

   Les favoris, trajets enregistrés, véhicules, filtres et réglages (clés localStorage « ve:* ») sont
   regroupés en un texte compressé (gzip + base64url), proposé sous forme de lien :
       https://…/index.html#import=LW1.xxxx
   Le fragment (#…) n'est jamais envoyé à un serveur. Sur l'autre appareil, ouvrir le lien (ou coller le
   lien ou le code dans le menu ☰ → « Importer un lien ou un code ») propose de fusionner ou de remplacer.

   Ne sont pas transférés : guidage en cours (navSave), dernière position (me), cadrage de la carte (view).
   API : window.LWTransfert = { CLES, creer, lien, lire, apercu, appliquer }.
   ============================================================================ */
(() => {
  const CLES = ['bookmarks', 'bmShow', 'plans', 'history', 'cars', 'filters', 'netPresets', 'netPref', 'chBan',
    'mode', 'theme', 'variant', 'plan', 'navVoice', 'navSoc', 'temp', 'drv', 'navOrient'];
  const VERSION = 1, PREFIXE = 'LW1.';

  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const deb64 = t => { const s = atob(t.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); };
  const fluxVers = async (flux, u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(flux)).arrayBuffer());

  /** Données locales (valeurs décodées) des clés transférables. */
  function locales() {
    const d = {};
    for (const k of CLES) { try { const v = localStorage.getItem('ve:' + k); if (v != null) d[k] = JSON.parse(v); } catch { /* clé illisible : ignorée */ } }
    return d;
  }

  /** Code de transfert (« LW1.… ») des données locales, ou de `donnees` si fourni. */
  async function creer(donnees = locales()) {
    const u8 = new TextEncoder().encode(JSON.stringify({ v: VERSION, t: Date.now(), d: donnees }));
    if (typeof CompressionStream === 'undefined') return PREFIXE + 'r' + b64(u8);
    return PREFIXE + 'z' + b64(await fluxVers(new CompressionStream('gzip'), u8));
  }

  const lien = async donnees => location.origin + location.pathname + '#import=' + await creer(donnees);

  /** Lit un code ou un lien collé ; rend les données filtrées sur les clés connues, ou lève une erreur. */
  async function lire(texte) {
    let t = String(texte || '').trim();
    const i = t.indexOf('#import='); if (i >= 0) t = t.slice(i + 8);
    t = decodeURIComponent(t).replace(/\s+/g, '');
    if (!t.startsWith(PREFIXE)) throw new Error('Code non reconnu');
    const mode = t[PREFIXE.length], corps = t.slice(PREFIXE.length + 1);
    let u8 = deb64(corps);
    if (mode === 'z') u8 = await fluxVers(new DecompressionStream('gzip'), u8);
    else if (mode !== 'r') throw new Error('Code non reconnu');
    const o = JSON.parse(new TextDecoder().decode(u8));
    if (!o || o.v !== VERSION || typeof o.d !== 'object' || !o.d) throw new Error('Version de code non prise en charge');
    const d = {}; for (const k of CLES) if (k in o.d) d[k] = o.d[k];
    return { t: o.t, d };
  }

  const taille = v => Array.isArray(v) ? v.length : 0;
  /** Résumé lisible de ce que contiennent les données. */
  function apercu(d) {
    return { favoris: taille(d.bookmarks), trajets: taille(d.plans), recents: taille(d.history),
      vehicules: taille(d.cars?.list), reseaux: taille(d.netPresets), reglages: CLES.filter(k => k in d).length };
  }

  const cleFav = b => b.id || [b.kind, b.lon, b.lat, b.name].join('|');
  const unique = (liste, cle) => { const vus = new Set(); return liste.filter(x => { const k = cle(x); if (vus.has(k)) return false; vus.add(k); return true; }); };

  /** Fusion de `a` (local) et `b` (importé) : le local garde la priorité pour les réglages seuls. */
  function fusion(a, b) {
    const r = { ...b, ...a };                                       // réglages : local d'abord, sinon importé
    const L = k => Array.isArray(a[k]) ? a[k] : [], M = k => Array.isArray(b[k]) ? b[k] : [];
    if ('bookmarks' in a || 'bookmarks' in b) r.bookmarks = unique([...L('bookmarks'), ...M('bookmarks')], cleFav);
    if ('plans' in a || 'plans' in b) {                              // même trajet : le plus récent ; au plus 20
      const m = new Map();
      for (const p of [...L('plans'), ...M('plans')]) { const o = m.get(p.key); if (!o || (p.t || 0) > (o.t || 0)) m.set(p.key, p); }
      r.plans = [...m.values()].sort((x, y) => (y.t || 0) - (x.t || 0)).slice(0, 20);
    }
    if ('history' in a || 'history' in b) r.history = unique([...L('history'), ...M('history')], h => h.label || h.name).slice(0, 8);
    if ('netPresets' in a || 'netPresets' in b) r.netPresets = unique([...L('netPresets'), ...M('netPresets')], p => p.name);
    if ('chBan' in a || 'chBan' in b) r.chBan = [...new Set([...L('chBan'), ...M('chBan')])];
    if (a.netPref || b.netPref) r.netPref = { ...b.netPref, ...a.netPref };
    if (a.cars?.list || b.cars?.list) {
      const liste = unique([...(a.cars?.list || []), ...(b.cars?.list || [])], c => c.id);
      r.cars = { active: a.cars?.active || b.cars?.active || liste[0]?.id, list: liste };
    }
    return r;
  }

  /** Enregistre les données importées dans localStorage (« fusionner » ou « remplacer »). L'appelant recharge la page. */
  function appliquer(importees, mode) {
    const finales = mode === 'remplacer' ? { ...locales(), ...importees } : fusion(locales(), importees);
    for (const k of CLES) if (k in finales) localStorage.setItem('ve:' + k, JSON.stringify(finales[k]));
    return finales;
  }

  window.LWTransfert = { CLES, creer, lien, lire, apercu, appliquer, fusion, locales };
})();
