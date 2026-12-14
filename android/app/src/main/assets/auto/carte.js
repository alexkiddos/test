/* ============================================================================
   carte.js : la carte seule, sans interface, dessinée sur les écrans de la voiture.

   Deux exemplaires tournent : « central » (grand écran) et « combine » (derrière le volant).
   Les bandeaux, boutons et listes sont dessinés par Android Auto, jamais ici. Sur le combiné,
   Google n'autorise que la carte et le tracé : pas de bulle de vitesse.

   L'application Android pousse l'état avec evaluateJavascript (window.LW.…) ; la page ne décide de rien.
   Le mouvement de la flèche et de la caméra vient de js/guidage.js (Session.display), comme sur le site.
   ========================================================================== */
(() => {
  'use strict';
  const GD = window.LW2.guidage, $ = s => document.querySelector(s);
  const ROLE = new URLSearchParams(location.search).get('role') === 'combine' ? 'combine' : 'central';
  const combine = ROLE === 'combine';
  GD.voice.mode = 'muet';                        // les annonces sont dites par l'application
  document.body.classList.add(ROLE);

  const FC = f => ({ type: 'FeatureCollection', features: f });
  const ligne = (c, p = {}) => ({ type: 'Feature', properties: p, geometry: { type: 'LineString', coordinates: c } });
  const VOITURE = '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#fff"/><circle cx="24" cy="24" r="17.5" fill="#1a73e8"/><path d="M24 11.5 33 34l-9-5-9 5z" fill="#fff"/></svg>';
  const bulle = (fond, dessin) => `<svg viewBox="0 0 30 38"><path d="M15 37C9 29 2 23 2 14.5a13 13 0 0 1 26 0C28 23 21 29 15 37z" fill="${fond}"/>${dessin}</svg>`;
  const REPERE = {
    fin: bulle('#fff', '<path d="M10.5 22V8M10.5 8.5h10l-2 3.5 2 3.5h-10" fill="none" stroke="#1b1c1c" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>'),
    etape: bulle('#fff', '<circle cx="15" cy="14.5" r="4.5" fill="#1b1c1c"/>'),
    recharge: bulle('#1f9d55', '<path d="M16.5 6.5 9.5 16h5l-1 6.5L20.5 13h-5z" fill="#fff"/>'),
  };

  let nuit = combine, fond = '', zone = { left: 0, top: 0, right: 0, bottom: 0 };
  let S = null, trait = null, variantes = null, bornes = [], semis = [], moi = null;
  let vue = 'suivi', zoomPlus = 0, libre = 0, zoomSuivi = 16, dernier = 0, image = 0, reperes = [], pret = false;

  // combiné : toujours le style de nuit, comme le demande Google pour les cartes derrière le volant
  const estNuit = () => combine || nuit;
  const style = () => !combine && fond === 'liberty' ? 'https://tiles.openfreemap.org/styles/liberty' : `../styles/${estNuit() ? 'night' : 'day'}${fond === 'liberty' ? '' : fond}.json`;
  let styleCourant = style();
  document.body.classList.toggle('nuit', estNuit());
  const map = new maplibregl.Map({ container: 'carte', style: styleCourant, center: [2.4, 46.6], zoom: 5, attributionControl: false,
    interactive: false, fadeDuration: 0, pixelRatio: Math.min(devicePixelRatio, combine ? 1.5 : 2), maxPitch: 60 });
  const couleurs = () => estNuit() ? { line: '#5f9dff', casing: '#1d2c40', alt: '#4d6f9e' } : { line: '#1f6fe5', casing: '#ffffff', alt: '#9cc0f0' };

  /* --- calques du tracé (mêmes largeurs et couleurs que le site) --- */
  map.on('style.load', () => {
    pret = true;
    // tracé sous les noms et numéros de routes, qui restent lisibles au volant
    const noms = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
    const C = couleurs(), w = (a, b) => ['interpolate', ['linear'], ['zoom'], 5, a, 13, b];
    const pose = (id, source, filter, paint, cap = 'round') => map.addLayer({ id, source, type: 'line', ...(filter ? { filter } : {}), paint, layout: { 'line-join': 'round', 'line-cap': cap } }, noms);
    map.addSource('variantes', { type: 'geojson', data: FC([]) });
    map.addSource('trace', { type: 'geojson', data: FC([]), lineMetrics: true });
    map.addSource('semis', { type: 'geojson', data: FC([]) });
    map.addSource('bornes', { type: 'geojson', data: FC([]) });
    pose('var-b', 'variantes', null, { 'line-color': C.casing, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 5, 13, 8] });
    pose('var', 'variantes', null, { 'line-color': ['case', ['==', ['get', 'choisi'], 1], C.line, C.alt], 'line-width': ['case', ['==', ['get', 'choisi'], 1], 5.5, 4.5] });
    const coupe = c => ({ 'line-gradient': ['step', ['line-progress'], 'rgba(0,0,0,0)', 0, c] });
    pose('devant-b', 'trace', ['>', ['get', 'i'], 1e9], { 'line-color': C.casing, 'line-width': w(7.5, 11.5) });
    pose('cours-b', 'trace', ['==', ['get', 'i'], -1], { ...coupe(C.casing), 'line-width': w(7.5, 11.5) }, 'butt');
    pose('devant', 'trace', ['>', ['get', 'i'], 1e9], { 'line-color': C.line, 'line-width': w(4.5, 8) });
    pose('cours', 'trace', ['==', ['get', 'i'], -1], { ...coupe(C.line), 'line-width': w(4.5, 8) }, 'butt');
    const etat = ['match', ['get', 'e'], 'free', '#45b449', 'busy', '#e5484d', estNuit() ? '#7b8485' : '#9aa3a5'];
    // bornes du fond de carte : plus petites que celles d'une liste, libres dessinées par-dessus les autres
    map.addLayer({ id: 'semis', type: 'circle', source: 'semis', layout: { 'circle-sort-key': ['match', ['get', 'e'], 'free', 2, 'busy', 1, 0] }, paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 2.5, 10, 4, 15, 8], 'circle-stroke-width': 1.5, 'circle-stroke-color': estNuit() ? '#1d2c40' : '#ffffff', 'circle-color': etat } });
    map.addLayer({ id: 'bornes', type: 'circle', source: 'bornes', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 4, 13, 8], 'circle-stroke-width': 1.5, 'circle-stroke-color': estNuit() ? '#1d2c40' : '#ffffff',
      'circle-color': etat } });
    if (trait) trait.cur = -1;
    donnees();
  });
  // contexte graphique repris par le système : on reconstruit le style
  map.on('webglcontextrestored', () => { pret = false; map.setStyle(styleCourant, { diff: false }); });

  function donnees() {
    if (!pret) return;
    map.getSource('variantes').setData(FC(!S && variantes ? variantes.map(v => ligne(v.c, { choisi: v.choisi ? 1 : 0 })).sort((a, b) => a.properties.choisi - b.properties.choisi) : []));
    map.getSource('trace').setData(S && trait ? FC(trait.blocs.map(b => ligne(S.R.c.slice(b.a, b.b + 1), { i: b.i }))) : FC([]));
    const points = l => FC(combine ? [] : l.map(b => ({ type: 'Feature', properties: { e: b.e }, geometry: { type: 'Point', coordinates: [b.lon, b.lat] } })));
    map.getSource('bornes').setData(points(bornes)); map.getSource('semis').setData(points(semis));
    if (!S) for (const id of ['devant', 'devant-b', 'cours', 'cours-b']) map.setFilter(id, ['==', ['get', 'i'], -1]);
  }
  const marque = (html, ll, cls, ancre) => { const el = document.createElement('div'); el.className = cls; el.innerHTML = html;
    return new maplibregl.Marker({ element: el, anchor: ancre, subpixelPositioning: true }).setLngLat(ll).addTo(map); };
  let voiture = null;
  function placerVoiture(ll, cap) {
    if (!voiture) { voiture = marque(VOITURE, ll, 'voiture', 'center'); voiture.setRotationAlignment('map'); voiture.setPitchAlignment('map'); }
    voiture.setLngLat(ll).setRotation(cap || 0);
  }
  function placerReperes(arrets) {
    reperes.forEach(m => m.remove());
    reperes = arrets.map(a => marque(a.final ? REPERE.fin : a.recharge ? REPERE.recharge : REPERE.etape, [a.lon, a.lat], 'repere', 'bottom'));
  }

  /* --- tracé effacé derrière la flèche : tronçons de 10 km, coupés par un dégradé --- */
  function preparerTrait(R) {
    const n = R.c.length, merc = new Float64Array(n), blocs = [];
    const q = p => { const s = Math.sin(p[1] * Math.PI / 180); return [(p[0] + 180) / 360, .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]; };
    let [px, py] = q(R.c[0]);
    for (let i = 1; i < n; i++) { const [x, y] = q(R.c[i]); merc[i] = merc[i - 1] + Math.hypot(x - px, y - py); px = x; py = y; }
    for (let a = 0; a < n - 1;) { let b = a + 1; while (b < n - 1 && R.cum[b] - R.cum[a] < 10000) b++; blocs.push({ i: blocs.length, a, b, d0: R.cum[a] }); a = b; }
    return { merc, blocs, cur: -1, s: -1, max: 0 };
  }
  function effacer(d) {
    if (!pret || !S || !trait) return;
    const T = trait, R = S.R; T.max = Math.max(T.max, d);
    let k = T.blocs.length - 1; while (k > 0 && T.blocs[k].d0 > T.max) k--;
    if (k !== T.cur) {
      for (const id of ['devant', 'devant-b']) map.setFilter(id, ['>', ['get', 'i'], k]);
      for (const id of ['cours', 'cours-b']) map.setFilter(id, ['==', ['get', 'i'], k]);
      T.cur = k; T.s = -1;
    }
    const mpp = 156543.03 * Math.cos(R.c[0][1] * Math.PI / 180) / 2 ** map.getZoom();
    if (T.s >= 0 && Math.abs(T.max - T.s) < Math.max(.5, 1.5 * mpp)) return;
    T.s = T.max;
    const P = GD.pointAt(R, T.max), i = Math.min(P.i, R.n - 2), L = R.cum[i + 1] - R.cum[i], t = L ? (T.max - R.cum[i]) / L : 0, b = T.blocs[k];
    const m = T.merc[i] + (T.merc[i + 1] - T.merc[i]) * t, m0 = T.merc[b.a], m1 = T.merc[b.b], f = m1 > m0 ? Math.max(0, Math.min(1, (m - m0) / (m1 - m0))) : 0, C = couleurs();
    map.setPaintProperty('cours', 'line-gradient', ['step', ['line-progress'], 'rgba(0,0,0,0)', f, C.line]);
    map.setPaintProperty('cours-b', 'line-gradient', ['step', ['line-progress'], 'rgba(0,0,0,0)', f, C.casing]);
  }

  /* --- caméra --- */
  // zone libre (hors bandeaux d'Android Auto) : la voiture y est placée aux 3/4 de la hauteur
  function marges() {
    const H = innerHeight, h = Math.max(60, H - zone.top - zone.bottom);
    return { left: zone.left, right: zone.right, bottom: zone.bottom, top: Math.min(H - zone.bottom - 50, zone.top + h * (combine ? .4 : .46)) };
  }
  function cadrer(points, duree = 500) {
    if (points.length < 1) return;
    const b = points.reduce((a, p) => a.extend(p), new maplibregl.LngLatBounds(points[0], points[0]));
    const m = { left: zone.left + 36, right: zone.right + 36, top: zone.top + 48, bottom: zone.bottom + 28 };
    // écran très bas : les marges ne doivent pas dépasser la place disponible
    if (m.left + m.right > innerWidth - 60) m.left = m.right = 20;
    if (m.top + m.bottom > innerHeight - 60) m.top = m.bottom = 12;
    map.setPadding({ left: 0, right: 0, top: 0, bottom: 0 });
    map.fitBounds(b, { padding: m, bearing: 0, pitch: 0, duration: duree, maxZoom: 16 });
  }
  function recadrer() {
    if (S) { if (vue === 'trajet') cadrer(S.R.c.slice(GD.segAt(S.R, S.sFix))); else if (vue === 'suivi') map.setPadding(marges()); return; }
    if (variantes) return cadrer(variantes.flatMap(v => v.c));
    if (bornes.length) return cadrer([...bornes.map(b => [b.lon, b.lat]), ...(moi ? [[moi.lon, moi.lat]] : [])]);
    if (moi) { map.setPadding({ ...zone }); map.easeTo({ center: [moi.lon, moi.lat], zoom: 14 + zoomPlus, bearing: 0, pitch: 0, duration: 500 }); }
  }
  const INTERVALLE = combine ? 1000 / 20 : 1000 / 30;     // deux cartes tournent ensemble : on ménage le téléphone
  function boucle(t) {
    image = requestAnimationFrame(boucle);
    if (!S || t - dernier < INTERVALLE - 4) return;
    const dt = Math.min(.1, (t - dernier) / 1000); dernier = t;
    const D = S.display(dt);
    placerVoiture(D.ll, D.brg);
    if (S.onRoute) effacer(D.s);
    if (libre && t > libre) { libre = 0; vue = 'suivi'; }
    if (vue !== 'suivi') return;
    const v = S.v, x = S.R.ins[S.mi], pres = x && x.d - S.sFix < 220 && !S.arrived;
    let z = v > 25 ? 14.6 : v > 15 ? 15.5 : v > 8 ? 16.3 : 16.8;
    if (pres) z = Math.max(z, 16.8);
    if (combine) z -= .4;                                  // écran plus petit : un peu plus de recul
    zoomSuivi += (z - zoomSuivi) * Math.min(1, dt * .8);
    map.jumpTo({ center: D.ll, bearing: ((D.cam % 360) + 540) % 360 - 180, pitch: 52, zoom: zoomSuivi + zoomPlus, padding: marges() });
  }
  const toucher = () => { vue = 'libre'; libre = performance.now() + 10000; };

  /* --- commandes de l'application --- */
  window.LW = {
    pret: true,
    theme(n, f = '') { nuit = !!n; fond = f; document.body.classList.toggle('nuit', estNuit()); const u = style(); if (u !== styleCourant) { styleCourant = u; pret = false; map.setStyle(u, { diff: false }); } },
    zone(l, h, d, b) {                                     // marges en pixels de l'écran
      const k = devicePixelRatio || 1; zone = { left: l / k, top: h / k, right: d / k, bottom: b / k };
      const v = $('#vitesse'); v.style.left = zone.left + 16 + 'px'; v.style.bottom = zone.bottom + 16 + 'px'; recadrer();
    },
    // tracé suivi : { coords, consignes, arrets, details } ; s = distance déjà parcourue
    trajet(t, s = 0) {
      const path = { points: { coordinates: t.coords }, instructions: t.consignes, details: t.details, time: t.temps, snapped_waypoints: null };
      const ancien = S; S = new GD.Session({ path, stops: t.arrets });
      S.sFix = s; S.disp.s = s; const P = GD.pointAt(S.R, s); S.disp.ll = P.ll; S.disp.brg = S.disp.cam = P.brg;
      if (ancien?.lastFix) S.fix(ancien.lastFix);
      S.update(); variantes = null; trait = preparerTrait(S.R); trait.max = s; placerReperes(t.arrets);
      vue = 'suivi'; libre = 0; donnees(); recadrer();
    },
    fix(lon, lat, acc, speed, heading, t) {
      moi = { lon, lat };
      if (S) S.fix({ lon, lat, acc, speed, heading, t });
      else { placerVoiture([lon, lat], heading); if (vue === 'suivi' && !variantes && !bornes.length) map.easeTo({ center: [lon, lat], zoom: 14 + zoomPlus, bearing: 0, pitch: 0, padding: { ...zone }, duration: 900, easing: x => x }); }
    },
    vitesse(kmh, limite) {
      const v = $('#vitesse'); v.classList.toggle('on', !combine && kmh >= 0); if (combine || kmh < 0) return;
      $('#kmh span').textContent = kmh; $('#limite').textContent = limite > 0 ? limite : ''; v.classList.toggle('trop', limite > 0 && kmh > limite + 2);
    },
    variantes(l) { variantes = l && l.length ? l : null; if (!S) { placerReperes(variantes ? variantes[0].arrets : []); vue = 'suivi'; donnees(); recadrer(); } },
    bornes(l) { bornes = l || []; donnees(); if (!S) { vue = 'suivi'; recadrer(); } },
    semis(l) { semis = l || []; donnees(); },                // bornes du fond de carte : le cadrage ne bouge pas
    fin() { S = null; trait = null; variantes = null; placerReperes([]); this.vitesse(-1, 0); vue = 'suivi'; donnees(); recadrer(); },
    vue(v) { vue = v; libre = 0; if (S && v === 'trajet') recadrer(); },
    zoom(d) { if (S && vue === 'suivi') zoomPlus = Math.max(-3, Math.min(3, zoomPlus + d)); else { if (S) toucher(); else vue = 'libre'; map.easeTo({ zoom: map.getZoom() + d, duration: 250 }); } },
    glisser(dx, dy) { if (S) toucher(); else vue = 'libre'; const k = devicePixelRatio || 1; map.panBy([dx / k, dy / k], { duration: 0 }); },
    echelle(x, y, f) { if (S) toucher(); else vue = 'libre'; const k = devicePixelRatio || 1, z = map.getZoom() + Math.log2(Math.max(.2, f));
      map.easeTo({ zoom: z, ...(x >= 0 && y >= 0 ? { around: map.unproject([x / k, y / k]) } : {}), duration: 0 }); },
    recentrer() { vue = 'suivi'; libre = 0; zoomPlus = 0; recadrer(); },
    etat: () => ({ role: ROLE, vue, zone, pret, s: S ? S.sFix : null, semis: semis.length, style: styleCourant, i: S ? S.mi : null, zoom: map.getZoom(), centre: map.getCenter().toArray(), nuit: estNuit() }),
  };
  addEventListener('resize', () => { map.resize(); recadrer(); });
  image = requestAnimationFrame(boucle);
})();
