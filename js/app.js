/* Application LaWatture (sortie d'index.html) : carte, bornes, itinéraires, guidage. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  // écrit seulement si le contenu change (comparé au dernier texte écrit : innerHTML réécrit les espaces insécables) ; sinon
  // un élément redessiné à chaque position pouvait perdre un toucher. Seul moyen d'écrire dans les éléments concernés.
  const setHtml = (el, h) => { if (el._h !== h) { el._h = h; el.innerHTML = h; } };
  // Toucher reconnu au lever du doigt (pointerup) : l'action attend le clic que le navigateur envoie juste après, et l'absorbe.
  // Sinon la tuile bouge d'abord, et ce clic tombe sur l'élément arrivé sous le doigt. Pas de clic (appui long) : action après 300 ms.
  let tap = null;
  const runTap = t => { const f = t.fn; t.fn = null; f?.(); };
  function onTap(fn) { const t = tap = { fn }; setTimeout(() => runTap(t), 300); }
  addEventListener('click', e => { if (!tap || !e.isTrusted) return; const t = tap; tap = null; e.preventDefault(); e.stopPropagation(); runTap(t); }, true);
  addEventListener('pointerdown', () => { if (tap) { const t = tap; tap = null; runTap(t); } }, true);
  const store = {
    get(k, d) { try { const v = localStorage.getItem('ve:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('ve:' + k, JSON.stringify(v)); } catch {} },
  };
  // Texte des boutons dans <span class="bt"> : sans cela un texte trop long ne peut pas finir par « … »
  // (aussi pour les boutons créés ou réécrits plus tard, d'où l'observateur)
  const BT = '.seg button, .chip, .sh-actions button, .rt-tools button, .wide-btn, .nav-btn, .pill-btn, .link-btn, .nv-act button, .section-title .link';
  function wrapBt(root) {
    if (root.nodeType !== 1 || root.closest('#map')) return;
    const list = root.matches(BT) ? [root] : [];
    list.push(...root.querySelectorAll(BT));
    for (const b of list) for (const n of [...b.childNodes]) {
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      const sp = document.createElement('span'); sp.className = 'bt'; n.replaceWith(sp); sp.appendChild(n);
    }
  }
  wrapBt(document.body);
  new MutationObserver(ms => { for (const m of ms) wrapBt(m.target); }).observe(document.body, { childList: true, subtree: true });
  const toastEl = $('#toast');
  let toastT;
  function toast(msg) { toastEl.textContent = msg; toastEl.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.add('hidden'), 2400); }

  // Mode d'utilisation (choisi à l'accueil ou dans les options du trajet, gardé dans ve:mode) :
  //   'nav'  : guidage seul, aucune notion électrique (ni bornes, ni batterie)
  //   'ev'   : voiture électrique : batterie prévue le long du trajet ; une fois l'itinéraire calculé, « Ajouter les
  //            recharges » propose des arrêts (petits détours en trace secondaire), ensuite modifiables comme des étapes
  //            (l'ancien mode « planificateur », qui replanifiait pendant le guidage, est devenu ce mode)
  let appMode = store.get('mode', 'nav') === 'nav' ? 'nav' : 'ev';    // première ouverture : Guidage ; ancien « plan » → Électrique
  const isEV = () => appMode !== 'nav';
  // pourcentage de batterie prévu : négatif si l'autonomie ne suffit pas (« −12 % » : il manque 12 % pour y arriver)
  const pct = p => { const r = Math.round(p); return (r < 0 ? '−' + -r : r) + '\u00a0%'; };
  // Profils véhicule (ve:cars = { active, list }) : nom, batterie utile (kWh), puissance de charge max (kW) et
  // consommation réelle relevée sur EV Database (Wh/km) : ville, autoroute (110 km/h), mixte, par temps froid
  // (−10 °C, chauffage) et doux (23 °C, sans clim). Ancien réglage unique (ve:car, kWh/100 km) repris au 1er lancement.
  const WH_KEYS = ['cityC', 'hwyC', 'combC', 'cityM', 'hwyM', 'combM'];
  const WH_DEF = { cityC: 160, hwyC: 220, combC: 190, cityM: 110, hwyM: 170, combM: 140 };
  // courbe de charge : puissance acceptée (kW) à 0, 10, … 100 % (relevée sur EVKX) ; par défaut, tirée d'une puissance max
  const curveFromKw = kw => [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(x =>
    Math.round(kw * (x <= 50 ? .95 : x <= 80 ? .95 - (x - 50) * .012 : Math.max(.15, .59 - (x - 80) * .022))));
  const newCar = (name, o = {}) => ({ id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name,
    kwh: 52, ...o, wh: { ...WH_DEF, ...(o.wh || {}) }, curve: o.curve ? [...o.curve] : curveFromKw(o.kw || 100) });
  let cars = store.get('cars', null);
  if (!cars?.list?.length) {
    const old = store.get('car', null), c = newCar('Ma voiture');
    if (old) {                                        // conso unique (kWh/100 km) : prise comme mixte par temps doux
      const m = (old.cons || 18) * 10, r = { cityM: .77, hwyM: 1.23, combM: 1, cityC: 1.18, hwyC: 1.62, combC: 1.39 };
      Object.assign(c, { kwh: old.kwh || 52, kw: old.kw || 100, wh: Object.fromEntries(WH_KEYS.map(k => [k, Math.round(m * r[k])])) });
    }
    cars = { active: c.id, list: [c] };
    if (old) store.set('cars', cars);
  }
  cars.list.forEach(c => { if (!c.curve) c.curve = curveFromKw(c.kw || 100); delete c.kw; });
  let veh = cars.list.find(c => c.id === cars.active) || cars.list[0];
  const saveCars = () => { cars.active = veh.id; store.set('cars', cars); };
  // température extérieure (°C) : entre froid (−10 °C) et doux (23 °C), conso interpolée
  let tempC = store.get('temp', 15);
  // véhicule confirmé (conso de référence, température, batterie au départ) pour cette session : à refaire à chaque
  // lancement de l'appli et à chaque changement de véhicule ; chkRun = itinéraire en attente de la confirmation
  let vehOkId = null, chkRun = null;

  // ----- Consommation selon la vitesse -----
  // Pour la température réglée : Wh/km(v) = A + B·v², courbe qui passe par la valeur « ville » à 35 km/h et la
  // valeur « autoroute » à 110 km/h (la part aérodynamique croît avec le carré de la vitesse) ; sous 35 km/h,
  // valeur ville. La vitesse de chaque tronçon vient des durées GraphHopper (plafonnées par la vitesse maximale
  // des options) ; sans durée : valeur mixte. Détours hors tracé : comptés à 50 km/h.
  const V_CITY = 35, V_HWY = 110, T_COLD = -10, T_MILD = 23;
  function consModel() {
    // tout le tableau suit la conso de référence calibrée (facteur calF)
    const w = veh.wh, f = Math.max(0, Math.min(1, (tempC - T_COLD) / (T_MILD - T_COLD))), F = calF(), mix = (c, m) => (c + (m - c) * f) * F;
    const city = mix(w.cityC, w.cityM), hwy = mix(w.hwyC, w.hwyM), comb = mix(w.combC, w.combM);
    const B = Math.max(0, (hwy - city) / (V_HWY ** 2 - V_CITY ** 2)), A = city - B * V_CITY ** 2;
    return { city, hwy, comb, at: v => v <= V_CITY ? city : A + B * v * v };
  }
  const vmaxKmh = () => saved.vmax || 0;
  const eSig = () => JSON.stringify([veh.wh, calF(), tempC, vmaxKmh()]);

  // ----- Conso de référence calibrée (comme ABRP) -----
  // Référence = Wh/km à 110 km/h par temps doux (« Highway - Mild Weather » d'EV Database) × facteur appris.
  // veh.cal = { e: Wh prévus avec le tableau brut, r: Wh réellement consommés, km } ; facteur = r / e (0,6 à 1,6).
  // Une mesure = deux repères de batterie pendant le guidage (départ ou saisie manuelle) : retenue à partir de 20 km et
  // 5 % consommés, si le rapport réel / prévu est entre 0,5 et 2. Cumul pondéré par l'énergie, avec un a priori de
  // 20 kWh au facteur courant (pas de saut sur une seule mesure) et un oubli progressif au-delà de 100 kWh.
  const CAL_PRIOR = 20000, CAL_MAX = 100000;
  function calF(c = veh) { return c.cal ? Math.max(.6, Math.min(1.6, c.cal.r / c.cal.e)) : 1; }
  const refWh = () => Math.round(veh.wh.hwyM * calF());
  const eCache = new WeakMap();
  // énergie cumulée (Wh) depuis le début du tracé R, point par point
  function eArr(R) {
    const sig = eSig(), hit = eCache.get(R); if (hit?.sig === sig) return hit.e;
    const m = consModel(), vm = vmaxKmh(), e = new Float64Array(R.n);
    for (let i = 1; i < R.n; i++) {
      const dd = R.cum[i] - R.cum[i - 1], dt = R.tcum[i] - R.tcum[i - 1];
      let wh = m.comb;
      if (dt > 0 && dd > 0) { let v = dd / dt * 3.6; if (vm) v = Math.min(v, vm); wh = m.at(Math.max(5, Math.min(200, v))); }
      e[i] = e[i - 1] + dd / 1000 * wh;
    }
    eCache.set(R, { sig, e });
    return e;
  }
  // énergie (Wh) à la distance d (au-delà de la fin du tracé : valeur mixte)
  function eAt(R, d) {
    const e = eArr(R);
    if (d <= 0) return 0;
    if (d >= R.total) return e[R.n - 1] + (d - R.total) / 1000 * consModel().comb;
    const i = GD.segAt(R, d), L = R.cum[i + 1] - R.cum[i];
    return e[i] + (L > 0 ? (e[i + 1] - e[i]) * (d - R.cum[i]) / L : 0);
  }
  const whToPct = wh => wh / (veh.kwh * 10);
  const pctR = (R, a, b) => b > a ? whToPct(eAt(R, b) - eAt(R, a)) : 0;        // % de batterie de a à b sur le tracé
  const pctOff = m => whToPct(m / 1000 * consModel().at(50));                  // % pour m mètres de détour
  // distance où l'on a dépensé p % depuis a (première batterie vide, portée)
  function dAfter(R, a, p) {
    const e = eArr(R), goal = eAt(R, a) + p * veh.kwh * 10;
    if (goal >= e[R.n - 1]) return R.total + (goal - e[R.n - 1]) / consModel().comb * 1000;
    let lo = 0, hi = R.n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (e[mid] < goal) lo = mid; else hi = mid; }
    const de = e[hi] - e[lo];
    return Math.max(a, R.cum[lo] + (de > 0 ? (goal - e[lo]) / de * (R.cum[hi] - R.cum[lo]) : 0));
  }
  let socStart = store.get('navSoc', 100);                  // batterie au départ (même réglage que pendant le guidage)
  document.body.classList.add('m-' + appMode);

  // ---------- Thème & style de carte ----------
  const mq = matchMedia('(prefers-color-scheme: dark)');
  let themePref = store.get('theme', 'auto');
  let variant = store.get('variant', '');
  const mode = () => themePref === 'auto' ? (mq.matches ? 'night' : 'day') : themePref;
  // « Liberty » : style officiel d'OpenFreeMap, une seule version (claire), quel que soit le thème
  const styleUrl = () => variant === 'liberty' ? 'https://tiles.openfreemap.org/styles/liberty' : `styles/${mode()}${variant}.json`;

  function setSeg(seg, v) { $$('button', seg).forEach(b => b.classList.toggle('on', b.dataset.v === String(v))); }
  function applyTheme(reloadMap = true) {
    document.body.dataset.theme = mode();
    setSeg($('#segTheme'), themePref);
    setSeg($('#segVariant'), variant);
    const url = styleUrl();
    if (reloadMap && map && url !== currentStyle) { currentStyle = url; map.setStyle(url, { diff: false }); }
  }
  mq.addEventListener('change', () => themePref === 'auto' && applyTheme());

  // ---------- Carte ----------
  let currentStyle = styleUrl();
  // la carte naît directement sur l'utilisateur, comme les applis de navigation : position déjà
  // renvoyée par le navigateur, sinon la dernière position connue de l'appli (enregistrée à chaque
  // localisation), sinon la dernière vue. Les tuiles d'une autre zone ne sont jamais demandées.
  const lastMe = store.get('me', null);
  const start = window.__geoPos ? { center: [window.__geoPos.coords.longitude, window.__geoPos.coords.latitude], zoom: 16 }
    : lastMe ? { center: [lastMe.lng, lastMe.lat], zoom: 16 }
    : store.get('view', { center: [-1.47, 49.5], zoom: 9 });
  const map = new maplibregl.Map({
    container: 'map', style: currentStyle, center: start.center, zoom: start.zoom,
    attributionControl: false, pitchWithRotate: false, dragRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.on('moveend', () => { if (!nav) store.set('view', { center: map.getCenter().toArray(), zoom: map.getZoom() }); });   // pas pendant le guidage (caméra déplacée à chaque image)
  // Perte du contexte graphique (WebGL) : sur mobile, le système le reprend quand on quitte
  // le navigateur. MapLibre 4 restaure mal ses données déjà chargées (fond ou icônes qui
  // disparaissent) : à la restauration, on reconstruit entièrement le style. Si le contexte
  // n'est toujours pas revenu 2 s après le retour dans l'appli, on recharge la page
  // (la vue est conservée dans le navigateur).
  // Perdu pendant qu'on utilise l'appli (mémoire graphique reprise par le système, carte vide et figée) : si le contexte
  // n'est pas revenu au bout de 3 s, on recharge aussi la page ; le trajet en cours est gardé et rouvert (reloadKeep).
  let glLost = false;
  const glReload = ms => setTimeout(() => { if (glLost && document.visibilityState === 'visible') { reloadKeep(); location.reload(); } }, ms);
  map.on('webglcontextlost', () => { glLost = true; if (document.visibilityState === 'visible') glReload(3000); });
  map.on('webglcontextrestored', () => {
    glLost = false;
    currentStyle = styleUrl();
    map.setStyle(currentStyle, { diff: false });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') glReload(2000);
  });
  applyTheme(false);

  // ---------- Icônes de bornes ----------
  // Couleur = disponibilité : gris pas de données, vert au moins un point libre, rouge aucun libre.
  // Pictogramme = puissance max : l'éclair est réservé à la charge rapide (≥ 50 kW), les bornes
  // AC sont des points (petit < 22 kW ou puissance inconnue, moyen 22–49 kW).
  const AVAIL_COLORS = night => ({ free: '#45b449', busy: '#e5484d', none: night ? '#7b8485' : '#9aa3a5' });
  // Tailles en px CSS, volontairement discrètes (fin liseré, pas d'anneau épais)
  const TIERS = { 1: { d: 7, bolts: 0 }, 2: { d: 9, bolts: 0 }, 3: { d: 19, bolts: 1 }, 4: { d: 21, bolts: 1 } };
  const DOT = { d: 9, bolts: 0 };           // station rapide affichée en simple point
  const BOLT = new Path2D('M13 2 4 14h7l-1 8 9-12h-7z');   // viewBox 24×24
  // icônes atténuées (une station ou un favori est sélectionné) : on les fond dans le fond de carte affiché
  // (couleur du calque « background » du style en cours : jour / nuit, Standard / Carto) au lieu de les noircir
  function mapBg() {
    let c = null;
    try { c = map.getStyle().layers.find(l => l.type === 'background')?.paint?.['background-color']; } catch (e) {}
    return typeof c === 'string' ? c : mode() === 'night' ? '#296868' : '#d7e7c4';
  }
  function veil(g, n) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-atop';      // seulement sur l'icône : elle reste opaque
    g.globalAlpha = 0.68; g.fillStyle = mapBg(); g.fillRect(0, 0, n, n); g.globalAlpha = 1;
  }
  function chargerIcon({ d, bolts }, bg, ring, dim = false) {
    const s = 2, n = d * s, c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d'), rw = (bolts ? 1.3 : 1) * s;      // liseré fin
    g.fillStyle = ring; g.beginPath(); g.arc(n/2, n/2, n/2, 0, Math.PI*2); g.fill();
    g.fillStyle = bg; g.beginPath(); g.arc(n/2, n/2, n/2 - rw, 0, Math.PI*2); g.fill();
    if (bolts) {
      // éclair sombre et plus grand (≈ 70 % du disque), lisible sur le vert, le rouge et le gris
      const k = (n - 2 * rw) * 0.035;
      g.fillStyle = 'rgba(8, 22, 16, 0.82)';
      g.translate(n/2 - 11.5*k, n/2 - 12*k); g.scale(k, k); g.fill(BOLT);
    }
    if (dim) veil(g, n);   // variante atténuée (station non sélectionnée) : voile couleur du fond de carte, pas de transparence
    return { width: n, height: n, data: g.getImageData(0, 0, n, n).data };
  }

  // ---------- Sélection par secteur selon le zoom ----------
  // La carte est découpée en cases de 56 px à l'écran ; dans chaque case on garde la meilleure
  // station en icône, les 2 suivantes en point, le reste est masqué. En zoomant, les cases
  // rétrécissent sur le terrain et la carte se remplit progressivement.
  //   zoom < 8   (pays, région)      : 1 station rapide par case, en point coloré
  //   zoom 8–11  (département, ville) : 1 icône par case + 2 points (masqués s'ils touchent une icône)
  //   zoom ≥ 12                        : toutes les stations
  // Classement : rapides d'abord, puis dispo live libre > occupée > sans donnée,
  // puis puissance, puis nombre de points.
  const CELL = 56, DOTS = 2, BOLT_ZOOM = 8, Z_ALL = 12;
  const Z_MIN = 4;         // en dessous, même sélection qu'au zoom 4
  const ICON_CLEAR = 14;   // px : un point plus proche que ça d'une icône est masqué
  const isFast = s => s.kw >= 50;
  const score = s => (isFast(s) ? 1e6 : 0) + { free: 3e5, busy: 2e5, none: 0 }[avail(s)] + Math.min(s.kw, 999) * 100 + Math.min(s.stalls, 99);
  function mercator(s) {     // coordonnées monde en pixels au zoom 0 (tuiles de 512 px)
    const y = Math.log(Math.tan(Math.PI / 4 + s.lat * Math.PI / 360));
    return [(s.lon + 180) / 360 * 512, (1 - y / Math.PI) / 2 * 512];
  }
  // Résultat par station, en deux entiers (moins de données à envoyer au moteur de carte) :
  //   iz = premier zoom entier où elle est en icône (99 = jamais avant le zoom 12)
  //   dm = masque des zooms où elle est en point (bit z)
  // Les cases sont emboîtées d'un zoom à l'autre : une station en icône le reste en zoomant.
  // o : réglages (cases plus grandes et icônes dès un zoom plus faible pour les bornes le long d'un trajet planifié)
  function rankByZoom(list, { cell = CELL, dots: DOTS_ = DOTS, boltZoom = BOLT_ZOOM } = {}) {
    // case de grille au zoom le plus fin (11), en entiers : au zoom z, la case est (gx >> (11 - z), gy >> (11 - z))
    const fine = cell / 2 ** (Z_ALL - 1), n = list.length, ranked = new Array(n);
    for (let i = 0; i < n; i++) {
      const s = list[i], xy = s._xy || (s._xy = mercator(s));
      // gx, gy fixes par station : calculés une fois (s._g), seul le score dépend du statut et des filtres
      const g = s._g && s._g.fine === fine ? s._g : (s._g = { fine, gx: Math.floor(xy[0] / fine), gy: Math.floor(xy[1] / fine) });
      ranked[i] = { s, sc: score(s), xy, fast: isFast(s), gx: g.gx, gy: g.gy, iz: 99, dm: 0 };
    }
    ranked.sort((a, b) => b.sc - a.sc);
    // clés entières (cases du zoom courant, < 2^30) : Map rapide ; une seule icône par case,
    // retenue dans « icon » pour tester les points voisins (une icône à moins de « near » d'un point
    // est forcément dans sa case ou une case voisine, la case faisant au moins 4 × near)
    const used = new Map(), icon = new Map(), dots = [];
    for (let z = Z_MIN; z < Z_ALL; z++) {
      const wide = z < boltZoom, sh = Z_ALL - 1 - z, near = ICON_CLEAR / 2 ** z, near2 = near * near;
      used.clear(); icon.clear(); dots.length = 0;
      for (let i = 0; i < n; i++) {          // trié par score : le premier vu dans une case est le meilleur
        const r = ranked[i];
        if (wide && !r.fast) continue;
        const k = (r.gx >> sh) * 65536 + (r.gy >> sh), c = used.get(k) || 0;
        used.set(k, c + 1);
        if (c === 0) {
          if (r.iz > z) r.iz = z;
          if (!wide) icon.set(k, r.xy);
        } else if (!wide && c <= DOTS_) dots.push(r);
      }
      for (const r of dots) {                // pas de point collé contre une icône
        const cx = r.gx >> sh, cy = r.gy >> sh, x = r.xy[0], y = r.xy[1];
        let hit = false;
        for (let dx = -1; dx <= 1 && !hit; dx++) for (let dy = -1; dy <= 1 && !hit; dy++) {
          const p = icon.get((cx + dx) * 65536 + cy + dy);
          if (p) { const ex = p[0] - x, ey = p[1] - y; hit = ex * ex + ey * ey < near2; }
        }
        if (!hit) r.dm |= 1 << z;
      }
    }
    return ranked;
  }

  // Calques : un par zoom entier jusqu'à 11 (filtre sur iz / dm), puis un pour z ≥ 12.
  // pre = 'ch' (normal) ou 'chd' (assombri quand une autre station est sélectionnée)
  const img = (kind, pre) => ['concat', pre + '-', ['get', 'a'], '-', kind];
  const fullImg = pre => img(['to-string', ['get', 't']], pre);                                      // éclair si rapide, point de palier sinon
  const dotImg = pre => ['case', ['>=', ['get', 't'], 3], img('dot', pre), img(['to-string', ['get', 't']], pre)];   // rapide réduite en point
  function layerImage(z, pre, bz = BOLT_ZOOM) {
    const zf = Math.max(z, Z_MIN), icon = ['<=', ['get', 'iz'], zf];
    return z === Z_ALL ? fullImg(pre) : z < bz ? dotImg(pre) : ['case', icon, fullImg(pre), dotImg(pre)];
  }
  const CH_LAYERS = [];
  // taille des bornes : plus petites hors du tracé quand un trajet est planifié (les bornes du tracé restent en grand)
  const CH_SIZE = ['interpolate', ['linear'], ['zoom'], 4, 0.85, 8, 0.95, 13, 1];
  const chSize = () => rtChIds.size ? ['interpolate', ['linear'], ['zoom'], 4, 0.5, 8, 0.58, 13, 0.7] : CH_SIZE;
  let rtChIds = new Set();                 // bornes le long du tracé choisi : retirées du calque normal
  const baseList = () => rtChIds.size ? filtered().filter(s => !rtChIds.has(s.id)) : filtered();
  for (let z = 0; z <= Z_ALL; z++) CH_LAYERS.push('chargers-z' + z);
  // ----- Calcul du calque des bornes en arrière-plan -----
  // Classement par zoom + GeoJSON des ~37 000 stations : ~100 ms de calcul et ~70 ms de copie vers
  // MapLibre sur ordinateur (3 à 5 fois plus sur téléphone), qui bloquaient l'écran à chaque filtre ou
  // mise à jour des disponibilités. Un Web Worker fait le classement et écrit le GeoJSON en texte ;
  // MapLibre le relit depuis une URL blob: dans son propre worker. Le fil principal ne fait qu'envoyer
  // les indices filtrés. Mêmes fonctions que le calcul direct (rankByZoom, mercator : leur source est
  // recopiée dans le worker). Repli sur le calcul direct si le worker ou l'URL blob échoue.
  const chWork = { w: null, ok: true, seq: 0, busy: false, dirty: false, url: null, inited: null };
  function chWorker() {
    if (!chWork.ok) return null;
    if (chWork.w) return chWork.w;
    try {
      const src = `const CELL=${CELL},DOTS=${DOTS},BOLT_ZOOM=${BOLT_ZOOM},Z_ALL=${Z_ALL},Z_MIN=${Z_MIN},ICON_CLEAR=${ICON_CLEAR};
        const isFast = s => s.kw >= 50, A = ['none', 'busy', 'free'], AS = { none: 0, busy: 2e5, free: 3e5 };
        const speedClass = ${speedClass};
        const score = s => (isFast(s) ? 1e6 : 0) + AS[A[s.a]] + Math.min(s.kw, 999) * 100 + Math.min(s.stalls, 99);
        ${mercator}
        ${rankByZoom}
        let S = [];
        onmessage = ({ data: m }) => {
          if (m.init) { const { lon, lat, kw, n } = m.init; S = Array.from(lon, (_, id) => ({ id, lon: lon[id], lat: lat[id], kw: kw[id], stalls: n[id], a: 0 })); return; }
          const { ids, av, seq } = m, list = new Array(ids.length);
          for (let i = 0; i < ids.length; i++) { const s = S[ids[i]]; s.a = av[ids[i]]; list[i] = s; }
          const out = rankByZoom(list).map(({ s, sc, iz, dm }) =>
            '{"type":"Feature","geometry":{"type":"Point","coordinates":[' + s.lon + ',' + s.lat + ']},"properties":{"id":' + s.id +
            ',"t":' + speedClass(s.kw) + ',"a":"' + A[s.a] + '","sc":' + sc + ',"iz":' + iz + ',"dm":' + dm + '}}');
          postMessage({ seq, json: '{"type":"FeatureCollection","features":[' + out.join(',') + ']}' });
        };`;
      chWork.w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      chWork.w.onmessage = ({ data }) => {
        chWork.busy = false;
        if (data.seq === chWork.seq && chWork.ok) {
          const old = chWork.url;
          chWork.url = URL.createObjectURL(new Blob([data.json], { type: 'application/json' }));
          map.getSource('chargers')?.setData(chWork.url);
          if (old) setTimeout(() => URL.revokeObjectURL(old), 10000);   // l'ancienne a déjà été lue
        }
        if (chWork.dirty) updateChargers();
      };
      chWork.w.onerror = () => { chWork.ok = false; chWork.w = null; chWork.busy = false; updateChargers(); };
    } catch { chWork.ok = false; chWork.w = null; }
    return chWork.w;
  }
  // URL blob: refusée par le moteur de carte (navigateur ancien) : retour définitif au calcul direct
  map.on('error', e => { if (e.sourceId === 'chargers' && chWork.url && chWork.ok) { chWork.ok = false; updateChargers(); } });
  // à appeler à chaque changement de filtres, de statut ou de bornes du trajet ; regroupe les appels rapprochés
  function updateChargers() {
    const src = map.getSource('chargers');
    if (!src) return;
    // worker seulement pour le format courant (identifiant = position dans la liste) et une grosse base
    const w = stations.length > 2000 && stations[0].id === 0 && chWorker();
    if (!w) { chWork.dirty = false; return src.setData(toGeoJSON(baseList())); }
    if (chWork.busy) { chWork.dirty = true; return; }
    chWork.dirty = false; chWork.busy = true;
    if (chWork.inited !== stations) {        // stations (re)chargées : on les envoie une fois
      chWork.inited = stations;
      const n = stations.length, lon = new Float64Array(n), lat = new Float64Array(n), kw = new Float32Array(n), st = new Int32Array(n);
      stations.forEach((s, i) => { lon[i] = s.lon; lat[i] = s.lat; kw[i] = s.kw; st[i] = s.stalls; });
      w.postMessage({ init: { lon, lat, kw, n: st } }, [lon.buffer, lat.buffer, kw.buffer, st.buffer]);
    }
    const list = baseList(), ids = new Int32Array(list.length), av = new Uint8Array(stations.length);
    list.forEach((s, i) => { ids[i] = s.id; const a = avail(s); av[s.id] = a === 'free' ? 2 : a === 'busy' ? 1 : 0; });
    w.postMessage({ ids, av, seq: ++chWork.seq }, [ids.buffer, av.buffer]);
  }
  function addChargerLayers() {
    const night = mode() === 'night';
    const ring = night ? '#1d1f1f' : '#ffffff';
    for (const [a, bg] of Object.entries(AVAIL_COLORS(night)))
      for (const [t, spec] of [...Object.entries(TIERS), ['dot', DOT]])
        for (const dim of [false, true]) {
          const id = `${dim ? 'chd' : 'ch'}-${a}-${t}`;     // chd- : variante assombrie
          if (map.hasImage(id)) map.removeImage(id);
          map.addImage(id, chargerIcon(spec, bg, ring, dim), { pixelRatio: 2 });
        }
    // dernier calque calculé si on en a un (changement de thème), sinon vide puis calcul en arrière-plan
    if (!map.getSource('chargers')) { map.addSource('chargers', { type: 'geojson', data: chWork.ok && chWork.url || { type: 'FeatureCollection', features: [] } }); updateChargers(); }
    for (let z = 0; z <= Z_ALL; z++) {
      const id = 'chargers-z' + z;
      if (map.getLayer(id)) continue;
      const zf = Math.max(z, Z_MIN), last = z === Z_ALL, icon = ['<=', ['get', 'iz'], zf];
      const dot = ['==', ['%', ['floor', ['/', ['get', 'dm'], 2 ** zf]], 2], 1];
      map.addLayer({
        id, type: 'symbol', source: 'chargers', minzoom: z, ...(last ? {} : { maxzoom: z + 1, filter: ['any', icon, dot] }),
        layout: {
          'icon-image': layerImage(z, selected || selBm ? 'chd' : 'ch'),
          'icon-size': chSize(),
          'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'symbol-sort-key': ['get', 'sc'],      // la mieux classée dessinée au-dessus
        },
      });
    }
  }
  map.on('style.load', addChargerLayers);
  // trajet planifié : bornes le long du tracé choisi, par-dessus les autres bornes qui s'assombrissent (comme ABRP).
  // Même hiérarchie que la carte (une icône par case, quelques points, le reste masqué) mais cases plus grandes
  // pour laisser voir le tracé, et icônes dès le zoom 6 (vue d'un long trajet)
  const RT_CH = { cell: 80, dots: 3, boltZoom: 6 };
  const RT_CH_LAYERS = CH_LAYERS.map(id => 'rt-' + id);
  function addRouteChargerLayer() {
    if (!map.getSource('rt-ch')) map.addSource('rt-ch', { type: 'geojson', data: rtChData });
    const pre = selected || selBm ? 'chd' : 'ch';
    for (let z = 0; z <= Z_ALL; z++) {
      const id = RT_CH_LAYERS[z]; if (map.getLayer(id)) continue;
      const zf = Math.max(z, Z_MIN), last = z === Z_ALL, icon = ['<=', ['get', 'iz'], zf];
      const dot = ['==', ['%', ['floor', ['/', ['get', 'dm'], 2 ** zf]], 2], 1];
      map.addLayer({ id, type: 'symbol', source: 'rt-ch', minzoom: z, ...(last ? {} : { maxzoom: z + 1, filter: ['any', icon, dot] }),
        layout: { 'icon-image': layerImage(z, pre, RT_CH.boltZoom), 'icon-size': ['interpolate', ['linear'], ['zoom'], 4, 0.85, 8, 0.95, 13, 1],
          'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'sc'] } });
    }
  }
  let rtChData = { type: 'FeatureCollection', features: [] };
  map.on('style.load', addRouteChargerLayer);
  for (const id of [...CH_LAYERS, ...RT_CH_LAYERS]) {
    map.on('click', id, e => {
      e.preventDefault();             // pas de désélection par le clic « carte vide » ci-dessous
      const st = byId.get(e.features[0].properties.id);
      if (st) selectStation(st);
    });
    map.on('mouseenter', id, () => map.getCanvas().style.cursor = 'pointer');
    map.on('mouseleave', id, () => map.getCanvas().style.cursor = '');
  }

  // ---------- Bornes (Base nationale IRVE) ----------
  // Fichiers construits toutes les 10 min par .github/workflows/irve.yml sur la branche `data`.
  // ?data=<url/> permet de pointer ailleurs (ex. ?data=out/ en local).
  // Seules sources acceptées : le même site (ex. ?data=out/) ou les branches du dépôt alexkiddos/LaWatture sur GitHub.
  // Une autre URL est ignorée : un lien piégé ne doit pas pouvoir injecter ses propres données.
  const DATA_DEF = 'https://raw.githubusercontent.com/alexkiddos/LaWatture/data/';
  const DATA = (q => {
    if (!q) return DATA_DEF;
    try {
      const u = new URL(q, location.href);
      if (u.origin === location.origin || (u.origin === 'https://raw.githubusercontent.com' && u.pathname.toLowerCase().startsWith('/alexkiddos/lawatture/'))) return q;
    } catch {}
    console.warn('?data= ignoré (source non autorisée)');
    return DATA_DEF;
  })(new URLSearchParams(location.search).get('data'));
  const toNum = v => (Number.isFinite(+v) ? +v : 0);
  const safeId = v => (typeof v === 'number' ? v : String(v).replace(/[^\w.:-]/g, '_'));
  const STATUS_EVERY = 2 * 60 * 1000;
  let stations = [], byId = new Map(), status = {}, statusAt = null, version = null, reloaded = false;
  let details = null, lastStatusT = null;
  // Détails (nom du lieu, adresse, prises…) découpés en tuiles de 0,5° (≈ 50 km) : details/<x>_<y>.json,
  // x = floor(lon × 2), y = floor(lat × 2), même calcul que outils/irve_build.py. Seules les tuiles des bornes
  // affichées sont téléchargées. Repli sur details.json entier si les tuiles manquent (données pas encore reconstruites).
  const detTileKey = o => `${Math.floor(o.lon * 2)}_${Math.floor(o.lat * 2)}`;
  let detTiles = new Map();          // clé -> { p: promesse, ok: chargée, err: date de l'échec }
  const filters = Object.assign({ speed: 0, minStalls: 0, nets: [], netMode: 'only', sort: 'distance' }, store.get('filters', {}));

  // ---------- Réseaux regroupés ----------
  // La base IRVE nomme souvent un même réseau de plusieurs façons : « 50five-S Agen, … » (un nom par site),
  // « Electra A7 », « TotalEnergies Marketing »… Une variante est rattachée au réseau dont le nom est le début
  // du sien (suivi d'une espace, d'un tiret, d'une virgule ou d'une parenthèse) : 704 noms → ~490 réseaux.
  // Pas de regroupement pour IZIVIA (IZIVIA FAST est un réseau à part) ni sous des mots génériques.
  // Les filtres portent sur ces réseaux regroupés (filters.nets = noms de réseau de base).
  const NO_GROUP = new Set(['izivia', 'hotel', 'parking', 'camping', 'garage', 'mairie', 'commune', 'ville', 'groupe', 'borne', 'station']);
  const nfold = t => [...String(t)].map(c => { const f = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return f.length === 1 ? f : c.toLowerCase(); }).join('');
  let netGroup = new Map(), netMembers = new Map(), netTotal = new Map(), netSorted = [];
  const grp = n => netGroup.get(n) || n;
  function buildNetGroups() {
    const names = new Set(); for (const s of stations) for (const n of s.nets) names.add(n);
    const key = n => nfold(n).replace(/\s+/g, ' ').trim();
    const byKey = new Map(); for (const n of [...names].sort()) if (!byKey.has(key(n))) byKey.set(key(n), n);
    const bases = [...byKey.keys()].filter(k => k.length >= 3 && !NO_GROUP.has(k) && !k.startsWith('izivia')).sort((a, b) => a.length - b.length);
    netGroup = new Map(); netMembers = new Map();
    for (const n of names) {
      const k = key(n);
      const b = k.startsWith('izivia') ? null : bases.find(b => b !== k && k.startsWith(b) && ' -,('.includes(k[b.length]));
      const g = b ? byKey.get(b) : byKey.get(k);        // même nom à la casse / aux accents près : un seul réseau
      netGroup.set(n, g);
      if (!netMembers.has(g)) netMembers.set(g, []);
      netMembers.get(g).push(n);
    }
    for (const m of netMembers.values()) m.sort((a, b) => a.localeCompare(b, 'fr'));
    netTotal = new Map();
    for (const s of stations) for (const g of new Set(s.nets.map(grp))) netTotal.set(g, (netTotal.get(g) || 0) + 1);
    netSorted = [...netMembers.keys()].sort((a, b) => nfold(a).localeCompare(nfold(b), 'fr'));
    // filtres enregistrés avec les anciens noms exacts : ramenés au réseau regroupé
    const migrated = [...new Set(filters.nets.map(grp))];
    if (migrated.join('|') !== filters.nets.join('|')) { filters.nets = migrated; store.set('filters', filters); }
  }
  // station retenue par le filtre réseaux (« Uniquement » ces réseaux, ou « Exclure »)
  function netOk(s) {
    if (!filters.nets.length) return true;
    const hit = s.nets.some(n => filters.nets.includes(grp(n)));
    return filters.netMode === 'exclude' ? !hit : hit;
  }
  let me = null;
  // liste des bornes : null = autour de la carte ; { route: true } = sur le trajet planifié ; { near: lieu } = autour d'une étape
  let chMode = null;

  // fresh : contourne le cache du service worker (qui sert sinon stations/details tout de suite, puis les rafraîchit)
  async function getJSON(name, fresh = false) {
    const r = await fetch(`${DATA}${name}?t=${Math.floor(Date.now() / STATUS_EVERY)}${fresh ? '&fresh=1' : ''}`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(name + ' ' + r.status);
    return r.json();
  }
  async function loadStations(fresh = false) {
    $('#cards').innerHTML = '<div class="empty">Chargement des bornes…</div>';
    try {
      const pending = getJSON('stations.json', fresh);
      await mapReady;
      const j = await pending;
      version = j.v; details = null; detTiles = new Map(); lastStatusT = null;
      // format compact : la position dans la liste sert d'identifiant, réseaux en indices,
      // nom du lieu et adresse dans details.json (chargé à l'ouverture de la liste)
      // nets : réseaux présents (plusieurs si des stations voisines ont été fusionnées)
      stations = j.f === 2
        ? j.rows.map(([lon, lat, kw, n, nets], id) => {
            nets = nets.map(k => j.nets[k]);
            nets = nets.map(String);
            return { id, lon: toNum(lon), lat: toNum(lat), kw: toNum(kw), stalls: toNum(n), nets, net: nets.join(' · '), site: '', addr: '' };
          })
        : j.rows.map(([id, lon, lat, kw, n, nets, site, addr]) => {
            nets = (Array.isArray(nets) ? nets : [nets]).map(String);
            return { id: safeId(id), lon: toNum(lon), lat: toNum(lat), kw: toNum(kw), stalls: toNum(n), nets, net: nets.join(' · '), site: String(site || ''), addr: String(addr || ''), _d: true };
          });
      if (j.f !== 2) details = Promise.resolve();
      byId = new Map(stations.map(s => [s.id, s]));
      buildNetGroups();
      // liste déjà ouverte (raccourci « Bornes autour de moi », réseau lent) : refresh() la redessine après le
      // statut, et renderCards() demande alors les tuiles de détails des bornes affichées
    } catch (err) {
      $('#cards').innerHTML = '<div class="empty">Impossible de charger la base IRVE. Réessayez dans un instant.</div>';
      toast('Bornes indisponibles');
      return;
    }
    await loadStatus();
  }
  // poll : relève périodique. On lit d'abord meta.json (≈ 400 octets) : status.json (≈ 400 Ko) n'est retéléchargé
  // que s'il a été republié (toutes les 10 min) ou si les stations ont changé de version.
  async function loadStatus(poll = false) {
    if (poll && lastStatusT) {
      try {
        const m = await getJSON('meta.json');
        if (m.dyn_at === lastStatusT && (!m.version || m.version === version)) return;
      } catch { /* meta.json indisponible : on lit status.json comme avant */ }
    }
    try {
      const j = await getJSON('status.json');
      // stations reconstruites entre-temps : on recharge la liste une fois
      if (j.v !== version && !reloaded) { reloaded = true; return loadStations(true); }   // stations en cache périmées
      // le statut n'est republié que toutes les 10 min : inutile de tout recalculer avant
      if (j.t === lastStatusT) return;
      lastStatusT = j.t; statusAt = new Date(j.t);
      if (j.f === 2) {       // [indice, libres, renseignés, âge en minutes] -> [libres, renseignés, minute du statut]
        const t0 = Math.floor(statusAt / 60000);
        status = {}; for (const [k, a, b, age] of j.s) status[k] = [toNum(a), toNum(b), t0 - toNum(age)];
      } else { status = {}; for (const [k, x] of Object.entries(j.s || {})) if (Array.isArray(x)) status[safeId(k)] = x.map(num); }
    } catch { /* on garde le dernier statut connu */ }
    refresh();
  }
  // nom du lieu et adresse : chargés une seule fois, à la première ouverture de la liste
  // applique une ligne de détails ([site, addr, plugs, h24, cb] selon cols) à la station k
  function applyDetails(cols, k, r) {
    const s = stations[k]; if (!s) return;
    const c = n => cols.indexOf(n), iS = c('site'), iA = c('addr'), iP = c('plugs'), iH = c('h24'), iC = c('cb');
    s.site = String(r[iS] || ''); s.addr = String(r[iA] || '');
    if (iP >= 0 && Array.isArray(r[iP])) s.plugs = r[iP]; if (iH >= 0) s.h24 = !!r[iH]; if (iC >= 0) s.cb = !!r[iC];
    s._d = true;
  }
  // repli : tout details.json d'un coup (ancien fonctionnement)
  function loadAllDetails() {
    if (!details) details = getJSON('details.json').then(j => j.v === version ? j : getJSON('details.json', true)).then(j => {
      if (j.v !== version) return;
      const cols = j.cols || ['site', 'addr'];
      j.rows.forEach((r, k) => applyDetails(cols, k, r));
      if (current === 'chargers') renderCards();
    }).catch(() => { details = null; });
    return details;
  }
  async function loadTile(key) {
    let j = await getJSON(`details/${key}.json`);
    if (j.v !== version) j = await getJSON(`details/${key}.json`, true);
    if (j.v !== version) return;                    // stations et détails pas de la même génération : on attend la suivante
    const cols = j.cols, iI = cols.indexOf('i'), rest = cols.filter((_, n) => n !== iI);
    for (const r of j.rows) applyDetails(rest, r[iI], r.filter((_, n) => n !== iI));
  }
  // Charge les détails des stations de `list` (objets avec lon/lat). Renvoie une promesse si au moins une
  // tuile n'était pas encore chargée (null sinon : rien de neuf à attendre, pas de rendu en boucle).
  function loadDetails(list = []) {
    if (!stations.length) return null;
    if (details) return null;                       // fichier entier déjà chargé (repli ou ancien format)
    const keys = [...new Set(list.filter(Boolean).map(detTileKey))], wait = [];
    for (const key of keys) {
      let t = detTiles.get(key);
      if (t?.err && Date.now() - t.err > 60e3) t = null;       // nouvel essai une minute après un échec
      if (!t) {
        t = { ok: false, err: 0 };
        t.p = loadTile(key).then(() => { t.ok = true; }, e => {
          t.err = Date.now();
          if (/ 404$/.test(e.message)) loadAllDetails();     // tuiles pas encore publiées : fichier entier
        });
        detTiles.set(key, t);
      }
      if (!t.ok && !t.err) wait.push(t.p);
    }
    return wait.length ? Promise.all(wait).then(() => details) : null;
  }
  // demande les détails manquants des stations affichées, puis redessine une fois
  function needDetails(list, redraw) {
    const p = loadDetails(list.filter(s => !s._d));
    if (p) p.then(redraw);
  }
  setInterval(() => { if (document.visibilityState === 'visible' && stations.length) loadStatus(true); }, STATUS_EVERY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && statusAt && Date.now() - statusAt > STATUS_EVERY) loadStatus(true);
  });

  // gris « none » : pas de statut ; vert « free » : au moins un point libre ; rouge « busy » : aucun libre
  // « Affichage en conduite » (Options du trajet) : limite de vitesse, vitesse GPS, disponibilité des bornes, prix des péages
  const drv = Object.assign({ lim: true, gps: true, avail: true, tolls: true }, store.get('drv', {}));
  const drvApply = () => { document.body.classList.toggle('no-lim', !drv.lim); document.body.classList.toggle('no-gps', !drv.gps);
    $$('#drvOpts [data-d]').forEach(b => { b.classList.toggle('on', drv[b.dataset.d]); b.setAttribute('aria-checked', drv[b.dataset.d]); }); };
  function avail(s) { if (!drv.avail) return 'none'; const x = status[s.id]; return !x || !x[1] ? 'none' : x[0] > 0 ? 'free' : 'busy'; }
  function ago(min) {
    const m = Math.max(0, Math.round(Date.now() / 60000 - min));
    return m < 1 ? 'à l\'instant' : m < 60 ? `il y a ${m} min` : m < 48 * 60 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`;
  }
  function speedClass(kw) { return kw >= 150 ? 4 : kw >= 50 ? 3 : kw >= 22 ? 2 : 1; }
  function dist(s) {
    const o = chMode?.near || me || map.getCenter(); const R = 6371, rad = Math.PI / 180;
    const dLat = (s.lat - o.lat) * rad, dLon = (s.lon - (o.lng ?? o.lon)) * rad;
    const a = Math.sin(dLat/2)**2 + Math.cos(o.lat*rad) * Math.cos(s.lat*rad) * Math.sin(dLon/2)**2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function filtered() {
    return stations.filter(s =>
      (!filters.speed || (filters.speed === 1 ? speedClass(s.kw) === 1 : speedClass(s.kw) >= filters.speed)) &&
      (!filters.minStalls || s.stalls >= filters.minStalls) &&
      (!filters.free || avail(s) === 'free') &&
      netOk(s));
  }
  function toGeoJSON(list, o) {
    return { type: 'FeatureCollection', features: rankByZoom(list, o).map(({ s, sc, iz, dm }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      properties: { id: s.id, t: speedClass(s.kw), a: avail(s), sc, iz, dm } })) };
  }
  // stations de la zone affichée (+ marge) : la base couvre toute la France
  function inView() {
    const b = map.getBounds(), dx = (b.getEast() - b.getWest()) * 0.25, dy = (b.getNorth() - b.getSouth()) * 0.25;
    const w = b.getWest() - dx, e = b.getEast() + dx, s = b.getSouth() - dy, n = b.getNorth() + dy;
    return x => x.lon >= w && x.lon <= e && x.lat >= s && x.lat <= n;
  }
  const boltsHtml = n => '<span class="bolts">' + '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>'.repeat(n) + '</span>';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  // « ● 1/2 » (libres / total) en vert ou rouge, ou « ● 2 pts » gris quand on n'a pas de statut
  function availHtml(s) {
    const a = avail(s), x = status[s.id];
    if (a === 'none') return `<span class="stalls" title="Disponibilité inconnue">${s.stalls ? `${s.stalls} pt${s.stalls > 1 ? 's' : ''}` : '—'}</span>`;
    const tot = Math.max(s.stalls, x[1]);
    // statut de plus de 24 h : affiché atténué, ce n'est plus du temps réel
    const stale = Date.now() / 60000 - x[2] > 24 * 60 ? ' stale' : '';
    return `<span class="stalls ${a}${stale}" title="${x[0]} libre(s) sur ${x[1]} point(s) renseigné(s)">${x[0]}/${tot}</span><span class="age${stale}">${ago(x[2])}</span>`;
  }

  // même pictogramme que la carte : un éclair pour la charge rapide, une prise pour l'AC
  function powerHtml(s) {
    const icon = isFast(s) ? '<svg viewBox="0 0 24 24" class="bolt"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>'
      : '<svg viewBox="0 0 24 24" class="plug"><path d="M9 3v4M15 3v4M6 7h12v4a6 6 0 0 1-12 0zM12 17v4"/></svg>';
    return `<span class="pw">${icon}${s.kw ? s.kw + ' kW' : 'Puissance n. c.'}</span>`;
  }
  function renderCards(focusId) {
    $('#chTitle').textContent = chMode?.replace ? 'Remplacer la recharge' : chMode?.route ? 'Bornes sur le trajet' : chMode?.near ? `Près de ${chMode.near.name}` : 'Trouver des bornes';
    $('#chipSort').firstChild.textContent = 'Tri : ' + { distance: chMode?.route ? 'sur le trajet' : 'distance', power: 'puissance', stalls: 'points' }[filters.sort] + ' ';
    if (chMode?.route) {
      // pendant le recalcul des variantes (borne ajoutée, étape modifiée) : pas de repli sur la liste autour de moi
      if (nav) return renderNavRouteCards();
      if (rt?.plan?.vars?.length) return renderRouteCards();
      $('#cards').innerHTML = '<div class="empty"><span class="rt-need busy" style="margin:0">Recalcul du trajet…</span></div>';
      return;
    }
    const vis = inView();
    let list = filtered().filter(s => vis(s) || s.id === focusId).map(s => ({ ...s, d: dist(s) }));
    const sorts = { distance: (a, b) => a.d - b.d, power: (a, b) => b.kw - a.kw || a.d - b.d, stalls: (a, b) => b.stalls - a.stalls || a.d - b.d };
    list.sort(sorts[filters.sort]);
    if (focusId) { const i = list.findIndex(s => s.id === focusId); if (i > 0) list.unshift(list.splice(i, 1)[0]); }
    list = list.slice(0, 80);
    needDetails(list, () => { if (current === 'chargers' && !chMode?.route) renderCards(focusId); });
    $('#cards').innerHTML = list.length ? list.map(s => `
      <article class="ccard">
        <div class="net" title="${esc(s.net)}">${esc(s.net)}</div>
        <div class="go"><button class="sq-btn" data-go="${s.id}" aria-label="Voir sur la carte"><svg class="i"><use href="#i-nav"/></svg></button><small>${s.d.toLocaleString('fr-FR', { maximumFractionDigits: s.d < 10 ? 1 : 0 })} km${me ? '' : '<i>du centre</i>'}</small></div>
        ${s.site ? `<div class="site">${esc(s.site)}</div>` : ''}
        <div class="addr">${esc(s.addr || '—')}</div>
        <div class="meta">${powerHtml(s)}${availHtml(s)}</div>
      </article>`).join('') : `<div class="empty">${stations.length ? 'Aucune borne ne correspond aux filtres dans cette zone.' : 'Aucune borne chargée.'}</div>`;
  }
  $('#cards').addEventListener('click', e => {
    const add = e.target.closest('[data-add]');
    if (add) { const s = byId.get(+add.dataset.add); if (s) addChargerStop(s); return; }
    const b = e.target.closest('[data-go]'); if (!b) return;
    const s = stations.find(x => String(x.id) === b.dataset.go);
    selectStation(s, { zoom: 15 });
  });

  function renderFilters() {
    setSeg($('#segSpeed'), filters.speed);
    setSeg($('#segMinStalls'), filters.minStalls);
    $('#speedLbl').textContent = ['Toutes puissances', 'Lentes uniquement (AC, moins de 22 kW)', '22 kW et plus', '50 kW et plus', '150 kW et plus'][filters.speed];
    renderNets();
    $('#chipSpeed').classList.toggle('on', !!filters.speed);
    $('#chipStalls').classList.toggle('on', !!filters.minStalls);
    $('#chipNets').classList.toggle('on', filters.nets.length > 0);
    $('#chipFree').classList.toggle('on', !!filters.free);
    $('#chipNets').firstChild.textContent = filters.nets.length ? (filters.netMode === 'exclude' ? `Réseaux exclus (${filters.nets.length}) ` : `Réseaux (${filters.nets.length}) `) : 'Réseaux ';
    $('#chipSort').firstChild.textContent = 'Tri : ' + { distance: chMode?.route ? 'sur le trajet' : 'distance', power: 'puissance', stalls: 'points' }[filters.sort] + ' ';
    $('#prefNets').textContent = filters.nets.length ? (filters.netMode === 'exclude' ? 'Exclus : ' : '') + filters.nets.join(', ') : 'Aucun réseau préféré.';
    $('#btnClear').disabled = !(filters.speed || filters.minStalls || filters.nets.length);
  }
  // Icônes éclair dans le segmenté de puissance
  [1, 2, 3].forEach(n => { const el = $('.b' + n); el.innerHTML = boltsHtml(n); el.querySelector('.bolts').style.color = 'currentColor'; });

  function refresh() {
    store.set('filters', filters);
    if (rt?.plan?.vars?.length && isEV() && !nav) { renderPlan({ scroll: false }); }
    if (rt?.plan) updateRouteChargers();
    else updateChargers();
    if (current === 'chargers') renderCards();
    if (selected) renderStation();
    if (!sheets.filter.classList.contains('hidden')) renderFilters();
    const n = Object.keys(status).length;
    $('#irveAge').textContent = statusAt ? `Disponibilité : ${n.toLocaleString('fr-FR')} stations, mise à jour ${ago(statusAt / 60000)}` : '';
  }
  $('#chipFree').addEventListener('click', () => { filters.free = !filters.free; refresh(); });
  $('#segSpeed').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { filters.speed = +b.dataset.v; refresh(); } });
  $('#segMinStalls').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { filters.minStalls = +b.dataset.v; refresh(); } });
  $('#btnClear').addEventListener('click', () => { Object.assign(filters, { speed: 0, minStalls: 0, nets: [] }); refresh(); });

  // ---------- Filtres : section Réseaux ----------
  // mode Uniquement / Exclure, sélection épinglée, recherche (toute la France), « Mes réseaux » enregistrés,
  // réseaux de la zone affichée (comptés avec les autres filtres), liste complète A→Z (#sheetNets)
  const STAR = '<svg class="i" viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" fill="currentColor" stroke="none"/></svg>';
  const XS = '<svg class="i x" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const CB = '<span class="cb"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>';
  let presets = store.get('netPresets', []);
  const isOn = g => filters.nets.includes(g);
  function toggleNet(g) { filters.nets = isOn(g) ? filters.nets.filter(x => x !== g) : [...filters.nets, g]; refresh(); }
  // stations passant les autres filtres (puissance, points de charge), sans le filtre réseaux
  const passOthers = s => (!filters.speed || (filters.speed === 1 ? speedClass(s.kw) === 1 : speedClass(s.kw) >= filters.speed)) && (!filters.minStalls || s.stalls >= filters.minStalls);
  function zoneCounts() {
    const vis = inView(), cnt = new Map();
    for (const s of stations) if (vis(s) && passOthers(s)) for (const g of new Set(s.nets.map(grp))) cnt.set(g, (cnt.get(g) || 0) + 1);
    return cnt;
  }
  // texte avec les lettres trouvées surlignées (nfold garde un caractère par caractère : positions identiques)
  // hl() : définie plus bas (recherche d'adresses) ; une seconde déclaration ici était écrasée et jamais utilisée
  const variantsTxt = g => { const o = (netMembers.get(g) || []).filter(n => n !== g); return o.length ? o.length === 1 ? '+ ' + o[0] : `+ ${o.length} variantes` : ''; };
  function netRow(g, q, here) {
    const ex = filters.netMode === 'exclude', on = isOn(g);
    let sub = variantsTxt(g);
    if (q && !nfold(g).includes(q)) { const v = (netMembers.get(g) || []).find(n => nfold(n).includes(q)); if (v) sub = hl(v, q); } else sub = esc(sub);
    return `<button class="n-row${on ? ex ? ' ex' : ' on' : ''}" data-net="${esc(g)}">${CB}<span class="nm">${hl(g, q)}${sub ? `<span class="sub">${sub}</span>` : ''}</span>`
      + `<span class="cnt">${here != null ? `<b>${here} ici</b><br>` : ''}${(netTotal.get(g) || 0).toLocaleString('fr-FR')} en France</span></button>`;
  }
  function renderNets() {
    const ex = filters.netMode === 'exclude';
    setSeg($('#segNetMode'), filters.netMode);
    $('#netNote').classList.toggle('hidden', !(ex && filters.nets.length));
    // sélection épinglée
    $('#netSelBox').hidden = !filters.nets.length;
    $('#netSelT').textContent = ex ? 'Exclus' : 'Sélectionnés';
    $('#netSelN').textContent = filters.nets.length || '';
    $('#netSel').innerHTML = filters.nets.map(g => `<button class="chip ${ex ? 'ex' : 'on'}" data-net="${esc(g)}"><span class="nm">${esc(g)}</span>${XS}</button>`).join('');
    const q = nfold($('#netQ').value.trim());
    $('#netQClear').hidden = !q;
    $('#netResults').hidden = !q; $('#netBrowse').hidden = !!q;
    if (!stations.length) { $('#netChips').innerHTML = '<div class="muted-box" style="width:100%">Chargement des bornes…</div>'; return; }
    const cnt = zoneCounts();
    if (q) {
      const hits = netSorted.filter(g => nfold(g).includes(q) || (netMembers.get(g) || []).some(n => nfold(n).includes(q)))
        .sort((a, b) => (nfold(b).startsWith(q) - nfold(a).startsWith(q)) || ((cnt.get(b) || 0) - (cnt.get(a) || 0)) || ((netTotal.get(b) || 0) - (netTotal.get(a) || 0)))
        .slice(0, 40);
      $('#netResults').innerHTML = hits.length ? hits.map(g => netRow(g, q, cnt.get(g) || 0)).join('') : '<div class="muted-box">Aucun réseau ne correspond.</div>';
      return;
    }
    // Mes réseaux : une puce par sélection enregistrée (allumée si c'est la sélection en cours)
    const same = p => p.mode === filters.netMode && p.nets.length === filters.nets.length && p.nets.every(isOn);
    $('#netPresetBox').hidden = !presets.length && !filters.nets.length;
    $('#netPresets').innerHTML = presets.map((p, i) => `<button class="chip preset${same(p) ? ' on' : ''}" data-preset="${i}" title="Appui long : modifier">${STAR}${esc(p.name)} <span class="c">${p.nets.length}</span></button>`).join('')
      + (filters.nets.length && !presets.some(same) ? `<button class="chip add" id="btnPresetAdd"><svg class="i x" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Enregistrer</button>` : '');
    // réseaux de la zone affichée (hors sélection, déjà épinglée)
    const zone = [...cnt.keys()].filter(g => !isOn(g)).sort((a, b) => cnt.get(b) - cnt.get(a) || a.localeCompare(b, 'fr'));
    $('#netZoneN').textContent = cnt.size ? `${cnt.size} réseau${cnt.size > 1 ? 'x' : ''}` : '';
    $('#netChips').innerHTML = zone.length ? zone.map(g => `<button class="chip" data-net="${esc(g)}"><span class="nm">${esc(g)}</span><span class="c">${cnt.get(g)}</span></button>`).join('')
      : `<div class="muted-box" style="width:100%">${cnt.size ? 'Tous les réseaux de la zone sont sélectionnés.' : 'Aucune borne dans la zone affichée avec ces filtres.'}</div>`;
    $('#btnAllNets span').textContent = `Tous les réseaux (${netSorted.length})`;
  }
  $('#segNetMode').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { filters.netMode = b.dataset.v; refresh(); } });
  $('#sheetFilter').addEventListener('click', e => {
    const b = e.target.closest('[data-net]'); if (b) { toggleNet(b.dataset.net); return; }
  });
  $('#netQ').addEventListener('input', () => renderNets());
  $('#netQClear').addEventListener('click', () => { $('#netQ').value = ''; renderNets(); $('#netQ').focus(); });

  // Mes réseaux : appui = appliquer (ou retirer si déjà appliquée) ; appui long / clic droit = modifier
  let pressT = null, pressed = false;
  const netPresetsEl = $('#netPresets');
  netPresetsEl.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-preset]'); if (!b) return; pressed = false;
    pressT = setTimeout(() => { pressed = true; openPreset(+b.dataset.preset); }, 550);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => netPresetsEl.addEventListener(t, () => clearTimeout(pressT)));
  netPresetsEl.addEventListener('contextmenu', e => { const b = e.target.closest('[data-preset]'); if (b) { e.preventDefault(); clearTimeout(pressT); pressed = true; openPreset(+b.dataset.preset); } });
  netPresetsEl.addEventListener('click', e => {
    if (e.target.closest('#btnPresetAdd')) return openPreset(null);
    const b = e.target.closest('[data-preset]'); if (!b || pressed) return;
    const p = presets[+b.dataset.preset];
    const on = b.classList.contains('on');
    filters.nets = on ? [] : p.nets.slice(); filters.netMode = on ? filters.netMode : p.mode; refresh();
  });
  let presetIdx = null;
  const presetDesc = (nets, mode) => (mode === 'exclude' ? 'Exclure : ' : 'Uniquement : ') + nets.join(', ');
  function openPreset(i) {
    presetIdx = i; const p = i == null ? null : presets[i];
    $('#presetName').value = p ? p.name : '';
    $('#presetSum').textContent = p ? presetDesc(p.nets, p.mode) : presetDesc(filters.nets, filters.netMode);
    $('#presetEdit').hidden = !p;
    $('#btnPresetUpd').hidden = !p || !filters.nets.length;
    $('#sheetNetPreset').classList.remove('hidden'); $('#netScrim').classList.add('on');
    setTimeout(() => $('#presetName').focus(), 250);
  }
  function closePreset() { $('#sheetNetPreset').classList.add('hidden'); $('#netScrim').classList.remove('on'); $('#presetName').blur(); }
  const savePresets = () => { store.set('netPresets', presets); renderNets(); };
  $('#btnPresetX').addEventListener('click', closePreset);
  $('#netScrim').addEventListener('click', closePreset);
  $('#btnPresetOk').addEventListener('click', () => {
    const name = $('#presetName').value.trim() || `Sélection ${presets.length + 1}`;
    if (presetIdx == null) { if (!filters.nets.length) return closePreset(); presets.push({ name, nets: filters.nets.slice(), mode: filters.netMode }); toast(`« ${name} » enregistrée`); }
    else presets[presetIdx].name = name;
    savePresets(); closePreset();
  });
  $('#presetName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btnPresetOk').click(); });
  $('#btnPresetUpd').addEventListener('click', () => {
    Object.assign(presets[presetIdx], { nets: filters.nets.slice(), mode: filters.netMode });
    $('#presetSum').textContent = presetDesc(filters.nets, filters.netMode); savePresets(); toast('Sélection mise à jour');
  });
  $('#btnPresetDel').addEventListener('click', () => { presets.splice(presetIdx, 1); savePresets(); closePreset(); toast('Sélection supprimée'); });

  // ---------- Tous les réseaux (A→Z) ----------
  const openKids = new Set();
  function renderAllNets() {
    const q = nfold($('#netAllQ').value.trim()), ex = filters.netMode === 'exclude';
    $('#netAllQClear').hidden = !q;
    const list = q ? netSorted.filter(g => nfold(g).includes(q) || (netMembers.get(g) || []).some(n => nfold(n).includes(q))) : netSorted;
    const letter = g => { const c = nfold(g)[0] || '#'; return /[a-z]/.test(c) ? c.toUpperCase() : '#'; };
    let html = '', last = '';
    const letters = [];
    for (const g of list) {
      const L = letter(g);
      if (L !== last) { html += `<div class="n-letter" id="netL-${L === '#' ? 'num' : L}">${L}</div>`; letters.push(L); last = L; }
      const m = (netMembers.get(g) || []).filter(n => n !== g), open = openKids.has(g) || (q && m.some(n => nfold(n).includes(q)) && !nfold(g).includes(q));
      const tog = m.length > 1 ? `<span class="tog" data-kids="${esc(g)}">${m.length} variantes ${open ? '▴' : '▾'}</span>` : m.length ? `<span class="sub">+ ${hl(m[0], q)}</span>` : '';
      html += `<div><button class="n-row${isOn(g) ? ex ? ' ex' : ' on' : ''}" data-net="${esc(g)}">${CB}<span class="nm">${hl(g, q)}${tog ? `<br>${tog}` : ''}</span><span class="cnt">${(netTotal.get(g) || 0).toLocaleString('fr-FR')}</span></button>`;
      if (open && m.length > 1) {
        const c = new Map(); for (const s of stations) for (const n of s.nets) if (m.includes(n)) c.set(n, (c.get(n) || 0) + 1);
        html += `<div class="n-kids">${m.map(n => `<span>${hl(n, q)}<i>${c.get(n) || 0}</i></span>`).join('')}</div>`;
      }
      html += '</div>';
    }
    $('#netAll').innerHTML = html || '<div class="muted-box">Aucun réseau ne correspond.</div>';
    $('#netAz').innerHTML = letters.length > 6 ? letters.map(L => `<button data-l="${L === '#' ? 'num' : L}">${L}</button>`).join('') : '';
    const n = filters.nets.length;
    $('#btnNetsOk').textContent = n ? `Valider · ${n} réseau${n > 1 ? 'x' : ''}${ex ? ' exclu' + (n > 1 ? 's' : '') : ''}` : 'Valider';
  }
  function openAllNets() { $('#netAllQ').value = $('#netQ').value; renderAllNets(); $('#sheetNets').classList.remove('hidden'); $('#netAllScroll').scrollTop = 0; }
  function closeAllNets() { $('#sheetNets').classList.add('hidden'); $('#netAllQ').blur(); renderFilters(); }
  $('#btnAllNets').addEventListener('click', openAllNets);
  $('#btnNetsBack').addEventListener('click', closeAllNets);
  $('#btnNetsOk').addEventListener('click', closeAllNets);
  $('#netAllQ').addEventListener('input', renderAllNets);
  $('#netAllQClear').addEventListener('click', () => { $('#netAllQ').value = ''; renderAllNets(); $('#netAllQ').focus(); });
  $('#netAll').addEventListener('click', e => {
    const t = e.target.closest('[data-kids]');
    if (t) { e.stopPropagation(); const g = t.dataset.kids; openKids.has(g) ? openKids.delete(g) : openKids.add(g); renderAllNets(); return; }
    const b = e.target.closest('[data-net]'); if (!b) return;
    const g = b.dataset.net; filters.nets = isOn(g) ? filters.nets.filter(x => x !== g) : [...filters.nets, g];
    store.set('filters', filters); renderAllNets(); refresh();
  });
  // index de lettres : toucher ou glisser le long de l'index
  const azGo = e => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-l]'); if (el) $('#netL-' + el.dataset.l)?.scrollIntoView({ block: 'start' }); };
  $('#netAz').addEventListener('pointerdown', e => { e.preventDefault(); $('#netAz').setPointerCapture(e.pointerId); azGo(e); });
  $('#netAz').addEventListener('pointermove', e => { if (e.buttons) azGo(e); });
  $('#chipSort').addEventListener('click', () => { const o = ['distance', 'power', 'stalls']; filters.sort = o[(o.indexOf(filters.sort) + 1) % 3]; refresh(); });
  // la liste « Bornes sur le trajet » ne dépend pas de la vue : pas de rafraîchissement à chaque mouvement de la caméra
  // (en guidage, la caméra bouge sans cesse et le « + » touché disparaissait sous le doigt)
  map.on('moveend', () => { if (current === 'chargers' && !chMode?.route) renderCards(); });
  // Téléchargement lancé tout de suite (en parallèle des tuiles), mais le décodage et le
  // calcul des icônes attendent que le fond de carte soit affiché (ou 2,5 s au plus).
  const mapReady = new Promise(res => { map.once('load', res); setTimeout(res, 2500); });
  loadStations();

  // ---------- Station sélectionnée ----------
  // Clic sur une icône : l'icône grossit avec un anneau blanc, les autres s'atténuent,
  // la fiche de la station s'ouvre en bas. Fermer la fiche ou toucher la carte désélectionne.
  let selected = null;
  const SEL_SRC = 'selected-station';
  function selIcon(fast, bg) {
    const s = 2, d = fast ? 34 : 22, n = d * s, c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(n/2, n/2 + s, n/2 - s, 0, Math.PI*2); g.fill();   // ombre
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(n/2, n/2, n/2 - s, 0, Math.PI*2); g.fill();            // anneau blanc
    g.fillStyle = bg; g.beginPath(); g.arc(n/2, n/2, n/2 - 4.5*s, 0, Math.PI*2); g.fill();
    if (fast) {
      const k = (n - 9*s) * 0.035;
      g.fillStyle = 'rgba(8, 22, 16, 0.82)'; g.translate(n/2 - 11.5*k, n/2 - 12*k); g.scale(k, k); g.fill(BOLT);
    }
    return { width: n, height: n, data: g.getImageData(0, 0, n, n).data };
  }
  function addSelectionLayer() {
    for (const [a, bg] of Object.entries(AVAIL_COLORS(mode() === 'night')))
      for (const fast of [true, false]) {
        const id = `sel-${a}-${fast ? 'fast' : 'ac'}`;
        if (map.hasImage(id)) map.removeImage(id);
        map.addImage(id, selIcon(fast, bg), { pixelRatio: 2 });
      }
    if (!map.getSource(SEL_SRC)) map.addSource(SEL_SRC, { type: 'geojson', data: selGeoJSON() });
    if (!map.getLayer(SEL_SRC)) map.addLayer({ id: SEL_SRC, type: 'symbol', source: SEL_SRC,
      layout: { 'icon-image': ['concat', 'sel-', ['get', 'a'], '-', ['get', 'k']], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    dimOthers();
  }
  map.on('style.load', addSelectionLayer);
  function selGeoJSON() {
    return { type: 'FeatureCollection', features: selected ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [selected.lon, selected.lat] },
      properties: { a: avail(selected), k: isFast(selected) ? 'fast' : 'ac' } }] : [] };
  }
  function dimOthers() {
    const pre = selected || selBm ? 'chd' : 'ch';      // station ou favori sélectionné : le reste s'assombrit
    RT_CH_LAYERS.forEach((id, z) => map.getLayer(id) && map.setLayoutProperty(id, 'icon-image', layerImage(z, selected || selBm ? 'chd' : 'ch', RT_CH.boltZoom)));
    map.getLayer('bookmarks') && map.setLayoutProperty('bookmarks', 'icon-image', ['concat', selected || selBm ? 'bmd-' : 'bm-', ['get', 'k']]);
    if (dimOthers.pre === pre) return;
    dimOthers.pre = pre;
    CH_LAYERS.forEach((id, z) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'icon-image', layerImage(z, pre)); });
  }
  function renderStation() {
    const s = selected; if (!s) return;
    $('#stName').textContent = s.net;
    $('#stSite').textContent = s.site || ''; $('#stSite').hidden = !s.site;
    $('#stAddr').textContent = s.addr || (s._d ? '' : '…');
    $('#stMeta').innerHTML = powerHtml(s) + availHtml(s);
    $('#btnNav').innerHTML = rt && rt.legs ? '<svg class="i"><use href="#i-plus"/></svg>Ajouter au trajet' : '<svg class="i"><use href="#i-nav"/></svg>Itinéraire';
    $('#btnStGo').hidden = !(rt && rt.legs) || !!nav;
    $('#stMore').innerHTML = stationMore(s);
    map.getSource(SEL_SRC)?.setData(selGeoJSON());
  }
  // prises (types, points, kW), heure de la disponibilité, bornes à proximité, réseau préféré / évité, borne écartée
  const PLUG_NAME = { ccs: 'CCS', t2: 'Type 2', chademo: 'CHAdeMO', ef: 'Prise domestique' };
  const banKey = s => `${s.lon.toFixed(4)},${s.lat.toFixed(4)}`;
  const chBan = new Set(store.get('chBan', []));
  const netPref = store.get('netPref', {});                   // réseau (groupe) → 'prefer' | 'avoid'
  const prefOf = s => { const g = (s.nets || [s.net]).map(grp); return g.some(n => netPref[n] === 'avoid') ? 'avoid' : g.some(n => netPref[n] === 'prefer') ? 'prefer' : ''; };
  function stationMore(s) {
    let h = '';
    if (s.plugs?.length) h += `<h3>Prises</h3><div class="st-rows">${s.plugs.map(([t, n, kw]) => (n = toNum(n), kw = toNum(kw), `<div><span>${PLUG_NAME[t] || esc(t)}${kw ? ' · ' + kw + ' kW' : ''}</span><small>${n} point${n > 1 ? 's' : ''}</small></div>`)).join('')}</div>`;
    const info = [s.h24 ? '24 h/24' : '', s.cb ? 'carte bancaire acceptée' : ''].filter(Boolean).join(' · ');
    const x = status[s.id];
    const note = [info, x && x[1] && x[2] ? `disponibilité mise à jour ${ago(x[2])}` : ''].filter(Boolean).join(' · ');
    if (note) h += `<p class="st-note">${note[0].toUpperCase() + note.slice(1)}</p>`;
    const near = stations.filter(o => o.id !== s.id && Math.abs(o.lat - s.lat) < .1 && Math.abs(o.lon - s.lon) < .14)
      .map(o => ({ o, d: hav([s.lon, s.lat], [o.lon, o.lat]) })).filter(q => q.d < 10000).sort((a, b) => b.o.kw - a.o.kw || a.d - b.d).slice(0, 3);
    if (near.length) h += `<h3>À proximité</h3><div class="st-rows">${near.map(({ o, d }) => `<button data-near="${o.id}"><span>${esc(o.net)}${o.site ? ' · ' + esc(o.site) : ''}</span><small>${o.kw ? o.kw + ' kW · ' : ''}${fmtKm(d)}</small></button>`).join('')}</div>`;
    const g = grp(s.net), pf = netPref[g] || '';
    h += `<h3>Réseau ${esc(g)}</h3><div class="seg" id="segNetPref">${[['prefer', 'Préférer'], ['', 'Neutre'], ['avoid', 'Éviter']].map(([v, t]) => `<button data-pref="${v}" class="${pf === v ? 'on' : ''}">${t}</button>`).join('')}</div>
      <p class="st-note">Pour les recharges proposées sur le trajet.</p>`;
    const ban = chBan.has(banKey(s));
    h += `<button class="st-ban${ban ? ' on' : ''}" data-ban>${ban ? 'Borne écartée · la proposer à nouveau' : 'Ne jamais proposer cette borne'}</button>`;
    return h;
  }
  $('#stMore').addEventListener('click', e => {
    const s = selected; if (!s) return;
    const n = e.target.closest('[data-near]'); if (n) { const o = byId.get(+n.dataset.near); if (o) selectStation(o, { zoom: 14 }); return; }
    const p = e.target.closest('[data-pref]');
    if (p) { const g = grp(s.net); if (p.dataset.pref) netPref[g] = p.dataset.pref; else delete netPref[g]; store.set('netPref', netPref); renderStation(); return; }
    if (e.target.closest('[data-ban]')) {
      const k = banKey(s); chBan.has(k) ? chBan.delete(k) : chBan.add(k); store.set('chBan', [...chBan]);
      toast(chBan.has(k) ? 'Cette borne ne sera plus proposée' : 'Cette borne peut de nouveau être proposée'); renderStation();
    }
  });
  $('#btnStGo').addEventListener('click', () => { const s = selected; if (!s) return; startRoute({ name: s.net, label: s.addr || s.net, lon: s.lon, lat: s.lat }); });
  // Gestes d'une fiche à deux positions, basse (classe low) et haute : glisser vers le haut / le bas, ou toucher la poignée ;
  // vers le bas en position basse : fermer. on() : fiche à deux positions en ce moment ; set(basse) ; close()
  function twoPos(sh, { on, set, close }) {
    let d = null, noClick = false;
    sh.addEventListener('pointerdown', e => {
      noClick = false;
      if (e.button > 0 || d || !on() || e.target.closest('[data-soc-track]')) return;     // barre de batterie : règle le niveau
      // position haute : poignée et en-tête seulement (le reste défile) ; position basse : toute la fiche, sauf la barre
      const grip = !!e.target.closest('.handle-zone');
      if (!sh.classList.contains('low') && !grip && !e.target.closest('.sheet-head')) return;
      d = { y: e.clientY, dy: 0, id: e.pointerId, grip };
    });
    addEventListener('pointermove', e => {
      if (!d || e.pointerId !== d.id) return;
      d.dy = e.clientY - d.y;
      if (!sh.classList.contains('dragging')) { if (Math.abs(d.dy) < 6) return; sh.classList.add('dragging'); noClick = true; }
      sh.style.transform = `translateY(${Math.max(-24, d.dy)}px)`;
    });
    const up = e => {
      if (!d || e.pointerId !== d.id) return;
      const { dy, grip } = d, moved = sh.classList.contains('dragging'), low = sh.classList.contains('low'); d = null;
      sh.classList.remove('dragging'); sh.style.transform = '';
      if (e.type === 'pointercancel' || !on()) return;
      if (!moved) { if (grip) onTap(() => set(!low)); return; }
      if (dy < -30 && low) set(false); else if (dy > 40) low ? close() : set(true);
    };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    // après un glissement, pas de clic sur le bouton d'où il est parti
    sh.addEventListener('click', e => { if (noClick) { noClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
  }
  // Fiche d'une borne : basse à l'ouverture = jusqu'au bouton « Itinéraire » ; haute = prises, bornes proches, réseau.
  // En paysage (panneau latéral), toujours entière.
  function stLow(on) {
    sheets.station.classList.toggle('low', on); sheets.station.scrollTop = 0;
    if (!on && selected) stCenter(selected);           // fiche plus haute : la borne reste visible au-dessus
  }
  twoPos($('#sheetStation'), { on: () => !land(), set: stLow, close: () => closeAll() });
  // centrer la station dans la partie de carte visible au-dessus de la fiche
  function stCenter(s, zoom) {
    requestAnimationFrame(() => map.easeTo({ center: [s.lon, s.lat], zoom: zoom || map.getZoom(),
      padding: { top: 80, bottom: sheetH(), left: sheetL(), right: sideSheet === 'station' ? sheets.station.offsetWidth + 24 : 0 }, duration: 450 }));
  }
  function selectStation(s, { zoom } = {}) {
    selected = s;
    if (sheets.station.classList.contains('hidden')) sheets.station.classList.add('low');     // déjà ouverte : position gardée
    openSheet('station');
    renderStation(); dimOthers();
    sheets.station.scrollTop = 0;                      // autre borne (« À proximité »…) : fiche reprise du haut
    // tuiles de la borne et de ses voisines (« À proximité » : ±0,14° / ±0,1°, même filtre que stationMore)
    loadDetails(stations.filter(o => o === s || (Math.abs(o.lat - s.lat) < .1 && Math.abs(o.lon - s.lon) < .14)))
      ?.then(() => { if (selected === s) renderStation(); });
    stCenter(s, zoom);
  }
  function clearSelection() {
    if (!selected) return;
    selected = null; dimOthers();
    map.getSource(SEL_SRC)?.setData(selGeoJSON());
  }
  // toucher la carte ailleurs que sur une station : on referme la fiche
  map.on('click', e => {
    if (Date.now() - pinT < 900) return;      // le doigt relevé après un appui long n'est pas un « toucher ailleurs »
    if (!e.defaultPrevented && sideSheet === 'station') return closeSide();
    if (!e.defaultPrevented && (current === 'station' || current === 'bmplace' || current === 'pin')) closeAll();
  });
  $('#btnNav').addEventListener('click', () => {
    if (!selected) return;
    if (rt && rt.legs) { const s = selected; if (sideSheet === 'station') { closeSide(); if (current !== 'route' && current !== 'chargers') closeAll(); } else closeAll(); addChargerStop(s); return; }
    startRoute({ name: selected.net, label: selected.addr || selected.net, lon: selected.lon, lat: selected.lat });
  });
  // ---------- Partager ----------
  // Feuille dédiée : nom, adresse et coordonnées copiables, « Ouvrir dans… » (appli de carte
  // du téléphone) et « Plus d'options » (partage natif). Le bouton ✓ revient à la fiche.
  const fmtCoords = s => `${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}`;
  function openShare() {
    const s = selected; if (!s) return;
    $('#shName').textContent = s.net;
    $('#shAddr').textContent = s.addr || '—';
    $('#shCoords').textContent = fmtCoords(s);
    $('#sheetShare').classList.remove('hidden');
    $('#scrim').classList.add('on', 'share');
  }
  function closeShare() {
    $('#sheetShare').classList.add('hidden');
    if ($('#scrim').classList.contains('share')) $('#scrim').classList.remove('on', 'share');
  }
  $('#btnShare').addEventListener('click', openShare);
  $('#btnShareDone').addEventListener('click', closeShare);
  $('#scrim').addEventListener('click', e => { if ($('#scrim').classList.contains('share')) { e.stopImmediatePropagation(); closeShare(); } }, true);
  $('#sheetShare').addEventListener('click', async e => {
    const b = e.target.closest('[data-copy]'); if (!b || !selected) return;
    const txt = b.dataset.copy === 'addr' ? [selected.addr].filter(Boolean).join('') : fmtCoords(selected);
    try { await navigator.clipboard.writeText(txt); toast(b.dataset.copy === 'addr' ? 'Adresse copiée' : 'Coordonnées copiées'); }
    catch { toast('Copie impossible'); }
  });
  // appli de carte : intention geo: sur Android, Plans sur iPhone, Google Maps sinon
  $('#btnOpenMaps').addEventListener('click', () => {
    const s = selected; if (!s) return;
    const label = encodeURIComponent(s.net), ua = navigator.userAgent;
    const url = /Android/i.test(ua) ? `geo:${s.lat},${s.lon}?q=${s.lat},${s.lon}(${label})`
      : /iPhone|iPad|iPod/i.test(ua) ? `https://maps.apple.com/?ll=${s.lat},${s.lon}&q=${label}`
      : `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}`;
    location.href = url;
  });
  $('#btnMoreShare').addEventListener('click', async () => {
    const s = selected; if (!s) return;
    const url = `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lon}`;
    const text = [s.net, s.site, s.addr, s.kw ? s.kw + ' kW' : ''].filter(Boolean).join(' · ');
    try {
      if (navigator.share) await navigator.share({ title: s.net, text, url });
      else { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Lien copié'); }
    } catch {}
  });

  // ---------- Feuilles ----------
  const sheets = { home: $('#sheetHome'), options: $('#sheetOptions'), chargers: $('#sheetChargers'), filter: $('#sheetFilter'), station: $('#sheetStation'),
    bookmarks: $('#sheetBookmarks'), bmplace: $('#sheetBmPlace'), pin: $('#sheetPin'), route: $('#sheetRoute'), nav: $('#sheetNav') };
  let current = 'home';
  let nav = null;                    // guidage en cours (voir « Guidage » plus bas)
  let navTraceData = { type: 'FeatureCollection', features: [] };   // tronçons du tracé pour la partie parcourue (navLine)
  // ----- Paysage : écran plus large que haut (au moins 700 px) : feuilles en panneau à gauche (CSS body.land) -----
  const LAND_Q = matchMedia('(orientation: landscape) and (min-width: 700px)');
  const land = () => document.body.classList.contains('land');
  document.body.classList.toggle('land', LAND_Q.matches);
  // place prise par la feuille sur la carte : en bas (portrait), à gauche (paysage)
  const sheetH = () => land() ? 0 : sheets[current].offsetHeight || 0;
  const RIGHT = new Set(['options', 'station']);              // feuilles ancrées à droite en paysage
  let sideSheet = null;                                       // feuille ouverte à droite, à côté de celle de gauche
  const sheetL = () => { if (!land() || RIGHT.has(current)) return 0; const el = sheets[current]; return el && !el.classList.contains('hidden') ? el.offsetLeft + el.offsetWidth : 0; };
  // hauteur de la feuille visible (sert à placer le bouton « i » juste au-dessus)
  // une seule mesure par image (chaque mesure force la mise en page ; les appels arrivent souvent en rafale)
  let padQ = 0;
  function syncPad() { if (padQ) return; padQ = requestAnimationFrame(() => {
    padQ = 0;
    const h = land() ? 0 : sheets[current]?.offsetHeight || 0;
    document.documentElement.style.setProperty('--sheet-h', h + 'px');
    // place libre entre les boutons du haut et la feuille : sous ~110 px (60 px sans le bouton « œil »),
    // les petits boutons posés sur la feuille (sources, œil, recentrer) chevaucheraient ceux du haut
    const top = document.querySelector('.map-bar.right').getBoundingClientRect().bottom;
    document.body.classList.toggle('sheet-tall', !land() && innerHeight - h - top < (document.body.classList.contains('peek-on') ? 110 : 60));
  }); }
  LAND_Q.addEventListener('change', () => { document.body.classList.toggle('land', LAND_Q.matches); syncPad(); if (nav) navPad(); });
  { const ro = new ResizeObserver(() => syncPad()); Object.values(sheets).forEach(el => ro.observe(el)); }
  function openSheet(name) {
    if (name === 'filter') { sheets.filter.classList.remove('hidden'); renderFilters(); return; }
    // paysage : les Options du trajet et la fiche d'une borne s'ouvrent dans un second panneau, à droite ;
    // le panneau de gauche (accueil, trajet, liste des bornes) reste affiché
    const side = land() && current !== name && !RIGHT.has(current) && (name === 'options' || (name === 'station' && ['home', 'route', 'chargers'].includes(current)));
    if (name !== 'home' && !side && sheets.home.classList.contains('searching')) exitSearch();
    for (const [k, el] of Object.entries(sheets)) el.classList.toggle('hidden', k !== name && !(side && k === current));
    sideSheet = side ? name : null;
    if (side) { $('#scrim').classList.remove('on'); if (name !== 'station') clearSelection(); syncPad(); return; }
    current = name;
    if (name !== 'route') showTable(false);
    if (name !== 'station') clearSelection();
    if (name !== 'bmplace') clearBmSelection();
    if (name !== 'pin') clearPin();
    if (name !== 'chargers') chMode = null;
    closeShare(); closeOv();
    $('#scrim').classList.toggle('on', name === 'options');
    $('#btnChargers').classList.toggle('on', name === 'chargers');
    if (name === 'chargers') { if (!stations.length) loadStations(); else renderCards(); }
    syncPad(); syncPeek();
  }
  function closeAll() { openSheet(nav ? 'nav' : rt ? 'route' : 'home'); }
  // panneau de droite (paysage) : on le ferme seul, le panneau de gauche ne bouge pas
  function closeSide() {
    if (!sideSheet) return closeAll();
    sheets[sideSheet].classList.add('hidden');
    if (sideSheet === 'station') clearSelection();
    sideSheet = null; syncPad();
  }     // un guidage ou un itinéraire en cours reste affiché
  document.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) {
      const s = e.target.closest('.sheet');
      if (s === sheets.filter) s.classList.add('hidden'); else if (sideSheet && s === sheets[sideSheet]) closeSide(); else closeAll();
    }
    if (e.target.closest('[data-open-filter]')) openSheet('filter');
  });
  // menu et sources se ferment dès qu'on touche ailleurs (y compris la carte, qui intercepte le clic)
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('#menu, #btnMenu')) $('#menu').classList.add('hidden');
    if (!e.target.closest('#infoPop, #btnInfo')) $('#infoPop').classList.add('hidden');
  }, true);
  $('#scrim').addEventListener('click', e => { if ($('#scrim').classList.contains('ov')) { e.stopImmediatePropagation(); closeOv(); } }, true);
  $('#scrim').addEventListener('click', closeAll);
  // ----- Accueil : position haute / position basse -----
  // Position basse (classe collapsed) : seul le champ de recherche reste, pour laisser la place à la carte.
  // Glisser la feuille vers le bas l'y range, vers le haut la redéploie ; un simple toucher sur la poignée bascule.
  {
    const sheet = sheets.home; let drag = null, noClick = false;
    const setLow = on => { sheet.classList.toggle('collapsed', on); syncPad(); };
    sheet.addEventListener('pointerdown', e => {
      noClick = false;
      if (e.button > 0 || sheet.classList.contains('searching')) return;
      if (e.target.closest('input, button, [data-soc-track], .chips')) return;
      drag = { y: e.clientY, dy: 0, id: e.pointerId };
    });
    // suivi sur toute la page : à la souris, le pointeur sort vite de la feuille (pas de capture implicite)
    addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.dy = e.clientY - drag.y;
      if (!sheet.classList.contains('dragging')) {
        if (Math.abs(drag.dy) < 6) return;
        sheet.classList.add('dragging'); noClick = true;
      }
      const low = sheet.classList.contains('collapsed');            // la feuille suit le doigt (freinée en butée)
      const max = low ? 24 : sheet.offsetHeight - 80;
      sheet.style.transform = `translateY(${Math.max(low ? -40 : -24, Math.min(max, low && drag.dy > 0 ? drag.dy / 4 : drag.dy))}px)`;
    });
    const up = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = drag.dy, moved = sheet.classList.contains('dragging'); drag = null;
      sheet.classList.remove('dragging'); sheet.style.transform = '';
      if (!moved || e.type === 'pointercancel') return;
      if (dy > 40) setLow(true); else if (dy < -30) setLow(false);
    };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    // après un glissement, pas de clic (il ouvrirait la recherche via le libellé du champ)
    sheet.addEventListener('click', e => { if (noClick) { noClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
    $('[data-toggle]').addEventListener('click', () => {
      if (sheet.classList.contains('searching')) return exitSearch();
      setLow(!sheet.classList.contains('collapsed'));
    });
  }
  $('#btnChargers').addEventListener('click', () => { const was = current === 'chargers' && !chMode; chMode = null; was ? closeAll() : openSheet('chargers'); });
  $('#btnOptions').addEventListener('click', () => openSheet('options'));
  $('#btnMenu').addEventListener('click', () => $('#menu').classList.toggle('hidden'));
  $('#btnInfo').addEventListener('click', () => {
    const pop = $('#infoPop'); pop.classList.toggle('hidden'); $('#menu').classList.add('hidden');
    // pas assez de place au-dessus de la feuille pour tout le texte : ouverture sous les boutons du haut
    pop.classList.remove('top');
    if (!pop.classList.contains('hidden') && pop.scrollHeight > pop.clientHeight + 1) pop.classList.add('top');
  });
  $('#segTheme').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { themePref = b.dataset.v; store.set('theme', themePref); applyTheme(); } });
  $('#segVariant').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { variant = b.dataset.v; store.set('variant', variant); applyTheme(); } });
  addEventListener('resize', syncPad);
  syncPad();

  // ---------- Options du trajet ----------
  const saved = store.get('plan', { stops: 'fewest', soc: 5, avoid: [] });
  if (saved.vmax == null) saved.vmax = 0;              // vitesse maximale (km/h, 0 = libre)
  let plan = structuredClone(saved);
  function renderOpts() {
    setSeg($('#segStops'), plan.stops); setSeg($('#segVmax'), plan.vmax);
    $('#soc').value = plan.soc; $('#socVal').textContent = plan.soc + ' %';
    const p = plan.soc / 80;
    $('#socFill').style.width = `calc(${p * 100}% + ${64 * (1 - p)}px)`;
    $('#socKnob').style.left = `calc(${p * 100}% + ${64 * (1 - p)}px - 35px)`;
    $$('#avoid .chip').forEach(c => { c.classList.toggle('on', plan.avoid.includes(c.dataset.v)); c.setAttribute('aria-checked', plan.avoid.includes(c.dataset.v)); });
    $('#btnOptOk').classList.toggle('ready', JSON.stringify(plan) !== JSON.stringify(saved));
    $('#btnOptOk').classList.toggle('ghost', JSON.stringify(plan) === JSON.stringify(saved));
  }
  $('#segStops').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { plan.stops = b.dataset.v; renderOpts(); } });
  $('#segVmax').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { plan.vmax = +b.dataset.v; renderOpts(); } });
  $('#soc').addEventListener('input', e => { plan.soc = +e.target.value; renderOpts(); });
  drvApply();
  $('#drvOpts').addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (!b) return;
    drv[b.dataset.d] = !drv[b.dataset.d]; store.set('drv', drv); drvApply(); if (b.dataset.d === 'avail') refresh(); if (b.dataset.d === 'tolls') refreshTollTags(); });
  $('#avoid').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; const v = b.dataset.v;
    plan.avoid = plan.avoid.includes(v) ? plan.avoid.filter(x => x !== v) : [...plan.avoid, v]; renderOpts(); });
  $('#btnOptOk').addEventListener('click', () => { Object.assign(saved, structuredClone(plan)); store.set('plan', saved); renderOpts(); sideSheet === 'options' ? closeSide() : closeAll(); toast('Options enregistrées');
    if (nav) { nav.S.o.routeOpts = rtOpts(); nav.S.reroute().catch(() => toast('Recalcul impossible')); } else if (rt?.plan) planRoute({ keepSel: true }); evChanged(); });
  new ResizeObserver(renderOpts).observe($('.soc'));
  renderOpts();

  // ---------- Position ----------
  // À l'ouverture : on centre la carte sur l'utilisateur, au niveau rue (le navigateur demande l'autorisation
  // la première fois ; en cas de refus on reste sur la dernière vue, sans message).
  let meMarker;
  const LOCATE_ZOOM = 16;
  // startup : 'hidden' (sous le logo : on pose la carte dessus, invisible), 'late' (après le logo :
  // le point bleu seul, sauf si on est hors de l'écran et que la carte n'a pas été touchée -> saut sec)
  function showMe(p, startup) {
    me = { lat: p.coords.latitude, lng: p.coords.longitude };
    store.set('me', { lat: +me.lat.toFixed(5), lng: +me.lng.toFixed(5) });
    if (!meMarker) { const el = document.createElement('div'); el.className = 'me'; meMarker = new maplibregl.Marker({ element: el }); }
    meMarker.setLngLat([me.lng, me.lat]).addTo(map);
    if (current === 'chargers') renderCards();
    // niveau rue (zoom 16), comme les applis de navigation ; on ne dézoome pas si on est déjà plus près
    const opts = { center: [me.lng, me.lat], zoom: Math.max(startup ? 0 : map.getZoom(), LOCATE_ZOOM), padding: { top: 80, bottom: sheetH(), left: sheetL(), right: 0 } };
    if (!startup) { map.flyTo(opts); setTimeout(() => $('#btnLocate').classList.remove('on'), 600); return; }
    if (startup === 'hidden') return map.jumpTo(opts);
    // « pas touchée » : ni geste, ni déplacement par l'appli (recherche, trajet…) depuis l'ouverture
    const untouched = !touched && map.getCenter().distanceTo(new maplibregl.LngLat(...start.center)) < 5;
    if (untouched && !map.getBounds().contains([me.lng, me.lat])) map.jumpTo(opts);
  }
  // la carte a-t-elle été manipulée depuis l'ouverture (glisser, zoomer, recherche…) ?
  let touched = false;
  map.on('movestart', e => { if (e.originalEvent) touched = true; });
  function locate({ quiet = false, startup = false } = {}) {
    if (!navigator.geolocation) { if (!quiet) toast('Géolocalisation indisponible'); return; }
    $('#btnLocate').classList.add('on');
    navigator.geolocation.getCurrentPosition(p => showMe(p, startup), () => { $('#btnLocate').classList.remove('on'); if (!quiet) toast('Position refusée ou introuvable'); },
    // au démarrage : une position récente (≤ 5 min) suffit, réponse plus rapide
    { enableHighAccuracy: !startup, timeout: 10000, maximumAge: startup ? 300000 : 0 });
  }
  $('#btnLocate').addEventListener('click', () => locate());
  // Démarrage : la position (demandée dès le début de la page, window.__geo) arrive pendant l'écran logo ;
  // la carte est posée directement dessus (jumpTo), et le logo s'efface une fois la carte dessinée là.
  // Refus, pas de GPS ou trop lent : le logo s'efface quand même et la carte reste sur la dernière vue.
  const splash = $('#splash');
  function hideSplash() {
    if (!splash || splash.classList.contains('out')) return;
    splash.classList.add('out'); setTimeout(() => splash.remove(), 400);
  }
  setTimeout(hideSplash, 10000);                              // filet de sécurité (invite d'autorisation ignorée, réseau très lent)
  // Le logo n'attend la position qu'au plus GEO_WAIT depuis l'ouverture de la page : la carte est déjà
  // posée sur la dernière position connue. Une position arrivée plus tard ne fait apparaître que le
  // point bleu (voir showMe). Le bouton de localisation ne s'allume pas au démarrage.
  const GEO_WAIT = 1000;
  (async () => {
    const geo = window.__geo || Promise.resolve(null);
    const left = Math.max(0, GEO_WAIT - performance.now());
    const p = await Promise.race([geo, new Promise(r => setTimeout(r, left, undefined))]);
    if (p) showMe(p, 'hidden');
    else if (p === undefined) geo.then(q => q && showMe(q, splash.isConnected && !splash.classList.contains('out') ? 'hidden' : 'late'));
    // le logo reste jusqu'à ce que le fond de carte de la zone soit chargé et dessiné : style, tuiles,
    // textes et icônes de la carte (« idle » après le jumpTo : les tuiles de l'ancienne vue ne comptent pas) ;
    // au plus 5 s de plus sur réseau lent, la carte se complète alors sous les yeux
    const done = () => requestAnimationFrame(() => requestAnimationFrame(hideSplash));
    const ready = () => map.loaded() && map.isStyleLoaded() && map.areTilesLoaded();
    if (!p && ready()) return done();
    const t = setTimeout(done, 5000);
    const check = () => { if (ready()) { clearTimeout(t); done(); } else map.once('idle', check); };
    map.once('idle', check);
  })();

  // ---------- Recherche (Photon / OSM) ----------
  // Dès qu'on touche le champ, la feuille d'accueil remonte en haut de la page : champ avec
  // loupe et effacement, bouton ✕ pour sortir, « Ma position », recherches récentes, résultats.
  let searchT, searchCtl, destMarker;
  const home = $('#sheetHome'), q = $('#q');
  const recent = () => store.get('history', []);   // recherches récentes (8 max)
  // pick : mode « choisir une adresse » pour un favori ({ title, done(lieu), back }) ; null sinon
  let pick = null;
  function enterSearch(opts) {
    if (opts && opts.title) pick = opts;
    if (current !== 'home') openSheet('home');
    home.classList.remove('collapsed'); home.classList.add('searching');
    home.classList.toggle('picking', !!pick);
    $('#pickTitle').hidden = !pick; $('#pickTitle').textContent = pick ? pick.title : '';
    if (pick) { q.value = ''; $('#btnQClear').hidden = true; $('#results').innerHTML = ''; setTimeout(() => q.focus(), 50); }
    $('#btnOptions').hidden = true; $('#btnSearchClose').hidden = false; $('#qIcon').removeAttribute('hidden'); $('#qLogo').hidden = true;
    renderExtra(); syncPad();
  }
  function exitSearch({ keep = false } = {}) {
    const wasPick = pick; pick = null; savedOnly = false;
    home.classList.remove('searching', 'picking'); $('#pickTitle').hidden = true;
    if (wasPick && !keep) { q.value = ''; if (wasPick.back) setTimeout(() => { if (current === 'home') openSheet(wasPick.back); }, 0); }
    $('#btnOptions').hidden = false; $('#btnSearchClose').hidden = true; $('#qIcon').setAttribute('hidden', ''); $('#qLogo').hidden = false;
    if (!keep) q.value = '';
    $('#btnQClear').hidden = !q.value;
    $('#results').innerHTML = ''; q.blur(); syncPad();
  }
  // texte sans accents ni majuscules, caractère par caractère (même longueur que l'original)
  const fold = t => [...t].map(c => { const f = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); return f.length === 1 ? f : c.toLowerCase(); }).join('');
  function hl(text, needle) {      // met en évidence chaque occurrence du texte tapé (accents et casse ignorés)
    const chars = [...text], hay = fold(text), n = fold(needle || '').trim();
    if (!n || chars.length !== hay.length) return esc(text);
    let out = '', i = 0, k;
    while ((k = hay.indexOf(n, i)) >= 0) {
      out += esc(chars.slice(i, k).join('')) + '<span class="hl">' + esc(chars.slice(k, k + n.length).join('')) + '</span>';
      i = k + n.length;
    }
    return out + esc(chars.slice(i).join(''));
  }
  const row = (icon, label, attrs, needle) =>
    `<button class="result" ${attrs}><span class="pin"><svg class="i"><use href="#i-${icon}"/></svg></span><span class="lbl">${hl(label, needle)}</span></button>`;
  // libellé sur une ligne, comme « Mairie déléguée de Vasteville, Flottemanville-Hague, France »
  const label = x => x.label || [x.name, x.sub].filter(Boolean).join(', ');
  // pictogramme selon le type de lieu renvoyé par Photon (clé / valeur OpenStreetMap)
  function placeIcon(p) {
    const k = p.osm_key, v = p.osm_value || '';
    if (/^(school|college|university|kindergarten)$/.test(v)) return 'school';
    if (/^(townhall|courthouse|police|post_office|office)$/.test(v) || k === 'office') return 'work';
    if (k === 'railway' || /^(station|bus_station|halt|tram_stop)$/.test(v)) return 'train';
    if (k === 'highway') return 'road';
    if (k === 'shop' || /^(marketplace|fuel)$/.test(v)) return 'shop';
    if (/^(hotel|motel|guest_house|hostel|camp_site)$/.test(v)) return 'bed';
    if (v === 'charging_station') return 'bolt';
    if (k === 'building' || /^(hospital|clinic|library|theatre|museum|place_of_worship)$/.test(v)) return 'building';
    return 'pin';
  }
  // trajet enregistré : ouverture, renommage, suppression (deux appuis : le premier arme la croix)
  let delArm = null, delT = 0;
  const planRow = (x, needle) => `<div class="plan-row">${row('bookmark', x.title, `data-plan="${esc(x.key)}"`, needle)}
    <button class="plan-act" data-plan-ren="${esc(x.key)}" aria-label="Renommer ${esc(x.title)}"><svg class="i"><use href="#i-edit"/></svg></button>
    <button class="plan-act${delArm === x.key ? ' armed' : ''}" data-plan-del="${esc(x.key)}" aria-label="Supprimer ${esc(x.title)}">${delArm === x.key ? 'Supprimer ?' : '<svg class="i"><use href="#i-x"/></svg>'}</button></div>`;
  let savedOnly = false;               // recherche ouverte par la puce « Trajets enregistrés »
  function renderExtra() {
    const needle = q.value.trim();
    if (savedOnly && !needle && !pick) {
      $('#searchExtra').innerHTML = '<div class="extra-h">Trajets enregistrés</div>' + (savedPlans().map(x => planRow(x)).join('') || '<div class="extra-h" style="font-weight:400">Aucun trajet enregistré.</div>');
      return;
    }
    savedOnly = false;
    home.classList.toggle('q-empty', !needle);
    // indice gardé avec l'entrée : recent() relit le stockage et renvoie de nouveaux objets à chaque appel
    const h = recent().map((x, i) => ({ x, i })).filter(({ x }) => !needle || fold(label(x)).includes(fold(needle))).slice(0, needle ? 3 : 8);
    const pl = pick ? [] : savedPlans().filter(x => !needle || fold(x.title).includes(fold(needle)));
    $('#searchExtra').innerHTML = (needle ? '' : row('locate', 'Ma position', 'data-me')) + pl.map(x => planRow(x, needle)).join('') + h.map(({ x, i }) => row('history', label(x), `data-h="${i}"`, needle)).join('');
  }
  function goTo(x) {
    if (pick) { const p = pick; pick = null; q.value = ''; exitSearch(); p.done({ name: x.name, label: label(x), lon: x.lon, lat: x.lat }); return; }
    const { name, lon, lat } = x, lbl = label(x);
    store.set('history', [{ name, label: lbl, lon, lat }, ...recent().filter(y => label(y) !== lbl)].slice(0, 8));
    q.value = ''; exitSearch();
    startRoute({ name, label: lbl, lon, lat });          // aperçu de l'itinéraire jusqu'à ce lieu
  }
  q.addEventListener('focus', enterSearch);
  $('#btnSearchClose').addEventListener('click', () => exitSearch());
  $('#btnQClear').addEventListener('click', () => { q.value = ''; $('#btnQClear').hidden = true; $('#results').innerHTML = ''; renderExtra(); q.focus(); });
  $('#searchExtra').addEventListener('click', e => {
    if (e.target.closest('[data-me]')) {
      if (pick) {       // favori à ma position : adresse retrouvée par la BAN (géocodage inverse)
        if (!me) { toast('Position inconnue : touchez d\'abord le bouton de localisation'); return; }
        const { lng: lon, lat } = me;
        fetch(`https://data.geopf.fr/geocodage/reverse?lon=${lon}&lat=${lat}&limit=1`).then(r => r.json())
          .then(j => { const p = j.features?.[0]?.properties; goTo({ name: p ? p.name : 'Ma position', label: p ? `${p.name}, ${p.city}, France` : `${lat.toFixed(5)}, ${lon.toFixed(5)}`, lon, lat }); })
          .catch(() => goTo({ name: 'Ma position', label: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, lon, lat }));
        return;
      }
      exitSearch(); locate(); return;
    }
    const pd = e.target.closest('[data-plan-del]'), pr = e.target.closest('[data-plan-ren]');
    if (pd) { const k = pd.dataset.planDel; if (delArm !== k) { delArm = k; clearTimeout(delT); delT = setTimeout(() => { delArm = null; renderExtra(); }, 4000); }
      else { delArm = null; store.set('plans', savedPlans().filter(x => x.key !== k)); toast('Trajet supprimé'); } renderExtra(); return; }
    if (pr) { const k = pr.dataset.planRen, x = savedPlans().find(y => y.key === k); if (x) askPlanName(x.title, k, t => { store.set('plans', savedPlans().map(y => y.key === k ? { ...y, title: t } : y)); renderExtra(); toast('Trajet renommé'); }); return; }
    const sp = e.target.closest('[data-plan]');
    if (sp) { const x = savedPlans().find(y => y.key === sp.dataset.plan); exitSearch(); if (x) openSavedPlan(x); return; }
    const b = e.target.closest('[data-h]'); const hx = b && recent()[+b.dataset.h]; if (hx) goTo(hx);
  });
  q.addEventListener('input', () => {
    clearTimeout(searchT); const text = q.value.trim();
    $('#btnQClear').hidden = !q.value; renderExtra();
    if (text.length < 2) { $('#results').innerHTML = ''; return; }
    searchT = setTimeout(async () => {
      searchCtl?.abort(); searchCtl = new AbortController();
      const ctl = searchCtl;
      // Photon et la BAN sont interrogés en même temps : la liste s'affiche dès la première réponse et se complète avec l'autre.
      // Photon est parfois très lent, ou muet : 8 s au plus, sans jamais retenir les résultats de la BAN.
      const get = (url, ms) => {
        const t = new AbortController(), stop = () => t.abort(), k = setTimeout(stop, ms);
        ctl.signal.addEventListener('abort', stop);
        return fetch(url, { signal: t.signal }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .finally(() => { clearTimeout(k); ctl.signal.removeEventListener('abort', stop); });
      };
      if (!$('#results [data-i]')) $('#results').innerHTML = '<div class="empty">Recherche…</div>';
      const c = me ? { lat: me.lat, lng: me.lng } : map.getCenter();
      const km = x => Math.hypot((x.lon - c.lng) * 111 * Math.cos(c.lat * Math.PI / 180), (x.lat - c.lat) * 111);
      // numéro de rue tapé avec son suffixe (« 12 », « 2a », « 12 bis »), hors code postal à 5 chiffres
      const numTok = (text.match(/(?:^|\s)(\d{1,4}\s?(?:bis|ter|quater|[a-z])?)(?=\s|,|$)/i) || [])[1];
      const hnKey = h => String(h || '').toLowerCase().replace(/\s+/g, '');
      const num = numTok && hnKey(numTok);
      // autres mots significatifs (rue, commune…) qui doivent tous se retrouver dans le résultat
      const words = fold(numTok ? text.replace(numTok, ' ') : text).split(/[\s,'’-]+/).filter(w => w.length > 2 && !/^\d{5}$/.test(w));
      // Photon : libellé « Nom, (n° rue,) commune, pays » ; dédoublonnage (commune / arrondissement…)
      const pReq = get(`https://photon.komoot.io/api/?q=${encodeURIComponent(text)}&lang=fr&limit=15&lat=${c.lat}&lon=${c.lng}`, 8000).then(j => {
        const out = [];
        for (const f of j.features) {
          const p = f.properties, name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ');
          if (!name) continue;
          const street = p.street && p.name ? [p.housenumber, p.street].filter(Boolean).join(' ') : '';
          // ville ou lieu sans commune : le département (Photon « county ») complète le libellé (« Caen, Calvados, France »)
          const city = p.city && p.city !== name ? p.city : '', dept = !city && !street && p.county && p.county !== name ? p.county : '';
          const label = [name, street !== name ? street : '', city, dept, p.country].filter(Boolean).join(', ');
          out.push({ name, label, hn: p.housenumber, icon: placeIcon(p), lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] });
        }
        return out;
      });
      // Base Adresse Nationale (Géoplateforme IGN) : adresses et communes françaises
      const bReq = text.length < 3 ? Promise.resolve([]) : get(`https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(text)}&limit=5&lat=${c.lat}&lon=${c.lng}`, 8000)
        .then(j => (j.features || []).filter(f => (f.properties.score ?? 1) >= 0.4).map(f => {
          const p = f.properties;
          const name = p.type === 'municipality' ? p.city || p.name : p.name;
          return { name, label: [name, p.type !== 'municipality' ? p.city : '', 'France'].filter(Boolean).join(', '),
            icon: /housenumber|street/.test(p.type) ? 'road' : 'pin', lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] };
        }));
      // null = pas encore de réponse ; [] = réponse vide, délai dépassé ou erreur
      let photon = null, ban = null;
      const merge = () => {
        const P = photon || [];
        // on ne garde que les lieux qui contiennent le texte tapé, sauf s'il n'y en a aucun ;
        // lieux à plus de 800 km écartés quand il y a des résultats plus proches (« Carentan Drive, Austin »)
        let match = P.filter(x => fold(x.label).includes(fold(text)));
        if (!match.length) match = P;
        const near = match.filter(x => km(x) < 800);
        let items = near.length >= 3 ? near : match;
        // adresse trouvée par Photon = même numéro (suffixe compris) ET tous les mots tapés présents dans le libellé
        // (« 2a Rue des Jardins » à Schnersheim ne vaut pas pour « … Mittelhausbergen ») : la BAN passe alors après.
        // Sinon (numéro absent chez Photon, rien qui corresponde, Photon muet) : adresses BAN en tête, puis Photon, sans doublon.
        const exact = photon && (num ? P.some(x => hnKey(x.hn) === num && words.every(w => fold(x.label).includes(w)))
          : match.length > 0 && match !== P);
        items = exact ? [...items, ...(ban || [])] : [...(ban || []), ...items];
        // doublons : même libellé, ou même nom à moins de 2 km (« Caen, Calvados, France » et « Caen, France »)
        const seen = new Set([...$$('#searchExtra [data-h] .lbl')].map(x => fold(x.textContent))), kept = [];
        const twin = x => kept.some(y => fold(y.name) === fold(x.name) && Math.hypot((x.lon - y.lon) * 111 * Math.cos(x.lat * Math.PI / 180), (x.lat - y.lat) * 111) < 2);
        for (const x of items) if (!seen.has(fold(x.label)) && !twin(x)) { seen.add(fold(x.label)); kept.push(x); }
        return kept.slice(0, 7);
      };
      const render = () => {
        if (ctl.signal.aborted) return;
        const items = merge(), done = photon && ban;
        if (!items.length && !done) return;                     // on attend l'autre réponse (« Recherche… » reste affiché)
        $('#results').innerHTML = items.map((x, i) => row(x.icon, x.label, `data-i="${i}"`, text)).join('')
          || '<div class="empty">Aucun résultat.</div>';
        $('#results').onclick = ev => { const b = ev.target.closest('[data-i]'); if (b) goTo(items[+b.dataset.i]); };
      };
      pReq.then(r => r, () => []).then(r => { photon = r; render(); });
      bReq.then(r => r, () => []).then(r => { ban = r; render(); });
    }, 280);
  });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = $('#results [data-i]'); if (b) b.click(); } });
  $$('[data-place]').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));   // garder le clavier
  // ---------- Favoris (« Destinations enregistrées ») ----------
  // ve:bookmarks = [{ id, kind: 'home' | 'work' | 'other', icon, name, label, lon, lat }] (ordre choisi par l'utilisateur)
  // ve:bmShow = afficher sur la carte. Domicile et Travail sont des favoris « fixes » (puces de la recherche).
  // Icônes proposées (tracés 24×24, servent à la fois dans l'interface et sur la carte)
  const BM_ICONS = {
    heart:   ['Favori', 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z'],
    home:    ['Maison', 'M4 11 12 4l8 7v9h-5v-6H9v6H4z'],
    work:    ['Travail', 'M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18'],
    charger: ['Borne', 'M5 20V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v15M3.5 20h12M14 9h2a2 2 0 0 1 2 2v4.5a1.5 1.5 0 0 0 3 0V8l-2-2M10.5 7 8 11h3l-2.5 4'],
    nature:  ['Nature', 'M12 21v-5.5M12 15.5a5 5 0 0 0 5-5 4.6 4.6 0 0 0-2.2-3.9A3 3 0 0 0 12 3a3 3 0 0 0-2.8 3.6A4.6 4.6 0 0 0 7 10.5a5 5 0 0 0 5 5z'],
    parking: ['Parking', 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9.5 17V7h3.5a3 3 0 0 1 0 6H9.5'],
    star:    ['Étoile', 'm12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z'],
    food:    ['Restaurant', 'M7 3v18M4.5 3v5a2.5 2.5 0 0 0 5 0V3M17 21V3c-2.2.8-3.5 3.6-3.5 8h3.5'],
    shop:    ['Courses', 'M3 4h2l2.4 11h10.4L20 8H6.3M10 19.5h.01M17 19.5h.01'],
    family:  ['Famille', 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3 3 0 0 1 0 6M18 14.3c2 .7 3.5 2.6 3.5 5.7'],
    school:  ['École', 'm2 9 10-5 10 5-10 5zM6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5M22 9v6'],
    health:  ['Santé', 'M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z'],
    sport:   ['Sport', 'M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11'],
    holiday: ['Vacances', 'M3 20h18M12 20V8M12 8C9 4.5 5 5 3.5 7.5 7 7 9.5 8 12 8zm0 0c3-3.5 7-3 8.5-.5C17 7 14.5 8 12 8zm0 0c-1.5-3-.5-5.5 1.5-6.5'],
  };
  // symboles SVG générés à partir de la même liste (i-bm-<nom>)
  $('#sprite').insertAdjacentHTML('beforeend',
    Object.entries(BM_ICONS).map(([k, [, d]]) => `<symbol id="i-bm-${k}" viewBox="0 0 24 24"><path d="${d}"/></symbol>`).join(''));
  const BM_NAMES = { home: 'Domicile', work: 'Travail' };
  const iconOf = b => b.icon || (b.kind === 'home' ? 'home' : b.kind === 'work' ? 'work' : 'heart');
  const bmName = b => BM_NAMES[b.kind] || b.name;
  const bookmarks = () => store.get('bookmarks', []);
  function saveBookmarks(list) { store.set('bookmarks', list); renderBookmarks(); updateBookmarkLayer(); }
  function upsertBookmark(b) {
    const list = bookmarks(), i = list.findIndex(x => x.id === b.id || (b.kind !== 'other' && x.kind === b.kind));
    if (i >= 0) list[i] = b; else list.push(b);
    saveBookmarks(list);
  }

  // ----- Liste (et mode « réorganiser / supprimer » ouvert par ⋯) -----
  let editList = null;          // copie de travail en mode édition, null sinon
  function renderBookmarks() {
    const list = editList || bookmarks();
    $('#sheetBookmarks').classList.toggle('editing', !!editList);
    $('#btnBmEdit').innerHTML = `<svg class="i"><use href="#i-${editList ? 'check' : 'more'}"/></svg>`;
    $('#btnBmEdit').classList.toggle('ok', !!editList);
    $('#btnBmEdit').setAttribute('aria-label', editList ? 'Valider' : 'Réorganiser ou supprimer');
    $('#bmList').innerHTML = list.length ? list.map(b => `<div class="bm-item" data-id="${b.id}">
        <span class="bm-grip" aria-label="Déplacer"><svg class="i sm"><use href="#i-grip"/></svg></span>
        <button class="bm-row" data-bm="${b.id}">
          <span class="bm-del" data-del="${b.id}" aria-label="Supprimer"></span>
          <svg class="i bm-ic"><use href="#i-bm-${iconOf(b)}"/></svg>
          <span class="bm-txt"><b>${esc(bmName(b))}</b><small>${esc(b.label)}</small></span>
          <svg class="i sm chev"><use href="#i-chev"/></svg></button></div>`).join('')
      : `<div class="bm-empty">${editList ? 'Plus aucun favori.' : 'Aucun favori pour l\'instant. Ajoutez votre domicile, votre travail ou un lieu fréquent.'}</div>`;
    $('#bmShow').checked = store.get('bmShow', false);
    renderBmChips();
  }
  // puces de la recherche : un raccourci par favori « autre » (Domicile et Travail sont fixes), avant « Modifier »
  function renderBmChips() {
    $$('.chip[data-bm-chip]').forEach(x => x.remove());
    const edit = document.querySelector('.chips [data-place="edit"]');
    for (const b of bookmarks().filter(x => x.kind !== 'home' && x.kind !== 'work')) {
      const el = document.createElement('button'); el.className = 'chip bm-chip'; el.dataset.bmChip = b.id;
      el.innerHTML = `<svg class="i sm"><use href="#i-bm-${iconOf(b)}"/></svg><span></span>`;
      el.lastChild.textContent = bmName(b); el.title = b.label || '';
      edit.before(el);
    }
  }
  // bandeau des raccourcis sur ordinateur : flèches (si du contenu déborde), molette verticale, glisser à la souris
  { const bar = document.querySelector('.chips-wrap > .chips'), aL = document.querySelector('.chips-arrow.l'), aR = document.querySelector('.chips-arrow.r');
    const maj = () => { aL.hidden = bar.scrollLeft < 4; aR.hidden = bar.scrollLeft + bar.clientWidth > bar.scrollWidth - 4; };
    bar.addEventListener('scroll', maj, { passive: true }); window.addEventListener('resize', maj); new ResizeObserver(maj).observe(bar);
    new MutationObserver(maj).observe(bar, { childList: true });
    aL.addEventListener('click', () => bar.scrollBy({ left: -bar.clientWidth * .7, behavior: 'smooth' }));
    aR.addEventListener('click', () => bar.scrollBy({ left: bar.clientWidth * .7, behavior: 'smooth' }));
    bar.addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || bar.scrollWidth <= bar.clientWidth) return;
      const max = bar.scrollWidth - bar.clientWidth;
      if ((e.deltaY < 0 && bar.scrollLeft <= 0) || (e.deltaY > 0 && bar.scrollLeft >= max)) return;
      e.preventDefault(); bar.scrollLeft += e.deltaY;
    }, { passive: false });
    let dx = null, moved = false;
    bar.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 0) { dx = e.clientX + bar.scrollLeft; moved = false; } });
    window.addEventListener('pointermove', e => { if (dx == null) return; const d = dx - e.clientX - bar.scrollLeft; if (!moved && Math.abs(d) < 5) return; moved = true; bar.classList.add('drag'); bar.scrollLeft = dx - e.clientX; });
    window.addEventListener('pointerup', () => { dx = null; bar.classList.remove('drag'); setTimeout(() => { moved = false; }, 0); });
    bar.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);
    maj();
  }
  document.querySelector('.chips').addEventListener('click', e => {
    const c = e.target.closest('[data-bm-chip]'); if (!c) return;
    const b = bookmarks().find(x => x.id === c.dataset.bmChip); if (b) { pick = null; goTo(b); }
  });
  $('#btnBmEdit').addEventListener('click', () => {
    if (editList) { saveBookmarks(editList); editList = null; toast('Favoris mis à jour'); }
    else editList = bookmarks();
    renderBookmarks();
  });
  $('#btnBmClose').addEventListener('click', () => { if (editList) { editList = null; renderBookmarks(); } else closeAll(); });
  $('#bmList').addEventListener('click', e => {
    const del = e.target.closest('[data-del]');
    if (editList) { if (del) { editList = editList.filter(x => x.id !== del.dataset.del); renderBookmarks(); } return; }
    const r = e.target.closest('[data-bm]'); if (r) openEditor(bookmarks().find(x => x.id === r.dataset.bm));
  });
  // glisser la poignée ⠿ pour réordonner (doigt ou souris) : la ligne suit le doigt,
  // les autres se décalent pour montrer la place d'arrivée, l'ordre est appliqué au lâcher
  $('#bmList').addEventListener('pointerdown', e => {
    const grip = e.target.closest('.bm-grip'); if (!grip || !editList) return;
    e.preventDefault();
    const items = [...$('#bmList').querySelectorAll('.bm-item')], item = grip.closest('.bm-item'), from = items.indexOf(item);
    const mids = items.map(x => { const r = x.getBoundingClientRect(); return r.top + r.height / 2; });
    const step = items.length > 1 ? mids[1] - mids[0] : item.offsetHeight;
    const y0 = e.clientY; let to = from;
    item.classList.add('dragging'); grip.setPointerCapture(e.pointerId);
    const move = ev => {
      const dy = ev.clientY - y0, y = mids[from] + dy;
      item.style.transform = `translateY(${dy}px)`;
      to = Math.max(0, Math.min(items.length - 1, Math.round((y - mids[0]) / step)));   // place la plus proche
      items.forEach((x, i) => {
        if (x === item) return;
        const shift = from < to && i > from && i <= to ? -step : from > to && i >= to && i < from ? step : 0;
        x.style.transition = 'transform .15s'; x.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      const l = [...editList]; const [m] = l.splice(from, 1); l.splice(to, 0, m); editList = l;
      renderBookmarks();
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  $('#bmShow').addEventListener('change', e => { store.set('bmShow', e.target.checked); updateBookmarkLayer(); });

  // ----- Éditeur : « Nouveau favori » / modifier (icône, nom, adresse) -----
  let draft = null;             // { id, kind, icon, name, label, lon, lat, isNew }
  function openEditor(b, isNew = false) {
    if (!b) return;
    draft = { ...b, icon: iconOf(b), isNew };
    if (!['bookmarks', 'bmplace', 'pin'].includes(current)) openSheet('bookmarks');
    renderEditor();
    $('#sheetBookmark').classList.remove('hidden');
    $('#scrim').classList.add('on', 'bm');
  }
  function closeEditor() {
    draft = null; $('#sheetBookmark').classList.add('hidden');
    if ($('#scrim').classList.contains('bm')) $('#scrim').classList.remove('on', 'bm');
  }
  function renderEditor() {
    const fixed = draft.kind !== 'other';
    $('#bmTitle').textContent = draft.isNew ? 'Nouveau favori' : fixed ? bmName(draft) : 'Modifier le favori';
    $('#bmIconBlock').hidden = fixed;
    $('#bmIcons').innerHTML = Object.entries(BM_ICONS).map(([k, [t]]) =>
      `<button class="${k === draft.icon ? 'on' : ''}" data-icon="${k}" aria-label="${t}" title="${t}"><svg class="i"><use href="#i-bm-${k}"/></svg></button>`).join('');
    $('#bmName').value = fixed ? bmName(draft) : draft.name; $('#bmName').disabled = fixed;
    $('#bmAddr').textContent = draft.label;
    $('#btnBmDel').hidden = draft.isNew;
  }
  $('#bmIcons').addEventListener('click', e => { const b = e.target.closest('[data-icon]'); if (b) { draft.icon = b.dataset.icon; renderEditor(); } });
  $('#bmName').addEventListener('input', e => { if (draft) draft.name = e.target.value; });
  $('#bmName').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('#scrim').addEventListener('click', e => { if ($('#scrim').classList.contains('bm')) { e.stopImmediatePropagation(); closeEditor(); } }, true);
  $('#btnBmSave').addEventListener('click', () => {
    const d = draft; if (!d) return;
    const { isNew, ...b } = d; b.name = (b.name || '').trim() || b.label.split(',')[0];
    upsertBookmark(b); closeEditor(); toast(isNew ? 'Favori ajouté' : 'Favori enregistré');
    if (current === 'bmplace' && selBm && selBm.id === b.id) selectBookmark(b);
  });
  // adresse : on repasse par la recherche, puis on revient dans l'éditeur avec le brouillon
  $('#bmAddr').addEventListener('click', () => {
    const d = draft; closeEditor();
    pickAddress(`Adresse : ${d.kind !== 'other' ? bmName(d) : d.name || 'favori'}`,
      x => openEditor({ ...d, label: x.label, lon: x.lon, lat: x.lat, name: d.kind === 'other' && d.name ? d.name : x.label }, d.isNew), 'bookmarks');
  });
  // « Supprimer le favori » : feuille de confirmation par-dessus l'éditeur
  let delTarget = null;
  function closeDelete() { delTarget = null; $('#sheetBmDelete').classList.add('hidden'); $('#scrim').classList.remove('bmdel'); }
  $('#btnBmDel').addEventListener('click', () => {
    delTarget = draft; $('#sheetBmDelete').classList.remove('hidden'); $('#scrim').classList.add('on', 'bmdel');
  });
  $('#btnBdClose').addEventListener('click', closeDelete);
  $('#btnBdNo').addEventListener('click', closeDelete);
  $('#scrim').addEventListener('click', e => { if ($('#scrim').classList.contains('bmdel')) { e.stopImmediatePropagation(); closeDelete(); } }, true);
  $('#btnBdYes').addEventListener('click', () => {
    const d = delTarget; if (!d) return;
    closeDelete(); closeEditor();
    saveBookmarks(bookmarks().filter(x => x.id !== d.id)); toast(`${bmName(d)} supprimé`);
    if (current === 'bmplace') closeAll();
  });
  $('#btnBmAdd').addEventListener('click', () => pickAddress('Choisir l\'adresse du favori',
    x => openEditor({ id: 'b' + Date.now().toString(36), kind: 'other', icon: 'heart', name: x.label, label: x.label, lon: x.lon, lat: x.lat }, true), 'bookmarks'));

  function pickAddress(title, done, back) { enterSearch({ title, done, back }); }
  // puces de la recherche
  $$('[data-place]').forEach(btn => btn.addEventListener('click', () => {
    const k = btn.dataset.place;
    if (k === 'saved') {                 // trajets enregistrés : la recherche s'ouvre sur eux seuls
      if (!savedPlans().length) return toast('Aucun trajet enregistré : « Enregistrer » après avoir planifié un trajet');
      savedOnly = true; enterSearch(); return;
    }
    if (k === 'edit') { exitSearch(); openSheet('bookmarks'); return; }
    const b = bookmarks().find(x => x.kind === k);
    if (b) { pick = null; goTo(b); return; }          // domicile / travail enregistré : on y va
    pickAddress(k === 'home' ? 'Choisir l\'adresse du domicile' : 'Choisir l\'adresse du travail',
      x => { upsertBookmark({ id: k, kind: k, icon: k, ...x }); toast(`${BM_NAMES[k]} enregistré`); });
  }));

  // Favoris sur la carte (si l'interrupteur est activé) : petite pastille bleue, pictogramme blanc.
  // Touché : la pastille grossit avec un anneau blanc, le reste de la carte s'assombrit, fiche en bas.
  const BM_BLUE = '#4a4ee0';
  function bmIcon(key, { d = 20, sel = false, dim = false } = {}) {
    const s = 2, n = d * s, c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d'), ring = sel ? 3.5 * s : 1.2 * s;
    if (sel) { g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(n/2, n/2 + s, n/2 - s, 0, Math.PI*2); g.fill(); }
    g.fillStyle = sel ? '#ffffff' : 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(n/2, n/2, n/2 - (sel ? s : 0), 0, Math.PI*2); g.fill();
    g.fillStyle = BM_BLUE; g.beginPath(); g.arc(n/2, n/2, n/2 - ring - (sel ? s : 0), 0, Math.PI*2); g.fill();
    const k = (n - 2 * ring) / 24 * 0.62;
    g.save(); g.translate(n/2 - 12*k, n/2 - 12*k); g.scale(k, k);
    g.strokeStyle = '#ffffff'; g.lineWidth = 2.6; g.lineJoin = g.lineCap = 'round'; g.stroke(new Path2D(BM_ICONS[key][1])); g.restore();
    if (dim) veil(g, n);
    return { width: n, height: n, data: g.getImageData(0, 0, n, n).data };
  }
  var selBm = null;
  function bmGeoJSON() {
    const show = store.get('bmShow', false);
    return { type: 'FeatureCollection', features: bookmarks().filter(b => show || (selBm && b.id === selBm.id))
      .filter(b => !(selBm && b.id === selBm.id))
      .map(b => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [b.lon, b.lat] }, properties: { id: b.id, k: iconOf(b) } })) };
  }
  const bmSelGeoJSON = () => ({ type: 'FeatureCollection', features: selBm ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [selBm.lon, selBm.lat] }, properties: { k: iconOf(selBm) } }] : [] });
  function updateBookmarkLayer() { map.getSource('bookmarks')?.setData(bmGeoJSON()); map.getSource('bm-sel')?.setData(bmSelGeoJSON()); }
  map.on('style.load', () => {
    for (const k of Object.keys(BM_ICONS)) for (const [pre, o] of [['bm-', {}], ['bmd-', { dim: true }], ['bms-', { d: 34, sel: true }]]) {
      if (map.hasImage(pre + k)) map.removeImage(pre + k); map.addImage(pre + k, bmIcon(k, o), { pixelRatio: 2 });
    }
    if (!map.getSource('bookmarks')) map.addSource('bookmarks', { type: 'geojson', data: bmGeoJSON() });
    if (!map.getLayer('bookmarks')) map.addLayer({ id: 'bookmarks', type: 'symbol', source: 'bookmarks',
      layout: { 'icon-image': ['concat', selected || selBm ? 'bmd-' : 'bm-', ['get', 'k']], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    if (!map.getSource('bm-sel')) map.addSource('bm-sel', { type: 'geojson', data: bmSelGeoJSON() });
    if (!map.getLayer('bm-sel')) map.addLayer({ id: 'bm-sel', type: 'symbol', source: 'bm-sel',
      layout: { 'icon-image': ['concat', 'bms-', ['get', 'k']], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  });
  function selectBookmark(b) {
    selBm = b;
    openSheet('bmplace');
    $('#bpIcon').innerHTML = `<use href="#i-bm-${iconOf(b)}"/>`;
    $('#bpName').textContent = bmName(b);
    $('#bpAddr').textContent = b.label;
    updateBookmarkLayer(); dimOthers();
    requestAnimationFrame(() => map.easeTo({ center: [b.lon, b.lat], padding: { top: 80, bottom: sheetH(), left: sheetL(), right: 0 }, duration: 450 }));
  }
  function clearBmSelection() { if (!selBm) return; selBm = null; updateBookmarkLayer(); dimOthers(); }
  map.on('click', 'bookmarks', e => { e.preventDefault(); const b = bookmarks().find(x => x.id === e.features[0].properties.id); if (b) selectBookmark(b); });
  map.on('click', 'bm-sel', e => e.preventDefault());
  map.on('mouseenter', 'bookmarks', () => map.getCanvas().style.cursor = 'pointer');
  map.on('mouseleave', 'bookmarks', () => map.getCanvas().style.cursor = '');
  $('#btnBpNav').addEventListener('click', () => { if (selBm) startRoute({ name: bmName(selBm), label: selBm.label, lon: selBm.lon, lat: selBm.lat }); });
  $('#btnBpEdit').addEventListener('click', () => { if (selBm) openEditor(selBm); });

  // ---------- Point posé sur la carte : clic droit (ordinateur) ou appui long (tactile) ----------
  // Repère noir, fiche en bas : nom du lieu (Photon, s'il y a un lieu nommé tout près), adresse
  // (Base Adresse Nationale, sinon Photon), coordonnées copiables, Itinéraire, Favori, Partager.
  var pin = null, pinMarker = null, pinT = 0;   // var : utilisés par openSheet avant cette ligne
  // même icône que les étapes de l'itinéraire (bulle blanche, repère noir) : un seul design de repère
  const PIN_SVG = '<svg viewBox="0 0 24 28"><path d="M12 27.2C10.8 25 6 22.2 3.4 19A11 11 0 1 1 20.6 19C18 22.2 13.2 25 12 27.2Z" fill="#fff"/>'
    + '<path transform="translate(4.2 4.7) scale(.65)" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" fill="#1d1f1f"/></svg>';
  async function dropPin(lngLat) {
    if (Date.now() - pinT < 700) return;               // appui long + menu contextuel : une seule fois
    pinT = Date.now();
    const { lng: lon, lat } = lngLat, id = pinT;
    pin = { id, lon, lat, name: '', label: '' };
    if (!pinMarker) { const el = document.createElement('div'); el.className = 'pin-marker'; el.innerHTML = PIN_SVG; pinMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }); }
    pinMarker.setLngLat([lon, lat]).addTo(map);
    syncPinBtn();
    $('#pinTitle').textContent = 'Point sur la carte';
    $('#pinAddr').textContent = 'Recherche de l\'adresse…';
    $('#pinCoords').textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    openSheet('pin');
    requestAnimationFrame(() => map.easeTo({ center: [lon, lat], padding: { top: 80, bottom: sheetH(), left: sheetL(), right: 0 }, duration: 400 }));
    const dist = (a, b) => Math.hypot((a[0] - lon) * 111320 * Math.cos(lat * Math.PI / 180), (a[1] - lat) * 110570);
    const [ban, ph] = await Promise.allSettled([
      fetch(`https://data.geopf.fr/geocodage/reverse?lon=${lon}&lat=${lat}&limit=1`).then(r => r.json()),
      fetch(`https://photon.komoot.io/reverse?lon=${lon}&lat=${lat}&lang=fr&limit=1`).then(r => r.json()),
    ]);
    if (!pin || pin.id !== id) return;                 // un autre point a été posé entre-temps
    const b = ban.value?.features?.[0], p = ph.value?.features?.[0];
    const bOk = b && dist(b.geometry.coordinates) < 300;
    const pp = p?.properties || {};
    // adresse : BAN si une adresse est à moins de 300 m, sinon ce que Photon trouve
    const bp = bOk ? b.properties : {};
    const addr = bOk ? [bp.name, [bp.postcode, bp.city].filter(Boolean).join(' '), 'France'].filter(Boolean).join(', ')
      : p ? [[pp.housenumber, pp.street].filter(Boolean).join(' '), [pp.postcode, pp.city].filter(Boolean).join(' '), pp.country].filter(Boolean).join(', ') : '';
    // titre : lieu nommé tout près (Photon), sinon la rue, sinon la commune
    const named = p && pp.name && dist(p.geometry.coordinates) < 80 && pp.name !== pp.street ? pp.name : '';
    pin.name = named || (bOk ? b.properties.name : '') || pp.street || pp.city || 'Point sur la carte';
    pin.label = addr || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    $('#pinTitle').textContent = pin.name;
    $('#pinAddr').textContent = addr || 'Adresse inconnue';
  }
  function clearPin() { pin = null; pinMarker?.remove(); }
  // appui long sur le tracé ou un repère (glissé en cours) : pas de repère posé
  map.on('contextmenu', e => { e.preventDefault(); if (press || rtDrag) return; dropPin(e.lngLat); });
  map.getCanvasContainer().addEventListener('contextmenu', e => e.preventDefault());
  // appui long au doigt (certains navigateurs mobiles n'envoient pas de menu contextuel)
  {
    let t = null, start = null;
    const cancel = () => { clearTimeout(t); t = null; };
    map.on('touchstart', e => {
      cancel(); if (e.originalEvent.touches.length !== 1) return;
      start = e.point; const ll = e.lngLat;
      t = setTimeout(() => { t = null; if (!rtDrag && !press) dropPin(ll); }, 550);   // pas pendant un appui sur le tracé ou un repère
    });
    map.on('touchmove', e => { if (t && (Math.abs(e.point.x - start.x) > 8 || Math.abs(e.point.y - start.y) > 8)) cancel(); });
    map.on('touchend', cancel); map.on('touchcancel', cancel); map.on('movestart', e => { if (e.originalEvent) cancel(); });
  }
  $('#btnPinNav').addEventListener('click', () => {      // trajet ouvert : ajouter ce point comme étape ; sinon : itinéraire jusqu'ici
    if (!pin) return;
    const p = { name: pin.name, label: pin.label, lon: pin.lon, lat: pin.lat };
    if (nav) { navAddStop(p); closeAll(); } else if (rt && rt.legs) { openSheet('route'); insertStop(p); } else startRoute(p);
  });
  $('#sheetPin').addEventListener('click', async e => {
    const b = e.target.closest('[data-pcopy]'); if (!b || !pin) return;
    const txt = b.dataset.pcopy === 'addr' ? $('#pinAddr').textContent : $('#pinCoords').textContent;
    try { await navigator.clipboard.writeText(txt); toast(b.dataset.pcopy === 'addr' ? 'Adresse copiée' : 'Coordonnées copiées'); } catch { toast('Copie impossible'); }
  });
  $('#btnPinBm').addEventListener('click', () => {
    if (!pin) return;
    openEditor({ id: 'b' + Date.now().toString(36), kind: 'other', icon: 'heart', name: pin.name, label: pin.label, lon: pin.lon, lat: pin.lat }, true);
  });
  $('#btnPinShare').addEventListener('click', async () => {
    if (!pin) return;
    const url = `https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lon}`;
    const text = [pin.name, pin.label].filter(Boolean).join(' · ');
    try {
      if (navigator.share) await navigator.share({ title: pin.name, text, url });
      else { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Lien copié'); }
    } catch {}
  });

  // ---------- Itinéraire : fiche « Destinations », tracé estimé, points de passage ----------
  // Moteur : GraphHopper de LaWatture (js/routage.js). Le tracé estimé ignore
  // les options du trajet (péages, autoroutes, ferries, vitesse) : profil voiture par défaut, sans
  // custom_model, donc mode rapide de GraphHopper (contraction hierarchies), étapes et points de passage
  // compris. Les options ne servent qu'au calcul de « Planifier ». Le trajet est gardé en tronçons (un par paire de points consécutifs) :
  // un changement ne recalcule que le tronçon touché, jamais tout le trajet.
  //   - glisser le tracé ou un point de passage : comme ABRP, le point blanc suit le doigt et le tracé
  //     se redessine à travers lui (une requête à la fois, sur le seul tronçon touché) ; appliqué au lâcher,
  //     relancé en pass_through seulement si le tracé fait demi-tour au point de passage.
  //   - cliquer un point de passage : retiré tout de suite, tronçon d'avant repris du cache (0 requête).
  //   - repère sur la carte : « Ajouter au trajet » insère une étape au meilleur endroit (1 requête courte).
  //   - étape (goutte blanche, comme ABRP) déplaçable comme un point de passage : le tracé la suit, appliqué au lâcher,
  //     adresse retrouvée par la Base Adresse Nationale.
  //   - « Recentrer » apparaît quand l'utilisateur a bougé la carte et ne voit plus tout le trajet.
  //   - « Planifier » : seul calcul du trajet complet.
  // Les points de passage orientent le tracé ; seules les étapes figurent dans la liste.
  var rt = null, rtDrag = null;      // var : lus par closeAll et l'appui long, déclarés plus haut
  const RT = window.LW2.routage;
  const rtCache = new Map();         // clé : points → tronçons (listes de coordonnées) du tracé estimé
  const estOpts = () => ({ limite: saved.vmax || 0 });   // tracé estimé : mode rapide GraphHopper, sans rien éviter (vitesse maximale gardée)
  const rtMk = { pts: [], label: null, ask: null };
  const IN_FRANCE = p => p && p.lng > -5.6 && p.lng < 10 && p.lat > 41 && p.lat < 51.6;
  const rtOpts = () => ({ eviterPeages: saved.avoid.includes('tolls'), eviterAutoroutes: saved.avoid.includes('highways'),
    eviterFerries: saved.avoid.includes('ferries'), limite: saved.vmax || 0 });
  const fmtDur = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
  const hav = (a, b) => { const k = Math.PI / 180, s = Math.sin((b[1] - a[1]) * k / 2) ** 2 + Math.cos(a[1] * k) * Math.cos(b[1] * k) * Math.sin((b[0] - a[0]) * k / 2) ** 2;
    return 12742e3 * Math.asin(Math.sqrt(s)); };
  const xy = p => [p.lon, p.lat];
  // messages du moteur (en anglais) → texte compréhensible
  function errMsg(e, def = 'Impossible de calculer l\'itinéraire. Réessayez.') {
    const m = (e && e.message) || '';
    if (/out of bounds/i.test(m)) return 'Un des lieux est hors de la zone couverte par le calcul d\'itinéraire.';
    if (/cannot find point|not find point|connection between locations not found|no path/i.test(m)) return 'Aucune route trouvée entre ces lieux.';
    if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Serveur d\'itinéraire injoignable : vérifiez la connexion.';
    // cause inconnue : on la montre (réponse du serveur ou erreur de l'appli), pour pouvoir la signaler
    const why = e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError ? `erreur de l'appli : ${m}` : m;
    return why && !def.includes(why) ? `${def} (${why.slice(0, 120)})` : def;
  }
  const geom = legs => legs.flatMap((l, i) => i ? l.slice(1) : l);

  // ----- Requêtes : par tronçon, avec cache -----
  const keyOf = list => list.map(p => `${p.lon.toFixed(5)},${p.lat.toFixed(5)},${p.kind || 'stop'}`).join('|');
  // découpe un tracé GraphHopper en tronçons, aux points demandés (snapped_waypoints)
  function splitLegs(path, list) {
    const c = path.points.coordinates, idx = splitIdx(path, list);
    return idx.slice(0, -1).map((a, j) => c.slice(a, idx[j + 1] + 1));
  }
  // indices (dans les coordonnées du tracé) des points demandés
  function splitIdx(path, list) {
    const c = path.points.coordinates, w = path.snapped_waypoints?.coordinates || list.map(xy);
    const idx = [0];
    for (let j = 1; j < list.length - 1; j++) {
      let k = idx[j - 1], best = Infinity;
      for (let i = idx[j - 1]; i < c.length; i++) { const d = (c[i][0] - w[j][0]) ** 2 + (c[i][1] - w[j][1]) ** 2; if (d < best) { best = d; k = i; } }
      idx.push(k);
    }
    idx.push(c.length - 1);
    return idx;
  }
  async function legsFor(list) {
    const key = keyOf(list);
    if (rtCache.has(key)) return rtCache.get(key);
    rt.nReq++;
    const path = await RT.calculer(list.map(p => ({ lat: p.lat, lng: p.lon, kind: p.kind || 'stop' })), estOpts(), 'rapide');
    const legs = splitLegs(path, list);
    rtCache.set(key, legs);
    legs.forEach((l, j) => rtCache.set(keyOf([list[j], list[j + 1]]), [l]));   // chaque tronçon resservira (retrait d'un point)
    return legs;
  }
  // demi-tour au point de jonction de deux tronçons ? (cap d'arrivée et de départ opposés, sur ~250 m)
  function uTurn(l0, l1) {
    const along = (l, back) => { let d = 0, i = back ? l.length - 1 : 0; const p0 = l[i];
      while (back ? i > 0 : i < l.length - 1) { const j = back ? i - 1 : i + 1; d += hav(l[i], l[j]); i = j; if (d > 250) break; } return [p0, l[i]]; };
    const cap = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
    const [j0, before] = along(l0, true), [j1, after] = along(l1, false);
    if (hav(before, j0) < 30 || hav(j1, after) < 30) return false;
    const d = Math.abs(((cap(before, j0) - cap(j1, after)) + 540) % 360 - 180);
    return d > 150;
  }
  // tronçons [a → via → b] : mode rapide d'abord, pass_through seulement si demi-tour
  async function legsThrough(a, via, b) {
    let legs = await legsFor([a, { ...via, kind: 'stop' }, b]);
    if (via.via && uTurn(legs[0], legs[1])) { legs = await legsFor([a, { ...via, kind: 'pass' }, b]); via.kind = 'pass'; }
    return legs;
  }

  // ----- Accroche aux routes des tuiles (sans requête) -----
  let roadLayers = null;
  map.on('style.load', () => { roadLayers = null; });
  function snapToRoad(pt) {
    roadLayers = roadLayers || map.getStyle().layers.filter(l => l['source-layer'] === 'transportation' && l.type === 'line' && !/rail|path|casing/.test(l.id)).map(l => l.id);
    const feats = map.queryRenderedFeatures([[pt.x - 22, pt.y - 22], [pt.x + 22, pt.y + 22]], { layers: roadLayers });
    let best = null;
    for (const f of feats) {
      const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
      for (const ln of lines) for (let i = 0; i < ln.length - 1; i++) {
        const a = map.project(ln[i]), b = map.project(ln[i + 1]), dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / L)) : 0;
        const q = { x: a.x + t * dx, y: a.y + t * dy }, d = Math.hypot(q.x - pt.x, q.y - pt.y);
        if (!best || d < best.d) best = { d, q };
      }
    }
    if (!best) return { ll: map.unproject(pt), road: '' };
    const names = map.queryRenderedFeatures([[best.q.x - 40, best.q.y - 40], [best.q.x + 40, best.q.y + 40]])
      .filter(f => f.sourceLayer === 'transportation_name').map(f => f.properties.ref || f.properties.name).filter(Boolean);
    return { ll: map.unproject([best.q.x, best.q.y]), road: names[0] || '' };
  }

  // ----- Calques -----
  const FC = f => ({ type: 'FeatureCollection', features: f });
  const line = (coords, k, v = -1) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: { k, v } });
  let rtData = FC([]);
  // trajet planifié : les autres variantes sont dessinées sous le tracé choisi (bleu clair), avec leur bulle d'écart
  function setLines(mainLegs, oldLegs) {
    if (nav) return;                                         // guidage : tracé dessiné par navLine()
    const P = rt?.plan, alts = P && !P.busy && !rtDrag && !oldLegs && mainLegs ? P.vars.map((v, k) => k !== P.sel && line(geom(v.legs), 'alt', k)).filter(Boolean) : [];
    // recharges (modes VE) : la trace principale ne change pas, chaque borne est rejointe par une mini trace secondaire
    const V = P && !P.busy && !rtDrag && !oldLegs && mainLegs && isEV() ? P.vars[P.sel] : null;
    const dets = V ? (V.ch || []).filter(c => c.det).map(c => line(c.det.geo, 'det')) : [];
    const T = P && !P.busy && !rtDrag && !oldLegs && mainLegs ? P.vars[P.sel] : null, cs = T?.path?.points?.coordinates;
    const tolls = T && cs ? tollParts(T).map((x, k) => line(cs.slice(x.a, x.b + 1), 'toll', P.tollSel === k ? 1 : 0)) : [];
    rtData = FC([...alts, oldLegs && line(geom(oldLegs), 'old'), ...tolls, mainLegs && line(geom(mainLegs), 'main'), ...dets].filter(Boolean));
    map.getSource('rt')?.setData(rtData);
    lineStyle(); syncPeek();
    placeLabel(mainLegs && !oldLegs ? geom(mainLegs) : null);
    placeAltTags(alts.length ? mainLegs : null);
    placeTollTags(T);
    if (!T) placeEvTags();
  }
  // couleurs de la trace principale pendant le guidage (celles du trajet planifié)
  const NAV_COL = () => mode() === 'night' ? { line: '#5f9dff', casing: '#1d2c40' } : { line: '#1f6fe5', casing: '#ffffff' };
  const DET_COL = () => mode() === 'night' ? { line: '#6fd08a', casing: '#1d2c40' } : { line: '#1f9d55', casing: '#ffffff' };
  let navDetData = { type: 'FeatureCollection', features: [] };
  map.on('style.load', () => {
    const night = mode() === 'night';
    const before = map.getLayer(CH_LAYERS[0]) ? CH_LAYERS[0] : undefined;   // bornes au-dessus du tracé
    if (!map.getSource('rt')) map.addSource('rt', { type: 'geojson', data: rtData });
    const lay = (id, src, filter, paint, layout = {}) => { if (!map.getLayer(id)) map.addLayer({ id, type: 'line', source: src, ...(filter ? { filter } : {}), paint,
      layout: { 'line-join': 'round', 'line-cap': 'round', ...layout } }, before); };
    const w = (a, b) => ['interpolate', ['linear'], ['zoom'], 5, a, 13, b];
    lay('rt-alt-casing', 'rt', ['==', ['get', 'k'], 'alt'], { 'line-color': night ? '#1d2c40' : '#ffffff', 'line-width': w(4.5, 7), 'line-opacity': .9 });
    lay('rt-alt', 'rt', ['==', ['get', 'k'], 'alt'], { 'line-color': night ? '#4d6f9e' : '#9cc0f0', 'line-width': w(2.5, 4.5) });
    lay('rt-alt-hit', 'rt', ['==', ['get', 'k'], 'alt'], { 'line-color': '#000', 'line-opacity': 0, 'line-width': 22 });
    lay('rt-done', 'rt', ['==', ['get', 'k'], 'done'], { 'line-color': night ? '#6b7375' : '#9aa3a5', 'line-width': w(4.5, 8) });   // guidage : partie parcourue
    lay('rt-old', 'rt', ['==', ['get', 'k'], 'old'], { 'line-color': night ? '#9aa3a5' : '#7b8485', 'line-width': w(2.5, 4), 'line-dasharray': [1.5, 1.6] });
    lay('rt-casing', 'rt', ['==', ['get', 'k'], 'main'], { 'line-color': night ? '#1d2c40' : '#ffffff', 'line-width': w(5, 8), 'line-opacity': .9 });
    // portions à péage : contour orange (plus large, plus clair à la portion choisie) sous le trait bleu
    lay('rt-toll', 'rt', ['==', ['get', 'k'], 'toll'], { 'line-color': ['case', ['==', ['get', 'v'], 1], night ? '#ffd08a' : '#f5b04a', night ? '#f2a93b' : '#e8901a'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 5, ['case', ['==', ['get', 'v'], 1], 9, 7], 13, ['case', ['==', ['get', 'v'], 1], 14, 11]] });
    lay('rt-line', 'rt', ['==', ['get', 'k'], 'main'], { 'line-color': night ? '#7fb2ff' : '#5b9cf2', 'line-width': w(3, 5) });
    // guidage : la trace principale est dessinée ici, en tronçons de 10 km (voir navLine / navTrail) ; la partie déjà
    // parcourue disparaît : tronçons passés masqués, tronçon en cours coupé sous la flèche (dégradé transparent → bleu)
    if (!map.getSource('nav-trace')) map.addSource('nav-trace', { type: 'geojson', lineMetrics: true, data: navTraceData });
    lay('nav-ahead-casing', 'nav-trace', ['>', ['get', 'i'], 1e9], { 'line-color': NAV_COL().casing, 'line-width': w(7.5, 11.5) });
    lay('nav-cur-casing', 'nav-trace', ['==', ['get', 'i'], -1], { 'line-width': w(7.5, 11.5), 'line-gradient': ['step', ['line-progress'], 'rgba(0,0,0,0)', 0, NAV_COL().casing] }, { 'line-cap': 'butt' });
    lay('nav-ahead', 'nav-trace', ['>', ['get', 'i'], 1e9], { 'line-color': NAV_COL().line, 'line-width': w(4.5, 8) });
    lay('nav-cur', 'nav-trace', ['==', ['get', 'i'], -1], { 'line-width': w(4.5, 8), 'line-gradient': ['step', ['line-progress'], 'rgba(0,0,0,0)', 0, NAV_COL().line] }, { 'line-cap': 'butt' });
    // détour vers une borne : trace secondaire, plus fine et pointillée, sur un liseré blanc
    lay('rt-det-casing', 'rt', ['==', ['get', 'k'], 'det'], { 'line-color': night ? '#1d2c40' : '#ffffff', 'line-width': w(4.5, 7.5), 'line-opacity': .9 });
    lay('rt-det', 'rt', ['==', ['get', 'k'], 'det'], { 'line-color': night ? '#6fd08a' : '#1f9d55', 'line-width': w(2.5, 4.2), 'line-dasharray': [1.3, 1] });
    // détour vers la borne engagé (sortie prise) ou retour après la recharge : trait plein vert
    lay('rt-deton-casing', 'rt', ['==', ['get', 'k'], 'deton'], { 'line-color': night ? '#1d2c40' : '#ffffff', 'line-width': w(6, 10), 'line-opacity': .95 });
    lay('rt-deton', 'rt', ['==', ['get', 'k'], 'deton'], { 'line-color': night ? '#6fd08a' : '#1f9d55', 'line-width': w(4, 7) });
    // guidage : détour en cours (vers la borne, puis retour), coupé sous la flèche à chaque image comme la trace principale
    if (!map.getSource('nav-det')) map.addSource('nav-det', { type: 'geojson', lineMetrics: true, data: navDetData });
    lay('nav-det-casing', 'nav-det', null, { 'line-width': w(6, 10), 'line-gradient': ['step', ['line-progress'], 'rgba(0,0,0,0)', 0, DET_COL().casing] }, { 'line-cap': 'butt' });
    lay('nav-det', 'nav-det', null, { 'line-width': w(4, 7), 'line-gradient': ['step', ['line-progress'], 'rgba(0,0,0,0)', 0, DET_COL().line] }, { 'line-cap': 'butt' });
    if (nav?.detL) nav.detL.f = -1;
    lay('rt-hit', 'rt', ['==', ['get', 'k'], 'main'], { 'line-color': '#000', 'line-opacity': 0, 'line-width': 22 });
    if (nav?.trail) { nav.trail.cur = -1; nav.trail.s = -1; }    // style rechargé (thème) : filtre et dégradé réappliqués
    lineStyle.on = null; lineStyle();
  });
  // tracé estimé : fin et bleu clair ; trajet planifié : tracé choisi épais et bleu soutenu, variantes plus visibles (comme ABRP)
  function lineStyle() {
    const on = !!rt?.plan, night = mode() === 'night';
    if (lineStyle.on === on || !map.getLayer('rt-line')) return;
    lineStyle.on = on;
    const w = (a, b) => ['interpolate', ['linear'], ['zoom'], 5, a, 13, b], P = (id, k, v) => map.setPaintProperty(id, k, v);
    P('rt-line', 'line-color', on ? (night ? '#5f9dff' : '#1f6fe5') : (night ? '#7fb2ff' : '#5b9cf2'));
    P('rt-line', 'line-width', on ? w(4.5, 8) : w(3, 5));
    P('rt-casing', 'line-width', on ? w(7.5, 11.5) : w(5, 8));
    P('rt-casing', 'line-opacity', on ? 1 : .9);
    P('rt-alt', 'line-color', night ? '#5479ad' : '#8db3ef');
    P('rt-alt', 'line-width', on ? w(3.5, 6) : w(2.5, 4.5));
    P('rt-alt-casing', 'line-width', on ? w(6, 9) : w(4.5, 7));
  }

  // ----- Marqueurs : départ, étapes, arrivée, points de passage ; étiquette « Tracé estimé » -----
  function mk(cls) { const el = document.createElement('div'); el.className = 'rt-mk ' + cls; return el; }
  // icône d'étape (comme ABRP) : goutte blanche, pictogramme de lieu noir au centre
  // (cercle de 22 px, pointe courte ; pictogramme abaissé pour paraître centré dans la bulle)
  // Même bulle blanche (comme ABRP) pour le départ, les étapes et l'arrivée ; seul le pictogramme change :
  // flèche bleue (départ), repère noir (étape), drapeau noir (arrivée).
  const BUBBLE = g => '<svg viewBox="0 0 24 28"><path d="M12 27.2C10.8 25 6 22.2 3.4 19A11 11 0 1 1 20.6 19C18 22.2 13.2 25 12 27.2Z" fill="#fff"/>' + g + '</svg>';
  const START_SVG = BUBBLE('<path transform="translate(4.8 4.6) scale(.6)" d="M12 2 4.5 20.29l.71.71L12 18l6.79 3 .71-.71z" fill="#1a73e8"/>');
  const STOP_SVG = BUBBLE('<path transform="translate(4.2 4.7) scale(.65)" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" fill="#1d1f1f"/>');
  const END_SVG = BUBBLE('<path transform="translate(4.5 4.3) scale(.6)" d="M14.4 6 14 4H5v17h2v-7h5.6l.4 2h7V6z" fill="#1d1f1f"/>');
  const CHG_SVG = BUBBLE('<path transform="translate(4.3 4.1) scale(.64)" d="M13 2 4 14h7l-1 8 9-12h-7z" fill="#1f9d55"/>');
  function chargeMarker(ll, onTap) {
    const el = document.createElement('div'); el.className = 'rt-stop rt-end rt-chg'; el.innerHTML = CHG_SVG;
    el.addEventListener('click', e => { e.stopPropagation(); onTap?.(); });
    return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(ll).addTo(map);
  }
  function placeLabel(coords) {
    if (!coords || rtDrag || rt?.plan) { rtMk.label?.remove(); return; }
    if (!rtMk.label) { const el = document.createElement('div'); el.className = 'rt-label'; el.textContent = 'Tracé estimé';
      rtMk.label = new maplibregl.Marker({ element: el, anchor: 'left', offset: [10, 0] }); }
    // sur le tracé, loin des repères (départ, étapes, arrivée) pour ne pas les masquer
    const marks = (rt?.pts || []).map(p => map.project(xy(p)));
    const at = [0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.5].map(f => coords[Math.floor(coords.length * f)])
      .find(c => { const q = map.project(c); return marks.every(m => !(m.x > q.x - 25 && m.x < q.x + 125 && Math.abs(m.y - q.y) < 45)); })   // étiquette à droite du point || coords[Math.floor(coords.length * 0.4)];
    rtMk.label.setLngLat(at).addTo(map);
  }
  function placePoints(pts = rt.pts) {
    rtMk.pts.forEach(m => m.remove()); rtMk.pts = [];
    pts.forEach((p, i) => {
      if (p.missing) return;
      if (!p.via && (i === 0 || i === pts.length - 1)) {      // départ / arrivée : même bulle, autre pictogramme
        // déplaçables comme une étape (souris : glisser ; tactile : rester appuyé puis glisser)
        const el = document.createElement('div'); el.className = 'rt-stop rt-end rt-drag'; el.innerHTML = i === 0 ? START_SVG : END_SVG;
        el.dataset.rtType = 'stop'; el.dataset.rtI = i;
        const m = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(xy(p)).addTo(map);
        el._marker = m;
        el.addEventListener('mouseenter', e => { if (!rtDrag) showTip(i === 0 ? 'Glisser pour déplacer le départ' : 'Glisser pour déplacer l\'arrivée', e.clientX, e.clientY); });
        el.addEventListener('mouseleave', hideTip);
        rtMk.pts.push(m);
        return;
      }
      if (!p.via) {                       // étape : repère noir, déplaçable
        const el = document.createElement('div'); el.className = 'rt-stop rt-drag'; el.innerHTML = STOP_SVG;
        el.dataset.rtType = 'stop'; el.dataset.rtI = i;        // glissé géré par le contrôleur plus bas (souris / appui long)
        const m = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(xy(p)).addTo(map);
        el._marker = m;
        el.addEventListener('mouseenter', e => { if (!rtDrag) showTip('Glisser pour déplacer l\'étape', e.clientX, e.clientY); });
        el.addEventListener('mouseleave', hideTip);
        rtMk.pts.push(m);
        return;
      }
      const el = mk('v rt-drag'); el.dataset.rtType = 'via'; el.dataset.rtI = i;
      const m = new maplibregl.Marker({ element: el }).setLngLat(xy(p)).addTo(map);
      el._marker = m;
      // toucher / cliquer sans glisser : retiré ; après un glissé, le clic qui suit est ignoré
      el.addEventListener('click', e => { e.stopPropagation(); if (Date.now() < noClickUntil) return; if (!rt.lock) removeVia(i); });
      el.addEventListener('mouseenter', e => { if (!rtDrag) showTip('Cliquer pour retirer', e.clientX, e.clientY); });
      el.addEventListener('mouseleave', hideTip);
      rtMk.pts.push(m);
    });
    const V = rt?.plan && !rt.plan.busy && isEV() && pts === rt.pts ? rt.plan.vars[rt.plan.sel] : null;
    (V?.ch || []).forEach(c => rtMk.pts.push(chargeMarker([c.s.lon, c.s.lat], () => openCharge(c))));
  }
  function clearMarkers() { rtMk.pts.forEach(m => m.remove()); rtMk.pts = []; rtMk.label?.remove(); }

  const tipEl = $('#rtTip');
  function showTip(text, x, y) { tipEl.textContent = text; tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px'; tipEl.classList.remove('hidden'); }
  function hideTip() { tipEl.classList.add('hidden'); }

  // ----- Fiche « Destinations » : les étapes seulement (pas les points de passage) -----
  const stopsOf = () => rt.pts.map((p, i) => ({ p, i })).filter(x => !x.p.via);
  function renderRoute() {
    const stops = stopsOf(), canDel = stops.length > 2;
    const grip = stops.length > 2 && !rt.lock;      // 3 lieux ou plus : poignée pour réordonner (avec 2, « Inverser »)
    $('#rtList').innerHTML = stops.map(({ p, i }, n) => `<div class="rt-row${grip ? ' grip' : ''}">
        ${grip ? '<span class="rt-grip" aria-label="Déplacer"><svg class="i sm"><use href="#i-grip"/></svg></span>' : ''}
        <svg class="i"><use href="#i-${p.missing ? 'search' : p.icon || 'pin'}"/></svg>
        <button class="lbl${p.missing ? ' muted' : ''}" data-rt-end="${n === 0 ? 'a' : n === stops.length - 1 ? 'b' : ''}">${esc(p.missing ? 'Choisir le départ' : p.name || p.label)}</button>
        ${canDel ? `<button class="x" data-rt-del="${i}" aria-label="Retirer l'étape"><svg class="i sm"><use href="#i-x"/></svg></button>` : ''}</div>`).join('');
    $('#rtErr').hidden = !rt.err; $('#rtErr').textContent = rt.err || '';
    // sans départ : pas de calcul, on attend que l'utilisateur le choisisse
    // pendant un calcul (jusqu'à plusieurs secondes sur un long trajet) : indicateur visible
    const missing = !!rt.pts[0].missing, need = $('#rtNeed');
    need.textContent = missing ? 'Choisissez le point de départ pour calculer le tracé.' : rt.busy ? 'Calcul du tracé estimé…' : '';
    need.classList.toggle('busy', !missing && !!rt.busy);
    need.hidden = !need.textContent;
    ['#btnRtAdd', '#btnRtSwap', '#btnRtPlan'].forEach(id => { $(id).disabled = !rt.legs; });
    syncPad();
  }
  function routeBounds() { const c = geom(rt.legs), b = new maplibregl.LngLatBounds(c[0], c[0]); c.forEach(p => b.extend(p)); return b; }
  function fitRoute() {
    if (!rt?.legs) return;
    const b = routeBounds(); rt.moved = false; showRecenter(false);
    // le marge laissée par un easeTo précédent (fiche du repère, etc.) s'ajouterait à celle-ci et décentrerait le trajet
    requestAnimationFrame(() => map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }).fitBounds(b, { padding: { top: land() ? 40 : 90, bottom: sheetH() + 30, left: sheetL() + 40, right: land() ? 80 : 40 }, duration: 600, maxZoom: 14 }));
  }
  // « Recentrer » : seulement si l'utilisateur a déplacé ou zoomé la carte ET que le trajet n'est plus entièrement visible
  // (au-dessus de la feuille). Un toucher recadre sur tout le trajet.
  const recenterBtn = $('#btnRecenter');
  function showRecenter(on) { recenterBtn.classList.toggle('hidden', !on); }
  function routeVisible() {
    const b = routeBounds(), W = map.getContainer().clientWidth, H = map.getContainer().clientHeight - sheetH(), L = sheetL();
    return [b.getNorthWest(), b.getSouthEast()].every(ll => { const p = map.project(ll); return p.x >= L && p.x <= W && p.y >= 0 && p.y <= H; });
  }
  // geste de l'utilisateur : glisser, molette, pincer (la fin d'un zoom à la molette n'a pas d'originalEvent)
  const userMoved = () => { if (rt) rt.moved = true; };
  map.on('dragstart', userMoved); map.on('wheel', userMoved);
  map.on('zoomstart', e => { if (e.originalEvent) userMoved(); });
  map.on('moveend', () => {
    if (!rt?.legs || current !== 'route') return showRecenter(false);
    if (!rt.lock && !rtDrag) placeLabel(geom(rt.legs));     // l'étiquette se replace selon le zoom, loin des repères
    showRecenter(!!rt.moved && !routeVisible());
  });
  recenterBtn.addEventListener('click', fitRoute);
  // départ par défaut : ma position si elle est connue et en France ; sinon aucun départ,
  // et aucun calcul tant que l'utilisateur ne l'a pas choisi (ligne « Choisir le départ »)
  function defaultStart() {
    if (me && IN_FRANCE(me)) return { name: 'Ma position', lon: me.lng, lat: me.lat, icon: 'locate' };
    if (me) toast('Position hors de France : choisissez le départ');
    return null;
  }
  // point d'entrée : bouton Itinéraire, résultat de recherche, favori…
  function startRoute(dest, start) {
    if (needChk(() => startRoute(dest, start))) return;
    if (rt) endRoute(false);
    const a = start || defaultStart();
    rt = { pts: [a || { missing: true, name: '', lon: 0, lat: 0 }, { name: dest.name, label: dest.label, lon: dest.lon, lat: dest.lat, icon: dest.icon }],
      legs: null, err: '', seq: 0, ask: null, nReq: 0 };
    sheets.route.classList.remove('collapsed'); openSheet('route'); renderRoute();
    if (a) return computeAll({ fit: true });
    placePoints();                                            // arrivée seule sur la carte
    requestAnimationFrame(() => map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
      .flyTo({ center: [dest.lon, dest.lat], zoom: Math.max(map.getZoom(), 9), padding: { top: 80, bottom: sheetH(), left: sheetL(), right: 0 } }));
  }
  // calcul de tout le trajet : ouverture, inversion, options, « Planifier »
  async function computeAll({ fit = false, retry = 0 } = {}) {
    if (!rt || rt.pts[0].missing) return;
    const seq = ++rt.seq; rt.err = ''; rt.busy = true; renderRoute(); placePoints();
    try {
      const legs = await legsFor(rt.pts);
      if (!rt || seq !== rt.seq) return;
      rt.busy = false; rt.legs = legs; setLines(legs); placePoints(); renderRoute();
      if (fit) fitRoute();
    } catch (e) {
      if (!rt || seq !== rt.seq) return;
      console.error('Calcul de l\'itinéraire', e);
      // échec passager (serveur occupé…) : un second essai, sans rien afficher
      if (!retry && !/aucune route|hors de la zone/i.test(errMsg(e))) { setTimeout(() => { if (rt && seq === rt.seq) computeAll({ fit, retry: 1 }); }, 900); return; }
      rt.busy = false; rt.err = errMsg(e); rt.legs = null; setLines(null); renderRoute();
    }
  }
  function endRoute(goHome = true) {
    if (nav) stopNav();                                       // nouvel itinéraire (recherche, favori…) pendant un guidage
    clearMarkers(); showRecenter(false); placeAltTags(null); closeOv();
    sheets.route.classList.remove('planned', 'expanded'); $('#rtTitle').textContent = 'Destinations';
    rt = null; rtDrag = null; setLines(null); hideTip(); updateRouteChargers();
    if (goHome) openSheet('home');
  }
  $('#btnRtBack').addEventListener('click', () => rt?.plan ? leavePlanned() : endRoute());
  $('#btnRtOptions').addEventListener('click', () => openSheet('options'));
  $('#btnRtSwap').addEventListener('click', () => { if (!rt || rt.lock || rt.pts[0].missing) return; rt.pts.reverse(); computeAll({ fit: true }); });
  // « Planifier » : calcul complet du trajet avec ses variantes (voir « Trajet planifié » plus bas)
  $('#btnRtPlan').addEventListener('click', () => { if (rt && rt.legs && !rt.lock && !needChk(() => planRoute())) planRoute(); });
  $('#btnRtAdd').addEventListener('click', () => { if (rt && rt.legs) pickAddress('Ajouter une étape', x => { openSheet('route'); insertStop(x); }, 'route'); });
  // glisser la poignée ⠿ : la ligne suit le doigt, les autres se décalent pour montrer la place d'arrivée ; au lâcher,
  // les lieux sont réordonnés (les points de passage ajoutés en glissant le tracé sont retirés) et le trajet recalculé
  $('#rtList').addEventListener('pointerdown', e => {
    const grip = e.target.closest('.rt-grip'); if (!grip || !rt || rt.lock) return;
    e.preventDefault(); e.stopPropagation();
    const items = [...$('#rtList').querySelectorAll('.rt-row')], item = grip.closest('.rt-row'), from = items.indexOf(item);
    const mids = items.map(x => { const r = x.getBoundingClientRect(); return r.top + r.height / 2; });
    const step = items.length > 1 ? mids[1] - mids[0] : item.offsetHeight;
    const y0 = e.clientY; let to = from;
    item.classList.add('dragging'); grip.setPointerCapture(e.pointerId); navigator.vibrate?.(10);
    const move = ev => {
      const dy = ev.clientY - y0, y = mids[from] + dy;
      item.style.transform = `translateY(${dy}px)`;
      to = Math.max(0, Math.min(items.length - 1, Math.round((y - mids[0]) / step)));
      items.forEach((x, i) => {
        if (x === item) return;
        const shift = from < to && i > from && i <= to ? -step : from > to && i >= to && i < from ? step : 0;
        x.style.transition = 'transform .15s'; x.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      if (to === from || !rt) return renderRoute();
      const l = stopsOf().map(x => x.p); const [m] = l.splice(from, 1); l.splice(to, 0, m);
      rt.pts = l.map(p => { const { kind, ...q } = p; return q; });
      if (rt.plan) { rt.plan = null; leavePlanned(); }
      renderRoute(); placePoints(); computeAll({ fit: true });
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  $('#rtList').addEventListener('click', e => {
    if (!rt || rt.lock) return;
    const del = e.target.closest('[data-rt-del]');
    if (del) return removeStop(+del.dataset.rtDel);
    const end = e.target.closest('[data-rt-end]'); if (!end || !end.dataset.rtEnd) return;
    const k = end.dataset.rtEnd;
    pickAddress(k === 'a' ? 'Choisir le départ' : 'Choisir l\'arrivée', x => {
      if (!rt) return;
      rt.pts[k === 'a' ? 0 : rt.pts.length - 1] = { name: x.name, label: x.label, lon: x.lon, lat: x.lat };
      openSheet('route'); computeAll({ fit: true });
    }, 'route');
  });

  // ----- Étapes : ajout au meilleur endroit (1 requête courte), retrait -----
  function bestLeg(p) {
    let best = 0, cost = Infinity;
    for (let i = 0; i < rt.pts.length - 1; i++) {
      const a = xy(rt.pts[i]), b = xy(rt.pts[i + 1]), c = hav(a, xy(p)) + hav(xy(p), b) - hav(a, b);
      if (c < cost) { cost = c; best = i; }
    }
    return best;
  }
  async function insertStop(x) {
    if (!rt || !rt.legs) return;
    const p = { name: x.name, label: x.label, lon: x.lon, lat: x.lat, icon: x.icon }, i = bestLeg(p);
    rt.busy = true; renderRoute();
    try {
      const legs = await legsThrough(rt.pts[i], p, rt.pts[i + 1]);
      rt.pts.splice(i + 1, 0, p); rt.legs.splice(i, 1, ...legs);
      setLines(rt.legs); placePoints(); if (current === 'route') fitRoute();
      toast('Étape ajoutée au trajet');
      if (rt.plan) planRoute({ keepSel: true });
    } catch (e) { toast(errMsg(e, 'Impossible d\'ajouter cette étape')); }
    finally { if (rt) { rt.busy = false; renderRoute(); } }
  }
  async function removeStop(i) {
    const pts = rt.pts, n = pts.length;
    if (i === 0 || i === n - 1) {                 // départ ou arrivée : l'étape voisine prend sa place, sans requête
      let k = i === 0 ? 1 : n - 2;
      while (pts[k].via) k += i === 0 ? 1 : -1;
      if (i === 0) { rt.pts = pts.slice(k); rt.legs = rt.legs.slice(k); } else { rt.pts = pts.slice(0, k + 1); rt.legs = rt.legs.slice(0, k); }
    } else {
      try { const [l] = await legsFor([pts[i - 1], pts[i + 1]]); rt.pts.splice(i, 1); rt.legs.splice(i - 1, 2, l); }
      catch (e) { return toast(errMsg(e, 'Impossible de retirer cette étape')); }
    }
    setLines(rt.legs); placePoints(); renderRoute();
    if (rt.plan) planRoute({ keepSel: true });
  }

  // ----- Points de passage : comme ABRP, sans bulle ni confirmation -----
  // Pendant le glissé, le point blanc suit le doigt et le tracé se redessine à travers lui :
  // une seule requête à la fois, sur le seul tronçon touché, relancée seulement si le point a bougé
  // d'au moins 30 px depuis le dernier calcul (la dernière position gagne). Au lâcher : appliqué.
  // kind 'add' : i = tronçon où l'on a attrapé le tracé ; 'move' : i = indice du point déplacé.
  // stop = true : étape (repère noir) déplacée, même comportement, adresse retrouvée au lâcher
  function viaDrag(kind, i, stop = false) {
    return { kind, i, stop, a: kind === 'add' ? i : i - 1, b: i + 1, ll: null, busy: false, last: null, parts: null, partsAt: null };
  }
  const viaPoint = ll => ({ lon: ll.lng, lat: ll.lat, via: true, kind: 'stop' });
  // points à recalculer autour du point glissé : voisin d'avant (sauf départ), point, voisin d'après (sauf arrivée)
  const segList = (d, v) => [d.a >= 0 ? rt.pts[d.a] : null, v, d.b < rt.pts.length ? rt.pts[d.b] : null].filter(Boolean);
  const bothSides = d => d.a >= 0 && d.b < rt.pts.length;
  const segLegs = (d, v) => bothSides(d) ? legsThrough(rt.pts[d.a], v, rt.pts[d.b]) : legsFor(segList(d, v));
  const dragPoint = (d, ll) => d.stop ? { ...rt.pts[d.i], lon: ll.lng, lat: ll.lat, kind: 'stop' } : viaPoint(ll);
  function withVia(d, v) { const pts = [...rt.pts]; d.kind === 'add' ? pts.splice(d.i + 1, 0, v) : pts.splice(d.i, 1, v); return pts; }
  function withParts(d, parts) { const legs = [...rt.legs]; legs.splice(Math.max(0, d.a), d.kind === 'add' ? 1 : bothSides(d) ? 2 : 1, ...parts); return legs; }
  async function viaLive(d) {
    if (d.busy || !d.ll || !rt) return;
    const p = map.project(d.ll);
    if (d.last && Math.hypot(p.x - d.last.x, p.y - d.last.y) < 30) return;
    d.busy = true; d.last = p;
    const ll = d.ll, v = dragPoint(d, ll);
    try {
      const parts = await legsFor(segList(d, v));
      if (rt && rtDrag === d) { d.parts = parts; d.partsAt = ll; setLines(withParts(d, parts)); rtMk.label?.remove(); }
    } catch {}
    d.busy = false;
    if (rtDrag === d && d.ll !== ll) viaLive(d);
  }
  async function viaDrop(d) {
    if (!rt || !rt.legs || !d.ll) return;
    const v = dragPoint(d, d.ll), pts = withVia(d, v), seq = ++rt.seq;
    rt.lock = true; rt.busy = true; renderRoute(); placePoints(pts);
    const where = d.stop ? revGeo(v.lon, v.lat) : null;          // adresse de l'étape (BAN, pas le moteur)
    try {
      let parts;
      const leg = rt.legs[d.a], near = d.kind === 'add' && leg.reduce((m, c, k) => { const x = hav(c, xy(v)); return x < m.d ? { d: x, k } : m; }, { d: Infinity, k: 0 });
      if (near && near.d < 30 && near.k > 0 && near.k < leg.length - 1) parts = [leg.slice(0, near.k + 1), leg.slice(near.k)];   // déjà sur le tracé : 0 requête
      else if (d.parts && d.partsAt && Math.hypot(map.project(d.partsAt).x - map.project(d.ll).x, map.project(d.partsAt).y - map.project(d.ll).y) < 8) {
        parts = d.parts; v.lon = d.partsAt.lng; v.lat = d.partsAt.lat;                                                         // déjà calculé pendant le glissé
        if (bothSides(d) && uTurn(parts[0], parts[1])) parts = await legsThrough(rt.pts[d.a], v, rt.pts[d.b]);
      } else parts = await segLegs(d, v);
      if (where) { const w = await where; v.name = w.name; v.label = w.label; v.icon = undefined; }
      if (!rt || seq !== rt.seq) return;
      rt.legs = withParts(d, parts); rt.pts = pts;
    } catch (e) { if (rt) toast(errMsg(e, !d.stop ? 'Impossible de passer par ce point' : d.a < 0 ? 'Impossible de déplacer le départ' : d.b >= rt.pts.length ? 'Impossible de déplacer l\'arrivée' : 'Impossible de déplacer cette étape')); }
    if (!rt) return;
    rt.lock = false; rt.busy = false; setLines(rt.legs); placePoints(); renderRoute();
    if (rt.plan) planRoute({ keepSel: true });
  }
  // clic sur un point de passage : retiré tout de suite ; tronçon d'avant repris du cache (0 requête le plus souvent)
  async function removeVia(i) {
    rt.lock = true;
    try {
      const [l] = await legsFor([rt.pts[i - 1], rt.pts[i + 1]]);
      if (rt) { rt.pts.splice(i, 1); rt.legs.splice(i - 1, 2, l); }
    } catch (e) { toast(errMsg(e, 'Impossible de retirer ce point')); }
    if (!rt) return;
    rt.lock = false; hideTip(); setLines(rt.legs); placePoints(); renderRoute();
    if (rt.plan) planRoute({ keepSel: true });
  }
  // adresse d'un point : BAN (adresse proche), sinon Photon (rue ou commune, utile en pleine campagne)
  async function revGeo(lon, lat) {
    try {
      const p = (await (await fetch(`https://data.geopf.fr/geocodage/reverse?lon=${lon}&lat=${lat}&limit=1`)).json()).features?.[0]?.properties;
      if (p) return { name: p.name || p.city, label: [p.name, [p.postcode, p.city].filter(Boolean).join(' '), 'France'].filter(Boolean).join(', ') };
    } catch {}
    try {
      const p = (await (await fetch(`https://photon.komoot.io/reverse?lon=${lon}&lat=${lat}&lang=fr&limit=1`)).json()).features?.[0]?.properties;
      if (p) {
        const named = p.osm_value !== 'postcode' && p.name && p.name !== p.city ? p.name : '';
        const street = [p.housenumber, p.street].filter(Boolean).join(' ') || named;
        const city = p.city || p.town || p.village || p.county || '';
        const pc = p.postcode || (p.osm_value === 'postcode' ? p.name : '');
        if (street || city) return { name: street || city, label: [street, [pc, city].filter(Boolean).join(' '), p.country].filter(Boolean).join(', ') };
      }
    } catch {}
    return { name: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, label: `${lat.toFixed(5)}, ${lon.toFixed(5)}` };
  }

  function legAt(ll) {
    let best = Infinity, leg = 0;
    rt.legs.forEach((l, j) => l.forEach(c => { const d = (c[0] - ll.lng) ** 2 + (c[1] - ll.lat) ** 2; if (d < best) { best = d; leg = j; } }));
    return leg;
  }
  // ----- Glisser le tracé, un point de passage ou une étape -----
  // Souris : le glissé commence tout de suite. Tactile : rester appuyé ~0,45 s sur le tracé ou le repère,
  // le téléphone vibre et le repère se soulève ; on glisse sans lever le doigt et on relâche à l'endroit
  // voulu. Un doigt qui bouge avant la vibration fait défiler la carte, comme d'habitude. En tactile, le
  // repère est tenu un peu au-dessus du doigt pour rester visible.
  const PRESS_MS = 450, LIFT = 40;
  let press = null, noClickUntil = 0;
  function pressTarget(e) {
    const el = e.originalEvent.target.closest?.('.rt-drag');
    if (el) return { type: el.dataset.rtType, i: +el.dataset.rtI, el, marker: el._marker };
    if (map.getLayer('rt-hit') && map.queryRenderedFeatures(e.point, { layers: ['rt-hit'] }).length) return { type: 'line', leg: legAt(e.lngLat) };
    return null;
  }
  function pressStart(e, touch) {
    if (!rt || !rt.legs || rt.lock || rtDrag) return;
    if (touch && e.originalEvent.touches.length !== 1) return;
    const tgt = pressTarget(e); if (!tgt) return;
    if (!touch) e.preventDefault();                      // souris : pas de déplacement de la carte
    press = { tgt, touch, start: e.point, active: !touch, moved: false, timer: null };
    if (touch) press.timer = setTimeout(() => pressActivate(press), PRESS_MS);
    hideTip();
  }
  function pressActivate(p) {
    if (press !== p || !rt) return;
    p.active = true; p.timer = null;
    navigator.vibrate?.(35);                              // pas de vibration sur iPhone : le repère se soulève quand même
    map.dragPan.disable(); map.touchZoomRotate.disable();
    const t = p.tgt;
    rtDrag = t.type === 'line' ? viaDrag('add', t.leg) : viaDrag('move', t.i, t.type === 'stop');
    if (t.el) t.el.classList.add('lifted');
    else { rtDrag.ghost = new maplibregl.Marker({ element: mk('v lifted') }).setLngLat(map.unproject(p.start)).addTo(map); }
    rtMk.label?.remove();
  }
  function pressMove(e) {
    const p = press; if (!p) return;
    const dist = Math.hypot(e.point.x - p.start.x, e.point.y - p.start.y);
    if (!p.active) { if (dist > 10) pressEnd(true); return; }      // le doigt a bougé avant la vibration : la carte défile
    if (!rtDrag) {                                                  // souris : le glissé démarre après 6 px
      if (dist < 6) return;
      const t = p.tgt;
      rtDrag = t.type === 'line' ? viaDrag('add', t.leg) : viaDrag('move', t.i, t.type === 'stop');
      if (!t.el) rtDrag.ghost = new maplibregl.Marker({ element: mk('v') }).setLngLat(e.lngLat).addTo(map);
      rtMk.label?.remove(); map.getCanvas().style.cursor = 'grabbing';
    }
    p.moved = true;
    const pt = p.touch ? new maplibregl.Point(e.point.x, e.point.y - LIFT) : e.point;
    const ll = p.tgt.type === 'stop' ? map.unproject(pt) : snapToRoad(pt).ll;    // tracé et points de passage : accrochés à la route
    rtDrag.ll = ll;
    (p.tgt.marker || rtDrag.ghost)?.setLngLat(ll);
    viaLive(rtDrag);
  }
  function pressEnd(cancel = false) {
    const p = press; if (!p) return;
    press = null; clearTimeout(p.timer);
    map.dragPan.enable(); map.touchZoomRotate.enable(); map.getCanvas().style.cursor = '';
    p.tgt.el?.classList.remove('lifted');
    const d = rtDrag; if (!d) return;
    rtDrag = null; noClickUntil = Date.now() + 400;
    if (cancel || !p.moved || !rt || !d.ll) {             // pas de déplacement : on remet tout en place
      d.ghost?.remove(); if (rt?.legs) { setLines(rt.legs); placePoints(); } return;
    }
    viaDrop(d).finally(() => d.ghost?.remove());
  }
  map.on('mousedown', e => pressStart(e, false));
  map.on('touchstart', e => pressStart(e, true));
  map.on('mousemove', pressMove); map.on('touchmove', pressMove);
  map.on('mouseup', () => pressEnd()); map.on('touchend', () => pressEnd()); map.on('touchcancel', () => pressEnd(true));
  addEventListener('mouseup', () => pressEnd());
  map.on('mousemove', 'rt-hit', e => { if (!rtDrag && rt && !rt.lock && !e.originalEvent.target.closest?.('.rt-mk, .rt-stop')) {
    map.getCanvas().style.cursor = 'grab'; showTip('Faire glisser pour changer d\'itinéraire', e.originalEvent.clientX, e.originalEvent.clientY); } });
  map.on('mouseleave', 'rt-hit', () => { if (!rtDrag) { map.getCanvas().style.cursor = ''; hideTip(); } });

  // ----- Fiche Destinations repliable -----
  // Glisser la poignée ou l'en-tête vers le bas replie la fiche (il ne reste que l'en-tête, la carte se
  // libère) ; vers le haut, elle se déplie. Un simple toucher sur la poignée bascule.
  {
    const sheet = sheets.route; let drag = null;
    const setCollapsed = on => { sheet.classList.toggle('collapsed', on); syncPad(); };
    const down = e => {
      if (e.button > 0 || e.target.closest('button')) return;
      drag = { y: e.clientY, dy: 0, id: e.pointerId };
      sheet.classList.add('dragging'); e.currentTarget.setPointerCapture?.(e.pointerId);
    };
    const move = e => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.dy = e.clientY - drag.y;
      const max = sheet.offsetHeight - 90;                       // la fiche suit le doigt (vers le bas surtout)
      sheet.style.transform = `translateY(${Math.max(-24, Math.min(max, sheet.classList.contains('collapsed') ? drag.dy / 4 : drag.dy))}px)`;
    };
    const up = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = drag.dy; drag = null;
      sheet.classList.remove('dragging'); sheet.style.transform = '';
      const pl = sheet.classList.contains('planned'), col = sheet.classList.contains('collapsed'), ex = sheet.classList.contains('expanded');
      if (dy > 40) { if (pl && ex) setExpanded(false); else setCollapsed(true); }
      else if (dy < -30) { if (col) setCollapsed(false); else if (pl) setExpanded(true); }
      else if (Math.abs(dy) < 6 && e.currentTarget.id === 'rtGrip') onTap(() => { if (col) setCollapsed(false); else if (pl) setExpanded(!ex); else setCollapsed(true); });
    };
    for (const z of [$('#rtGrip'), $('#rtHead')]) {
      z.addEventListener('pointerdown', down); z.addEventListener('pointermove', move);
      z.addEventListener('pointerup', up); z.addEventListener('pointercancel', up);
    }
  }

  // ---------- Trajet planifié (après « Planifier ») ----------
  // Variantes GraphHopper (rapide, sans péage, plus courte, autres couloirs : voir routage.js), dédoublonnées,
  // triées par durée, 3 au plus. Fiche repliée : une carte par variante, on glisse pour changer ; sur la carte,
  // la variante choisie en bleu, les autres en bleu clair avec une bulle d'écart (toucher = choisir).
  // Fiche dépliée : frise des étapes (heures de passage, durée et routes de chaque tronçon), Bornes sur le
  // trajet, Variantes, Enregistrer, Partager. Toucher le départ ou une étape : heure de départ, durée d'arrêt.
  // Pas de véhicule pour l'instant : ni consommation ni % de batterie.
  const PL_MAX = 3, CORRIDOR = 5000;
  const fmtLong = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m / 60} h`; };
  const fmtKm = m => `${Math.round(m / 1000).toLocaleString('fr-FR')} km`;
  const hhmm = t => { const d = new Date(t), h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? h : d.toLocaleDateString('fr-FR', { weekday: 'short' }) + ' ' + h; };
  const roundUp = (t, m = 15) => Math.ceil(t / (m * 60000)) * m * 60000;
  const stopIdx = () => rt.pts.map((p, i) => p.via ? -1 : i).filter(i => i >= 0);
  const subOf = p => (p.label || '').split(',').map(t => t.trim()).filter(t => t && t !== p.name && t !== 'France').slice(0, 2).join(', ');
  const curVar = () => rt.plan.vars[rt.plan.sel];

  // variante : tronçons, durée et distance par tronçon (instructions GraphHopper), routes empruntées (street_ref), péages
  function makeVar(id, path) {
    const c = path.points.coordinates, idx = splitIdx(path, rt.pts), n = idx.length - 1;
    const legs = idx.slice(0, -1).map((a, j) => c.slice(a, idx[j + 1] + 1));
    const legOf = k => { let j = 0; while (j < n - 1 && k >= idx[j + 1]) j++; return j; };
    const T = Array(n).fill(0), D = Array(n).fill(0);
    if (path.instructions?.length) for (const ins of path.instructions) { const j = legOf(ins.interval[0]); T[j] += ins.time; D[j] += ins.distance; }
    else legs.forEach((l, j) => { D[j] = l.reduce((m, q, k) => k ? m + hav(l[k - 1], q) : 0, 0); T[j] = path.time * D[j] / (path.distance || 1); });
    const refs = Array.from({ length: n }, () => new Map());
    for (const [a, b, ref] of path.details?.street_ref || []) {
      if (!ref) continue;
      let len = 0; for (let k = a; k < b; k++) len += hav(c[k], c[k + 1]);
      const m = refs[legOf(a)]; m.set(ref, (m.get(ref) || 0) + len);
    }
    const toll = (path.details?.toll || []).some(([, , v]) => v && !/^no$/i.test(v));
    return { id, legs, T, D, refs, toll, idx, time: path.time, dist: path.distance, path };     // path : tracé complet, pour le guidage
  }
  // routes principales d'un ensemble de tronçons (les plus longues d'abord ; > 3 km)
  function topRefs(maps, k = 2) {
    const m = new Map(); maps.forEach(x => x.forEach((v, r) => m.set(r, (m.get(r) || 0) + v)));
    return [...m].filter(x => x[1] > 3000).sort((a, b) => b[1] - a[1]).slice(0, k).map(x => x[0]);
  }
  // heures de passage : départ (maintenant ou heure choisie), puis chaque étape (arrêt « Rester… » ou « Partir à… »)
  // modes VE : batterie prévue à chaque étape (x.soc) ; recharges (out.ch) : détour et durée de charge décalent les heures
  function schedule(v) {
    const si = stopIdx(), out = []; let t = rt.depAt || Date.now();
    const ev = isEV(), R = ev ? vR(v) : null, chs = ev ? (v.ch || []) : [];
    const dOf = i => R.cum[Math.min(R.n - 1, v.idx[i])], tOf = d => GD.pointAt(R, d).t * 1000;
    let soc = socStart, pos = 0;
    out.ch = []; out.zero = null;
    // consommation de a à b sur le tracé, plus m mètres de détour
    const use = (a, b, m = 0) => { const s0 = soc; soc -= pctR(R, a, b) + pctOff(m); if (s0 > 0 && soc <= 0 && out.zero == null) out.zero = Math.min(b, dAfter(R, a, s0)); };
    si.forEach((i, kk) => {
      const p = rt.pts[i];
      if (!kk) { out.push({ i, p, arr: null, dep: t, soc }); return; }
      let T = 0, D = 0; const refs = [];
      for (let j = si[kk - 1]; j < i; j++) { T += v.T[j]; D += v.D[j]; refs.push(v.refs[j]); }
      let extra = 0, x0 = null;
      if (ev) {
        const a = dOf(si[kk - 1]), b = dOf(i);
        for (const c of chs) {
          if (c.d < a || c.d >= b) continue;
          const half = (c.det ? c.det.extraD : 2 * c.off) / 2, halfT = (c.det ? c.det.extraT : 2 * c.off / 14) * 500;
          const arr = t + (tOf(c.d) - tOf(a)) + extra + halfT;
          use(pos, c.d, half);
          const socA = soc, socB = Math.max(Math.round(socA), c.socB), min = socB > socA ? chargeMin(socA, socB, c.s.kw) : 0;
          const pause = rt.chPause?.get(c.s.id) || 0;           // pause en plus de la recharge (fiche de la recharge)
          out.ch.push({ c, leg: kk, arr, dep: arr + (min + pause) * 60000, socA, socB, min, pause });
          soc = socB; pos = c.d; use(c.d, c.d, half); extra += 2 * halfT + (min + pause) * 60000;
        }
        use(pos, b); pos = b; x0 = soc;
      }
      const arr = t + T + extra; let dep = arr;
      if (kk < si.length - 1 && p.stay) dep = p.stay.mode === 'stay' ? arr + p.stay.min * 60000 : p.stay.mode === 'at' ? Math.max(arr, p.stay.at) : arr;
      out.push({ i, p, arr, dep, legT: T, legD: D, via: topRefs(refs), soc: x0 });
      t = dep;
    });
    return out;
  }

  // tracés de tronçons successifs → un seul tracé GraphHopper (coordonnées, instructions, détails, points demandés)
  function mergePaths(list) {
    const c = [], ins = [], det = { street_ref: [], toll: [], max_speed: [] }, wp = [];
    let time = 0, distance = 0;
    list.forEach((p, j) => {
      const off = c.length ? c.length - 1 : 0, pc = p.points.coordinates;
      c.push(...(j ? pc.slice(1) : pc));
      (p.instructions || []).forEach(x => ins.push({ ...x, interval: [x.interval[0] + off, x.interval[1] + off] }));
      for (const k of ['street_ref', 'toll', 'max_speed']) (p.details?.[k] || []).forEach(([a, b, v]) => det[k].push([a + off, b + off, v]));
      const w = p.snapped_waypoints?.coordinates || [pc[0], pc[pc.length - 1]];
      wp.push(...(j ? w.slice(1) : w));
      time += p.time; distance += p.distance;
    });
    return { time, distance, points: { coordinates: c }, instructions: ins, details: det, snapped_waypoints: { coordinates: wp } };
  }
  async function planRoute({ keepSel = false } = {}) {
    askVehOnce();
    if (!rt || !rt.legs || rt.pts[0].missing) return;
    const seq = ++rt.seq, prev = rt.plan?.vars?.[rt.plan.sel]?.id;
    // anciennes variantes gardées pendant le calcul seulement si elles ont encore les mêmes points
    const old = rt.plan?.vars?.length && rt.plan.vars[0].legs.length === rt.pts.length - 1 ? rt.plan.vars : [];
    rt.plan = { vars: old, sel: old.length ? rt.plan.sel : 0, busy: true };
    enterPlanned(); setLines(rt.legs); renderPlan();
    try {
      rt.nReq++;
      const pts = rt.pts.map(x => ({ lat: x.lat, lng: x.lon, kind: x.kind || 'stop' }));
      // avec des étapes, GraphHopper ne propose pas d'autres couloirs (alternative_route : 2 points seulement) :
      // on les demande tronçon par tronçon, puis chaque autre couloir remplace son tronçon dans le trajet le plus rapide
      // (pas en réglages flexibles : variantes() ne renverrait qu'une trace par tronçon, donc aucune alternative)
      const multi = pts.length > 2 && pts.length <= 6 && !rt.pts.some(x => x.via) && !RT.flexible(pts, rtOpts());
      // le tracé estimé (mode rapide, sans les options du trajet) figure toujours parmi les variantes :
      // avec « Éviter les péages » activé, il serait sinon absent dès qu'il prend une autoroute à péage
      const { limite, ...avoid } = rtOpts(), withOpts = Object.values(avoid).some(Boolean);
      const [res, perLeg, est] = await Promise.all([RT.variantes(pts, rtOpts()),
        multi ? Promise.all(pts.slice(0, -1).map((a, j) => RT.variantes([a, pts[j + 1]], rtOpts()).catch(() => []))) : null,
        withOpts ? RT.calculer(pts, estOpts(), 'rapide').catch(() => null) : null]);
      if (!rt || seq !== rt.seq) return;
      const all = res.map(r => ({ id: r.id, path: r.path }));
      if (est) all.push({ id: 'estime', path: est });
      if (perLeg && perLeg.every(l => l.length)) {
        const base = perLeg.map(l => l.reduce((m, r) => r.path.time < m.time ? r.path : m, l[0].path));
        perLeg.forEach((l, j) => l.forEach((r, n) => { if (r.path !== base[j]) all.push({ id: `t${j}-${n}`, path: mergePaths(base.map((b, k) => k === j ? r.path : b)) }); }));
      }
      let vars = all.map(r => makeVar(r.id, r.path)).sort((a, b) => a.time - b.time);
      const same = (v, w) => Math.abs(w.dist - v.dist) < Math.max(500, v.dist * .01) && Math.abs(w.time - v.time) < 90000;
      const E = vars.find(v => v.id === 'estime');
      // une variante identique au tracé estimé : on garde l'estimé, qui respecte alors les options
      if (E) { E.ok = vars.some(v => v !== E && same(v, E)); vars = vars.filter(v => v === E || !same(v, E)); }
      vars = vars.filter((v, k) => !vars.slice(0, k).some(w => same(v, w)));
      if (E) { const o = vars.filter(v => v !== E).slice(0, PL_MAX - 1); vars = [...o, E].sort((a, b) => a.time - b.time); }
      else vars = vars.slice(0, PL_MAX);
      // choix par défaut : la plus rapide qui respecte les options (le tracé estimé les ignore)
      const def = Math.max(0, vars.findIndex(v => v.id !== 'estime' || v.ok));
      const sel = keepSel && vars.some(v => v.id === prev) ? vars.findIndex(v => v.id === prev) : def;
      rt.plan = { vars, sel, busy: false };
      applyVar(sel, { fit: !keepSel });
    } catch (e) {
      if (!rt || seq !== rt.seq) return;
      toast(errMsg(e)); rt.plan = null; leavePlanned();
    }
  }
  function enterPlanned() {
    const el = sheets.route;
    if (!el.classList.contains('planned')) { el.classList.remove('collapsed', 'expanded'); el.classList.add('planned'); }
    const last = rt.pts[rt.pts.length - 1];
    $('#rtTitle').textContent = last.name || 'Trajet';
  }
  function leavePlanned() {
    if (!rt) return;
    rt.plan = null; rt.seq++; closeOv(); updateRouteChargers();
    sheets.route.classList.remove('planned', 'expanded', 'collapsed'); $('#rtTitle').textContent = 'Destinations';
    setLines(rt.legs); placePoints(); renderRoute(); fitRoute();
  }
  function setExpanded(on) {
    sheets.route.classList.toggle('expanded', on); syncPad(); syncPeek();
    // carrousel masqué pendant que la fiche était dépliée : on le remet sur la variante choisie, sans animation
    if (!on && rt?.plan) requestAnimationFrame(() => carGo(rt.plan.sel, true));
    if (!on && rt?.legs && !routeVisible()) setTimeout(fitRoute, 300);
  }
  // choisir une variante : tracé, bulles, carrousel, frise, liste des bornes
  function applyVar(k, { fit = false, scroll = true } = {}) {
    const P = rt?.plan; if (!P || !P.vars[k]) return;
    P.sel = k; P.tollSel = null; rt.legs = P.vars[k].legs.slice(); chargesAll();
    setLines(rt.legs); placePoints(); renderPlan({ scroll }); updateRouteChargers();
    if (fit) fitRoute(); else if (!sheets.route.classList.contains('expanded') && !routeVisible()) fitRoute();
    if (current === 'chargers' && chMode?.route) renderCards();
  }

  // ----- Péages : portions payantes du tracé choisi et estimation du prix -----
  // GraphHopper indique seulement si chaque tronçon est payant (details.toll) et sa route (details.street_ref). Tarifs
  // par route (voiture, classe 1) dans synthese_par_route.csv, repris de LaWatture_beta :
  //  - « lineaire » : km × cout_km de la route ;
  //  - « forfait » (tunnels, ponts, viaducs, barrières uniques) : cout_total, compté une fois par passage continu sur la route.
  // Route absente du fichier (ou fichier pas encore chargé) : km × TOLL_DEF. Affiché « ≈ », arrondi à l'euro supérieur.
  const TOLL_DEF = .105;
  const eurUp = x => Math.max(1, Math.ceil(x - 1e-6)) + ' €';
  const tollNorm = s => String(s || '').toUpperCase().replace(/\s+/g, '');
  let tollTab = null;                 // Map route normalisée → { km, total, forfait, ouvrage }, null tant que non chargé
  fetch('synthese_par_route.csv').then(r => r.ok ? r.text() : Promise.reject(r.status)).then(txt => {
    const L = txt.trim().split(/\r?\n/), h = L[0].split(';').map(x => x.trim()), m = new Map();
    const iN = h.indexOf('numero_route'), iK = h.indexOf('cout_km'), iT = h.indexOf('cout_total'), iY = h.indexOf('type_tarif'), iO = h.indexOf('ouvrage_identifie');
    for (const l of L.slice(1)) {
      const c = l.split(';').map(x => x.trim()), num = c[iN];
      if (!num || num.includes('/')) continue;               // « A40/A42 » : raccords entre deux routes, ignorés
      const km = parseFloat(c[iK]), total = parseFloat(c[iT]);
      if (isNaN(km)) continue;
      m.set(tollNorm(num), { km, total: isNaN(total) ? 0 : total, forfait: c[iY]?.toLowerCase() === 'forfait' && !isNaN(total), ouvrage: c[iO] || '' });
    }
    tollTab = m;
    // trajet déjà calculé avec le tarif par défaut : on recalcule ses péages
    for (const v of rt?.plan?.vars || []) delete v.tolls;
    if (rt?.plan?.vars?.length && rt.legs) { setLines(rt.legs); renderPlan({ scroll: false }); }
  }).catch(() => { tollTab = new Map(); });
  // tarif d'un street_ref (« A 6;E 15 » : on essaie chaque numéro)
  const tollTarif = ref => {
    if (!tollTab) return null;
    for (const r of String(ref || '').split(/[;,]/)) { const t = tollTab.get(tollNorm(r)); if (t) return { ref: r.trim(), ...t }; }
    return null;
  };
  // portions payantes : tronçons « toll » contigus (trous de moins de 3 km comblés), au moins 1 km
  function tollParts(v) {
    if (v.tolls) return v.tolls;
    const p = v.path, R = vR(v), N = R.n - 1, refs = p?.details?.street_ref || [], parts = [];
    const segs = (p?.details?.toll || []).filter(([, , x]) => x && !/^no$/i.test(x)).map(([a, b]) => [Math.min(a, N), Math.min(b, N)]).sort((x, y) => x[0] - y[0]);
    for (const [a, b] of segs) { const l = parts[parts.length - 1]; if (l && R.cum[a] - R.cum[l.b] < 3000) l.b = Math.max(l.b, b); else parts.push({ a, b }); }
    const refAt = i => { for (const [a, b, r] of refs) if (i >= a && i < b) return r || ''; return ''; };
    const res = parts.map(x => ({ ...x, da: R.cum[x.a], db: R.cum[x.b] })).filter(x => x.db - x.da > 1000).map(x => {
      // coût : morceaux payants de la portion, découpés aux changements de route
      const w = new Map(), ouvr = [];
      let eur = 0, last = null;
      for (const [a0, b0] of segs) {
        const a = Math.max(a0, x.a), b = Math.min(b0, x.b); if (b <= a) continue;
        const cut = new Set([a, b]);
        for (const [s, e] of refs) { if (s > a && s < b) cut.add(s); if (e > a && e < b) cut.add(e); }
        const pts = [...cut].sort((m, n) => m - n);
        for (let j = 0; j < pts.length - 1; j++) {
          const s = pts[j], e = pts[j + 1], d = R.cum[e] - R.cum[s], r = refAt(s), t = tollTarif(r);
          const k = t?.ref || String(r).split(/[;,]/)[0].trim();
          if (k) w.set(k, (w.get(k) || 0) + d);
          if (t?.forfait) { if (last !== t.ref) { eur += t.total; if (t.ouvrage && !ouvr.includes(t.ouvrage)) ouvr.push(t.ouvrage); } }
          else eur += d / 1000 * (t ? t.km : TOLL_DEF);
          last = t?.ref || null;
        }
        if (b0 < x.b) last = null;          // sortie du péage entre deux tronçons payants : un forfait sera recompté
      }
      const ref = [...w].sort((m, n) => n[1] - m[1])[0]?.[0] || '', km = (x.db - x.da) / 1000;
      return { ...x, ref, km, eur, ouvrage: ouvr.join(', '), ll: GD.pointAt(R, x.da).ll, from: null, to: null };
    });
    if (tollTab) v.tolls = res;             // en cache seulement avec les vrais tarifs
    return res;
  }
  const tollSum = v => tollParts(v).reduce((t, x) => t + x.eur, 0);
  const tollKm = (v, a, b) => tollParts(v).reduce((t, x) => t + Math.max(0, Math.min(b, x.db) - Math.max(a, x.da)), 0);
  // noms des entrées / sorties (géocodage inverse, une fois par portion), pour la liste de la fiche
  const tollCity = new Map();
  function tollNames(v) {
    // nom de commune seulement (jamais un numéro ou des coordonnées) : commune qui contient le point (geo.api.gouv.fr,
    // répond aussi en pleine campagne, contrairement au géocodage d'adresses), sinon Photon (hors de France) ;
    // chaque appel limité à 4 s, résultats gardés par point arrondi (~100 m)
    const ok = t => t && !/^[\d\s.,°-]+$/.test(t) ? t : '';
    const get = async u => { const ac = new AbortController(), t = setTimeout(() => ac.abort(), 4000);
      try { return await (await fetch(u, { signal: ac.signal })).json(); } finally { clearTimeout(t); } };
    const R = vR(v), city = async d => {
      const [lon, lat] = GD.pointAt(R, d).ll, key = lon.toFixed(3) + ',' + lat.toFixed(3);
      if (tollCity.has(key)) return tollCity.get(key);
      let c = '';
      try { c = ok((await get(`https://geo.api.gouv.fr/communes?lon=${lon}&lat=${lat}&fields=nom&format=json`))?.[0]?.nom); } catch {}
      if (!c) try { const p = (await get(`https://photon.komoot.io/reverse?lon=${lon}&lat=${lat}&lang=fr&limit=1`)).features?.[0]?.properties; c = ok(p?.city || p?.town || p?.village || p?.county); } catch {}
      if (c) tollCity.set(key, c);
      return c;
    };
    tollParts(v).forEach(x => {
      if (x.from !== null) return;
      x.from = ''; x.to = '';
      Promise.all([city(x.da), city(x.db)]).then(([f, t]) => { x.from = f; x.to = t; if (rt?.plan?.vars?.[rt.plan.sel] === v) renderToll(); }).catch(() => {});
    });
  }
  // bulles de prix : au début de chaque portion payante (x.ll) ; masquables dans les Options du trajet (drv.tolls)
  let tollTags = [];
  const tollInfo = x => `${x.ref || 'Péage'} · ${Math.round(x.km)} km · ≈ ${eurUp(x.eur)}`;
  function placeTollTags(v) {
    tollTags.forEach(m => m.remove()); tollTags = [];
    if (!v || !drv.tolls) return;
    tollParts(v).forEach((x, k) => {
      if (x.km < 3) return;
      const el = document.createElement('div'); el.className = 'rt-toll-tag' + (!nav && rt?.plan?.tollSel === k ? ' sel' : '');
      el.textContent = eurUp(x.eur);
      el.addEventListener('click', e => { e.stopPropagation(); nav ? toast(tollInfo(x)) : selectToll(k, true); });
      // au-dessus du tracé (pointe vers la route) ; les bulles d'écart des variantes sont en dessous : jamais superposées
      tollTags.push(new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -3] }).setLngLat(x.ll).addTo(map));
    });
  }
  // guidage : péages de la trace principale en cours ; sinon ceux de la variante choisie
  function refreshTollTags() { const P = rt?.plan; placeTollTags(nav ? nav.base : P && !P.busy ? P.vars[P.sel] : null); }
  // une portion choisie (bulle ou ligne de la liste) : mise en avant, carte cadrée dessus ; re-toucher la désélectionne
  function selectToll(k, fromMap = false) {
    const P = rt?.plan; if (!P) return;
    P.tollSel = P.tollSel === k ? null : k;
    setLines(rt.legs); renderToll();
    const v = P.vars[P.sel], x = tollParts(v)[k], cs = v.path?.points?.coordinates;
    if (P.tollSel != null && x && cs) {
      const seg = cs.slice(x.a, x.b + 1), b = seg.reduce((B, c) => B.extend(c), new maplibregl.LngLatBounds(seg[0], seg[0]));
      map.fitBounds(b, { padding: { top: 90, left: 50, right: 50, bottom: (sheets.route.offsetHeight || 300) + 30 }, duration: 600, maxZoom: 12 });
      if (fromMap) toast(tollInfo(x));
    }
  }
  function renderToll() {
    const P = rt?.plan, v = P?.vars?.[P.sel], el = $('#plToll'); if (!el) return;
    const parts = v && !P.busy ? tollParts(v) : [];
    if (!parts.length) { el.innerHTML = ''; return; }
    tollNames(v);
    const tot = v.dist || vR(v).total, paid = parts.reduce((t, x) => t + x.km, 0);
    let bar = '', pos = 0;
    for (const x of parts) { if (x.da > pos) bar += `<i style="flex:${x.da - pos}"></i>`; bar += `<i class="on" style="flex:${x.db - x.da}"></i>`; pos = x.db; }
    if (pos < tot) bar += `<i style="flex:${tot - pos}"></i>`;
    const nm = x => [x.ouvrage || x.ref, x.from && x.to && x.from !== x.to ? `${x.from} → ${x.to}` : `km ${Math.round(x.da / 1000)} → ${Math.round(x.db / 1000)}`].filter(Boolean).join(' · ');
    el.innerHTML = `<section class="pl-toll" aria-label="Péages du trajet">
      <div class="pt-h"><svg class="i"><use href="#i-coin"/></svg><span>Péages</span><b>≈ ${eurUp(tollSum(v))}</b></div>
      <div class="pt-bar" role="img" aria-label="${Math.round(paid)} km à péage sur ${Math.round(tot / 1000)} km">${bar}</div>
      <div class="pt-ax">${Math.round(paid)} km payants sur ${Math.round(tot / 1000)} km</div>
      ${parts.map((x, k) => `<button class="pt-row${P.tollSel === k ? ' sel' : ''}" data-toll="${k}"><span class="dot"></span><span class="nm"><span>${esc(nm(x))}</span><small>${Math.round(x.km)} km</small></span><b>≈ ${eurUp(x.eur)}</b></button>`).join('')}
      <div class="pt-note">Voiture (classe 1) · estimation d'après la distance, le tarif exact est affiché au péage</div></section>`;
  }
  $('#plToll').addEventListener('click', e => { const b = e.target.closest('[data-toll]'); if (b) selectToll(+b.dataset.toll); });

  // ----- Carte : bulles d'écart sur les autres variantes -----
  let altTags = [];
  function placeAltTags(mainLegs) {
    altTags.forEach(m => m.remove()); altTags = [];
    const P = rt?.plan; if (!mainLegs || !P) return;
    const sel = P.vars[P.sel], step = (c, n) => c.filter((_, i) => i % Math.max(1, Math.floor(c.length / n)) === 0);
    const ref = step(geom(sel.legs), 400), K = Math.cos(xy(rt.pts[0])[1] * Math.PI / 180);
    const d2 = (a, b) => ((a[0] - b[0]) * K) ** 2 + (a[1] - b[1]) ** 2;
    P.vars.forEach((v, k) => {
      if (k === P.sel) return;
      // point de la variante le plus éloigné du tracé choisi : la bulle y est sans ambiguïté
      let best = null, far = -1;
      for (const q of step(geom(v.legs), 200)) { const d = Math.min(...ref.map(r => d2(q, r))); if (d > far) { far = d; best = q; } }
      const m = Math.round((v.time - sel.time) / 60000);
      const el = document.createElement('div'); el.className = 'rt-alt-tag';
      // écart de durée seul (« Le plus rapide », « Péages » sont sur les cartes de la fiche) : bulles courtes
      el.textContent = m === 0 ? '≈ même durée' : (m > 0 ? '+' : '−') + Math.abs(m) + ' min';
      el.addEventListener('click', e => { e.stopPropagation(); navigator.vibrate?.(15); applyVar(k); });
      altTags.push(new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, 3] }).setLngLat(best).addTo(map));
    });
  }
  // toucher le tracé d'une autre variante (hors partie commune avec le tracé choisi) : il devient le tracé choisi
  map.on('click', 'rt-alt-hit', e => {
    if (!rt?.plan || rtDrag || Date.now() < noClickUntil) return;
    if (map.queryRenderedFeatures(e.point, { layers: ['rt-hit'] }).length) return;
    navigator.vibrate?.(15); applyVar(+e.features[0].properties.v);
  });
  map.on('mouseenter', 'rt-alt-hit', () => { if (rt?.plan) map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'rt-alt-hit', () => { if (!rtDrag) map.getCanvas().style.cursor = ''; });

  // ----- Fiche : carrousel des variantes, frise des étapes -----
  // étiquette « Péages ≈ 37 € » (total estimé, arrondi à l'euro supérieur)
  const tollTag = v => { if (!v.toll) return ''; const e = tollSum(v); return `<span class="pl-tag">Péages${e > 0 ? ' ≈ ' + eurUp(e) : ''}</span>`; };
  function varHead(v, s, k, extra = '') {
    const P = rt.plan, d = Math.round((v.time - P.vars[0].time) / 60000), last = s[s.length - 1], via = topRefs(v.refs, 1)[0];
    const badge = k === 0 ? '<span class="pl-badge">Le plus rapide</span>' : `<span class="pl-badge grey">${d < 1 ? 'Même durée' : '+' + d + ' min'}</span>`;
    return `<div class="pl-top"><span class="pl-dur">${fmtLong(last.arr - s[0].dep)}</span>${badge}</div>
      <div class="pl-meta"><span><svg class="i"><use href="#i-route"/></svg>${fmtKm(v.dist)}</span><span><svg class="i"><use href="#i-flag"/></svg>Arrivée ${hhmm(last.arr)}</span>${via ? `<span>par ${esc(via)}</span>` : ''}${extra}</div>`;
  }
  const car = $('#plCar'); let carT = null, carLock = false;
  const carStep = () => (car.firstElementChild?.offsetWidth || 1) + 10;
  function renderPlan({ scroll = true } = {}) {
    const P = rt?.plan; if (!P) return;
    const busy = P.busy, ready = P.vars.length > 0;
    $('#plLoad').hidden = !busy; car.hidden = busy || !ready; $('#plPager').hidden = busy;
    $('#btnGo').disabled = busy || !ready; $('#btnGo').style.opacity = busy ? .4 : '';
    $('.pl-full').style.opacity = busy ? .5 : '';
    if (!ready) {
      $('#plSum').innerHTML = '<div class="pl-load"><i></i><i></i><small>Calcul du trajet…</small></div>'; $('#plTl').innerHTML = '';
      syncPad(); return;
    }
    chargesAll();
    const sch = P.vars.map(schedule);
    needDetails(sch.flatMap(x => (x.ch || []).map(c => c.c.s)), () => { if (rt?.plan === P) renderPlan({ scroll: false }); });
    car.innerHTML = P.vars.map((v, k) => `<button class="pl-card" data-var="${k}">${varHead(v, sch[k], k, tollTag(v) + evMeta(v, sch[k]))}</button>`).join('');
    $('#plPager').innerHTML = P.vars.length > 1 ? P.vars.map((_, k) => `<i class="${k === P.sel ? 'on' : ''}"></i>`).join('') : '';
    if (scroll && !busy) carGo(P.sel);
    const v = P.vars[P.sel], s = sch[P.sel];
    $('#plSum').innerHTML = `<div class="pl-card">${varHead(v, s, P.sel, (v.toll ? tollTag(v) : '<span class="pl-tag ok">Sans péage</span>') + evMeta(v, s))}${sumRow(v, s)}</div>`;
    // paysage : les variantes en pastilles au-dessus du résumé (le carrousel est masqué)
    const anyToll = P.vars.some(x => x.toll);
    $('#plPills').innerHTML = P.vars.length > 1 ? P.vars.map((x, k) => { const q = sch[k];
      return `<button data-pill="${k}" class="${k === P.sel ? 'on' : ''}">${fmtLong(q[q.length - 1].arr - q[0].dep)}${anyToll && !x.toll ? ' · sans péage' : ''}</button>`; }).join('') : '';
    placeEvTags(s); renderTable();
    renderToll();
    const warn = evWarn(v, s);
    $('#plWarn').innerHTML = warn; $('#plWarnPeek').innerHTML = warn;
    const chRow = x => `<button class="tl-chg${x.c.user ? '' : ' auto'}" data-chg="${x.c.s.id}"><svg class="i ic"><use href="#i-bolt"/></svg>
        <span class="nm">${esc(x.c.s.net)}</span><span class="tm">${hhmm(x.arr)}<small>→ ${hhmm(x.dep)}</small></span><span class="more"><svg class="i sm"><use href="#i-vert"/></svg></span>
        <span class="sub"><b>${pct(x.socA)} → ${x.socB} %</b> · ${x.min} min · ${x.c.s.kw || '?'} kW${x.c.det && x.c.det.extraT > 60 ? ` · détour +${Math.round(x.c.det.extraT / 60)} min` : ''}</span></button>`;
    $('#plTl').innerHTML = s.map((x, k) => {
      const first = !k, last = k === s.length - 1, p = x.p;
      const icon = first ? (p.icon === 'locate' ? 'locate' : 'pin') : last ? 'flag' : p.icon === 'bolt' ? 'bolt' : 'pin';
      const stay = !first && !last && x.dep > x.arr + 30000 ? `<b>Arrêt ${fmtLong(x.dep - x.arr)}</b>` : '';
      const sub = [stay, x.soc != null && !first ? batHtml(x.soc) : '', esc(subOf(p))].filter(Boolean).join(' · ');
      const tm = first ? `${hhmm(x.dep)}<small>départ</small>` : last ? `${hhmm(x.arr)}<small>arrivée</small>`
        : stay ? `${hhmm(x.arr)}<small>→ ${hhmm(x.dep)}</small>` : hhmm(x.arr);
      const R = vR(v), dOf = i => R.cum[Math.min(R.n - 1, v.idx[i])];
      // « dont N km à péage » sur le morceau [a, b] du tracé
      const tk = (a, b) => { const m = tollKm(v, a, b) / 1000; return m >= 1 ? ` · <span class="toll">dont ${Math.round(m)} km à péage</span>` : ''; };
      const legDiv = (T, D, via, a, b) => `<div class="tl-leg"><span>${fmtLong(T)} · ${fmtKm(D)}${tk(a, b)}</span>${via.length ? `<span class="via">par ${esc(via.join(', '))}</span>` : ''}</div>`;
      let leg = '';
      if (!first) {
        // tronçon coupé à chaque recharge : temps de route (détour compris) et distance de chaque morceau
        const cs = s.ch.filter(c => c.leg === k);
        if (!cs.length) leg = legDiv(x.legT, x.legD, x.via, dOf(s[k - 1].i), dOf(x.i));
        else {
          let t0 = s[k - 1].dep, d0 = dOf(s[k - 1].i);
          for (const c of cs) { leg += legDiv(c.arr - t0, c.c.d - d0, leg ? [] : x.via, d0, c.c.d) + chRow(c); t0 = c.dep; d0 = c.c.d; }
          leg += legDiv(x.arr - t0, dOf(x.i) - d0, [], d0, dOf(x.i));
        }
      }
      return leg + `<button class="tl-stop" data-stop="${x.i}"><svg class="i ic${icon === 'locate' ? ' blue' : ''}"><use href="#i-${icon}"/></svg>
        <span class="nm">${esc(p.name || p.label || '')}</span><span class="tm">${tm}</span><span class="more"><svg class="i sm"><use href="#i-vert"/></svg></span>
        ${sub ? `<span class="sub">${sub}</span>` : ''}</button>`;
    }).join('');
    const on = savedPlans().some(x => x.key === planKey());
    $('#btnPlSave').classList.toggle('on', on); $('#btnPlSave span').textContent = on ? 'Enregistré' : 'Enregistrer';
    syncPad();
  }
  // glisser le carrousel : la carte aimantée devient la variante choisie
  car.addEventListener('scroll', () => {
    clearTimeout(carT);
    if (carDrag) return;                                      // glissé à la souris : décidé au relâcher
    carT = setTimeout(() => {
      if (carLock) { carLock = false; return; }
      const k = Math.round(car.scrollLeft / carStep());
      if (rt?.plan && !rt.plan.busy && k !== rt.plan.sel) { navigator.vibrate?.(15); applyVar(k, { scroll: false }); }
    }, 110);
  });
  car.addEventListener('click', e => { if (e.target.closest('[data-var]')) setExpanded(true); });
  // à la souris : le carrousel se glisse comme au doigt (le défilement natif ne répond qu'au tactile et au pavé),
  // la molette passe d'une variante à l'autre, les points du pager se cliquent
  const carPick = d => { const P = rt?.plan; if (!P || P.busy) return; const k = Math.max(0, Math.min(P.vars.length - 1, P.sel + d)); if (k !== P.sel) applyVar(k); else carGo(k); };
  let carDrag = null, carNoClick = false, carWheelT = 0;
  car.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !rt?.plan) return;
    carDrag = { x: e.clientX, l: car.scrollLeft, moved: false };
  });
  addEventListener('pointermove', e => {
    if (!carDrag) return;
    const dx = e.clientX - carDrag.x;
    if (!carDrag.moved && Math.abs(dx) < 5) return;
    if (!carDrag.moved) { carDrag.moved = true; car.style.scrollSnapType = 'none'; car.style.cursor = 'grabbing'; }
    car.scrollLeft = carDrag.l - dx;
  });
  addEventListener('pointerup', e => {
    if (!carDrag) return;
    const { moved, x } = carDrag; carDrag = null;
    car.style.scrollSnapType = ''; car.style.cursor = '';
    if (!moved) return;
    carNoClick = true; setTimeout(() => { carNoClick = false; }, 0);   // pas de « clic » (dépliage) à la fin d'un glissé
    const dx = e.clientX - x; carPick(dx < -40 ? 1 : dx > 40 ? -1 : 0);
  });
  car.addEventListener('click', e => { if (carNoClick) e.stopImmediatePropagation(); }, true);
  car.addEventListener('dragstart', e => e.preventDefault());
  car.addEventListener('wheel', e => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;     // pavé tactile horizontal : défilement natif
    e.preventDefault();
    if (Date.now() < carWheelT || Math.abs(e.deltaY) < 4) return;
    carWheelT = Date.now() + 450; carPick(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  $('#plPills').addEventListener('click', e => {
    const b = e.target.closest('[data-pill]'); if (!b || !rt?.plan || rt.plan.busy) return;
    const k = +b.dataset.pill; if (k !== rt.plan.sel) { navigator.vibrate?.(15); applyVar(k); }
  });
  $('#plPager').addEventListener('click', e => {
    const i = e.target.closest('i'); if (!i || !rt?.plan || rt.plan.busy) return;
    const k = [...$('#plPager').children].indexOf(i); if (k !== rt.plan.sel) applyVar(k);
  });
  // carrousel ramené sur la variante choisie au toucher d'un tracé ou d'une bulle (défilement doux)
  const carGo = (k, now = false) => {
    if (!car.offsetWidth) return;                             // fiche dépliée : carrousel masqué, recalé au repli
    const left = Math.min(k * carStep(), car.scrollWidth - car.clientWidth);
    if (Math.abs(car.scrollLeft - left) < 2) return;          // déjà en place : pas de défilement, donc pas de verrou
    carLock = true; car.scrollTo({ left, behavior: now ? 'instant' : 'smooth' });
  };
  $('#plTl').addEventListener('click', e => {
    const c = e.target.closest('[data-chg]'); if (c) { const x = (curVar().ch || []).find(q => q.s.id === +c.dataset.chg); if (x) openCharge(x); return; }
    const b = e.target.closest('[data-stop]'); if (b) openStop(+b.dataset.stop);
  });
  $('#rtPlan').addEventListener('click', e => {
    if (e.target.closest('[data-warn-auto]')) return proposeCharges();
    if (e.target.closest('[data-warn-ch]')) { chMode = { route: true }; openSheet('chargers'); }
  });

  // ----- Fiches posées par-dessus le trajet -----
  function openOv(id) { $$('.ov-sheet').forEach(x => x.classList.toggle('hidden', x.id !== id)); if (id !== 'sheetNavBat') $('#scrim').classList.remove('clear'); $('#scrim').classList.add('on', 'ov'); }
  function closeOv() {
    $$('.ov-sheet').forEach(x => x.classList.add('hidden'));
    if ($('#scrim').classList.contains('ov')) $('#scrim').classList.remove('on', 'ov', 'clear');
  }
  // fiche d'un lieu : départ (maintenant / partir à) ou étape (au plus tôt / partir à / rester)
  let stopEd = null;
  const dVal = t => { const d = new Date(t), z = n => String(n).padStart(2, '0'); return [`${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`, `${z(d.getHours())}:${z(d.getMinutes())}`]; };
  function openStop(i) {
    if (!rt?.plan?.vars.length) return;
    const si = stopIdx(), k = si.indexOf(i), p = rt.pts[i];
    if (k === si.length - 1) return openNear(p);              // arrivée : directement les bornes autour
    const x = schedule(curVar())[k];
    stopEd = !k ? { i, first: true, mode: rt.depAt ? 'at' : 'now', at: rt.depAt || roundUp(Date.now()) }
      : { i, first: false, mode: p.stay?.mode || 'asap', at: p.stay?.at || roundUp(x.arr), min: p.stay?.min || 30 };
    $('#stopT').innerHTML = `<svg class="i"${!k && p.icon === 'locate' ? ' style="color:var(--blue)"' : ''}><use href="#i-${!k ? (p.icon === 'locate' ? 'locate' : 'pin') : p.icon === 'bolt' ? 'bolt' : 'pin'}"/></svg><span>${esc(p.name || p.label)}</span>`;
    $('#stopS1').textContent = subOf(p); $('#stopS1').hidden = !subOf(p);
    $('#btnStopDel').hidden = !!stopEd.first;
    renderStop(true); openOv('sheetStop');
  }
  // heures avec les réglages en cours d'édition (sans les appliquer)
  function stopPreview() {
    const p = rt.pts[stopEd.i], keep = [rt.depAt, p.stay];
    if (stopEd.first) rt.depAt = stopEd.mode === 'at' ? stopEd.at : null;
    else p.stay = { mode: stopEd.mode, at: stopEd.at, min: stopEd.min };
    const s = schedule(curVar()); [rt.depAt, p.stay] = keep;
    return s;
  }
  function renderStop(full) {
    const e = stopEd, s = stopPreview(), k = s.findIndex(x => x.i === e.i), x = s[k], end = s[s.length - 1];
    $('#stopS2').textContent = e.first ? `Départ ${hhmm(x.dep)} · arrivée ${hhmm(end.arr)}` : `Arrivée ${hhmm(x.arr)} · départ ${hhmm(x.dep)}`;
    $('#stopN').hidden = e.first || e.mode !== 'stay';
    $('#stopN').textContent = `Les heures des étapes suivantes sont décalées de ${fmtLong(e.min * 60000)}.`;
    if (!full) return;
    const modes = e.first ? [['now', 'Maintenant'], ['at', 'Partir à…']] : [['asap', 'Au plus tôt'], ['at', 'Partir à…'], ['stay', 'Rester…']];
    $('#segDep').innerHTML = modes.map(([v, t]) => `<button data-v="${v}" class="${e.mode === v ? 'on' : ''}">${t}</button>`).join('');
    const [dv, tv] = dVal(e.at);
    $('#stopWhen').innerHTML = e.mode === 'at' ? `<input type="date" id="stDate" value="${dv}"><input type="time" id="stTime" value="${tv}" step="300">`
      : e.mode === 'stay' ? [15, 30, 45, 60, 120].map(m => `<button class="chip${e.min === m ? ' on' : ''}" data-min="${m}">${fmtLong(m * 60000)}</button>`).join('') : '';
    $('#stopWhen').hidden = !$('#stopWhen').innerHTML;
  }
  $('#segDep').addEventListener('click', ev => { const b = ev.target.closest('[data-v]'); if (!b || !stopEd) return; stopEd.mode = b.dataset.v; renderStop(true); });
  $('#stopWhen').addEventListener('click', ev => { const b = ev.target.closest('[data-min]'); if (!b) return; stopEd.min = +b.dataset.min; renderStop(true); });
  $('#stopWhen').addEventListener('input', () => {
    const d = $('#stDate')?.value, t = $('#stTime')?.value; if (!d || !t) return;
    const ts = new Date(`${d}T${t}`).getTime(); if (!isNaN(ts)) { stopEd.at = ts; renderStop(false); }
  });
  $('#btnStopX').addEventListener('click', () => { stopEd = null; closeOv(); });
  $('#btnStopOk').addEventListener('click', () => {
    const e = stopEd; if (!e || !rt) return closeOv();
    if (e.first) rt.depAt = e.mode === 'at' ? e.at : null;
    else rt.pts[e.i].stay = e.mode === 'asap' ? null : { mode: e.mode, at: e.at, min: e.min };
    stopEd = null; closeOv(); renderPlan();
  });
  $('#btnStopNear').addEventListener('click', () => { if (stopEd) { const p = rt.pts[stopEd.i]; stopEd = null; openNear(p); } });
  $('#btnStopDel').addEventListener('click', () => { if (!stopEd) return; const i = stopEd.i; stopEd = null; closeOv(); removeStop(i); });
  // bornes autour d'un lieu du trajet : la liste habituelle, centrée sur ce lieu
  function openNear(p) {
    closeOv();
    chMode = { near: { lat: p.lat, lng: p.lon, name: p.name || 'l\'étape' } };
    openSheet('chargers');
    map.easeTo({ center: [p.lon, p.lat], zoom: 12, padding: { top: 80, bottom: 0, left: 0, right: 0 }, duration: 500 });
  }

  // ----- Tableau du trajet (paysage) : étapes et recharges, heures, batterie, distance, conduite, péages -----
  const tollEur = (v, a, b) => tollParts(v).reduce((t, x) => t + x.eur * Math.max(0, Math.min(b, x.db) - Math.max(a, x.da)) / Math.max(1, x.db - x.da), 0);
  function renderTable() {
    const el = $('#rtTable'); if (el.classList.contains('hidden') || !rt?.plan?.vars.length) return;
    const v = curVar(), s = schedule(v), R = vR(v), ev = isEV(), dOf = i => R.cum[Math.min(R.n - 1, v.idx[i])];
    const last = s[s.length - 1];
    $('#rttTitle').textContent = `${s[0].p.name || s[0].p.label} → ${last.p.name || last.p.label}`;
    const head = ['Étape', 'Arrivée', ...(ev ? ['Batt. arrivée', 'Batt. départ', 'Recharge'] : []), 'Distance', 'Conduite', 'Péages'];
    const rows = [];
    let d0 = dOf(s[0].i), t0 = s[0].dep;
    const seg = (d, arr) => { const r = [fmtKm(d - d0), fmtLong(arr - t0)], e = tollEur(v, d0, d); r.push(e >= .5 ? `<span class="toll">≈ ${eurUp(e)}</span>` : '–'); return r; };
    rows.push([esc(s[0].p.name || s[0].p.label), hhmm(s[0].dep) + ' <small>départ</small>', ...(ev ? ['–', pct(socStart), '–'] : []), '–', '–', '–']);
    s.slice(1).forEach((x, j) => {
      for (const c of s.ch.filter(c => c.leg === j + 1)) {
        rows.push([`<span class="chg">⚡</span> ${esc(c.c.s.net)}${c.c.s.site ? ' · ' + esc(c.c.s.site) : ''}`, hhmm(c.arr), pct(c.socA), c.socB + ' %', fmtLong(c.min * 60000), ...seg(c.c.d, c.arr)]);
        d0 = c.c.d; t0 = c.dep;
      }
      const end = j === s.length - 2, d = dOf(x.i);
      rows.push([(end ? '⚑ ' : '') + esc(x.p.name || x.p.label), hhmm(x.arr), ...(ev ? [x.soc != null ? pct(x.soc) : '–', end || x.soc == null ? '–' : pct(x.soc), '–'] : []), ...seg(d, x.arr)]);
      d0 = d; t0 = x.dep;
    });
    $('#rttTab').innerHTML = `<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>`;
  }
  function showTable(on) { $('#rtTable').classList.toggle('hidden', !on); $('#btnPlTable').classList.toggle('on', on); if (on) renderTable(); }
  $('#btnPlTable').addEventListener('click', () => showTable($('#rtTable').classList.contains('hidden')));
  $('#btnRttX').addEventListener('click', () => showTable(false));

  // ----- Variantes : liste détaillée (même choix que le carrousel) -----
  function renderVars() {
    const P = rt.plan;
    $('#varList').innerHTML = P.vars.map((v, k) => {
      const s = schedule(v);
      // arrêts dans l'ordre, recharges comprises (mode Électrique), batterie à l'arrivée
      const rows = s.slice(1).map((x, j) => s.ch.filter(c => c.leg === j + 1).map(c => `<div class="al-r chg"><svg class="i"><use href="#i-bolt"/></svg><span>${esc(c.c.s.net)}${c.c.s.site ? ' · ' + esc(c.c.s.site) : ''}</span><b>${hhmm(c.arr)}</b></div>`).join('')
        + `<div class="al-r"><svg class="i"><use href="#i-${j === s.length - 2 ? 'flag' : 'pin'}"/></svg><span>${esc(x.p.name || x.p.label)}${j === s.length - 2 && x.soc != null ? ' · ' + pct(x.soc) : ''}</span><b>${hhmm(x.arr)}</b></div>`).join('');
      const via = topRefs(v.refs, 2);
      return `<button class="pl-card al${k === P.sel ? ' on' : ''}" data-var="${k}">${varHead(v, s, k, `<span class="pl-brk"></span>${v.toll ? tollTag(v) : '<span class="pl-tag ok">Sans péage</span>'}`).replace(/<span>par [^<]*<\/span>/, via.length ? `<span>par ${esc(via.join(', '))}</span>` : '')}${rows}</button>`;
    }).join('');
  }
  $('#btnPlVars').addEventListener('click', () => { if (!rt?.plan?.vars.length) return; renderVars(); openOv('sheetVars'); });
  $('#btnVarsX').addEventListener('click', closeOv);
  $('#varList').addEventListener('click', e => {
    const b = e.target.closest('[data-var]'); if (!b) return;
    navigator.vibrate?.(15); applyVar(+b.dataset.var); renderVars(); setTimeout(closeOv, 250);
  });

  // bornes le long du tracé choisi sur la carte (vide hors trajet planifié)
  function updateRouteChargers() {
    const on = !!(rt?.plan?.vars?.length && !rt.plan.busy && stations.length) && isEV();
    const list = on ? alongRoute().map(x => x.s) : [];
    // mêmes bornes, mêmes filtres, mêmes disponibilités : la carte a déjà tout (évite de redécouper les 37 000 bornes)
    const sig = [on, list.map(s => s.id).join(), JSON.stringify(filters), stations.length, statusAt, mode()].join('|');
    if (sig === updateRouteChargers.sig) return;
    updateRouteChargers.sig = sig;
    const had = rtChIds.size > 0; rtChIds = new Set(list.map(s => s.id));
    rtChData = on ? toGeoJSON(list, RT_CH) : { type: 'FeatureCollection', features: [] };
    map.getSource('rt-ch')?.setData(rtChData);
    updateChargers();
    if (had !== rtChIds.size > 0) CH_LAYERS.forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'icon-size', chSize()));
  }

  // ----- Bornes sur le trajet -----
  $('#btnPlChargers').addEventListener('click', () => { if (!rt?.plan?.vars.length) return; chMode = { route: true }; openSheet('chargers'); });
  // stations à moins de 5 km du tracé choisi : point kilométrique, détour estimé, tronçon d'étape
  // km = distance le long du tracé de la projection exacte de la borne (même repère que la batterie prévue) :
  // 1) repère le plus proche parmi des points posés tous les 250 m sur le tracé (interpolés : sur autoroute, deux points
  //    GraphHopper peuvent être à plusieurs km l'un de l'autre) ; 2) projection sur les segments à ± 600 m de ce repère.
  // Tracé qui repasse près d'une borne (aller-retour, boucle) : le passage le plus proche l'emporte.
  const ALONG_STEP = 250;
  const alongCacheV = new WeakMap();
  function alongRoute() {
    const v = curVar(), R = vR(v), si = stopIdx();
    const key = [stations.length, JSON.stringify(filters), si.join()].join('|'), hit = alongCacheV.get(R);
    if (hit?.key === key) return hit.out;
    // début de chaque tronçon d'étape (distance sur le tracé)
    const segD = si.map(i => R.cum[Math.min(R.n - 1, v.idx[i])]);
    const segOf = d => { let k = 0; while (k < si.length - 2 && d >= segD[k + 1]) k++; return k; };
    const S = [];
    for (let d = 0; ; d += ALONG_STEP) { const dd = Math.min(d, R.total); S.push({ p: GD.pointAt(R, dd).ll, d: dd }); if (dd >= R.total) break; }
    let w = 180, e = -180, so = 90, no = -90;
    for (const { p } of S) { w = Math.min(w, p[0]); e = Math.max(e, p[0]); so = Math.min(so, p[1]); no = Math.max(no, p[1]); }
    const K = Math.cos((so + no) / 2 * Math.PI / 180), mg = 0.06;
    const out = [];
    const fastOnly = !filters.speed;
    for (const s of filtered()) {
      if (fastOnly && !isFast(s)) continue;
      if (s.lon < w - mg / K || s.lon > e + mg / K || s.lat < so - mg || s.lat > no + mg) continue;
      let best = Infinity, at = null;
      for (const q of S) { const d = ((s.lon - q.p[0]) * K) ** 2 + (s.lat - q.p[1]) ** 2; if (d < best) { best = d; at = q; } }
      if (Math.sqrt(best) * 111195 > CORRIDOR + ALONG_STEP) continue;
      const m = GD.project(R, [s.lon, s.lat], at.d - 600, at.d + 600);
      if (m.off <= CORRIDOR) out.push({ s, km: m.s, off: m.off, seg: segOf(m.s) });
    }
    alongCacheV.set(R, { key, out });
    return out;
  }
  function renderRouteCards() {
    const si = stopIdx(), list = alongRoute();
    const sorts = { distance: (a, b) => a.km - b.km || a.off - b.off, power: (a, b) => b.s.kw - a.s.kw || a.km - b.km, stalls: (a, b) => b.s.stalls - a.s.stalls || a.km - b.km };
    const rep = chMode?.replace;
    list.sort(rep ? sorts.distance : sorts[filters.sort] || sorts.distance);      // remplacement : toujours dans l'ordre du trajet
    const W = rep ? repWindow(list, rep, x => x.km, 60) : null;
    const V = curVar(), chs = isEV() ? V.ch || [] : [];
    const isStop = s => rt.pts.some(p => !p.via && hav(xy(p), [s.lon, s.lat]) < 80) || chs.some(c => c.s.id === s.id);
    const card = ({ s, km, off }) => {
      const det = off < 300 ? 'sur le trajet' : `détour +${Math.max(1, Math.round(off * 2 / 1000 / 45 * 60))} min`, added = isStop(s);
      const sp = isEV() ? socAlong(V, km, off, rep?.id ?? null) : null;
      return `<article class="ccard${added ? ' added' : ''}" data-go="${s.id}">
        <div class="net" title="${esc(s.net)}">${esc(s.net)}</div>
        <div class="go"><button class="sq-btn" data-add="${s.id}" aria-label="${added ? 'Déjà au trajet' : 'Ajouter au trajet'}"><svg class="i"><use href="#i-${added ? 'check' : 'plus'}"/></svg></button><small><b>km ${Math.round(km / 1000)}</b>${det}${sp != null ? `<span class="soc-p${sp < 10 ? ' low' : ''}">${pct(sp)}</span>` : ''}</small></div>
        ${s.site ? `<div class="site">${esc(s.site)}</div>` : ''}
        <div class="addr">${esc(s.addr || '—')}</div>
        <div class="meta">${powerHtml(s)}${availHtml(s)}</div>
      </article>`;
    };
    const head = rep ? repHead(rep) : `<div class="route-sum"><svg class="i"><use href="#i-bolt"/></svg><span><b>${list.length} station${list.length > 1 ? 's' : ''}${filters.speed ? '' : ' rapides'}</b>${filters.speed ? '' : ' (≥ 50 kW)'} à moins de ${CORRIDOR / 1000} km du tracé</span></div>`;
    let html = head;
    if (rep) html += W.list.map(card).join('');
    else for (let k = 0; k < si.length - 1; k++) {
      const g = list.filter(x => x.seg === k); if (!g.length) continue;     // toutes les bornes du tronçon (pas de plafond)
      const a = rt.pts[si[k]], b = rt.pts[si[k + 1]];
      if (si.length > 2) html += `<div class="leg-h"><svg class="i"><use href="#i-route"/></svg><span>${esc(a.name)} → ${esc(b.name)}</span><span class="n">${g.length} station${g.length > 1 ? 's' : ''}</span></div>`;
      html += g.map(card).join('');
    }
    needDetails((rep ? W.list : list).map(x => x.s), () => { if (current === 'chargers' && chMode?.route) renderCards(); });
    $('#cards').innerHTML = list.length ? html : `<div class="empty">${stations.length ? 'Aucune borne ne correspond aux filtres le long du trajet.' : 'Aucune borne chargée.'}</div>`;
    if (W) repScroll(rep, W.focus);
  }
  // remplacement : bornes dans l'ordre du trajet, fenêtre de n bornes autour de la recharge prévue
  function repWindow(list, rep, at, n) {
    let i = list.findIndex(x => x.s.id === rep.id);
    if (i < 0) list.forEach((x, k) => { if (i < 0 || Math.abs(at(x) - rep.d) < Math.abs(at(list[i]) - rep.d)) i = k; });
    const a = Math.max(0, Math.min(i - (n >> 1), list.length - n));
    return { list: list.slice(a, a + n), focus: list[i]?.s.id };
  }
  // la liste s'ouvre sur la borne prévue (une seule fois : pas de saut à chaque mise à jour des dispos)
  function repScroll(rep, id) {
    $(`#cards [data-go="${rep.id}"]`)?.classList.add('rep-cur');      // la recharge prévue, si elle passe les filtres
    if (rep._scrolled || id == null) return;
    requestAnimationFrame(() => {
      const el = $(`#cards [data-go="${id}"]`); if (!el) return;
      rep._scrolled = true; el.scrollIntoView({ block: 'start' });
    });
  }
  const repHead = rep => `<div class="route-sum"><svg class="i"><use href="#i-bolt"/></svg><span>${rep.missed
    ? `Sortie manquée pour <b>${esc(rep.name)}</b> : bornes à venir, dans l'ordre du trajet. Touchez « + » pour la remplacer ; fermer : continuer sans recharge.`
    : `Remplace <b>${esc(rep.name)}</b> : bornes dans l'ordre du trajet, la recharge prévue est en surbrillance. Touchez « + » pour la remplacer ; fermer garde la recharge actuelle. Batterie affichée : à l'arrivée à chaque borne, sans cette recharge.`}</span></div>`;
  // borne ajoutée comme étape, au meilleur endroit du trajet (le trajet planifié est recalculé)
  function addChargerStop(s) {
    const rep = chMode?.replace;
    if (rep && isEV()) {
      if (s.id === rep.id) { chMode = null; return closeAll(); }
      if (rep.nav) { if (!nav) return; chMode = null; closeAll(); return navAddCharge(s, { replace: rep.id, socB: rep.socB }); }
      if (!nav && rt?.plan?.vars?.length) return replacePlanCharge(rep, s);
    }
    if (nav && isEV()) { closeAll(); return navAddCharge(s); }      // pendant le guidage : détour, la trace principale ne change pas
    if (!nav && rt?.plan?.vars?.length && isEV()) return addPlanCharge(s);
    if (nav) { navAddStop({ name: s.net, label: [s.site, s.addr].filter(Boolean).join(', ') || s.net, lon: s.lon, lat: s.lat, icon: 'bolt' }); return closeAll(); }
    if (!rt?.legs) return;
    if (rt.pts.some(p => !p.via && hav(xy(p), [s.lon, s.lat]) < 80)) return toast('Cette borne est déjà une étape');
    insertStop({ name: s.net, label: [s.site, s.addr].filter(Boolean).join(', ') || s.net, lon: s.lon, lat: s.lat, icon: 'bolt' })
      .then(() => { if (current === 'chargers') renderCards(); });
  }

  // ----- Enregistrer, partager, démarrer -----
  const savedPlans = () => store.get('plans', []);
  const planKey = () => keyOf(rt.pts);
  // commune d'un lieu, tirée de son libellé (« nom, rue, 14000 Caen, France ») ; à défaut, son nom
  const DEPTS = new Set(('ain aisne allier alpes-de-haute-provence hautes-alpes alpes-maritimes ardeche ardennes ariege aube aude aveyron bouches-du-rhone calvados cantal charente charente-maritime cher correze corse-du-sud haute-corse cote-d-or cotes-d-armor creuse dordogne doubs drome eure eure-et-loir finistere gard haute-garonne gers gironde herault ille-et-vilaine indre indre-et-loire isere jura landes loir-et-cher loire haute-loire loire-atlantique loiret lot lot-et-garonne lozere maine-et-loire manche marne haute-marne mayenne meurthe-et-moselle meuse morbihan moselle nievre nord oise orne pas-de-calais puy-de-dome pyrenees-atlantiques hautes-pyrenees pyrenees-orientales bas-rhin haut-rhin rhone haute-saone saone-et-loire sarthe savoie haute-savoie paris seine-maritime seine-et-marne yvelines deux-sevres somme tarn tarn-et-garonne var vaucluse vendee vienne haute-vienne vosges yonne territoire-de-belfort essonne hauts-de-seine seine-saint-denis val-de-marne val-d-oise guadeloupe martinique guyane la-reunion mayotte').split(' '));
  const slug = s => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  function communeOf(p) {
    const name = p.name || '', segs = String(p.label || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!segs.length || /^-?\d+[.,]\d+/.test(segs[0]) || p.icon === 'locate') return name;
    if (segs.length > 1 && /^(france|belgique|suisse|luxembourg|espagne|italie|allemagne)$/i.test(fold(segs[segs.length - 1]))) segs.pop();
    if (segs.length === 1) return segs[0].replace(/^\d{5}\s+/, '') || name;
    const last = segs[segs.length - 1].replace(/^\d{5}\s+/, '');
    // « Caen, Calvados » : le deuxième élément est un département, la commune est le premier
    return segs.length === 2 && DEPTS.has(slug(last)) ? segs[0] : last;
  }
  const planTitle = () => { const si = stopIdx(), a = rt.pts[si[0]], b = rt.pts[si[si.length - 1]], n = si.length - 2;
    return `${communeOf(a)} → ${communeOf(b)}${n > 0 ? ` · ${n} étape${n > 1 ? 's' : ''}` : ''}`; };
  // nom sans doublon parmi les trajets enregistrés (hors celui qu'on renomme)
  function uniqueTitle(t, key) {
    const used = new Set(savedPlans().filter(x => x.key !== key).map(x => fold(x.title)));
    let r = t, n = 2; while (used.has(fold(r))) r = `${t} (${n++})`; return r;
  }
  // fiche de saisie du nom
  let nameDone = null, nameKey = null;
  function askPlanName(init, key, done) {
    nameDone = done; nameKey = key; $('#planNameIn').value = init; $('#planNameHint').textContent = ''; openOv('sheetPlanName');
    setTimeout(() => { const i = $('#planNameIn'); i.focus(); i.select(); }, 150);
  }
  function planNameOk() {
    const raw = $('#planNameIn').value.trim().replace(/\s+/g, ' ').slice(0, 60); if (!raw) return $('#planNameHint').textContent = 'Saisissez un nom.';
    const t = uniqueTitle(raw, nameKey), f = nameDone; nameDone = null; closeOv(); f(t);
    if (t !== raw) setTimeout(() => toast(`Nom déjà pris : « ${t} »`), 300);
  }
  $('#btnPlNameOk').addEventListener('click', planNameOk);
  $('#btnPlNameNo').addEventListener('click', () => { nameDone = null; closeOv(); });
  $('#planNameIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); planNameOk(); } });
  $('#btnPlSave').addEventListener('click', () => {
    if (!rt?.plan?.vars.length) return;
    const key = planKey(), list = savedPlans();
    if (list.some(x => x.key === key)) { store.set('plans', list.filter(x => x.key !== key)); toast('Trajet retiré des enregistrés'); }
    else {
      const pts = rt.pts.map(({ name, label, lon, lat, icon, via, kind, stay }) => ({ name, label, lon, lat, icon, via, kind, stay }));
      const ch = (rt.chUser || []).map(s => [s.lon, s.lat, rt.chSoc?.get(s.id) ?? 80]);
      askPlanName(uniqueTitle(planTitle(), key), key, title => {
        store.set('plans', [{ key, title, pts, ch, t: Date.now() }, ...savedPlans().filter(x => x.key !== key)].slice(0, 20));
        toast('Trajet enregistré : il apparaît dans la recherche'); renderPlan({ scroll: false });
      });
      return;
    }
    renderPlan({ scroll: false });
  });
  // premier calcul en mode VE sans profil enregistré : la fiche Véhicule s'ouvre (les prévisions en dépendent)
  function askVehOnce() { if (isEV() && !store.get('cars', null)) setTimeout(() => openVeh(true), 300); }
  async function openSavedPlan(x) {
    if (needChk(() => openSavedPlan(x))) return;
    if (rt) endRoute(false);
    const pts = x.pts.map(p => ({ ...p }));
    if (pts[0].icon === 'locate' && me) Object.assign(pts[0], { lon: me.lng, lat: me.lat });
    rt = { pts, legs: null, err: '', seq: 0, ask: null, nReq: 0 };
    rt.chSoc = new Map();
    rt.chUser = (x.ch || []).map(([lon, lat, b]) => { const s = stations.find(s => Math.abs(s.lon - lon) < 2e-4 && Math.abs(s.lat - lat) < 2e-4); if (s && b) rt.chSoc.set(s.id, b); return s; }).filter(Boolean);
    sheets.route.classList.remove('collapsed'); openSheet('route'); renderRoute();
    await computeAll({ fit: true });
    if (rt?.legs) planRoute();
  }
  function gmapsUrl(nav) {
    const f = p => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`, w = rt.pts.slice(1, -1).map(f).join('|');
    return `https://www.google.com/maps/dir/?api=1&origin=${f(rt.pts[0])}&destination=${f(rt.pts[rt.pts.length - 1])}${w ? '&waypoints=' + encodeURIComponent(w) : ''}&travelmode=driving${nav ? '&dir_action=navigate' : ''}`;
  }
  $('#btnPlShare').addEventListener('click', async () => {
    if (!rt?.plan?.vars.length) return;
    const v = curVar(), s = schedule(v), last = s[s.length - 1];
    const text = [`${planTitle()} · ${fmtLong(last.arr - s[0].dep)} · ${fmtKm(v.dist)}`,
      ...s.map((x, k) => `${k ? hhmm(x.arr) : hhmm(x.dep)} ${x.p.name}`)].join('\n'), url = gmapsUrl(false);
    try {
      if (navigator.share) await navigator.share({ title: planTitle(), text, url });
      else { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Trajet copié'); }
    } catch {}
  });
  // « Démarrer » : guidage dans l'appli (voir « Guidage » plus bas)
  $('#btnGo').addEventListener('click', () => startNav());

  // ----- Repère posé sur la carte : « Ajouter au trajet » quand un trajet est ouvert -----
  function syncPinBtn() {
    $('#btnPinNav').innerHTML = rt && rt.legs ? '<svg class="i"><use href="#i-plus"/></svg>Ajouter au trajet' : '<svg class="i"><use href="#i-nav"/></svg>Itinéraire';
  }


  // ---------- Guidage (js/guidage.js) ----------
  // « Démarrer » fige la variante choisie et lance une session : position GPS (ou simulée avec ?sim=1, ?sim=4…)
  // → projection sur le tracé → bandeau de la prochaine manœuvre, annonces vocales, temps et distance restants.
  // Caméra : suit la voiture (carte orientée dans le sens de la marche, inclinée, zoom selon la vitesse) ;
  // un geste sur la carte la libère (« Recentrer », retour seul après 10 s) ; bouton aperçu : tout le trajet restant.
  // Hors du tracé quelques secondes : recalcul depuis la position vers les étapes restantes (guidage.js).
  // Pendant le guidage, le tracé et les repères sont dessinés ici (setLines est muet) ; le trajet planifié (rt) n'est pas
  // modifié : « Fin » y revient.
  const GD = window.LW2.guidage;
  // ?sim=4 : 4 fois plus vite partout ; ?sim=auto (ou auto40…) : vitesse réelle autour des manœuvres, ×20 (×40…) ailleurs
  const SIM = (q => !q ? 0 : /^auto/i.test(q) ? { auto: true, fast: +q.slice(4) || 20 } : +q || 1)(new URLSearchParams(location.search).get('sim'));
  GD.voice.mode = store.get('navVoice', 'tout');
  const CAR_SVG = '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#fff"/><circle cx="24" cy="24" r="17.5" fill="#1a73e8"/><path d="M24 11.5 33 34l-9-5-9 5z" fill="#fff"/></svg>';
  const refCls = r => /^[AN]\s?\d/i.test(r) ? 'r' : /^D\s?\d/i.test(r) ? 'y' : /^E\s?\d/i.test(r) ? 'g' : '';
  const nvTop = $('#nvTop'), nvIn = $('#nvIn'), nvBan = $('#nvBan');

  async function startNav() {
    if (!rt?.plan?.vars.length || rt.plan.busy || nav) return;
    const v = curVar();
    if (!v.path?.instructions?.length) return toast('Pas de consignes pour ce trajet : recalculez-le');
    GD.voice.unlock();                                        // dans le geste « Démarrer » : sinon iOS reste muet
    // détours de recharge encore en calcul : attendus (sinon la borne serait prise pour un arrêt sur le tracé)
    const pend = isEV() ? (v.ch || []).filter(c => c.det === undefined) : [];
    if (pend.length) {
      toast('Calcul des détours de recharge…'); $('#btnGo').disabled = true;
      const bnd = stopBounds(v);
      await Promise.all(pend.map(c => detourFor(vR(v), c, bnd(c.d)).then(d => { c.det = d; }, () => { c.det = null; c.detFail = true; })));
      $('#btnGo').disabled = false;
      if (!rt?.plan || curVar() !== v || nav) return;
    }
    // étapes après le départ (les points de passage n'en sont pas), repérées par leur rang dans les points demandés
    const after = rt.pts.map((p, i) => ({ p, i })).filter(x => x.i > 0 && !x.p.via);
    const R0 = vR(v);
    const stops = after.map(({ p, i }, k) => ({ name: p.name || p.label || 'Étape', label: p.label, lon: p.lon, lat: p.lat, icon: p.icon, bi: Math.min(R0.n - 1, v.idx[i]), final: k === after.length - 1 }));
    const orient = store.get('navOrient', '3d') === '2d' ? '2d' : '3d';
    // orient : suivi 3D (cap en haut, carte inclinée) ou 2D (nord en haut) ; k : passage de l'un à l'autre (1 = 3D) ; ovT : retour seul au suivi
    nav = { follow: true, view: 'follow', orient, k: orient === '3d' ? 1 : 0, ovT: 0, st: null, zoom: Math.max(15, map.getZoom()), last: performance.now(), raf: 0, freeT: 0, mi: null,
      odo: 0, used: 0, bat: { soc: socStart, used: 0 }, calA: { soc: socStart, used: 0, odo: 0 }, dets: [],
      ph: {}, at: null, miss: null, passed: null, back: null };      // ph : étape de chaque détour (sid → out / at / back / done) ; at : à la borne ; miss : sortie manquée
    // trajet suivi = trace principale (variante choisie) + détours vers les bornes de recharge (modes VE)
    nav.base = { path: v.path, R: R0, stops };
    if (isEV()) for (const c of v.ch || []) {
      const q = chargeStop(c);
      if (c.det) nav.dets.push({ det: c.det, stop: q });
      else if (!c.detFail) stops.push({ ...q, bi: GD.segAt(R0, c.d) });
    }
    stops.sort((a, b) => a.bi - b.bi);
    const C = composePath(nav.base, nav.dets);
    // simulation « &manque » : la voiture reste sur la trace principale (test de la sortie manquée)
    const simPath = SIM && new URLSearchParams(location.search).has('manque') ? v.path : null;
    nav.S = new GD.Session({ path: C.path, stops: C.stops, routeOpts: rtOpts(), sim: SIM, simPath, onState: navState, onEvent: navEvent });
    if (SIM) window.__nav = nav;                            // simulation : accès pour les tests
    document.body.classList.add('nav');
    clearMarkers(); placeAltTags(null); hideTip(); closeOv();
    sheets.nav.classList.remove('expanded'); document.body.classList.remove('nv-exp');
    $('#nvDone').hidden = true; $('#nvSimOff').hidden = !SIM;
    openSheet('nav');
    const el = document.createElement('div'); el.className = 'nv-car'; el.innerHTML = CAR_SVG;
    // subpixelPositioning : sans lui, MapLibre arrondit la position au pixel à chaque fin de mouvement de la carte
    // (donc à chaque image pendant le suivi) : le curseur alternait d'un pixel à gauche et à droite (tremblement latéral)
    nav.car = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map', subpixelPositioning: true }).setLngLat(nav.S.R.c[0]).addTo(map);
    meMarker?.remove();
    nvTop.classList.remove('hidden'); $('#nvFab').classList.remove('hidden'); $('#nvSpeed').classList.remove('hidden'); document.body.classList.add('nv-on');
    voiceBtn(); viewUi(); compassUi(); navLine(); navMarkers(); wake(); placeEvTags();
    // simulation : le dire tout de suite (sinon une page en cache sans ?sim=auto suivrait le GPS sans prévenir)
    if (SIM) toast(SIM.auto ? `Simulation : vitesse réelle aux manœuvres, ×${SIM.fast} ailleurs` : `Simulation ×${SIM}`);
    nav.S.start();
    setTimeout(() => { if (nav) { navPad(); nav.raf = requestAnimationFrame(navFrame); } }, 50);
  }
  function stopNav() {
    if (!nav) return;
    try { localStorage.removeItem('ve:navSave'); } catch {}
    const N = nav; nav = null;
    N.S.stop(); cancelAnimationFrame(N.raf); clearTimeout(N.freeT); clearTimeout(N.ovT); clearTimeout(N.rpT); N.car.remove(); N.marks?.forEach(m => m.remove());
    closeLayers();
    N.lock?.release?.().catch(() => {});
    navTraceData = FC([]); map.getSource('nav-trace')?.setData(navTraceData);
    navDetData = FC([]); map.getSource('nav-det')?.setData(navDetData);
    ['nav-ahead', 'nav-ahead-casing'].forEach(id => map.getLayer(id) && map.setFilter(id, ['>', ['get', 'i'], 1e9]));
    ['nav-cur', 'nav-cur-casing'].forEach(id => map.getLayer(id) && map.setFilter(id, ['==', ['get', 'i'], -1]));
    document.body.classList.remove('nav', 'nv-exp');
    nvTop.classList.add('hidden'); $('#nvFab').classList.add('hidden'); $('#nvSpeed').classList.add('hidden'); document.body.classList.remove('nv-on'); $('#nvRecenter').classList.add('hidden'); $('#nvSay').classList.add('hidden');
    closeOv();
    if (me) meMarker?.addTo(map);
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }).easeTo({ pitch: 0, bearing: 0, duration: 500 });
    if (rt?.legs) { setLines(rt.legs); placePoints(); openSheet('route'); setTimeout(fitRoute, 520); } else openSheet('home');
  }
  // écran allumé pendant le guidage (redemandé au retour dans l'appli)
  async function wake() { try { if (nav) nav.lock = await navigator.wakeLock?.request('screen'); } catch {} }
  document.addEventListener('visibilitychange', () => { if (nav && document.visibilityState === 'visible') wake(); });

  // marge de la carte : la voiture est placée bas, sous le bandeau, au-dessus du panneau
  function navPad() {
    if (!nav) return;
    const H = map.getContainer().clientHeight, bottom = sheetH() + 10;
    // panneau déplié : moins de marge en haut, pour que la voiture reste visible entre le bandeau et le panneau
    // 3D : voiture basse (on voit loin devant) ; 2D nord en haut : un peu sous le milieu (la route peut partir dans tous les sens)
    nav.padT3 = Math.round(Math.max(0, Math.min(H * .42, H - bottom - 110)));
    nav.padT2 = Math.round(Math.max(0, Math.min(H * .2, H - bottom - 110)));
    nav.padB = bottom; nav.padL = sheetL();          // paysage : la voiture au milieu de la carte libre, à droite du panneau
    map.setPadding(nav.view === 'follow' ? navFollowPad() : { top: 0, bottom: 0, left: 0, right: 0 });
  }
  const smooth = k => k * k * (3 - 2 * k);
  function navFollowPad() {
    const k = smooth(nav.k);
    return { top: Math.round(nav.padT2 + (nav.padT3 - nav.padT2) * k), bottom: nav.padB, left: nav.padL || 0, right: 0 };
  }
  addEventListener('resize', () => { if (nav) navPad(); });
  // caméra et flèche, à chaque image
  function navFrame(t) {
    if (!nav) return;
    const dt = Math.min(.1, (t - nav.last) / 1000); nav.last = t;
    const D = nav.S.display(dt);
    nav.car.setLngLat(D.ll).setRotation(D.brg);
    navTrail(D);                      // coupure calée sur la trace principale elle-même (aussi hors du tracé suivi)
    detTrail(D);                      // détour vert en cours, coupé de la même façon
    if (nav.view === 'follow' && nav.follow && !nav.hold) {
      const v = nav.S.v, st = nav.st;
      let z = v > 25 ? 14.6 : v > 15 ? 15.5 : v > 8 ? 16.3 : 16.8;
      if (st && !st.arrived && st.dist < 220) z = Math.max(z, 16.8);       // on se rapproche avant une manœuvre
      nav.zoom += (z - nav.zoom) * Math.min(1, dt * .8);
      // passage 3D ↔ 2D en douceur (≈ 0,5 s) : cap, inclinaison et place de la voiture
      const tk = nav.orient === '3d' ? 1 : 0, moving = nav.k !== tk;
      if (moving) nav.k = tk > nav.k ? Math.min(1, nav.k + dt * 2) : Math.max(0, nav.k - dt * 2);
      const k = smooth(nav.k), cam = ((D.cam % 360) + 540) % 360 - 180;
      const cm = { center: D.ll, bearing: cam * k, pitch: 52 * k, zoom: nav.zoom - .3 * (1 - k) };     // caméra 3D : vise 100-250 m devant
      if (moving || nav.padT3 == null) { if (nav.padT3 == null) navPad(); cm.padding = navFollowPad(); }
      map.jumpTo(cm);
    }
    nav.raf = requestAnimationFrame(navFrame);
  }
  // suivi 2D seulement : geste sur la carte (glisser, pincer, molette) = caméra libre, « Recentrer » ; retour seul au suivi 10 s
  // après le dernier geste. En suivi 3D, la caméra reste calée sur la voiture.
  const FREE_MS = 10000;
  const armFree = () => { clearTimeout(nav.freeT); nav.freeT = setTimeout(navFollow, FREE_MS); };
  const navFree = e => {
    if (!nav || !e.originalEvent) return;
    if (nav.view !== 'follow') return armOv();                // aperçu : un geste repousse le retour au suivi
    if (nav.orient === '3d' && nav.follow) return;
    nav.hold = false; nav.follow = false; $('#nvRecenter').classList.remove('hidden');
    armFree();
  };
  map.on('dragstart', navFree); map.on('zoomstart', navFree); map.on('wheel', e => navFree({ originalEvent: e.originalEvent || e }));
  // La caméra suit la voiture image par image (jumpTo), ce qui annulait un glisser avant qu'il ne démarre :
  // dès qu'un doigt se pose, elle se met en pause ; au-delà de 6 px ou à deux doigts, carte libre ; simple toucher : reprise.
  {
    const box = map.getCanvasContainer(), pts = new Map();
    box.addEventListener('pointerdown', e => {
      if (!nav || nav.view !== 'follow' || (nav.orient === '3d' && nav.follow)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!nav.follow) return armFree();
      nav.hold = true;
      if (pts.size > 1) navFree({ originalEvent: e });       // pincer
    });
    box.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId);
      if (!p || !nav?.hold) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) navFree({ originalEvent: e });
    });
    const up = e => {
      pts.delete(e.pointerId);
      if (!nav || pts.size) return;
      nav.hold = false;
      if (!nav.follow && nav.view === 'follow') armFree();    // le délai part de la fin du geste
    };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  }
  function navFollow() {
    if (!nav) return;
    clearTimeout(nav.freeT); clearTimeout(nav.ovT); nav.follow = true; nav.hold = false; nav.view = 'follow';
    $('#nvRecenter').classList.add('hidden');
    viewUi(); compassUi(); navPad();
  }
  $('#nvRecenter').addEventListener('click', navFollow);
  // ----- Aperçus (nord en haut) : jusqu'à la prochaine étape, puis tout le trajet restant -----
  // Bouton : suivi → prochaine étape → trajet complet → suivi (sans étape intermédiaire : suivi ↔ trajet complet).
  // Raccourcis du panneau : ligne du prochain arrêt → prochaine étape ; ligne de l'arrivée (panneau déplié) → trajet complet.
  // Retour seul au suivi : 15 s sans geste, ou en roulant quand une manœuvre arrive à moins de 500 m.
  const OV_IDLE = 15000, OV_TURN = 500;
  const navHasMid = () => !!nav?.st && !nav.st.arrived && nav.st.stops.some(q => !q.final);
  function armOv() { clearTimeout(nav.ovT); nav.ovT = setTimeout(() => { if (nav && nav.view !== 'follow') navFollow(); }, OV_IDLE); }
  function navOverview(kind) {
    if (!nav) return;
    if (kind === 'next' && !navHasMid()) kind = 'trip';
    nav.view = kind; nav.follow = false; clearTimeout(nav.freeT);
    $('#nvRecenter').classList.add('hidden');
    navPad();
    const R = nav.S.R, st = nav.st, i0 = GD.pointAt(R, nav.S.sFix).i;
    const i1 = kind === 'next' ? Math.max(i0 + 1, GD.pointAt(R, st.next.d).i) : R.c.length - 1;
    const c = R.c.slice(i0, i1 + 1), car = nav.car.getLngLat();
    const b = new maplibregl.LngLatBounds(car, car); c.forEach(p => b.extend(p));
    const top = land() ? 30 : Math.round(nvBan.getBoundingClientRect().bottom) + 30;
    map.fitBounds(b, { padding: { top, bottom: sheetH() + 64, left: sheetL() + 40, right: 76 }, bearing: 0, pitch: 0, duration: 700, maxZoom: 16 });
    viewUi(); compassUi(); armOv();
  }
  // bouton Aperçu (icône de l'état en cours, bleu pendant un aperçu) et étiquette sous la carte
  function viewUi() {
    if (!nav) return;
    const v = nav.view, b = $('#nvView'), st = nav.st;
    b.classList.toggle('on', v !== 'follow');
    b.querySelector('use').setAttribute('href', v === 'next' ? '#i-pin' : '#i-route');
    b.setAttribute('aria-label', v === 'follow' ? (navHasMid() ? 'Aperçu jusqu\u2019à la prochaine étape' : 'Aperçu du trajet') : v === 'next' ? 'Aperçu du trajet complet' : 'Reprendre le suivi');
    // la tuile du bas dit ce qui est montré : prochain arrêt (suivi, aperçu étape) ou arrivée (trajet complet)
    if (st && v !== nav.tile) renderNavSheet();
  }
  $('#nvView').addEventListener('click', () => {
    if (!nav) return;
    const order = navHasMid() ? ['follow', 'next', 'trip'] : ['follow', 'trip'];
    const nx = order[(order.indexOf(nav.view) + 1) % order.length];
    nx === 'follow' ? navFollow() : navOverview(nx);
  });
  // boussole : en suivi, bascule 3D (cap en haut) ↔ 2D (nord en haut), choix gardé ; pendant un aperçu, reprend le suivi
  function compassUi() {
    if (!nav) return;
    const d3 = nav.orient === '3d', b = $('#nvCompass');
    $('#nvNeedle').setAttribute('transform', `rotate(${(-map.getBearing()).toFixed(1)} 15 15)`);
    $('#nvBadge').textContent = d3 ? '3D' : '2D';
    b.classList.toggle('d2', !d3);
    b.setAttribute('aria-label', nav.view !== 'follow' ? 'Reprendre le suivi' : d3 ? 'Suivi 3D, cap en haut (appui : 2D, nord en haut)' : 'Suivi 2D, nord en haut (appui : 3D)');
  }
  map.on('rotate', () => { if (nav) $('#nvNeedle').setAttribute('transform', `rotate(${(-map.getBearing()).toFixed(1)} 15 15)`); });
  $('#nvCompass').addEventListener('click', () => {
    if (!nav) return;
    if (nav.view !== 'follow' || !nav.follow) return navFollow();
    nav.orient = nav.orient === '3d' ? '2d' : '3d'; store.set('navOrient', nav.orient);
    compassUi();
    toast(nav.orient === '3d' ? 'Suivi 3D : cap en haut' : 'Suivi 2D : nord en haut');
  });
  // annonces vocales : Tout → Alertes (recalcul, étapes, arrivée) → Muet
  function voiceBtn() {
    const m = GD.voice.mode, b = $('#nvVoice');
    b.querySelector('use').setAttribute('href', m === 'muet' ? '#i-mute' : m === 'alertes' ? '#i-sound-alert' : '#i-sound');
    b.setAttribute('aria-label', m === 'muet' ? 'Annonces coupées' : m === 'alertes' ? 'Alertes seulement' : 'Toutes les annonces');
  }
  $('#nvVoice').addEventListener('click', () => {
    const m = GD.voice.mode, n = m === 'tout' ? 'alertes' : m === 'alertes' ? 'muet' : 'tout';
    GD.voice.mode = n; store.set('navVoice', n); voiceBtn(); if (n === 'muet') GD.voice.stop();
    toast(n === 'tout' ? 'Toutes les annonces' : n === 'alertes' ? 'Alertes seulement (recalcul, étapes, arrivée)' : 'Annonces coupées');
  });

  // Tracé pendant le guidage : tout le trajet en bleu (source « rt », au départ et après un recalcul) ; la partie
  // parcourue est grisée par-dessus, coupée exactement sous la flèche par la carte graphique (reprise de LaWatture) :
  // un dégradé (line-gradient sur line-progress) au lieu de renvoyer de la géométrie à chaque image. Le dégradé est
  // dessiné dans une texture de taille limitée : sur une ligne de plusieurs centaines de km la coupure tomberait tous
  // les ~100 m ; d'où des tronçons de 10 km, chacun avec son propre line-progress (précision ≈ 1-2 m).
  // line-progress est proportionnel à la longueur en projection Mercator : la fraction est calculée sur ces longueurs.
  const NAV_CHUNK = 10000;
  function navLine() {
    if (!nav) return;
    // trace principale (variante choisie, ou nouveau tracé après un recalcul) : tronçons effacés au fur et à mesure ;
    // détours de recharge et retour vers le tracé par-dessus, en trace secondaire (navDetLines)
    const R = nav.base.R, n = R.c.length;
    navDetLines();
    // longueurs Mercator cumulées
    const merc = new Float64Array(n);
    for (let i = 1, px, py; i < n; i++) {
      const q = k => { const p = R.c[k], s = Math.sin(p[1] * Math.PI / 180); return [(p[0] + 180) / 360, .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]; };
      if (i === 1) [px, py] = q(0);
      const [x, y] = q(i); merc[i] = merc[i - 1] + Math.hypot(x - px, y - py); px = x; py = y;
    }
    // tronçons [a, b] (indices de points ; le dernier point d'un tronçon est le premier du suivant)
    const chunks = [];
    for (let a = 0; a < n - 1;) {
      let b = a + 1; while (b < n - 1 && R.cum[b] - R.cum[a] < NAV_CHUNK) b++;
      chunks.push({ i: chunks.length, a, b, d0: R.cum[a] }); a = b;
    }
    navTraceData = FC(chunks.map(ch => ({ type: 'Feature', properties: { i: ch.i }, geometry: { type: 'LineString', coordinates: R.c.slice(ch.a, ch.b + 1) } })));
    map.getSource('nav-trace')?.setData(navTraceData);
    // même trace principale (détour ajouté ou retiré) : la coupure est gardée ; nouvelle trace (recalcul) : depuis le début
    nav.trail = { R, merc, chunks, cur: -1, s: -1, bs: nav.trail?.R === R ? nav.trail.bs : 0, gT: 0 };
  }
  // longueurs Mercator cumulées d'une ligne (line-progress y est proportionnel)
  function mercCum(c) {
    const q = p => { const s = Math.sin(p[1] * Math.PI / 180); return [(p[0] + 180) / 360, .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]; };
    const m = new Float64Array(c.length); let [px, py] = q(c[0]);
    for (let i = 1; i < c.length; i++) { const [x, y] = q(c[i]); m[i] = m[i - 1] + Math.hypot(x - px, y - py); px = x; py = y; }
    return m;
  }
  // détour en cours : coupure sous la flèche (fraction de la ligne, jamais en arrière), à chaque image
  function detTrail(D) {
    const L = nav.detL; if (!L || glLost || !map.style || !map.getLayer('nav-det')) return;
    const c = L.c, K = Math.cos(D.ll[1] * Math.PI / 180), p = D.ll;
    let best = Infinity, j = L.j, t = 0;
    for (let i = Math.max(0, L.j - 2); i < c.length - 1; i++) {            // vers l'avant seulement, depuis le dernier segment
      const a = c[i], b = c[i + 1], dx = (b[0] - a[0]) * K, dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const u = l2 ? Math.max(0, Math.min(1, (((p[0] - a[0]) * K) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      const d = ((a[0] + (b[0] - a[0]) * u - p[0]) * K) ** 2 + (a[1] + (b[1] - a[1]) * u - p[1]) ** 2;
      if (d < best) { best = d; j = i; t = u; }
    }
    if (Math.sqrt(best) * 111195 > 80) return;                             // loin du détour : on ne touche à rien
    const tot = L.merc[c.length - 1], frac = tot > 0 ? Math.max(L.f, (L.merc[j] + (L.merc[j + 1] - L.merc[j]) * t) / tot) : 0;
    L.j = j;
    if (L.f >= 0 && Math.abs(frac - L.f) * tot < 1e-9) return;
    L.f = frac; const C = DET_COL();
    if (L.key.startsWith('join') && frac > .995 && !nav.joinDone) { nav.joinDone = true; setTimeout(navDetLines, 0); }   // trace principale rejointe
    map.setPaintProperty('nav-det', 'line-gradient', ['step', ['line-progress'], 'rgba(0,0,0,0)', frac, C.line]);
    map.setPaintProperty('nav-det-casing', 'line-gradient', ['step', ['line-progress'], 'rgba(0,0,0,0)', frac, C.casing]);
  }
  // Détours de recharge (trace secondaire) : pointillés tant que la sortie n'est pas prise ; sortie prise (« out ») et à la
  // borne (« at ») : trait plein jusqu'à la borne, la partie retour est masquée ; après « Je repars » (« back ») : trait
  // plein de la borne jusqu'à la trace principale ; une fois revenu dessus (« done ») : plus rien
  function navDetLines() {
    const f = [];
    for (const x of nav.dets) {
      const ph = nav.ph[x.stop.sid], g = x.det.geo, k = Math.max(1, Math.min(g.length - 1, x.det.ci - x.det.e));
      if (!ph) f.push(line(g, 'det'));
    }
    // détour en cours (sortie prise, à la borne, retour) : ligne entière envoyée une fois, coupée à chaque image (navTrail)
    // retour vers la trace principale (« Revenir ») en cours : même rendu, prioritaire tant qu'il n'est pas terminé
    const J = nav.join && !nav.joinDone ? nav.join : null;
    const cur = J ? null : nav.dets.find(x => ['out', 'at', 'back'].includes(nav.ph[x.stop.sid]));
    const key = J ? 'join:' + J.D.total.toFixed(0) + ':' + J.mb : cur ? cur.stop.sid + ':' + (nav.ph[cur.stop.sid] === 'back' ? 'back' : 'out') : '';
    if (key !== (nav.detL?.key || '')) {
      let c = null;
      if (J) c = J.D.c;
      else if (cur) { const g = cur.det.geo, k = Math.max(1, Math.min(g.length - 1, cur.det.ci - cur.det.e)); c = key.endsWith('back') ? g.slice(k) : g.slice(0, k + 1); }
      nav.detL = c && c.length > 1 ? { key, c, merc: mercCum(c), f: -1, j: 0 } : null;
      navDetData = FC(nav.detL ? [line(c, 'deton')] : []); map.getSource('nav-det')?.setData(navDetData);
    }

    rtData = FC(f); map.getSource('rt')?.setData(rtData);
  }
  // à chaque position : sortie vers la borne prise, retour sur la trace principale, départ de la borne sans le bouton
  function navChgTick() {
    const S = nav.S, f = S.lastFix;
    for (const x of nav.dets) {
      const sid = x.stop.sid, ph = nav.ph[sid]; if (ph === 'done' || ph === 'at') continue;
      const q = S.R.stops.find(q => q.sid === sid); if (!q) continue;
      const D = x.det.D, toSt = D.cum[x.det.ci] - D.cum[x.det.e], back = D.cum[x.det.r] - D.cum[x.det.ci];
      let nph = ph;
      // sortie prise : sur le détour et déjà à plus de 40 m de la trace principale (juste après la sortie, la voiture
      // restée sur la trace principale est encore près du détour : c'est checkMissed qui tranche)
      if (!ph && f && S.onRoute && S.off < 25 && S.sFix >= q.d - toSt && S.sFix < q.d - 30) {
        const e = nav.base.R.cum[x.det.mi];
        if (GD.project(nav.base.R, [f.lon, f.lat], e - 200, e + 5000).off > 40) nph = 'out';
      }
      if (ph === 'back' && S.onRoute && S.sFix >= q.d + back + 20) nph = 'done';
      if (nph !== ph) { nav.ph[sid] = nph; navDetLines(); }
    }
    // à la borne : on repart sans toucher « Je repars » (plus de 250 m de la borne, en roulant)
    if (nav.at && f && S.v > 4 && hav([f.lon, f.lat], [nav.at.lon, nav.at.lat]) > 250) navDepart(true);
  }
  function navTrail(D) {
    if (glLost || !map.style) return;                  // carte perdue (relance en cours)
    const T = nav.trail; if (!T || T.R !== nav.base.R) return navLine();
    if (!map.getLayer('nav-cur')) return;
    // position sur la trace principale (jamais en arrière) : projection de la flèche près de la dernière coupure ;
    // sur un détour loin de la trace principale, la coupure attend le retour dessus
    let m = GD.project(T.R, D.ll, T.bs - 50, T.bs + 3000);
    if (m.off > 60) m = GD.project(T.R, D.ll, T.bs, T.bs + 15000);
    // toujours rien près de la dernière coupure : recherche sur toute la trace (au plus toutes les 2 s)
    if (m.off > 60 && performance.now() - T.gT > 2000) { T.gT = performance.now(); const g = GD.project(T.R, D.ll); if (g.off < 40) m = g; }
    if (m.off < 60) T.bs = Math.max(T.bs, m.s);
    // sortie vers une borne prise : la portion de trace principale contournée par le détour ne sert plus
    for (const x of nav.dets) { const ph = nav.ph[x.stop.sid]; if (ph === 'out' || ph === 'at' || ph === 'back') T.bs = Math.max(T.bs, T.R.cum[x.det.mr]); }
    const bs = T.bs;
    let k = T.chunks.length - 1; while (k > 0 && T.chunks[k].d0 > bs) k--;
    const ch = T.chunks[k];
    if (k !== T.cur) {                                          // passage au tronçon suivant : filtres seulement
      ['nav-ahead', 'nav-ahead-casing'].forEach(id => map.setFilter(id, ['>', ['get', 'i'], k]));
      ['nav-cur', 'nav-cur-casing'].forEach(id => map.setFilter(id, ['==', ['get', 'i'], k]));
      T.cur = k; T.s = -1;
    }
    // nouvelle coupure seulement si elle a bougé d'au moins ~1,5 px à l'écran
    const mpp = 156543.03 * Math.cos(D.ll[1] * Math.PI / 180) / 2 ** map.getZoom();
    if (T.s >= 0 && Math.abs(bs - T.s) < Math.max(.5, 1.5 * mpp)) return;
    T.s = bs;
    const P = GD.pointAt(T.R, bs), i = Math.min(P.i, T.R.c.length - 2), L = T.R.cum[i + 1] - T.R.cum[i], t = L ? (bs - T.R.cum[i]) / L : 0;
    const mm = T.merc[i] + (T.merc[i + 1] - T.merc[i]) * t, m0 = T.merc[ch.a], m1 = T.merc[ch.b];
    const frac = m1 > m0 ? Math.max(0, Math.min(1, (mm - m0) / (m1 - m0))) : 0, C = NAV_COL();
    map.setPaintProperty('nav-cur', 'line-gradient', ['step', ['line-progress'], 'rgba(0,0,0,0)', frac, C.line]);
    map.setPaintProperty('nav-cur-casing', 'line-gradient', ['step', ['line-progress'], 'rgba(0,0,0,0)', frac, C.casing]);
  }
  // repères des étapes restantes (même bulle que le trajet planifié)
  function navMarkers() {
    nav.marks?.forEach(m => m.remove());
    nav.marks = nav.S.remainingStops().map(q => {
      if (q.charge) return chargeMarker([q.lon, q.lat], () => openNavCharge(q.sid));
      const el = document.createElement('div'); el.className = 'rt-stop rt-end'; el.innerHTML = q.final ? END_SVG : STOP_SVG;
      return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([q.lon, q.lat]).addTo(map);
    });
  }

  // ----- Batterie (comme ABRP) -----
  // Pas encore de profil véhicule : consommation moyenne fixe (BAT_KWH_KM) sur une batterie de BAT_KWH. Le niveau se
  // règle avec la pastille ou la barre (−, +, glisser) ; il baisse ensuite avec la distance roulée, et le niveau prévu
  // à chaque arrêt en est déduit. Dernier niveau réglé gardé dans le navigateur (ve:navSoc).
  // consommation : profil du véhicule (fiche « Véhicule », ve:car) ; hors guidage, le niveau réglé est la batterie au départ
  // guidage : nav.used = % consommés depuis le départ (vitesse de chaque tronçon parcouru) ; nav.bat = dernier niveau réglé
  const socNow = () => !nav ? socStart : Math.max(0, Math.min(100, nav.bat.soc - (nav.used - nav.bat.used)));
  // guidage : prévision à d mètres devant (sur le tracé suivi), plus m mètres de détour, recharges prévues avant ce point
  // comprises (même calcul que navWalk, pour les arrêts) : peut être négative (autonomie insuffisante)
  // skip : recharge à ne pas compter (celle que l'on cherche à remplacer)
  const socAt = (d, m = 0, skip = null) => {
    const s = nav.st?.s || 0, stops = nav.st?.stops || []; let k = -1;
    if (isEV()) stops.forEach((q, j) => { if (q.charge && (skip == null || q.sid !== skip) && q.inD < d - 1) k = j; });
    const a = k < 0 ? socNow() : Math.max(navSocAt(stops, k, skip), stops[k].charge.socB), d0 = k < 0 ? 0 : stops[k].inD;
    return a - pctR(nav.S.R, s + d0, s + d) - pctOff(m);
  };
  // recharge prévue, en arrivant avec a % : niveau au départ (jamais sous celui de l'arrivée) et durée
  const navChg = (a, c) => ({ b: Math.max(Math.round(a), c.socB), min: c.socB > a ? chargeMin(a, c.socB, c.kw) : 0 });
  const BAT_SVG = p => `<svg viewBox="0 0 26 14" aria-hidden="true"><rect x="1" y="1" width="21" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><rect x="23" y="4.5" width="2.5" height="5" rx="1" fill="currentColor"/><rect x="3.5" y="3.5" width="${Math.max(1, 15 * p / 100).toFixed(1)}" height="7" rx="1.2" fill="currentColor"/></svg>`;
  const batHtml = (p, pill = false) => !isEV() ? '' : pill ? `${BAT_SVG(p)}${Math.round(p)} %` : `<span class="nv-batv${p < 10 ? ' low' : ''}">${BAT_SVG(p)}${pct(p)}</span>`;
  // quiet : réglage automatique (recharge atteinte) : pas de nouvelle planification
  function setSoc(v, { quiet = false, auto = false } = {}) {
    v = Math.max(0, Math.min(100, Math.round(v)));
    socStart = v; store.set('navSoc', v);
    if (nav) {
      nav.bat = { soc: v, used: nav.used };
      // niveau supposé (arrivée à une borne) : pas de repère de calibrage ; saisie : mesure 4 s après le dernier réglage
      clearTimeout(calT); if (auto) nav.calA = null; else calT = setTimeout(calCheck, 4000);
    }
    renderSoc();
    navRefresh();
    if (!quiet) evChanged();
  }
  let calT = 0;
  function calCheck() {
    const a = nav?.calA, b = nav?.bat; if (!b) return;
    nav.calA = { soc: b.soc, used: b.used, odo: nav.odo };             // la saisie devient le repère suivant
    if (!a) return;
    const km = (nav.odo - a.odo) / 1000, real = a.soc - b.soc, pred = b.used - a.used;   // en %
    if (km < 20 || real < 5 || pred <= 0) return;
    const ratio = real / pred; if (ratio < .5 || ratio > 2) return;
    const f0 = calF(), before = refWh(), c = veh.cal ? { ...veh.cal } : { e: CAL_PRIOR, r: CAL_PRIOR * f0, km: 0 };
    c.e += pred * veh.kwh * 10 / f0; c.r += real * veh.kwh * 10; c.km = (c.km || 0) + km;
    if (c.e > CAL_MAX) { const k = CAL_MAX / c.e; c.e *= k; c.r *= k; }
    veh.cal = c; saveCars();
    const after = refWh();
    renderVehSum();
    if (after !== before) { toast(`Conso de référence : ${before} → ${after} Wh/km`); evChanged(); }
  }
  function renderSoc() { if (!nav) renderSum(); socBars(); if (nav) renderUp(true); }
  function socBars() {
    const p = Math.round(socNow());
    $$('.nv-soc').forEach(t => { t.querySelector('i').style.width = p + '%'; t.querySelector('b').textContent = p + ' %'; t.setAttribute('aria-valuenow', p); });
    $$('[data-soc="5"]').forEach(b => { b.disabled = p >= 100; }); $$('[data-soc="-5"]').forEach(b => { b.disabled = p <= 0; });
  }
  $('#btnNavBatX').addEventListener('click', closeOv);
  document.addEventListener('click', e => { const b = e.target.closest('[data-soc]'); if (b) setSoc(socNow() + +b.dataset.soc); });
  // barre : toucher ou glisser pour régler le niveau
  {
    let tr = null;
    const at = e => { const r = tr.getBoundingClientRect(); setSoc((e.clientX - r.left) / r.width * 100); };
    document.addEventListener('pointerdown', e => { const t = e.target.closest('[data-soc-track]'); if (!t) return; tr = t; t.classList.add('drag'); t.setPointerCapture(e.pointerId); at(e); });
    document.addEventListener('pointermove', e => { if (tr) at(e); });
    const end = () => { tr?.classList.remove('drag'); tr = null; };
    document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  }

  // ----- Affichage : bandeau, pastilles, panneau -----
  function navState(st) {
    if (!nav) return;
    const prev = nav.st; nav.st = st;
    // compteur kilométrique (distance roulée sur le tracé ; après un recalcul, la distance repart de 0)
    if (prev && st.s > prev.s && st.s - prev.s < 5000) { nav.odo += st.s - prev.s; nav.used += pctR(nav.S.R, prev.s, st.s); }
    // retour dans l'appli : grand saut en avant (kilomètres roulés sans l'appli) compté dans la batterie, puis niveau demandé
    else if (prev && nav.back && st.s - prev.s >= 5000) { nav.odo += st.s - prev.s; nav.used += pctR(nav.S.R, prev.s, st.s); awayJump(st.s - prev.s); }
    if (!nvIn.classList.contains('swap')) renderBanner();
    renderNavSheet(); navSheets();
    if (nav.view !== 'follow') {
      // en roulant, une manœuvre passe sous 500 m (ou une nouvelle arrive déjà sous 500 m) : retour au suivi
      const near = st.x && !st.arrived && st.v > 3 && st.dist < OV_TURN && (!prev || prev.x !== st.x || prev.dist >= OV_TURN);
      if (near) navFollow(); else viewUi();
    }
    if (st.onRoute && nav.joinNo) nav.joinNo = false;
    navChgTick();
    if (st.off > 25 && !st.arrived && !nav.at) checkMissed();        // recharges (VE) et arrêts en détour (tous modes)
  }
  // Trajet, batterie ou réglage modifié pendant le guidage : tout ce qui montre une prévision est redessiné ensemble.
  // Toute modification passe par ici (navApplyDets, setSoc, evChanged, recalcul, retour au tracé).
  function navRefresh() {
    if (!nav?.st) return;
    renderBanner(); renderNavSheet(); navSheets(true);
    if (current === 'chargers' && chMode?.route) renderCards();
  }
  // fiches ouvertes par-dessus le guidage : tenues à jour à chaque position (listes : toutes les 4 s, ou dès qu'un arrêt change)
  const ovOn = id => !$('#' + id).classList.contains('hidden');
  function navSheets(force) {
    const key = nav.st.stops.map(q => q.sid ?? q.name).join('|'), now = Date.now();
    if (key !== nav.shKey) { nav.shKey = key; force = true; }
    if (ovOn('sheetNavBat')) { socBars(); chkHint(); }
    if (ovOn('sheetCharge') && chEd?.nav) navChargeFill();
    if (!force && now - (nav.shAt || 0) < 4000) return;
    nav.shAt = now;
    renderUp(true);
    if (ovOn('sheetNavStops')) renderNavStops();
    if (current === 'chargers' && chMode?.route) navCardFigs();
  }
  function renderBanner() {
    const st = nav?.st; if (!st) return;
    const A = nav.at, Q = !A && nav.passed ? nav.passed : null; let M = nav.miss && !A && !Q ? nav.miss : null;
    // sortie manquée : prévision du moment ; la question disparaît si la batterie suffit de nouveau (borne ajoutée, niveau réglé)
    if (M) { const E = missEval(); if (!E || E.ok) M = nav.miss = null; else M = { ...M, soc: E.soc, next: E.q.name }; }
    nvBan.classList.toggle('grey', !A && !M && (!!st.rerouting || !!st.lost)); nvBan.classList.toggle('ok', !!st.arrived);
    nvBan.classList.toggle('chg', !!A || !!Q); nvBan.classList.toggle('miss', !!M);
    let h;
    const appIc = id => `<svg class="nv-ic app" viewBox="0 0 24 24"><use href="#i-${id}"/></svg>`;
    // prochaine manœuvre en petit (le bandeau de la sortie manquée ne doit pas cacher le guidage)
    const mini = () => {
      if (!st.x || st.lost) return '';
      const x = st.x, r = GD.road(x), what = x.sign === 4 ? (st.stops[st.stops.length - 1]?.name || 'Arrivée') : x.sign === 5 ? (st.next?.name || 'Étape')
        : [r.ref.split(/[;,]/)[0].trim(), r.name].filter(Boolean).join(' ') || GD.phrase(x).replace(/^./, c => c.toUpperCase());
      return `<div class="nv-mini"><svg viewBox="0 0 24 24">${GD.iconSvg(x)}</svg><span>${GD.fmtDist(st.dist)} · ${esc(what)}</span></div>`;
    };
    if (A) {
      // à la borne : niveau à atteindre pour l'arrêt suivant (recharge ou arrivée), bouton de départ
      const T = chgTarget();
      h = `<div class="nv-icw">${appIc('bolt')}</div>
        <div class="nv-txt"><div class="nv-dist sm">${T.ok ? 'Recharge suffisante' : `Recharge jusqu'à ${T.t} %`}</div>
        <div class="nv-road"><span>${T.ok ? `${pct(T.at)} prévus à ${esc(T.name)}` : T.need > 100 ? `insuffisant pour ${esc(T.name)} : autre recharge à prévoir` : `pour atteindre ${esc(T.name)}`}</span></div></div>
        <button class="nv-join" data-depart>Je<br>repars</button>`;
    } else if (Q) {
      h = `<div class="nv-icw">${appIc('bolt')}</div>
        <div class="nv-txt"><div class="nv-dist sm">${esc(Q.name)} dépassée</div>
        <div class="nv-road"><span>pendant votre absence : avez-vous rechargé ?</span></div>${mini()}</div>
        <div class="nv-btns"><button class="nv-join" data-passed-yes>Oui</button><button class="nv-join ghost" data-passed-no>Non</button></div>`;
    } else if (M) {
      h = `<div class="nv-icw">${appIc('alert')}</div>
        <div class="nv-txt"><div class="nv-dist sm">${esc(M.title || 'Sortie manquée')}</div>
        <div class="nv-road"><span>${pct(M.soc)} prévus à ${esc(M.next)} : choisir une autre borne ?</span></div>${mini()}</div>
        <div class="nv-btns"><button class="nv-join" data-miss-yes>Choisir</button><button class="nv-join ghost" data-miss-no>Non</button></div>`;
    } else if (st.lost && !st.arrived && !st.rerouting) {
      // hors du tracé : pas de recalcul automatique, on propose de guider vers le tracé (la trace principale ne change pas)
      h = `<div class="nv-icw">${nav.joining ? '<div class="nv-spin"></div>' : `<svg class="nv-ic" viewBox="0 0 24 24">${GD.iconSvg({ sign: -98 })}</svg>`}</div>
        <div class="nv-txt"><div class="nv-dist sm">${st.lost === 'wrong' ? 'Mauvais sens' : 'Hors du tracé'}</div>
        <div class="nv-road"><span>${nav.joining ? 'Calcul du retour…' : st.lost === 'wrong' ? 'Vous vous éloignez de l\'arrivée' : `Tracé à ${GD.fmtDist(st.off)}`}${nav.joining || nav.joinNo ? '' : ' · revenir sur la trace principale ?'}</span></div></div>
        ${nav.joining ? '' : nav.joinNo ? '<button class="nv-join ghost" data-join>Revenir</button>'
          : '<div class="nv-btns"><button class="nv-join" data-join>Revenir</button><button class="nv-join ghost" data-join-no>Non</button></div>'}`;
    } else if (st.arrived) {
      const d = st.next || {};
      h = `<div class="nv-icw"><svg class="nv-ic" viewBox="0 0 24 24">${GD.iconSvg({ sign: 4 })}</svg></div><div class="nv-txt"><div class="nv-dist sm">Vous êtes arrivé</div><div class="nv-road"><span>${esc(d.name || '')}</span></div></div>`;
    } else if (st.rerouting) {
      h = `<div class="nv-icw"><div class="nv-spin"></div></div><div class="nv-txt"><div class="nv-dist sm">Recalcul de l'itinéraire…</div><div class="nv-road"><span>Étapes ou options modifiées</span></div></div>`;
    } else if (st.x) {
      const x = st.x, r = GD.road(x);
      const name = x.sign === 4 ? (st.stops[st.stops.length - 1]?.name || 'Destination') : x.sign === 5 ? (st.next?.name || 'Étape') : r.name;
      const ref = x.sign === 4 || x.sign === 5 ? '' : r.ref.split(/[;,]/)[0].trim();
      const sub = !name && !ref ? (x.sign === 6 && x.exit ? `${x.exit}e sortie` : GD.phrase(x).replace(/^./, c => c.toUpperCase())) : name;
      h = `<div class="nv-icw"><svg class="nv-ic" viewBox="0 0 24 24">${GD.iconSvg(x)}</svg>${x.sign === 6 && x.exit ? `<span class="nv-exit">${x.exit}</span>` : ''}</div>
        <div class="nv-txt"><div class="nv-dist">${GD.fmtDist(st.dist)}</div>
        <div class="nv-road">${ref ? `<span class="nv-ref ${refCls(ref)}">${esc(ref)}</span>` : ''}<span>${esc(sub || '')}</span></div></div>`;
    } else h = '';
    setHtml(nvIn, h);
    const kmh = Math.round(st.v * 3.6);
    $('#nvV').textContent = kmh;
    const lim = st.lost ? 0 : st.limit;                 // hors du tracé : la limitation du tracé ne vaut pas ici
    $('#nvLim').hidden = !lim; $('#nvLim').textContent = lim ? Math.round(lim) : '';
    $('#nvSpeed').classList.toggle('over', !!lim && kmh > Math.round(lim) + 2);
    const then = !A && !M && !st.arrived && !st.rerouting && st.after && st.dist < 300;
    $('#nvThen').hidden = !then;
    if (then) {
      const a = st.after, r = GD.road(a), ref = r.ref.split(/[;,]/)[0].trim();
      $('#nvThenIc').innerHTML = GD.iconSvg(a);
      $('#nvThenRoad').textContent = a.sign === 4 ? (st.stops[st.stops.length - 1]?.name || 'Destination') : [ref, r.name].filter(Boolean).join(' · ') || GD.phrase(a).replace(/^./, c => c.toUpperCase());
      $('#nvThenD').textContent = 'à ' + GD.fmtDist(Math.max(0, a.d - st.x.d));
    }
    setHtml($('#nvBat'), batHtml(socNow(), true));
    $('#nvGps').hidden = !st.gpsWeak || st.arrived || !!nav.at;      // à la borne : à l'arrêt, sans importance
    $('#nvSpeed').hidden = !!st.arrived;
    $('#nvSimTag').hidden = !SIM || st.arrived;
    if (SIM) {
      const sm = nav.S.sim, paused = !!sm?.paused, wait = !paused && !!nav.at;
      const h = `<svg viewBox="0 0 24 24" fill="currentColor">${paused || wait ? '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>' : '<path d="M7 5v14l12-7z"/>'}</svg>`
        + (paused ? 'Simulation en pause' : wait ? 'Pause : à la borne' : `Simulation ×${st.sim || 1}${sm && typeof sm.f === 'object' ? ' · auto' : ''}`);
      if ($('#nvSimTag').innerHTML !== h) $('#nvSimTag').innerHTML = h;
      $('#nvSimTag').classList.toggle('fast', !paused && !wait && st.sim > 1); $('#nvSimTag').classList.toggle('paused', paused || wait);
    }
  }
  // dispo d'une borne du trajet : « ● 3/6 » (libres / total) en vert ou rouge ; rien si inconnue ou option coupée
  function navAvail(sid) {
    const s = byId.get(sid), a = s ? avail(s) : 'none'; if (a === 'none') return '';
    const x = status[s.id];
    return `<span class="nv-av ${a}" title="${x[0]} libre(s) sur ${x[1]} point(s) renseigné(s)">${x[0]}/${Math.max(s.stalls, x[1])}</span>`;
  }
  // bloc de la tuile repliée : « ● 3/6 » + fraîcheur ; atténué au-delà d'1 h ; « 6 pts · pas de données » si inconnue
  function navAvailBox(sid) {
    const s = byId.get(sid); if (!s) return null;
    const a = avail(s), x = status[s.id];
    if (a === 'none') return drv.avail && s.stalls ? { cls: '', h: `<b>${s.stalls} pt${s.stalls > 1 ? 's' : ''}</b><small>pas de données</small>` } : null;
    const stale = Date.now() / 60000 - x[2] > 60 ? ' stale' : '';
    return { cls: a + stale, h: `<b>${x[0]}/${Math.max(s.stalls, x[1])}</b><small>${ago(x[2])}</small>` };
  }
  const stopIcon = (q, k) => q.final ? '<svg class="i"><use href="#i-flag"/></svg>' : `<span class="nv-num">${k}</span>`;
  function renderNavSheet() {
    const st = nav?.st; if (!st) return;
    const now = Date.now(), dest = st.stops[st.stops.length - 1] || st.next || {};
    // aperçu du trajet complet : la tuile passe à l'arrivée (temps, heure, distance, batterie à l'arrivée)
    const toDest = nav.view === 'trip' && !st.arrived;
    // (temps de charge compris, comme la ligne de l'arrivée du panneau déplié)
    const last = st.stops.length - 1, nx = toDest ? dest : st.next || {}, T = toDest ? st.destT + navChargeMs(st.stops, last) / 1000 : st.nextT, Dd = toDest ? st.destD : st.nextD;
    nav.tile = nav.view;
    const big = $('#nvBig');
    big.className = 'nv-big' + (st.arrived ? ' ok' : st.rerouting ? ' grey' : '');
    // comme ABRP : temps jusqu'au prochain arrêt (étape ou arrivée)
    big.textContent = st.arrived ? 'Arrivé' : (st.rerouting ? '≈ ' : '') + fmtDur(T * 1000);
    $('#nvSub').textContent = st.arrived ? `à ${hhmm(now)}` : st.rerouting ? 'Recalcul en cours…' : `${hhmm(now + T * 1000)} · ${GD.fmtDist(Dd)}`;
    const num = nav.S.reached + 1;
    // comme ABRP : prochain arrêt et batterie prévue à son arrivée
    $('#nvNext').innerHTML = st.arrived ? '' : `<svg class="i"${nx.charge ? ' style="color:var(--green)"' : ''}><use href="#i-${nx.final ? 'flag' : nx.charge ? 'bolt' : 'pin'}"/></svg><span>${esc(nx.name || '')}</span>${batHtml(last < 0 ? socNow() : navSocAt(st.stops, toDest ? last : 0))}`;
    const ab = !st.arrived && nx.charge && isEV() ? navAvailBox(nx.sid) : null, av = $('#nvAv');
    av.hidden = !ab;
    if (ab) { const c = 'nv-avb ' + ab.cls; if (av.className !== c) av.className = c; if (av.innerHTML !== ab.h) av.innerHTML = ab.h; }
    $('#nvDone').hidden = !st.arrived;
    renderUp();
    if (!sheets.nav.classList.contains('expanded')) return;
    renderSoc();
    // panneau déplié (comme ABRP) : « N arrêts » (ouvre la liste), puis l'arrivée avec son heure et la batterie prévue
    const rest = st.stops, mid = rest.filter(q => !q.final);
    let h = '';
    if (rest.length && !st.arrived) {
      if (mid.length) {
        // prochain arrêt (celui du temps affiché en grand), puis les autres
        const q = mid[0], ch = q.charge && isEV(), a = navSocAt(rest, 0), C = ch && navChg(a, q.charge);
        h += `<button class="nv-row" ${ch ? `data-nv-chg="${q.sid}"` : 'data-nv-stops'}><svg class="i"${ch ? ' style="color:var(--green)"' : ''}><use href="#i-${ch ? 'bolt' : 'pin'}"/></svg><div class="nm"><b>${esc(q.name)}</b><small>${batHtml(a)}${ch ? ` → ${C.b} % · ~${C.min} min` : ''}${ch ? navAvail(q.sid) : ''}</small></div><span class="tm">${hhmm(now + q.inT * 1000)}</span></button>`;
        if (mid.length > 1) h += `<button class="nv-row" data-nv-stops><svg class="i"><use href="#i-pin"/></svg><div class="nm"><b>${mid.length - 1} autre${mid.length > 2 ? 's' : ''} arrêt${mid.length > 2 ? 's' : ''}</b></div><svg class="i sm"><use href="#i-down"/></svg></button>`;
      }
      h += `<button class="nv-row" data-nv-trip><svg class="i"><use href="#i-flag"/></svg><div class="nm"><b>${esc(dest.name)}</b><small>${batHtml(navSocAt(rest, rest.length - 1))}</small></div><span class="tm">${hhmm(now + dest.inT * 1000 + navChargeMs(rest, rest.length - 1))}</span></button>`;
    } else h = `<div class="nv-row"><svg class="i"><use href="#i-flag"/></svg><div class="nm"><b>${esc(dest.name || '')}</b><small>Arrivé à ${hhmm(now)}</small></div></div>`;
    setHtml($('#nvCard'), h);
  }
  // feuille « Arrêts » : toutes les étapes restantes, durée et distance entre elles, retirer une étape
  function renderNavStops() {
    const st = nav?.st; if (!st) return;
    const now = Date.now(), num0 = nav.S.reached + 1;
    setHtml($('#nvStops'), st.stops.map((q, k) => {
      const p = st.stops[k - 1], leg = k ? `<div class="nv-leg">${fmtDur((q.inT - p.inT) * 1000)} · ${GD.fmtDist(q.inD - p.inD)}</div>` : '';
      const soc = navSocAt(st.stops, k), ch = q.charge && isEV(), C = ch && navChg(soc, q.charge);
      const what = q.final ? 'Arrivée' : ch ? `Recharge jusqu'à ${C.b} % · ~${C.min} min` : 'Étape ' + (num0 + k);
      return leg + `<div class="nv-stop"><div class="t"><svg class="i"${ch ? ' style="color:var(--green)"' : ''}><use href="#i-${q.final ? 'flag' : ch ? 'bolt' : 'pin'}"/></svg><span>${esc(q.name)}</span><b>${hhmm(now + q.inT * 1000 + navChargeMs(st.stops, k))}</b></div>
        <small>${what} · dans ${GD.fmtDist(q.inD)}</small>
        <small>${batHtml(soc)}${ch ? navAvail(q.sid) : ''}</small>
        ${q.final ? '' : ch ? `<button class="x" data-nv-chdel="${q.sid}">Retirer la recharge</button>` : `<button class="x" data-nv-del="${k}">Retirer l'étape</button>`}</div>`;
    }).join(''));
  }
  function setNavExpanded(on) {
    sheets.nav.classList.toggle('expanded', on); document.body.classList.toggle('nv-exp', on);
    renderNavSheet(); syncPad(); setTimeout(navPad, 380);
  }
  // panneau : toucher la poignée ou l'en-tête = déplier / replier ; glisser vers le haut / le bas aussi
  {
    let d = null;
    const down = e => { d = { y: e.clientY, id: e.pointerId, nx: !!e.target.closest?.('#nvNext, #nvAv') }; e.currentTarget.setPointerCapture(e.pointerId); };
    const up = e => {
      if (!d || e.pointerId !== d.id) return;
      const dy = e.clientY - d.y, nx = d.nx; d = null;
      const ex = sheets.nav.classList.contains('expanded');
      // toucher le prochain arrêt (panneau replié) : aperçu jusqu'à lui
      if (Math.abs(dy) < 8 && nx && !ex && nav?.st && !nav.st.arrived) {
        // recharge : la fiche de la borne (remplace l'aperçu de l'étape) ; autre étape : aperçu jusqu'à elle
        const q = nav.view === 'trip' ? null : nav.st.next;
        return onTap(() => { if (nav) q?.charge && isEV() ? openNavCharge(q.sid) : navOverview('next'); });
      }
      if (Math.abs(dy) < 8) onTap(() => setNavExpanded(!ex)); else if (dy < -30 && !ex) setNavExpanded(true); else if (dy > 30 && ex) setNavExpanded(false);
    };
    for (const z of [$('#nvGrip'), $('#nvHead')]) { z.addEventListener('pointerdown', down); z.addEventListener('pointerup', up); z.addEventListener('pointercancel', () => { d = null; }); }
  }
  map.on('click', () => { if (nav && sheets.nav.classList.contains('expanded')) setNavExpanded(false); });
  $('#nvCard').addEventListener('click', e => {
    const cg = e.target.closest('[data-nv-chg]'); if (cg) return openNavCharge(+cg.dataset.nvChg || cg.dataset.nvChg);
    if (e.target.closest('[data-nv-stops]')) { renderNavStops(); openOv('sheetNavStops'); }
    // ligne de l'arrivée : aperçu du trajet complet (une fois le panneau replié)
    if (e.target.closest('[data-nv-trip]')) { setNavExpanded(false); setTimeout(() => navOverview('trip'), 380); }
  });
  $('#btnNavStopsX').addEventListener('click', closeOv);
  $('#nvStops').addEventListener('click', e => {
    const c = e.target.closest('[data-nv-chdel]'); if (c) { closeOv(); return navRemoveCharge(+c.dataset.nvChdel); }
    const b = e.target.closest('[data-nv-del]'); if (b) { closeOv(); navSkip(+b.dataset.nvDel); }
  });

  // ----- Étapes pendant le guidage : passer, retirer, ajouter (recalcul depuis la position) -----
  function navSkip(k) {
    if (!nav) return;
    const rest = nav.S.remainingStops();
    if (!rest[k] || rest[k].final) return;
    toast(`Étape retirée : ${rest[k].name}`);
    nav.S.reroute(undefined, rest.filter((_, j) => j !== k)).then(() => nav && navMarkers(), () => toast('Impossible de retirer l\'étape : réessayez'));
  }
  // choix : modifier la trace principale (nouveau tracé par l'arrêt) ou détour (sortie, arrêt, retour sur la trace)
  let navAddPending = null;
  function navAddStop(x) {
    if (!nav) return;
    navAddPending = x;
    $('#stopModeTxt').textContent = x.name || x.label || 'Arrêt';
    setTimeout(() => { if (nav && navAddPending === x) openOv('sheetNavStopMode'); }, 0);   // après closeAll() de l'appelant
  }
  $('#btnStopModeX').addEventListener('click', () => { navAddPending = null; closeOv(); });
  $('#btnStopMain').addEventListener('click', () => { const x = navAddPending; navAddPending = null; closeOv(); if (x) navAddStopMain(x); });
  $('#btnStopDet').addEventListener('click', () => { const x = navAddPending; navAddPending = null; closeOv(); if (x) navAddDetour(x); });
  // détour vers un arrêt (comme une recharge) : la trace principale ne change pas
  async function navAddDetour(x) {
    if (!nav) return;
    const name = x.name || x.label || 'Arrêt', sid = 'p:' + x.lon.toFixed(5) + ',' + x.lat.toFixed(5);
    if (nav.S.remainingStops().some(q => q.sid === sid)) return toast('Cet endroit est déjà un arrêt');
    const B = nav.base, R = B.R, here = navBaseS(), m = GD.project(R, [x.lon, x.lat], here, R.total);
    if (m.s < here + 400) return toast('Arrêt déjà dépassé : choisissez « Modifier la trace principale »');
    toast('Calcul du détour…');
    let det;
    try { det = await detourFor(R, { s: { id: sid, lon: x.lon, lat: x.lat, net: name }, d: m.s, off: m.off }, navBounds(here)(m.s)); }
    catch { return toast('Détour impossible : réessayez'); }
    if (!nav || nav.base !== B) return;
    const stop = { name, label: x.label || name, lon: x.lon, lat: x.lat, icon: x.icon || 'pin', final: false, sid };
    if (det) {
      if (nav.dets.some(y => !(det.mr <= y.det.mi || det.mi >= y.det.mr))) return toast('Trop proche d\'un autre détour : choisissez « Modifier la trace principale »');
      nav.dets.push({ det, stop });
    } else B.stops = [...B.stops, { ...stop, bi: GD.segAt(R, m.s) }].sort((a, b) => a.bi - b.bi);
    navApplyDets(); navSave();
    toast(det && det.extraT > 60 ? `Arrêt ajouté en détour : ${name} · +${Math.round(det.extraT / 60)} min` : `Arrêt ajouté : ${name}`);
  }
  function navAddStopMain(x) {
    if (!nav) return;
    const S = nav.S, rest = S.remainingStops();
    // placée avant la première étape plus loin qu'elle sur le tracé
    const at = GD.project(S.R, [x.lon, x.lat]).s, k = Math.max(0, rest.findIndex(q => q.d > at));
    const p = { name: x.name || x.label || 'Étape', label: x.label, lon: x.lon, lat: x.lat, icon: x.icon, final: false };
    toast(`Arrêt ajouté : ${p.name}`);
    S.reroute(undefined, [...rest.slice(0, k), p, ...rest.slice(k)]).then(() => nav && navMarkers(), () => toast('Impossible d\'ajouter cet arrêt : réessayez'));
  }
  $('#nvAdd').addEventListener('click', () => openOv('sheetNavAdd'));
  $('#btnNavAddX').addEventListener('click', closeOv);
  $('#btnNavAddCh').addEventListener('click', () => { closeOv(); chMode = { route: true }; openSheet('chargers'); });
  $('#btnNavAddQ').addEventListener('click', () => { closeOv(); pickAddress('Ajouter un arrêt', x => { navAddStop(x); closeAll(); }, 'nav'); });
  $('#nvShare').addEventListener('click', async () => {
    const st = nav?.st; if (!st) return;
    const dest = st.stops[st.stops.length - 1], at = hhmm(Date.now() + st.destT * 1000 + navChargeMs(st.stops, st.stops.length - 1));
    const text = `J'arrive à ${dest.name} vers ${at} (${GD.fmtDist(st.destD)} restants)`, url = `https://www.google.com/maps/search/?api=1&query=${dest.lat},${dest.lon}`;
    try { if (navigator.share) await navigator.share({ title: 'Mon arrivée', text, url }); else { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Copié'); } } catch {}
  });
  $('#nvOpts').addEventListener('click', () => openSheet('options'));
  nvBan.addEventListener('click', e => {
    if (e.target.closest('[data-join]')) navRejoin();
    if (e.target.closest('[data-join-no]')) { nav.joinNo = true; renderBanner(); }      // « Revenir » reste proposé, sans « Non »
  });
  // ----- Simulation : vitesse et pause (pastille « Simulation ») -----
  const simKey = f => typeof f === 'object' ? 'auto' + f.fast : String(f);
  function renderSim() {
    const sm = nav?.S.sim; if (!sm) return;
    const k = simKey(sm.f);
    [$('#segSim'), $('#segSimAuto')].forEach(g => g.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === k)));
    $('#btnSimPause').textContent = sm.paused ? 'Reprendre' : 'Mettre en pause';
  }
  $('#nvSimTag').addEventListener('click', () => { if (!nav?.S.sim) return; renderSim(); openOv('sheetSim'); });
  $('#btnSimX').addEventListener('click', closeOv);
  for (const g of ['#segSim', '#segSimAuto']) $(g).addEventListener('click', e => {
    const b = e.target.closest('button'), sm = nav?.S.sim; if (!b || !sm) return;
    const v = b.dataset.v;
    sm.f = /^auto/.test(v) ? { auto: true, fast: +v.slice(4) } : +v; sm.step_ = null; sm.paused = false;
    renderSim(); renderBanner(); setTimeout(closeOv, 200);
  });
  $('#btnSimPause').addEventListener('click', () => { const sm = nav?.S.sim; if (!sm) return; sm.paused = !sm.paused; renderSim(); renderBanner(); setTimeout(closeOv, 200); });
  $('#nvSimOff').addEventListener('click', () => { nav?.S.sim?.offRoad(); setNavExpanded(false); toast('Simulation : la voiture quitte le trajet'); });
  $('#nvEnd').addEventListener('click', stopNav);
  $('#nvDone').addEventListener('click', stopNav);

  // ----- Événements de la session -----
  let sayT = 0;
  function navEvent(type, data) {
    if (!nav) return;
    if (type === 'maneuver' && !data.first) {          // la nouvelle consigne remplace l'ancienne en glissant
      nvIn.classList.add('swap'); setTimeout(() => { nvIn.classList.remove('swap'); renderBanner(); }, 200);
    }
    if (type === 'say' && SIM) {                        // simulation : annonces aussi écrites (tests sans le son)
      $('#nvSay').textContent = data; $('#nvSay').classList.remove('hidden');
      clearTimeout(sayT); sayT = setTimeout(() => $('#nvSay').classList.add('hidden'), 3500);
    }
    if (type === 'rerouted' && data?.path) {
      // recalcul complet (écart, étape ajoutée / retirée) : il passe par les bornes restantes, qui sont désormais sur la trace principale
      nav.base = { path: data.path, R: nav.S.R, stops: nav.S.R.stops.map(q => ({ ...q, bi: q.ci })) }; nav.dets = []; nav.join = null;
      navLine(); navMarkers(); refreshTollTags();
      // la session envoie sa nouvelle position juste après : affichages refaits avec elle
      setTimeout(() => { if (!nav) return; navRefresh(); if (nav.view !== 'follow') navOverview(nav.view); navSave(); }, 0); }
    if (type === 'lost' || type === 'found') { renderBanner(); renderNavSheet(); }
    if (type === 'stop' && data.charge && isEV()) {
      // étape comptée alors qu'on est loin de la borne (positions reprises après une absence) : dépassée sans l'appli
      const f = nav.S.lastFix;
      if (f && hav([f.lon, f.lat], [data.lon, data.lat]) > 300) passedCharge(data); else navArrive(data);
    } else if (type === 'stop' && !data.charge && data.sid != null && nav.ph[data.sid]) { nav.ph[data.sid] = 'back'; navDetLines(); }
    else if (type === 'stop') { toast(`Étape atteinte : ${data.name}`); navMarkers(); }
    if (type === 'arrive') { navMarkers(); renderBanner(); renderNavSheet(); }
    if (type === 'denied') toast('Position refusée : le guidage a besoin de la localisation');
  }

  // ---------- Modes, véhicule et recharges (mode VE, recharges proposées) ----------
  // Recharges : la trace principale (variante choisie) ne change jamais quand on ajoute ou retire une borne. Chaque borne
  // est rejointe par un détour calculé à part (1 requête : point du tracé avant la borne → borne → point après, avec les caps
  // pour ne pas faire demi-tour), réduit à la portion qui quitte réellement le tracé : c'est la « trace secondaire ».
  // Le guidage suit le tracé recomposé (principal jusqu'à la sortie, détour, principal après le retour) : ajouter ou retirer
  // une borne pendant le guidage ne recalcule rien d'autre (retrait : aucune requête).
  const MODE_TXT = { nav: 'Itinéraire et guidage, sans aucune notion de recharge.',
    ev: 'Batterie prévue tout au long du trajet ; recharges proposées une fois l\'itinéraire calculé, modifiables ensuite.' };
  function setMode(m) {
    if (!MODE_TXT[m]) return;
    const was = appMode; appMode = m; store.set('mode', m);
    document.body.classList.remove('m-nav', 'm-ev'); document.body.classList.add('m-' + m);
    $$('[data-mode-seg]').forEach(x => setSeg(x, m)); $$('[data-mode-desc]').forEach(x => { x.textContent = MODE_TXT[m]; });
    setChVis(); renderVehSum(); renderSoc();
    // première fois en mode VE : on demande les informations du véhicule
    if (m !== 'nav' && was !== m && !store.get('cars', null)) openVeh(true);
    if (nav) { navLine(); renderBanner(); renderNavSheet(); }
    evChanged(true); syncPad();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-mode-seg] button'); if (b) { navigator.vibrate?.(10); setMode(b.dataset.v); }
    if (e.target.closest('[data-open-veh]')) openVeh(false);
  });
  // un réglage électrique a changé (mode, véhicule, batterie, options) : prévisions et recharges recalculées
  let evT = 0;
  function evChanged(now = false) {
    clearTimeout(evT);
    evT = setTimeout(() => {
      if (nav) { navMarkers(); return navRefresh(); }
      if (rt?.plan?.vars?.length && !rt.plan.busy) { renderPlan({ scroll: false }); setLines(rt.legs); placePoints(); updateRouteChargers(); }
      if (current === 'chargers' && chMode?.route) renderCards();
    }, now ? 0 : 400);
  }

  // ----- Véhicule -----
  const VEH_F = [
    { k: 'kwh', lb: 'Batterie utile', sub: 'capacité réellement utilisable', u: 'kWh', step: 1, min: 10, max: 200 },
  ];
  const num = v => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  const WH_MIN = 50, WH_MAX = 600;
  // ligne du véhicule (accueil, options) : nom, puis batterie au départ · température · conso de référence
  const renderSum = () => $$('[data-veh-sum]').forEach(x => {
    x.innerHTML = `<b>${esc(veh.name)}</b><small>${Math.round(socStart)} % · ${tempC} °C · ${refWh()} Wh/km</small>`; });
  function renderVehSum() {
    const m = consModel();
    // ligne unique : véhicule · batterie au départ · température · conso de référence
    renderSum();
    renderChk();
  }
  // ----- Avant de partir (mode VE) -----
  // Une ligne sur l'accueil (et dans les options) résume véhicule, batterie au départ, température et conso de
  // référence ; elle ouvre la fiche « Avant de partir », qui regroupe tout : choix du véhicule, les trois valeurs,
  // « Confirmer ». Pas de fenêtre au démarrage : tant que les valeurs du jour ne sont pas confirmées, une pastille
  // orange le signale, et lancer un itinéraire ouvre d'abord la fiche (« Confirmer et tracer »). Confirmation gardée
  // pour la session, par véhicule ; redemandée au retour dans l'appli après plus d'une heure (le navigateur garde
  // souvent la page en mémoire, sans vrai redémarrage). Température pré-remplie par la météo (Open-Meteo).
  const vehOk = () => !isEV() || vehOkId === veh.id;
  const CHK_AWAY = 3600e3;
  { let away = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { away = Date.now(); return; }
      if (away && Date.now() - away >= CHK_AWAY && !nav) { vehOkId = null; tempSrc = ''; renderChk(); }
    });
  }
  function renderChk() {
    const m = consModel();
    $('#chkCars').innerHTML = cars.list.map(c => `<button class="chip${c.id === veh.id ? ' on' : ''}" data-chk-car="${c.id}"><svg class="i sm"><use href="#i-car"/></svg>${esc(c.name)}</button>`).join('')
      + '<button class="chip" data-chk-new aria-label="Nouveau véhicule"><svg class="i sm"><use href="#i-plus"/></svg></button>';
    $$('[data-chk]').forEach(x => {
      x.querySelector('[data-chk-refv]').innerHTML = `${refWh()}<small>Wh/km</small>`;
      x.querySelector('[data-chk-refsub]').textContent = '110 km/h, 23 °C' + (veh.cal?.km >= 1 ? ` · calibrée sur ${Math.round(veh.cal.km)} km` : '');
      x.querySelector('[data-chk-tempv]').innerHTML = `${tempC}<small>°C</small>`;
      const ts = x.querySelector('[data-chk-tempsub]');
      ts.textContent = tempSrc === 'meteo' ? `météo actuelle${tempAt ? ' · ' + tempAt : ''}` : tempSrc === 'wait' ? 'météo…' : tempSrc === 'manual' ? 'réglée à la main' : 'extérieure, sur le trajet';
      ts.classList.toggle('auto', tempSrc === 'meteo');
      x.querySelector('[data-chk-note]').textContent = `≈ ${Math.round(m.comb)} Wh/km en mixte · autonomie ≈ ${Math.round(veh.kwh * 1000 / m.comb)} km`;
    });
    $$('[data-veh-dot]').forEach(x => { x.hidden = vehOk(); });
    syncPad();
  }
  // run : itinéraire à lancer après la confirmation (sinon simple confirmation)
  function openChk(run = null) {
    chkRun = run; $('#btnChkOk').textContent = run ? 'Confirmer et tracer' : 'Confirmer';
    if (!vehOk()) fetchTemp();
    renderChk(); renderSoc(); openOv('sheetVehChk'); $('#sheetVehChk').scrollTop = 0;
  }
  // renvoie true si la confirmation est demandée d'abord
  function needChk(run) {
    if (vehOk()) return false;
    openChk(run);
    return true;
  }
  // ----- Température : météo actuelle (Open-Meteo, sans clé) à ma position, sinon au centre de la carte -----
  // Demandée à l'ouverture de la fiche tant que les valeurs du jour ne sont pas confirmées ; un réglage à la main
  // (− / +) l'emporte. Gardée 30 min pour le même endroit (à 10 km près).
  let tempSrc = '', tempAt = '', tempQ = null;
  async function fetchTemp() {
    if (tempSrc === 'manual' || !isEV()) return;
    const c = me || map.getCenter(), lat = +c.lat.toFixed(3), lon = +c.lng.toFixed(3);
    if (tempQ && Date.now() - tempQ.t < 1800e3 && hav([tempQ.lon, tempQ.lat], [lon, lat]) < 10000) { if (tempQ.v != null) applyTemp(tempQ.v); return; }
    tempSrc = 'wait'; renderChk();
    try {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m&timezone=auto`, { signal: ctl.signal });
      clearTimeout(to);
      const v = (await r.json())?.current?.temperature_2m;
      if (typeof v !== 'number') throw new Error('météo');
      tempQ = { t: Date.now(), lat, lon, v };
      if (tempSrc === 'wait') applyTemp(v);
    } catch { tempQ = { t: Date.now(), lat, lon, v: null }; if (tempSrc === 'wait') { tempSrc = ''; renderChk(); } }
  }
  function applyTemp(v) {
    tempSrc = 'meteo'; tempAt = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const t = Math.max(-20, Math.min(35, Math.round(v)));
    if (t !== tempC) { tempC = t; store.set('temp', tempC); vehChanged(); } else renderChk();
  }
  function setRef(d) {    // réglage à la main : nouveau point de départ du calibrage (km gardés)
    const ref = Math.max(60, Math.min(500, refWh() + d));
    veh.cal = { e: CAL_PRIOR, r: CAL_PRIOR * ref / veh.wh.hwyM, km: veh.cal?.km || 0 }; vehChanged();
  }
  function setTemp(d) { tempSrc = 'manual'; tempC = Math.max(-20, Math.min(35, tempC + d)); store.set('temp', tempC); vehChanged(); }
  // nouveau profil : part des valeurs du profil affiché, à ajuster dans la fiche Véhicule
  function addCar() {
    veh = newCar(`Voiture ${cars.list.length + 1}`, { kwh: veh.kwh, wh: { ...veh.wh }, curve: veh.curve }); cars.list.push(veh);
    vehChanged();
  }
  document.addEventListener('click', e => {
    const r = e.target.closest('[data-chk-ref]'); if (r) setRef(+r.dataset.chkRef);
    const t = e.target.closest('[data-chk-temp]'); if (t) setTemp(+t.dataset.chkTemp);
    if (e.target.closest('[data-open-chk]')) openChk();
    const c = e.target.closest('[data-chk-car]');
    if (c && c.dataset.chkCar !== veh.id) { navigator.vibrate?.(10); veh = cars.list.find(x => x.id === c.dataset.chkCar) || veh; vehChanged(); }
    if (e.target.closest('[data-chk-new]')) { addCar(); openVeh(false, true); setTimeout(() => { $('#vehName').focus(); $('#vehName').select(); }, 50); }
    if (e.target.closest('#btnChkProfile')) openVeh(false, true);
    if (e.target.closest('[data-chk-ok]')) {
      navigator.vibrate?.(10);
      const run = chkRun;
      vehOkId = veh.id; chkRun = null; saveCars(); closeOv(); renderChk();
      if (run) run(); else toast(`${veh.name} : ${refWh()} Wh/km, ${tempC} °C, ${Math.round(socStart)} % au départ`);
    }
  });
  $('#btnVehChkX').addEventListener('click', () => { chkRun = null; closeOv(); });
  function renderVehCons() {
    const m = consModel(), w = v => Math.round(m.at(v));
    $('#vehTemp').innerHTML = `${tempC}<small>°C</small>`;
    $('#vehRef').innerHTML = `${refWh()}<small>Wh/km</small>`;
    $('#vehRefSub').textContent = '110 km/h, 23 °C · ' + (veh.cal ? (veh.cal.km >= 1 ? `calibrée sur ${Math.round(veh.cal.km)} km` : 'réglée à la main') : 'EV Database, calibrée en roulant');
    $('#btnVehRefReset').hidden = !veh.cal;
    $('#vehCons').textContent = `À ${tempC} °C : ${w(50)} Wh/km à 50 km/h, ${w(90)} à 90, ${w(110)} à 110, ${w(130)} à 130 km/h · autonomie ≈ ${Math.round(veh.kwh * 1000 / m.comb)} km en mixte.`;
  }
  function renderVeh() {
    $('#vehCars').innerHTML = cars.list.map(c => `<button class="chip${c.id === veh.id ? ' on' : ''}" data-car="${c.id}"><svg class="i sm"><use href="#i-car"/></svg>${esc(c.name)}</button>`).join('')
      + '<button class="chip" data-car-new><svg class="i sm"><use href="#i-plus"/></svg>Nouveau</button>';
    $('#vehName').value = veh.name;
    $('#vehRows').innerHTML = VEH_F.map(f => `<div class="veh-row"><div class="lb">${f.lb}<small>${f.sub}</small></div>
      <button class="sq" data-veh="${f.k}" data-d="-1" aria-label="Moins">−</button><b>${num(veh[f.k])}<small>${f.u}</small></b><button class="sq" data-veh="${f.k}" data-d="1" aria-label="Plus">+</button></div>`).join('');
    $$('#vehWh input').forEach(i => { i.value = veh.wh[i.dataset.wh]; i.classList.remove('bad'); });
    $('#btnVehDel').hidden = cars.list.length < 2; disarmVehDel();
    renderVehCons(); renderCurve();
  }
  // ----- courbe de recharge (édition) -----
  const CV = { l: 34, r: 330, t: 14, b: 186 };          // zone du graphe dans le viewBox 340 × 210
  let curvePt = 3, curveMax = 0, curveDrag = null;
  const curveScale = () => Math.max(50, Math.ceil(Math.max(...veh.curve) * 1.15 / 50) * 50);
  const cvX = i => CV.l + (CV.r - CV.l) * i / 10, cvY = v => CV.b - (CV.b - CV.t) * v / curveMax;
  // puissance moyenne de a à b % (énergie / temps, comme EVKX)
  const curveAvg = (a, b) => { let h = 0; for (let x = a; x < b; x++) h += 1 / Math.max(1, curveAt(x + .5)); return (b - a) / h; };
  function renderCurve() {
    if (!curveDrag) curveMax = curveScale();
    const c = veh.curve, step = curveMax / 5;
    let g = '';
    for (let k = 0; k <= 5; k++) { const v = step * k, y = cvY(v); g += `<line class="grid" x1="${CV.l}" x2="${CV.r}" y1="${y}" y2="${y}"/><text class="ax" x="${CV.l - 5}" y="${y + 3.5}" text-anchor="end">${Math.round(v)}</text>`; }
    for (let i = 0; i <= 10; i += 2) g += `<text class="ax" x="${cvX(i)}" y="${CV.b + 16}" text-anchor="${i === 10 ? 'end' : i ? 'middle' : 'start'}">${i * 10}%</text>`;
    g += `<polyline class="ln" points="${c.map((v, i) => `${cvX(i)},${cvY(v)}`).join(' ')}"/>`;
    g += c.map((v, i) => `<circle class="pt${i === curvePt ? ' sel' : ''}" cx="${cvX(i)}" cy="${cvY(v)}" r="${i === curvePt ? 6.5 : 5}"/>`).join('');
    const sv = c[curvePt], sy = cvY(sv), sx = Math.max(CV.l + 14, Math.min(CV.r - 14, cvX(curvePt)));
    g += `<text class="val" x="${sx}" y="${sy > CV.t + 18 ? sy - 11 : sy + 20}" text-anchor="middle">${sv}</text>`;
    $('#vehCurve').innerHTML = g;
    $('#vehPtLb').textContent = `À ${curvePt * 10} %`;
    $('#vehPtV').innerHTML = `${sv}<small>kW</small>`;
    $('#vehCurveAvg').innerHTML = [[10, 80], [10, 100], [0, 100]].map(([a, b]) => `<div>${a}–${b} %<b>${Math.round(curveAvg(a, b))} kW</b></div>`).join('');
  }
  const setCurve = (i, v) => { veh.curve[i] = Math.max(0, Math.min(400, Math.round(v))); renderCurve(); };
  const curveCommit = () => { saveCars(); evChanged(); };
  // toucher : choisit le point le plus proche (colonne) ; glisser : règle sa puissance
  $('#vehCurve').addEventListener('pointerdown', e => {
    const svg = $('#vehCurve'), r = svg.getBoundingClientRect(), k = 340 / r.width;
    const x = (e.clientX - r.left) * k; curvePt = Math.max(0, Math.min(10, Math.round((x - CV.l) / (CV.r - CV.l) * 10)));
    curveDrag = { id: e.pointerId, y: e.clientY, moved: false, k }; svg.setPointerCapture(e.pointerId); renderCurve();
  });
  $('#vehCurve').addEventListener('pointermove', e => {
    if (!curveDrag || e.pointerId !== curveDrag.id) return;
    if (!curveDrag.moved && Math.abs(e.clientY - curveDrag.y) < 4) return;
    curveDrag.moved = true;
    const r = $('#vehCurve').getBoundingClientRect(), y = (e.clientY - r.top) * curveDrag.k;
    setCurve(curvePt, (CV.b - y) / (CV.b - CV.t) * curveMax);
  });
  const curveUp = e => { if (!curveDrag || e.pointerId !== curveDrag.id) return; const m = curveDrag.moved; curveDrag = null; renderCurve(); if (m) curveCommit(); };
  $('#vehCurve').addEventListener('pointerup', curveUp); $('#vehCurve').addEventListener('pointercancel', curveUp);
  $('#sheetVeh').addEventListener('click', e => {
    const b = e.target.closest('[data-pt]'); if (b) { setCurve(curvePt, veh.curve[curvePt] + +b.dataset.pt); curveCommit(); }
    const rb = e.target.closest('[data-ref]'); if (rb) setRef(+rb.dataset.ref);
  });
  $('#btnVehRefReset').addEventListener('click', () => { delete veh.cal; vehChanged(); });
  let vehFromChk = false;          // fiche Véhicule ouverte depuis « Avant de partir » : on y revient en validant
  function openVeh(intro, fromChk = false) { vehFromChk = fromChk; saveCars(); $('#vehIntro').hidden = !intro; renderVeh(); renderSoc(); openOv('sheetVeh'); }
  const vehChanged = () => { saveCars(); renderVehSum(); renderVehCons(); evChanged(); };
  $('#vehRows').addEventListener('click', e => {
    const b = e.target.closest('[data-veh]'); if (!b) return;
    const f = VEH_F.find(x => x.k === b.dataset.veh);
    veh[f.k] = Math.max(f.min, Math.min(f.max, Math.round((veh[f.k] + f.step * +b.dataset.d) * 10) / 10));
    renderVeh(); vehChanged();
  });
  // valeurs Wh/km : prises en compte dès qu'elles sont plausibles (50 à 600), sinon encadrées en rouge
  $('#vehWh').addEventListener('input', e => {
    const i = e.target.closest('[data-wh]'); if (!i) return;
    const v = parseFloat(i.value.replace(',', '.')), ok = v >= WH_MIN && v <= WH_MAX;
    i.classList.toggle('bad', !ok && i.value !== '');
    if (ok) { veh.wh[i.dataset.wh] = Math.round(v); vehChanged(); }
  });
  $('#vehWh').addEventListener('focusout', e => { const i = e.target.closest('[data-wh]'); if (i) { i.value = veh.wh[i.dataset.wh]; i.classList.remove('bad'); } });
  $('#vehWh').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('#sheetVeh').addEventListener('click', e => {
    const t = e.target.closest('[data-temp]');
    if (t) setTemp(+t.dataset.temp);
    const c = e.target.closest('[data-car]');
    if (c && c.dataset.car !== veh.id) {
      veh = cars.list.find(x => x.id === c.dataset.car) || veh; renderVeh(); vehChanged();
    }
    if (e.target.closest('[data-car-new]')) { addCar(); renderVeh(); setTimeout(() => { $('#vehName').focus(); $('#vehName').select(); }, 50); }
  });
  $('#vehName').addEventListener('input', e => { veh.name = e.target.value.trim() || 'Voiture'; saveCars(); renderVehSum();
    const b = $(`#vehCars [data-car="${veh.id}"]`); if (b) b.lastChild.textContent = veh.name; });
  $('#vehName').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('#vehName').addEventListener('focusout', () => { $('#vehName').value = veh.name; });
  // suppression en deux appuis (comme LaWatture) : le premier arme le bouton 4 s ; on garde au moins un profil
  let vehDelT = 0;
  function disarmVehDel() { clearTimeout(vehDelT); vehDelT = 0; const b = $('#btnVehDel'); b.classList.remove('confirm'); b.textContent = 'Supprimer ce profil'; }
  $('#btnVehDel').addEventListener('click', () => {
    if (cars.list.length < 2) return;
    const b = $('#btnVehDel');
    if (!vehDelT) { b.classList.add('confirm'); b.textContent = `Supprimer « ${veh.name} » ?`; vehDelT = setTimeout(disarmVehDel, 4000); return; }
    const name = veh.name; cars.list = cars.list.filter(x => x !== veh); veh = cars.list[0];
    renderVeh(); vehChanged(); toast(`Profil « ${name} » supprimé`);
  });
  // ouverte depuis « Avant de partir » (ou un itinéraire en attente) : on y revient
  $('#btnVehOk').addEventListener('click', () => { if (vehFromChk || (chkRun && !vehOk())) openChk(chkRun); else closeOv(); });

  // ----- Calculs : bornes le long d'un tracé, durée de charge, planification -----
  const vR = v => v.R || (v.R = GD.prepare(v.path, []));     // tracé préparé (distances et temps cumulés)
  // durée de charge (min) de a % à b % : puissance de la borne plafonnée par la voiture, qui baisse au-delà de 50 puis 80 %
  // puissance acceptée par la voiture à x % (courbe du profil, interpolée entre les points tous les 10 %)
  function curveAt(x, c = veh.curve) { const i = Math.max(0, Math.min(9, Math.floor(x / 10))), t = (x - i * 10) / 10; return c[i] + (c[i + 1] - c[i]) * Math.max(0, Math.min(1, t)); }
  // durée de charge (min) de a à b % : par tranche de 1 %, la plus faible de la borne et de la courbe ; + 3 min fixes
  function chargeMin(a, b, kw) {
    const st = kw || 50; let h = 0;
    for (let x = Math.max(0, Math.floor(a)); x < b; x++) h += veh.kwh / 100 / Math.max(3, Math.min(st, curveAt(x + .5)));
    return Math.round(h * 60 + 3);
  }
  // stations (filtres de l'utilisateur) à moins de `corridor` m du tracé R entre les distances d0 et d1 : { s, d, off }
  const alongCache = new WeakMap();
  function alongR(R, d0, d1, corridor, fastOnly) {
    const key = [d0 | 0, d1 | 0, corridor, fastOnly, stations.length, JSON.stringify(filters)].join('|'), hit = alongCache.get(R);
    if (hit?.key === key) return hit.list;
    const S = []; let last = -1e9;
    for (let i = GD.segAt(R, Math.max(0, d0)); i < R.n; i++) { const d = R.cum[i]; if (d > d1 + 500) break; if (d - last >= 250 || i === R.n - 1) { S.push(i); last = d; } }
    const out = [];
    if (S.length) {
      let w = 180, e = -180, so = 90, no = -90;
      for (const i of S) { const p = R.c[i]; w = Math.min(w, p[0]); e = Math.max(e, p[0]); so = Math.min(so, p[1]); no = Math.max(no, p[1]); }
      const K = Math.cos((so + no) / 2 * Math.PI / 180), mg = corridor / 111195 + .005;
      for (const s of filtered()) {
        if (fastOnly && !isFast(s)) continue;
        if (s.lon < w - mg / K || s.lon > e + mg / K || s.lat < so - mg || s.lat > no + mg) continue;
        let best = Infinity, at = 0;
        for (const i of S) { const p = R.c[i], q = ((s.lon - p[0]) * K) ** 2 + (s.lat - p[1]) ** 2; if (q < best) { best = q; at = i; } }
        if (Math.sqrt(best) * 111195 > corridor + 300) continue;
        const m = GD.project(R, [s.lon, s.lat], R.cum[at] - 400, R.cum[at] + 400);
        if (m.off <= corridor && m.s >= d0 && m.s <= d1) out.push({ s, d: m.s, off: m.off });
      }
    }
    alongCache.set(R, { key, list: out });
    return out;
  }
  // Recharges proposées (comme ABRP, simplifié) : on roule tant que la batterie suffit ; sinon on choisit, parmi les bornes rapides
  // atteignables avec RESERVE % à l'arrivée, la plus lointaine en favorisant les fortes puissances et les bornes libres, puis on
  // charge juste ce qu'il faut pour la suite (+3 %), plafonné selon « Arrêts recharge » (Optimal 80 %, Moins 90 %, Minimum 100 %).
  // fixed : recharges choisies par l'utilisateur (gardées, leur niveau de charge est calculé) ; no : bornes écartées.
  const RESERVE = 10, CAP = { optimal: 80, fewer: 90, fewest: 100 };
  function planCharges(R, { d0 = 0, soc0 = socStart, fixed = [], no = new Set() } = {}) {
    const P = (a, b) => pctR(R, a, b), cap = CAP[saved.stops] || 80, fin = saved.soc, out = [];
    const cands = alongR(R, d0, R.total, 3000, true).filter(x => !no.has(x.s.id) && !chBan.has(banKey(x.s)) && prefOf(x.s) !== 'avoid');
    fixed = fixed.filter(c => c.d > d0).sort((a, b) => a.d - b.d);
    const kwB = kw => (kw >= 150 ? 30000 : kw >= 100 ? 15000 : 0) * (saved.stops === 'optimal' ? 1.5 : 1);
    const avB = s => ({ free: 6000, busy: -20000, none: 0 })[avail(s)];
    // niveau à atteindre à la borne (distance d) pour aller jusqu'au point suivant (recharge fixée ou arrivée)
    const target = (d, off, socA) => {
      const nf = fixed.find(c => c.d > d + 1), need = nf ? P(d, nf.d) + pctOff(off + nf.off) + RESERVE : P(d, R.total) + pctOff(off) + fin;
      return Math.round(Math.min(cap, Math.max(need + 3, Math.min(cap, socA + 10))));
    };
    let pos = d0, soc = soc0, err = '';
    for (let guard = 0; guard < 40; guard++) {
      const f = fixed.find(c => c.d > pos + 1), E = f ? f.d : R.total, need = f ? RESERVE : fin;
      if (soc - P(pos, E) - pctOff(f ? f.off : 0) >= need - .01) {
        if (!f) break;
        const socA = soc - P(pos, f.d) - pctOff(f.off), socB = Math.max(Math.round(socA), target(f.d, f.off, socA));
        out.push({ ...f, socA, socB, min: chargeMin(socA, socB, f.s.kw) }); pos = f.d; soc = socB - pctOff(f.off); continue;
      }
      const reach = dAfter(R, pos, soc - RESERVE);       // portée avec la réserve à l'arrivée (vitesse de chaque tronçon)
      const win = cands.filter(c => c.d > pos + 3000 && c.d < reach && soc - P(pos, c.d) - pctOff(c.off) >= RESERVE && c.d < E - 1000 && !out.some(o => o.s.id === c.s.id));
      if (!win.length) {
        if (f && soc - P(pos, f.d) - pctOff(f.off) > 0) { const socA = soc - P(pos, f.d) - pctOff(f.off), socB = target(f.d, f.off, socA); out.push({ ...f, socA, socB, min: chargeMin(socA, socB, f.s.kw) }); pos = f.d; soc = socB - pctOff(f.off); continue; }
        err = `Aucune borne rapide atteignable après le km ${Math.round(pos / 1000)} : baissez la réserve, changez de filtres ou chargez davantage au départ.`;
        break;
      }
      const c = win.reduce((m, x) => { const sc = x.d + kwB(x.s.kw) + avB(x.s) - 4 * x.off + (prefOf(x.s) === 'prefer' ? 25000 : 0); return sc > m.sc ? { sc, x } : m; }, { sc: -Infinity }).x;
      const socA = soc - P(pos, c.d) - pctOff(c.off), socB = target(c.d, c.off, socA);
      out.push({ ...c, socA, socB, min: chargeMin(socA, socB, c.s.kw), user: false });
      pos = c.d; soc = socB - pctOff(c.off);
    }
    return { list: out.sort((a, b) => a.d - b.d), err };
  }

  // ----- Détour vers une borne (trace secondaire) -----
  const detCache = new Map(), detDone = new Map();
  const detKey = (R, s) => `${R.n}|${R.total.toFixed(0)}|${R.c[0]}|${s.id}`;
  function detourFor(R, c, { dMin = 0, dMax = R.total } = {}) {
    const key = detKey(R, c.s);
    if (detCache.has(key)) return detCache.get(key);
    const span = Math.max(4000, c.off * 3);
    const dA = Math.min(Math.max(dMin, c.d - span), c.d), dB = Math.max(Math.min(dMax, c.d + span), c.d);
    const A = GD.pointAt(R, dA), B = GD.pointAt(R, dB);
    const pr = GD.route([A.ll, [c.s.lon, c.s.lat], B.ll], [A.brg, null, B.brg], rtOpts()).then(p => {
      const D = GD.prepare(p, []), dc = D.c, lo = dA - 300, hi = dB + 300, TH = 15;
      const offAt = i => GD.project(R, dc[i], lo, hi).off;
      let e = 0; while (e < dc.length - 1 && offAt(e + 1) < TH) e++;              // sortie : dernier point encore sur le tracé
      let r = dc.length - 1; while (r > e + 1 && offAt(r - 1) < TH) r--;          // retour : premier point de nouveau sur le tracé
      if (e >= dc.length - 2 || r <= e + 1) return null;                         // borne au bord du tracé : simple arrêt
      // la sortie commence souvent quelques mètres avant l'écart mesuré (bretelle encore collée à la route) :
      // on part du début de la manœuvre (« serrez à droite… »), pour garder la bonne consigne
      const xe = (p.instructions || []).find(x => x.interval[0] < e && x.interval[1] > e && x.sign !== 0 && D.cum[e] - D.cum[x.interval[0]] < 400);
      if (xe) e = xe.interval[0];
      let ci = e, bd = Infinity;
      for (let i = e; i <= r; i++) { const x = hav(dc[i], [c.s.lon, c.s.lat]); if (x < bd) { bd = x; ci = i; } }
      // raccords : point du tracé principal juste avant la sortie et juste après le retour (jamais un point au-delà,
      // sinon le tracé recomposé reculerait de quelques centaines de mètres sur une longue ligne droite)
      const at = q => GD.project(R, q, lo, hi).s;
      const mi = GD.segAt(R, at(dc[e])), sr = at(dc[r]), j = GD.segAt(R, sr), mr = Math.min(R.n - 1, R.cum[j] >= sr - .5 ? j : j + 1);
      if (mr <= mi) return null;
      return { path: p, D, e, r, ci, mi, mr, geo: dc.slice(e, r + 1),
        extraD: Math.max(0, D.cum[r] - D.cum[e] - (R.cum[mr] - R.cum[mi])), extraT: Math.max(0, D.tcum[r] - D.tcum[e] - (R.tcum[mr] - R.tcum[mi])) };
    });
    pr.then(d => detDone.set(key, d), () => detCache.delete(key));
    detCache.set(key, pr);
    return pr;
  }
  // portion [a, b] d'un tracé GraphHopper (coordonnées, consignes et détails recoupés)
  function slicePath(p, R, a, b) {
    const n = p.points.coordinates.length, c = p.points.coordinates.slice(a, b + 1), L = (x, y) => R.cum[y] - R.cum[x], ins = [];
    for (const x of p.instructions || []) {
      const [ia, ib] = x.interval, zero = ia === ib;
      if (zero ? !(ia >= a && (ia < b || (ia === n - 1 && b === n - 1))) : !(ia < b && ib > a)) continue;
      const na = Math.max(ia, a), nb = Math.min(ib, b), f = zero ? 1 : L(na, nb) / (L(ia, ib) || 1);
      const y = { ...x, interval: [na - a, nb - a], time: x.time * f, distance: x.distance * f };
      if (na > ia) { y.sign = 0; y.cut = true; }               // consigne commencée avant : « continuez »
      ins.push(y);
    }
    const kept = ins.filter(y => !(y.cut && ins.some(z => z !== y && !z.cut && z.interval[0] === y.interval[0])));
    const det = {};
    for (const k of ['street_ref', 'toll', 'max_speed']) det[k] = (p.details?.[k] || []).filter(([x, y]) => x < b && y > a).map(([x, y, v]) => [Math.max(x, a) - a, Math.min(y, b) - a, v]);
    return { time: kept.reduce((m, y) => m + y.time, 0), distance: L(a, b), points: { coordinates: c }, instructions: kept, details: det,
      snapped_waypoints: { coordinates: [c[0], c[c.length - 1]] } };
  }
  // tracé suivi par le guidage : principal + détours ; étapes repérées par leur indice (ci) dans le tracé recomposé
  // join : retour vers le tracé (de la position à un point du tracé principal, indice mb) ; le tracé suivi part alors de là
  function composePath(base, dets, join = null) {
    const R = base.R, pcs = []; let i = 0;
    if (join) { pcs.push({ p: join.path, R: join.D, a: 0, b: join.D.n - 1, j: true }); i = join.mb; }
    for (const x of dets.slice().sort((a, b) => a.det.mi - b.det.mi)) {
      if (x.det.mi < i) continue;
      pcs.push({ p: base.path, R, a: i, b: x.det.mi }, { p: x.det.path, R: x.det.D, a: x.det.e, b: x.det.r, x });
      i = x.det.mr;
    }
    pcs.push({ p: base.path, R, a: i, b: R.n - 1 });
    let off = 0; for (const pc of pcs) { pc.off = off; off += pc.b - pc.a; }
    // retour vers le tracé : sa consigne d'arrivée (point de raccord) ne doit pas s'afficher (« 900 m · Arrivée »)
    const cut = pc => { const q = slicePath(pc.p, pc.R, pc.a, pc.b); return pc.j ? { ...q, instructions: (q.instructions || []).filter(x => x.sign !== 4) } : q; };
    const path = pcs.length === 1 ? base.path : mergePaths(pcs.map(cut));
    const stops = [];
    for (const q of base.stops) { const pc = pcs.find(pc => !pc.x && !pc.j && q.bi >= pc.a && q.bi <= pc.b); if (pc) stops.push({ ...q, ci: pc.off + q.bi - pc.a }); }
    for (const pc of pcs) if (pc.x) stops.push({ ...pc.x.stop, ci: pc.off + pc.x.det.ci - pc.a });
    if (join?.stop) stops.push({ ...join.stop, ci: join.ci });
    return { path, stops: stops.sort((a, b) => a.ci - b.ci) };
  }
  const chargeStop = c => ({ name: c.s.net || 'Borne', label: [c.s.site, c.s.addr].filter(Boolean).join(', ') || c.s.net, lon: c.s.lon, lat: c.s.lat,
    icon: 'bolt', final: false, sid: c.s.id, charge: { socB: c.socB || 80, kw: c.s.kw, user: !!c.user } });

  // ----- Trajet planifié : recharges de chaque variante -----
  // rt.chUser : bornes du trajet (choisies ou proposées, gardées d'une variante à l'autre) ; rt.chSoc : niveau visé par borne
  const chSig = () => JSON.stringify([appMode, socStart, veh, tempC, saved.vmax, (rt.chUser || []).map(s => [s.id, rt.chSoc?.get(s.id)]),
    stations.length > 0, filters.nets, filters.netMode, filters.minStalls, rt.pts.length]);
  function chargesAll() {
    const P = rt?.plan; if (!P?.vars?.length || P.busy || !isEV()) return;
    const sig = chSig();
    P.vars.forEach((v, k) => {
      if (v.chSig !== sig) { v.chSig = sig; computeList(v); v.detDone = false; }
      if (k === P.sel && !v.detDone && !v.detBusy) fetchDetours(v);
    });
  }
  function computeList(v) {
    const R = vR(v);
    const fixed = (rt.chUser || []).map(s => { const m = GD.project(R, [s.lon, s.lat]); return { s, d: m.s, off: m.off, user: true }; }).filter(c => c.off < 8000);
    v.ch = fixed.map(c => ({ ...c, socB: rt.chSoc?.get(c.s.id) ?? 80 })).sort((a, b) => a.d - b.d);
    v.ch.forEach(c => { const k = detKey(R, c.s); if (detDone.has(k)) c.det = detDone.get(k); });
  }
  function stopBounds(v) {
    const R = vR(v), ds = stopIdx().map(i => R.cum[Math.min(R.n - 1, v.idx[i])]);
    return d => ({ dMin: Math.max(0, ...ds.filter(x => x < d).map(x => x + 200)), dMax: Math.min(R.total, ...ds.filter(x => x > d).map(x => x - 200)) });
  }
  function fetchDetours(v) {
    const R = vR(v), todo = (v.ch || []).filter(c => c.det === undefined), sig = v.chSig;
    if (!todo.length) { v.detDone = true; return; }
    v.detBusy = true; const bnd = stopBounds(v);
    Promise.all(todo.map(c => detourFor(R, c, bnd(c.d)).then(d => { c.det = d; }, () => { c.det = null; c.detFail = true; }))).then(() => {
      v.detBusy = false; v.detDone = v.chSig === sig;
      if (!nav && rt?.plan?.vars?.[rt.plan.sel] === v) { setLines(rt.legs); placePoints(); renderPlan({ scroll: false }); updateRouteChargers(); if (current === 'chargers' && chMode?.route) renderCards(); }
    });
  }
  // batterie prévue à la distance d de la variante (recharges comprises)
  // skip : recharge à ne pas compter (celle que l'on cherche à remplacer)
  function socAlong(v, d, off = 0, skip = null) {
    const R = vR(v); let soc = socStart, pos = 0;
    for (const c of v.ch || []) { if (c.d >= d) break; if (skip != null && c.s.id === skip) continue; soc -= pctR(R, pos, c.d) + pctOff(c.off); soc = Math.max(soc, c.socB) - pctOff(c.off); pos = c.d; }
    return soc - pctR(R, pos, d) - pctOff(off);
  }
  // résumé du trajet : temps de route, de recharge, arrêts, énergie (mode Électrique)
  function sumRow(v, s) {
    const last = s[s.length - 1], chMin = s.ch.reduce((t, x) => t + x.min, 0);
    const stays = s.slice(1, -1).reduce((t, x) => t + (x.dep - x.arr), 0) + s.ch.reduce((t, x) => t + (x.pause || 0) * 60000, 0), nStops = s.length - 2;
    const drive = last.arr - s[0].dep - chMin * 60000 - stays;
    // (nombre et durée des recharges : déjà dans la ligne au-dessus, evMeta)
    const it = [`<span><svg class="i"><use href="#i-car"/></svg>${fmtLong(drive)} de route</span>`];
    if (nStops) it.push(`<span><svg class="i"><use href="#i-pin"/></svg>${nStops} étape${nStops > 1 ? 's' : ''}</span>`);
    if (isEV()) { const kwh = (socStart - last.soc + s.ch.reduce((t, x) => t + x.socB - x.socA, 0)) / 100 * veh.kwh; if (kwh > 0) it.push(`<span>≈ ${Math.round(kwh)} kWh</span>`); }
    return `<div class="pl-sum">${it.join('')}</div>`;
  }
  // bulles sur la carte (mode Électrique) : batterie au départ et à l'arrivée, durée de chaque recharge
  let evTags = [];
  function placeEvTags(s) {
    evTags.forEach(m => m.remove()); evTags = [];
    const P = rt?.plan; if (nav || !P || P.busy || !P.vars.length || !isEV() || !rt.legs) return;
    s ||= schedule(P.vars[P.sel]);
    const last = s[s.length - 1];
    const tag = (ll, html, cls = '') => { const el = document.createElement('div'); el.className = 'rt-ev-tag' + cls; el.innerHTML = html;
      evTags.push(new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -16] }).setLngLat(ll).addTo(map)); };
    tag([s[0].p.lon, s[0].p.lat], pct(socStart));
    s.ch.forEach(x => tag([x.c.s.lon, x.c.s.lat], `<i></i>${fmtLong(x.min * 60000)}`));
    tag([last.p.lon, last.p.lat], pct(last.soc), last.soc < saved.soc - .5 ? ' low' : '');
  }
  function evMeta(v, s) {
    if (!isEV()) return '';
    const last = s[s.length - 1], n = s.ch.length, m = s.ch.reduce((t, x) => t + x.min, 0);
    return `<span>${batHtml(last.soc)}</span>${n ? `<span><svg class="i"><use href="#i-bolt"/></svg>${n} recharge${n > 1 ? 's' : ''} · ${fmtLong(m * 60000)}</span>` : ''}`;
  }
  function evWarn(v, s) {
    if (!isEV()) return '';
    const box = (t, btn = true, cls = '') => `<div class="pl-warn${cls}">${cls ? '' : '<svg class="i"><use href="#i-alert"/></svg>'}<span>${t}</span>${btn ? '<button data-warn-ch>Bornes</button>' : ''}</div>`;
    if (v.detBusy) return box('Calcul des détours vers les bornes…', false, ' busy');
    const last = s[s.length - 1], auto = '<button class="go" data-warn-auto>Ajouter les recharges</button>';
    const box2 = t => `<div class="pl-warn"><svg class="i"><use href="#i-alert"/></svg><span>${t}</span>${auto}<button data-warn-ch>Bornes</button></div>`;
    if (s.zero != null) return box2(`Batterie vide vers le km ${Math.round(s.zero / 1000)}${last.soc < 0 ? ` (arrivée à ${pct(last.soc)})` : ''}.`);
    if (last.soc < saved.soc - .5) return box2(`Arrivée avec ${pct(last.soc)} (visé : ${saved.soc} %).`);
    return '';
  }
  function addPlanCharge(s) {
    rt.chUser = (rt.chUser || []).filter(x => x.id !== s.id).concat(s);
    toast(`Recharge ajoutée : ${s.net}`); evChanged(true);
  }
  // « Ajouter les recharges » (fin du choix de l'itinéraire) : arrêts proposés sur la variante choisie (bornes rapides
  // à moins de 3 km du tracé, voir planCharges), gardés comme des bornes de l'utilisateur : chacune rejointe par un petit
  // détour en trace secondaire, la trace principale ne change pas. Les bornes déjà choisies sont gardées ; leur niveau visé
  // est ajusté au besoin du trajet. Ensuite : retirer, remplacer ou ajouter une borne comme d'habitude, puis « Démarrer ».
  function proposeCharges() {
    const P = rt?.plan, v = P?.vars?.[P.sel]; if (!v || P.busy) return;
    if (!stations.length) return toast('Bornes en cours de chargement : réessayez dans un instant');
    const R = vR(v), fixed = (v.ch || []).map(c => ({ s: c.s, d: c.d, off: c.off, user: true }));
    const r = planCharges(R, { soc0: socStart, fixed });
    const add = r.list.filter(c => !c.user);
    if (!add.length) return toast(r.err || 'Aucune borne rapide utile sur ce trajet');
    rt.chSoc ||= new Map(); r.list.forEach(c => rt.chSoc.set(c.s.id, c.socB));
    rt.chPlan ||= new Map(); r.list.forEach(c => { if (!rt.chMan?.has(c.s.id)) rt.chPlan.set(c.s.id, c.socB); });
    rt.chUser = [...(rt.chUser || []), ...add.map(c => c.s)];
    toast(`${add.length} recharge${add.length > 1 ? 's' : ''} ajoutée${add.length > 1 ? 's' : ''}${r.err ? ' · ' + r.err : ''}`);
    evChanged(true);
  }
  // fiche d'une recharge (trajet planifié ou guidage)
  let chEd = null;
  function showCharge(t, sub, a, b, min) {
    $('#chgT').textContent = t; $('#chgS').textContent = sub; $('#chgS').hidden = !sub;
    setHtml($('#chgBox'), `<div><b>${pct(a)}</b><small>à l'arrivée</small></div><div class="chg-b"><span><button data-chgb="-5" aria-label="Moins 5 %" ${b <= 20 ? 'disabled' : ''}>−</button><b>${b} %</b><button data-chgb="5" aria-label="Plus 5 %" ${b >= 100 ? 'disabled' : ''}>+</button></span><small>au départ</small></div><div><b>${min} min</b><small>de charge</small></div>`);
  }
  function openCharge(c, again = false) {
    const x = schedule(curVar()).ch.find(q => q.c.s.id === c.s.id) || { socA: c.socA, socB: c.socB, min: c.min };
    if (!again && !c.s.site && !c.s.addr && stations.length) loadDetails([c.s])?.then(() => { if (chEd?.c === c) openCharge(c, true); });
    chEd = { c };
    showCharge(c.s.net, [c.s.site, c.s.addr, c.s.kw ? c.s.kw + ' kW' : ''].filter(Boolean).join(' · '), x.socA, x.socB, x.min); openOv('sheetCharge');
    $('#chgBox').hidden = true; $('#chgPlan').hidden = false; renderChargeEd();
  }
  // trajet planifié : batterie à l'arrivée (préréglages : on ajuste la recharge précédente), recharge prévue
  // (niveau du planificateur) ou manuelle (curseur), pause ; tout s'applique tout de suite, heures recalculées
  const ARR_PRE = [[5, 'Serré 5 %'], [10, 'Équilibré 10 %'], [15, 'Sûr 15 %']];
  function chargeCtx() {
    const id = chEd?.c?.s.id, s = schedule(curVar()), k = s.ch.findIndex(q => q.c.s.id === id);
    return k < 0 ? null : { id, s, x: s.ch[k], prev: s.ch[k - 1] || null };
  }
  function renderChargeEd() {
    const C = chargeCtx(); if (!C) return;
    const { id, x, prev } = C, a = Math.round(x.socA), man = !!rt.chMan?.has(id);
    $('#cpArr').textContent = pct(x.socA);
    $('#cpArrBar').style.width = Math.max(0, Math.min(100, x.socA)) + '%'; $('#cpArrBar').classList.toggle('low', x.socA < 5);
    const pm = prev && rt.chMan?.has(prev.c.s.id);
    $('#cpPre').innerHTML = `<button data-arr="plan" class="${!pm ? 'on' : ''}">Prévu</button>` + ARR_PRE.map(([v, t]) => `<button data-arr="${v}" class="${pm && Math.abs(a - v) <= 1 ? 'on' : ''}">${t}</button>`).join('');
    $$('#cpMode button').forEach(b => b.classList.toggle('on', (b.dataset.v === 'man') === man));
    $('#cpMan').hidden = !man; $('#cpRange').value = x.socB; $('#cpTo').textContent = x.socB + ' %';
    const pz = rt.chPause?.get(id) || 0;
    $('#cpPauseV').textContent = '+ ' + fmtLong(pz * 60000);
    $('#cpPause').innerHTML = [0, 15, 30, 45, 60].map(m => `<button data-pause="${m}" class="${m === pz ? 'on' : ''}">${m ? '+ ' + fmtLong(m * 60000) : 'Aucune'}</button>`).join('');
    $('#cpSum').textContent = `Arrivée ${hhmm(x.arr)} · recharge ${pct(x.socA)} → ${x.socB} % (${fmtLong(x.min * 60000)}) · départ ${hhmm(x.dep)}`;
  }
  function chargeEdApply() { chargesAll(); renderPlan({ scroll: false }); evChanged(); const c = curVar().ch?.find(q => q.s.id === chEd?.c?.s.id); if (c) chEd.c = c; renderChargeEd(); }
  $('#cpPre').addEventListener('click', e => {
    const b = e.target.closest('[data-arr]'), C = chargeCtx(); if (!b || !C) return;
    if (!C.prev) return toast(`Arrivée fixée par la batterie au départ (${pct(socStart)})`);
    const pid = C.prev.c.s.id; rt.chSoc ||= new Map(); rt.chMan ||= new Set();
    if (b.dataset.arr === 'plan') { rt.chSoc.set(pid, rt.chPlan?.get(pid) ?? 80); rt.chMan.delete(pid); }
    else { rt.chSoc.set(pid, Math.max(20, Math.min(100, Math.round((C.prev.socB + +b.dataset.arr - C.x.socA) / 5) * 5))); rt.chMan.add(pid); }
    chargeEdApply();
  });
  $('#cpMode').addEventListener('click', e => {
    const b = e.target.closest('[data-v]'), id = chEd?.c?.s.id; if (!b || id == null) return;
    rt.chSoc ||= new Map(); rt.chMan ||= new Set();
    if (b.dataset.v === 'plan') { rt.chSoc.set(id, rt.chPlan?.get(id) ?? 80); rt.chMan.delete(id); } else rt.chMan.add(id);
    chargeEdApply();
  });
  $('#cpRange').addEventListener('change', e => { const id = chEd?.c?.s.id; if (id == null) return; (rt.chSoc ||= new Map()).set(id, +e.target.value); (rt.chMan ||= new Set()).add(id); chargeEdApply(); });
  $('#cpRange').addEventListener('input', e => { $('#cpTo').textContent = e.target.value + ' %'; });
  $('#cpPause').addEventListener('click', e => { const b = e.target.closest('[data-pause]'), id = chEd?.c?.s.id; if (!b || id == null) return; (rt.chPause ||= new Map()).set(id, +b.dataset.pause); chargeEdApply(); });
  function openNavCharge(sid) {
    if (!nav?.st?.stops.some(q => q.sid === sid)) return;
    chEd = { sid, nav: true };
    $('#chgBox').hidden = false; $('#chgPlan').hidden = true;
    navChargeFill(); openOv('sheetCharge');
  }
  // contenu de la fiche, refait aussi pendant qu'elle est ouverte ; la borne n'est plus un arrêt : fiche fermée
  function navChargeFill() {
    const st = nav.st, sid = chEd.sid, k = st.stops.findIndex(q => q.sid === sid);
    if (k < 0) { chEd = null; return closeOv(); }
    const q = st.stops[k], a = navSocAt(st.stops, k), s = byId.get(sid), C = navChg(a, q.charge);
    const x = s && avail(s) !== 'none' ? status[s.id] : null;
    showCharge(q.name, [s?.site, s?.addr, q.charge.kw ? q.charge.kw + ' kW' : '', x ? `${x[0]}/${Math.max(s.stalls, x[1])} libres · ${ago(x[2])}` : ''].filter(Boolean).join(' · '), a, C.b, C.min);
  }
  function dropCharge(e) {
    if (e.nav) return navRemoveCharge(e.sid);
    const id = e.c.s.id;
    rt.chUser = (rt.chUser || []).filter(s => s.id !== id); rt.chSoc?.delete(id);
    toast('Recharge retirée');
    evChanged(true);
  }
  // niveau visé au départ de la borne : − / + par 5 % (20 à 100 %), durée et prévisions suivantes recalculées
  $('#chgBox').addEventListener('click', e => {
    const b = e.target.closest('[data-chgb]'), E = chEd; if (!b || !E) return;
    const d = +b.dataset.chgb;
    if (E.nav) {
      const x = nav?.dets.find(x => x.stop.sid === E.sid)?.stop || nav?.base.stops.find(q => q.sid === E.sid); if (!x) return;
      const k = nav.st.stops.findIndex(q => q.sid === E.sid), cur = k < 0 ? x.charge.socB : navChg(navSocAt(nav.st.stops, k), x.charge).b;   // niveau affiché
      x.charge = { ...x.charge, socB: Math.max(20, Math.min(100, Math.round((cur + d) / 5) * 5)) };
      navApplyDets();
    } else {
      const id = E.c.s.id, cur = schedule(curVar()).ch.find(q => q.c.s.id === id)?.socB ?? E.c.socB ?? 80;
      (rt.chSoc ||= new Map()).set(id, Math.max(20, Math.min(100, Math.round((cur + d) / 5) * 5)));
      chargesAll(); renderPlan({ scroll: false });
      const c = curVar().ch?.find(q => q.s.id === id); if (c) openCharge(c, true);
      evChanged();
    }
  });
  $('#btnChargeX').addEventListener('click', () => { chEd = null; closeOv(); });
  $('#btnChargeOk').addEventListener('click', () => { chEd = null; closeOv(); });
  $('#btnChgDel').addEventListener('click', () => { const e = chEd; chEd = null; closeOv(); if (e) dropCharge(e); });
  // « Choisir une autre borne » : la recharge reste en place tant qu'aucune autre n'est choisie ; la liste des bornes
  // du trajet s'ouvre triée par distance à la recharge à remplacer ; « + » sur une borne remplace (niveau visé gardé)
  $('#btnChgOther').addEventListener('click', () => {
    const e = chEd; chEd = null; closeOv(); if (!e) return;
    let rep;
    if (e.nav) { const q = nav?.S.R.stops.find(q => q.sid === e.sid); if (!q) return; rep = { id: e.sid, d: q.d, name: q.name, nav: true }; }
    else rep = { id: e.c.s.id, d: e.c.d, name: e.c.s.net };
    chMode = { route: true, replace: rep }; openSheet('chargers');
  });
  function replacePlanCharge(rep, s) {
    if ((rt.chUser || []).some(x => x.id === s.id)) return toast('Cette borne est déjà une recharge du trajet');
    rt.chSoc ||= new Map(); rt.chSoc.set(s.id, rt.chSoc.get(rep.id) ?? 80); rt.chSoc.delete(rep.id);
    rt.chUser = (rt.chUser || []).filter(x => x.id !== rep.id).concat(s);
    chMode = null; closeAll(); toast(`Recharge remplacée : ${s.net}`); evChanged(true);
  }

  // ----- Guidage : recharges en détour -----
  function navApplyDets() { const C = composePath(nav.base, nav.dets, nav.join); nav.S.replace(C.path, C.stops); navLine(); navMarkers(); navRefresh(); setTimeout(navSave, 0); }
  // position sur la trace principale (jamais avant le point où l'on a rejoint le tracé)
  function navBaseS() {
    const S = nav.S, p = S.lastFix ? [S.lastFix.lon, S.lastFix.lat] : GD.pointAt(S.R, S.sFix).ll;
    return Math.max(GD.project(nav.base.R, p).s, nav.join ? nav.base.R.cum[nav.join.mb] : 0);
  }
  // détour déjà commencé (sortie passée) : figé, ni retiré ni remplacé
  const engaged = x => {
    const q = nav.S.R.stops.find(q => q.sid === x.stop.sid), D = x.det.D;
    return !!q && nav.S.onRoute && nav.S.sFix >= q.d - (D.cum[x.det.ci] - D.cum[x.det.e]) + 30;
  };
  function navBounds(here) {
    const R = nav.base.R, sd = nav.base.stops.filter(q => !q.charge).map(q => R.cum[q.bi]);
    return d => ({ dMin: Math.max(here + 300, ...sd.filter(x => x < d).map(x => x + 200)), dMax: Math.min(R.total, ...sd.filter(x => x > d).map(x => x - 200)) });
  }
  async function navAddCharge(s, { replace = null, socB = null } = {}) {
    if (!nav) return;
    if (nav.S.remainingStops().some(q => q.sid === s.id)) return toast('Cette borne est déjà un arrêt');
    const old = replace == null ? null : nav.dets.find(x => x.stop.sid === replace) || null;
    if (old && engaged(old)) return toast('Détour déjà commencé : la recharge reste prévue');
    const oldStop = old ? old.stop : replace == null ? null : nav.base.stops.find(q => q.sid === replace);
    const B = nav.base, R = B.R, here = navBaseS(), m = GD.project(R, [s.lon, s.lat], here, R.total);
    if (m.s < here + 400) return toast('Borne déjà dépassée : choisissez-en une plus loin');
    toast('Calcul du détour vers la borne…');
    let det;
    try { det = await detourFor(R, { s, d: m.s, off: m.off }, navBounds(here)(m.s)); } catch { return toast('Détour impossible : réessayez'); }
    if (!nav || nav.base !== B) return;
    const stop = chargeStop({ s, socB: socB || oldStop?.charge?.socB || 80, user: true });
    if (det) {
      if (nav.dets.some(x => x !== old && !(det.mr <= x.det.mi || det.mi >= x.det.mr))) return toast('Trop proche d\'une autre recharge');
      nav.dets.push({ det, stop });
    } else B.stops = [...B.stops, { ...stop, bi: GD.segAt(R, m.s) }].sort((a, b) => a.bi - b.bi);
    if (old) nav.dets = nav.dets.filter(x => x !== old);                 // remplacement : l'ancienne recharge part seulement maintenant
    else if (oldStop) B.stops = B.stops.filter(q => q !== oldStop);
    navApplyDets();
    const what = replace != null ? 'Recharge remplacée' : 'Recharge ajoutée';
    toast(det && det.extraT > 60 ? `${what} : ${s.net} · détour +${Math.round(det.extraT / 60)} min` : `${what} : ${s.net}`);
  }
  function navRemoveCharge(sid) {
    if (!nav) return;
    const rest = nav.S.remainingStops(), k = rest.findIndex(q => q.sid === sid); if (k < 0) return;
    const i = nav.dets.findIndex(x => x.stop.sid === sid);
    if (i >= 0 && engaged(nav.dets[i])) return toast('Détour déjà commencé : la recharge reste prévue');
    if (i >= 0) { nav.dets.splice(i, 1); navApplyDets(); toast(`Recharge retirée : ${rest[k].name}`); return; }
    const bi = nav.base.stops.findIndex(q => q.sid === sid);
    if (bi >= 0 && !nav.dets.length) {           // borne sur la trace principale : retirée sans requête si elle n'y crée pas de détour
      nav.base.stops.splice(bi, 1); navApplyDets(); toast(`Recharge retirée : ${rest[k].name}`); return;
    }
    navSkip(k);
  }
  // Retour vers le tracé (bouton du bandeau « Hors du tracé ») : 1 requête, de la position (avec le cap) vers un point
  // de la trace principale un peu plus loin, rejoint dans le bon sens. La trace principale et les détours de recharge
  // à venir ne changent pas ; le retour est dessiné en trace secondaire.
  async function navRejoin() {
    if (!nav || nav.joining || !nav.S.lastFix) return;
    const S = nav.S, f = S.lastFix, B = nav.base, R = B.R;
    // point de départ sur la trace : dernier endroit où l'on était sur le tracé (jamais en arrière)
    const hOn = Math.max(GD.project(R, GD.pointAt(S.R, S.sFix).ll).s, nav.join ? R.cum[nav.join.mb] : 0);
    let tb = Math.min(R.total, hOn + Math.max(1000, 2 * S.off));
    const rem = new Set(S.remainingStops().map(q => q.sid).filter(x => x != null));
    // pas au milieu d'un détour de recharge à venir : juste avant sa sortie (sinon après son retour)
    for (const x of nav.dets) if (rem.has(x.stop.sid) && tb > R.cum[x.det.mi] && tb < R.cum[x.det.mr])
      tb = R.cum[x.det.mi] - 30 > hOn + 300 ? R.cum[x.det.mi] - 30 : R.cum[x.det.mr] + 50;
    // ni au-delà de la prochaine étape
    const nx = B.stops.map(q => R.cum[q.bi]).find(d => d > hOn + 50);
    if (nx != null) tb = Math.min(tb, Math.max(hOn + 30, nx - 20));
    const A = GD.pointAt(R, tb), hd = f.heading != null && !isNaN(f.heading) && S.v > 3 ? f.heading : null;
    nav.joining = true; renderBanner();
    try {
      const path = await GD.route([[f.lon, f.lat], A.ll], [hd, A.brg], rtOpts());
      if (!nav || nav.S !== S || nav.base !== B) return;
      const j = GD.segAt(R, tb);
      nav.join = { path, D: GD.prepare(path, []), mb: Math.min(R.n - 1, R.cum[j] >= tb - .5 ? j : j + 1) }; nav.joinDone = false;
      const skipped = nav.dets.filter(x => rem.has(x.stop.sid) && x.det.mi < nav.join.mb);
      const C = composePath(B, nav.dets, nav.join);
      S.restart(C.path, C.stops); S.update(true);
      navLine(); navMarkers(); navDetLines(); navRefresh();
      toast(skipped.length ? `Retour au tracé · recharge ${skipped[0].stop.name} ignorée` : `Retour au tracé : ${GD.fmtDist(GD.prepare(path, []).total)}`);
    } catch { toast('Retour au tracé impossible : réessayez'); }
    finally { if (nav) { nav.joining = false; renderBanner(); } }
  }
  // ----- Sortie vers une borne manquée -----
  // On roule sur la trace principale au-delà de la sortie du prochain détour de recharge : reconnu dès la 1re ou 2e
  // position (avant « Hors du tracé »), le détour est retiré et le guidage continue sur la trace principale, sans
  // recalcul. Batterie suffisante pour l'arrêt suivant (réserve de 10 % avant une recharge, « Charge à l'arrivée » avant
  // l'arrivée) : simple message. Sinon, la zone de manœuvre propose une autre borne : « Choisir » ouvre la liste des
  // bornes à venir (la borne choisie remplace l'ancienne comme arrêt de recharge) ; « Non » : on continue, la batterie
  // prévue aux arrêts suivants tient compte de la recharge en moins (négative si l'autonomie ne suffit pas).
  function checkMissed() {
    if (nav.miss || nav.joining) return;
    const S = nav.S, f = S.lastFix; if (!f) return;
    const rem = new Set(S.remainingStops().map(q => q.sid).filter(x => x != null));
    const x = nav.dets.filter(y => rem.has(y.stop.sid) && !nav.ph[y.stop.sid]).sort((a, b) => a.det.mi - b.det.mi)[0]; if (!x) return;
    const R = nav.base.R, e = R.cum[x.det.mi], hd = f.heading != null && !isNaN(f.heading) && S.v > 3 ? f.heading : null;
    const m = GD.project(R, [f.lon, f.lat], e - 200, e + 4000, hd);
    if (m.off > 20 || m.s < e + 80) return;
    nav.dets = nav.dets.filter(y => y !== x); navApplyDets();
    if (!x.stop.charge) { GD.voice.say(`Sortie vers ${x.stop.name} manquée`, true); toast(`Sortie vers ${x.stop.name} manquée : arrêt retiré`); navSave(); return; }
    missPrompt(x);
  }
  // batterie prévue au prochain arrêt, et suffisante ou non
  function missEval() {
    const S = nav.S, q = S.remainingStops()[0]; if (!q) return null;
    const soc = socNow() - pctR(S.R, S.sFix, q.d);
    return { q, soc, ok: soc >= (q.charge ? RESERVE : saved.soc) };
  }
  function missPrompt(x, title = '') {
    const E = missEval(); if (!E) return;
    const { q, soc } = E;
    if (!title) GD.voice.say('Sortie vers la borne manquée', true);
    if (E.ok) { toast(`Recharge ${x.stop.name} retirée : ${Math.round(soc)} % prévus à ${q.name}`); return; }
    nav.miss = { sid: x.stop.sid, name: x.stop.name, socB: x.stop.charge?.socB || 80, title };
    renderBanner();
  }
  document.addEventListener('click', e => {
    if (!nav) return;
    if (e.target.closest('[data-miss-yes]') && nav.miss) {
      const M = nav.miss; nav.miss = null; renderBanner();
      // liste des bornes à venir, les plus proches d'abord ; la borne choisie remplace celle de la sortie manquée
      chMode = { route: true, replace: { nav: true, missed: true, id: M.sid, name: M.name, d: nav.S.sFix, socB: M.socB } };
      openSheet('chargers');
    }
    if (e.target.closest('[data-miss-no]') && nav.miss) { nav.miss = null; renderBanner(); renderNavSheet(); }
    if (e.target.closest('[data-depart]')) navDepart(false);
    // borne dépassée pendant l'absence : rechargé (niveau à saisir) ou non (batterie estimée, autre borne si besoin)
    if (e.target.closest('[data-passed-yes]') && nav.passed) {
      const Q = nav.passed; nav.passed = null;
      setSoc(Math.max(socNow(), Q.socB), { quiet: true, auto: true });
      renderBanner(); batSheet('Batterie actuelle', `Après la recharge à ${Q.name} : indiquez le niveau actuel.`); navSave();
    }
    if (e.target.closest('[data-passed-no]') && nav.passed) {
      const Q = nav.passed; nav.passed = null; renderBanner();
      batSheet('Batterie actuelle', 'Sans recharge : niveau estimé, réglez-le s\'il est différent.');
      missPrompt({ stop: { sid: Q.sid, name: Q.name, charge: { socB: Q.socB } } }, 'Recharge non faite');
      navSave();
    }
  });

  // ----- Absence (appli en arrière-plan pendant le guidage) -----
  // Le navigateur ne transmet plus le GPS à une appli web en arrière-plan. Au retour (après plus d'une minute), les
  // premières positions peuvent faire un grand saut : la distance est comptée dans la batterie et la fiche batterie
  // s'ouvre pour saisir le niveau réel ; une borne dépassée pendant l'absence n'est pas prise pour une arrivée : la
  // zone de manœuvre demande « avez-vous rechargé ? ».
  { let hid = 0;
    document.addEventListener('visibilitychange', () => {
      if (!nav) return;
      if (document.visibilityState === 'hidden') { hid = Date.now(); navSave(); return; }
      if (hid && Date.now() - hid > 60e3) nav.back = { t: Date.now() };       // saut des premières positions attendu
      hid = 0;
    });
    setInterval(() => { if (nav?.back && Date.now() - nav.back.t > 90e3) nav.back = null; }, 10e3);
  }
  function awayJump(d) {
    nav.back = null;
    if (!isEV()) return;                                  // guidage seul : pas de batterie à saisir
    if (nav.passed || nav.at) return;                     // question de la borne dépassée / arrêt en cours : déjà traité
    batSheet('Batterie actuelle', `${GD.fmtDist(d)} parcourus sans l'appli : niveau estimé, réglez-le s'il est différent.`);
  }
  function passedCharge(q) {
    if (nav.ph[q.sid]) nav.ph[q.sid] = 'done';
    nav.passed = { sid: q.sid, name: q.name, socB: q.charge?.socB || 80 };
    navDetLines(); navMarkers(); renderBanner(); renderNavSheet(); navSave();
  }

  // ----- Sauvegarde du guidage (reprise si la page est rechargée ou l'onglet fermé par le navigateur) -----
  // Toutes les 15 s, à chaque mise en arrière-plan et aux moments clés : position, étapes restantes (recharges avec
  // leur niveau visé), batterie, arrêt en cours. À la réouverture (moins de 12 h), « Reprendre le guidage » : trajet
  // recalculé depuis la position actuelle vers les étapes restantes, puis guidage relancé.
  const NAV_KEEP = 12 * 3600e3;
  function navSave() {
    try {
      if (!nav) return;
      const f = nav.S.lastFix, P = f ? [f.lon, f.lat] : GD.pointAt(nav.S.R, nav.S.sFix).ll;
      const rest = nav.S.remainingStops().filter(q => !nav.at || q.sid !== nav.at.sid);
      if (!rest.length) return localStorage.removeItem('ve:navSave');
      localStorage.setItem('ve:navSave', JSON.stringify({ t: Date.now(), soc: Math.round(socNow()), ok: vehOk(), mode: appMode,
        start: { name: 'Ma position', label: 'Ma position', icon: 'locate', lon: P[0], lat: P[1] },
        pts: rest.filter(q => !q.charge).map(q => ({ name: q.name, label: q.label || q.name, lon: q.lon, lat: q.lat })),
        ch: rest.filter(q => q.charge).map(q => [q.lon, q.lat, q.charge.socB || 80]),
        at: nav.at ? { name: nav.at.name, lon: nav.at.lon, lat: nav.at.lat } : null }));
    } catch {}
  }
  setInterval(() => { if (nav && document.visibilityState === 'visible') navSave(); }, 15e3);
  window.addEventListener('pagehide', () => navSave());
  // reprise : sauvegarde récente proposée au démarrage
  async function navResume(k) {
    vehOkId = veh.id;                                 // guidage déjà lancé : valeurs du jour considérées confirmées
    if (k.soc != null) { socStart = k.soc; store.set('navSoc', socStart); }
    const t0 = Date.now();
    while (!stations.length && k.ch.length && Date.now() - t0 < 15000) await new Promise(r => setTimeout(r, 400));
    await openSavedPlan({ pts: [k.start, ...k.pts], ch: k.ch });
    // plan prêt (variantes, détours de recharge) puis guidage
    const t1 = Date.now();
    while (!(rt?.plan?.vars?.length && !rt.plan.busy) && Date.now() - t1 < 30000) await new Promise(r => setTimeout(r, 300));
    if (!rt?.plan?.vars?.length) return toast('Reprise impossible : trajet non recalculé');
    await startNav();
    const t2 = Date.now();
    while (!nav && Date.now() - t2 < 20000) await new Promise(r => setTimeout(r, 300));
    if (!nav) return;
    if (k.at) {                                       // on était à une borne : arrêt en cours rétabli
      nav.at = { sid: null, name: k.at.name, lon: k.at.lon, lat: k.at.lat, d: 0 }; nav.S.hold = true;
      renderBanner(); batSheet('Batterie à la borne', ' '); chkHint();
    } else if (isEV() && Date.now() - k.t > 120e3)      // interruption courte : le niveau n'a guère changé ; guidage seul : pas de batterie
      batSheet('Batterie actuelle', `Guidage repris (interrompu il y a ${Math.round((Date.now() - k.t) / 60e3)} min) : indiquez le niveau actuel.`);
  }

  // ----- À la borne -----
  // Arrivée (étape atteinte) : la zone de manœuvre affiche le niveau à atteindre pour l'arrêt suivant et le bouton
  // « Je repars » ; la fiche batterie s'ouvre pour saisir le niveau actuel (la saisie sert aussi au calibrage de la conso).
  // Départ (« Je repars », ou détecté à plus de 250 m de la borne en roulant) : batterie comptée au niveau visé (au moins
  // le niveau saisi), fiche batterie rouverte pour l'ajuster après « Je repars » ; le retour vers la trace principale
  // apparaît en trait plein vert.
  // niveau à atteindre : consommation jusqu'à l'arrêt suivant + réserve (10 % avant une recharge, « Charge à l'arrivée »
  // avant l'arrivée) + 3 %, 100 % au plus
  function chgTarget() {
    const S = nav.S, q = S.remainingStops()[0], d0 = S.sFix;      // même point de départ que le panneau du bas
    if (!q) return { t: 80, need: 0, name: '' };
    const need = pctR(S.R, d0, q.d) + (q.charge ? RESERVE : saved.soc) + 3;
    return { t: Math.min(100, Math.ceil(need)), need, name: q.name, ok: socNow() >= Math.ceil(need), at: socNow() - pctR(S.R, d0, q.d) };
  }
  function batSheet(title, hint) {
    // pastille batterie pendant le guidage (électrique) : bornes à venir + réglage de la batterie
    const up = !title && !!nav && isEV() && !nav.st?.arrived;
    $('#nvBatHint').textContent = hint || ''; $('#nvBatHint').hidden = !hint;
    $('#nvUp').hidden = !up; $('#nvBatLbl').hidden = !up;
    batLow(up); $('#nvBatT').textContent = title || (up ? 'Bornes à venir' : 'Batterie du véhicule');
    openOv('sheetNavBat');                             // avant la liste : elle n'est dessinée que fiche ouverte
    renderSoc(); if (up) renderUp(true);
  }
  $('#nvBat').addEventListener('click', () => { if (sheets.nav.classList.contains('expanded')) setNavExpanded(false); batSheet(); });
  // Deux positions pour « Bornes à venir » : basse (classe low, à l'ouverture) = réglage de la batterie et prochaine borne, carte visible ;
  // haute = toute la fiche (titre, batterie, 6 bornes). Glisser vers le haut / le bas, ou toucher la poignée ; vers le bas en
  // position basse : fermer. Les autres fiches batterie (à la borne, au départ…) sont toujours entières.
  const batSh = $('#sheetNavBat');
  function batLow(on) {
    batSh.classList.toggle('low', on); $('#scrim').classList.toggle('clear', on);
    batSh.scrollTop = 0;
  }
  twoPos(batSh, { on: () => !$('#nvUp').hidden, set: batLow, close: closeOv });
  // 6 prochaines bornes rapides le long du trajet restant : distance depuis la position, détour,
  // batterie prévue à l'arrivée, dispo x/y ; la recharge prévue est mise en évidence
  const UP_N = 6;
  let upAt = 0, upHtml = '';
  function renderUp(force) {
    if ($('#nvUp').hidden || $('#sheetNavBat').classList.contains('hidden') || !nav?.S) return;
    if (!force && Date.now() - upAt < 4000) return;     // pendant la conduite : au plus toutes les 4 s
    upAt = Date.now();
    if (!stations.length) { $('#nvUpList').innerHTML = upHtml = '<div class="nv-empty">Chargement des bornes…</div>'; return; }
    const R = nav.S.R, s0 = nav.S.sFix, here = nav.st?.s ?? s0;
    const stops = nav.st?.stops || [];
    const list = alongR(R, 0, R.total, CORRIDOR, true).filter(x => x.d > s0 + 450).sort((a, b) => a.d - b.d).slice(0, UP_N);
    const h = list.map(({ s, d, off }) => {
      const det = off < 300 ? 'sur le trajet' : `détour +${Math.max(1, Math.round(off * 2 / 1000 / 45 * 60))} min`;
      // recharge prévue : batterie et distance de l'arrêt lui-même, comme dans le panneau et sa fiche
      const k = stops.findIndex(q => q.charge && q.sid === s.id), p = k >= 0;
      const sp = p ? navSocAt(stops, k) : socAt(d - here, off), a = avail(s), x = status[s.id];
      const av = a === 'none' ? (s.stalls ? `${s.stalls} pt${s.stalls > 1 ? 's' : ''}` : '—') : `${x[0]}/${Math.max(s.stalls, x[1])}`;
      const km = (p ? stops[k].inD : d - s0) / 1000;
      return `<button class="nv-upr${p ? ' plan' : ''}" data-up="${s.id}"${p ? ' data-plan' : ''}>
        <div class="km"><b>${km < 10 ? km.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : Math.round(km)}</b><small>km</small></div>
        <div class="nm"><span><b>${esc(s.net)}</b>${p ? '<span class="tag">Recharge prévue</span>' : ''}</span><small>${s.kw ? s.kw + ' kW · ' : ''}${det}</small></div>
        <div class="rt"><span class="usoc${sp < 10 ? ' low' : ''}">${pct(sp)}</span><span class="av ${a}">${av}</span></div></button>`;
    }).join('');
    const html = h || '<div class="nv-empty">Aucune borne rapide sur le trajet restant.</div>';
    // comparé au dernier texte écrit (et non à innerHTML, qui réécrit les espaces insécables) : liste redessinée seulement
    // si elle change, sinon un toucher sur une borne pouvait se perdre
    if (upHtml !== html) $('#nvUpList').innerHTML = upHtml = html;
  }
  $('#nvUpList').addEventListener('click', e => {
    const b = e.target.closest('[data-up]'); if (!b) return;
    const s = byId.get(+b.dataset.up) || byId.get(b.dataset.up); if (!s) return;
    closeOv();
    if (b.hasAttribute('data-plan')) return openNavCharge(s.id);       // recharge prévue : sa fiche (niveau visé, autre borne…)
    selectStation(s, { zoom: 15 });                                    // autre borne : sa fiche, pour l'ajouter au trajet
  });
  $('#btnNvUpAll').addEventListener('click', () => { closeOv(); chMode = { route: true }; openSheet('chargers'); });
  // fiche batterie à la borne : objectif et niveau prévu à l'arrêt suivant, mis à jour à chaque saisie
  function chkHint() {
    if (!nav?.at || $('#sheetNavBat').classList.contains('hidden') || $('#nvBatT').textContent !== 'Batterie à la borne') return;
    const T = chgTarget();
    $('#nvBatHint').textContent = T.ok ? `Recharge suffisante pour atteindre ${T.name} : ${pct(T.at)} prévus.`
      : `Objectif : ${T.t} % pour atteindre ${T.name} (${pct(T.at)} prévus avec le niveau actuel).`;
  }
  function navArrive(q) {
    const S = nav.S, r = S.R.stops.find(x => x.sid === q.sid);
    nav.at = { sid: q.sid, name: q.name, lon: q.lon, lat: q.lat, d: r ? r.d : S.sFix };
    if (nav.dets.some(x => x.stop.sid === q.sid)) { nav.ph[q.sid] = 'at'; navDetLines(); }
    S.hold = true;                                          // à l'arrêt : ni annonces ni « Hors du tracé » (parking)
    setTimeout(navSave, 0);
    const T = chgTarget();
    GD.voice.say(T.ok ? 'Vous êtes arrivé à la borne. Recharge suffisante' : `Vous êtes arrivé à la borne. Rechargez jusqu'à ${T.t} %`, true);
    navMarkers(); renderBanner(); renderNavSheet();
    batSheet('Batterie à la borne', ' '); chkHint();
  }
  function navDepart(auto) {
    const A = nav?.at; if (!A) return;
    const T = chgTarget();
    nav.at = null; nav.S.hold = false; setTimeout(navSave, 0);
    if (nav.ph[A.sid] === 'at') nav.ph[A.sid] = 'back';
    setSoc(Math.max(socNow(), T.t), { quiet: true, auto: true });
    navDetLines(); renderBanner(); renderNavSheet();
    if (auto) { closeOv(); toast(`Départ de la borne : batterie comptée à ${Math.round(socNow())} % (réglable)`); }
    else batSheet('Batterie au départ', 'Niveau atteint à la borne (réglez-le s\'il est différent).');
  }

  // batterie prévue à l'arrivée à l'étape k des étapes restantes, et temps de charge cumulé avant elle (ms)
  function navWalk(stops, k, skip = null) {
    const R = nav.S.R, s = nav.st?.s || 0; let soc = socNow(), d0 = 0, ms = 0;
    for (let j = 0; j <= k; j++) {
      const q = stops[j]; soc -= pctR(R, s + d0, s + q.inD); d0 = q.inD;
      if (j < k && q.charge && isEV() && (skip == null || q.sid !== skip)) { const b = Math.max(soc, q.charge.socB); ms += b > soc ? chargeMin(soc, b, q.charge.kw) * 60000 : 0; soc = b; }
    }
    return { soc, ms };
  }
  const navSocAt = (stops, k, skip = null) => k < 0 ? socNow() : navWalk(stops, k, skip).soc;
  const navChargeMs = (stops, k) => k < 0 || !isEV() ? 0 : navWalk(stops, k).ms;
  // distance, détour et batterie prévue d'une borne de la liste ; recharge prévue : ceux de l'arrêt (comme le panneau)
  // remplacement d'une recharge : batterie sans cette recharge, ni son détour pour les bornes situées après
  let navCards = new Map();
  // détour vers la recharge remplacée : fin (distance d'ici), batterie (%) et mètres en moins si on ne le fait pas
  function navSkipDet(skip) {
    const st = nav.st, x = skip == null ? null : nav.dets.find(x => x.stop.sid === skip), q = x && st?.stops.find(q => q.sid === skip);
    if (!q) return null;
    const { D, e, ci, r, mi, mr } = x.det, B = nav.base.R, a = q.inD - (D.cum[ci] - D.cum[e]), b = q.inD + (D.cum[r] - D.cum[ci]);
    return { end: b, soc: Math.max(0, pctR(nav.S.R, st.s + a, st.s + b) - pctR(B, B.cum[mi], B.cum[mr])), m: Math.max(0, b - a - (B.cum[mr] - B.cum[mi])) };
  }
  function navCardFig({ s, d, off }) {
    const st = nav.st, s0 = st?.s ?? nav.S.sFix, stops = st?.stops || [], k = stops.findIndex(q => q.sid === s.id);
    const det = off < 300 ? 'sur le trajet' : `détour +${Math.max(1, Math.round(off * 2 / 1000 / 45 * 60))} min`;
    const skip = chMode?.replace?.id ?? null, D = k >= 0 ? stops[k].inD : d - s0, X = navSkipDet(skip), after = X && D >= X.end;
    const sp = isEV() ? (k >= 0 ? navSocAt(stops, k, skip) : socAt(D, off, skip)) + (after ? X.soc : 0) : null;
    return `<b>${GD.fmtDist(D - (after ? X.m : 0))}</b>${det}${sp != null ? `<span class="soc-p${sp < 10 ? ' low' : ''}">${pct(sp)}</span>` : ''}`;
  }
  // liste ouverte en roulant : chiffres mis à jour sur place (la liste ne bouge pas) ; borne dépassée : liste refaite
  function navCardFigs() {
    const s0 = nav.S.sFix;
    if ([...navCards.values()].some(x => x.d < s0 + 450)) return renderCards();
    $$('#cards [data-go]').forEach(el => { const x = navCards.get(el.dataset.go), f = el.querySelector('[data-fig]'); if (x && f) setHtml(f, navCardFig(x)); });
  }
  // bornes le long du trajet restant (guidage)
  function renderNavRouteCards() {
    const R = nav.S.R, s0 = nav.S.sFix, list = alongR(R, 0, R.total, CORRIDOR, !filters.speed).filter(x => x.d >= s0 + 450);   // ajout possible à 400 m au moins (navAddCharge)
    const sorts = { distance: (a, b) => a.d - b.d, power: (a, b) => b.s.kw - a.s.kw || a.d - b.d, stalls: (a, b) => b.s.stalls - a.s.stalls || a.d - b.d };
    const rep = chMode?.replace;
    list.sort(rep ? sorts.distance : sorts[filters.sort] || sorts.distance);      // remplacement : toujours dans l'ordre du trajet
    const W = rep ? repWindow(list, rep, x => x.d, 80) : { list: list.slice(0, 80) };
    const ids = new Set(nav.S.remainingStops().map(q => q.sid));
    navCards = new Map(W.list.map(x => [String(x.s.id), x]));
    const html = W.list.map(x => {
      const { s } = x, added = ids.has(s.id);
      return `<article class="ccard${added ? ' added' : ''}" data-go="${s.id}">
        <div class="net" title="${esc(s.net)}">${esc(s.net)}</div>
        <div class="go"><button class="sq-btn" data-add="${s.id}" aria-label="${added ? 'Déjà au trajet' : 'Ajouter au trajet'}"><svg class="i"><use href="#i-${added ? 'check' : 'plus'}"/></svg></button><small data-fig>${navCardFig(x)}</small></div>
        ${s.site ? `<div class="site">${esc(s.site)}</div>` : ''}
        <div class="addr">${esc(s.addr || '—')}</div>
        <div class="meta">${powerHtml(s)}${availHtml(s)}</div>
      </article>`;
    }).join('');
    const head = rep ? repHead(rep) : `<div class="route-sum"><svg class="i"><use href="#i-bolt"/></svg><span><b>${list.length} station${list.length > 1 ? 's' : ''}${filters.speed ? '' : ' rapides'}</b> sur le trajet restant${isEV() ? ' · batterie prévue à l\'arrivée' : ''}</span></div>`;
    needDetails(W.list.map(x => x.s), () => { if (current === 'chargers' && chMode?.route && nav) renderCards(); });
    $('#cards').innerHTML = list.length ? head + html : `<div class="empty">${stations.length ? 'Aucune borne ne correspond aux filtres sur le trajet restant.' : 'Aucune borne chargée.'}</div>`;
    if (rep) repScroll(rep, W.focus);
  }

  // ----- Bornes masquées en guidage seul (et pendant « cacher le tracé ») -----
  var peek = 0;
  function setChVis() {
    const v = isEV() && peek < 2 ? 'visible' : 'none';
    for (const id of [...CH_LAYERS, ...RT_CH_LAYERS]) if (map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== v) map.setLayoutProperty(id, 'visibility', v);
  }

  // ----- Masquer le tracé pendant sa construction (lire les routes du fond de carte) -----
  // Toucher le bouton œil : tracé estompé (trait pâle, sans liseré) jusqu'au toucher suivant. Rester appuyé (ou touche H) :
  // tracé, détours et bornes cachés tant qu'on appuie.
  const peekBtn = $('#btnPeek');
  const PEEK_BASE = { 'rt-alt-casing': .9, 'rt-alt': 1, 'rt-old': 1, 'rt-casing': null, 'rt-toll': 1, 'rt-line': 1, 'rt-det-casing': .9, 'rt-det': 1 };
  function applyPeek() {
    for (const [id, b] of Object.entries(PEEK_BASE)) {
      if (!map.getLayer(id)) continue;
      const base = b ?? (rt?.plan ? 1 : .9), cas = /casing|toll/.test(id);     // contours (blanc, orange des péages) : effacés dès l'estompage
      map.setPaintProperty(id, 'line-opacity', peek === 0 ? base : peek === 1 ? (cas ? 0 : .3) : 0);
    }
    document.body.classList.toggle('trace-off', peek > 0); document.body.classList.toggle('trace-off2', peek > 1);
    peekBtn.classList.toggle('on', peek > 0);
    peekBtn.querySelector('use').setAttribute('href', peek ? '#i-eye-off' : '#i-eye');
    peekBtn.setAttribute('aria-label', peek ? 'Afficher le tracé' : 'Estomper le tracé (rester appuyé : le cacher)');
    setChVis();
  }
  function syncPeek() {
    const btn = $('#btnPeek'), on = !nav && current === 'route' && !!rt?.legs;
    btn.classList.toggle('hidden', !on); document.body.classList.toggle('peek-on', on);
    btn.classList.toggle('away', on && sheets.route.classList.contains('expanded'));
    if (!on && peek) { peek = 0; peekHeld = null; applyPeek(); }
  }
  let peekHeld = null, peekT = 0, peekTold = false;
  peekBtn.addEventListener('pointerdown', e => {
    e.preventDefault(); peekBtn.setPointerCapture?.(e.pointerId);
    clearTimeout(peekT);
    peekT = setTimeout(() => { peekHeld = peek; peek = 2; navigator.vibrate?.(20); applyPeek(); }, 260);
  });
  const peekUp = tap => {
    clearTimeout(peekT);
    if (peekHeld != null) { peek = peekHeld; peekHeld = null; applyPeek(); return; }
    if (!tap) return;
    peek = peek ? 0 : 1; applyPeek();
    if (peek && !peekTold) { peekTold = true; toast('Tracé estompé · restez appuyé pour le cacher'); }
  };
  peekBtn.addEventListener('pointerup', () => peekUp(true));
  peekBtn.addEventListener('pointercancel', () => peekUp(false));
  peekBtn.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => {
    if ((e.key === 'h' || e.key === 'H') && !e.repeat && !e.target.closest?.('input, textarea') && !peekBtn.classList.contains('hidden') && peekHeld == null) { peekHeld = peek; peek = 2; applyPeek(); }
  });
  addEventListener('keyup', e => { if ((e.key === 'h' || e.key === 'H') && peekHeld != null) { peek = peekHeld; peekHeld = null; applyPeek(); } });
  map.on('style.load', () => { setChVis(); if (peek) applyPeek(); });

  // ----- Fond de carte pendant le guidage -----
  const lpop = $('#nvLayerPop');
  function renderLayers() { setSeg($('#lpTiles'), variant); setSeg($('#lpTheme'), themePref); }
  function closeLayers() { lpop.classList.add('hidden'); $('#nvLayers').classList.remove('on'); }
  $('#nvLayers').addEventListener('click', () => {
    if (!lpop.classList.contains('hidden')) return closeLayers();
    lpop.style.top = Math.round($('#nvCompass').getBoundingClientRect().bottom + 10) + 'px';     // sous la colonne fond / boussole
    renderLayers(); lpop.classList.remove('hidden'); $('#nvLayers').classList.add('on');
  });
  $('#lpTiles').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    variant = b.dataset.v; store.set('variant', variant); applyTheme(); renderLayers(); setTimeout(closeLayers, 220);
  });
  $('#lpTheme').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; themePref = b.dataset.v; store.set('theme', themePref); applyTheme(); renderLayers(); });
  document.addEventListener('pointerdown', e => { if (!lpop.classList.contains('hidden') && !e.target.closest('#nvLayerPop, #nvLayers')) closeLayers(); }, true);

  setMode(appMode);
  // ----- Guidage interrompu (onglet fermé ou page rechargée pendant un guidage) : reprise proposée -----
  { let k = null; try { k = JSON.parse(localStorage.getItem('ve:navSave') || 'null'); } catch {}
    const auto = sessionStorage.getItem('ve:autoResume'); sessionStorage.removeItem('ve:autoResume');
    if (k && auto && Date.now() - k.t < NAV_KEEP) { const kk = k; setTimeout(() => navResume(kk).then(() => toast('Carte relancée : guidage repris')), 900); k = null; }
    if (k && Date.now() - k.t < NAV_KEEP && !sessionStorage.getItem('ve:reload')) {
      const dest = k.pts[k.pts.length - 1]?.name || 'Arrivée', min = Math.max(1, Math.round((Date.now() - k.t) / 60e3));
      $('#resumeTxt').innerHTML = `Vers <b>${esc(dest)}</b>${k.ch.length ? ` · ${k.ch.length} recharge${k.ch.length > 1 ? 's' : ''}` : ''}${k.at ? ` · arrêté à <b>${esc(k.at.name)}</b>` : ''}<br>interrompu il y a ${min < 60 ? min + ' min' : Math.round(min / 60) + ' h'} · batterie ${k.soc} %`;
      setTimeout(() => openOv('sheetResume'), 900);
      $('#btnResumeGo').addEventListener('click', () => { closeOv(); if (k.mode && k.mode !== appMode) setMode(k.mode); navResume(k); });
      $('#btnResumeNo').addEventListener('click', () => { try { localStorage.removeItem('ve:navSave'); } catch {} closeOv(); });
    } else try { if (k) localStorage.removeItem('ve:navSave'); } catch {}
  }
  // ----- Relance de la page (carte perdue) : le trajet en cours est rouvert -----
  function reloadKeep() {
    try {
      if (nav) { navSave(); sessionStorage.setItem('ve:autoResume', '1'); return; }   // guidage : repris directement
      if (!rt || rt.pts[0]?.missing) return;
      sessionStorage.setItem('ve:reload', JSON.stringify({ pts: rt.pts.filter(p => !p.via).map(({ name, label, lon, lat, icon, kind, stay }) => ({ name, label, lon, lat, icon, kind, stay })),
        ch: (rt.chUser || []).map(s => [s.lon, s.lat, rt.chSoc?.get(s.id) ?? 80]), planned: !!rt.plan, nav: !!nav, ok: vehOk() }));
    } catch {}
  }
  { let k = null; try { k = JSON.parse(sessionStorage.getItem('ve:reload') || 'null'); sessionStorage.removeItem('ve:reload'); } catch {}
    if (k?.pts?.length > 1) {
      if (k.ok) vehOkId = veh.id;                         // valeurs du jour déjà confirmées avant la relance
      const t0 = Date.now(), go = async () => {
        if (!stations.length && k.ch.length && Date.now() - t0 < 15000) return setTimeout(go, 500);   // bornes du trajet : base chargée
        await openSavedPlan({ pts: k.pts, ch: k.ch });
        toast(k.nav ? 'Carte relancée : trajet restauré, touchez « Démarrer » pour reprendre' : 'Carte relancée : trajet restauré');
      };
      setTimeout(go, 800);
    }
  }
  if (SIM) window.__dbg = { rt: () => rt, detDone, detourFor, GD, vR };       // simulation : accès pour les tests

  renderBookmarks();

  // ---------- Zoom de la page bloqué (choix assumé : pas de fausse manipulation, surtout en conduite) ----------
  // Android : maximum-scale=1 / user-scalable=no (viewport). Ordinateur : Ctrl + molette et pincement du pavé tactile
  // (envoyé comme Ctrl + molette) ne zooment plus la page ; sur la carte, MapLibre les traite avant (zoom de la carte).
  // Safari (iPhone, iPad, Mac) ignore le viewport : ses événements gesture* sont annulés ; la carte n'en dépend pas
  // (elle suit les événements tactiles). Les champs de saisie font au moins 16 px : pas de zoom automatique d'iOS.
  document.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, e => e.preventDefault(), { passive: false });

  // ---------- PWA : service worker, installation, hors ligne ----------
  // sw.js met l'appli, MapLibre, les polices, les tuiles déjà vues et les bornes en cache :
  // démarrage plus rapide et carte utilisable hors ligne (voir l'en-tête de sw.js)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(e => console.warn('service worker', e));
    });
  }
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone()) navigator.storage?.persist?.().catch(() => {});     // appli installée : le cache n'est pas purgé sans prévenir
  let installEvt = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#appBox').classList.remove('hidden'); $('#btnInstall').classList.remove('hidden'); });
  addEventListener('appinstalled', () => { installEvt = null; $('#appBox').classList.add('hidden'); toast('Application installée'); });
  $('#btnInstall').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null;
    $('#appBox').classList.add('hidden');
  });
  // iPhone / iPad : pas d'invite d'installation, on explique le geste
  if (/iP(hone|ad|od)/.test(navigator.userAgent) && !standalone()) {
    $('#appBox').classList.remove('hidden'); $('#btnInstall').classList.add('hidden'); $('#iosHint').classList.remove('hidden');
  }
  addEventListener('offline', () => toast('Hors ligne : carte et bornes déjà vues restent disponibles'));
  addEventListener('online', () => { toast('De nouveau en ligne'); if (stations.length) loadStatus(); });
  if (!navigator.onLine) setTimeout(() => toast('Hors ligne : carte et bornes déjà vues restent disponibles'), 1500);
  // ----- Transfert vers un autre appareil (js/transfert.js) : lien « #import=… » ou code collé -----
  { const T = window.LWTransfert, zone = $('#trCode'); let lu = null;
    const vue = (titre, texte, { code, editable, actions }) => {
      $('#trTitre').textContent = titre; $('#trTxt').textContent = texte; zone.value = code ?? ''; zone.readOnly = !editable;
      $('#btnTrFus').classList.toggle('hidden', !actions); $('#btnTrRem').classList.toggle('hidden', !actions);
      $('#menu').classList.add('hidden'); openOv('sheetTransfert');
    };
    const resume = a => [a.favoris && `${a.favoris} favori${a.favoris > 1 ? 's' : ''}`, a.trajets && `${a.trajets} trajet${a.trajets > 1 ? 's' : ''}`,
      a.vehicules && `${a.vehicules} véhicule${a.vehicules > 1 ? 's' : ''}`, a.recents && `${a.recents} lieu${a.recents > 1 ? 'x' : ''} récent${a.recents > 1 ? 's' : ''}`,
      a.reseaux && `${a.reseaux} sélection${a.reseaux > 1 ? 's' : ''} de réseaux`, `${a.reglages} réglage${a.reglages > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
    async function examiner(texte) {
      lu = null; $('#btnTrFus').classList.add('hidden'); $('#btnTrRem').classList.add('hidden');
      if (!texte.trim()) { $('#trTxt').textContent = 'Collez ici le lien ou le code copié sur l’autre appareil.'; return; }
      try { lu = await T.lire(texte); $('#trTxt').textContent = `À importer : ${resume(T.apercu(lu.d))}.`; $('#btnTrFus').classList.remove('hidden'); $('#btnTrRem').classList.remove('hidden'); }
      catch (e) { $('#trTxt').textContent = `Lien ou code illisible (${e.message}).`; }
    }
    const importer = async texte => { vue('Importer des données', '', { code: texte, editable: true, actions: false }); await examiner(texte); };
    $('#btnTrImporter').addEventListener('click', () => importer(''));
    zone.addEventListener('input', () => { if (!zone.readOnly) examiner(zone.value); });
    if (navigator.share) $('#btnTrCopier').textContent = 'Envoyer mon lien de transfert';
    $('#btnTrCopier').addEventListener('click', async () => {
      const l = await T.lien();
      // feuille de partage du système (mail, messages, Drive…) quand elle existe ; sinon copie dans le presse-papiers
      if (navigator.share) {
        try { await navigator.share({ title: 'Mes données LaWatture', text: 'Mon lien de transfert LaWatture : ouvrez-le sur l’autre appareil.', url: l }); $('#menu').classList.add('hidden'); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }      // annulé : on s'arrête ; autre erreur : copie
      }
      try { await navigator.clipboard.writeText(l); toast('Lien de transfert copié'); $('#menu').classList.add('hidden'); }
      catch { vue('Mon lien de transfert', 'Copiez ce lien, puis ouvrez-le sur l’autre appareil.', { code: l, editable: false, actions: false }); zone.focus(); zone.select(); }
    });
    const appliquer = mode => {
      if (!lu) return;
      if (nav) { toast('Terminez le guidage avant d’importer'); return; }
      try { T.appliquer(lu.d, mode); } catch { toast('Import impossible (stockage plein ou bloqué)'); return; }
      sessionStorage.setItem('ve:imported', '1'); location.replace(location.pathname + location.search);
    };
    $('#btnTrFus').addEventListener('click', () => appliquer('fusionner'));
    $('#btnTrRem').addEventListener('click', () => appliquer('remplacer'));
    $('#btnTrNon').addEventListener('click', closeOv);
    if (sessionStorage.getItem('ve:imported')) { sessionStorage.removeItem('ve:imported'); setTimeout(() => toast('Données importées'), 600); }
    const h = location.hash;                                         // lien ouvert : le fragment est retiré de l'adresse puis examiné
    if (h.startsWith('#import=')) { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => importer(h), 900); }
  }
  // raccourci de l'appli installée (manifeste) : ?vue=bornes ouvre la liste des bornes
  if (new URLSearchParams(location.search).get('vue') === 'bornes') openSheet('chargers');
})();
